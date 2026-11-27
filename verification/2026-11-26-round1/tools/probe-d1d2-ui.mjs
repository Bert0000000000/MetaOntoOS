import {chromium} from 'file:///D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/.github/ci/node_modules/playwright/index.mjs';
import {writeFileSync} from 'node:fs';

const base = 'http://127.0.0.1:3103';
const browser = await chromium.connectOverCDP('http://127.0.0.1:9224');
const page = browser.contexts()[0].pages()[0];
const result = {base, startedAt: new Date().toISOString(), checks: {}, text: ''};
try {
  await page.goto(base + '/workbench', {waitUntil: 'domcontentloaded'});
  await page.waitForTimeout(5000);
  await page.getByRole('button', {name: '应用中心', exact: true}).click();
  await page.waitForTimeout(4000);
  await page.getByRole('button', {name: '应用编排', exact: true}).click();
  await page.locator('[data-testid=application-authoring]').waitFor({timeout: 15000});
  await page.getByRole('button', {name: '新建应用草稿', exact: true}).click();
  await page.getByTestId('application-authoring-name').fill('验收应用-合作伙伴状态');
  await page.locator('textarea').fill('D1/D2 运行态验收：绑定正式伙伴动作、线性流程与表单字段。');
  await page.getByTestId('application-authoring-option').selectOption({label: '业务伙伴 v1.1 · 维护业务伙伴基本信息 · 业务伙伴信息核对流程'});
  await page.getByRole('button', {name: '保存草稿', exact: true}).click();
  await page.waitForTimeout(2500);
  result.text = (await page.locator('body').innerText()).slice(0, 6000);
  result.checks.draftVisible = result.text.includes('验收应用-合作伙伴状态');
  result.checks.statusDraft = result.text.includes('draft') || result.text.includes('草稿');
  result.checks.publishButton = await page.getByRole('button', {name: '发布应用', exact: true}).isEnabled();
  await page.screenshot({path: 'verification/2026-11-26-round1/acceptance/d1-authoring-draft.png'});
  result.verdict = Boolean(result.checks.draftVisible && result.checks.publishButton);
} finally {
  writeFileSync('verification/2026-11-26-round1/acceptance/d1-authoring-ui.json', JSON.stringify(result, null, 2));
  await browser.close();
}
console.log(JSON.stringify({verdict: result.verdict, checks: result.checks}, null, 2));
if (!result.verdict) process.exitCode = 1;
