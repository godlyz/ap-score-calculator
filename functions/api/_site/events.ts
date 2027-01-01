// Shipsite first-party measurement intake: POST /api/_site/events
//
// The measurement kit posts one event as {name, path, props, sid}. This
// function validates the payload, inserts it into the shipsite_events table
// of this site's D1 database, and answers 2xx. Refused payloads answer 4xx,
// never 404.
//
// All shared rules — event name validation, the server-only refusal, the
// first-party build marker, id generation, and the insert itself — live in
// src/events-markers.js so this endpoint and the server-only writers
// (checkout_started, purchase, refund, ...) report events exactly the same
// way. Browser rows use "evt_" + 16 lowercase hex ids; server-only funnel
// rows use "evs_" ids written only by Worker/payment code and are refused
// here with 400, storing nothing: a payment the page reports is no payment.
//
// Build markers stay first-party: a browser-supplied site_commit_sha or
// site_version_id claim is never stored as sent. Rows are stamped from
// env.SHIPSITE_EVENT_VERSION (the deployed build) or the deployment's
// immutable 40-hex lowercase commit, and the marker is omitted when neither
// exists — never inferred from time, branch, or the request.
//
// No delete triggers: the 90-day purge is a separate job that requires
// explicit owner consent and never runs as part of setup.

import {
  insertEventRow,
  isServerOnlyEventName,
  isValidEventName,
  newBrowserEventId,
  stampBuildMarker
} from '../../../src/events-markers.js';

interface D1PreparedStatementLike {
  bind(...values: unknown[]): { run(): Promise<unknown> };
}

interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
}

interface EventEnv {
  DB?: D1DatabaseLike;
  SHIPSITE_EVENT_VERSION?: string;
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

  // First-party browser names: the plan's key events plus page_view and the
  // other allowed funnel names. Server-only names are refused below.
  const name = typeof body.name === 'string' ? body.name : '';
  if (!isValidEventName(name)) {
    return jsonResponse({ error: 'invalid event name' }, 400);
  }
  if (isServerOnlyEventName(name)) {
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
  // First-party marker only: the shared helper drops every browser-supplied
  // commit/version claim and stamps the trusted deployment marker, omitting
  // it entirely when this deployment carries none. A forged client commit
  // can never label a stored row.
  stampBuildMarker(props, context.env);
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

  const row = {
    id: newBrowserEventId(),
    name,
    path,
    props: propsJson,
    occurredAt: new Date().toISOString(),
    sid
  };
  try {
    await insertEventRow(database, row);
  } catch {
    return jsonResponse({ error: 'event storage failed' }, 503);
  }

  return jsonResponse({ ok: true, id: row.id }, 202);
};
