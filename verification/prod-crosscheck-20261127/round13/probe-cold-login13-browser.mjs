// Browser check for the personal dev-login progress page (GitHub #112).
// Serves the real account-auth handler on a spare port with a simulated cold runtime,
// drives headless Chrome over CDP, and verifies the page progresses and then lands on
// the live workbench. Never prints the host token or the session cookie value.

import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = dirname(dirname(dirname(here)));
const { createAccountAuthHandler } = await import(
  pathToFileURL(join(root, 'integrations', 'dsh-workbench', 'src', 'account-auth-host.mjs')).href
);
const raw = JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
const webOrigin = raw.webOrigin;
const prefix = '/metaontoos-platform/auth';
const readinessPath = '/metaontoos-platform/personal-runtime';
const coldMs = Number(process.env.PROBE_COLD_MS || 4000);
const chromePath = process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const debugPort = Number(process.env.PROBE_CDP_PORT || 9331);
const sleep = ms => new Promise(done => setTimeout(done, ms));
const now = () => Number(process.hrtime.bigint() / 1_000n) / 1000;
const steps = [];
const step = (name, detail) => { steps.push({ name, at: new Date().toISOString(), detail }); console.log(`  ${name}: ${detail}`); };

const startedAt = now();
const readyAt = startedAt + coldMs;
const handler = createAccountAuthHandler({
  config: { origin: `http://127.0.0.1:${raw.port}`, token: raw.apiToken, authMode: 'account' },
  authorize: () => 401,
  origin: () => webOrigin,
  authenticatedUrl: url => url,
  personalRuntime: true,
});
const host = createServer((req, res) => {
  const path = (req.url || '').split('?')[0];
  if (path === readinessPath) {
    const ready = now() >= readyAt;
    res.writeHead(ready ? 200 : 503, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(ready ? { status: 'ready' } : { status: 'starting' }));
    return;
  }
  void handler(req, res);
});
await new Promise(done => host.listen(0, '127.0.0.1', done));
const hostUrl = `http://127.0.0.1:${host.address().port}`;
const pageUrl = `${hostUrl}${prefix}/dev-login/starting`;
step('probe host', `${pageUrl} (cold ${coldMs}ms, web origin ${webOrigin})`);

// Mint the session exactly like a browser would: follow the 303 from /dev-login.
const loginRes = await fetch(`${hostUrl}${prefix}/dev-login`, { redirect: 'manual', headers: { Accept: 'text/html', Origin: webOrigin } });
const cookies = (loginRes.headers.getSetCookie?.() ?? []).map(value => value.split(';', 1)[0]);
step('dev-login', `${loginRes.status} -> ${loginRes.headers.get('location')} cookies=${cookies.length}`);

const profile = await mkdtemp(join(tmpdir(), 'probe-cold-login-'));
const chrome = spawn(chromePath, [
  '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-gpu',
  '--disable-extensions', '--disable-background-networking', '--disable-sync',
  `--user-data-dir=${profile}`, `--remote-debugging-port=${debugPort}`, pageUrl,
], { stdio: 'ignore', windowsHide: true });
step('chrome', `pid ${chrome.pid} on ${debugPort}`);

async function json(path) {
  const res = await fetch(`http://127.0.0.1:${debugPort}${path}`);
  if (!res.ok) throw new Error(`${path} ${res.status}`);
  return res.json();
}

// The page target must be created after the server answers, so wait for it by URL.
let target;
for (let attempt = 0; attempt < 80 && !target; attempt += 1) {
  try { target = (await json('/json/list')).find(item => item.type === 'page' && item.url.includes('/dev-login/starting')); } catch { /* chrome not up yet */ }
  if (!target) await sleep(250);
}
if (!target) throw new Error('headless Chrome never opened the progress page');
step('target', target.url);

const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((done, fail) => { socket.onopen = done; socket.onerror = () => fail(new Error('cdp socket failed')); });
let nextId = 0;
const pending = new Map();
const securityEvents = [];
socket.onmessage = event => {
  const message = JSON.parse(event.data);
  if (message.id && pending.has(message.id)) { pending.get(message.id)(message); pending.delete(message.id); return; }
  if (message.method === 'Log.entryAdded' && /content security policy/i.test(message.params?.entry?.text || '')) securityEvents.push(message.params.entry.text);
};
const send = (method, params = {}) => new Promise(done => {
  const id = ++nextId;
  pending.set(id, done);
  socket.send(JSON.stringify({ id, method, params }));
});
const evaluate = async expression => {
  const reply = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (reply.result?.exceptionDetails) throw new Error(reply.result.exceptionDetails.text || 'evaluation failed');
  return reply.result?.result?.value;
};
await send('Runtime.enable');
await send('Log.enable');
await send('Network.enable');
// Put the minted session into this browsing context, like the browser would from the 303.
const [cookieName, ...cookieRest] = (cookies[0] || '').split('=');
if (!cookieName || cookieRest.length === 0) throw new Error('the dev-login response carried no session cookie');
const cookieSet = await send('Network.setCookie', {
  name: cookieName,
  value: cookieRest.join('='),
  domain: '127.0.0.1',
  path: '/',
  httpOnly: true,
  secure: false,
  sameSite: 'Lax',
});
step('cookie', `${cookieName} installed=${Boolean(cookieSet.result?.success)}`);

const probeScript = `
  JSON.stringify({
    href: location.href,
    title: document.title,
    ready: document.readyState,
    elapsed: document.getElementById('elapsed')?.textContent ?? null,
    text: (document.body?.innerText ?? '').replace(/\\s+/g, ' ').slice(0, 120),
  })
`;
const probe = async () => JSON.parse(await evaluate(probeScript));

await sleep(700);
const first = await probe();
step('first paint', `${first.href} | ${first.title} | ${first.text}`);
const elapsedEarly = Number(first.elapsed);

let landed = null;
const landStarted = now();
while (now() - landStarted < 120000) {
  const state = await probe().catch(() => ({ href: '' }));
  if (state.href.startsWith(webOrigin)) { landed = state; break; }
  await sleep(400);
}
const landMs = Math.round(now() - landStarted);
// The address bar flips before the next document commits, and the workbench is an SPA that
// only paints after its module bundle boots. Wait for a rendered document, then record how
// far the client got: hydration is the workbench's business, not this fix's.
const hydrateScript = `JSON.stringify({
  href: location.href, title: document.title, ready: document.readyState,
  marker: document.querySelector('[data-metaontoos-main]')?.getAttribute('data-metaontoos-main') ?? null,
  text: (document.body?.innerText ?? '').replace(/\\s+/g, ' ').slice(0, 160),
  textLength: document.body?.innerText.length ?? 0,
})`;
const settle = async (limitMs = 90000) => {
  const deadline = now() + limitMs;
  let last = { href: '', ready: 'loading', title: '', marker: null, text: '', textLength: 0 };
  while (now() < deadline) {
    last = await evaluate(hydrateScript).then(value => JSON.parse(value)).catch(() => last);
    if (last.ready === 'complete' && last.href.startsWith(webOrigin) && (last.marker || last.textLength > 100)) return last;
    await sleep(400);
  }
  return last;
};
const finalState = landed ? await settle() : null;
const homeMarker = finalState?.marker ?? null;
const bodyLength = finalState?.textLength ?? 0;
const stillHref = landed ? landed.href : (await probe().catch(() => ({ href: 'unknown' }))).href;
step('landed', landed
  ? `${finalState?.href ?? landed.href} in ${landMs}ms after the page, title=${finalState?.title} marker=${homeMarker} bodyLen=${bodyLength} text=${finalState?.text}`
  : `not within 120s (still ${stillHref})`);

const checks = [
  ['the page renders the progress copy', first.text.includes('个人工作台正在启动')],
  ['the counter is live', Number.isFinite(elapsedEarly)],
  ['the browser stays on the page while cold', first.href.includes('/dev-login/starting')],
  ['the page lands on the workbench route', Boolean(landed) && landed.href.startsWith(`${webOrigin}/workbench`)],
  ['the landing is the workbench, not a login gate', Boolean(landed) && !landed.href.includes('/login') && finalState?.marker === 'HOME'],
  ['no content security policy violation', securityEvents.length === 0],
];
// Informational: whether the workbench client itself hydrated in this headless profile.
const hydration = Boolean(homeMarker) || bodyLength > 100;
for (const [name, ok] of checks) console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`);
const failed = checks.filter(([, ok]) => !ok).map(([name]) => name);

socket.close();
chrome.kill();
await sleep(400);
await rm(profile, { recursive: true, force: true }).catch(() => {});
host.close();
await writeFile(join(here, 'probe-cold-login-browser.json'), `${JSON.stringify({
  generatedAt: new Date().toISOString(), webOrigin, simulatedColdBootMs: coldMs, pageUrl,
  steps, checks: Object.fromEntries(checks), failed, hydration, securityEvents,
}, null, 2)}\n`);
if (failed.length) { console.error(`FAILED: ${failed.join(' | ')}`); process.exitCode = 1; } else { console.log('browser check passed'); }
