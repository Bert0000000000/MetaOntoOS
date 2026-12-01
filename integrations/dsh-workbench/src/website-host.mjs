import { readdir, realpath, readFile, lstat } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep, extname } from 'node:path';
import { createHash } from 'node:crypto';

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const inside = (base, file) => { const part = relative(base, file); return part !== '..' && !part.startsWith(`..${sep}`) && !isAbsolute(part); };
const digest = body => createHash('sha256').update(body).digest('hex');
const publicPages = new Set(['/', '/login', '/login/']);
export const acceptsHtml = value => typeof value === 'string' && value.split(',').some(range => {
  const [type, ...parameters] = range.split(';');
  const quality = parameters.find(parameter => /^\s*q\s*=/i.test(parameter));
  return type.trim().toLowerCase() === 'text/html' && (quality === undefined || Number(quality.split('=', 2)[1]) > 0);
});

export async function createWebsiteHandler({ root, authorize }) {
  const base = await realpath(root);
  const files = new Map();
  async function collect(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = resolve(directory, entry.name);
      if ((await lstat(file)).isSymbolicLink()) throw new Error('Website build must not contain links.');
      if (entry.isDirectory()) await collect(file);
      else if (entry.isFile() && mime[extname(file)]) files.set(relative(base, file).split(sep).join('/'), digest(await readFile(file)));
    }
  }
  await collect(base);
  if (!files.has('index.html')) throw new Error('Build frontend/apps/website before starting the platform.');
  return async (req, res) => {
    const finish = (status, body = '') => { res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(req.method === 'HEAD' ? undefined : body); };
    // Public marketing content does not need operator credentials; hostile Host/Origin still fails.
    const rejection = authorize(req);
    if (rejection !== undefined && rejection !== 401) return finish(rejection);
    if (!['GET', 'HEAD'].includes(req.method)) return finish(405);
    let path;
    try { path = decodeURIComponent((req.url || '').split('?')[0]); } catch { return finish(400); }
    if (path.includes('\\') || path.includes('\0') || path.split('/').some(part => part === '..' || part === '.')) return finish(400);
    if (!publicPages.has(path) && path !== '/website' && !path.startsWith('/website/')) return finish(404);
    const part = publicPages.has(path) || ['/website', '/website/', '/website/login', '/website/login/', '/website/ai-settings', '/website/ai-settings/'].includes(path) ? 'index.html' : path.slice('/website/'.length);
    if (!files.has(part)) return finish(404);
    try {
      const file = await realpath(resolve(base, part)); if (!inside(base, file)) return finish(403);
      const body = await readFile(file);
      if (digest(body) !== files.get(part)) return finish(409, 'Website build changed; restart its owned platform instance.');
      res.writeHead(200, { 'Content-Type': mime[extname(file)], 'Content-Length': body.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Content-Security-Policy': "frame-ancestors 'self'" });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch { return finish(404); }
  };
}

/** Local development handoff only. This is never an enterprise login or an API grant. */
export function createPreviewEntryHandler({ origin, config, platformInstance, authorize, authenticatedUrl }) {
  return async (req, res) => {
    const finish = (status, text) => { res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(text); };
    if (req.method !== 'POST') return finish(405, 'Use the website login button.');
    const rejection = authorize(req);
    if ((rejection !== undefined && rejection !== 401) || req.headers.origin !== origin || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket?.localAddress)) return finish(403, 'Same-origin local access is required.');
    if (!platformInstance || config.authMode === 'account' || !config.allowPreview || config.supabaseUrl) return finish(409, 'Local front-end experience is disabled. Use the configured identity entry.');
    // One explicit, empty POST bridges the user's local operator browser via the official exchange.
    // No email/password or business authorization is accepted from the request.
    res.writeHead(303, { Location: authenticatedUrl(`${origin}/workbench#metaontoos-frontend-preview`), 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    res.end();
  };
}

export async function registerWebsiteHost(ctx, { packageRoot, config }) {
  const authorize = req => ctx.connection.requestRejection(req);
  const handler = await createWebsiteHandler({ root: process.env.METAONTOOS_WEBSITE_ROOT || resolve(packageRoot, '../../frontend/apps/website/dist'), authorize });
  // The official remote-connection plugin owns an exact "/" route for its QR/pairing
  // entry. Register the public pages normally; if "/" is already taken, serve it
  // through the request phase instead of aborting plugin activation. A token-bearing
  // "/" stays with the official authentication-token exchange.
  for (const path of publicPages) {
    ctx.effect(() => {
      try { return ctx.webServer.register({ kind: 'exact', path, handler }); }
      catch (error) {
        if (path !== '/' || !/duplicate exact route/.test(String(error?.message))) throw error;
        return ctx.on('webserver/request', (request, response, next) => {
          let url;
          try { url = new URL(request.url ?? '/', 'http://local'); } catch { return next(); }
          if (url.pathname !== '/' || url.searchParams.has('token')) return next();
          return handler(request, response);
        });
      }
    });
  }
  // Account mode already carries the platform session cookie; the official token
  // is exchanged only at "/", so drop a token left on the workbench entry.
  if (typeof ctx.on === 'function') ctx.effect(() => ctx.on('webserver/request', (request, response, next) => {
    let url;
    try { url = new URL(request.url ?? '/', 'http://local'); } catch { return next(); }
    if (url.pathname === '/workbench' && url.searchParams.has('token') && config?.authMode === 'account') {
      response.writeHead(303, { Location: '/workbench', 'Cache-Control': 'no-store' });
      response.end();
      return;
    }
    return next();
  }));
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: '/website', handler }));
  const origin = `http://127.0.0.1:${ctx.webServer.port}`;
  const entry = createPreviewEntryHandler({ origin, config, platformInstance: true, authorize, authenticatedUrl: url => ctx.connection.authenticatedUrl(url) });
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: '/metaontoos-platform/preview-entry', handler: entry }));
}
