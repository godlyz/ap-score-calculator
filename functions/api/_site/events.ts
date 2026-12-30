// POST /api/_site/events — stores first-party browser events in the site's
// own D1 database (binding DB, whatever name wrangler.toml uses; DB by default).
//
// Rules implemented here (owner-accounts.md, "Events"):
// - Browser events get ids of "evt_" + 16 lowercase hex; server-only events
//   (checkout_started, purchase, refund, ...) use "evs_" and may only be
//   written by the Worker itself, so this route refuses those names with 400.
// - props.site_version_id is set only from env.SHIPSITE_EVENT_VERSION (the
//   trusted deployment commit/build marker) and never from the request body,
//   time, branch or client-supplied props.site_commit_sha (those are dropped).
// - name matches ^[a-z][a-z0-9_]{1,39}$; props are sanitized JSON of short
//   scalar values only; no delete trigger or purge lives here.

interface EventContext {
  request: Request;
  env: Record<string, unknown>;
}

interface D1Binding {
  prepare(query: string): {
    bind(...values: unknown[]): { run(): Promise<unknown> };\  };
}

// Browser-allowed event names: page_view plus the plan's key client events.
const ALLOWED_NAMES = new Set([
  'page_view',
  'task_start',
  'task_complete',
  'task_error',
  'export',
  'cta_click',
  'paywall_shown',
  'tool_job',
  'first_paid_use',
  'review_submitted',
]);

// Server-only names: written only by the Worker with evs_ ids, never by a page.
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
const MAX_PROPS_BYTES = 2048;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function findDb(env: Record<string, unknown>): D1Binding | null {
  // Prefer the documented binding name, fall back to the first D1-shaped one.
  const preferred = env.DB;
  if (preferred && typeof preferred === 'object' && 'prepare' in (preferred as object)) {
    return preferred as D1Binding;
  }
  for (const value of Object.values(env)) {
    if (value && typeof value === 'object' && 'prepare' in value) return value as D1Binding;
  }
  return null;
}

function eventId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return 'evt_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

// Keep only short scalar values; drop identifiers the visitor typed and any
// client-claimed build markers (site_version_id / site_commit_sha).
function sanitizeProps(input: unknown): Record<string, string | number | boolean | null> {
  const out: Record<string, string | number | boolean | null> = {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) continue;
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

// Trusted build marker: env only. Never time, branch, request body or props.
function trustedVersion(env: Record<string, unknown>): string | null {
  const raw = env.SHIPSITE_EVENT_VERSION;
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 80 || !/^[A-Za-z0-9._-]+$/.test(trimmed)) return null;
  return trimmed;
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
  const { name, path, props, sid } = body as Record<string, unknown>;

  if (typeof name !== 'string' || !NAME_RE.test(name)) {
    return json(400, { error: 'invalid_name' });
  }
  if (SERVER_ONLY_NAMES.has(name)) {
    // Server-only events are written only by the Worker itself (evs_ ids).
    return json(400, { error: 'server_only_event' });
  }
  if (!ALLOWED_NAMES.has(name)) {
    return json(400, { error: 'unknown_event' });
  }

  const pagePath =
    typeof path === 'string' && path.length <= 512 && path.startsWith('/') ? path : '/';
  const sidValue = typeof sid === 'string' && /^[0-9a-f]{16}$/.test(sid) ? sid : '';

  const cleanProps = sanitizeProps(props);
  const version = trustedVersion(env);
  if (version) cleanProps.site_version_id = version;
  let propsJson = JSON.stringify(cleanProps);
  if (propsJson.length > MAX_PROPS_BYTES) {
    propsJson = JSON.stringify({ truncated: 1 });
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

export async function onRequest(): Response {
  return json(405, { error: 'method_not_allowed' });
}
