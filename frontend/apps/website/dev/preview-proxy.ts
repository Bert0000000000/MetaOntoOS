/** Preserve untrusted origins; never turn another local port into a same-origin login. */
export interface PreviewPair { developmentPort: number; platformOrigin: string }
export function validatePreviewPair(pair: PreviewPair): PreviewPair {
  const url = new URL(pair.platformOrigin);
  if (!Number.isInteger(pair.developmentPort) || pair.developmentPort < 1024 || pair.developmentPort > 65535
    || url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash || url.origin !== pair.platformOrigin) {
    throw new Error('Development preview requires explicit loopback origins.');
  }
  return pair;
}
export function previewOrigin(headers: { host?: string; origin?: string | string[] }, pair: PreviewPair = { developmentPort: 5174, platformOrigin: 'http://127.0.0.1:3101' }): string | undefined {
  validatePreviewPair(pair);
  const origin = typeof headers.origin === 'string' ? headers.origin : undefined;
  const ownOrigin = `http://${headers.host}`;
  if ([`http://127.0.0.1:${pair.developmentPort}`, `http://localhost:${pair.developmentPort}`].includes(ownOrigin) && origin === ownOrigin) return pair.platformOrigin;
  return origin;
}
