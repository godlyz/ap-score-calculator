// Shipsite measurement runtime for the built static site (emitted as dist/assets/analytics.js).
//
// The page shell (src/site.js) emits this script with its configuration in data attributes:
//   data-mode                privacy mode: "aggregate" (default), "session", "none"
//   data-production-host     the only host on which loaders and the beacon activate
//   data-endpoint            first-party events endpoint (/api/_site/events)
//   data-plausible-src/-domain  Plausible script and site, when the id is supplied
//   data-gtm-id / data-cf-beacon-token  optional GTM / Cloudflare beacon ids
//   data-site-version-id | data-site-commit-sha  first-party build marker
//
// Loaders run on the production host only and inject missing vendors with
// document.createElement('script'). GA4's gtag.js tag and its single config call are
// already emitted by the page; this runtime never re-initializes GA4 and never depends
// on a settings API or the database being reachable.

(function () {
  'use strict';

  var el = document.currentScript;
  if (!el) return;
  var cfg = el.dataset;
  var mode = cfg.mode || 'aggregate';

  // Privacy first: "none" loads nothing and sends nothing.
  if (mode === 'none') return;

  var productionHost = cfg.productionHost || '';
  var isProduction = Boolean(productionHost) && window.location.hostname === productionHost;
  var endpoint = cfg.endpoint || '/api/_site/events';

  // First-party build marker from the deployed build (validated SHIPSITE_EVENT_VERSION,
  // else the immutable deployment commit). Omitted when the build had neither; this
  // runtime never invents one from time, branch, or request data, and never forwards
  // it to third-party vendors — it goes to the site's own events endpoint only.
  var marker = {};
  if (cfg.siteVersionId) marker.site_version_id = cfg.siteVersionId;
  else if (cfg.siteCommitSha) marker.site_commit_sha = cfg.siteCommitSha;

  var events = window.__shipsiteEvents = window.__shipsiteEvents || [];

  function addScript(src, attrs) {
    var script = document.createElement('script');
    script.src = src;
    script.async = true;
    if (attrs) {
      for (var key in attrs) script.setAttribute(key, attrs[key]);
    }
    document.head.appendChild(script);
    return script;
  }

  // Missing vendors only, production only. GA4 is not a missing vendor here.
  if (isProduction) {
    if (cfg.plausibleSrc && cfg.plausibleDomain) {
      window.plausible = window.plausible || function () {
        (window.plausible.q = window.plausible.q || []).push(arguments);
      };
      addScript(cfg.plausibleSrc, { 'data-domain': cfg.plausibleDomain, defer: 'defer' });
    }
    if (cfg.gtmId) {
      addScript('https://www.googletagmanager.com/gtm.js?id=' + encodeURIComponent(cfg.gtmId));
    }
    if (cfg.cfBeaconToken) {
      addScript('https://static.cloudflareinsights.com/beacon.min.js', {
        'data-cf-beacon': JSON.stringify({ token: cfg.cfBeaconToken })
      });
    }
  }

  // "aggregate" is consented-by-design (anonymous counts, nothing kept in the browser).
  // "session" waits for the site's consent control before anything is sent, then stamps
  // events with a 16-hex visit id kept only in sessionStorage for 30 idle minutes.
  var consented = mode !== 'session';
  if (mode === 'session') {
    window.addEventListener('shipsite:analytics-consent', function (event) {
      consented = Boolean(event && event.detail);
    });
  }

  function currentSid() {
    var now = Date.now();
    var raw = null;
    try {
      raw = JSON.parse(window.sessionStorage.getItem('shipsite_sid') || 'null');
    } catch (err) {
      raw = null;
    }
    if (raw && typeof raw.sid === 'string' && /^[0-9a-f]{16}$/.test(raw.sid) && now - Number(raw.at || 0) < 1800000) {
      raw.at = now;
      try { window.sessionStorage.setItem('shipsite_sid', JSON.stringify(raw)); } catch (err) { /* storage unavailable */ }
      return raw.sid;
    }
    var cryptoRef = window.crypto || window.msCrypto;
    if (!cryptoRef || !cryptoRef.getRandomValues) return '';
    var bytes = new Uint8Array(8);
    cryptoRef.getRandomValues(bytes);
    var sid = '';
    for (var i = 0; i < bytes.length; i += 1) sid += ('0' + bytes[i].toString(16)).slice(-2);
    try { window.sessionStorage.setItem('shipsite_sid', JSON.stringify({ sid: sid, at: now })); } catch (err) { /* storage unavailable */ }
    return sid;
  }

  function pageViewProps() {
    var props = {};
    var navigation = null;
    try { navigation = window.performance.getEntriesByType('navigation')[0] || null; } catch (err) { navigation = null; }
    if (navigation && navigation.type === 'reload') return props;
    if (!document.referrer) {
      props.entrance = true;
    } else {
      try {
        var referrer = new URL(document.referrer);
        if (referrer.hostname && referrer.hostname !== window.location.hostname) {
          props.entrance = true;
          props.referrer = referrer.hostname;
        }
      } catch (err) { /* unparsable referrer: not an entrance source */ }
    }
    if (props.entrance) {
      try {
        var utmSource = new URL(window.location.href).searchParams.get('utm_source');
        if (utmSource) props.utm_source = String(utmSource).slice(0, 40);
      } catch (err) { /* no utm_source */ }
    }
    return props;
  }

  // The one reporting helper: buffers {name, path, at} in window.__shipsiteEvents,
  // forwards other names to the platforms the page actually loaded, and POSTs
  // {name, path, props, sid} to the site's own events endpoint. Events are reported
  // only when they happen; page_view happens once per page load here. page_view is
  // not re-forwarded to plausible/gtag because both track page views automatically.
  function track(name, props) {
    var path = window.location.pathname;
    events.push({ name: name, path: path, at: new Date().toISOString() });
    if (!isProduction) return;
    if (mode === 'session' && !consented) return;

    var vendorProps = {};
    for (var key in (props || {})) vendorProps[key] = props[key];
    if (name !== 'page_view') {
      if (typeof window.gtag === 'function') {
        try { window.gtag('event', name, vendorProps); } catch (err) { /* measurement must not break the page */ }
      }
      if (typeof window.plausible === 'function') {
        try { window.plausible(name, { props: vendorProps }); } catch (err) { /* measurement must not break the page */ }
      }
    }

    var eventProps = {};
    for (var propKey in vendorProps) eventProps[propKey] = vendorProps[propKey];
    for (var markerKey in marker) eventProps[markerKey] = marker[markerKey];
    var payload = JSON.stringify({
      name: name,
      path: path,
      props: eventProps,
      sid: mode === 'session' ? currentSid() : ''
    });
    try {
      if (navigator.sendBeacon) {
        navigator.sendBeacon(endpoint, new Blob([payload], { type: 'application/json' }));
      } else {
        fetch(endpoint, { method: 'POST', keepalive: true, body: payload }).catch(function () {});
      }
    } catch (err) { /* measurement must not break the page */ }
  }

  window.__shipsiteTrack = track;
  track('page_view', pageViewProps());
})();
