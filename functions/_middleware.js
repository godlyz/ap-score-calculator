export const DEFAULT_PLAUSIBLE_ORIGIN = 'https://plausible.shipsolo.io';

export const BASE_MEASUREMENT_HOSTS = Object.freeze([
  'https://*.google-analytics.com',
  'https://*.analytics.google.com',
  'https://*.googletagmanager.com',
  'https://www.google.com',
  'https://*.clarity.ms',
  'https://cloudflareinsights.com',
  'https://static.cloudflareinsights.com',
]);

export const MEASUREMENT_HOSTS = Object.freeze([
  ...BASE_MEASUREMENT_HOSTS,
  DEFAULT_PLAUSIBLE_ORIGIN,
]);

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

function extractHttpsOrigin(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

function resolveMeasurementHosts(options = {}) {
  const plausibleOrigin =
    extractHttpsOrigin(options?.plausibleOrigin) ||
    extractHttpsOrigin(options?.plausibleSrc) ||
    DEFAULT_PLAUSIBLE_ORIGIN;
  return [...BASE_MEASUREMENT_HOSTS, plausibleOrigin];
}

function parseCsp(headerValue) {
  const directives = [];
  if (typeof headerValue !== 'string') return directives;
  for (const part of headerValue.split(';')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const tokens = trimmed.split(/\s+/);
    const [name, ...sources] = tokens;
    if (!name) continue;
    directives.push({ name, sources });
  }
  return directives;
}

function mergeSources(existingSources, requiredHosts) {
  const filtered = existingSources.filter(
    (token) => token.toLowerCase() !== "'none'"
  );
  const result = [];
  const seen = new Set();

  if (filtered.length === 0) {
    result.push("'self'");
    seen.add("'self'");
  } else {
    for (const token of filtered) {
      const key = token.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        result.push(token);
      }
    }
  }

  for (const host of requiredHosts) {
    const key = host.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(host);
    }
  }

  return result;
}

function serializeCsp(directives) {
  return directives
    .map((directive) =>
      directive.sources.length > 0
        ? `${directive.name} ${directive.sources.join(' ')}`
        : directive.name
    )
    .join('; ');
}

function augmentCsp(headerValue, requiredHosts) {
  const directives = parseCsp(headerValue);
  const defaultSrc = directives.find(
    (directive) => directive.name.toLowerCase() === 'default-src'
  );
  const fallbackSources = defaultSrc ? defaultSrc.sources : ["'self'"];

  let hasScriptSrc = false;
  let hasConnectSrc = false;

  const updated = directives.map((directive) => {
    const lowerName = directive.name.toLowerCase();
    if (lowerName === 'script-src' || lowerName === 'script-src-elem') {
      if (lowerName === 'script-src') hasScriptSrc = true;
      return {
        name: directive.name,
        sources: mergeSources(directive.sources, requiredHosts),
      };
    }
    if (lowerName === 'connect-src') {
      hasConnectSrc = true;
      return {
        name: directive.name,
        sources: mergeSources(directive.sources, requiredHosts),
      };
    }
    return directive;
  });

  if (!hasScriptSrc) {
    updated.push({
      name: 'script-src',
      sources: mergeSources(fallbackSources, requiredHosts),
    });
  }
  if (!hasConnectSrc) {
    updated.push({
      name: 'connect-src',
      sources: mergeSources(fallbackSources, requiredHosts),
    });
  }

  return serializeCsp(updated);
}

export function withMeasurementHosts(response, options = {}) {
  if (!response || !response.headers) {
    return response;
  }

  const requiredHosts = resolveMeasurementHosts(options);
  const existingCsp = response.headers.get('content-security-policy');
  const nextCsp = existingCsp
    ? augmentCsp(existingCsp, requiredHosts)
    : serializeCsp([
        { name: 'script-src', sources: mergeSources(["'self'"], requiredHosts) },
        { name: 'connect-src', sources: mergeSources(["'self'"], requiredHosts) },
      ]);

  const headers = new Headers(response.headers);
  headers.set('content-security-policy', nextCsp);

  const body = NULL_BODY_STATUSES.has(response.status) ? null : response.body;
  return new Response(body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function onRequest(context) {
  const response = await context.next();
  const plausibleOrigin =
    extractHttpsOrigin(context?.env?.PLAUSIBLE_ORIGIN) ||
    extractHttpsOrigin(context?.env?.PLAUSIBLE_SRC) ||
    DEFAULT_PLAUSIBLE_ORIGIN;
  return withMeasurementHosts(response, { plausibleOrigin });
}
