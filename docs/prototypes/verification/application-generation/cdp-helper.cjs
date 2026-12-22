const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const CHROME = process.env.CHROME_PATH || 'C:/Users/houuu/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe';
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

async function waitForJson(url, timeoutMs = 15000) {
  const start = Date.now();
  let lastErr;
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return await res.json();
    } catch (err) { lastErr = err; }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw lastErr || new Error('timeout waiting for ' + url);
}

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

async function getFreePort() {
  const net = require('node:net');
  return await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((err) => err ? reject(err) : resolve(port));
    });
  });
}

// spawn() returns Chrome's short-lived launcher, not the browser root. Find the
// root by the unique profile path so cleanup cannot hit an unrelated Chrome.
function findProfileProcesses(userDir) {
  if (process.platform !== 'win32') return [];
  const script = `
$d = $env:ONTOLOGY_CDP_USER_DIR
Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object {
  $_.CommandLine -and $_.CommandLine.IndexOf($d, [StringComparison]::OrdinalIgnoreCase) -ge 0
} | ForEach-Object {
  [Console]::Out.WriteLine("$($_.ProcessId)|$($_.CommandLine -notmatch '\\s--type=')")
}
`;
  const result = spawnSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8', windowsHide: true, timeout: 10000, maxBuffer: 1024 * 1024,
    env: { ...process.env, ONTOLOGY_CDP_USER_DIR: userDir }
  });
  if (result.error || result.status !== 0) {
    throw new Error('cannot inspect browser processes for ' + userDir + ': ' + (result.error || result.stderr || ('exit ' + result.status)).toString().trim());
  }
  return result.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const [pid, root] = line.split('|');
    return { pid: Number(pid), root: String(root).toLowerCase() === 'true' };
  });
}

async function terminateProfile(userDir) {
  if (process.platform !== 'win32') {
    throw new Error('profile cleanup only supports Windows');
  }
  const processes = findProfileProcesses(userDir);
  const roots = processes.filter((p) => p.root).map((p) => p.pid);
  const targets = roots.length ? roots : processes.map((p) => p.pid);
  for (const pid of targets) {
    spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 5000 });
  }
  await sleep(300);
  for (const { pid } of findProfileProcesses(userDir)) {
    try { process.kill(pid, 'SIGKILL'); } catch (err) {}
  }
}

async function waitForProfileExit(userDir, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    if (findProfileProcesses(userDir).length === 0) return true;
    if (Date.now() >= deadline) return false;
    await sleep(200);
  }
}

function requestBrowserClose(version, timeoutMs = 3000) {
  if (!version || !version.webSocketDebuggerUrl) return Promise.resolve(false);
  return new Promise((resolve) => {
    let settled = false;
    let socket;
    const finish = (closed) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { if (socket) socket.close(); } catch (err) {}
      resolve(closed);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    try {
      socket = new WebSocket(version.webSocketDebuggerUrl);
      socket.addEventListener('open', () => {
        try { socket.send(JSON.stringify({ id: 1, method: 'Browser.close' })); } catch (err) { finish(false); }
      });
      socket.addEventListener('close', () => finish(true));
      socket.addEventListener('error', () => finish(false));
    } catch (err) { finish(false); }
  });
}

async function cleanupBrowser(userDir, version, { force = false } = {}) {
  const graceful = force ? false : await requestBrowserClose(version);
  const exited = graceful ? await waitForProfileExit(userDir, 4000) : false;
  if (!exited) {
    await terminateProfile(userDir);
    if (!await waitForProfileExit(userDir, 3000)) throw new Error('browser processes still hold ' + userDir);
  }
  fs.rmSync(userDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

async function launch({ width = 1440, height = 1000, port } = {}) {
  if (!port) port = await getFreePort();
  const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ontology-cdp-'));
  const proc = spawn(CHROME, [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDir}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--no-sandbox',
    '--disable-gpu',
    '--hide-scrollbars',
    `--window-size=${width},${height}`,
    'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (d) => { stderr += d.toString(); });
  let version;
  let ws;
  try {
    version = await waitForJson(`http://127.0.0.1:${port}/json/version`);
    const pages = await waitForJson(`http://127.0.0.1:${port}/json/list`);
    const pageInfo = pages.find((p) => p.type === 'page');
    if (!pageInfo) throw new Error('No page target');
    ws = new WebSocket(pageInfo.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
  } catch (err) {
    try { await cleanupBrowser(userDir, version); } catch (cleanupErr) { err.message += '; cleanup failed: ' + cleanupErr.message; }
    throw err;
  }
  let nextId = 1;
  const pending = new Map();
  const listeners = new Map();
  const consoleMessages = [];
  const pageErrors = [];
  ws.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.id) {
      const entry = pending.get(msg.id);
      if (entry) {
        pending.delete(msg.id);
        if (msg.error) entry.reject(new Error(msg.error.message));
        else entry.resolve(msg.result);
      }
      return;
    }
    if (msg.method === 'Runtime.consoleAPICalled') {
      const text = (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
      consoleMessages.push({ type: msg.params.type, text });
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      pageErrors.push(d.exception ? `${d.text}: ${d.exception.description || d.exception.value}` : d.text);
    }
    const fns = listeners.get(msg.method) || [];
    fns.slice().forEach((fn) => fn(msg.params));
  });
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  function once(method) {
    return new Promise((resolve) => {
      const fn = (params) => {
        const arr = listeners.get(method) || [];
        listeners.set(method, arr.filter((f) => f !== fn));
        resolve(params);
      };
      const arr = listeners.get(method) || [];
      arr.push(fn);
      listeners.set(method, arr);
    });
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  async function evaluate(expression) {
    const res = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
    if (res.exceptionDetails) {
      const d = res.exceptionDetails;
      throw new Error(`Evaluation failed: ${d.text} ${d.exception ? d.exception.description : ''}`);
    }
    return res.result.value;
  }
  async function navigate(url) {
    const loaded = once('Page.loadEventFired');
    await send('Page.navigate', { url });
    await loaded;
    await wait(300);
  }
  async function wait(ms) { await new Promise((r) => setTimeout(r, ms)); }
  async function click(selector) {
    const ok = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; if (typeof el.click === 'function') el.click(); else el.dispatchEvent(new MouseEvent('click', {bubbles:true, cancelable:true, composed:true, view:window})); return true; })()`);
    if (!ok) throw new Error('click target not found: ' + selector);
    await wait(120);
  }
  async function setValue(selector, value) {
    const ok = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.value = ${JSON.stringify(String(value))}; el.dispatchEvent(new Event('input', {bubbles:true})); el.dispatchEvent(new Event('change', {bubbles:true})); return true; })()`);
    if (!ok) throw new Error('input target not found: ' + selector);
  }
  async function setChecked(selector, checked = true) {
    const ok = await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.checked = ${checked ? 'true' : 'false'}; el.dispatchEvent(new Event('change', {bubbles:true})); return true; })()`);
    if (!ok) throw new Error('checkbox target not found: ' + selector);
  }
  async function submit(formSelector) {
    const ok = await evaluate(`(() => { const form = document.querySelector(${JSON.stringify(formSelector)}); if (!form) return false; if (typeof form.requestSubmit === 'function') form.requestSubmit(); else form.dispatchEvent(new Event('submit', {bubbles:true,cancelable:true})); return true; })()`);
    if (!ok) throw new Error('form not found: ' + formSelector);
    await wait(160);
  }
  async function text(selector) {
    return await evaluate(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); return el ? el.innerText : null; })()`);
  }
  async function count(selector) { return await evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`); }
  async function screenshot(file, fullPage = false) {
    const params = { format: 'png', fromSurface: true };
    if (fullPage) {
      const metrics = await send('Page.getLayoutMetrics');
      const size = metrics.cssContentSize || metrics.contentSize;
      params.clip = { x: 0, y: 0, width: Math.ceil(size.width), height: Math.ceil(size.height), scale: 1 };
      params.captureBeyondViewport = true;
    }
    const res = await send('Page.captureScreenshot', params);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(res.data, 'base64'));
    return file;
  }
  async function setViewport(w, h) {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await evaluate('window.dispatchEvent(new Event("resize"))');
    await wait(350);
  }
  async function close({ force = false } = {}) {
    try { ws.close(); } catch (err) {}
    await cleanupBrowser(userDir, version, { force });
  }
  return { send, evaluate, navigate, wait, click, setValue, setChecked, submit, text, count, screenshot, setViewport, close, consoleMessages, pageErrors, version, port, stderr: () => stderr };
}

module.exports = { launch };
