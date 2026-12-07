// Round3 auth lifecycle: dev-login -> GET logout -> POST logout -> session revoked -> dev-login again.
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const RAW = path.join(OUT, 'raw');
const UI = 'http://127.0.0.1:3103';
const ORIGIN = 'http://127.0.0.1:3103';
fs.mkdirSync(RAW, { recursive: true });

function cookieFrom(res) {
  const list = res.headers.getSetCookie?.() || [];
  const m = list.map((c) => c.match(/^metaontoos_session=([^;]*)/)).find(Boolean);
  return m ? m[1] : null;
}

async function hit(label, url, opts = {}) {
  const t0 = performance.now();
  const res = await fetch(url, { redirect: 'manual', ...opts });
  const text = await res.text();
  const ms = Math.round(performance.now() - t0);
  const headers = {};
  res.headers.forEach((v, k) => { headers[k] = v; });
  fs.writeFileSync(path.join(RAW, `authflow-${label}.txt`), [`HTTP ${res.status}`, ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`), '', text].join('\n'));
  return { label, status: res.status, ms, headers, text, cookie: cookieFrom(res) };
}

const steps = [];
const first = await hit('1-devlogin', `${UI}/metaontoos-platform/auth/dev-login`);
const cookie1 = first.cookie;
if (!cookie1) throw new Error('dev-login did not set a session cookie');
const sessionBefore = await hit('2-session-before', `${UI}/metaontoos-platform/auth/session`, { headers: { accept: 'application/json', cookie: `metaontoos_session=${cookie1}` } });

const getLogout = await hit('3-get-logout', `${UI}/metaontoos-platform/auth/logout`, { headers: { accept: 'text/html', cookie: `metaontoos_session=${cookie1}` } });
const cleared = getLogout.cookie;
const sessionAfterGet = await hit('4-session-after-get-logout', `${UI}/metaontoos-platform/auth/session`, { headers: { accept: 'application/json', cookie: `metaontoos_session=${cleared ?? cookie1}` } });

const postLogout = await hit('5-post-logout', `${UI}/metaontoos-platform/auth/logout`, {
  method: 'POST',
  headers: { accept: 'application/json', 'content-type': 'application/json', origin: ORIGIN, cookie: `metaontoos_session=${cleared ?? cookie1}` },
  body: '{}',
});
const sessionAfterPost = await hit('6-session-after-post-logout', `${UI}/metaontoos-platform/auth/session`, { headers: { accept: 'application/json', cookie: `metaontoos_session=${postLogout.cookie ?? cleared ?? cookie1}` } });

const again = await hit('7-devlogin-again', `${UI}/metaontoos-platform/auth/dev-login`);
const sessionAgain = await hit('8-session-again', `${UI}/metaontoos-platform/auth/session`, { headers: { accept: 'application/json', cookie: `metaontoos_session=${again.cookie}` } });

const checks = [
  { id: 'login.303', ok: first.status === 303, got: first.status, want: 303 },
  { id: 'login.location', ok: (first.headers.location || '').includes('/workbench'), got: first.headers.location, want: '…/workbench' },
  { id: 'login.cookie', ok: Boolean(cookie1), got: Boolean(cookie1), want: true },
  { id: 'session.before', ok: sessionBefore.status === 200, got: sessionBefore.status, want: 200 },
  { id: 'getlogout.303', ok: getLogout.status === 303, got: getLogout.status, want: 303 },
  { id: 'getlogout.location', ok: (getLogout.headers.location || '').includes('reason=signed-out'), got: getLogout.headers.location, want: '…?reason=signed-out' },
  { id: 'getlogout.clear', ok: getLogout.headers['set-cookie']?.includes('Max-Age=0'), got: getLogout.headers['set-cookie'], want: 'Max-Age=0' },
  { id: 'session.after.getlogout', ok: sessionAfterGet.status === 401, got: sessionAfterGet.status, want: 401 },
  { id: 'postlogout.2xx', ok: [200, 204, 303].includes(postLogout.status), got: postLogout.status, want: '200/204/303' },
  { id: 'session.after.postlogout', ok: sessionAfterPost.status === 401, got: sessionAfterPost.status, want: 401 },
  { id: 'relogin.303', ok: again.status === 303, got: again.status, want: 303 },
  { id: 'session.again', ok: sessionAgain.status === 200, got: sessionAgain.status, want: 200 },
];

const out = {
  ranAt: new Date().toISOString(),
  base: UI,
  steps: steps.map((s) => ({ label: s.label, status: s.status, ms: s.ms, location: s.headers.location, setCookie: s.headers['set-cookie'], body: s.text.slice(0, 200) })),
  checks,
  pass: checks.filter((c) => c.ok).length,
  fail: checks.filter((c) => !c.ok).length,
};
out.steps = [first, sessionBefore, getLogout, sessionAfterGet, postLogout, sessionAfterPost, again, sessionAgain].map((s) => ({ label: s.label, status: s.status, ms: s.ms, location: s.headers.location || undefined, setCookie: s.headers['set-cookie'] || undefined, body: s.text.slice(0, 160) }));
fs.writeFileSync(path.join(OUT, 'authflow.json'), JSON.stringify(out, null, 2));
for (const c of checks) console.log(c.ok ? 'PASS' : 'FAIL', c.id, c.got, c.want ? `(want ${c.want})` : '');
console.log(`AUTHFLOW PASS=${out.pass} FAIL=${out.fail}`);
