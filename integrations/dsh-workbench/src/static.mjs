import { realpath, readFile, stat } from 'node:fs/promises';
import { resolve, relative, isAbsolute, extname, sep } from 'node:path';
import { createHash } from 'node:crypto';

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const inside = (root, path) => { const part = relative(root, path); return part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part); };

/** Host carrier delegates admission to dsh; only prototype files are readable. */
export function createStaticHandler({ root, authorize, expectedHashes }) {
  const rootReady = realpath(root);
  return async (req, res) => {
    const finish = (status, body = '') => { res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(req.method === 'HEAD' ? undefined : body); };
    const rejection = authorize(req);
    if (rejection !== undefined) return finish(rejection, 'Local dsh browser authorization required. Open the official launch entry first.');
    if (!['GET', 'HEAD'].includes(req.method)) return finish(405, 'Method not allowed');
    let path;
    try { path = decodeURIComponent((req.url || '').split('?')[0]); } catch { return finish(400, 'Invalid path'); }
    if (path.includes('\\') || path.includes('\0') || path.split('/').some(part => part === '..' || part === '.')) return finish(400, 'Invalid path');
    if (path !== '/metaontoos' && !path.startsWith('/metaontoos/')) return finish(404);
    const part = path.slice('/metaontoos'.length).replace(/^\//, '') || 'index.html';
    if (!types[extname(part).toLowerCase()]) return finish(404);
    if (expectedHashes && !expectedHashes.has(part)) return finish(404);
    try {
      const base = await rootReady;
      const candidate = resolve(base, part);
      if (!inside(base, candidate)) return finish(403);
      const actual = await realpath(candidate);
      if (!inside(base, actual)) return finish(403);
      if (!(await stat(actual)).isFile()) return finish(404);
      const body = await readFile(actual);
      if (expectedHashes && createHash('sha256').update(body).digest('hex') !== expectedHashes.get(part)) return finish(409, 'Prototype snapshot integrity check failed; rebuild before serving changed files.');
      res.writeHead(200, { 'Content-Type': types[extname(actual).toLowerCase()], 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': "frame-ancestors 'self'" });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) { return finish(['ENOENT', 'ENOTDIR'].includes(error.code) ? 404 : 500); }
  };
}
