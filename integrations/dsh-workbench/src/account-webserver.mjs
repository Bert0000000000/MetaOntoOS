import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readOntologyApiConfigSync, sessionCookieHeader } from './ontology-api-host.mjs';
import { checkAccountManagement, requestAccountApi } from './account-auth-host.mjs';
import {revokeRecognition} from './recognition-revocation.mjs';
import {contextRoot} from './context-root.mjs';
import {acceptsHtml} from './website-host.mjs';
import {applySecurityHeaders,securityHeaders} from './security-headers.mjs';

const packageRoot = fileURLToPath(new URL('../', import.meta.url));
// These fixed business gateways enforce their own transport/session checks and
// backend domain permissions. Native account/manage admission must not replace
// those permissions or register their HTTP sockets as revocable native streams.
const delegatedRoutes = new Set(['/website', '/plugins', '/metaontoos-platform/auth', '/metaontoos-platform/ontology-api', '/metaontoos-platform/shared-api', '/metaontoos-platform/personal-ai-api', '/metaontoos-platform/ai-api', '/metaontoos-platform/semantic-data-api', '/metaontoos-platform/knowledge-api', '/metaontoos-platform/ontology-kernel-api', '/metaontoos-platform/data-api', '/metaontoos-platform/application-api']);
const inferenceRoute='/metaontoos-platform/recognition-inference';
const publicBusinessRoutes = new Set(['/metaontoos-platform/config', '/metaontoos-platform/preview-entry']);
const sessionMutations = new Set(['/metaontoos-platform/auth/logout', '/metaontoos-platform/auth/login', '/metaontoos-platform/auth/initialize']);
const permissionMutations = new Set(['/metaontoos-platform/shared-api/commands', '/metaontoos-platform/auth/accounts']);
const responseHeaders = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const rejectionBody = status => JSON.stringify({ message: status === 403 ? '原生工作台仅向当前具有账号管理权限的可信管理员开放。' : status === 401 ? '请先通过官网登录账号。' : '工作台权限暂不可确认，请重试。' });
/**
 * /workbench and anything below it is the client-rendered shell, so a refresh or a
 * pasted deep link must return index.html instead of a bare 404 (GitHub #92 A09).
 * A last segment carrying a dot is a file request and keeps the plain 404.
 */
const workbenchHistoryRoute = pathname => typeof pathname === 'string'
  && (pathname === '/workbench' || pathname.startsWith('/workbench/') && !pathname.slice(pathname.lastIndexOf('/') + 1).includes('.'));

function delegatedBusinessRequest(request) {
  try {
    const pathname = new URL(request.url || '/', 'http://local').pathname;
    return pathname === inferenceRoute || publicBusinessRoutes.has(pathname) || [...delegatedRoutes].some(prefix => pathname === prefix || pathname.startsWith(prefix + '/'));
  } catch { return false; }
}

class NativeAccountGate {
  constructor(ctx, { loadConfig, recheckMs, origin }) {
    this.ctx = ctx;
    this.origin = origin;
    this.sessions = new Map();
    this.blockedSessions = new Map();
    this.permissionMutations = 0;
    this.epoch = 0;
    this.failed = false;
    this.accountMode = null;
    // Resolve a synchronous source immediately so admission reflects the loaded
    // mode before the first request. An asynchronous test/injected source stays
    // conservative until it settles instead of briefly opening the bypass.
    try {
      const loaded = loadConfig();
      if (loaded && typeof loaded.then === 'function') {
        this.config = Promise.resolve(loaded).then(config => {
          this.accountMode = !this.failed && config?.authMode === 'account';
          return config;
        }).catch(() => { this.failed = true; this.accountMode = false; return null; });
      } else {
        this.config = Promise.resolve(loaded);
        this.accountMode = !this.failed && loaded?.authMode === 'account';
      }
    } catch {
      this.failed = true;
      this.accountMode = false;
      this.config = Promise.resolve(null);
    }
    // The official static fallback renders its index for a Peer (it reads peer.signal
    // and emits index injections). Native admission here is the account gate, so the
    // server owns one owner Peer for those resource reads.
    this.ownerPeer=(()=>{try{return contextRoot(this.ctx).get('connection')?.createPeer?.({principal:{kind:'owner'}});}catch{return undefined;}})();
    ctx.effect(() => {
      const timer = setInterval(() => { void this.recheck(); }, recheckMs);
      timer.unref?.();
      return () => { clearInterval(timer); this.closeAll(); };
    });
  }

  trustRejection(req) {
    try {
      const connection = contextRoot(this.ctx).get('connection');
      if (!connection) return 503;
      const rejection = connection.requestRejection(req);
      return rejection !== undefined && rejection !== 401 ? rejection : undefined;
    } catch { return 503; }
  }

  closeSession(cookie) {
    revokeRecognition(contextRoot(this.ctx),cookie);
    const sockets = this.sessions.get(cookie);
    this.sessions.delete(cookie);
    for (const socket of sockets?.keys() ?? []) socket.destroy();
  }

  closeAll() {
    revokeRecognition(contextRoot(this.ctx));
    this.epoch++;
    for (const cookie of this.sessions.keys()) this.closeSession(cookie);
  }

  track(cookie, socket) {
    let sockets = this.sessions.get(cookie);
    if (!sockets) { sockets = new Map(); this.sessions.set(cookie, sockets); }
    sockets.set(socket, (sockets.get(socket) ?? 0) + 1);
    let disposed = false;
    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      socket.off('close', cleanup);
      const count = sockets.get(socket);
      if (count > 1) sockets.set(socket, count - 1); else sockets.delete(socket);
      if (!sockets.size && this.sessions.get(cookie) === sockets) this.sessions.delete(cookie);
    };
    socket.once('close', cleanup);
    return cleanup;
  }

  async recheck() {
    if (this.rechecking || !this.sessions.size) return;
    this.rechecking = true;
    try {
      const config = await this.config;
      if (this.failed) { this.closeAll(); return; }
      if (config?.authMode !== 'account') return;
      await Promise.all([...this.sessions.keys()].map(async cookie => {
        // A bounded provider/transport failure also closes native streams; no old grant is cached.
        if (await checkAccountManagement(config, cookie, 2000) !== undefined) this.closeSession(cookie);
      }));
    } finally { this.rechecking = false; }
  }

  async nativeRejection(config, cookie) {
    if (this.permissionMutations || this.blockedSessions.has(cookie)) return 503;
    const epoch = this.epoch;
    const rejection = await checkAccountManagement(config, cookie, 2000);
    if (this.permissionMutations || this.blockedSessions.has(cookie)) return 503;
    return this.epoch !== epoch ? 401 : rejection;
  }

  async beginMutation(req, config, cookie) {
    const path = new URL(req.url || '/', 'http://local').pathname;
    if (req.method !== 'POST' || !permissionMutations.has(path) && !sessionMutations.has(path)) return () => {};
    let origin;
    try { origin = this.origin(); } catch { return () => {}; }
    if (!cookie || req.headers.origin !== origin || String(req.headers['content-type'] || '').split(';', 1)[0].trim().toLowerCase() !== 'application/json') return () => {};
    if (permissionMutations.has(path)) {
      if (await checkAccountManagement(config, cookie, 2000) !== undefined) return () => {};
      this.permissionMutations++;
      this.closeAll();
      return () => { this.closeAll(); this.permissionMutations--; };
    }
    if (!sessionMutations.has(path) || !cookie) return () => {};
    this.epoch++;
    this.blockedSessions.set(cookie, (this.blockedSessions.get(cookie) ?? 0) + 1);
    this.closeSession(cookie);
    return () => {
      this.epoch++;
      this.closeSession(cookie);
      const count = this.blockedSessions.get(cookie);
      if (count > 1) this.blockedSessions.set(cookie, count - 1); else this.blockedSessions.delete(cookie);
    };
  }

  http(handler, delegated = false) {
    return async (req, res, peer) => {
      applySecurityHeaders(res);
      const config = await this.config;
      if (!this.failed && config?.authMode !== 'account') return handler(req, res, peer);
      const reject = status => { res.writeHead(status, responseHeaders); res.end(rejectionBody(status)); };
      if (this.failed) return reject(503);
      const trust = this.trustRejection(req);
      if (trust !== undefined) return reject(trust);
      const cookie = sessionCookieHeader(req);
      if (delegated) {
        const finish = await this.beginMutation(req, config, cookie);
        try { return await handler(req, res, peer); } finally { finish(); }
      }
      const rejected = await this.nativeRejection(config, cookie);
      if (rejected === 401 && ['GET','HEAD'].includes(req.method) && workbenchHistoryRoute(new URL(req.url || '/', 'http://local').pathname) && acceptsHtml(req.headers.accept)) {
        res.writeHead(303, { ...responseHeaders, Location: '/login?reason=session-expired' }); res.end(); return;
      }
      if (rejected !== undefined) return reject(rejected);
      if (req.socket.destroyed) return;
      const cleanup = this.track(cookie, req.socket);
      res.once('finish', cleanup); res.once('close', cleanup);
      try { return await handler(req, res, peer); }
      finally { if (res.writableEnded || res.destroyed) cleanup(); }
    };
  }

  upgrade(handler) {
    return async (req, socket, head, peer) => {
      const config = await this.config;
      if (!this.failed && config?.authMode !== 'account') return handler(req, socket, head, peer);
      const cookie = sessionCookieHeader(req);
      const rejected = this.failed ? 503 : this.trustRejection(req) ?? await this.nativeRejection(config, cookie);
      if (rejected !== undefined) {
        const body = rejectionBody(rejected);
        const security = Object.entries(securityHeaders).map(([name, value]) => `${name}: ${value}\r\n`).join('');
        socket.end(`HTTP/1.1 ${rejected} ${rejected === 401 ? 'Unauthorized' : rejected === 403 ? 'Forbidden' : 'Service Unavailable'}\r\nConnection: close\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\n${security}Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
        return;
      }
      if (socket.destroyed) return;
      const cleanup = this.track(cookie, socket);
      try { return await handler(req, socket, head, peer); } catch (error) { cleanup(); throw error; }
    };
  }
}

/** Wrap only the official public route-registration contract, without a second listener. */
export function createAccountWebServerClass(BaseWebServer, { loadConfig = () => readOntologyApiConfigSync(packageRoot), recheckMs = 3000 } = {}) {
  return class AccountWebServer extends BaseWebServer {
    get accountGuarded() { return true; }
    // Official 0.2.3 answers "required" routes with 503 unless a
    // `webserver/authorize` listener admits the request. Native admission here is
    // NativeAccountGate's job (cookie session + native connection rejection), so
    // answer admission at this seam and keep explicit route denies intact.
    authorize(request, auth) {
      const policy = this.authPolicy(auth, request);
      if (policy === 'deny') return { kind: 'deny', status: 403 };
      // Account mode replaces the official operator admission with the signed-in
      // application session enforced by NativeAccountGate. Preview/diagnostic
      // instances have no application session to verify, so they must retain the
      // official DSH token admission instead of inheriting that bypass.
      // Preview keeps official admission for native DSH routes, while our business
      // gateways keep their own transport/session checks and must remain reachable
      // without a native operator token.
      if (!this.accountGate.accountMode && !delegatedBusinessRequest(request)) return super.authorize(request, auth);
      if (!this.ownerPeer) {
        try { this.ownerPeer = contextRoot(this.ctx).get('connection')?.createPeer?.({ principal: { kind: 'owner' } }); } catch { /* fall through */ }
      }
      // Static resource reads need a Peer carrying a signal; a minimal owner-shaped
      // fallback keeps them renderable if the connection service is still starting.
      return { kind: 'allow', peer: this.ownerPeer ?? { principal: { kind: 'owner' }, signal: request.signal ?? new AbortController().signal } };
    }
    constructor(ctx, config) {
      super(ctx, config);
      this.accountGate = null;
      const gate = new NativeAccountGate(ctx, { loadConfig, recheckMs, origin: () => {
        const host = this.host.includes(':') ? `[${this.host}]` : this.host;
        return new URL(`${this.protocol}//${host}:${this.port}`).origin;
      } });
      this.accountGate = gate;
    }
    register(route) { return super.register({ ...route, handler: this.accountGate.http(route.handler, delegatedRoutes.has(route.path)||route.kind==='exact'&&(['/','/login','/login/',inferenceRoute].includes(route.path)||publicBusinessRoutes.has(route.path))) }); }
    registerUpgrade(route) { return super.registerUpgrade({ ...route, handler: this.accountGate.upgrade(route.handler) }); }
    registerFallback(fallback) {
      // The official frontend-static plugin registers a resource object, not a
      // handler function. Gate that form in place; wrapping it as a handler would
      // make the resource uncallable and the web server answer an empty 400.
      if (typeof fallback !== 'function') {
        const resource = fallback.resource;
        return super.registerFallback({
          ...fallback,
          resource: async (request, peer) => {
            const config = await this.accountGate.config;
            // The official static resource serves its index at "/" only. Rewrite the
            // workbench history path for this read so deep links and refreshes receive
            // the same shell (the page URL itself stays unchanged).
            const url = new URL(request.url, 'http://local');
            const target = workbenchHistoryRoute(url.pathname) ? { ...request, url: new URL('/' + url.search, url), signal: request.signal } : request;
            const effectivePeer = peer ?? { principal: { kind: 'owner' }, signal: request.signal };
            if (!this.accountGate.failed && config?.authMode !== 'account') return resource(target, effectivePeer);
            const headers = request.headers instanceof Headers ? Object.fromEntries(request.headers) : request.headers;
            const cookie = sessionCookieHeader({ headers });
            const rejected = this.accountGate.failed ? 503 : this.accountGate.trustRejection(request) ?? await this.accountGate.nativeRejection(config, cookie);
            if (rejected === 401 && ['GET','HEAD'].includes(request.method) && workbenchHistoryRoute(url.pathname) && acceptsHtml(headers.accept)) {
              return new Response(null, { status: 303, headers: { ...responseHeaders, Location: '/login?reason=session-expired' } });
            }
            if (rejected !== undefined) return new Response(rejectionBody(rejected), { status: rejected, headers: responseHeaders });
            const response = await resource(target, effectivePeer);
            // Refresh the UI-only session projection on the final workbench HTML.
            // It must not depend on a cookie set several 303 hops earlier.
            if (config?.authMode === 'account' && cookie && workbenchHistoryRoute(url.pathname) && response.ok) {
              try {
                const session = await requestAccountApi(config, '/session', { cookie, timeoutMs: 2000 });
                if (session.status === 200 && session.payload?.user?.label && Number.isFinite(Date.parse(session.payload?.expiresAt))) {
                  const view = Buffer.from(JSON.stringify({ user: session.payload.user, expiresAt: session.payload.expiresAt })).toString('base64url');
                  const next = new Headers(response.headers);
                  next.append('set-cookie', `metaontoos_session_view=${view}; Path=/; SameSite=Strict; Max-Age=3600`);
                  return new Response(response.body, { status: response.status, statusText: response.statusText, headers: next });
                }
              } catch { /* keep the shell response */ }
            }
            return response;
          }
        });
      }
      return super.registerFallback(this.accountGate.http(async (req,res,peer) => {
        const url=new URL(req.url||'/','http://local');
        // Deep links and refreshes under /workbench are client-side routes, not files
        // (GitHub #92 A09); only a real file request keeps the plain 404.
        if (!workbenchHistoryRoute(url.pathname) || !['GET','HEAD'].includes(req.method)) return fallback(req,res,peer);
        if (url.pathname==='/workbench/' && ['GET','HEAD'].includes(req.method)) {
          res.writeHead(303,{'Location':'/workbench'+url.search,'Cache-Control':'no-store'});res.end();return;
        }
        // Official dsh serves its index only at /. Keep its relative assets at
        // the origin root while exposing the page at the separate public URL.
        const original=req.url,writeHead=res.writeHead,originalWrite=res.write.bind(res),originalEnd=res.end.bind(res);
        req.url='/'+url.search;
        let baseInjected=false;
        res.write=function(chunk,...args){
          if(!baseInjected){
            if(typeof chunk==='string'&&chunk.includes('<head>')){
              chunk=chunk.replace('<head>','<head><base href="/">');baseInjected=true;
            }else if(Buffer.isBuffer(chunk)&&chunk.includes(Buffer.from('<head>'))){
              chunk=Buffer.from(chunk.toString('utf8').replace('<head>','<head><base href="/">'));baseInjected=true;
            }
          }
          return originalWrite(chunk,...args);
        };
        res.end=function(chunk,...args){
          if(!baseInjected&&typeof chunk==='string'&&chunk.includes('<head>')){
            chunk=chunk.replace('<head>','<head><base href="/">');baseInjected=true;
          }else if(!baseInjected&&Buffer.isBuffer(chunk)&&chunk.includes(Buffer.from('<head>'))){
            chunk=Buffer.from(chunk.toString('utf8').replace('<head>','<head><base href="/">'));baseInjected=true;
          }
          return originalEnd(chunk,...args);
        };
        res.writeHead=function(status,...args){
          const index=typeof args[0]==='string'?1:0,headers=args[index]??{};
          const location=headers.location??headers.Location??this.getHeader('location');
          if(status===303&&['./','/'].includes(location)) args[index]={...headers,location:'/workbench'};
          if(status===401&&['GET','HEAD'].includes(req.method)&&acceptsHtml(req.headers.accept)){
            status=303;args[index]={...headers,location:'/login?reason=session-expired','cache-control':'no-store','referrer-policy':'no-referrer'};
          }
          return writeHead.call(this,status,...args);
        };
        try { return await fallback(req,res,peer); } finally { req.url=original;res.writeHead=writeHead;res.write=originalWrite;res.end=originalEnd; }
      }));
    }
  };
}

async function runtimeBase() {
  // The launcher composes .local/node_modules. Resolve that exact installation first so
  // Cordis' Service init symbols and the webServer provider belong to the active runtime.
  const require = createRequire(resolve(packageRoot, '.local/package.json'));
  let entry;
  try { entry = require.resolve(resolve(packageRoot, '.local/node_modules/@deepseek-ai/dsh-host-webserver')); }
  catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    try { entry = createRequire(import.meta.url).resolve('@deepseek-ai/dsh-host-webserver'); }
    catch (fallbackError) {
      if (fallbackError.code !== 'MODULE_NOT_FOUND') throw fallbackError;
      return class MissingWebServer { constructor() { throw new Error('Install the official dsh runtime before starting its account webserver.'); } };
    }
  }
  return (await import(pathToFileURL(entry).href)).default;
}

export default createAccountWebServerClass(await runtimeBase());
