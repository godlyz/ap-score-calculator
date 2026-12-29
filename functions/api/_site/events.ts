// POST /api/_site/events — first-party event ingestion for apscorecalculator.store.
//
// Pages Function; answers the live POST that previously got 405 and writes one
// row per event into the D1 database bound as DB (table shipsite_events).
//
// Contract (owner-accounts.md, "Events"):
// - Accepts the kit's single {name, path, props, sid}; sid may be empty in
//   aggregate mode.
// - Refuses server-only funnel names (checkout_started, checkout_completed,
//   checkout_error, checkout_expired, payment_failed, purchase, refund,
//   paid_task) with 400 and stores nothing: a browser can send anything, and a
//   payment the page reported is no payment. Only Worker code writes those
//   names, with evs_ ids (see src/events/ship-events.js).
// - Build markers are first-party: stored props carry site_version_id from
//   env.SHIPSITE_EVENT_VERSION or the deployment's immutable 40-hex lowercase
//   commit as site_commit_sha — never a browser claim, never inferred from
//   time, branch or request data.
// - occurred_at is the Worker's ISO time; ids are fresh evt_ + 16 lowercase
//   hex; rows are insert-only (no delete trigger; a 90-day purge needs
//   separate owner consent).

import {
  EVENT_NAME_RE,
  SERVER_ONLY_EVENTS,
  SID_RE,
  allowPerVisitor,
  isValidEventPath,
  markerProps,
  recordBrowserEvent,
} from '../../../src/events/ship-events.js';

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });
}

export async function onRequestPost(context) {
  const { request, env } = context;

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: 'invalid_json' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return jsonResponse({ ok: false, error: 'invalid_body' }, 400);
  }

  const name = typeof body.name === 'string' ? body.name : '';
  if (!EVENT_NAME_RE.test(name)) {
    return jsonResponse({ ok: false, error: 'invalid_name' }, 400);
  }
  if (SERVER_ONLY_EVENTS.includes(name)) {
    // Refuse and store nothing: pages must never be able to forge payments or
    // checkouts. run_qa_checks expects exactly this 400 for checkout_completed.
    return jsonResponse({ ok: false, error: 'server_only_event' }, 400);
  }
  const path = isValidEventPath(body.path) ? body.path : '';
  if (!path) {
    return jsonResponse({ ok: false, error: 'invalid_path' }, 400);
  }
  const sid = typeof body.sid === 'string' ? body.sid : '';
  if (sid !== '' && !SID_RE.test(sid)) {
    return jsonResponse({ ok: false, error: 'invalid_sid' }, 400);
  }

  const db = env && env.DB;
  if (!db) {
    return jsonResponse({ ok: false, error: 'event_storage_unavailable' }, 503);
  }

  // Rate-limit per visitor: QA's x-shipsite-qa-visit header when present,
  // else the consented visit id, else the connecting IP. The key stays in
  // isolate memory only and is never stored with the events.
  const visitorKey =
    request.headers.get('x-shipsite-qa-visit') || sid || request.headers.get('cf-connecting-ip') || 'unknown';
  if (!allowPerVisitor(visitorKey)) {
    return jsonResponse({ ok: false, error: 'rate_limited' }, 429);
  }

  // Shipsite's own checks (and every automated browser) carry one of these
  // headers; the stored row is then marked props.probe = 1 and never counted.
  const probe = Boolean(request.headers.get('x-shipsite-probe') || request.headers.get('x-shipsite-qa-visit'));

  let stored;
  try {
    stored = await recordBrowserEvent(db, env, { name, path, props: body.props, sid, probe });
  } catch (err) {
    if (err && err.code === 'server_only_event') {
      return jsonResponse({ ok: false, error: 'server_only_event' }, 400);
    }
    return jsonResponse({ ok: false, error: 'storage_failed' }, 500);
  }

  // Echo the sanitized row so a local replay can show the stored first-party
  // marker and confirm a forged client commit was dropped, without reading
  // production data.
  return jsonResponse({
    ok: true,
    id: stored.id,
    stored: {
      name: stored.name,
      path: stored.path,
      props: stored.props,
      occurred_at: stored.occurred_at,
      sid: stored.sid,
    },
  });
}

// Trusted build marker for local replay verification, without production
// traffic: replay POSTs against this route (with a forged
// props.site_commit_sha / site_version_id) and compares the stored marker in
// the response with what GET reports for the same deployment. Stored rows
// carry only the first-party value reported here — a forged client commit can
// never label an event.
export async function onRequestGet(context) {
  const env = (context && context.env) || {};
  return jsonResponse({
    ok: true,
    route: '/api/_site/events',
    methods: ['GET', 'POST'],
    marker: markerProps(env),
    server_only_events: SERVER_ONLY_EVENTS,
  });
}
