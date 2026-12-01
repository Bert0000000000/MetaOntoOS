/** Only browser-safe Auth settings are exposed; host access is still official dsh admission. */
export function readPlatformConfig(env = process.env, { authMode } = {}) {
  if (authMode === 'account') return { supabaseUrl: null, supabasePublishableKey: null, allowPreview: false, authMode: 'account' };
  const rawUrl = env.METAONTOOS_SUPABASE_URL?.trim();
  const key = env.METAONTOOS_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!rawUrl && !key) return { supabaseUrl: null, supabasePublishableKey: null, allowPreview: env.METAONTOOS_ALLOW_PREVIEW !== 'false' };
  if (!rawUrl || !key) throw new Error('Both Supabase URL and public publishable key must be configured.');
  const url = new URL(rawUrl);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) || url.username || url.password || url.search || url.hash) throw new Error('Supabase URL must use HTTPS (HTTP is allowed only on loopback).');
  let publicKey = key.startsWith('sb_publishable_');
  if (!publicKey && key.split('.').length === 3) {
    try { publicKey = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString('utf8')).role === 'anon'; } catch { publicKey = false; }
  }
  if (!publicKey) throw new Error('Only a public Supabase publishable or anon key is accepted.');
  return { supabaseUrl: rawUrl.replace(/\/$/, ''), supabasePublishableKey: key, allowPreview: false };
}

export function createPlatformConfigHandler({ config, authorize }) {
  return async (req, res) => {
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    const rejection = authorize(req);
    if (rejection !== undefined) { res.writeHead(rejection, headers); res.end(); return; }
    if (!['GET', 'HEAD'].includes(req.method)) { res.writeHead(405, { ...headers, Allow: 'GET, HEAD' }); res.end(); return; }
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(config));
  };
}

export function registerPlatformHost(ctx, { authMode } = {}) {
  const config = readPlatformConfig(process.env, { authMode });
  // Browser-safe bootstrap config (Supabase public URL/key, preview flag, auth mode).
  // The account webserver delegates this exact route; native admission is not required
  // to learn how to render the login layer.
  const handler = createPlatformConfigHandler({ config, authorize: () => undefined });
  ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: '/metaontoos-platform/config', handler }));
  // The client bundle may be starved by a busy module connection pool on first
  // paint; publish the same browser-safe config in the document head so the login
  // layer never depends on a racing fetch.
  if (typeof ctx.on === 'function') ctx.effect(() => ctx.on('webserver/index-inject', table => {
    table.push({ kind: 'global', name: '__METAONTOOS_PLATFORM_CONFIG__', value: config });
  }));
  return config;
}
