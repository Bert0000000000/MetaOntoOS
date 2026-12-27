import { randomUUID } from 'node:crypto';
import { readOntologyApiConfig, sessionCookieHeader } from './ontology-api-host.mjs';
import {issueBootstrapGrant,readBootstrapGrant,clearBootstrapGrant} from './bootstrap-grant.mjs';
import { canonicalWorkbenchEntryTarget } from './workbench-deep-link.mjs';

const prefix = '/metaontoos-platform/auth';
const routes = new Map([['/config', ['GET']], ['/bootstrap', ['POST']], ['/session', ['GET']], ['/login', ['POST']], ['/initialize', ['POST']], ['/logout', ['POST', 'GET']], ['/accounts', ['GET', 'POST']], ['/enter', ['POST']], ['/dev-login', ['GET']], ['/dev-login/starting', ['GET']]]);
const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\u0000-\u001f\u007f]/.test(value);
const mediaType = value => String(value || '').split(';', 1)[0].trim().toLowerCase();
const returnCookieName = 'metaontoos_workbench_return';

export function hasWorkbenchReturnCookie(req) {
  return String(req.headers?.cookie ?? '').split(';').some(part => part.trim().split('=', 1)[0] === returnCookieName);
}

/** A short-lived, host-only, HttpOnly handoff for one canonical workbench target. */
export function workbenchReturnCookieHeader(origin, target) {
  const canonical = canonicalWorkbenchEntryTarget(target);
  if (!canonical || canonical === '/workbench') return null;
  return `${returnCookieName}=${encodeURIComponent(canonical)}; Path=/metaontoos-platform/auth; HttpOnly; SameSite=Lax; Max-Age=600${String(origin).startsWith('https:') ? '; Secure' : ''}`;
}

export function clearWorkbenchReturnCookie(origin) {
  return `${returnCookieName}=; Path=/metaontoos-platform/auth; HttpOnly; SameSite=Lax; Max-Age=0${String(origin).startsWith('https:') ? '; Secure' : ''}`;
}

export function workbenchReturnTarget(req) {
  const raw = String(req.headers?.cookie ?? '').split(';').map(part => part.trim()).find(part => part.startsWith(`${returnCookieName}=`));
  if (!raw) return null;
  try {
    const target = canonicalWorkbenchEntryTarget(decodeURIComponent(raw.slice(returnCookieName.length + 1)));
    return target && target !== '/workbench' ? target : null;
  } catch { return null; }
}

/**
 * Merge only the allowlisted panel/app identity into the configured
 * authenticated landing URL. Admission parameters added by authenticatedUrl
 * and any other landing parameters remain intact.
 */
export function withWorkbenchReturn(landing, req, origin) {
  const target = workbenchReturnTarget(req);
  if (!target) return landing;
  let base;
  try { base = new URL(landing); } catch { return landing; }
  if (base.origin !== origin || !['/workbench', '/workbench/'].includes(base.pathname)) return landing;
  // authenticatedUrl may carry an admission credential whose exact encoding must
  // survive. The remembered target is already canonical and contains only panel/app.
  const addition = new URL(target, origin).search.slice(1);
  if (!addition) return landing;
  const raw = String(landing);
  const hashAt = raw.indexOf('#');
  const before = hashAt < 0 ? raw : raw.slice(0, hashAt);
  const fragment = hashAt < 0 ? '' : raw.slice(hashAt);
  const separator = !before.includes('?') ? '?' : before.endsWith('?') || before.endsWith('&') ? '' : '&';
  return `${before}${separator}${addition}${fragment}`;
}

export function workbenchReturnCleanup(req, origin) {
  return hasWorkbenchReturnCookie(req) ? [clearWorkbenchReturnCookie(origin)] : [];
}

function accountProjection(value) {
  if (!object(value) || !text(value.id) || !text(value.principalId) || !text(value.email)) throw new Error('Invalid account response.');
  return { id: value.id, principalId: value.principalId, email: value.email };
}
export function sessionProjection(value) {
  if (!object(value) || !object(value.user) || !text(value.user.label) || !text(value.expiresAt) || !Number.isFinite(Date.parse(value.expiresAt))) throw new Error('Invalid session response.');
  const result = { user: { ...accountProjection(value.user), label: value.user.label }, expiresAt: value.expiresAt };
  if (Object.hasOwn(value, 'capabilities')) {
    if (!object(value.capabilities) || !Object.hasOwn(value.capabilities, 'dshAdmin') || typeof value.capabilities.dshAdmin !== 'boolean') throw new Error('Invalid session response.');
    result.capabilities = { dshAdmin: value.capabilities.dshAdmin };
  }
  return result;
}
function accountsProjection(value) {
  if (!object(value) || !Array.isArray(value.accounts)) throw new Error('Invalid accounts response.');
  return { accounts: value.accounts.map(accountProjection) };
}
function safeResponse(path, method, payload, status) {
  if (!object(payload)) throw new Error('Invalid identity response.');
  if (status >= 400) {
    const result = {};
    for (const key of ['message', 'error', 'code']) if (typeof payload[key] === 'string' || key === 'message' && Array.isArray(payload[key]) && payload[key].every(item => typeof item === 'string')) result[key] = payload[key];
    if (typeof payload.statusCode === 'number') result.statusCode = payload.statusCode;
    return result;
  }
  if (path === '/config') {
    if (payload.mode !== 'account' || typeof payload.bootstrapRequired !== 'boolean') throw new Error('Invalid identity configuration.');
    // The backend omits the administrator address once bootstrap is closed (#90); the host must
    // not reintroduce a required-field failure, and must not echo the address in that state.
    if (payload.bootstrapRequired && !text(payload.bootstrapEmail)) throw new Error('Invalid identity configuration.');
    return payload.bootstrapRequired
      ? { mode: 'account', bootstrapRequired: true, bootstrapEmail: payload.bootstrapEmail }
      : { mode: 'account', bootstrapRequired: false };
  }
  if (['/login', '/initialize', '/session'].includes(path)) return sessionProjection(payload);
  if (path === '/accounts') return method === 'GET' ? accountsProjection(payload) : accountProjection(payload);
  return typeof payload.ok === 'boolean' ? { ok: payload.ok } : {};
}

/** This transport never accepts a caller-provided authorization or provider credential. */
export async function requestAccountApi(config, path, { cookie, method = 'GET', body, origin, timeoutMs = 15000 } = {}) {
  const response = await fetch(config.origin + '/api/auth' + path, { method, headers: { Authorization: `Bearer ${config.token}`, Accept: 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...(!['GET', 'HEAD'].includes(method) && origin ? { Origin: origin } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, body, redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  if (mediaType(response.headers.get('content-type')) !== 'application/json') { await response.body?.cancel(); throw new Error('Invalid identity response.'); }
  const parts = []; let size = 0;
  for await (const part of response.body ?? []) {
    size += part.length;
    if (size > 1024 * 1024) throw new Error('Identity response exceeds limit.');
    parts.push(part);
  }
  const payload = JSON.parse(Buffer.concat(parts).toString('utf8'));
  return { status: response.status, payload, cookies: response.headers.getSetCookie(), ...(response.headers.get('retry-after') ? { 'Retry-After': response.headers.get('retry-after') } : {}) };
}

export async function checkAccountManagement(config, cookie, timeoutMs = 15000) {
  if (!cookie) return 401;
  try {
    const result = await requestAccountApi(config, '/accounts', { cookie, timeoutMs });
    if (result.status !== 200) return [401, 403].includes(result.status) ? result.status : 503;
    accountsProjection(result.payload);
    return undefined;
  } catch { return 503; }
}

const readinessPath = '/metaontoos-platform/personal-runtime';
/**
 * Progress page for a personal-runtime dev-login (GitHub #112). The gateway boots this account's
 * container only when the browser navigates into the workbench, and the first boot after a restart
 * takes 60-85s; a single redirect left the browser on a blank navigation that timed out first.
 * This page polls the readiness route of the same origin and then lands on the workbench, so a warm
 * runtime costs one short request and a cold one shows progress from the first second.
 */
function startingPage(landing, res, cookies = []) {
  const nonce = randomUUID().replaceAll('-', '');
  const target = JSON.stringify(landing).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026');
  const body = `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>个人工作台正在启动</title>
<style nonce="${nonce}">body{margin:0;display:grid;place-items:center;min-height:100vh;background:#0b1220;color:#e6edf5;font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}main{max-width:34rem;padding:2rem;text-align:center}h1{margin:0 0 .75rem;font-size:1.3rem;font-weight:600}p{margin:.4rem 0;color:#9fb0c3}.bar{height:4px;margin:1.4rem auto 0;max-width:17rem;border-radius:2px;background:#1c2942;overflow:hidden}.bar span{display:block;width:38%;height:100%;border-radius:2px;background:#5b8cff;animation:slide 1.2s ease-in-out infinite}@keyframes slide{from{transform:translateX(-110%)}to{transform:translateX(290%)}}a{color:#e6edf5}</style>
<main>
<h1>个人工作台正在启动</h1>
<p>首次启动需要准备本机运行环境，通常 1–2 分钟；启动完成后会自动进入。</p>
<p>已等待 <strong id="elapsed">0</strong> 秒</p>
<div class="bar"><span></span></div>
<p id="hint" hidden>启动时间比预期长，可以保持本页继续等待，或改用<a href="/login">登录页</a>。</p>
</main>
<script nonce="${nonce}">
(() => {
  const landing = ${target};
  const started = Date.now();
  const elapsed = document.getElementById('elapsed');
  const hint = document.getElementById('hint');
  const tick = setInterval(() => { elapsed.textContent = String(Math.round((Date.now() - started) / 1000)); }, 500);
  const land = () => { clearInterval(tick); location.replace(landing); };
  let misses = 0;
  let busy = false;
  const poll = async () => {
    if (busy) return;
    busy = true;
    let delay = 1000;
    try {
      const response = await fetch('${readinessPath}', { headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(20000) });
      if (response.ok) {
        const payload = await response.json().catch(() => null);
        if (payload && payload.status === 'ready') return land();
        delay = 800;
      } else if (response.status === 401) {
        clearInterval(tick);
        location.replace('/login');
        return;
      } else if (response.status < 500) {
        // This origin does not serve the readiness route: never trap the browser on a page
        // that cannot succeed.
        misses += 1;
        if (misses >= 3) return land();
        delay = 1500;
      }
    } catch { /* a probe that times out while the runtime is still booting is expected */ }
    finally { busy = false; }
    if (Date.now() - started > 150000) hint.hidden = false;
    setTimeout(poll, delay);
  };
  poll();
})();
</script>
</html>`;
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'`,
    ...(cookies.length ? { 'Set-Cookie': cookies } : {}),
  });
  res.end(body);
}

export function createAccountAuthHandler({ config, authorize, origin, authenticatedUrl, maxBytes = 64 * 1024, personalRuntime = false }) {
  return async (req, res) => {
    const finish = (status, payload, cookies = [], extra = {}) => { res.writeHead(status, { ...headers, ...extra, ...(cookies.length ? { 'Set-Cookie': cookies } : {}) }); res.end(JSON.stringify(payload)); };
    const rejection = authorize(req);
    if (rejection !== undefined && rejection !== 401) return finish(rejection, { message: '仅允许可信同源访问。' });
    const currentOrigin = typeof origin === 'function' ? origin() : origin;
    if (req.headers.origin && req.headers.origin !== currentOrigin || req.method !== 'GET' && req.headers.origin !== currentOrigin) return finish(403, { message: '仅允许当前页面的同源操作。' });
    const path = (req.url || '').slice(prefix.length);
    if (!req.url?.startsWith(prefix) || path.includes('?') || path.includes('%') || path.includes('..')) return finish(400, { message: '请求路径无效。' });
    const allowed = routes.get(path);
    if (!allowed) return finish(404, { message: '账号接口不存在。' });
    if (!allowed.includes(req.method)) return finish(405, { message: '该接口不支持此操作。' });
    if (config?.authMode !== 'account') return path === '/config' ? finish(200, { mode: 'preview' }) : finish(503, { message: '账号服务尚未配置。' });
    if (path === '/dev-login/starting') {
      // Landing page of the personal-runtime dev-login (GitHub #112). Same invisibility as
      // /dev-login: a host without a personal runtime, or a non-loopback caller, sees no route.
      if (personalRuntime !== true || !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket?.remoteAddress)) return finish(404, { message: '账号接口不存在。' });
      if (typeof authenticatedUrl !== 'function') return finish(503, { message: '工作台准入尚未配置。' });
      return startingPage(withWorkbenchReturn(authenticatedUrl(`${currentOrigin}/workbench`), req, currentOrigin), res, workbenchReturnCleanup(req, currentOrigin));
    }
    if (path === '/dev-login') {
      // Local-only development shortcut: the backend refuses unless the private
      // runtime configuration carries auth.devLogin, and every refusal is reported
      // as a missing route so the endpoint never advertises itself.
      if (!['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket?.remoteAddress)) return finish(404, { message: '账号接口不存在。' });
      if (typeof authenticatedUrl !== 'function') return finish(503, { message: '工作台准入尚未配置。' });
      const redirect = (location, cookies = []) => { res.writeHead(303, { ...headers, Location: location, ...(cookies.length ? { 'Set-Cookie': cookies } : {}) }); res.end(); };
      const landing = cookies => redirect(withWorkbenchReturn(authenticatedUrl(`${currentOrigin}/workbench`), req, currentOrigin), [...cookies, ...(personalRuntime === true ? [] : workbenchReturnCleanup(req, currentOrigin))]);
      // The personal runtime starts this account's container only once the browser enters the
      // workbench, and that first boot takes 60-85s (GitHub #112). Send the browser to a page that
      // polls readiness instead of a navigation that outlives the client's patience; every other
      // host keeps the single redirect it had.
      const arrive = cookies => personalRuntime === true ? redirect(`${currentOrigin}${prefix}/dev-login/starting`, cookies) : landing(cookies);
      let existing;
      try { existing = await requestAccountApi(config, '/session', { cookie: sessionCookieHeader(req) }); } catch { existing = undefined; }
      if (existing?.status === 200) {
        let reuse = false;
        try { reuse = Date.parse(sessionProjection(existing.payload).expiresAt) > Date.now(); }
        catch { /* an unreadable session is replaced by a fresh one below */ }
        if (reuse) return arrive(existing.cookies);
      }
      let result;
      try { result = await requestAccountApi(config, '/dev-session', { method: 'POST', body: JSON.stringify({}), origin: currentOrigin }); }
      catch { return finish(503, { message: '本机一键登录暂不可用，请使用登录页。' }); }
      if (result.status !== 200) return finish(result.status >= 500 ? 503 : 404, { message: result.status >= 500 ? '本机一键登录暂不可用，请使用登录页。' : '账号接口不存在。' });
      let projected;
      try { projected = sessionProjection(result.payload); } catch { return finish(502, { message: '账号服务响应无效，请重试。' }); }
      if (Date.parse(projected.expiresAt) <= Date.now()) return finish(502, { message: '账号服务响应无效，请重试。' });
      return arrive(result.cookies);
    }
    if (path === '/logout' && req.method === 'GET') {
      // A browser sign-out is a navigation, not an XHR: a plain link or bookmark
      // must revoke the session, drop the cookies and land on the login page with
      // an explicit reason. Answering 405 here left the workbench with no way out
      // (GitHub #92 D6).
      const redirectOut = (cookies = []) => {
        const location = `${currentOrigin}/login?reason=signed-out`;
        res.writeHead(303, { ...headers, Location: location, ...(cookies.length ? { 'Set-Cookie': cookies } : {}) });
        res.end();
      };
      let result;
      try { result = await requestAccountApi(config, '/logout', { cookie: sessionCookieHeader(req), method: 'POST', body: '{}', origin: currentOrigin }); }
      catch { result = undefined; }
      const cookies = [...(result?.cookies ?? [])];
      // Even when the backend cannot confirm the revocation, this browser must not
      // keep presenting a session it just asked to end. The expired cookie is the
      // same shape the backend writes, so the next navigation is anonymous.
      if (!cookies.some(cookie => /^metaontoos_session=/.test(cookie))) cookies.push(`metaontoos_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${String(currentOrigin).startsWith('https:') ? '; Secure' : ''}`);
      return redirectOut([...cookies, ...workbenchReturnCleanup(req, currentOrigin)]);
    }
    let body;
    if (req.method === 'POST') {
      if (Object.keys(req.headers).some(name => /^(?:authorization|x-(?:workspace|user|operator|principal|tenant|role)(?:-|$))/i.test(name))) return finish(400, { message: '请求不得声明调用方身份。' });
      const expectedType = path === '/enter' ? 'application/x-www-form-urlencoded' : 'application/json';
      if (mediaType(req.headers['content-type']) !== expectedType) return finish(415, { message: path === '/enter' ? '请使用官网登录入口。' : '请使用JSON账号请求。' });
      if (Number(req.headers['content-length']) > maxBytes) return finish(413, { message: '提交内容超过允许大小。' });
      const parts = []; let size = 0;
      try {
        for await (const part of req) { size += part.length; if (size > maxBytes) return finish(413, { message: '提交内容超过允许大小。' }); parts.push(part); }
      } catch { return finish(400, { message: '请求读取失败。' }); }
      body = Buffer.concat(parts);
      if (path === '/enter') {
        if (body.length) return finish(400, { message: '工作台准入不接受表单参数。' });
      } else {
        try { if (!object(JSON.parse(body.toString('utf8')))) throw new Error(); }
        catch { return finish(400, { message: '账号请求必须是有效JSON对象。' }); }
      }
    }
    const cookie = sessionCookieHeader(req);
    const setup=()=>readBootstrapGrant({config,origin:currentOrigin,cookieHeader:req.headers.cookie});
    const setupCookiePresent=String(req.headers.cookie??'').split(';').some(part=>part.trim().split('=',1)[0]==='metaontoos_bootstrap');
    if(path==='/bootstrap'){
      const input=JSON.parse(body.toString('utf8'));
      if(Object.keys(input).length!==1||!text(input.bootstrapToken))return finish(400,{message:'初始化入口无效。'});
      let result,value;
      try{result=await requestAccountApi(config,'/config',{cookie});value=safeResponse('/config','GET',result.payload,result.status);}
      catch{return finish(503,{message:'初始化状态暂时不可确认，请重试。'});}
      if(result.status!==200)return finish(result.status,value);
      if(!value.bootstrapRequired)return finish(409,{code:'ALREADY_INITIALIZED',message:'管理员已初始化，请使用登录。'});
      const grant=issueBootstrapGrant({config,origin:currentOrigin,email:value.bootstrapEmail,token:input.bootstrapToken});
      if(!grant)return finish(403,{code:'BOOTSTRAP_DENIED',message:'初始化入口无法验证或已失效。'});
      return finish(200,{ok:true},[...result.cookies,grant]);
    }
    if(path==='/initialize'){
      const input=JSON.parse(body.toString('utf8'));
      if(!Object.hasOwn(input,'bootstrapToken')){
        const grant=setup();
        if(!grant||typeof input.email!=='string'||input.email.trim().toLowerCase()!==grant.email)return finish(403,{code:'BOOTSTRAP_DENIED',message:'初始化授权已失效，请重新打开管理员初始化入口。'},setupCookiePresent?[clearBootstrapGrant(currentOrigin)]:[]);
        body=Buffer.from(JSON.stringify({...input,bootstrapToken:grant.token}));
      }
    }
    if (path === '/enter') {
      const redirect = (location, cookies = []) => { res.writeHead(303, { ...headers, Location: location, ...(cookies.length ? { 'Set-Cookie': cookies } : {}) }); res.end(); };
      let result, validSession;
      try { result = await requestAccountApi(config, '/session', { cookie }); validSession = result.status === 200 ? sessionProjection(result.payload) : undefined; }
      catch { return redirect(`${currentOrigin}/login`); }
      if (!validSession || Date.parse(validSession.expiresAt) <= Date.now()) return redirect(`${currentOrigin}/login`, result.cookies);
      const permissionRejection = await checkAccountManagement(config, cookie);
      if (permissionRejection !== undefined) return finish(permissionRejection, { message: permissionRejection === 403 ? '当前工作台的原生会话和工具仅向可信管理员开放。' : '无法确认工作台访问权限，请重新登录。' });
      if (typeof authenticatedUrl !== 'function') return finish(503, { message: '工作台准入尚未配置。' });
      // UI-only session projection. The HttpOnly session cookie remains the authority;
      // this non-HttpOnly view lets the workbench paint the signed-in shell before the
      // native connection finishes reconnecting.
      const view=Buffer.from(JSON.stringify({user:validSession.user,expiresAt:validSession.expiresAt})).toString('base64url');
      return redirect(withWorkbenchReturn(authenticatedUrl(`${currentOrigin}/workbench`), req, currentOrigin),[...result.cookies,`metaontoos_session_view=${view}; Path=/; SameSite=Strict; Max-Age=3600`, ...workbenchReturnCleanup(req, currentOrigin)]);
    }
    let result;
    try { result = await requestAccountApi(config, path, { cookie, method: req.method, body, origin: currentOrigin }); }
    catch (error) { return finish(error instanceof SyntaxError || error.message?.startsWith('Invalid identity') || error.message?.includes('exceeds limit') ? 502 : 503, { message: '账号服务暂不可用，请重试。' }); }
    try {
      const value=safeResponse(path, req.method, result.payload, result.status),cookies=[...result.cookies];
      if(path==='/logout'&&result.status===200){cookies.push('metaontoos_session_view=; Path=/; Max-Age=0');cookies.push(...workbenchReturnCleanup(req,currentOrigin));}
      if(path==='/config'&&result.status===200){
        const grant=setup();value.bootstrapAuthorized=Boolean(value.bootstrapRequired&&grant&&grant.email===value.bootstrapEmail);
        if(personalRuntime)value.personalRuntime=true;
        if(setupCookiePresent&&!value.bootstrapAuthorized)cookies.push(clearBootstrapGrant(currentOrigin));
      }
      if(setupCookiePresent&&(path==='/initialize'&&result.status===200||path==='/logout'&&result.status===200))cookies.push(clearBootstrapGrant(currentOrigin));
      return finish(result.status,value,cookies,result['Retry-After']?{'Retry-After':result['Retry-After']}:{});
    }
    catch { return finish(502, { message: '账号服务响应无效，请重试。' }); }
  };
}

export async function registerAccountAuthHost(ctx, { packageRoot, config: providedConfig }) {
  const config = providedConfig === undefined ? await readOntologyApiConfig(packageRoot) : providedConfig;
  const handler = createAccountAuthHandler({ config, authorize: req => ctx.connection.requestRejection(req), origin: `http://127.0.0.1:${ctx.webServer.port}`, authenticatedUrl: url => ctx.connection.authenticatedUrl(url) });
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: prefix, handler }));
  return config?.authMode === 'account';
}
