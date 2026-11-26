// Read-only final-state verification for B6: shared state + runtime + UI row.
import fs from 'node:fs';
import path from 'node:path';
const root = process.cwd();
const outDir = path.join(root, 'verification/2026-11-26-round1/acceptance/b6-runtime-rollout');
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const BASE = 'http://127.0.0.1:3103';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const result = { checkedAt: new Date().toISOString() };

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
const page = await context.newPage();
async function api(url, options = {}) {
  return page.evaluate(async ({ url, options }) => {
    const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...options });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, text: text.slice(0, 4000) };
  }, { url, options });
}
try {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await sleep(500);
  if (await page.getByLabel('工作邮箱').count()) {
    await page.getByLabel('工作邮箱').fill(account.email);
    await page.getByLabel('密码').fill(account.password);
    await page.getByRole('button', { name: '登录并进入工作台' }).click();
  }
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    const text = await page.locator('body').innerText().catch(() => '');
    if (text.includes('新会话') && text.includes('数据中心') && !text.includes('Loading plugins')) break;
    if (page.url().includes('/auth/enter')) {
      for (const name of ['进入工作台', '打开工作台', '继续', '进入']) {
        const b = page.getByRole('button', { name });
        if (await b.count()) { await b.first().click().catch(() => {}); break; }
      }
    }
    await sleep(1500);
  }
  const stateRes = await api('/metaontoos-platform/shared-api/state');
  const runtimeRes = await api('/metaontoos-platform/dsh-runtime');
  result.stateHttp = stateRes.status;
  result.runtimeHttp = runtimeRes.status;
  result.state = stateRes.json?.state ?? null;
  result.runtime = runtimeRes.json ?? null;
  await page.getByText('共享配置', { exact: true }).first().click({ timeout: 15000 });
  await page.waitForSelector('[data-testid="shared-frontend"]', { timeout: 20000 });
  await page.getByRole('button', { name: 'dsh 功能开关' }).click({ timeout: 15000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="shared-frontend"]')?.innerText.includes('MCP 服务与工具'), { timeout: 30000 });
  await page.waitForTimeout(1000);
  const row = page.locator('[data-testid="shared-frontend"] tr', { hasText: 'MCP 服务与工具' }).first();
  await row.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  result.ui = await page.evaluate(() => {
    const section = document.querySelector('[data-testid="shared-frontend"]');
    const table = [...section.querySelectorAll('table')].find((t) => t.innerText.includes('MCP 服务与工具'));
    const row = [...table.querySelectorAll('tbody tr')].find((r) => r.innerText.includes('MCP 服务与工具'));
    return {
      text: row.innerText,
      cells: [...row.querySelectorAll('td')].map((c) => c.innerText.trim()),
      switches: [...row.querySelectorAll('[role="switch"]')].map((s) => ({ label: s.getAttribute('aria-label'), checked: s.getAttribute('aria-checked') })),
      runtimePanel: section.querySelector('[data-testid="dsh-runtime-panel"]')?.innerText ?? null,
    };
  });
  await page.screenshot({ path: path.join(outDir, 'final-feature-row.png'), fullPage: false });
  result.verdict = {
    revision: result.state?.revision,
    dshVersion: result.state?.dsh?.version,
    effectiveMcp: result.state?.dsh?.effective?.mcp,
    draftMcp: result.state?.dsh?.draft?.mcp,
    runtimeStatus: result.runtime?.status,
    appliedVersion: result.runtime?.appliedVersion,
    publishedVersion: result.runtime?.publishedVersion,
    runtimeMcp: result.runtime?.flags?.mcp,
    uiCells: result.ui.cells,
    uiSwitchChecked: result.ui.switches?.[0]?.checked,
  };
} catch (error) {
  result.error = String(error?.stack ?? error);
} finally {
  fs.writeFileSync(path.join(outDir, 'final-check.json'), JSON.stringify(result, null, 2));
  await browser.close().catch(() => {});
}
console.log(JSON.stringify(result.verdict ?? { error: result.error }, null, 2));
