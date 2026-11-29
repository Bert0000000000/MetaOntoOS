// Round6 UI probe (v3 supplement): does /workbench/ai/knowledge honor the `knowledge` sub-area?
// Opens the deep link, then clicks the 知识库 tab to prove the sub-area itself is functional.
import { spawn } from 'node:child_process';
import { writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

const ORIGIN = 'http://127.0.0.1:3103';
const OUT_DIR = process.argv[2] ?? '.';
const PORT = 19224;
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function waitForDevtools(port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try { const res = await fetch(`http://127.0.0.1:${port}/json/version`); if (res.ok) return await res.json(); } catch {}
    await sleep(250);
  }
  throw new Error('DevTools did not come up');
}

class Cdp {
  constructor(ws) {
    this.ws = ws; this.nextId = 1; this.pending = new Map(); this.listeners = new Map();
    ws.addEventListener('message', e => {
      const m = JSON.parse(e.data);
      if (m.id !== undefined) {
        const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id);
        m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return;
      }
      for (const h of this.listeners.get(m.method) ?? []) h(m.params);
    });
  }
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', () => rej(new Error('ws error')), { once: true }); });
    return new Cdp(ws);
  }
  on(m, h) { const l = this.listeners.get(m) ?? []; l.push(h); this.listeners.set(m, l); }
  send(method, params = {}, timeoutMs = 45000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`timeout ${method}`)); }, timeoutMs);
      this.pending.set(id, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

const evalJs = async (cdp, expression) => {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};

const PROBE = `(() => {
  const norm = s => (s || '').replace(/\\s+/g, ' ').trim();
  const active = [...document.querySelectorAll('[data-ai-area][aria-current="page"]')].map(e => e.getAttribute('data-ai-area'));
  const knowledgeRendered = !!document.querySelector('[class*="knowledge" i], [data-testid*="knowledge" i]');
  const body = norm(document.body?.innerText);
  return {
    href: location.href,
    activeAiArea: active,
    knowledgeWorkspacePresent: knowledgeRendered,
    hasKnowledgeHeading: body.includes('知识库'),
    knowledgeTextSample: (() => {
      const idx = body.indexOf('知识库');
      return idx >= 0 ? body.slice(idx, idx + 400) : null;
    })(),
    bodyLength: body.length,
  };
})()`;

async function shot(cdp, file) {
  const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  await writeFile(path.join(OUT_DIR, file), Buffer.from(data, 'base64'));
}

const result = { generatedAt: new Date().toISOString(), steps: [] };

const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${path.join(os.tmpdir(), `r6-ui3-${process.pid}`)}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--disable-extensions',
  '--hide-scrollbars', '--window-size=1440,900', 'about:blank',
], { stdio: ['ignore', 'pipe', 'pipe'] });

try {
  const version = await waitForDevtools(PORT);
  result.browser = version.Browser;
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' })).json();
  const cdp = await Cdp.connect(t.webSocketDebuggerUrl);
  cdp.on('Runtime.exceptionThrown', p => result.steps.push({ exception: String(p.exceptionDetails?.exception?.description ?? '').slice(0, 200) }));
  await cdp.send('Page.enable'); await cdp.send('Runtime.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  await cdp.send('Page.navigate', { url: `${ORIGIN}/metaontoos-platform/auth/dev-login` });
  await sleep(9000);

  await cdp.send('Page.navigate', { url: `${ORIGIN}/workbench/ai/knowledge` });
  await sleep(9000);
  const afterDeepLink = await evalJs(cdp, PROBE);
  result.steps.push({ step: 'deep-link /workbench/ai/knowledge', state: afterDeepLink });
  await shot(cdp, 'screens-ui6/R6-05-ai-deeplink-before-click.png');

  // Click the 知识库 tab through the DOM (same handler a user click would run).
  const clicked = await evalJs(cdp, `(() => {
    const btn = document.querySelector('[data-ai-area="knowledge"]');
    if (!btn) return { clicked: false, reason: 'no [data-ai-area="knowledge"] button' };
    btn.click();
    return { clicked: true, label: (btn.innerText || '').trim() };
  })()`);
  await sleep(3500);
  const afterClick = await evalJs(cdp, PROBE);
  result.steps.push({ step: 'click 知识库 tab', clicked, state: afterClick });
  await shot(cdp, 'screens-ui6/R6-06-ai-knowledge-after-click.png');

  result.verdict = {
    deepLinkSelectedKnowledge: (afterDeepLink.activeAiArea ?? []).includes('knowledge'),
    deepLinkActiveArea: afterDeepLink.activeAiArea,
    knowledgeReachableByClick: (afterClick.activeAiArea ?? []).includes('knowledge'),
    knowledgeWorkspacePresentAfterClick: afterClick.knowledgeWorkspacePresent,
    conclusion: (afterDeepLink.activeAiArea ?? []).includes('knowledge')
      ? 'deep link 会定位到知识库子区'
      : 'deep link 只打开 AI 中心，第二段 knowledge 被丢弃；知识库子区需用户手动点击（点击可用：' + (afterClick.activeAiArea ?? []).includes('knowledge') + '）',
  };
  console.log(JSON.stringify(result, null, 2));
} finally {
  chrome.kill('SIGKILL');
  await sleep(500);
  await rm(path.join(os.tmpdir(), `r6-ui3-${process.pid}`), { recursive: true, force: true }).catch(() => {});
  await writeFile(path.join(OUT_DIR, 'agent-ui-ai-subpath.json'), JSON.stringify(result, null, 2), 'utf8');
}
