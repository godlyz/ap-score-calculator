/**
 * POST /api/_site/events — first-party event intake for shipsite_events (D1).
 *
 * Contract (Shipsite plan, "Events"):
 * - Accepts the measurement kit's single { name, path, props, sid } body.
 *   sid stays empty in aggregate mode; only a consented session id (16 hex)
 *   is ever stored, and nothing else about the visitor.
 * - ids: browser-sourced rows use "evt_" + 16 lowercase hex. Server-written
 *   rows (checkout_started after checkout creation, verified purchase/refund,
 *   paid_task, checkout_completed, checkout_error, checkout_expired,
 *   payment_failed) belong to the server's own code with "evs_" + 16 lowercase
 *   hex ids; this route refuses those names with HTTP 400 and stores nothing,
 *   so a payment the page reports is never recorded as one.
 * - Build markers stay first-party: any browser-claimed site_version_id or
 *   site_commit_sha is discarded. The server stamps props.site_version_id
 *   from env.SHIPSITE_EVENT_VERSION when available, else the trusted
 *   deployment commit (env.CF_PAGES_COMMIT_SHA, validated 40-hex lowercase)
 *   as props.site_commit_sha; when neither exists nothing is inferred (never
 *   from time, branch or request) and the marker is omitted.
 * - Events marked x-shipsite-probe: 1 or x-shipsite-qa-visit are stored with
 *   props.probe = 1 so automated checks never count as real traffic.
 *
 * Local replay (no production traffic):
 *   npx wrangler d1 migrations apply DB --local
 *   npx wrangler pages dev
 *   curl -X POST http://localhost:8788/api/_site/events \
 *     -H 'content-type: application/json' \
 *     -d '{"name":"page_view","path":"/","props":{"site_commit_sha":"forged"},"sid":""}'
 *   npx wrangler d1 execute DB --local --command "SELECT id, name, props, sid FROM shipsite_events"
 * Without SHIPSITE_EVENT_VERSION / CF_PAGES_COMMIT_SHA set, the stored props
 * carry no marker at all; with `--binding SHIPSITE_EVENT_VERSION=<trusted>`
 * the row shows only that trusted value, never the forged client claim.
 */

interface D1Prepared {
  bind(...values: unknown[]): { run(): Promise<unknown> };
}

interface D1Binding {
  prepare(query: string): D1Prepared;
}

interface EventEnv {
  DB?: D1Binding;
  SHIPSITE_EVENT_VERSION?: string;
  CF_PAGES_COMMIT_SHA?: string;
}

interface EventContext {
  request: Request;
  env: EventEnv;
}

interface EventBody {
  name: unknown;
  path: unknown;
  props: unknown;
  sid: unknown;
}

const NAME_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;
const PATH_PATTERN = /^\/[^\u0000-\u001f<>"]{0,199}$/;
const SID_PATTERN = /^[0-9a-f]{16}$/;
const COMMIT_PATTERN = /^[0-9a-f]{40}$/;
const PROP_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

/** Written only by the server's own code with "evs_" ids; never accepted from a page. */
const SERVER_ONLY_NAMES: ReadonlySet<string> = new Set([
  'checkout_started',
  'checkout_completed',
  'checkout_error',
  'checkout_expired',
  'payment_failed',
  'purchase',
  'refund',
  'paid_task'
]);

/** Identifier-ish props that must not survive aggregate mode (no consented sid). */
const AGGREGATE_DROP_PROPS: ReadonlySet<string> = new Set(['attempt_id', 'ref', 'sfr']);

const MAX_PATH_LENGTH = 200;
const MAX_PROP_STRING_LENGTH = 120;
const MAX_PROP_KEYS = 12;
const MAX_BODY_BYTES = 4096;
const RATE_LIMIT_PER_WINDOW = 60;
const RATE_WINDOW_MS = 60_000;

const recentVisitorHits = new Map<string, number[]>();

function jsonResponse(status: number, body: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
  });
}

function randomEventId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return `evt_${hex}`;
}

/**
 * The trusted first-party build marker. env.SHIPSITE_EVENT_VERSION wins; otherwise
 * the deployment's immutable commit is used as props.site_commit_sha. Browser
 * claims are never trusted, and nothing is inferred from time, branch or request.
 */
function trustedBuildMarker(env: EventEnv): Record<string, string> {
  const version = typeof env.SHIPSITE_EVENT_VERSION === 'string' ? env.SHIPSITE_EVENT_VERSION.trim() : '';
  if (version && version.length <= 80) return { site_version_id: version };
  const commit = typeof env.CF_PAGES_COMMIT_SHA === 'string' ? env.CF_PAGES_COMMIT_SHA.trim().toLowerCase() : '';
  if (COMMIT_PATTERN.test(commit)) return { site_commit_sha: commit };
  return {};
}

function sanitizeProps(rawProps: unknown, aggregateMode: boolean): Record<string, unknown> {
  const source =
    rawProps && typeof rawProps === 'object' && !Array.isArray(rawProps)
      ? (rawProps as Record<string, unknown>)
      : {};
  const props: Record<string, unknown> = {};
  for (const [rawKey, rawValue] of Object.entries(source)) {
    if (Object.keys(props).length >= MAX_PROP_KEYS) break;
    const key = rawKey.toLowerCase();
    // Build markers are first-party: drop any browser claim; the server re-stamps.
    if (key === 'site_version_id' || key === 'site_commit_sha') continue;
    if (!PROP_KEY_PATTERN.test(key)) continue;
    if (aggregateMode && AGGREGATE_DROP_PROPS.has(key)) continue;
    if (typeof rawValue === 'string') {
      const value = rawValue.slice(0, MAX_PROP_STRING_LENGTH);
      if (value) props[key] = value;
    } else if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
      props[key] = rawValue;
    } else if (typeof rawValue === 'boolean') {
      props[key] = rawValue;
    }
  }
  return props;
}

function normalizePath(rawPath: unknown): string | null {
  if (typeof rawPath !== 'string') return null;
  // Store the page path only: no query string, no fragment, no control characters.
  const pagePath = rawPath.split(/[?#]/, 1)[0].slice(0, MAX_PATH_LENGTH);
  return PATH_PATTERN.test(pagePath) ? pagePath : null;
}

/** Best-effort per-isolate rate limit keyed by QA header, consented sid or connection IP. */
function rateLimited(visitorKey: string, now: number): boolean {
  const windowStart = now - RATE_WINDOW_MS;
  const hits = (recentVisitorHits.get(visitorKey) ?? []).filter((time) => time > windowStart);
  if (hits.length >= RATE_LIMIT_PER_WINDOW) {
    recentVisitorHits.set(visitorKey, hits);
    return true;
  }
  hits.push(now);
  recentVisitorHits.set(visitorKey, hits);
  if (recentVisitorHits.size > 5000) {
    for (const [key, times] of recentVisitorHits) {
      if (times.every((time) => time <= windowStart)) recentVisitorHits.delete(key);
    }
  }
  return false;
}

export async function onRequestPost(context: EventContext): Promise<Response> {
  const { request, env } = context;
  const db = env.DB;
  if (!db) return jsonResponse(503, { error: 'event_storage_unavailable' });

  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) {
    return jsonResponse(413, { error: 'payload_too_large' });
  }

  let body: EventBody;
  try {
    body = (await request.json()) as EventBody;
  } catch {
    return jsonResponse(400, { error: 'invalid_json' });
  }

  const name = typeof body.name === 'string' ? body.name : '';
  if (!NAME_PATTERN.test(name)) return jsonResponse(400, { error: 'invalid_name' });
  if (SERVER_ONLY_NAMES.has(name)) {
    // Stored as nothing: only the server's own code writes these with "evs_" ids.
    return jsonResponse(400, { error: 'server_only_event' });
  }

  const path = normalizePath(body.path);
  if (!path) return jsonResponse(400, { error: 'invalid_path' });

  const sid = typeof body.sid === 'string' && SID_PATTERN.test(body.sid) ? body.sid : '';

  const probeHeader = request.headers.get('x-shipsite-probe');
  const qaVisitHeader = request.headers.get('x-shipsite-qa-visit');
  const probe = Boolean((probeHeader && probeHeader.trim()) || (qaVisitHeader && qaVisitHeader.trim()));

  const now = Date.now();
  const visitorKey = (qaVisitHeader || sid || request.headers.get('cf-connecting-ip') || 'unknown').slice(0, 64);
  if (rateLimited(visitorKey, now)) return jsonResponse(429, { error: 'rate_limited' });

  const props = sanitizeProps(body.props, sid === '');
  // Stamp the trusted deployment marker over the dropped browser claim (or omit it).
  Object.assign(props, trustedBuildMarker(env));
  if (probe) props.probe = 1;

  const id = randomEventId();
  const occurredAt = new Date(now).toISOString();

  try {
    await db
      .prepare('INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(id, name, path, JSON.stringify(props), occurredAt, sid)
      .run();
  } catch {
    return jsonResponse(500, { error: 'event_store_failed' });
  }

  return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
}
