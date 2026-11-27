// B6 real runtime rollout + rollback probe.
// Mutates ONLY the shared `mcp` feature flag through the documented shared-api:
//   dsh-save(mcp=true) -> dsh-publish -> wait applied -> new page readback
//   dsh-save(mcp=false) -> dsh-publish -> wait applied -> new page readback
// Finally restores the exact initial draft/effective values (including the
// pre-existing mcp draft) and records recovery evidence. Product code is untouched.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'verification/2026-11-26-round1/acceptance/b6-runtime-rollout');
fs.mkdirSync(outDir, { recursive: true });
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const BASE = 'http://127.0.0.1:3103';
const FEATURE = 'mcp';
const FEATURE_LABEL = 'MCP 服务与工具';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const now = () => new Date().toISOString();
const result = {
  startedAt: now(),
  feature: FEATURE,
  featureLabel: FEATURE_LABEL,
  base: BASE,
  steps: [],
  snapshots: {},
  assertions: {},
  errors: [],
  pageErrors: {},
  recovery: { attempted: false, actions: [], status: null, error: null },
};

function step(name, data = {}) {
  result.steps.push({ at: now(), name, ...data });
  console.log(JSON.stringify({ at: now(), step: name, ...data }));
}
function fail(message) { result.errors.push(message); throw new Error(message); }
function flagsEqual(a, b) { return Boolean(a && b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => a[k] === b[k]); }
function flagDiff(a, b) { return Object.keys(a ?? {}).filter((k) => a?.[k] !== b?.[k]); }

async function api(page, url, options = {}) {
  return page.evaluate(async ({ url, options }) => {
    const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...options });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch {}
    return { status: response.status, json, text: text.slice(0, 4000) };
  }, { url, options });
}
async function getState(page) {
  const response = await api(page, '/metaontoos-platform/shared-api/state');
  if (response.status !== 200) throw new Error(`GET shared state -> ${response.status}: ${response.text}`);
  return response.json;
}
async function getRuntime(page) {
  const response = await api(page, '/metaontoos-platform/dsh-runtime');
  if (response.status !== 200) throw new Error(`GET dsh-runtime -> ${response.status}: ${response.text}`);
  return response.json;
}
async function command(page, action, payload, revision) {
  const response = await api(page, '/metaontoos-platform/shared-api/commands', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ revision, action, payload }),
  });
  if (response.status !== 200) throw new Error(`POST ${action} -> ${response.status}: ${response.text}`);
  return response.json;
}
async function waitRuntime(page, expectedVersion, expectedMcp, timeoutMs = 90000) {
  const deadline = Date.now() + timeoutMs;
  const samples = [];
  let last = null;
  while (Date.now() < deadline) {
    last = await getRuntime(page);
    samples.push({
      at: now(),
      status: last.status,
      publishedVersion: last.publishedVersion,
      appliedVersion: last.appliedVersion,
      mcp: last.flags?.mcp ?? null,
      message: last.message,
    });
    if (last.status === 'applied' && last.publishedVersion === expectedVersion
      && last.appliedVersion === expectedVersion && last.flags?.[FEATURE] === expectedMcp) {
      return { runtime: last, samples };
    }
    await sleep(2000);
  }
  const error = new Error(`dsh-runtime did not reach applied v${expectedVersion} ${FEATURE}=${expectedMcp}; last=${JSON.stringify(last && { status: last.status, publishedVersion: last.publishedVersion, appliedVersion: last.appliedVersion, mcp: last.flags?.mcp, message: last.message })}`);
  error.samples = samples;
  throw error;
}

async function fillLogin(page) {
  if (!(await page.getByLabel('工作邮箱').count())) return false;
  await page.getByLabel('工作邮箱').fill(account.email);
  await page.getByLabel('密码').fill(account.password);
  await page.getByRole('button', { name: '登录并进入工作台' }).click();
  return true;
}
async function waitWorkbench(page, timeoutMs = 120000) {
  const deadline = Date.now() + timeoutMs;
  let lastText = '';
  while (Date.now() < deadline) {
    const text = await page.locator('body').innerText().catch(() => '');
    lastText = text;
    if (text.includes('新会话') && text.includes('数据中心') && !text.includes('Loading plugins')) return;
    const url = page.url();
    if (url.includes('/login')) await fillLogin(page).catch(() => {});
    else if (url.includes('/auth/enter')) {
      for (const name of ['进入工作台', '打开工作台', '继续', '进入']) {
        const button = page.getByRole('button', { name });
        if (await button.count()) { await button.first().click().catch(() => {}); break; }
      }
    }
    await sleep(1500);
  }
  throw new Error(`workbench did not render in ${timeoutMs}ms; url=${page.url()} text=${lastText.slice(0, 300)}`);
}
async function loginAndWorkbench(page) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await sleep(500);
  await fillLogin(page);
  await waitWorkbench(page);
}
async function newWorkbenchPage(context) {
  const page = await context.newPage();
  page.on('pageerror', (error) => { (result.pageErrors[page.url()] ??= []).push(String(error)); });
  await page.goto(`${BASE}/workbench`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await waitWorkbench(page);
  return page;
}
async function openSharedDsh(page) {
  const shared = page.getByText('共享配置', { exact: true }).first();
  await shared.click({ timeout: 15000 });
  await page.waitForSelector('[data-testid="shared-frontend"]', { timeout: 20000 });
  await page.getByRole('button', { name: 'dsh 功能开关' }).click({ timeout: 15000 });
  await page.waitForFunction(() => {
    const section = document.querySelector('[data-testid="shared-frontend"]');
    return Boolean(section && section.innerText.includes('功能配置') && section.innerText.includes('MCP 服务与工具'));
  }, { timeout: 30000 });
  await page.waitForTimeout(1200);
}
async function goHome(page) {
  const home = page.getByRole('button', { name: '平台首页' });
  if (await home.count()) await home.first().click({ timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(800);
}
async function readDshUi(page) {
  return page.evaluate(() => {
    const section = document.querySelector('[data-testid="shared-frontend"]');
    if (!section) return { found: false, text: document.body.innerText.slice(0, 1500) };
    const table = [...section.querySelectorAll('table')].find((item) => (item.innerText ?? '').includes('MCP 服务与工具')) ?? null;
    const rows = table ? [...table.querySelectorAll('tbody tr')].map((row) => ({
      text: row.innerText,
      cells: [...row.querySelectorAll('td')].map((cell) => cell.innerText.trim()),
      switches: [...row.querySelectorAll('[role="switch"]')].map((item) => ({ label: item.getAttribute('aria-label'), checked: item.getAttribute('aria-checked') })),
    })) : [];
    const mcp = rows.find((row) => row.cells[0] === 'MCP 服务与工具') ?? null;
    return {
      found: true,
      url: location.href,
      runtimePanel: section.querySelector('[data-testid="dsh-runtime-panel"]')?.innerText ?? null,
      versionPanel: section.querySelector('[data-testid="dsh-version-panel"]')?.innerText ?? null,
      mcp,
      rowCount: rows.length,
    };
  });
}
async function readPageIdentity(page) {
  return page.evaluate(() => ({
    url: location.href,
    title: document.title,
    token: window.__b6Marker?.token ?? null,
    markerAt: window.__b6Marker?.at ?? null,
    markerHref: window.__b6Marker?.href ?? null,
    timeOrigin: performance.timeOrigin,
    navEntries: performance.getEntriesByType('navigation').length,
    visibility: document.visibilityState,
    textHead: document.body.innerText.slice(0, 200),
  }));
}
async function screenshot(page, name) {
  const file = path.join(outDir, name);
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

let browser;
let context;
let pageA;
let pageB;
let pageC;
let initial = null;
let initialState = null;
let publishVersion = null;
let rollbackVersion = null;
const navAfterPublish = [];

async function recover() {
  if (!initial) return;
  result.recovery.attempted = true;
  try {
    const page = pageA && !pageA.isClosed() ? pageA : pageB;
    if (!page) { result.recovery.error = 'no page available for recovery'; return; }
    let snapshot = await getState(page);
    let state = snapshot.state;
    if (!flagsEqual(state.dsh.effective, initial.effective)) {
      const diff = flagDiff(state.dsh.effective, initial.effective);
      result.recovery.actions.push(`effective differs before recovery: ${diff.join(',')}`);
      if (diff.length !== 1 || diff[0] !== FEATURE) throw new Error(`refusing recovery beyond ${FEATURE}: ${diff.join(',')}`);
      state = (await command(page, 'dsh-save', { id: FEATURE, enabled: initial.effective[FEATURE] }, state.revision)).state;
      state = (await command(page, 'dsh-publish', {}, state.revision)).state;
      await waitRuntime(page, state.dsh.version, initial.effective[FEATURE], 90000);
      result.recovery.actions.push(`published ${FEATURE}=${initial.effective[FEATURE]} at v${state.dsh.version}`);
    }
    if (state.dsh.draft[FEATURE] !== initial.draft[FEATURE]) {
      state = (await command(page, 'dsh-save', { id: FEATURE, enabled: initial.draft[FEATURE] }, state.revision)).state;
      result.recovery.actions.push(`restored draft ${FEATURE}=${initial.draft[FEATURE]}`);
    }
    result.recovery.finalState = { revision: state.revision, dsh: state.dsh };
    result.recovery.status = flagsEqual(state.dsh.effective, initial.effective) && flagsEqual(state.dsh.draft, initial.draft) ? 'restored' : 'mismatch';
  } catch (error) {
    result.recovery.error = String(error?.message ?? error);
    result.recovery.status = 'failed';
  }
}

try {
  browser = await chromium.launch({ headless: true });
  context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  pageA = await context.newPage();
  pageA.on('pageerror', (error) => { (result.pageErrors.pageA ??= []).push(String(error)); });
  await loginAndWorkbench(pageA);
  step('pageA-ready', { identity: await readPageIdentity(pageA) });

  initialState = await getState(pageA);
  const initialRuntime = await getRuntime(pageA);
  result.snapshots.initial = { state: initialState.state, runtime: initialRuntime };
  initial = {
    revision: initialState.state.revision,
    version: initialState.state.dsh.version,
    effective: { ...initialState.state.dsh.effective },
    draft: { ...initialState.state.dsh.draft },
  };
  const draftDiff = flagDiff(initial.draft, initial.effective);
  result.assertions.initialDraftDiff = draftDiff;
  result.assertions.initialOnlyMcpDraftDiff = draftDiff.length === 1 && draftDiff[0] === FEATURE;
  result.assertions.initialEffectiveMcp = initial.effective[FEATURE];
  result.assertions.initialDraftMcp = initial.draft[FEATURE];
  step('initial-state', { revision: initial.revision, dshVersion: initial.version, effective: initial.effective, draft: initial.draft, draftDiff, runtime: { status: initialRuntime.status, appliedVersion: initialRuntime.appliedVersion, publishedVersion: initialRuntime.publishedVersion, mcp: initialRuntime.flags?.[FEATURE] } });
  if (!result.assertions.initialOnlyMcpDraftDiff) fail(`initial draft/effective diff is not only ${FEATURE}: ${draftDiff.join(',')}`);
  if (initial.effective[FEATURE] !== false) fail(`expected initial effective ${FEATURE}=false, got ${initial.effective[FEATURE]}`);

  // Existing page A reads the UI once before the publish, then returns home so its
  // future state cannot be dismissed as "the open tab merely refreshed".
  await openSharedDsh(pageA);
  const beforeUi = await readDshUi(pageA);
  result.snapshots.pageABefore = beforeUi;
  await screenshot(pageA, 'page-a-before-publish.png');
  step('pageA-before-ui', { mcp: beforeUi.mcp, runtimePanel: beforeUi.runtimePanel });
  if (!beforeUi.mcp) fail('MCP row missing from page A before publish');
  await goHome(pageA);
  await pageA.evaluate(() => {
    window.__b6Marker = { token: crypto.randomUUID(), at: Date.now(), href: location.href };
  });
  pageA.on('framenavigated', (frame) => {
    if (frame === pageA.mainFrame()) navAfterPublish.push({ at: now(), url: frame.url() });
  });
  const pageABefore = await readPageIdentity(pageA);
  result.snapshots.pageABeforeIdentity = pageABefore;
  step('pageA-marker-set', pageABefore);

  // Publish ONLY mcp: the initial draft already equals effective for the other ten flags.
  let snapshot = await getState(pageA);
  snapshot = await command(pageA, 'dsh-save', { id: FEATURE, enabled: true }, snapshot.state.revision);
  const afterSave = snapshot;
  result.snapshots.afterSave = afterSave.state.dsh;
  step('dsh-save-mcp-true', { revision: afterSave.state.revision, dsh: afterSave.state.dsh });
  if (afterSave.state.dsh.draft[FEATURE] !== true) fail('dsh-save did not set draft mcp=true');
  if (afterSave.state.dsh.effective[FEATURE] !== false) fail('dsh-save unexpectedly changed effective mcp');

  snapshot = await command(pageA, 'dsh-publish', {}, afterSave.state.revision);
  publishVersion = snapshot.state.dsh.version;
  const published = snapshot.state;
  result.snapshots.published = { revision: published.revision, dsh: published.dsh };
  const effectiveDiff = flagDiff(published.dsh.effective, initial.effective);
  result.assertions.publishedEffectiveDiff = effectiveDiff;
  result.assertions.publishedOnlyMcpEffectiveDiff = effectiveDiff.length === 1 && effectiveDiff[0] === FEATURE;
  step('dsh-publish-mcp-true', { revision: published.revision, dshVersion: publishVersion, effectiveDiff, effective: published.dsh.effective });
  if (!result.assertions.publishedOnlyMcpEffectiveDiff) fail(`publish changed flags beyond ${FEATURE}: ${effectiveDiff.join(',')}`);

  const appliedOn = await waitRuntime(pageA, publishVersion, true);
  result.snapshots.runtimeAfterPublish = appliedOn.runtime;
  result.snapshots.runtimeAfterPublishSamples = appliedOn.samples;
  step('runtime-applied-mcp-true', { version: publishVersion, status: appliedOn.runtime.status, appliedVersion: appliedOn.runtime.appliedVersion, publishedVersion: appliedOn.runtime.publishedVersion, mcp: appliedOn.runtime.flags?.[FEATURE] });
  if (appliedOn.runtime.appliedVersion !== publishVersion || appliedOn.runtime.flags?.[FEATURE] !== true) fail('runtime readback after publish is not mcp=true');

  const pageAAfter = await readPageIdentity(pageA);
  result.snapshots.pageAAfterIdentity = pageAAfter;
  result.assertions.pageANoReload = pageAAfter.token === pageABefore.token
    && pageAAfter.markerAt === pageABefore.markerAt
    && pageAAfter.timeOrigin === pageABefore.timeOrigin
    && pageAAfter.url === pageABefore.url
    && pageAAfter.navEntries === pageABefore.navEntries
    && navAfterPublish.length === 0;
  await screenshot(pageA, 'page-a-after-publish.png');
  step('pageA-after-publish', { identity: pageAAfter, navigations: navAfterPublish.length, noReload: result.assertions.pageANoReload });
  if (!result.assertions.pageANoReload) fail('existing page A was reloaded/navigated during publish');

  pageB = await newWorkbenchPage(context);
  pageB.on('pageerror', (error) => { (result.pageErrors.pageB ??= []).push(String(error)); });
  const pageBIdentity = await readPageIdentity(pageB);
  const stateB = await getState(pageB);
  const runtimeB = await getRuntime(pageB);
  result.snapshots.pageB = { identity: pageBIdentity, state: stateB.state, runtime: runtimeB };
  await openSharedDsh(pageB);
  const uiB = await readDshUi(pageB);
  result.snapshots.pageBUi = uiB;
  await screenshot(pageB, 'page-b-new-session-mcp-on.png');
  result.assertions.newPageLoadedAfterPublish = pageBIdentity.timeOrigin > pageABefore.timeOrigin
    && pageBIdentity.timeOrigin >= Date.parse(appliedOn.runtime.appliedAt ?? appliedOn.runtime.checkedAt ?? new Date().toISOString()) - 1000;
  result.assertions.newPageStateVersion = stateB.state.dsh.version === publishVersion;
  result.assertions.newPageEffectiveMcp = stateB.state.dsh.effective[FEATURE] === true;
  result.assertions.newPageRuntimeApplied = runtimeB.status === 'applied' && runtimeB.appliedVersion === publishVersion && runtimeB.flags?.[FEATURE] === true;
  result.assertions.newPageUiMcp = Boolean(uiB.mcp) && uiB.mcp.cells[2] === '允许' && uiB.mcp.cells[3] === '允许';
  step('pageB-new-session', { identity: pageBIdentity, stateVersion: stateB.state.dsh.version, effectiveMcp: stateB.state.dsh.effective[FEATURE], runtime: { status: runtimeB.status, appliedVersion: runtimeB.appliedVersion, mcp: runtimeB.flags?.[FEATURE] }, uiMcp: uiB.mcp });
  if (!result.assertions.newPageStateVersion || !result.assertions.newPageEffectiveMcp || !result.assertions.newPageRuntimeApplied || !result.assertions.newPageUiMcp) fail('new page B did not read the published mcp=true value');

  // Rollback to the original effective value.
  snapshot = await getState(pageB);
  snapshot = await command(pageB, 'dsh-save', { id: FEATURE, enabled: false }, snapshot.state.revision);
  result.snapshots.afterRollbackSave = snapshot.state.dsh;
  snapshot = await command(pageB, 'dsh-publish', {}, snapshot.state.revision);
  rollbackVersion = snapshot.state.dsh.version;
  result.snapshots.rollbackPublished = { revision: snapshot.state.revision, dsh: snapshot.state.dsh };
  const rollbackDiff = flagDiff(snapshot.state.dsh.effective, initial.effective);
  result.assertions.rollbackEffectiveDiff = rollbackDiff;
  step('dsh-publish-mcp-false', { revision: snapshot.state.revision, dshVersion: rollbackVersion, effectiveDiff: rollbackDiff });
  if (rollbackDiff.length !== 0) fail(`rollback effective differs from initial: ${rollbackDiff.join(',')}`);
  const appliedOff = await waitRuntime(pageB, rollbackVersion, false);
  result.snapshots.runtimeAfterRollback = appliedOff.runtime;
  result.snapshots.runtimeAfterRollbackSamples = appliedOff.samples;
  step('runtime-applied-mcp-false', { version: rollbackVersion, status: appliedOff.runtime.status, appliedVersion: appliedOff.runtime.appliedVersion, mcp: appliedOff.runtime.flags?.[FEATURE] });

  pageC = await newWorkbenchPage(context);
  pageC.on('pageerror', (error) => { (result.pageErrors.pageC ??= []).push(String(error)); });
  const pageCIdentity = await readPageIdentity(pageC);
  const stateC = await getState(pageC);
  const runtimeC = await getRuntime(pageC);
  await openSharedDsh(pageC);
  const uiC = await readDshUi(pageC);
  result.snapshots.pageC = { identity: pageCIdentity, state: stateC.state, runtime: runtimeC };
  result.snapshots.pageCUi = uiC;
  await screenshot(pageC, 'page-c-new-session-rollback.png');
  result.assertions.rollbackPageStateVersion = stateC.state.dsh.version === rollbackVersion;
  result.assertions.rollbackPageEffectiveMcp = stateC.state.dsh.effective[FEATURE] === false;
  result.assertions.rollbackPageRuntimeApplied = runtimeC.status === 'applied' && runtimeC.appliedVersion === rollbackVersion && runtimeC.flags?.[FEATURE] === false;
  result.assertions.rollbackPageUiMcp = Boolean(uiC.mcp) && uiC.mcp.cells[2] === '禁用' && uiC.mcp.cells[3] === '禁用';
  result.assertions.newPageCLoadedAfterRollback = pageCIdentity.timeOrigin > pageBIdentity.timeOrigin;
  step('pageC-new-session-rollback', { identity: pageCIdentity, stateVersion: stateC.state.dsh.version, effectiveMcp: stateC.state.dsh.effective[FEATURE], runtime: { status: runtimeC.status, appliedVersion: runtimeC.appliedVersion, mcp: runtimeC.flags?.[FEATURE] }, uiMcp: uiC.mcp });
  if (!result.assertions.rollbackPageStateVersion || !result.assertions.rollbackPageEffectiveMcp || !result.assertions.rollbackPageRuntimeApplied || !result.assertions.rollbackPageUiMcp) fail('new page C did not read the rolled-back mcp=false value');

  // Restore the exact initial draft (mcp=true was already drafted before this probe).
  snapshot = await getState(pageC);
  snapshot = await command(pageC, 'dsh-save', { id: FEATURE, enabled: initial.draft[FEATURE] }, snapshot.state.revision);
  const finalState = snapshot.state;
  result.snapshots.final = { revision: finalState.revision, dsh: finalState.dsh, runtime: await getRuntime(pageC) };
  result.assertions.finalEffectiveMatchesInitial = flagsEqual(finalState.dsh.effective, initial.effective);
  result.assertions.finalDraftMatchesInitial = flagsEqual(finalState.dsh.draft, initial.draft);
  result.assertions.finalVersionIncrement = finalState.dsh.version - initial.version;
  result.assertions.finalVersionIncrementExpected = result.assertions.finalVersionIncrement === 2;
  step('final-state-restored', { revision: finalState.revision, dshVersion: finalState.dsh.version, effective: finalState.dsh.effective, draft: finalState.dsh.draft, finalEffectiveMatchesInitial: result.assertions.finalEffectiveMatchesInitial, finalDraftMatchesInitial: result.assertions.finalDraftMatchesInitial });
  if (!result.assertions.finalEffectiveMatchesInitial || !result.assertions.finalDraftMatchesInitial) fail('final shared state does not match initial draft/effective');

  const critical = [
    'initialOnlyMcpDraftDiff', 'publishedOnlyMcpEffectiveDiff', 'pageANoReload', 'newPageStateVersion',
    'newPageEffectiveMcp', 'newPageRuntimeApplied', 'newPageUiMcp', 'rollbackPageStateVersion',
    'rollbackPageEffectiveMcp', 'rollbackPageRuntimeApplied', 'rollbackPageUiMcp',
    'finalEffectiveMatchesInitial', 'finalDraftMatchesInitial', 'finalVersionIncrementExpected',
  ];
  result.status = critical.every((key) => result.assertions[key] === true) && result.errors.length === 0 ? 'PASS' : 'PARTIAL';
  result.versionSequence = {
    sharedRevision: [initial.revision, initialState.revision, publishVersion === null ? null : result.snapshots.published?.revision, result.snapshots.rollbackPublished?.revision, result.snapshots.final?.revision],
    dshVersion: [initial.version, publishVersion, rollbackVersion, result.snapshots.final?.dsh?.version],
    appliedVersions: [result.snapshots.runtimeAfterPublish?.appliedVersion, result.snapshots.runtimeAfterRollback?.appliedVersion],
  };
} catch (error) {
  result.errors.push(String(error?.stack ?? error));
  step('error', { message: String(error?.message ?? error) });
  result.status = 'PARTIAL';
} finally {
  await recover().catch((error) => { result.recovery.error = String(error?.message ?? error); result.recovery.status = 'failed'; });
  result.finishedAt = now();
  result.recovery.finalVerification = result.recovery.finalState
    ? { effectiveMatchesInitial: flagsEqual(result.recovery.finalState.dsh.effective, initial?.effective), draftMatchesInitial: flagsEqual(result.recovery.finalState.dsh.draft, initial?.draft) }
    : null;
  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(result, null, 2));
  await browser?.close().catch(() => {});
}
console.log(JSON.stringify({ status: result.status, versionSequence: result.versionSequence, assertions: result.assertions, recovery: result.recovery, errors: result.errors, outDir }, null, 2));
if (result.status !== 'PASS') process.exitCode = 2;
