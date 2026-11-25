// Read-only audit probe: HTTP calls against the fixed local instance.
// Writes only inside verification/2026-11-26-round1/v1-semantic-config.
import { readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = 'D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology';
const CFG = JSON.parse(readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
const WEB = 'http://127.0.0.1:3103';
const API = 'http://127.0.0.1:3104';
export const LOG = join(HERE, 'probe-log.txt');
let cookie = '';
export const logLines = [];
export function log(...a) {
  const line = a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ');
  logLines.push(line);
  console.log(line);
}
export function flushLog(tag = '') {
  appendFileSync(LOG, `\n===== ${new Date().toISOString()} ${tag} =====\n` + logLines.join('\n') + '\n');
  logLines.length = 0;
}

export async function login() {
  // one-click dev login on 3103: 303 -> /workbench + metaontoos_session cookie
  const r = await fetch(WEB + '/metaontoos-platform/auth/dev-login', { redirect: 'manual' });
  const sc = r.headers.getSetCookie?.() ?? [];
  const m = sc.map(c => c.match(/^metaontoos_session=[^;]+/)).filter(Boolean);
  if (m.length) cookie = m[0][0];
  log('login', { status: r.status, location: r.headers.get('location'), cookies: sc.map(c => c.split('=')[0]), haveSession: Boolean(cookie) });
  return r.status;
}

export async function api(method, path, body, { origin = WEB, bearer = true, sess = true, raw = false } = {}) {
  const headers = { Accept: 'application/json' };
  if (bearer) headers.Authorization = `Bearer ${CFG.apiToken}`;
  if (sess && cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (origin) headers.Origin = origin;
  const r = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  const out = { status: r.status, versionHeader: r.headers.get('x-metaontoos-api-version'), body: json ?? text.slice(0, 1000) };
  if (raw) out.headers = Object.fromEntries(r.headers);
  log(method, path, '=>', out.status, JSON.stringify(out.body).slice(0, 900));
  return out;
}

export async function web(method, path, body, headers = {}) {
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (cookie) h.Cookie = cookie;
  const r = await fetch(WEB + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  log('WEB', method, path, '=>', r.status, JSON.stringify(json ?? text.slice(0, 500)).slice(0, 900));
  return { status: r.status, headers: Object.fromEntries(r.headers), body: json ?? text.slice(0, 2000) };
}

export function save(name, obj) {
  const p = join(HERE, name);
  writeFileSync(p, typeof obj === 'string' ? obj : JSON.stringify(obj, null, 2));
  log('saved', p);
  return p;
}

if (process.argv[2] === 'login') { await login(); flushLog('login'); }
