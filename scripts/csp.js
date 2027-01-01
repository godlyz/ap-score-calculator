// Content-Security-Policy assembly shared by the site build (and importable
// by Worker code) so every deployment emits the same measurement hosts.
//
// withMeasurementHosts(policy) appends the hosts required by the analytics
// setup — Google Analytics 4, Microsoft Clarity, the Cloudflare Insights
// beacon, and the Plausible origin — to connect-src and to every script-src
// directive of the given policy string. Existing directives and sources are
// preserved verbatim and in order; hosts already present are never
// duplicated and nothing is ever removed.

export const MEASUREMENT_HOSTS = [
  'https://*.google-analytics.com',
  'https://*.analytics.google.com',
  'https://*.googletagmanager.com',
  'https://www.google.com',
  'https://*.clarity.ms',
  'https://cloudflareinsights.com',
  'https://static.cloudflareinsights.com',
  'https://plausible.shipsolo.io'
];

const MEASUREMENT_DIRECTIVES = new Set(['script-src', 'connect-src']);

function directiveName(directive) {
  const spaceAt = directive.indexOf(' ');
  return spaceAt === -1 ? directive : directive.slice(0, spaceAt);
}

function directiveSources(directive) {
  const spaceAt = directive.indexOf(' ');
  return spaceAt === -1 ? [] : directive.slice(spaceAt + 1).split(/\s+/).filter(Boolean);
}

function withAddedSources(directive, sources) {
  const name = directiveName(directive);
  const merged = directiveSources(directive);
  for (const source of sources) {
    if (!merged.includes(source)) merged.push(source);
  }
  return merged.length > 0 ? `${name} ${merged.join(' ')}` : name;
}

export function withMeasurementHosts(policy) {
  if (typeof policy !== 'string' || policy.trim() === '') return policy;
  return policy
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((directive) =>
      MEASUREMENT_DIRECTIVES.has(directiveName(directive))
        ? withAddedSources(directive, MEASUREMENT_HOSTS)
        : directive
    )
    .join('; ');
}
