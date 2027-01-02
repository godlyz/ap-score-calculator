import test from 'node:test';
import assert from 'node:assert/strict';
import {
  onRequestPost,
  writeServerEvent,
  resetRateLimitsForTests,
} from '../functions/api/_site/events.js';
import {
  withMeasurementHosts,
  onRequest as middlewareOnRequest,
  MEASUREMENT_HOSTS,
  DEFAULT_PLAUSIBLE_ORIGIN,
} from '../functions/_middleware.js';

function createMockD1() {
  const rows = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() {
              if (
                sql.includes(
                  'INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid)'
                )
              ) {
                const [id, name, path, props, occurred_at, sid] = values;
                rows.push({
                  id,
                  name,
                  path,
                  props: JSON.parse(props),
                  propsRaw: props,
                  occurred_at,
                  sid,
                });
              }
              return { success: true };
            },
          };
        },
      };
    },
  };
  return { db, rows };
}

function makePostRequest(body, headers = {}) {
  return new Request('https://apscorecalculator.store/api/_site/events', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function parseDirective(csp, targetName) {
  const lowerTarget = targetName.toLowerCase();
  for (const part of csp.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const [name, ...sources] = trimmed.split(/\s+/);
    if (name.toLowerCase() === lowerTarget) {
      return sources;
    }
  }
  return null;
}

test('POST /api/_site/events stores browser events with evt_ + 16 hex IDs and trusted SHIPSITE_EVENT_VERSION', async () => {
  resetRateLimitsForTests();
  const { db, rows } = createMockD1();
  const env = {
    DB: db,
    SHIPSITE_EVENT_VERSION: '0196a1b2-c3d4-7eef-8000-123456789abc',
  };

  const request = makePostRequest(
    {
      name: 'page_view',
      path: '/ap-score-calculator-2026/?utm_source=chatgpt.com#top',
      props: {
        entrance: true,
        referrer: 'chatgpt.com',
        utm_source: 'chatgpt.com',
        site_version_id: 'forged-client-version',
        site_commit_sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        email: 'student@example.com',
        attempt_id: '0123456789abcdef',
      },
      sid: '',
    },
    {
      'x-shipsite-version': 'header-forged-version',
      'x-site-commit-sha': 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    }
  );

  const res = await onRequestPost({ request, env });
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.ok, true);
  assert.match(json.id, /^evt_[0-9a-f]{16}$/);
  assert.equal(rows.length, 1);

  const stored = rows[0];
  assert.equal(stored.id, json.id);
  assert.equal(stored.name, 'page_view');
  assert.equal(stored.path, '/ap-score-calculator-2026/');
  assert.equal(stored.sid, '');
  assert.ok(!Number.isNaN(Date.parse(stored.occurred_at)));
  assert.equal(stored.props.entrance, true);
  assert.equal(stored.props.referrer, 'chatgpt.com');
  assert.equal(stored.props.utm_source, 'chatgpt.com');
  assert.equal(
    stored.props.site_version_id,
    '0196a1b2-c3d4-7eef-8000-123456789abc'
  );
  assert.equal('site_commit_sha' in stored.props, false);
  assert.equal('email' in stored.props, false);
  assert.equal('attempt_id' in stored.props, false);
});

test('POST /api/_site/events falls back to trusted 40-hex deployment commit SHA when SHIPSITE_EVENT_VERSION is absent', async () => {
  resetRateLimitsForTests();
  const { db, rows } = createMockD1();
  const trustedSha = '052fadff7e00bda4cc5753ed9b1de9407d43b8e3';
  const env = {
    DB: db,
    CF_PAGES_COMMIT_SHA: trustedSha,
  };

  const request = makePostRequest({
    name: 'task_complete',
    path: '/ap-lang-score-calculator/',
    props: {
      site_version_id: 'forged-ver',
      site_commit_sha: '1111111111111111111111111111111111111111',
    },
  });

  const res = await onRequestPost({ request, env });
  assert.equal(res.status, 200);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].props.site_commit_sha, trustedSha);
  assert.equal('site_version_id' in rows[0].props, false);
});

test('POST /api/_site/events omits build markers when no trusted marker exists and never infers from branch or client claims', async () => {
  resetRateLimitsForTests();
  const { db, rows } = createMockD1();
  const env = {
    DB: db,
    CF_PAGES_BRANCH: 'main',
    SHIPSITE_EVENT_VERSION: 'dev',
    SHIPSITE_COMMIT_SHA: 'not-a-40-hex-sha',
  };

  const request = makePostRequest(
    {
      name: 'export',
      path: '/ap-physics-1-score-calculator/',
      props: {
        site_version_id: 'forged-version-123',
        site_commit_sha: '2222222222222222222222222222222222222222',
        commit_sha: '3333333333333333333333333333333333333333',
      },
    },
    {
      'x-shipsite-version': 'forged-header-version',
      'x-commit-sha': '4444444444444444444444444444444444444444',
    }
  );

  const res = await onRequestPost({ request, env });
  assert.equal(res.status, 200);
  assert.equal(rows.length, 1);
  assert.equal('site_version_id' in rows[0].props, false);
  assert.equal('site_commit_sha' in rows[0].props, false);
  assert.equal('commit_sha' in rows[0].props, false);
});

test('POST /api/_site/events rejects all server-only event names with 400 and writes nothing', async () => {
  resetRateLimitsForTests();
  const { db, rows } = createMockD1();
  const env = {
    DB: db,
    SHIPSITE_EVENT_VERSION: 'ver-trusted-1',
  };

  const serverOnlyNames = [
    'checkout_started',
    'checkout_completed',
    'checkout_expired',
    'checkout_error',
    'payment_failed',
    'purchase',
    'refund',
    'paid_task',
  ];

  for (const [idx, name] of serverOnlyNames.entries()) {
    const request = makePostRequest(
      {
        name,
        path: '/ap-score-calculator-2026/',
        props: {
          plan: 'pro',
          site_version_id: 'forged-version',
          site_commit_sha: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
        },
      },
      { 'x-shipsite-qa-visit': `qa-server-only-${idx}` }
    );

    const res = await onRequestPost({ request, env });
    assert.equal(res.status, 400, `expected 400 for ${name}`);
    const body = await res.json();
    assert.equal(body.ok, false);
    assert.equal(body.error, 'server_only_event');
  }

  assert.equal(rows.length, 0);
});

test('server event writer generates evs_ + 16 hex IDs and ignores forged client commit/version claims', async () => {
  const { db, rows } = createMockD1();
  const trustedSha = '052fadff7e00bda4cc5753ed9b1de9407d43b8e3';
  const forgedRequest = new Request('https://apscorecalculator.store/api/pay/checkout', {
    method: 'POST',
    headers: {
      'x-shipsite-version': 'forged-browser-version',
      'x-site-commit-sha': 'ffffffffffffffffffffffffffffffffffffffff',
      'x-shipsite-commit-sha': 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
      'cf-pages-branch': 'forged-branch',
    },
  });

  // Case 1: trusted SHIPSITE_EVENT_VERSION present
  const checkoutRow = await writeServerEvent(
    { DB: db, SHIPSITE_EVENT_VERSION: 'ver_prod_2026_05' },
    {
      name: 'checkout_started',
      path: '/ap-score-calculator-2026/',
      request: forgedRequest,
      props: {
        plan_id: 'pro-monthly',
        provider: 'stripe',
        site_version_id: 'forged-client-version',
        site_commit_sha: 'cccccccccccccccccccccccccccccccccccccccc',
      },
    }
  );
  assert.match(checkoutRow.id, /^evs_[0-9a-f]{16}$/);
  assert.equal(checkoutRow.props.site_version_id, 'ver_prod_2026_05');
  assert.equal('site_commit_sha' in checkoutRow.props, false);

  // Case 2: only trusted deployment commit present
  const purchaseRow = await writeServerEvent(
    { DB: db, CF_PAGES_COMMIT_SHA: trustedSha },
    {
      name: 'purchase',
      path: '/ap-score-calculator-2026/',
      request: forgedRequest,
      props: {
        plan: 'pro-monthly',
        amount_usd: 9,
        site_version_id: 'forged-client-version',
        site_commit_sha: 'dddddddddddddddddddddddddddddddddddddddd',
      },
    }
  );
  assert.match(purchaseRow.id, /^evs_[0-9a-f]{16}$/);
  assert.equal(purchaseRow.props.site_commit_sha, trustedSha);
  assert.equal('site_version_id' in purchaseRow.props, false);

  // Case 3: no trusted build marker available
  const refundRow = await writeServerEvent(
    { DB: db, CF_PAGES_BRANCH: 'main' },
    {
      name: 'refund',
      path: '/ap-score-calculator-2026/',
      request: forgedRequest,
      props: {
        plan: 'pro-monthly',
        amount_usd: 9,
        site_version_id: 'forged-client-version',
        site_commit_sha: '9999999999999999999999999999999999999999',
      },
    }
  );
  assert.match(refundRow.id, /^evs_[0-9a-f]{16}$/);
  assert.equal('site_version_id' in refundRow.props, false);
  assert.equal('site_commit_sha' in refundRow.props, false);

  assert.equal(rows.length, 3);
  for (const row of rows) {
    assert.match(row.id, /^evs_[0-9a-f]{16}$/);
    assert.notEqual(row.props.site_commit_sha, 'ffffffffffffffffffffffffffffffffffffffff');
    assert.notEqual(row.props.site_commit_sha, 'cccccccccccccccccccccccccccccccccccccccc');
    assert.notEqual(row.props.site_version_id, 'forged-client-version');
  }
});

test('POST /api/_site/events marks probe requests, validates payloads, and rate limits per visitor', async () => {
  resetRateLimitsForTests();
  const { db, rows } = createMockD1();
  const env = { DB: db };

  // Probe header adds probe: 1
  const probeRes = await onRequestPost({
    request: makePostRequest(
      { name: 'page_view', path: '/', props: { entrance: true } },
      {
        'x-shipsite-probe': '1',
        'x-shipsite-qa-visit': 'qa-visit-probe',
      }
    ),
    env,
  });
  assert.equal(probeRes.status, 200);
  assert.equal(rows[0].props.probe, 1);

  // Invalid JSON
  const badJsonRes = await onRequestPost({
    request: makePostRequest('{bad-json', {
      'x-shipsite-qa-visit': 'qa-invalid',
    }),
    env,
  });
  assert.equal(badJsonRes.status, 400);

  // Invalid name
  const badNameRes = await onRequestPost({
    request: makePostRequest(
      { name: 'InvalidName', path: '/', props: {} },
      { 'x-shipsite-qa-visit': 'qa-invalid' }
    ),
    env,
  });
  assert.equal(badNameRes.status, 400);

  // Invalid sid
  const badSidRes = await onRequestPost({
    request: makePostRequest(
      { name: 'page_view', path: '/', props: {}, sid: 'user@example.com' },
      { 'x-shipsite-qa-visit': 'qa-invalid' }
    ),
    env,
  });
  assert.equal(badSidRes.status, 400);

  // Missing DB returns 503
  const noDbRes = await onRequestPost({
    request: makePostRequest(
      { name: 'page_view', path: '/', props: {} },
      { 'x-shipsite-qa-visit': 'qa-no-db' }
    ),
    env: {},
  });
  assert.equal(noDbRes.status, 503);

  // Rate limiting keyed by x-shipsite-qa-visit
  let hit429 = false;
  for (let i = 0; i < 65; i += 1) {
    const res = await onRequestPost({
      request: makePostRequest(
        { name: 'page_view', path: '/', props: {} },
        { 'x-shipsite-qa-visit': 'qa-rate-limit-visitor' }
      ),
      env,
    });
    if (res.status === 429) {
      hit429 = true;
      break;
    }
  }
  assert.equal(hit429, true);
});

test('withMeasurementHosts preserves existing CSP directives and adds all required GA4, GTM, Clarity, Cloudflare Insights, and Plausible origins', async () => {
  const existingCsp =
    "default-src 'self'; script-src 'self' https://www.googletagmanager.com; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' https://www.google-analytics.com; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests";

  const original = new Response('<!doctype html><html></html>', {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'x-frame-options': 'DENY',
      'content-security-policy': existingCsp,
    },
  });

  const updated = withMeasurementHosts(original);
  assert.equal(updated.status, 200);
  assert.equal(updated.headers.get('x-frame-options'), 'DENY');
  assert.equal(await updated.text(), '<!doctype html><html></html>');

  const csp = updated.headers.get('content-security-policy');
  assert.ok(csp);

  const scriptSrc = parseDirective(csp, 'script-src');
  const connectSrc = parseDirective(csp, 'connect-src');
  assert.ok(scriptSrc);
  assert.ok(connectSrc);

  // Preserves existing sources
  assert.ok(scriptSrc.includes("'self'"));
  assert.ok(scriptSrc.includes('https://www.googletagmanager.com'));
  assert.ok(connectSrc.includes("'self'"));
  assert.ok(connectSrc.includes('https://www.google-analytics.com'));

  // Adds every required measurement host to both connect-src and script-src
  for (const host of MEASUREMENT_HOSTS) {
    assert.ok(scriptSrc.includes(host), `script-src missing ${host}`);
    assert.ok(connectSrc.includes(host), `connect-src missing ${host}`);
  }
  assert.ok(scriptSrc.includes(DEFAULT_PLAUSIBLE_ORIGIN));
  assert.ok(connectSrc.includes(DEFAULT_PLAUSIBLE_ORIGIN));

  // Preserves all other directives intact
  assert.deepEqual(parseDirective(csp, 'default-src'), ["'self'"]);
  assert.deepEqual(parseDirective(csp, 'style-src'), ["'self'", "'unsafe-inline'"]);
  assert.deepEqual(parseDirective(csp, 'img-src'), ["'self'", 'data:']);
  assert.deepEqual(parseDirective(csp, 'font-src'), ["'self'", 'data:']);
  assert.deepEqual(parseDirective(csp, 'base-uri'), ["'self'"]);
  assert.deepEqual(parseDirective(csp, 'form-action'), ["'self'"]);
  assert.deepEqual(parseDirective(csp, 'frame-ancestors'), ["'none'"]);
  assert.deepEqual(parseDirective(csp, 'upgrade-insecure-requests'), []);

  // Idempotent: calling again does not duplicate hosts
  const twice = withMeasurementHosts(updated);
  assert.equal(twice.headers.get('content-security-policy'), csp);
});

test('withMeasurementHosts updates script-src-elem when present and middleware onRequest handles missing CSP cleanly', async () => {
  const withElem = new Response('ok', {
    headers: {
      'content-security-policy':
        "default-src 'self'; script-src 'self'; script-src-elem 'self'; connect-src 'self'",
    },
  });
  const elemResult = withMeasurementHosts(withElem);
  const elemCsp = elemResult.headers.get('content-security-policy');
  const scriptSrcElem = parseDirective(elemCsp, 'script-src-elem');
  for (const host of MEASUREMENT_HOSTS) {
    assert.ok(scriptSrcElem.includes(host), `script-src-elem missing ${host}`);
  }

  const noCspResponse = await middlewareOnRequest({
    request: new Request('https://apscorecalculator.store/'),
    env: {},
    next: async () => new Response('<html></html>', { status: 200 }),
  });
  const generatedCsp = noCspResponse.headers.get('content-security-policy');
  assert.ok(generatedCsp);
  for (const host of MEASUREMENT_HOSTS) {
    assert.ok(parseDirective(generatedCsp, 'script-src').includes(host));
    assert.ok(parseDirective(generatedCsp, 'connect-src').includes(host));
  }
});
