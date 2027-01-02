import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';
import { sitePages } from '../src/site.js';
import { buildStudyPlan, calculateScore, sectionDiagnostics, subjects } from '../src/scoreEngine.js';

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

function decodeHtmlEntities(value) {
  return String(value)
    .replaceAll('&quot;', '"')
    .replaceAll('&#039;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

function parseTagAttributes(tagSource) {
  const attrs = {};
  for (const match of tagSource.matchAll(/([a-zA-Z0-9:-]+)="([^"]*)"/g)) {
    attrs[match[1]] = decodeHtmlEntities(match[2]);
  }
  return attrs;
}

function datasetKeyFromAttr(name) {
  return name.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

function createElementMock(tagName, attrs = {}) {
  const listeners = new Map();
  const dataset = {};
  for (const [key, val] of Object.entries(attrs)) {
    if (key.startsWith('data-')) {
      dataset[datasetKeyFromAttr(key)] = val;
    }
  }
  let innerHtmlValue = '';
  let parsedChildren = [];

  const el = {
    tagName: String(tagName).toUpperCase(),
    attrs: { ...attrs },
    dataset,
    value: attrs.value ?? '',
    href: attrs.href ?? '',
    hidden: Object.prototype.hasOwnProperty.call(attrs, 'hidden'),
    textContent: '',
    validity: { badInput: false },
    focused: false,
    scrollCalls: [],
    get innerHTML() {
      return innerHtmlValue;
    },
    set innerHTML(nextHtml) {
      innerHtmlValue = String(nextHtml);
      parsedChildren = [];
      if (el.tagName === 'DIV' && attrs['data-hub-inputs'] !== undefined) {
        for (const inputMatch of innerHtmlValue.matchAll(/<input\b[^>]*>/g)) {
          const inputAttrs = parseTagAttributes(inputMatch[0]);
          parsedChildren.push(createElementMock('input', inputAttrs));
        }
      }
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      const evt = {
        preventDefault() {
          this.defaultPrevented = true;
        },
        defaultPrevented: false,
        ...event
      };
      for (const fn of listeners.get(evt.type) || []) {
        fn(evt);
      }
      return evt;
    },
    focus() {
      el.focused = true;
      if (el.ownerDocument) {
        el.ownerDocument.activeElement = el;
      }
    },
    scrollIntoView(options) {
      el.scrollCalls.push(options || {});
    },
    closest() {
      return null;
    },
    get previousElementSibling() {
      return null;
    },
    querySelector(selector) {
      const map = el._childrenBySelector || {};
      return map[selector] || null;
    },
    querySelectorAll(selector) {
      if (selector === 'input') {
        return parsedChildren;
      }
      return [];
    }
  };
  return el;
}

function mountHubCalculatorHarness({ search = '', hash = '', viewportWidth = 1280 } = {}) {
  const hubHtml = readFileSync(new URL('../dist/ap-score-calculator-2026/index.html', import.meta.url), 'utf8');
  const appSource = readFileSync(new URL('../dist/assets/app.js', import.meta.url), 'utf8');
  const executableApp = appSource.replace(/^import\s+\{[^}]+\}\s+from\s+'\/src\/scoreEngine\.js';\s*/m, '');

  const hubSectionMatch = hubHtml.match(/<section\b[^>]*id="hub-calculator"[^>]*>/);
  assert(hubSectionMatch, 'missing #hub-calculator section in built hub HTML');
  const hubAttrs = parseTagAttributes(hubSectionMatch[0]);
  assert(hubAttrs['data-hub-subjects'], 'missing data-hub-subjects payload in built hub HTML');

  const docListeners = new Map();
  const winListeners = new Map();
  const doc = {
    activeElement: null,
    documentElement: { dataset: {} },
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    querySelector() {
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '[data-calculator]') return [];
      if (selector === '[data-hub-calculator]') return [hubRoot];
      if (selector === '[data-hub-preset]') return presetLinks;
      if (selector === '[data-hub-focus]') return focusLinks;
      return [];
    }
  };

  const parsedUrl = new URL(`https://apscorecalculator.store/ap-score-calculator-2026/${search}${hash}`);
  const location = {
    pathname: parsedUrl.pathname,
    search: parsedUrl.search,
    hash: parsedUrl.hash
  };

  const windowObj = {
    innerWidth: viewportWidth,
    location,
    history: {
      replaceState(_state, _title, nextUrl) {
        const resolved = new URL(nextUrl, 'https://apscorecalculator.store');
        location.pathname = resolved.pathname;
        location.search = resolved.search;
        location.hash = resolved.hash;
      }
    },
    matchMedia() {
      return { matches: false, addEventListener() {} };
    },
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, []);
      winListeners.get(type).push(fn);
    },
    dispatchEvent(event) {
      for (const fn of winListeners.get(event.type) || []) {
        fn(event);
      }
    }
  };

  const presetLinks = [...hubHtml.matchAll(/<a\b[^>]*data-hub-preset="([^"]+)"[^>]*>/g)].map((match) => {
    const link = createElementMock('a', parseTagAttributes(match[0]));
    link.ownerDocument = doc;
    return link;
  });

  const focusLinks = [...hubHtml.matchAll(/<a\b[^>]*data-hub-focus="([^"]+)"[^>]*>/g)].map((match) => {
    const link = createElementMock('a', parseTagAttributes(match[0]));
    link.ownerDocument = doc;
    return link;
  });

  const selectEl = createElementMock('select', {
    id: 'hub-subject-select',
    'data-hub-subject-select': ''
  });
  selectEl.value = 'ap-calculus-ab';
  selectEl.ownerDocument = doc;

  const formEl = createElementMock('form', { 'data-hub-form': '' });
  formEl.ownerDocument = doc;
  const inputsWrapEl = createElementMock('div', { 'data-hub-inputs': '' });
  inputsWrapEl.ownerDocument = doc;
  const helperEl = createElementMock('p', { 'data-hub-helper': '' });
  const subjectLinkEl = createElementMock('a', { 'data-hub-subject-link': '' });
  const clearBtnEl = createElementMock('button', { 'data-hub-clear': '' });
  clearBtnEl.ownerDocument = doc;
  const scoreEl = createElementMock('strong', { 'data-hub-score': '' });
  const compositeEl = createElementMock('p', { 'data-hub-composite': '' });
  const validationEl = createElementMock('p', { 'data-hub-validation': '' });
  const statusEl = createElementMock('p', { 'data-hub-status': '' });
  const neededEl = createElementMock('ul', { 'data-hub-needed': '' });
  const breakdownEl = createElementMock('div', { 'data-hub-breakdown': '' });
  const formulaEl = createElementMock('div', { 'data-hub-formula': '' });
  const cutoffsEl = createElementMock('div', { 'data-hub-cutoffs': '' });

  const hubRoot = createElementMock('section', hubAttrs);
  hubRoot.ownerDocument = doc;
  hubRoot._childrenBySelector = {
    '[data-hub-subject-select]': selectEl,
    '[data-hub-form]': formEl,
    '[data-hub-inputs]': inputsWrapEl,
    '[data-hub-helper]': helperEl,
    '[data-hub-subject-link]': subjectLinkEl,
    '[data-hub-clear]': clearBtnEl,
    '[data-hub-score]': scoreEl,
    '[data-hub-composite]': compositeEl,
    '[data-hub-validation]': validationEl,
    '[data-hub-status]': statusEl,
    '[data-hub-needed]': neededEl,
    '[data-hub-breakdown]': breakdownEl,
    '[data-hub-formula]': formulaEl,
    '[data-hub-cutoffs]': cutoffsEl
  };

  const sandbox = {
    window: windowObj,
    document: doc,
    localStorage: { getItem: () => null, setItem: () => {} },
    URLSearchParams,
    requestAnimationFrame: (fn) => fn(),
    setTimeout: (fn) => {
      fn();
      return 0;
    },
    console,
    buildStudyPlan,
    calculateScore,
    sectionDiagnostics
  };

  vm.runInNewContext(executableApp, sandbox, { filename: 'dist/assets/app.js' });

  return {
    window: windowObj,
    document: doc,
    root: hubRoot,
    select: selectEl,
    form: formEl,
    inputsWrap: inputsWrapEl,
    helper: helperEl,
    subjectLink: subjectLinkEl,
    clearBtn: clearBtnEl,
    score: scoreEl,
    composite: compositeEl,
    validation: validationEl,
    status: statusEl,
    needed: neededEl,
    breakdown: breakdownEl,
    formula: formulaEl,
    cutoffs: cutoffsEl,
    presetLinks,
    focusLinks,
    inputs() {
      return inputsWrapEl.querySelectorAll('input');
    },
    inputByKey(key) {
      return inputsWrapEl.querySelectorAll('input').find((input) => input.dataset.key === key);
    },
    typeKey(key, value, options = {}) {
      const input = inputsWrapEl.querySelectorAll('input').find((item) => item.dataset.key === key);
      assert(input, `missing input for key ${key}`);
      input.value = value;
      input.validity.badInput = Boolean(options.badInput);
      input.dispatchEvent({ type: 'input' });
      return input;
    },
    selectSubject(slug) {
      selectEl.value = slug;
      selectEl.dispatchEvent({ type: 'change' });
    },
    submitForm() {
      formEl.dispatchEvent({ type: 'submit' });
    },
    clickClear() {
      clearBtnEl.dispatchEvent({ type: 'click' });
    },
    navigate(nextUrl) {
      const resolved = new URL(nextUrl, 'https://apscorecalculator.store');
      location.pathname = resolved.pathname;
      location.search = resolved.search;
      location.hash = resolved.hash;
      windowObj.dispatchEvent({ type: 'popstate' });
    }
  };
}

test('/ap-score-calculator-2026 preserves SEO metadata, routes, direct answer, worked example math, and Cybersecurity/Seminar coverage', () => {
  const pages = sitePages();
  const validRoutes = new Set(pages.map((page) => (page.path === 'index.html' ? '/' : `/${page.path.replace(/index\.html$/, '')}`)));
  const subjectSlugs = new Set(subjects.map((subject) => subject.slug));
  const hubPage = pages.find((page) => page.path === 'ap-score-calculator-2026/index.html');
  assert(hubPage, 'missing hub page in sitePages()');

  const builtHubPath = new URL('../dist/ap-score-calculator-2026/index.html', import.meta.url);
  assert(existsSync(builtHubPath), 'missing built dist/ap-score-calculator-2026/index.html');
  const builtHubHtml = readFileSync(builtHubPath, 'utf8');
  assert.equal(builtHubHtml, hubPage.html, 'built hub HTML should match src/site.js output exactly');

  const html = hubPage.html;
  assert.match(html, /<html lang="en">/);
  assert.match(html, /<title>AP Calculator Hub 2026 \| All Free AP Score Tools<\/title>/);
  assert.match(html, /<meta name="description" content="Browse every free AP score calculator for 2026 planning\. STEM, English, and Social Science subject calculators with gap-to-target guidance, study plans, and transparent unofficial assumptions\.">/);
  assert.match(html, /<link rel="canonical" href="https:\/\/apscorecalculator\.store\/ap-score-calculator-2026\/">/);
  assert.match(html, /<link rel="alternate" hreflang="en" href="https:\/\/apscorecalculator\.store\/ap-score-calculator-2026\/">/);
  assert.match(html, /<meta property="og:url" content="https:\/\/apscorecalculator\.store\/ap-score-calculator-2026\/">/);
  assert.match(html, /<h1>AP Score Calculator 2026 Hub<\/h1>/);
  assert.match(html, /https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-8YKL96LGT4/);
  assert.match(html, /"@type":"WebApplication"/);
  assert.match(html, /"@type":"FAQPage"/);
  assert.match(html, /"@type":"BreadcrumbList"/);

  const directIdx = html.indexOf('id="how-ap-scoring-works"');
  const calcIdx = html.indexOf('id="hub-calculator"');
  const workedIdx = html.indexOf('id="worked-example"');
  const subjectsIdx = html.indexOf('id="subjects"');
  const specialtyIdx = html.indexOf('id="cybersecurity-seminar-guidance"');
  const plannerIdx = html.indexOf('id="target-planner-preview"');
  assert(directIdx > -1 && calcIdx > directIdx && workedIdx > calcIdx && subjectsIdx > workedIdx && specialtyIdx > subjectsIdx && plannerIdx > specialtyIdx, 'hub sections should appear in logical reading order');

  assert.match(html, /College Board AP Central/);
  assert.match(html, /https:\/\/apcentral\.collegeboard\.org\/courses/);
  assert.match(html, /unofficial composite cutoff estimates/i);
  assert.match(html, /not an official College Board conversion table/i);
  assert.match(html, /Required inputs/);
  assert.match(html, /Computed estimate \(decoded output\)/);
  assert.match(html, /Computed outputs \(decoded values\)/);

  const calcAb = subjects.find((item) => item.slug === 'ap-calculus-ab');
  const verified = calculateScore('ap-calculus-ab', { mcq: 34, frq: 38 });
  const verifiedDiag = sectionDiagnostics(calcAb, { mcq: 34, frq: 38 });
  const verifiedMcq = verifiedDiag.find((item) => item.key === 'mcq');
  const verifiedFrq = verifiedDiag.find((item) => item.key === 'frq');
  const verifiedWhatIf = calculateScore('ap-calculus-ab', { mcq: 34, frq: 42 });

  assert.equal(verified.composite, 78);
  assert.equal(verified.predictedScore, 4);
  assert.equal(verified.needed[5], 4);
  assert.equal(verifiedMcq.weightedEarned, 40.8);
  assert.equal(verifiedFrq.weightedEarned, 38);
  assert.equal(verifiedWhatIf.composite, 82);
  assert.equal(verifiedWhatIf.predictedScore, 5);

  assert.match(html, /34 \/ 45 questions correct/);
  assert.match(html, /38 \/ 54 rubric points earned/);
  assert.match(html, /34 questions × 1\.2 = 40\.8 \/ 54\.0 composite points/);
  assert.match(html, /38 rubric points × 1\.0 = 38\.0 \/ 54\.0 composite points/);
  assert.match(html, /40\.8 \+ 38\.0 = 78\.8 → floor\(\(78\.8 \/ 108\) × 108\) = 78 \/ 108 composite points/);
  assert.match(html, /Estimated AP Score: 4 · Gap to AP 5: 4 composite points/);
  assert.match(html, /82 \/ 108 composite points \(Estimated AP 5\)/);
  assert.match(html, /href="\?subject=ap-calculus-ab&amp;mcq=34&amp;frq=38#hub-calculator"/);
  assert.match(html, /data-hub-preset="ap-calculus-ab"/);
  assert.match(html, /data-hub-preset-inputs="mcq:34,frq:38"/);

  assert.match(html, /AP Cybersecurity score calculator guide/);
  assert.match(html, /AP Career Kickstart/);
  assert.match(html, /Use the interactive AP score calculator above/);
  assert.match(html, /AP Seminar exam calculator guide/);
  assert.match(html, /Performance Task 1/);
  assert.match(html, /Performance Task 2/);
  assert.match(html, /End-of-Course Exam/);
  assert.match(html, /does not publish fabricated AP Seminar cutoff charts/);
  assert.equal((html.match(/data-hub-focus="select"/g) || []).length, 2, 'both AP Cybersecurity and AP Seminar cards should link into the interactive calculator');

  for (const anchorMatch of html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>/g)) {
    const href = decodeHtmlEntities(anchorMatch[1]);
    if (href.startsWith('https://') || href.startsWith('mailto:')) continue;
    if (href.startsWith('#')) {
      const targetId = href.slice(1);
      assert.match(html, new RegExp(`id="${targetId}"`), `broken in-page anchor on hub: ${href}`);
      continue;
    }
    if (href.startsWith('?')) {
      const query = new URLSearchParams(href.split('#')[0]);
      const slug = query.get('subject');
      assert(subjectSlugs.has(slug), `deep link references unknown subject: ${href}`);
      if (href.includes('#')) {
        const targetId = href.split('#')[1];
        assert.match(html, new RegExp(`id="${targetId}"`), `deep link references missing anchor: ${href}`);
      }
      continue;
    }
    const cleanPath = href.split('#')[0].split('?')[0];
    assert(validRoutes.has(cleanPath), `broken internal link on hub: ${href}`);
  }
});

for (const viewport of [
  { name: 'desktop', width: 1280 },
  { name: 'mobile', width: 390 }
]) {
  test(`hub interactive calculator handles keyboard, query strings, deep links, and clearing transitions on ${viewport.name}`, () => {
    const h = mountHubCalculatorHarness({ viewportWidth: viewport.width });

    assert.equal(h.window.innerWidth, viewport.width);
    assert.deepEqual(Array.from(h.window.dataLayer[1]), ['config', 'G-8YKL96LGT4']);

    function assertCleared(expectedValidationPattern = null) {
      assert.equal(h.score.textContent, '—');
      assert.match(h.composite.textContent, /No derived score|Enter raw points/);
      assert.equal(h.needed.innerHTML, '');
      assert.equal(h.breakdown.innerHTML, '');
      assert.equal(h.breakdown.hidden, true);
      if (expectedValidationPattern) {
        assert.equal(h.validation.hidden, false);
        assert.match(h.validation.textContent, expectedValidationPattern);
      } else {
        assert.equal(h.validation.hidden, true);
        assert.equal(h.validation.textContent, '');
      }
    }

    // 1. Initial empty state produces no derived score
    assertCleared(null);
    assert.equal(h.select.value, 'ap-calculus-ab');
    assert.match(h.formula.innerHTML, /College Board AP Central/);

    // 2. Missing input via keyboard produces no derived score
    h.typeKey('mcq', '34');
    assertCleared(/Free Response \(0–54 rubric points\) is required/);

    // 3. Valid input #1 via keyboard (matches worked example: 34 MCQ + 38 FRQ -> 78/108, AP 4)
    h.typeKey('frq', '38');
    assert.equal(h.score.textContent, '4');
    assert.equal(h.composite.textContent, 'Estimated Composite Score: 78 / 108 composite points');
    assert.equal(h.validation.hidden, true);
    assert.equal(h.validation.textContent, '');
    assert.match(h.needed.innerHTML, /<span>AP 3<\/span><strong>In range<\/strong>/);
    assert.match(h.needed.innerHTML, /<span>AP 4<\/span><strong>In range<\/strong>/);
    assert.match(h.needed.innerHTML, /<span>AP 5<\/span><strong>\+4 pts<\/strong>/);
    assert.equal(h.breakdown.hidden, false);
    assert.match(h.breakdown.innerHTML, /34\/45 questions → 40\.8\/54\.0 composite pts \(76%\)/);
    assert.match(h.breakdown.innerHTML, /38\/54 rubric points → 38\.0\/54\.0 composite pts \(70%\)/);

    // 4. Valid -> Invalid (empty input) clears previous output cleanly
    h.typeKey('frq', '');
    assertCleared(/Free Response \(0–54 rubric points\) is required/);

    // 5. Subsequent invalid inputs (out-of-range, decimal, negative, badInput) keep output cleared
    h.typeKey('frq', '60');
    assertCleared(/Free Response must be between 0 and 54 rubric points \(entered 60\)/);

    h.typeKey('frq', '34.5');
    assertCleared(/whole number \(no decimals\)/);

    h.typeKey('frq', '-2');
    assertCleared(/whole number from 0 to 54 rubric points/);

    h.typeKey('frq', '', { badInput: true });
    assertCleared(/whole number from 0 to 54 rubric points/);

    // 6. Invalid -> Different valid input via keyboard replaces result cleanly (34 MCQ + 42 FRQ -> 82/108, AP 5)
    h.typeKey('frq', '42');
    assert.equal(h.score.textContent, '5');
    assert.equal(h.composite.textContent, 'Estimated Composite Score: 82 / 108 composite points');
    assert.equal(h.validation.hidden, true);
    assert.equal(h.validation.textContent, '');
    assert.match(h.needed.innerHTML, /<span>AP 5<\/span><strong>In range<\/strong>/);
    assert.equal(h.breakdown.hidden, false);
    assert.match(h.breakdown.innerHTML, /42\/54 rubric points → 42\.0\/54\.0 composite pts \(78%\)/);

    // 7. Form submit syncs valid values to query string; clearing FRQ clears output and strips FRQ from query string
    h.submitForm();
    assert.equal(h.window.location.search, '?subject=ap-calculus-ab&mcq=34&frq=42');
    h.typeKey('frq', '');
    h.submitForm();
    assertCleared(/Free Response/);
    assert.equal(h.window.location.search, '?subject=ap-calculus-ab&mcq=34');

    // 8. Switching subject via <select> clears previous output and loads new required inputs
    h.selectSubject('apush');
    assert.equal(h.window.location.search, '');
    assertCleared(null);
    assert.equal(h.inputs().length, 4);
    assert.match(h.subjectLink.href, /\/apush-score-calculator\/$/);

    h.typeKey('mcq', '45');
    h.typeKey('saq', '7');
    h.typeKey('dbq', '5');
    h.typeKey('leq', '4');
    assert.equal(h.score.textContent, '4');
    assert.equal(h.composite.textContent, 'Estimated Composite Score: 76.2 / 100 composite points');
    assert.match(h.needed.innerHTML, /<span>AP 5<\/span><strong>\+3\.8 pts<\/strong>/);

    // 9. Zero inputs are valid whole numbers (0/0 -> AP 1, 0 composite)
    h.selectSubject('ap-calculus-ab');
    assertCleared(null);
    h.typeKey('mcq', '0');
    h.typeKey('frq', '0');
    assert.equal(h.score.textContent, '1');
    assert.equal(h.composite.textContent, 'Estimated Composite Score: 0 / 108 composite points');

    // 10. Clear button empties inputs, clears output, resets URL, and focuses first input
    h.clickClear();
    assertCleared(null);
    assert.equal(h.window.location.search, '');
    assert.equal(h.document.activeElement, h.inputByKey('mcq'));

    // 11. Query string valid -> invalid matrix -> different valid
    h.navigate('/ap-score-calculator-2026/?subject=ap-calculus-ab&mcq=34&frq=38');
    assert.equal(h.score.textContent, '4');
    assert.equal(h.composite.textContent, 'Estimated Composite Score: 78 / 108 composite points');

    const invalidQueries = [
      ['?subject=ap-cybersecurity', /not a dedicated cutoff model.*AP Cybersecurity and AP Seminar/],
      ['?subject=ap-seminar', /not a dedicated cutoff model.*AP Cybersecurity and AP Seminar/],
      ['?subject=unknown-ap-exam', /not a dedicated cutoff model/],
      ['?subject=', /Subject query parameter is empty/],
      ['?subject=ap-calculus-ab&mcq=34', /Free Response .* is required/],
      ['?subject=ap-calculus-ab&mcq=34&frq=', /Free Response .* is required/],
      ['?subject=ap-calculus-ab&mcq=abc&frq=38', /Multiple Choice value "abc" is not a valid whole number/],
      ['?subject=ap-calculus-ab&mcq=NaN&frq=38', /Multiple Choice value "NaN" is not a valid whole number/],
      ['?subject=ap-calculus-ab&mcq=34.5&frq=38', /whole number \(no decimals\)/],
      ['?subject=ap-calculus-ab&mcq=99&frq=38', /between 0 and 45 questions/],
      ['?subject=ap-calculus-ab&mcq=-3&frq=38', /whole number from 0 to 45 questions/],
      ['?subject=ap-calculus-ab&mcq=34&mcq=bad&frq=38', /multiple query values/]
    ];

    for (const [qs, expectedErr] of invalidQueries) {
      h.navigate(`/ap-score-calculator-2026/${qs}`);
      assertCleared(expectedErr);
    }

    // 12. Keyboard recovery from invalid query value replaces cleared state with valid result
    h.navigate('/ap-score-calculator-2026/?subject=ap-calculus-ab&mcq=abc&frq=38');
    assertCleared(/value "abc"/);
    h.typeKey('mcq', '30');
    assert.equal(h.score.textContent, '4');
    assert.equal(h.composite.textContent, 'Estimated Composite Score: 74 / 108 composite points');
    assert.equal(h.validation.hidden, true);

    // 13. Query string transition to different valid subject replaces previous output cleanly
    h.navigate('/ap-score-calculator-2026/?subject=ap-csp&mcq=52&create=24');
    assert.equal(h.select.value, 'ap-csp');
    assert.equal(h.score.textContent, '4');
    assert.equal(h.composite.textContent, 'Estimated Composite Score: 76 / 100 composite points');
    assert.match(h.breakdown.innerHTML, /52\/70 questions/);
    assert.match(h.breakdown.innerHTML, /24\/30 estimated rubric points/);

    // 14. Analytics tracking query parameters do not break calculation or empty waiting state
    h.navigate('/ap-score-calculator-2026/?utm_source=search&utm_medium=organic');
    assertCleared(null);
    h.navigate('/ap-score-calculator-2026/?utm_source=search&subject=ap-calculus-ab&mcq=34&frq=38');
    assert.equal(h.score.textContent, '4');
    assert.equal(h.composite.textContent, 'Estimated Composite Score: 78 / 108 composite points');

    // 15. Recovery from unsupported AP Cybersecurity query via AP Cybersecurity/Seminar deep link + subject switch
    h.navigate('/ap-score-calculator-2026/?subject=ap-cybersecurity');
    assertCleared(/ap-cybersecurity/);

    assert.equal(h.focusLinks.length, 2, 'expected focus deep links from both AP Cybersecurity and AP Seminar cards');
    for (const link of h.focusLinks) {
      h.root.scrollCalls.length = 0;
      h.select.focused = false;
      const clickEvent = link.dispatchEvent({ type: 'click' });
      assert.equal(clickEvent.defaultPrevented, true);
      assert.equal(h.window.location.hash, '#hub-calculator');
      assert.equal(h.root.scrollCalls.length, 1);
      assert.equal(h.document.activeElement, h.select);
    }

    // 16. Worked-example preset deep link cleanly loads 34 MCQ / 38 FRQ -> 78/108 AP 4
    assert.equal(h.presetLinks.length, 1, 'expected worked-example preset link');
    h.root.scrollCalls.length = 0;
    const presetEvent = h.presetLinks[0].dispatchEvent({ type: 'click' });
    assert.equal(presetEvent.defaultPrevented, true);
    assert.equal(h.window.location.search, '?subject=ap-calculus-ab&mcq=34&frq=38');
    assert.equal(h.window.location.hash, '#hub-calculator');
    assert.equal(h.root.scrollCalls.length, 1);
    assert.equal(h.select.value, 'ap-calculus-ab');
    assert.equal(h.score.textContent, '4');
    assert.equal(h.composite.textContent, 'Estimated Composite Score: 78 / 108 composite points');
    assert.equal(h.validation.hidden, true);
    assert.equal(h.breakdown.hidden, false);
  });
}

test('hub CSS enforces accessible focus states, anchor scroll offsets, and mobile overflow safety', () => {
  const styles = readFileSync(new URL('../dist/assets/styles.css', import.meta.url), 'utf8');

  assert.match(styles, /select:focus-visible/);
  assert.match(styles, /scroll-margin-top:84px/);
  assert.match(styles, /scroll-margin-top:16px/);
  assert.match(styles, /\.hub-input-grid \.field-title\{white-space:normal;overflow-wrap:anywhere\}/);
  assert.match(styles, /@media\(max-width:980px\)\{\.hub-calc-card\{grid-template-columns:1fr\}\}/);
  assert.match(styles, /@media\(max-width:760px\)\{\.hub-io-grid,\.hub-specialty-grid\{grid-template-columns:1fr\}\}/);
  assert.match(styles, /@media\(max-width:640px\)\{[^}]*\.hub-input-grid\{grid-template-columns:1fr\}/);
});
