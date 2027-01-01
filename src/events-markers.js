// Shared first-party event helper for this site's Shipsite measurement.
//
// One module, two callers:
//   - functions/api/_site/events.ts stores the browser's rows ("evt_" ids)
//     for the plan's key events, page_view, and the other allowed
//     first-party event names;
//   - server-only writers (checkout_started after creation,
//     checkout_completed, purchase, refund, paid_task, checkout_expired,
//     payment_failed, checkout_error) call recordServerEvent() and always
//     get "evs_" + 16 lowercase hex ids.
//
// Build markers stay first-party. props.site_version_id is stamped only
// from env.SHIPSITE_EVENT_VERSION (the deployed build) when that value
// validates; otherwise the deployment's immutable 40-hex lowercase commit
// (env.CF_PAGES_COMMIT_SHA) is used as props.site_commit_sha. When neither
// is available the marker is omitted — never inferred from time, branch, or
// request data. Every browser-supplied commit or version claim is dropped
// before storing, so a forged client commit cannot label any event, server
// or browser.
//
// Rows are only ever inserted. Nothing here updates or deletes existing
// rows, so history is never retagged; the 90-day purge stays a separate job
// that requires explicit owner consent and is never installed as part of
// setup.

export const BROWSER_EVENT_ID_PREFIX = 'evt_';
export const SERVER_EVENT_ID_PREFIX = 'evs_';

export const EVENT_ID_HEX_PATTERN = /^[0-9a-f]{16}$/;
export const EVENT_NAME_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;
export const COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/;
// Short opaque build version string (what the deploy pipeline sets), never
// a value derived from time, a branch name, or the incoming request.
export const EVENT_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

// Server-only funnel rows. Only Worker/payment code writes these with
// "evs_" ids; the browser intake refuses these names with 400 and stores
// nothing, because a payment the page reports is no payment.
export const SERVER_ONLY_EVENT_NAMES = new Set([
  'checkout_started',
  'checkout_completed',
  'checkout_expired',
  'checkout_error',
  'payment_failed',
  'purchase',
  'refund',
  'paid_task'
]);

// The plan's key events for this tool site plus page_view (the plan's
// measurement section). Each is reported only when it actually happens,
// once per occurrence, never on page load. The site does not sell, so the
// selling events above stay reserved and unused.
export const PLAN_KEY_EVENTS = ['page_view', 'task_start', 'task_complete', 'export'];

export function isValidEventName(name) {
  return typeof name === 'string' && EVENT_NAME_PATTERN.test(name);
}

export function isServerOnlyEventName(name) {
  return SERVER_ONLY_EVENT_NAMES.has(name);
}

export function isPlanKeyEvent(name) {
  return PLAN_KEY_EVENTS.includes(name);
}

function randomHex(length) {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  crypto.getRandomValues(bytes);
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex.slice(0, length);
}

export function newBrowserEventId() {
  return `${BROWSER_EVENT_ID_PREFIX}${randomHex(16)}`;
}

export function newServerEventId() {
  return `${SERVER_EVENT_ID_PREFIX}${randomHex(16)}`;
}

// The trusted marker of the deployment that is actually running: the build
// version when the pipeline provides one, otherwise the immutable commit.
// Returns null when neither exists — callers omit the marker instead of
// guessing one from time, branch, or request data.
export function trustedBuildMarker(env) {
  if (!env || typeof env !== 'object') return null;
  const version = typeof env.SHIPSITE_EVENT_VERSION === 'string'
    ? env.SHIPSITE_EVENT_VERSION.trim()
    : '';
  if (version && EVENT_VERSION_PATTERN.test(version)) {
    return { site_version_id: version };
  }
  const commit = typeof env.CF_PAGES_COMMIT_SHA === 'string'
    ? env.CF_PAGES_COMMIT_SHA.trim().toLowerCase()
    : '';
  if (COMMIT_SHA_PATTERN.test(commit)) {
    return { site_commit_sha: commit };
  }
  return null;
}

// Stamp the trusted marker over any browser-supplied claim. Used for every
// stored row, browser ("evt_") and server ("evs_") alike: the client's
// site_commit_sha / site_version_id are always dropped, the marker comes
// only from the deployed build (so a browser site_version_id survives only
// when it equals the deployed build's version), and without a build the
// marker is omitted rather than inferred.
export function stampBuildMarker(props, env) {
  delete props.site_commit_sha;
  delete props.site_version_id;
  const marker = trustedBuildMarker(env);
  if (marker) Object.assign(props, marker);
  return props;
}

// Single insert path shared by the intake endpoint and server writers.
// Insert-only: existing rows are never updated or retagged.
export async function insertEventRow(database, row) {
  await database
    .prepare('INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
    .bind(row.id, row.name, row.path, row.props, row.occurredAt, row.sid)
    .run();
}

const MAX_SERVER_PATH_LENGTH = 200;
const MAX_SERVER_SID_LENGTH = 32;

// Server-only writer for Worker/payment paths (checkout_started once the
// provider checkout exists, purchase after verified payment, refund, ...).
// - Refuses anything outside SERVER_ONLY_EVENT_NAMES, so server code can
//   never write a browser funnel row with an "evs_" id.
// - Copies the given props and stamps the trusted build marker over them:
//   browser-supplied commit/version claims are ignored, and the marker is
//   omitted when this deployment carries none.
// - Never throws and never blocks the caller on failure (checkout and
//   payment must not fail because measurement did); callers inspect the
//   returned { ok, id | reason }.
export async function recordServerEvent(database, env, name, props = {}, options = {}) {
  if (!database || typeof database.prepare !== 'function') return { ok: false, reason: 'database' };
  if (!isServerOnlyEventName(name)) return { ok: false, reason: 'name' };
  const safeProps = props && typeof props === 'object' && !Array.isArray(props)
    ? { ...props }
    : {};
  stampBuildMarker(safeProps, env);
  let propsJson;
  try {
    propsJson = JSON.stringify(safeProps);
  } catch {
    return { ok: false, reason: 'props' };
  }
  const path = typeof options.path === 'string' && options.path.startsWith('/')
    ? options.path.slice(0, MAX_SERVER_PATH_LENGTH)
    : '';
  const sid = typeof options.sid === 'string' ? options.sid.trim().slice(0, MAX_SERVER_SID_LENGTH) : '';
  const row = {
    id: newServerEventId(),
    name,
    path,
    props: propsJson,
    occurredAt: new Date().toISOString(),
    sid
  };
  try {
    await insertEventRow(database, row);
  } catch {
    return { ok: false, reason: 'storage' };
  }
  return { ok: true, id: row.id };
}
