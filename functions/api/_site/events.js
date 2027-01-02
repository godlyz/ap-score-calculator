const EVENT_NAME_RE = /^[a-z][a-z0-9_]{1,39}$/;
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/;
const SID_RE = /^[0-9a-f]{16}$/;
const VERSION_ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,79}$/;
const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f]/;

const MAX_BODY_BYTES = 16 * 1024;
const MAX_PATH_LENGTH = 256;
const MAX_PROP_KEYS = 20;
const MAX_PROP_STRING_LENGTH = 120;
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 60;
const RATE_LIMIT_MAX_ENTRIES = 2_000;

export const SERVER_ONLY_EVENTS = Object.freeze(
  new Set([
    'checkout_started',
    'checkout_completed',
    'checkout_expired',
    'checkout_error',
    'payment_failed',
    'purchase',
    'refund',
    'paid_task',
  ])
);

const CLIENT_BUILD_MARKER_KEYS = new Set([
  'site_version_id',
  'site_commit_sha',
  'commit_sha',
  'git_commit_sha',
  'version_id',
  'worker_version_id',
  'worker_version',
  'build_sha',
  'build_version',
  'deployment_id',
  'deployment_sha',
  'cf_pages_commit_sha',
  'shipsite_event_version',
]);

const DISALLOWED_PROP_KEYS = new Set([
  ...CLIENT_BUILD_MARKER_KEYS,
  'email',
  'user',
  'user_id',
  'userid',
  'ip',
  'client_ip',
  'cookie',
  'cookies',
  'token',
  'access_token',
  'secret',
  'authorization',
  'password',
  'phone',
  'name',
  'full_name',
  'address',
  'order_id',
  'checkout_id',
  'checkout_url',
  'checkout_ref',
  'sid',
  'session_id',
  'ref',
]);

const DISALLOWED_VERSIONS = new Set([
  'unknown',
  'none',
  'null',
  'undefined',
  'dev',
  'development',
  'local',
  'preview',
  'staging',
  'test',
  'latest',
  'head',
  'main',
  'master',
  'branch',
]);

const TRUSTED_COMMIT_ENV_KEYS = [
  'SHIPSITE_COMMIT_SHA',
  'SHIPSITE_EVENT_COMMIT_SHA',
  'CF_PAGES_COMMIT_SHA',
];

const rateLimitBuckets = new Map();

function generateEventId(prefix) {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, '0');
  }
  return `${prefix}${hex}`;
}

function jsonResponse(payload, status) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isProbeRequest(request) {
  if (!request || !request.headers) return false;
  const probe = request.headers.get('x-shipsite-probe');
  if (probe === '1' || probe === 'true') return true;
  const qaVisit = request.headers.get('x-shipsite-qa-visit');
  return Boolean(qaVisit && qaVisit.trim());
}

function sanitizePath(rawPath) {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/')) return null;
  const clean = trimmed.split(/[?#]/, 1)[0];
  if (!clean || clean.length > MAX_PATH_LENGTH || CONTROL_CHAR_RE.test(clean)) {
    return null;
  }
  return clean;
}

function normalizeSid(rawSid) {
  if (rawSid === undefined || rawSid === null || rawSid === '') {
    return { ok: true, sid: '' };
  }
  if (typeof rawSid !== 'string') {
    return { ok: false, sid: '' };
  }
  const trimmed = rawSid.trim();
  if (trimmed === '') {
    return { ok: true, sid: '' };
  }
  if (!SID_RE.test(trimmed)) {
    return { ok: false, sid: '' };
  }
  return { ok: true, sid: trimmed };
}

export function resolveTrustedBuildMarker(env) {
  if (!env || typeof env !== 'object') {
    return {};
  }

  if (typeof env.SHIPSITE_EVENT_VERSION === 'string') {
    const version = env.SHIPSITE_EVENT_VERSION.trim();
    if (COMMIT_SHA_RE.test(version)) {
      return { site_commit_sha: version };
    }
    if (
      VERSION_ID_RE.test(version) &&
      !DISALLOWED_VERSIONS.has(version.toLowerCase())
    ) {
      return { site_version_id: version };
    }
  }

  for (const key of TRUSTED_COMMIT_ENV_KEYS) {
    if (typeof env[key] === 'string') {
      const sha = env[key].trim();
      if (COMMIT_SHA_RE.test(sha)) {
        return { site_commit_sha: sha };
      }
    }
  }

  return {};
}

function sanitizeProps(rawProps, { sid, request }) {
  const clean = {};
  let count = 0;

  if (isPlainObject(rawProps)) {
    for (const [rawKey, value] of Object.entries(rawProps)) {
      if (count >= MAX_PROP_KEYS) break;
      if (typeof rawKey !== 'string') continue;
      const key = rawKey.trim();
      const lowerKey = key.toLowerCase();
      if (
        !key ||
        key.length > 40 ||
        !/^[a-zA-Z0-9_]+$/.test(key) ||
        CLIENT_BUILD_MARKER_KEYS.has(lowerKey) ||
        DISALLOWED_PROP_KEYS.has(lowerKey)
      ) {
        continue;
      }
      if (!sid && lowerKey === 'attempt_id') {
        continue;
      }

      if (typeof value === 'boolean') {
        clean[key] = value;
        count += 1;
      } else if (typeof value === 'number') {
        if (Number.isFinite(value)) {
          clean[key] = value;
          count += 1;
        }
      } else if (typeof value === 'string') {
        const trimmed = value.trim();
        if (
          !trimmed ||
          trimmed.length > MAX_PROP_STRING_LENGTH ||
          CONTROL_CHAR_RE.test(trimmed) ||
          trimmed.includes('@') ||
          trimmed.includes('://')
        ) {
          continue;
        }
        clean[key] = trimmed;
        count += 1;
      }
    }
  }

  if (
    isProbeRequest(request) ||
    rawProps?.probe === 1 ||
    rawProps?.probe === true ||
    rawProps?.probe === '1'
  ) {
    clean.probe = 1;
  }

  return clean;
}

function attachTrustedBuildMarker(props, env) {
  const marker = resolveTrustedBuildMarker(env);
  if (marker.site_version_id) {
    props.site_version_id = marker.site_version_id;
  } else if (marker.site_commit_sha) {
    props.site_commit_sha = marker.site_commit_sha;
  }
  return props;
}

function checkRateLimit(request, nowMs = Date.now()) {
  const headers = request?.headers;
  let visitorKey = 'anon';
  if (headers) {
    const qaVisit = headers.get('x-shipsite-qa-visit')?.trim();
    const cfIp = headers.get('cf-connecting-ip')?.trim();
    const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
    if (qaVisit) {
      visitorKey = `qa:${qaVisit.slice(0, 128)}`;
    } else if (cfIp) {
      visitorKey = `ip:${cfIp}`;
    } else if (forwarded) {
      visitorKey = `ip:${forwarded}`;
    }
  }

  const cutoff = nowMs - RATE_LIMIT_WINDOW_MS;
  if (rateLimitBuckets.size > RATE_LIMIT_MAX_ENTRIES) {
    for (const [key, timestamps] of rateLimitBuckets.entries()) {
      const recent = timestamps.filter((ts) => ts > cutoff);
      if (recent.length === 0) {
        rateLimitBuckets.delete(key);
      } else {
        rateLimitBuckets.set(key, recent);
      }
    }
  }

  const recent = (rateLimitBuckets.get(visitorKey) || []).filter(
    (ts) => ts > cutoff
  );
  if (recent.length >= RATE_LIMIT_MAX_REQUESTS) {
    rateLimitBuckets.set(visitorKey, recent);
    return false;
  }
  recent.push(nowMs);
  rateLimitBuckets.set(visitorKey, recent);
  return true;
}

export function resetRateLimitsForTests() {
  rateLimitBuckets.clear();
}

async function insertEventRow(db, row) {
  await db
    .prepare(
      'INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?1, ?2, ?3, ?4, ?5, ?6)'
    )
    .bind(
      row.id,
      row.name,
      row.path,
      JSON.stringify(row.props),
      row.occurred_at,
      row.sid
    )
    .run();
}

export async function writeServerEvent(
  env,
  { name, path, props = {}, sid = '', request = null, occurredAt } = {}
) {
  if (!env || !env.DB || typeof env.DB.prepare !== 'function') {
    throw new Error('event_storage_unavailable');
  }
  if (typeof name !== 'string' || !EVENT_NAME_RE.test(name)) {
    throw new Error('invalid_event_name');
  }
  const cleanPath = sanitizePath(path);
  if (!cleanPath) {
    throw new Error('invalid_path');
  }
  const sidResult = normalizeSid(sid);
  if (!sidResult.ok) {
    throw new Error('invalid_sid');
  }

  const cleanProps = sanitizeProps(props, { sid: sidResult.sid, request });
  attachTrustedBuildMarker(cleanProps, env);

  const row = {
    id: generateEventId('evs_'),
    name,
    path: cleanPath,
    props: cleanProps,
    occurred_at: occurredAt || new Date().toISOString(),
    sid: sidResult.sid,
  };

  await insertEventRow(env.DB, row);
  return row;
}

export async function onRequestPost(context) {
  const { request, env } = context || {};
  if (!request) {
    return jsonResponse({ ok: false, error: 'missing_request' }, 400);
  }
  if (request.method && request.method.toUpperCase() !== 'POST') {
    return jsonResponse({ ok: false, error: 'method_not_allowed' }, 405);
  }

  if (!checkRateLimit(request)) {
    return jsonResponse({ ok: false, error: 'rate_limited' }, 429);
  }

  let rawBody;
  try {
    rawBody = await request.text();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_body' }, 400);
  }

  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, error: 'payload_too_large' }, 413);
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400);
  }

  if (!isPlainObject(payload)) {
    return jsonResponse({ ok: false, error: 'invalid_payload' }, 400);
  }

  const name = typeof payload.name === 'string' ? payload.name.trim() : '';
  if (!EVENT_NAME_RE.test(name)) {
    return jsonResponse({ ok: false, error: 'invalid_event_name' }, 400);
  }

  if (SERVER_ONLY_EVENTS.has(name)) {
    return jsonResponse({ ok: false, error: 'server_only_event' }, 400);
  }

  const cleanPath = sanitizePath(payload.path);
  if (!cleanPath) {
    return jsonResponse({ ok: false, error: 'invalid_path' }, 400);
  }

  const sidResult = normalizeSid(payload.sid);
  if (!sidResult.ok) {
    return jsonResponse({ ok: false, error: 'invalid_sid' }, 400);
  }

  if (payload.props !== undefined && payload.props !== null && !isPlainObject(payload.props)) {
    return jsonResponse({ ok: false, error: 'invalid_props' }, 400);
  }

  const db = env?.DB;
  if (!db || typeof db.prepare !== 'function') {
    return jsonResponse({ ok: false, error: 'event_storage_unavailable' }, 503);
  }

  const cleanProps = sanitizeProps(payload.props, {
    sid: sidResult.sid,
    request,
  });
  attachTrustedBuildMarker(cleanProps, env);

  const id = generateEventId('evt_');
  const occurredAt = new Date().toISOString();

  try {
    await insertEventRow(db, {
      id,
      name,
      path: cleanPath,
      props: cleanProps,
      occurred_at: occurredAt,
      sid: sidResult.sid,
    });
  } catch {
    return jsonResponse({ ok: false, error: 'event_storage_error' }, 500);
  }

  return jsonResponse({ ok: true, id }, 200);
}
