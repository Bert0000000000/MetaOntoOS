// Shared helpers for round6 data-center runtime acceptance probes.
// Writes evidence only; never changes product code.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const here = path.dirname(fileURLToPath(import.meta.url));
export const dataDir = path.join(here, '../acceptance/round6-probes/data');
export const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));

export async function openSession() {
  const {chromium} = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
  const browser = await chromium.launch({headless: true});
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:3103/login', {waitUntil: 'networkidle', timeout: 30000});
  await page.getByLabel('工作邮箱').fill(account.email);
  await page.getByLabel('密码').fill(account.password);
  await page.getByRole('button', {name: '登录并进入工作台'}).click();
  // SPA route change publishes history state without a document load; wait on pathname instead.
  await page.waitForFunction(() => location.pathname.startsWith('/workbench'), {timeout: 30000});
  await page.waitForTimeout(500);
  const call = async (prefix, method, pathname, body) => page.evaluate(async ({prefix, method, pathname, body}) => {
    const response = await fetch(`/metaontoos-platform/${prefix}${pathname}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : {'content-type': 'application/json'},
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { /* keep raw below */ }
    return {status: response.status, body: parsed ?? text};
  }, {prefix, method, pathname, body});
  return {browser, page, call};
}

export function save(name, value) {
  fs.mkdirSync(dataDir, {recursive: true});
  fs.writeFileSync(path.join(dataDir, name), JSON.stringify(value, null, 2));
  return path.join(dataDir, name);
}

export function brief(value, max = 400) {
  const text = JSON.stringify(value);
  return text === undefined ? 'undefined' : text.length > max ? text.slice(0, max) + '…' : text;
}

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Poll one integration run until it leaves pending/running, bounded. */
export async function waitRun(call, id, {timeoutMs = 20000, intervalMs = 300} = {}) {
  const deadline = Date.now() + timeoutMs;
  const states = [];
  let last = null;
  while (Date.now() < deadline) {
    const response = await call('data-api', 'GET', `/integration/runs/${id}`);
    last = response;
    if (response.status !== 200) return {status: response.status, body: response.body, states};
    const run = response.body?.run ?? response.body;
    states.push(run?.status);
    if (!['pending', 'running'].includes(run?.status)) return {status: 200, body: response.body, states};
    await sleep(intervalMs);
  }
  return {status: 'timeout', body: last?.body ?? null, states};
}
