// Production-only public tag loaders and the single shared event helper.
// Loaded from static code: independent of any settings API or database.
// Keeps the existing GA4/GTM tags untouched and never writes site_settings.

// Public analytics ids kept in production code (Shipsite settings snapshot).
const analyticsTags = {
  ga4: 'G-8YKL96LGT4',
  plausible: { src: 'https://plausible.shipsolo.io/js/script.js', domain: 'apscorecalculator.store' },
  cloudflare: '' // beacon token; only load the beacon when a token is supplied
};

const PRODUCTION_HOST = 'apscorecalculator.store';
const isProduction = typeof location !== 'undefined' && location.hostname === PRODUCTION_HOST;
const SERVER_ONLY_NAMES = new Set(['purchase', 'refund', 'paid_task', 'checkout_started', 'checkout_completed', 'checkout_expired', 'payment_failed', 'checkout_error']);

let measurementAllowed = false; // consent state for vendor scripts
let pageViewSent = false;

function injectScript(attrs) {
  const script = document.createElement('script');
  for (const [key, value] of Object.entries(attrs)) script.setAttribute(key, value);
  document.head.appendChild(script);
  return script;
}

function scriptLoaded(marker) {
  return !!document.querySelector(`script[${marker}]`);
}

function loadPlausible() {
  if (!analyticsTags.plausible?.src || !analyticsTags.plausible?.domain) return;
  if (scriptLoaded('data-domain')) return;
  injectScript({
    defer: '',
    'data-domain': analyticsTags.plausible.domain,
    src: analyticsTags.plausible.src
  });
}

function loadCloudflareBeacon() {
  const token = analyticsTags.cloudflare;
  if (!token) return; // no token supplied: load nothing
  if (window.__shipsiteCfBeacon) return;
  window.__shipsiteCfBeacon = true;
  injectScript({ defer: '', src: 'https://static.cloudflareinsights.com/beacon.min.js', 'data-cf-beacon': JSON.stringify({ token }) });
}

function loadVendors() {
  if (!isProduction || !measurementAllowed) return;
  // GA4 is already initialized once by the page's inline gtag + gtag/js tag; do not duplicate it.
  loadPlausible();
  loadCloudflareBeacon();
}

function randomHex(bytes) {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return [...values].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function shortPlain(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9_.-]{0,39}$/i.test(value) ? value : undefined;
}

// The single shared helper: POSTs first-party events to /api/_site/events only when each happens.
// Never sends server-only names and never forwards a client-claimed build version as authorization.
export function track(name, props = {}) {
  if (!/^[a-z][a-z0-9_]{1,39}$/.test(name || '')) return;
  if (SERVER_ONLY_NAMES.has(name)) return; // pages may not report server-only events
  if (!isProduction && typeof location !== 'undefined' && !/\.pages\.dev$|localhost/.test(location.hostname)) {
    // preview and production both record; other hosts are local dev
  }
  window.__shipsiteEvents = window.__shipsiteEvents || [];
  window.__shipsiteEvents.push({ name, path: location.pathname, at: new Date().toISOString() });
  if (isProduction && measurementAllowed) {
    try { if (typeof window.gtag === 'function') window.gtag('event', name, props); } catch (e) {}
    try { if (typeof window.plausible === 'function') window.plausible(name, { props }); } catch (e) {}
    try { if (typeof window.clarity === 'function') { window.clarity('event', name); window.clarity('set', 'funnel_step', name); } } catch (e) {}
  }
  // Preserve the first-party build marker from the deployed build only (never client-invented):
  // strip any client-claimed markers first, then re-apply only the build's own trusted values.
  const marker = window.__SHIPSITE_BUILD__ || {};
  const eventProps = { ...props };
  delete eventProps.site_version_id;
  delete eventProps.site_commit_sha;
  if (typeof marker.site_version_id === 'string' && marker.site_version_id) eventProps.site_version_id = marker.site_version_id;
  if (typeof marker.site_commit_sha === 'string' && /^[0-9a-f]{40}$/.test(marker.site_commit_sha)) eventProps.site_commit_sha = marker.site_commit_sha;
  const body = { name, path: location.pathname, props: eventProps, sid: measurementAllowed ? (sessionStorage.getItem('shipsite_sid') || '') : '' };
  const payload = JSON.stringify(body);
  try {
    if (navigator.sendBeacon) navigator.sendBeacon('/api/_site/events', new Blob([payload], { type: 'application/json' }));
    else fetch('/api/_site/events', { method: 'POST', body: payload, keepalive: true, headers: { 'Content-Type': 'application/json' } });
  } catch (e) {}
}

function pageViewProps() {
  const props = {};
  try {
    const nav = performance.getEntriesByType?.('navigation')?.[0];
    const referrer = document.referrer ? new URL(document.referrer).hostname : '';
    const external = referrer && referrer !== location.hostname;
    if ((external || !document.referrer) && nav?.type !== 'reload') {
      props.entrance = true;
      if (external) props.referrer = referrer;
    }
    const utm = new URL(location.href).searchParams.get('utm_source');
    if (utm && /^[a-z0-9][a-z0-9_.-]{0,39}$/i.test(utm)) props.utm_source = utm;
  } catch (e) {}
  return props;
}

function sendPageView() {
  if (pageViewSent) return;
  pageViewSent = true;
  track('page_view', pageViewProps());
}

function allowMeasurement(allowed) {
  measurementAllowed = !!allowed;
  if (measurementAllowed) {
    if (measurementAllowed && !sessionStorage.getItem('shipsite_sid')) {
      try { sessionStorage.setItem('shipsite_sid', randomHex(8)); } catch (e) {}
    }
    loadVendors();
  }
}

export function initAnalytics() {
  window.addEventListener('shipsite:analytics-consent', (event) => allowMeasurement(!!event.detail));
  window.allowMeasurement = allowMeasurement;
  if (isProduction) {
    // page_view is recorded when it happens, via the shared helper, exactly once.
    if (document.visibilityState === 'visible') sendPageView();
    else document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sendPageView(); }, { once: true });
  }
}

if (typeof document !== 'undefined') initAnalytics();
