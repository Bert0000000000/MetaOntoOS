import assert from 'node:assert/strict';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertRecognitionAcceptanceScope } from '../../../scripts/recognition-acceptance-scope.mjs';
import { dismissNativeSetup } from './browser-support.mjs';

// The review surface is the unified RecognitionToolPanel: files are parsed by the real
// parser/API, analysis is explicitly requested, and candidates are read-only unless an
// ontology kernel is available. This fixture deliberately has no kernel, so the browser
// must show its fail-closed target error and must never call an old direct-write endpoint.
const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = JSON.parse(await readFile(process.env.METAONTOOS_RUNTIME_FILE, 'utf8'));
const config = JSON.parse(await readFile(process.env.METAONTOOS_API_CONFIG, 'utf8'));
const live = process.argv.includes('--live');
assertRecognitionAcceptanceScope({ optIn: process.env.METAONTOOS_ACCEPTANCE_MUTATIONS === 'true', workspaceId: config.workspaceId, apiPort: config.port, origin: runtime.origin });
const output = process.env.METAONTOOS_RECOGNITION_OUTPUT || resolve(root, 'verification/ontology-recognition');
await mkdir(output, { recursive: true });
const require = createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE || 'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const { chromium } = require('playwright');
const browser = await chromium.launch({ headless: true, executablePath: process.env.METAONTOOS_CHROMIUM_EXECUTABLE || undefined });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
const page = await context.newPage();
page.setDefaultTimeout(20000);
const prefix = '/metaontoos-platform/ontology-api', posts = [];
const report = { mode: live ? 'actual configured recognition analyzer' : 'isolated inference fixture; real parser API, persistence and review UI', checks: [], screenshots: [], pageErrors: [], failedResponses: [], writeRequests: [] };
page.on('pageerror', error => report.pageErrors.push(error.message));
page.on('response', response => { if (response.status() >= 400) report.failedResponses.push({ status: response.status(), path: new URL(response.url()).pathname }); });
page.on('request', request => {
  if (request.method() !== 'POST') return;
  const path = new URL(request.url()).pathname;
  if (path.startsWith(prefix + '/recognition') || path.includes('/modeling/') || path.includes('/ontology-kernel/')) {
    posts.push(path); report.writeRequests.push({ path, bodyKeys: Object.keys(request.postDataJSON() ?? {}) });
  }
});
const dialog = () => page.getByTestId('ontology-recognition');
const closeReview = async () => { await dialog().locator('header button.moo-recognition-close').click(); await dialog().waitFor({ state: 'hidden' }); };
let shots = 0;
async function check(name, run) { await run(); report.checks.push(name); console.log('PASS ' + name); }
async function shot(name) { if (shots++ > 4) return; await page.screenshot({ path: resolve(output, name) }); report.screenshots.push(name); }
async function api(path, method = 'GET', body) {
  return page.evaluate(async ({ path, method, body, prefix }) => {
    const response = await fetch(prefix + path, { method, credentials: 'same-origin', headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  }, { path, method, body, prefix });
}
async function getTask(id) { const result = await api('/recognition/tasks/' + id); assert.equal(result.status, 200); return result.body; }
async function upload(name, text) {
  const file = live
    ? { name: 'devices.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: await readFile(resolve(root, '../../backend/tests/fixtures/recognition-equipment.xlsx')) }
    : { name, mimeType: 'text/csv', buffer: Buffer.from(text ?? '设备编码,设备名称,位置编码\nD001,压缩机,L001\nD002,泵,L002\n') };
  await dialog().getByLabel('选择识别文件', { exact: true }).setInputFiles(file);
  const parsed = page.waitForResponse(response => new URL(response.url()).pathname === prefix + '/recognition/tasks' && response.request().method() === 'POST');
  await dialog().getByRole('button', { name: '上传并解析', exact: true }).click();
  const response = await parsed;
  assert.equal(response.status(), 200);
  const task = await response.json();
  const title = live ? 'devices.xlsx' : name;
  await dialog().getByRole('heading', { name: title, exact: true }).waitFor();
  return task;
}
async function startAnalysis(task) {
  const started = page.waitForResponse(response => new URL(response.url()).pathname === prefix + `/recognition/tasks/${task.id}/start` && response.request().method() === 'POST');
  await dialog().getByRole('button', { name: '开始 AI 分析', exact: true }).click();
  const response = await started;
  assert.equal(response.status(), 200);
  return response.json();
}

try {
  await check('unadmitted browser cannot read or create recognition tasks', async () => {
    const stranger = await browser.newContext();
    try {
      for (const [method, path] of [['GET', '/recognition/tasks'], ['POST', '/recognition/tasks']]) {
        const response = await stranger.request.fetch(runtime.origin + prefix + path, { method, ...(method === 'POST' ? { data: { entry: 'upload', files: [] } } : {}) });
        assert.ok([401, 403].includes(response.status()), `${method} ${path} expected 401/403, got ${response.status()}`);
      }
    } finally { await stranger.close(); }
  });
  await page.goto(runtime.entryUrl);
  await page.waitForLoadState('networkidle');
  const preview = page.getByRole('button', { name: '进入本地预览', exact: true });
  try { await preview.waitFor({ timeout: 5000 }); await preview.click(); } catch { /* account deployments enter the workbench directly */ }
  await dismissNativeSetup(page);
  await page.getByTestId('metaontoos-center-ONTO').click();
  await page.getByRole('button', { name: '上传文档识别', exact: true }).click();
  await dialog().waitFor();

  await check('unified review exposes one upload control and no retired step wizard or automatic analysis', async () => {
    assert.equal(await dialog().locator('input[type=file]').count(), 1);
    assert.equal(await dialog().getByRole('button', { name: '上传并解析', exact: true }).isEnabled(), false);
    assert.equal(await dialog().locator('nav[aria-label="文档识别步骤"]').count(), 0);
    assert.equal(await dialog().getByText('解析预览与有效范围', { exact: true }).count(), 0);
    assert.equal(await dialog().getByLabel('识别要求', { exact: true }).count(), 0);
    assert.equal(await dialog().getByRole('button', { name: /^确认入库/ }).count(), 0);
  });

  let task;
  await check('real upload parses and persists the file while waiting for explicit analysis', async () => {
    task = await upload('devices.csv');
    report.successTaskId = task.id;
    const fresh = await getTask(task.id);
    assert.equal(fresh.status, 'parsed');
    assert.equal(fresh.files.length, 1);
    assert.equal(fresh.files[0].name, live ? 'devices.xlsx' : 'devices.csv');
    assert.equal(fresh.files[0].status, 'parsed');
    if (live) assert.equal(fresh.files[0].format, 'xlsx');
    assert.equal(fresh.runs.length, 0, 'uploading alone must not start inference');
    assert.equal(fresh.candidates.length, 0);
    assert.deepEqual(posts, [prefix + '/recognition/tasks']);
    await dialog().getByTestId('recognition-candidate-count').filter({ hasText: '候选 0 个待审核' }).waitFor();
  });

  await check('explicit analysis produces all four sourced candidates and renders their evidence', async () => {
    const started = await startAnalysis(task);
    assert.equal(started.runs.length, 1);
    if (!live) {
      await dialog().getByRole('button', { name: '重新分析', exact: true }).waitFor({ timeout: 30000 });
      const fresh = await getTask(task.id);
      assert.equal(fresh.status, 'ready', JSON.stringify(fresh.error));
      assert.equal(fresh.runs.length, 1);
      assert.equal(fresh.candidates.length, 4);
      assert.deepEqual(fresh.candidates.map(candidate => candidate.id), ['candidate-device', 'candidate-location', 'candidate-relation', 'candidate-semantic']);
      assert.ok(fresh.candidates.every(candidate => candidate.evidence.length === 1 && candidate.evidence[0].kind === 'inference' && candidate.evidence[0].quote));
      assert.equal(fresh.candidates[0].evidence[0].quote, '设备编码', 'fixture evidence quotes the first parsed table cell');
      await dialog().getByTestId('recognition-candidate-count').filter({ hasText: '候选 4 个待审核' }).waitFor();
      for (const [id, title, kind, quote] of [
        ['candidate-device', '设备候选', '业务对象', '设备编码'],
        ['candidate-location', '位置候选', '业务对象', '设备编码'],
        ['candidate-relation', '设备位于位置', '关系', '设备编码'],
        ['candidate-semantic', '设备含义', '语义口径', '设备编码'],
      ]) {
        const card = dialog().locator(`[data-candidate-id="${id}"]`);
        await card.waitFor();
        const text = await card.innerText();
        assert.ok(text.includes(title) && text.includes(kind), `${id} should render title and kind`);
        assert.ok(text.includes('来源证据') && text.includes('证据 1 条') && text.includes('隔离验收建议；不是实际模型输出。'), `${id} should render its provenance`);
        assert.ok(text.includes(quote), `${id} should include fixture evidence text`);
      }
      report.candidateEvidence = fresh.candidates.map(candidate => ({ id: candidate.id, kind: candidate.kind, evidence: candidate.evidence.length, quote: candidate.evidence[0].quote }));
    }
  });

  if (!live) await check('without a kernel the panel fails closed and offers no candidate adoption controls', async () => {
    await dialog().getByRole('button', { name: '重试读取目标类型', exact: true }).waitFor();
    assert.equal(await dialog().getByRole('checkbox').count(), 0, 'no candidate can be selected when adoption cannot write');
    const review = dialog().getByRole('button', { name: /^核对采纳变更/ });
    assert.equal(await review.isEnabled(), false);
    assert.equal(await dialog().getByRole('button', { name: '确认采纳并写入内核', exact: true }).count(), 0);
    assert.deepEqual(posts, [prefix + '/recognition/tasks', prefix + `/recognition/tasks/${task.id}/start`], 'review must not call legacy adoption or ontology write endpoints');
    await shot('unified-review-desktop.png');
  });

  if (!live) await check('a failed inference is persisted and shown without inventing candidates', async () => {
    const failed = await upload('inference-failure.csv', '设备编码,设备名称\nX001,故障验收设备\n');
    report.failedTaskId = failed.id;
    await startAnalysis(failed);
    await dialog().getByRole('alert').filter({ hasText: /INFERENCE_FAILED/ }).first().waitFor({ timeout: 30000 });
    const fresh = await getTask(failed.id);
    assert.equal(fresh.status, 'failed');
    assert.equal(fresh.runs.length, 1);
    assert.equal(fresh.candidates.length, 0);
    assert.equal(fresh.error.code, 'INFERENCE_FAILED');
    assert.match(fresh.error.message, /分析失败，原件与解析预览已保留/);
    await dialog().getByTestId('recognition-candidate-count').filter({ hasText: '候选 0 个待审核' }).waitFor();
    await dialog().getByRole('button', { name: '开始 AI 分析', exact: true }).waitFor();
    await shot('unified-review-failed.png');
  });

  await check('closing and reopening the review restores persisted tasks and evidence', async () => {
    await closeReview();
    await page.getByRole('button', { name: '上传文档识别', exact: true }).click();
    await dialog().waitFor();
    await dialog().getByRole('button', { name: /devices\.csv|devices\.xlsx/ }).first().click();
    await dialog().getByRole('heading', { name: live ? 'devices.xlsx' : 'devices.csv', exact: true }).waitFor();
    if (!live) {
      await dialog().locator('[data-candidate-id]').first().waitFor();
      assert.equal(await dialog().locator('[data-candidate-id]').count(), 4);
      assert.ok((await dialog().locator('[data-candidate-id="candidate-device"]').innerText()).includes('来源证据'));
    }
  });

  const sql = createRequire(resolve(root, '../../backend/package.json'))('postgres')(config.databaseUrl, { max: 1, onnotice: () => {} });
  try {
    await sql.begin(async transaction => {
      await transaction`select set_config('metaontoos.workspace_id', ${config.workspaceId}, true), set_config('metaontoos.operator_id', ${config.operatorId}, true)`;
      report.readback = { tasks: [] };
      for (const id of [task.id, ...(report.failedTaskId ? [report.failedTaskId] : [])]) {
        const fresh = await getTask(id);
        const rows = await transaction`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${config.workspaceId} and id=${id}`;
        assert.equal(rows.length, 1);
        assert.deepEqual(rows[0].payload, fresh);
        const originals = await transaction`select id, sha256, storage_key from metaontoos_ontology.recognition_attachments where workspace_id=${config.workspaceId} and task_id=${id}`;
        assert.ok(originals.length >= 1);
        for (const original of originals) {
          assert.equal(original.storage_key, `${config.workspaceId}/${original.sha256}`);
          assert.equal(fresh.files.find(file => file.id === original.id)?.sha256, original.sha256);
        }
        report.readback.tasks.push({ id, status: fresh.status, candidates: fresh.candidates.length, runs: fresh.runs.length, attachments: originals.length });
      }
      report.checks.push('fresh API task payloads match scoped PostgreSQL rows and stored attachment hashes');
    });
  } finally { await sql.end(); }
  assert.deepEqual(report.pageErrors, []);
  assert.ok(report.failedResponses.every(item => item.status === 503 || item.status === 404 || item.status === 409), JSON.stringify(report.failedResponses));
} catch (error) {
  report.error = String(error.message).replace(/([?&](?:token|secret|key|password|auth)[^=]*=)[^&\s"']+/gi, '$1[redacted]');
  await shot('failure.png').catch(() => {});
  console.error(report.error);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await writeFile(resolve(output, 'browser-report.json'), JSON.stringify(report, null, 2) + '\n');
  await browser.close();
}
