// One security-header boundary for every 3103 response.
//
// The same listener serves the public website, JSON, redirects, proxied native
// pages and streamed bodies. Applying the headers where the listener starts,
// instead of in each route, keeps a newly added route from silently opting out
// (GitHub #100). `frame-ancestors` is merged rather than replaced: a proxied
// page may bring its own CSP, and dropping it to add framing protection would
// trade one protection for another.
const HSTS = 'max-age=31536000';

const find = (headers, name) => Object.keys(headers).find(key => key.toLowerCase() === name);

export const securityHeaders = Object.freeze({
  'X-Frame-Options': 'SAMEORIGIN',
  'Content-Security-Policy': "frame-ancestors 'self'",
  'Strict-Transport-Security': HSTS,
});

export function securityResponseHeaders(headers = {}) {
  const result = { ...headers };
  const cspKey = find(result, 'content-security-policy');
  const csp = cspKey === undefined ? '' : String(result[cspKey] ?? '');
  if (!/frame-ancestors/i.test(csp)) {
    result['Content-Security-Policy'] = csp ? `${csp.replace(/;\s*$/, '')}; frame-ancestors 'self'` : "frame-ancestors 'self'";
  }
  if (find(result, 'x-frame-options') === undefined) result['X-Frame-Options'] = 'SAMEORIGIN';
  if (find(result, 'strict-transport-security') === undefined) result['Strict-Transport-Security'] = HSTS;
  return result;
}

// Set headers on a response that has not started. A route that already set a
// stronger policy keeps it; every other route inherits the boundary.
export function applySecurityHeaders(response) {
  if (!response || response.headersSent || response.writableEnded || response.destroyed) return;
  for (const [name, value] of Object.entries(securityHeaders)) {
    if (!response.hasHeader(name)) response.setHeader(name, value);
  }
}
