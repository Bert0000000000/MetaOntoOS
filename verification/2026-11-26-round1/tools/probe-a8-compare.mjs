// Acceptance probe: the A8 version comparison must be reachable from the ontology
// version page and render a read-only diff of two real versions.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const {chromium} = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser = await chromium.launch({headless: true});
const page = await browser.newPage({viewport: {width: 1440, height: 1000}});
const checks = {};
try {
  await page.goto('http://127.0.0.1:3103/login', {waitUntil: 'networkidle', timeout: 30000});
  await page.getByLabel('工作邮箱').fill(account.email);
  await page.getByLabel('密码').fill(account.password);
  await page.getByRole('button', {name: '登录并进入工作台'}).click();
  await page.waitForURL('**/workbench', {timeout: 30000, waitUntil: 'commit'});
  await page.waitForTimeout(5000);
  await page.getByRole('button', {name: '本体中心', exact: true}).click();
  await page.waitForTimeout(8000);
  await page.screenshot({path: '.local/a8-after-ontology.png', fullPage: true});
  await page.getByRole('button', {name: /物料.*object-poc-material/}).first().click();
  await page.waitForTimeout(1500);
  await page.getByRole('tab', {name: '版本'}).click();
  await page.waitForTimeout(800);
  checks.versionTab = await page.getByRole('heading', {name: '本体版本'}).isVisible().catch(() => false);
  await page.getByRole('button', {name: '本体版本与发布'}).click();
  await page.waitForTimeout(1500);
  checks.comparePanel = await page.getByRole('heading', {name: '版本对比'}).isVisible().catch(() => false);
  const base = page.locator('select[name="version-compare-base"]');
  const target = page.locator('select[name="version-compare-target"]');
  checks.baseOptions = await base.locator('option').count();
  checks.targetOptions = await target.locator('option').count();
  if (checks.baseOptions < 3) throw new Error('fewer than two versions in directory: ' + checks.baseOptions);
  const baseValues = await base.locator('option').evaluateAll((options) => options.map((option) => option.value).filter(Boolean));
  const targetValues = await target.locator('option').evaluateAll((options) => options.map((option) => option.value).filter(Boolean));
  const baseValue = baseValues.find((value) => value !== targetValues[0]) ?? baseValues[0];
  const targetValue = targetValues.find((value) => value !== baseValue) ?? targetValues[0];
  await base.selectOption(baseValue);
  await target.selectOption(targetValue);
  await page.getByRole('button', {name: '开始对比'}).click();
  await page.waitForSelector('.moo-version-compare-result', {timeout: 30000});
  const text = await page.locator('.moo-version-compare-result').innerText();
  checks.baseVersion = baseValue;
  checks.targetVersion = targetValue;
  checks.hasBase = text.includes('基准版本');
  checks.hasTarget = text.includes('目标版本');
  checks.hasDiff = /项差异|没有差异|完全一致/.test(text);
  checks.mutatingButtons = await page.locator('.moo-version-compare-result button', {hasText: /保存|发布|回滚/}).count();
  checks.noMutatingControls = checks.mutatingButtons === 0;
  checks.readonly = text.includes('对比只读');
  const screenshot = path.join(here, '../acceptance/a8-compare/ui.png');
  fs.mkdirSync(path.dirname(screenshot), {recursive: true});
  await page.screenshot({path: screenshot, fullPage: true});
  const evidence = {
    probedAt: new Date().toISOString(),
    checks,
    resultText: text.slice(0, 2000),
    screenshot,
    verdict: checks.versionTab && checks.comparePanel && checks.hasBase && checks.hasTarget && checks.hasDiff && checks.noMutatingControls && checks.readonly,
  };
  const out = path.join(here, '../acceptance/a8-compare/result.json');
  fs.writeFileSync(out, JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({verdict: evidence.verdict, checks, base: baseValue, target: targetValue}, null, 2));
  if (!evidence.verdict) process.exitCode = 1;
} finally {
  await browser.close();
}
