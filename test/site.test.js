import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  analyticsTags,
  buildEventPayload,
  buildMeasurementClientScript,
  buildVendorEventProps,
  resolveBuildMarker,
  sanitizeBuildMarker,
  sitePages
} from '../src/site.js';
import { buildStudyPlan, calculateScore, subjects } from '../src/scoreEngine.js';

function createBrowserMock({
  hostname = 'apscorecalculator.store',
  pathname = '/',
  search = '',
  referrer = '',
  navigationType = 'navigate',
  doNotTrack = null,
  globalPrivacyControl = false,
  fetchImpl = null,
  subjectSlug = null
} = {}) {
  const createdScripts = [];
  const headChildren = [];
  const fetchCalls = [];
  const beaconCalls = [];
  const winListeners = {};
  const docListeners = {};
  let nextTimerId = 1;
  const timers = new Map();

  const mockHead = {
    appendChild(node) {
      node.parentNode = mockHead;
      headChildren.push(node);
      return node;
    },
    insertBefore(node, refNode) {
      node.parentNode = mockHead;
      const idx = headChildren.indexOf(refNode);
      if (idx >= 0) headChildren.splice(idx, 0, node);
      else headChildren.push(node);
      return node;
    }
  };

  function makeScriptElement() {
    const attrs = {};
    return {
      tagName: 'SCRIPT',
      async: false,
      defer: false,
      src: '',
      parentNode: null,
      setAttribute(name, value) {
        attrs[name] = String(value);
        if (name === 'src') this.src = String(value);
      },
      getAttribute(name) {
        return attrs[name] ?? null;
      },
      attrs
    };
  }

  headChildren.push({
    tagName: 'SCRIPT',
    src: `https://www.googletagmanager.com/gtag/js?id=${analyticsTags.ga4}`,
    parentNode: mockHead,
    getAttribute(name) {
      return name === 'src' ? this.src : null;
    }
  });

  let calcRoot = null;
  if (subjectSlug) {
    const subject = subjects.find((item) => item.slug === subjectSlug);
    assert(subject, `unknown subjectSlug ${subjectSlug}`);
    const inputs = subject.sections.map((section) => {
      const inputListeners = {};
      return {
        dataset: { key: section.key, max: String(section.max) },
        value: '',
        listeners: inputListeners,
        addEventListener(type, fn) {
          inputListeners[type] = inputListeners[type] || [];
          inputListeners[type].push(fn);
        },
        fire(type) {
          for (const fn of inputListeners[type] || []) fn({ target: this });
        },
        closest() {
          return { querySelector: () => ({ textContent: section.label }) };
        },
        previousElementSibling: { textContent: section.label }
      };
    });
    const elements = {
      '[data-result-score]': { textContent: '' },
      '[data-result-composite]': { textContent: '' },
      '[data-result-needed]': { innerHTML: '' },
      '[data-result-explanation]': { textContent: '' },
      '[data-validation-message]': { hidden: true, textContent: '' }
    };
    calcRoot = {
      ownerDocument: null,
      dataset: { subject: JSON.stringify(subject) },
      attrs: {},
      setAttribute(name, value) {
        this.attrs[name] = String(value);
      },
      querySelectorAll(selector) {
        return selector === 'input' ? inputs : [];
      },
      querySelector(selector) {
        return elements[selector] || null;
      },
      inputs,
      elements
    };
  }

  const mockDoc = {
    head: mockHead,
    documentElement: { dataset: {}, appendChild: mockHead.appendChild },
    referrer,
    listeners: docListeners,
    addEventListener(type, fn) {
      docListeners[type] = docListeners[type] || [];
      docListeners[type].push(fn);
    },
    createElement(tag) {
      assert.equal(tag.toLowerCase(), 'script');
      const el = makeScriptElement();
      createdScripts.push(el);
      return el;
    },
    getElementsByTagName(tag) {
      if (String(tag).toLowerCase() === 'script') return headChildren;
      return [];
    },
    querySelector(selector) {
      if (selector === '[data-calculator]') return calcRoot;
      if (selector.includes('clarity.ms/tag/')) {
        return headChildren.find((el) => String(el.src || '').includes('clarity.ms/tag/')) || null;
      }
      if (selector.includes('data-domain=') || selector.includes('plausible')) {
        return headChildren.find((el) => el.getAttribute && el.getAttribute('data-domain')) || null;
      }
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-calculator]') return calcRoot ? [calcRoot] : [];
      return [];
    }
  };
  if (calcRoot) calcRoot.ownerDocument = mockDoc;

  const defaultFetch = async (url, init = {}) => {
    fetchCalls.push({ url, init });
    return { ok: true, status: 204, json: async () => ({ ok: true }) };
  };

  const navigatorObj = {
    doNotTrack,
    globalPrivacyControl,
    sendBeacon(url, data) {
      beaconCalls.push({ url, data });
      return true;
    }
  };

  const mockWin = {
    location: { hostname, pathname, search },
    document: mockDoc,
    navigator: navigatorObj,
    performance: {
      getEntriesByType(type) {
        return type === 'navigation' ? [{ type: navigationType }] : [];
      }
    },
    listeners: winListeners,
    addEventListener(type, fn) {
      winListeners[type] = winListeners[type] || [];
      winListeners[type].push(fn);
    },
    fire(type, event = {}) {
      for (const fn of winListeners[type] || []) fn(event);
    },
    dataLayer: []
  };
  mockWin.window = mockWin;

  const flushTimers = () => {
    const pending = [...timers.values()];
    timers.clear();
    for (const fn of pending) fn();
  };

  const sandbox = {
    window: mockWin,
    document: mockDoc,
    navigator: navigatorObj,
    URL,
    URLSearchParams,
    Blob,
    Date,
    Math,
    JSON,
    Object,
    Array,
    Set,
    Number,
    String,
    Boolean,
    Promise,
    RegExp,
    Error,
    encodeURIComponent,
    fetch: fetchImpl || defaultFetch,
    setTimeout(fn) {
      const id = nextTimerId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    requestAnimationFrame() {
      return 0;
    },
    __scoreEngine: { buildStudyPlan, calculateScore }
  };

  return { sandbox, window: mockWin, document: mockDoc, navigator: navigatorObj, fetchCalls, beaconCalls, createdScripts, headChildren, calcRoot, flushTimers };
}

test('analyticsTags and first-party build marker validation enforce strict payload formatting', () => {
  assert.deepEqual(analyticsTags, {
    ga4: 'G-8YKL96LGT4',
    clarity: '101yeq5gear',
    plausible: {
      src: 'https://plausible.shipsolo.io/js/script.js',
      domain: 'apscorecalculator.store'
    }
  });

  assert.deepEqual(resolveBuildMarker({}), {});
  assert.deepEqual(resolveBuildMarker({ SHIPSITE_EVENT_VERSION: 'ver_2026_05' }), { site_version_id: 'ver_2026_05' });
  assert.deepEqual(
    resolveBuildMarker({
      SHIPSITE_EVENT_VERSION: 'ver_2026_05',
      CF_PAGES_COMMIT_SHA: '052FADFF7E00BDA4CC5753ED9B1DE9407D43B8E3'
    }),
    { site_version_id: 'ver_2026_05' }
  );
  assert.deepEqual(
    resolveBuildMarker({ CF_PAGES_COMMIT_SHA: '052FADFF7E00BDA4CC5753ED9B1DE9407D43B8E3' }),
    { site_commit_sha: '052fadff7e00bda4cc5753ed9b1de9407d43b8e3' }
  );
  assert.deepEqual(
    resolveBuildMarker({ SHIPSITE_EVENT_VERSION: 'bad version!', CF_PAGES_COMMIT_SHA: 'main' }),
    {}
  );
  assert.deepEqual(
    resolveBuildMarker({ CF_PAGES_COMMIT_SHA: '052fadff7e00' }),
    {}
  );
  assert.deepEqual(sanitizeBuildMarker({ site_version_id: '../evil' }), {});

  const withVersion = buildEventPayload({
    name: 'page_view',
    path: '/apush-score-calculator/?utm_source=chatgpt.com&secret=drop#calculator',
    props: {
      entrance: true,
      referrer: 'chatgpt.com',
      utm_source: 'chatgpt.com',
      utm_medium: 'referral',
      utm_campaign: 'ap2026',
      utm_content: 'hero_cta',
      email: 'student@example.com',
      site_version_id: 'forged-version',
      site_commit_sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
    },
    sid: 'should-be-dropped',
    buildMarker: { site_version_id: 'ver_2026_05' }
  });
  assert.deepEqual(withVersion, {
    name: 'page_view',
    path: '/apush-score-calculator/',
    props: {
      entrance: true,
      referrer: 'chatgpt.com',
      utm_source: 'chatgpt.com',
      utm_medium: 'referral',
      utm_campaign: 'ap2026',
      utm_content: 'hero_cta',
      site_version_id: 'ver_2026_05'
    },
    sid: ''
  });

  const withoutMarker = buildEventPayload({
    name: 'task_start',
    path: '/apush-score-calculator/',
    props: {
      subject: 'apush',
      lane: 'device',
      site_version_id: 'forged-version',
      site_commit_sha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      probe: true
    },
    buildMarker: {}
  });
  assert.deepEqual(withoutMarker, {
    name: 'task_start',
    path: '/apush-score-calculator/',
    props: {
      subject: 'apush',
      lane: 'device',
      probe: 1
    },
    sid: ''
  });

  for (const forbidden of ['purchase', 'refund', 'paid_task', 'checkout_started', 'checkout_completed', 'checkout_expired', 'payment_failed', 'checkout_error', 'tool_start', 'result', 'upgrade_clicked', 'checkout']) {
    assert.equal(buildEventPayload({ name: forbidden, path: '/', props: {} }), null);
  }

  assert.deepEqual(
    buildVendorEventProps(withVersion.props),
    {
      utm_source: 'chatgpt.com',
      utm_medium: 'referral',
      utm_campaign: 'ap2026',
      utm_content: 'hero_cta'
    }
  );
});

test('production hostnames load Plausible and Clarity via createElement, initialize GA4 once, and respect privacy settings', () => {
  const prodScript = buildMeasurementClientScript({ buildMarker: { site_version_id: 'rel-2026-05' } });
  const prod = createBrowserMock({ hostname: 'apscorecalculator.store', pathname: '/' });
  vm.runInNewContext(prodScript, prod.sandbox);

  assert.equal(prod.createdScripts.length, 2);
  const plausibleScript = prod.createdScripts.find((el) => el.src === 'https://plausible.shipsolo.io/js/script.js');
  const clarityScript = prod.createdScripts.find((el) => el.src === 'https://www.clarity.ms/tag/101yeq5gear');
  const ga4DynamicScript = prod.createdScripts.find((el) => el.src.includes('googletagmanager.com'));
  assert(plausibleScript, 'Plausible script should be created via document.createElement');
  assert.equal(plausibleScript.getAttribute('data-domain'), 'apscorecalculator.store');
  assert.equal(plausibleScript.defer, true);
  assert(clarityScript, 'Clarity script should be created via document.createElement');
  assert.equal(clarityScript.async, true);
  assert.equal(ga4DynamicScript, undefined, 'existing GA4 loader should not be duplicated via createElement');

  const ga4ConfigCalls = prod.window.dataLayer
    .map((entry) => Array.from(entry))
    .filter((entry) => entry[0] === 'config');
  assert.equal(ga4ConfigCalls.length, 1);
  assert.deepEqual(ga4ConfigCalls[0], ['config', 'G-8YKL96LGT4']);

  assert.equal(prod.window.__apAnalytics.initGa4(), false);
  assert.equal(prod.window.__apAnalytics.loadPlausible(), false);
  assert.equal(prod.window.__apAnalytics.loadClarity(), false);
  assert.equal(prod.createdScripts.length, 2);
  assert.equal(
    prod.window.dataLayer.map((entry) => Array.from(entry)).filter((entry) => entry[0] === 'config').length,
    1
  );

  assert.equal(prod.fetchCalls.length, 1);
  assert.equal(prod.fetchCalls[0].url, '/api/_site/events');
  assert.equal(prod.fetchCalls[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(prod.fetchCalls[0].init.body), {
    name: 'page_view',
    path: '/',
    props: { entrance: true, site_version_id: 'rel-2026-05' },
    sid: ''
  });
  assert.deepEqual(JSON.parse(JSON.stringify(prod.window.__shipsiteEvents[0])).name, 'page_view');

  const gtagEvents = prod.window.dataLayer.map((entry) => Array.from(entry)).filter((entry) => entry[0] === 'event');
  assert.equal(gtagEvents.length, 1);
  assert.equal(gtagEvents[0][1], 'page_view');
  assert.equal('site_version_id' in gtagEvents[0][2], false);

  const plausibleCalls = prod.window.plausible.q.map((entry) => Array.from(entry));
  assert.equal(plausibleCalls.length, 1);
  assert.equal(plausibleCalls[0][0], 'page_view');
  assert.equal('site_version_id' in plausibleCalls[0][1].props, false);

  const clarityCalls = prod.window.clarity.q.map((entry) => Array.from(entry));
  assert.deepEqual(clarityCalls, [
    ['event', 'page_view'],
    ['set', 'funnel_step', 'page_view']
  ]);

  const wwwProd = createBrowserMock({
    hostname: 'www.apscorecalculator.store',
    pathname: '/apush-score-calculator/',
    search: '?utm_source=chatgpt.com&utm_medium=ai&utm_campaign=ap26&utm_content=hero&ignored=1',
    referrer: 'https://chatgpt.com/c/private-thread'
  });
  vm.runInNewContext(buildMeasurementClientScript({ buildMarker: {} }), wwwProd.sandbox);
  assert.equal(wwwProd.createdScripts.length, 2);
  assert.deepEqual(JSON.parse(wwwProd.fetchCalls[0].init.body), {
    name: 'page_view',
    path: '/apush-score-calculator/',
    props: {
      entrance: true,
      referrer: 'chatgpt.com',
      utm_source: 'chatgpt.com',
      utm_medium: 'ai',
      utm_campaign: 'ap26',
      utm_content: 'hero'
    },
    sid: ''
  });

  for (const nonProdHost of ['localhost', 'preview.ap-score-calculator.pages.dev']) {
    const preview = createBrowserMock({ hostname: nonProdHost, pathname: '/' });
    vm.runInNewContext(buildMeasurementClientScript({ buildMarker: {} }), preview.sandbox);
    assert.equal(preview.createdScripts.length, 0, `${nonProdHost} must not inject vendor scripts`);
    assert.equal(preview.window.dataLayer.length, 0, `${nonProdHost} must not initialize GA4`);
    assert.equal(preview.fetchCalls.length, 1, `${nonProdHost} must still send first-party page_view`);
    assert.deepEqual(JSON.parse(preview.fetchCalls[0].init.body), {
      name: 'page_view',
      path: '/',
      props: { entrance: true },
      sid: ''
    });
  }

  const dntProd = createBrowserMock({ hostname: 'apscorecalculator.store', doNotTrack: '1' });
  vm.runInNewContext(prodScript, dntProd.sandbox);
  assert.equal(dntProd.createdScripts.length, 0);
  assert.equal(dntProd.window.dataLayer.length, 0);
  assert.equal(dntProd.fetchCalls.length, 0);

  const gpcProd = createBrowserMock({ hostname: 'apscorecalculator.store', globalPrivacyControl: true });
  vm.runInNewContext(prodScript, gpcProd.sandbox);
  assert.equal(gpcProd.createdScripts.length, 0);
  assert.equal(gpcProd.window.dataLayer.length, 0);
  assert.equal(gpcProd.fetchCalls.length, 0);

  const reloadVisit = createBrowserMock({ hostname: 'apscorecalculator.store', navigationType: 'reload' });
  vm.runInNewContext(buildMeasurementClientScript({ buildMarker: {} }), reloadVisit.sandbox);
  assert.deepEqual(JSON.parse(reloadVisit.fetchCalls[0].init.body), {
    name: 'page_view',
    path: '/',
    props: {},
    sid: ''
  });

  const internalVisit = createBrowserMock({ hostname: 'apscorecalculator.store', pathname: '/apush-score-calculator/', referrer: 'https://apscorecalculator.store/' });
  vm.runInNewContext(buildMeasurementClientScript({ buildMarker: {} }), internalVisit.sandbox);
  assert.deepEqual(JSON.parse(internalVisit.fetchCalls[0].init.body), {
    name: 'page_view',
    path: '/apush-score-calculator/',
    props: {},
    sid: ''
  });

  const offlineProd = createBrowserMock({
    hostname: 'apscorecalculator.store',
    fetchImpl: () => Promise.reject(new Error('settings and api unavailable'))
  });
  vm.runInNewContext(prodScript, offlineProd.sandbox);
  assert.equal(offlineProd.createdScripts.length, 2);
  assert.equal(
    offlineProd.window.dataLayer.map((entry) => Array.from(entry)).filter((entry) => entry[0] === 'config').length,
    1
  );
  assert.equal(offlineProd.window.__shipsiteEvents.length, 1);
});

test('built HTML, CSP headers, and app.js report page_view and calculator events with first-party markers only when built', async () => {
  const pages = sitePages({ buildMarker: {} });
  const home = pages.find((page) => page.path === 'index.html');
  const apush = pages.find((page) => page.path === 'apush-score-calculator/index.html');

  for (const page of [home, apush]) {
    assert.equal((page.html.match(/googletagmanager\.com\/gtag\/js\?id=G-8YKL96LGT4/g) || []).length, 1);
    assert.match(page.html, /src="\/assets\/app\.js\?v=[a-zA-Z0-9._%-]+"/);
  }
  assert.match(apush.html, /data-shipsite-manual-tasks/);

  const headersUrl = new URL('../dist/_headers', import.meta.url);
  if (existsSync(headersUrl)) {
    const headers = readFileSync(headersUrl, 'utf8');
    assert.match(headers, /https:\/\/\*\.google-analytics\.com/);
    assert.match(headers, /https:\/\/\*\.analytics\.google\.com/);
    assert.match(headers, /https:\/\/\*\.googletagmanager\.com/);
    assert.match(headers, /https:\/\/www\.google\.com/);
    assert.match(headers, /https:\/\/\*\.clarity\.ms/);
    assert.match(headers, /https:\/\/cloudflareinsights\.com/);
    assert.match(headers, /https:\/\/static\.cloudflareinsights\.com/);
    assert.match(headers, /https:\/\/plausible\.shipsolo\.io/);
  }

  const appUrl = new URL('../dist/assets/app.js', import.meta.url);
  if (!existsSync(appUrl)) return;
  const rawApp = readFileSync(appUrl, 'utf8');
  const runnableApp = rawApp.replace(
    "import { buildStudyPlan, calculateScore } from '/src/scoreEngine.js';",
    'const { buildStudyPlan, calculateScore } = __scoreEngine;'
  );
  const expectedMarker = sanitizeBuildMarker(resolveBuildMarker());
  const mock = createBrowserMock({
    hostname: 'apscorecalculator.store',
    pathname: '/apush-score-calculator/',
    subjectSlug: 'apush'
  });
  vm.runInNewContext(runnableApp, mock.sandbox);
  mock.flushTimers();

  const sentPayloads = () => mock.fetchCalls.map((call) => JSON.parse(call.init.body));
  assert.equal(mock.calcRoot.attrs['data-shipsite-manual-tasks'], '');
  assert.deepEqual(sentPayloads().map((p) => p.name), ['page_view']);

  const byKey = Object.fromEntries(mock.calcRoot.inputs.map((input) => [input.dataset.key, input]));
  byKey.mcq.value = '45';
  byKey.mcq.fire('input');
  byKey.mcq.fire('change');
  byKey.saq.value = '6';
  byKey.saq.fire('input');
  byKey.dbq.value = '5';
  byKey.dbq.fire('input');
  byKey.leq.value = '4';
  byKey.leq.fire('input');
  byKey.leq.fire('change');
  mock.flushTimers();

  const firstRunNames = sentPayloads().map((p) => p.name);
  assert.deepEqual(firstRunNames, ['page_view', 'task_start', 'task_complete']);
  const startPayload = sentPayloads()[1];
  const completePayload = sentPayloads()[2];
  assert.equal(startPayload.sid, '');
  assert.equal(startPayload.props.subject, 'apush');
  assert.equal(startPayload.props.lane, 'device');
  assert.equal(completePayload.sid, '');
  assert.equal(completePayload.props.subject, 'apush');
  assert.equal(completePayload.props.lane, 'device');
  assert.equal(typeof completePayload.props.ms, 'number');
  assert.equal(completePayload.props.site_version_id, expectedMarker.site_version_id);
  assert.equal(completePayload.props.site_commit_sha, expectedMarker.site_commit_sha);

  byKey.leq.fire('change');
  mock.flushTimers();
  assert.equal(sentPayloads().length, 3, 'unchanged blur must not duplicate events');

  byKey.mcq.value = '50';
  byKey.mcq.fire('input');
  mock.flushTimers();
  assert.deepEqual(sentPayloads().map((p) => p.name), ['page_view', 'task_start', 'task_complete', 'task_start', 'task_complete']);

  byKey.saq.value = '1e999';
  byKey.saq.fire('input');
  const errorPayload = sentPayloads().find((p) => p.name === 'task_error');
  assert(errorPayload, 'invalid number should report task_error');
  assert.equal(errorPayload.props.reason, 'invalid_number');
  assert.equal(errorPayload.props.subject, 'apush');

  const forged = JSON.parse(JSON.stringify(mock.window.__apTrackEvent('task_start', {
    subject: 'apush',
    site_version_id: 'forged-id',
    site_commit_sha: 'ffffffffffffffffffffffffffffffffffffffff'
  }, { skipTransport: true })));
  assert.equal(forged.props.site_version_id, expectedMarker.site_version_id);
  assert.equal(forged.props.site_commit_sha, expectedMarker.site_commit_sha);

  const countBeforeLeave = sentPayloads().length;
  byKey.mcq.value = '42';
  byKey.mcq.fire('input');
  mock.window.fire('pagehide');
  assert.equal(sentPayloads().length, countBeforeLeave + 1);
  assert.equal(mock.beaconCalls.length, 1);
  const beaconPayload = JSON.parse(await mock.beaconCalls[0].data.text());
  assert.equal(beaconPayload.name, 'task_complete');
  assert.equal(beaconPayload.sid, '');
  assert.equal(beaconPayload.props.subject, 'apush');

  const shaScript = buildMeasurementClientScript({
    buildMarker: { site_commit_sha: '052fadff7e00bda4cc5753ed9b1de9407d43b8e3' }
  });
  const shaMock = createBrowserMock({ hostname: 'apscorecalculator.store', pathname: '/' });
  vm.runInNewContext(shaScript, shaMock.sandbox);
  assert.deepEqual(JSON.parse(shaMock.fetchCalls[0].init.body), {
    name: 'page_view',
    path: '/',
    props: { entrance: true, site_commit_sha: '052fadff7e00bda4cc5753ed9b1de9407d43b8e3' },
    sid: ''
  });
});

test('static site renders hub plus all nine subject pages and legal/contact pages', () => {
  const paths = sitePages().map((page) => page.path).sort();

  assert(paths.includes('ap-score-calculator-2026/index.html'));
  assert(paths.includes('privacy/index.html'));
  assert(paths.includes('terms/index.html'));
  assert(paths.includes('disclaimer/index.html'));
  assert(paths.includes('contact/index.html'));
  for (const subject of subjects) {
    assert(paths.includes(`${subject.slug}-score-calculator/index.html`));
  }
});

test('v7 Semrush-backed priority subjects expose alias metadata without invalid related slugs', () => {
  const subjectSlugs = new Set(subjects.map((subject) => subject.slug));
  const expectedMetadata = {
    'ap-psychology': {
      aliases: ['ap psych calculator', 'ap psychology score calculator'],
      group: 'social-science',
      relatedSlugs: ['ap-gov', 'ap-human-geography']
    },
    'ap-gov': {
      aliases: ['ap gov calculator', 'ap us gov score calculator', 'ap gov curve', 'ap gov scoring calculator'],
      group: 'social-science',
      relatedSlugs: ['apush', 'ap-psychology', 'ap-human-geography']
    },
    'ap-lang': {
      aliases: ['ap lang score calculator', 'ap language and composition score calculator', 'ap english language score calculator'],
      group: 'english',
      relatedSlugs: ['ap-lit']
    },
    'ap-calculus-ab': {
      aliases: ['ap calc ab score calculator', 'ap calculus ab score calculator', 'ap calculus ab calculator'],
      group: 'stem',
      relatedSlugs: ['ap-statistics', 'ap-physics-1', 'ap-chemistry']
    }
  };

  for (const [slug, expected] of Object.entries(expectedMetadata)) {
    const subject = subjects.find((item) => item.slug === slug);
    assert(subject, `missing subject ${slug}`);
    assert(subject.aliases, `${slug} missing aliases`);
    assert(subject.group, `${slug} missing group`);
    assert(subject.priorityReason, `${slug} missing priorityReason`);
    assert(subject.relatedSlugs, `${slug} missing relatedSlugs`);
    assert(subject.faqKeywords, `${slug} missing faqKeywords`);
    assert.deepEqual(subject.aliases, expected.aliases);
    assert.equal(subject.group, expected.group);
    assert.deepEqual(subject.relatedSlugs, expected.relatedSlugs);
    assert(subject.priorityReason.length > 0, `${slug} priorityReason should be non-empty`);
    assert(subject.faqKeywords.length > 0, `${slug} faqKeywords should be non-empty`);
    for (const relatedSlug of subject.relatedSlugs) {
      assert(subjectSlugs.has(relatedSlug), `${slug} related slug does not exist: ${relatedSlug}`);
    }
  }
});

test('v3 homepage is distinct from hub and features APUSH with correct rebuilt links', () => {
  const pages = sitePages();
  const home = pages.find((page) => page.path === 'index.html');
  const hub = pages.find((page) => page.path === 'ap-score-calculator-2026/index.html');

  assert.notEqual(home.html, hub.html);
  assert.match(home.html, /Free AP score calculators for 2026 planning/);
  assert.match(home.html, /Featured subject matrix/);
  assert.match(home.html, /href="\/apush-score-calculator\/"/);
  assert.match(home.html, /APUSH is visually featured/);
  assert.match(home.html, /href="\/ap-score-calculator-2026\/"/);
  assert.doesNotMatch(home.html, /apushscorecalculator\.us|old APUSH route|v1\.2 iteration/);
});

test('v7 task 2 homepage is broad AP calculator entry with crawlable finder links', () => {
  const pages = sitePages();
  const home = pages.find((page) => page.path === 'index.html');
  const hub = pages.find((page) => page.path === 'ap-score-calculator-2026/index.html');

  assert.notEqual(home.html, hub.html);
  assert.match(home.html, /Free AP score calculators for 2026 planning/);
  assert.match(home.html, /Find your AP subject calculator/);
  assert.match(home.html, /16 AP calculators/);
  assert.match(home.html, /AP Psych/);
  assert.match(home.html, /AP Gov/);
  assert.match(home.html, /AP Lang/);
  assert.match(home.html, /href="\/ap-score-calculator-2026\/"/);

  const importantSubjectSlugs = [
    'ap-psychology',
    'ap-gov',
    'ap-lang',
    'apush',
    'ap-biology',
    'ap-chemistry',
    'ap-calculus-ab',
    'ap-statistics'
  ];
  for (const slug of importantSubjectSlugs) {
    assert.match(home.html, new RegExp(`href="/${slug}-score-calculator/"`));
  }
});

test('subject pages contain SEO, calculator, schema, internal links, and required disclaimers', () => {
  const pages = sitePages();

  for (const subject of subjects) {
    const page = pages.find((item) => item.path === `${subject.slug}-score-calculator/index.html`);
    assert(page, `missing page for ${subject.slug}`);
    assert.match(page.html, new RegExp(`<title>${subject.slug === 'ap-csp' ? 'AP CSP Score Calculator 2026' : subject.title}`));
    if (subject.slug === 'apush') {
      assert.match(page.html, /<h1>APUSH Score Calculator 2026<\/h1>/);
    } else {
      assert.match(page.html, new RegExp(`<h1>${subject.title}</h1>`));
    }
    assert.match(page.html, /data-calculator/);
    assert.match(page.html, /Estimated AP score/);
    assert.match(page.html, /Result interpretation|Personalized next-step plan/);
    assert.match(page.html, /Estimate confidence|Conservative estimate|Moderate confidence estimate/);
    assert.match(page.html, /near-cutoff zone|safety buffer|wider buffer|planning range|weighted points available/);
    assert.match(page.html, /Estimated raw\/composite conversion chart|Raw score conversion|Estimated .* composite ranges/);
    assert.match(page.html, /What score do I need\?|Target gap/);
    assert.match(page.html, /FAQPage/);
    assert.match(page.html, /WebApplication/);
    assert.match(page.html, /BreadcrumbList/);
    assert.match(page.html, /not affiliated with, endorsed by, or sponsored by College Board/);
    assert.match(page.html, /unofficial estimate|Unofficial estimate|not an official fixed table|not a fixed official cutoff/);
    assert.match(page.html, /href="\/ap-score-calculator-2026\/"/);
    assert.doesNotMatch(page.html, /example\.com/);
  }
});

test('hub links to all subject pages with indexable subject matrix and 2026 positioning', () => {
  const hub = sitePages().find((page) => page.path === 'ap-score-calculator-2026/index.html');

  assert.match(hub.html, /<h1>[^<]*AP Score Calculator 2026[^<]*<\/h1>/);
  assert.match(hub.html, /AP score calculator/);
  assert.match(hub.html, /AP calculator/);
  assert.match(hub.html, /AP exam calculator/);
  assert.match(hub.html, /AP test calculator/);
  assert.match(hub.html, /AP grade calculator/);
  assert.match(hub.html, /Newer AP calculator pages to try next/);
  for (const subject of subjects) {
    assert.match(hub.html, new RegExp(`href="/${subject.slug}-score-calculator/"`));
    assert.match(hub.html, new RegExp(subject.title));
  }
  assert.match(hub.html, /Subject matrix/);
  assert.match(hub.html, /All-subject matrix/);
  for (const subject of subjects.filter((item) => item.aliases?.length)) {
    for (const alias of subject.aliases) {
      assert.match(hub.html, new RegExp(alias));
    }
  }
  assert.match(hub.html, /Target score planner preview/);
  assert.match(hub.html, /Target 3/);
  assert.match(hub.html, /Target 4/);
  assert.match(hub.html, /Target 5/);
  assert.match(hub.html, /AP exam schedule/);
  assert.match(hub.html, /AP score distribution/);
  assert.match(hub.html, /score release/);
  assert.match(hub.html, /official sources/);
  assert.match(hub.html, /verify/i);
  assert.match(hub.html, /What each calculator shows/);
  assert.match(hub.html, /Last updated/);
  assert.match(hub.html, /browser-local|Browse-first/);
  assert.match(hub.html, /Browse every AP calculator in one place/);
  assert.match(hub.html, /APUSH is highlighted under Social Science/);
  assert.doesNotMatch(hub.html, /official 2026 AP exam date|official AP score distribution|College Board affiliated calculator/);
  assert.doesNotMatch(hub.html, /example\.com/);
});

test('built calculator validation copy names adjusted fields and values', () => {
  const app = readFileSync(new URL('../dist/assets/app.js', import.meta.url), 'utf8');

  assert.match(app, /was adjusted to/);
  assert.match(app, /adjustments\.join\('; '\)/);
  assert.match(app, /near-cutoff zone; add buffer|Best next focus/);
  assert.match(app, /Estimate confidence|Best next focus/);
  assert.doesNotMatch(app, /Adjusted .* to the allowed range 0–/);
});

test('v3 APUSH page follows design handoff IA and trust requirements', () => {
  const apush = sitePages().find((page) => page.path === 'apush-score-calculator/index.html');

  assert.match(apush.html, /<h1>APUSH Score Calculator 2026<\/h1>/);
  assert.match(apush.html, /Estimate my APUSH score/);
  assert.match(apush.html, /See scoring formula/);
  assert.match(apush.html, /MCQ 0–55, SAQ 0–9, DBQ 0–7, LEQ 0–6/);
  assert.match(apush.html, /weighted-100 framing/);
  assert.match(apush.html, /Bluebook app|Bluebook/);
  assert.match(apush.html, /2026 APUSH exam structure and digital format|APUSH scoring reference/);
  assert.match(apush.html, /AP 5|Predicted Score: 4/);
  assert.match(apush.html, /3\.8|AP 5/);
  assert.match(apush.html, /Dynamic study plan|Personalized next-step plan/);
  assert.match(apush.html, /Does it store my scores\?/);
  assert.match(apush.html, /Not affiliated with College Board/);
  assert.match(apush.html, /href="\/ap-score-calculator-2026\/"/);
  assert.doesNotMatch(apush.html, /fake|testimonial|guaranteed|official AP score report/);
});

test('canonical URLs default to apscorecalculator.store and generated pages avoid dead placeholder links', () => {
  for (const page of sitePages()) {
    assert.match(page.html, /https:\/\/apscorecalculator\.store/);
    assert.doesNotMatch(page.html, /example\.com|href="#"|Lorem ipsum|Your Company/);
  }
});


test('Cloudflare Pages hardening files document deploy settings and preserve SEO assets', () => {
  const headersUrl = new URL('../dist/_headers', import.meta.url);
  const redirectsUrl = new URL('../dist/_redirects', import.meta.url);
  if (!existsSync(headersUrl) || !existsSync(redirectsUrl)) {
    return;
  }
  const headers = readFileSync(headersUrl, 'utf8');
  const redirects = readFileSync(redirectsUrl, 'utf8');
  const wrangler = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');

  assert.match(wrangler, /name = "ap-score-calculator"/);
  assert.match(wrangler, /pages_build_output_dir = "dist"/);
  assert.match(wrangler, /SITE_ORIGIN = "https:\/\/apscorecalculator\.store"/);
  assert.match(headers, /Strict-Transport-Security: max-age=31536000/);
  assert.match(headers, /X-Content-Type-Options: nosniff/);
  assert.match(headers, /Referrer-Policy: strict-origin-when-cross-origin/);
  assert.match(headers, /Content-Security-Policy: default-src 'self'/);
  assert.match(headers, /\/assets\/\*/);
  assert.match(headers, /Cache-Control: public, max-age=31536000, immutable/);
  assert.match(headers, /\/sitemap\.xml/);
  assert.match(redirects, /canonical tag points to \/ap-score-calculator-2026\//);
});


test('v3.1 APUSH visual-rich redesign includes dashboard charts and mobile input acceptance markers', () => {
  const apush = sitePages().find((page) => page.path === 'apush-score-calculator/index.html');
  const home = sitePages().find((page) => page.path === 'index.html');

  assert.match(apush.html, /score-dashboard-visual/);
  assert.match(apush.html, /data-apush-dashboard/);
  assert.match(apush.html, /data-dashboard-score/);
  assert.match(apush.html, /data-dashboard-composite/);
  assert.match(apush.html, /data-score-band-strip/);
  assert.match(apush.html, /data-study-plan|data-target-strip/);
  assert.match(apush.html, /Score band dashboard|Dynamic study plan/);
  assert.match(apush.html, /score-band-strip/);
  assert.match(apush.html, /Section diagnostics|section weighting chart|APUSH section weighting chart/);
  assert.match(apush.html, /data-study-plan|target-strip/);
  assert.match(apush.html, /Best next focus|Weak MCQ/);
  assert.match(apush.html, /MCQ correct/);
  assert.match(apush.html, /SAQ total points/);
  assert.doesNotMatch(apush.html, /Multiple Choice <span>0–55/);
  assert.match(home.html, /popular-paths/);
  assert.match(home.html, /Stay in the hero flow/);
});

test('v3.1 APUSH dashboard stays synchronized with calculateScore-driven state', () => {
  const app = readFileSync(new URL('../dist/assets/app.js', import.meta.url), 'utf8');
  const apush = sitePages().find((page) => page.path === 'apush-score-calculator/index.html');

  assert.match(app, /data-apush-dashboard/);
  assert.match(app, /data-dashboard-score/);
  assert.match(app, /data-dashboard-composite/);
  assert.match(app, /data-score-band-strip/);
  assert.match(app, /data-target-strip/);
  assert.match(app, /syncDashboard\(root,/);
  assert.match(app, /calculateScore\(subject\.slug,values\)/);
  assert.match(app, /near-cutoff zone; add buffer|Best next focus/);
  assert.match(apush.html, /data-apush-dashboard/);
  assert.match(app, /raw\/section\.max\*section\.weight|weightedLost|weightedMax/);
  assert.doesNotMatch(app, /weighted=raw\*section\.weight/);
});




test('v3.2 every subject page includes shared visual dashboard and dynamic score bands', () => {
  const pages = sitePages();

  for (const subject of subjects) {
    const page = pages.find((item) => item.path === `${subject.slug}-score-calculator/index.html`);
    assert(page, `missing page for ${subject.slug}`);
    assert.match(page.html, /score-dashboard-visual/);
    assert.match(page.html, /data-score-dashboard/);
    assert.match(page.html, /data-dashboard-score/);
    assert.match(page.html, /data-dashboard-composite/);
    assert.match(page.html, /data-score-band-strip/);
    assert.match(page.html, /data-study-plan|data-target-strip/);
    assert.match(page.html, new RegExp(`${subject.shortName} scoring reference|See the ${subject.shortName} score bands`));
    assert.match(page.html, new RegExp(`AP 5: ${subject.cutoffs[5]}–${subject.displayMaxComposite ?? Math.round(subject.sections.reduce((sum, section) => sum + section.max * section.weight, 0))}`));
  }
});

test('v3.2 homepage uses featured APUSH plus balanced eight-card subject grid', () => {
  const home = sitePages().find((page) => page.path === 'index.html');
  const featuredStart = home.html.indexOf('featured-subject-row');
  const balancedStart = home.html.indexOf('subject-grid-balanced');

  assert(featuredStart > -1, 'missing featured subject row');
  assert(balancedStart > featuredStart, 'balanced grid should follow featured row');
  assert.match(home.html, /Featured APUSH dashboard path|Featured subject · calculator-first APUSH page/);
  assert.equal((home.html.match(/class="subject-card/g) || []).length, subjects.length);
  assert.match(home.html, /href="\/apush-score-calculator\/"/);
});

test('v5 every subject page includes reusable dynamic study plan with timeline variants', () => {
  const pages = sitePages();

  for (const subject of subjects) {
    const page = pages.find((item) => item.path === `${subject.slug}-score-calculator/index.html`);
    assert(page, `missing page for ${subject.slug}`);
    assert.match(page.html, /data-study-plan/);
    assert.match(page.html, /Dynamic study plan/);
    assert.match(page.html, /data-study-status/);
    assert.match(page.html, /data-study-diagnostics/);
    assert.match(page.html, /data-study-gains/);
    assert.match(page.html, /data-study-timeline="2"/);
    assert.match(page.html, /data-study-timeline="4"/);
    assert.match(page.html, /data-study-timeline="8"/);
    for (const section of subject.sections) {
      assert.match(page.html, new RegExp(`data-diagnostic-row="${section.key}"`));
    }
  }
});

test('v5 APUSH page removes duplicated v4 article modules and keeps one compact FAQ', () => {
  const apush = sitePages().find((page) => page.path === 'apush-score-calculator/index.html');

  assert.match(apush.html, /v5-apush-workspace/);
  assert.match(apush.html, /Dynamic study plan/);
  assert.match(apush.html, /APUSH scoring reference/);
  assert.doesNotMatch(apush.html, /visual-score-section/);
  assert.doesNotMatch(apush.html, /weight-section/);
  assert.doesNotMatch(apush.html, /v4-results-panel/);
  assert.doesNotMatch(apush.html, /v4-worked-example/);
  assert.doesNotMatch(apush.html, /What to practice next: APUSH Study Resources/);
  assert.doesNotMatch(apush.html, /href="#resources"/);
  assert.equal((apush.html.match(/<section class="section faq">/g) || []).length, 1);
  const buildJs = readFileSync(new URL('../scripts/build.js', import.meta.url), 'utf8');
  assert.doesNotMatch(buildJs, /class=\"v4-apush-workspace\"|class=\"v4-results-panel\"|class=\"v4-worked-example\"|class=\"v4-contrib-row\"|class=\"v4-band-card\"|class=\"v4-theme-section\"|class=\"v4-next-card\"|class=\"v4-resource-card\"/);
});

test('v7 every subject page includes actionable target-gap study-plan labels', () => {
  const pages = sitePages();

  for (const subject of subjects) {
    const page = pages.find((item) => item.path === `${subject.slug}-score-calculator/index.html`);
    assert(page, `missing page for ${subject.slug}`);
    assert.match(page.html, /data-result-action-cards/);
    assert.match(page.html, /Target gap/);
    assert.match(page.html, /Weakest section|weakest section/);
    assert.match(page.html, /Next drill/);
    assert.match(page.html, /2-week plan/);
    assert.match(page.html, /4-week plan/);
    assert.match(page.html, /8-week plan/);
    assert.doesNotMatch(page.html, /the same section is both weakest and strongest/i);
  }
});
