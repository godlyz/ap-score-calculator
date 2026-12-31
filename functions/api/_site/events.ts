// POST /api/_site/events — first-party site event storage (Cloudflare Pages Function).
//
// Inserts into shipsite_events in the site's own D1 database. The Worker binds
// it as DB (see wrangler.toml); another binding name is accepted, but BILLING_DB
// (or any *billing* binding) is never used and no preview database is used.
//
// Rules implemented here (owner-accounts.md, "Events"):
// - Rows get id "evt_" + 16 lowercase hex, generated server-side. The kit's
//   client events (page_view, task_start, task_complete, cta_click, ...) are
//   accepted as {name, path, props, sid}, even with empty sid in aggregate
//   mode. Server-only events (checkout_started, purchase, refund,
//   checkout_completed, ...) are written by the Worker itself with "evs_" ids,
//   so this route refuses those names with 400 and stores nothing; a client
//   post carrying an "evs_" id is refused the same way (run_qa_checks posts
//   checkout_completed and expects the 400).
// - Build markers are first-party: props.site_version_id / props.site_commit_sha
//   come only from env.SHIPSITE_EVENT_VERSION (the trusted deployment commit the
//   build injects), mirroring trustedBuildMarker in scripts/build.js so stored
//   markers match the deployed build. Client-claimed site_version_id /
//   site_commit_sha are dropped; when the env var is absent the markers are
//   omitted when unavailable, never inferred from time, branch or the request.
// - name matches ^[a-z][a-z0-9_]{1,39}$; props are sanitized short scalars;
//   occurred_at is this Worker's ISO time; sid is stored only as a 16-hex visit
//   id, empty otherwise. Events posted with x-shipsite-probe or
//   x-shipsite-qa-visit are marked props.probe = 1.
// - Add-only schema: migrations/0001-shipsite-events.sql is the only migration;
//   no delete triggers or purge live here (90-day cleanup needs separate owner
//   consent).

interface EventContext {
  request: Request;
  env: Record<string, unknown>;
}

interface D1Binding {
  prepare(query: string): {
    bind(...values: unknown[]): { run(): Promise<unknown> };
  };
}

// Server-only names: written only by the Worker itself with evs_ ids, never by a page.
const SERVER_ONLY_NAMES = new Set([
  'checkout_started',
  'checkout_completed',
  'checkout_error',
  'checkout_expired',
  'payment_failed',
  'purchase',
  'refund',
  'paid_task',
]);

const NAME_RE = /^[a-z][a-z0-9_]{1,39}$/;
const PROP_KEY_RE = /^[a-z][a-z0-9_]{0,39}$/;
const SID_RE = /^[0-9a-f]{16}$/;
const COMMIT_RE = /^[0-9a-f]{40}$/;
const MAX_PROPS_BYTES = 2048;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function isD1(value: unknown): value is D1Binding {
  return (
    !!value &&
    typeof value === 'object' &&
    typeof (value as { prepare?: unknown }).prepare === 'function'
  );
}

function findDb(env: Record<string, unknown>): D1Binding | null {
  // The site's own event database: the Worker's D1 binding (DB here), whatever
  // its binding name. Never BILLING_DB or any billing-prefixed binding.
  if (isD1(env.DB)) return env.DB;
  for (const [key, value] of Object.entries(env)) {
    if (/billing/i.test(key)) continue;
    if (isD1(value)) return value;
  }
  return null;
}

function eventId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return 'evt_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Keep only short scalar values; drop identifiers and any client-claimed build
// marker (site_version_id / site_commit_sha are re-added from env only below).
function sanitizeProps(input: unknown): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!PROP_KEY_RE.test(key)) continue;
    if (key === 'site_version_id' || key === 'site_commit_sha' || key === 'sid' || key === 'attempt_id') continue;
    if (value === null || typeof value === 'boolean' || typeof value === 'number') {
      if (typeof value === 'number' && !Number.isFinite(value)) continue;
      out[key] = value;
    } else if (typeof value === 'string' && value.length <= 120) {
      out[key] = value;
    }
  }
  return out;
}

// Trusted first-party marker: env only. Mirrors trustedBuildMarker in
// scripts/build.js: site_version_id for a valid version, site_commit_sha added
// when it is the immutable 40-hex lowercase commit. Never time, branch, request
// body or client props; omitted when unavailable.
function trustedMarker(env: Record<string, unknown>): Record<string, string> {
  const raw = typeof env.SHIPSITE_EVENT_VERSION === 'string' ? env.SHIPSITE_EVENT_VERSION.trim() : '';
  if (!raw || raw.length > 80 || !/^[A-Za-z0-9._-]+$/.test(raw)) return {};
  const marker: Record<string, string> = { site_version_id: raw };
  if (COMMIT_RE.test(raw)) marker.site_commit_sha = raw;
  return marker;
}

export async function onRequestPost({ request, env }: EventContext): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'invalid_json' });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json(400, { error: 'invalid_body' });
  }
  const record = body as Record<string, unknown>;
  const { name, path, props, sid } = record;

  if (typeof name !== 'string' || !NAME_RE.test(name)) {
    return json(400, { error: 'invalid_name' });
  }
  // Server-only events are written by the Worker itself with evs_ ids; a
  // browser can send anything, so refuse the names with 400 and store nothing.
  if (SERVER_ONLY_NAMES.has(name)) {
    return json(400, { error: 'server_only_event' });
  }
  // A client post may never label itself as a server event row either.
  if (typeof record.id === 'string' && record.id.startsWith('evs_')) {
    return json(400, { error: 'server_only_event' });
  }

  const pagePath =
    typeof path === 'string' && path.length <= 512 && path.startsWith('/') ? path : '/';
  const sidValue = typeof sid === 'string' && SID_RE.test(sid) ? sid : '';

  const cleanProps = sanitizeProps(props);
  // Automated checks (x-shipsite-probe / x-shipsite-qa-visit) are marked so
  // they are never counted as real traffic.
  if (request.headers.get('x-shipsite-probe') !== null || request.headers.get('x-shipsite-qa-visit') !== null) {
    cleanProps.probe = 1;
  }
  // Only trusted first-party markers survive; client claims were dropped above.
  const marker = trustedMarker(env);
  Object.assign(cleanProps, marker);

  let propsJson = JSON.stringify(cleanProps);
  if (propsJson.length > MAX_PROPS_BYTES) {
    const minimal: Record<string, string | number | boolean> = { ...marker, truncated: 1 };
    if (cleanProps.probe === 1) minimal.probe = 1;
    propsJson = JSON.stringify(minimal);
  }

  const db = findDb(env);
  if (!db) {
    return json(503, { error: 'event_store_unavailable' });
  }

  const occurredAt = new Date().toISOString();
  try {
    await db
      .prepare(
        'INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .bind(eventId(), name, pagePath, propsJson, occurredAt, sidValue)
      .run();
  } catch {
    return json(503, { error: 'event_store_failed' });
  }

  return json(201, { ok: true });
}

// Non-POST methods are refused (never 404); the kit only POSTs here.
export async function onRequest(): Promise<Response> {
  return new Response(JSON.stringify({ error: 'method_not_allowed' }), {
    status: 405,
    headers: { 'content-type': 'application/json; charset=utf-8', allow: 'POST' },
  });
}
