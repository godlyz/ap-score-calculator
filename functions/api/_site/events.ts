// Shipsite first-party measurement intake: POST /api/_site/events
//
// The measurement kit posts one event as {name, path, props, sid}. This
// function validates the payload, inserts it into the shipsite_events table
// of this site's D1 database, and answers 2xx. Refused payloads answer 4xx,
// never 404.
//
// Server-only funnel rows (checkout_started, checkout_completed,
// checkout_expired, checkout_error, payment_failed, purchase, refund,
// paid_task) are written only by Worker/payment code with "evs_" + 16
// lowercase hex ids. A browser claim of those names is refused with 400 and
// stores nothing: a payment the page reports is no payment.
//
// Build markers stay first-party: a browser-supplied site_commit_sha is
// never stored. Rows are stamped with the trusted deployment commit
// (CF_PAGES_COMMIT_SHA) when available and omitted otherwise — never
// inferred from time, branch, or the request. The kit's first-party
// site_version_id prop is preserved as sent.
//
// No delete triggers: the 90-day purge is a separate job that requires
// explicit owner consent and never runs as part of setup.

interface D1PreparedStatementLike {
  bind(...values: unknown[]): { run(): Promise<unknown> };
}

interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

interface EventEnv {
  DB?: D1DatabaseLike;
  CF_PAGES_COMMIT_SHA?: string;
  [key: string]: unknown;
}

interface EventContext {
  request: Request;
  env: EventEnv;
}

interface EventBody {
  name?: unknown;
  path?: unknown;
  props?: unknown;
  sid?: unknown;
}

const SERVER_ONLY_EVENT_NAMES = new Set([
  'checkout_started',
  'checkout_completed',
  'checkout_expired',
  'checkout_error',
  'payment_failed',
  'purchase',
  'refund',
  'paid_task'
]);

const EVENT_NAME_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;
const COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/;
const MAX_PATH_LENGTH = 200;
const MAX_SID_LENGTH = 32;
const MAX_PROPS_JSON_LENGTH = 1024;
const RATE_LIMIT_MAX_EVENTS = 120;
const RATE_LIMIT_WINDOW_MS = 60000;
const RATE_BUCKETS_MAX_KEYS = 10000;

// Per-isolate fixed window. Keyed by the QA visit header when present, then
// the visitor IP, so one visitor cannot flood the events table.
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function jsonResponse(payload: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store'
    }
  });
}

function randomHex(length: number): string {
  const bytes = new Uint8Array(Math.ceil(length / 2));
  crypto.getRandomValues(bytes);
  let hex = '';
  for (const byte of bytes) hex += byte.toString(16).padStart(2, '0');
  return hex.slice(0, length);
}

function pickDatabase(env: EventEnv): D1DatabaseLike | null {
  if (env.DB) return env.DB;
  // The events binding may carry another name on an existing deploy. Never
  // touch BILLING_DB, a preview database, or another site's database.
  for (const [key, value] of Object.entries(env)) {
    if (key === 'BILLING_DB') continue;
    if (value && typeof value === 'object' && typeof (value as D1DatabaseLike).prepare === 'function') {
      return value as D1DatabaseLike;
    }
  }
  return null;
}

function shortString(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return trimmed !== '' && trimmed.length <= maxLength ? trimmed : '';
}

function serializeProps(props: Record<string, unknown>): string | null {
  let json: string;
  try {
    json = JSON.stringify(props);
  } catch {
    return null;
  }
  return json.length <= MAX_PROPS_JSON_LENGTH ? json : null;
}

function rateLimited(key: string): boolean {
  const now = Date.now();
  if (rateBuckets.size > RATE_BUCKETS_MAX_KEYS) {
    for (const [bucketKey, bucket] of rateBuckets) {
      if (bucket.resetAt <= now) rateBuckets.delete(bucketKey);
    }
  }
  const bucket = rateBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    rateBuckets.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return false;
  }
  bucket.count += 1;
  return bucket.count > RATE_LIMIT_MAX_EVENTS;
}

function trustedCommitSha(env: EventEnv): string | null {
  // First-party only: the commit of the deployment that is actually running.
  const commit = typeof env.CF_PAGES_COMMIT_SHA === 'string' ? env.CF_PAGES_COMMIT_SHA.trim().toLowerCase() : '';
  return COMMIT_SHA_PATTERN.test(commit) ? commit : null;
}

export const onRequestPost = async (context: EventContext): Promise<Response> => {
  const database = pickDatabase(context.env);
  if (!database) {
    return jsonResponse({ error: 'event storage binding missing' }, 503);
  }

  let body: EventBody;
  try {
    body = (await context.request.json()) as EventBody;
  } catch {
    return jsonResponse({ error: 'invalid JSON body' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse({ error: 'expected a single {name, path, props, sid} event' }, 400);
  }

  const name = typeof body.name === 'string' ? body.name : '';
  if (!EVENT_NAME_PATTERN.test(name)) {
    return jsonResponse({ error: 'invalid event name' }, 400);
  }
  if (SERVER_ONLY_EVENT_NAMES.has(name)) {
    return jsonResponse({ error: 'server-only event name' }, 400);
  }

  const path = shortString(body.path, MAX_PATH_LENGTH);
  if (!path.startsWith('/')) {
    return jsonResponse({ error: 'invalid path' }, 400);
  }

  if (
    body.props !== undefined &&
    body.props !== null &&
    (typeof body.props !== 'object' || Array.isArray(body.props))
  ) {
    return jsonResponse({ error: 'props must be an object' }, 400);
  }
  const props: Record<string, unknown> = { ...((body.props ?? {}) as Record<string, unknown>) };
  // Automated probe/qa visits are marked in props so Shipsite never counts them.
  if (
    props.probe === undefined &&
    (context.request.headers.get('x-shipsite-probe') === '1' || context.request.headers.get('x-shipsite-qa-visit'))
  ) {
    props.probe = 1;
  }
  // Keep build markers first-party: overwrite any browser-supplied commit
  // with the trusted deployment commit, or drop the claim when none exists.
  const commitSha = trustedCommitSha(context.env);
  if (commitSha) {
    props.site_commit_sha = commitSha;
  } else {
    delete props.site_commit_sha;
  }
  const propsJson = serializeProps(props);
  if (propsJson === null) {
    return jsonResponse({ error: 'props too large' }, 400);
  }

  // sid exists only in the consented "session" mode; it is empty in
  // aggregate mode. Stored as the page sent it.
  const sid = shortString(body.sid, MAX_SID_LENGTH);

  const visitorKey =
    context.request.headers.get('x-shipsite-qa-visit') ||
    context.request.headers.get('cf-connecting-ip') ||
    'anonymous';
  if (rateLimited(visitorKey)) {
    return jsonResponse({ error: 'rate limited' }, 429);
  }

  const id = `evt_${randomHex(16)}`;
  const occurredAt = new Date().toISOString();
  try {
    await database
      .prepare('INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(id, name, path, propsJson, occurredAt, sid)
      .run();
  } catch {
    return jsonResponse({ error: 'event storage failed' }, 503);
  }

  return jsonResponse({ ok: true, id }, 202);
};
