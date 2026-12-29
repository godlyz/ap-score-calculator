// Single shared first-party measurement helper for apscorecalculator.store.
//
// One write path into D1 shipsite_events:
//   - recordBrowserEvent(): browser events (page_view, task_start,
//     task_complete, task_error, export, paywall_shown, cta_click, tool_job,
//     use, first_paid_use, ...) reported at the moment each happens via
//     POST /api/_site/events, stored with an "evt_" + 16 lowercase hex id.
//   - recordServerEvent(): server-only funnel events (checkout_started,
//     checkout_completed, checkout_error, checkout_expired, payment_failed,
//     purchase, refund, paid_task) written only by Worker code after the real
//     action (checkout created, payment verified, refund verified), stored
//     with an "evs_" + 16 lowercase hex id. Pages can never write these
//     names: the event route refuses them with 400 and stores nothing.
//
// Build markers are first-party. props.site_version_id /
// props.site_commit_sha come from env.SHIPSITE_EVENT_VERSION or the trusted
// deployment commit only — never from browser input, and never inferred from
// time, branch or request data. Rows are insert-only: history is never
// retagged, and no delete trigger or 90-day purge lives here (a purge needs
// separate owner consent).

export const EVENT_NAME_RE = /^[a-z][a-z0-9_]{1,39}$/;
export const SID_RE = /^[0-9a-f]{16}$/;
const COMMIT_RE = /^[0-9a-f]{40}$/;
const VERSION_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const PATH_RE = /^\/[^\s?#<>"'\\]{0,299}$/;

// Names only Worker code may write. run_qa_checks posts checkout_completed to
// the event route and expects exactly the 400 this list produces.
export const SERVER_ONLY_EVENTS = [
  'checkout_started',
  'checkout_completed',
  'checkout_error',
  'checkout_expired',
  'payment_failed',
  'purchase',
  'refund',
  'paid_task',
];
const SERVER_ONLY = new Set(SERVER_ONLY_EVENTS);

export function isServerOnlyEvent(name) {
  return SERVER_ONLY.has(name);
}

export function isValidEventPath(path) {
  return typeof path === 'string' && PATH_RE.test(path);
}

const INSERT_SQL =
  'INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?1, ?2, ?3, ?4, ?5, ?6)';

function randomHex16() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex;
}

export function newEventId(name) {
  // evt_ for browser events, evs_ for server-written funnel events. A fresh
  // id per row; existing rows are never retagged.
  return (SERVER_ONLY.has(name) ? 'evs_' : 'evt_') + randomHex16();
}

// Trusted deployment markers, resolved from the environment only.
export function trustedBuildMarker(env = {}) {
  const rawVersion = env.SHIPSITE_EVENT_VERSION;
  const version = typeof rawVersion === 'string' && VERSION_RE.test(rawVersion) ? rawVersion : null;
  const rawCommit = env.SHIPSITE_COMMIT_SHA ?? env.CF_PAGES_COMMIT_SHA;
  const commit = typeof rawCommit === 'string' && COMMIT_RE.test(rawCommit) ? rawCommit : null;
  return { version, commit };
}

// First-party marker stored on event rows: the deployed build's version id
// when SHIPSITE_EVENT_VERSION is set, otherwise the deployment's immutable
// 40-hex lowercase commit, otherwise omitted — never guessed, never a claim.
export function markerProps(env = {}) {
  const { version, commit } = trustedBuildMarker(env);
  if (version) return { site_version_id: version };
  if (commit) return { site_commit_sha: commit };
  return {};
}

function keepShortValue(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const clean = value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120);
    return clean;
  }
  return null;
}

// Browser props become "a JSON object of a few short values": scalars only,
// short keys and values, and never what the visitor typed or uploaded.
// Browser claims of the first-party marker keys are dropped here; the write
// path adds the trusted marker afterwards. In aggregate mode (no consented
// sid) no identifiers or checkout references are retained.
export function sanitizeProps(rawProps, { session = false, probe = false } = {}) {
  const out = {};
  if (!rawProps || typeof rawProps !== 'object' || Array.isArray(rawProps)) return out;
  for (const [key, value] of Object.entries(rawProps)) {
    if (Object.keys(out).length >= 14) break;
    if (key === 'site_version_id' || key === 'site_commit_sha' || key === 'probe') continue;
    if (typeof key !== 'string' || key.length < 1 || key.length > 40) continue;
    const kept = keepShortValue(value);
    if (kept === null || kept === '') continue;
    out[key] = kept;
  }
  if (!session) {
    delete out.attempt_id;
    delete out.ref;
    delete out.sfr;
  }
  const claimedProbe = rawProps.probe === 1 || rawProps.probe === '1';
  if (probe || claimedProbe) out.probe = 1;
  return out;
}

function withMarker(env, props) {
  const marker = markerProps(env);
  if (marker.site_version_id) props.site_version_id = marker.site_version_id;
  else if (marker.site_commit_sha) props.site_commit_sha = marker.site_commit_sha;
  return props;
}

async function writeEvent(db, env, { name, path, props, sid = '', server = false, probe = false }) {
  if (!db || typeof db.prepare !== 'function') {
    throw Object.assign(new Error('shipsite_events: D1 event storage binding missing'), {
      code: 'no_event_storage',
    });
  }
  if (typeof name !== 'string' || !EVENT_NAME_RE.test(name)) {
    throw Object.assign(new Error('shipsite_events: invalid event name'), { code: 'invalid_name' });
  }
  if (!isValidEventPath(path)) {
    throw Object.assign(new Error('shipsite_events: invalid path'), { code: 'invalid_path' });
  }
  const cleanSid = typeof sid === 'string' && SID_RE.test(sid) ? sid : '';
  const storedProps = withMarker(env, sanitizeProps(props, { session: cleanSid !== '', probe: Boolean(probe) }));
  const id = newEventId(name);
  const occurredAt = new Date().toISOString();
  await db.prepare(INSERT_SQL).bind(id, name, path, JSON.stringify(storedProps), occurredAt, cleanSid).run();
  return { id, name, path, props: storedProps, occurred_at: occurredAt, sid: cleanSid };
}

// The one helper browser ingestion uses (POST /api/_site/events). It stores
// an event only when the event happens — never on a timer, render or page
// load — so page_view is written only when a page view actually happens.
export async function recordBrowserEvent(db, env, { name, path, props, sid = '', probe = false } = {}) {
  if (SERVER_ONLY.has(name)) {
    throw Object.assign(new Error('shipsite_events: server-only event names are refused from pages'), {
      code: 'server_only_event',
    });
  }
  return writeEvent(db, env, { name, path, props, sid, server: false, probe });
}

// The one helper Worker code uses for server-only funnel events: the checkout
// route after it creates the provider checkout (checkout_started, or
// checkout_error when creation fails), the payment webhook after it verifies
// the provider signature (checkout_completed, purchase), refund handling
// (refund), paid task transitions (paid_task). Each row gets a fresh evs_ id;
// history is never retagged. Callers pass trusted, server-derived props only;
// browser claims never reach here, and the first-party marker is added from
// env (SHIPSITE_EVENT_VERSION, else the deployment commit, else omitted).
export async function recordServerEvent(db, env, { name, path, props, sid = '', probe = false } = {}) {
  if (!SERVER_ONLY.has(name)) {
    throw Object.assign(new Error('shipsite_events: recordServerEvent is for server-only event names'), {
      code: 'not_server_only_event',
    });
  }
  return writeEvent(db, env, { name, path, props, sid, server: true, probe });
}

// Best-effort per-visitor rate limit keyed by QA's x-shipsite-qa-visit header
// when present, else the consented visit id, else the connecting IP. Kept in
// isolate memory only; nothing from it is stored with the events.
const rateBuckets = new Map();
export function allowPerVisitor(key, { limit = 60, windowMs = 60000, now = Date.now() } = {}) {
  const id = typeof key === 'string' && key ? key : 'unknown';
  const bucket = rateBuckets.get(id);
  if (!bucket || bucket.resetAt <= now) {
    if (rateBuckets.size > 5000) {
      for (const [staleId, staleBucket] of rateBuckets) {
        if (staleBucket.resetAt <= now) rateBuckets.delete(staleId);
      }
    }
    rateBuckets.set(id, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= limit) return false;
  bucket.count += 1;
  return true;
}
