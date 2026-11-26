// Read-only current-state verification for B6 (shared state + dsh runtime + UI row).
// No mutations. Writes only under acceptance/b6-recheck/.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'verification/2026-11-26-round1/acceptance/b6-recheck');
fs.mkdirSync(outDir, { recursive: true });
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const BASE = 'http://127.0.0.1:3103';
const result = { checkedAt: new Date().toISOString(), base: BASE };

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error)));

async function api(url) {
  return page.evaluate(async ({ url }) => {
    const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: r.status, json, text: text.slice(0, 4000) };
  }, { url });
}

try {
  await page.goto(`${BASE}/login`, { waitUntil: 'networkidle', timeout: 30000 });
  await page.getByLabel('工作邮箱').fill(account.email);
  await page.getByLabel('密码').fill(account.password);
  await page.getByRole('button', { name: '登录并进入工作台' }).click();
  await page.waitForURL('**/workbench', { timeout: 30000 });
  await page.waitForFunction(() => {
    const text = document.body?.innerText ?? '';
    return text.includes('新会话') && text.includes('数据中心') && !text.includes('Loading plugins');
  }, { timeout: 120000 });
  await page.waitForTimeout(1000);
  result.pageUrl = page.url();

  const stateRes = await api('/metaontoos-platform/shared-api/state');
  const runtimeRes = await api('/metaontoos-platform/dsh-runtime');
  result.stateHttp = stateRes.status;
  result.runtimeHttp = runtimeRes.status;
  result.state = stateRes.json?.state ?? null;
  result.runtime = runtimeRes.json ?? null;

  await page.getByText('共享配置', { exact: true }).first().click({ timeout: 20000 });
  await page.waitForSelector('[data-testid="shared-frontend"]', { timeout: 30000 });
  await page.getByRole('button', { name: 'dsh 功能开关' }).click({ timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('[data-testid="shared-frontend"]')?.innerText.includes('MCP 服务与工具'), { timeout: 30000 });
  await page.waitForTimeout(1200);

  result.ui = await page.evaluate(() => {
    const section = document.querySelector('[data-testid="shared-frontend"]');
    const table = [...section.querySelectorAll('table')].find((t) => t.innerText.includes('MCP 服务与工具'));
    const row = [...table.querySelectorAll('tbody tr')].find((r) => r.innerText.includes('MCP 服务与工具'));
    return {
      text: row.innerText,
      cells: [...row.querySelectorAll('td')].map((c) => c.innerText.trim()),
      switches: [...row.querySelectorAll('[role="switch"]')].map((s) => ({ label: s.getAttribute('aria-label'), checked: s.getAttribute('aria-checked') })),
      runtimePanel: section.querySelector('[data-testid="dsh-runtime-panel"]')?.innerText ?? null,
      rowCount: table.querySelectorAll('tbody tr').length,
    };
  });
  await page.screenshot({ path: path.join(outDir, 'current-feature-row.png'), fullPage: false });
  result.verdict = {
    revision: result.state?.revision,
    dshVersion: result.state?.dsh?.version,
    effectiveMcp: result.state?.dsh?.effective?.mcp,
    draftMcp: result.state?.dsh?.draft?.mcp,
    effectiveFlags: result.state?.dsh?.effective ?? null,
    draftFlags: result.state?.dsh?.draft ?? null,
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
  result.pageErrors = pageErrors;
  fs.writeFileSync(path.join(outDir, 'current-check.json'), JSON.stringify(result, null, 2));
  await browser.close().catch(() => {});
}
console.log(JSON.stringify(result.verdict ?? { error: result.error }, null, 2));
