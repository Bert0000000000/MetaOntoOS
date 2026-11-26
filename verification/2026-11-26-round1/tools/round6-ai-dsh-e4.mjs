// Round6 E4 probe: after the DSH 0.2.3 upgrade, verify native theme, plugin registry,
// settings and workspace-picker capabilities are intact through the personal runtime
// gateway. Read-only: no settings/plugins are mutated.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'verification/2026-11-26-round1/acceptance/round6-probes/ai-dsh');
fs.mkdirSync(outDir, { recursive: true });
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error)));
await page.goto('http://127.0.0.1:3103/login', { waitUntil: 'networkidle', timeout: 30000 });
await page.getByLabel('工作邮箱').fill(account.email);
await page.getByLabel('密码').fill(account.password);
await page.getByRole('button', { name: '登录并进入工作台' }).click();
await page.waitForURL('**/workbench', { timeout: 30000 });
// The plugin surface renders a "Loading plugins..." splash for a few seconds; wait for
// the real workbench navigation before asserting capabilities or taking screenshots.
await page.waitForFunction(() => {
  const text = document.body?.innerText ?? '';
  return text.includes('新会话') && text.includes('数据中心') && !text.includes('Loading plugins');
}, { timeout: 120000 });
await page.waitForTimeout(1000);

const rpc = async (method, args) => page.evaluate(async ({ method, args }) => {
  const response = await fetch(`/api/${method}`, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: `round6-e4-${method.replaceAll('/', '-')}`, method, payload: { args } }),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: response.status, json, text: text.slice(0, 2000) };
}, { method, args });

const themeSnapshot = () => page.evaluate(() => {
  const style = getComputedStyle(document.body);
  return {
    darkAttribute: document.body.hasAttribute('data-ds-dark-theme'),
    colorScheme: style.colorScheme,
    shell: style.getPropertyValue('--moo-color-shell').trim(),
    text: style.getPropertyValue('--moo-color-text').trim(),
    canvas: style.getPropertyValue('--moo-color-canvas').trim(),
  };
});

const out = { probedAt: new Date().toISOString(), page: {}, runtime: {}, theme: {}, settings: {}, plugins: {}, workspacePicker: {}, pageErrors };

out.page = await page.evaluate(() => ({
  url: location.href,
  title: document.title,
  bodyChildren: document.body.children.length,
  bodyClass: document.body.className.slice(0, 300),
  textHead: document.body.innerText.slice(0, 400),
  hasWorkbenchRoot: Boolean(document.querySelector('[class*="moo-home"], [class*="mp-"], [data-ds-theme]')),
}));
out.theme.initial = await themeSnapshot();

const describe = await rpc('settings/describe', {});
const namespaces = describe.json?.result?.value?.namespaces ?? [];
const themeNamespace = namespaces.find((item) => item.ns === 'ui-theme');
const sandboxNamespace = namespaces.find((item) => item.ns === 'sandbox-policy');
const settingsSummary = {
  status: describe.status,
  namespaceCount: namespaces.length,
  namespaces: namespaces.map((item) => item.ns),
  theme: themeNamespace ? { value: themeNamespace.value, user: themeNamespace.user ?? null } : null,
  sandboxPolicy: sandboxNamespace ? { value: sandboxNamespace.value, user: sandboxNamespace.user ?? null } : null,
};
out.settings = settingsSummary;

// Emulate the OS preference if the user has not pinned a theme; otherwise assert the
// pinned preference still wins over OS media. Either path proves the native theme service.
const preference = themeNamespace?.user?.preference ?? themeNamespace?.value?.preference ?? 'system';
out.theme.preference = preference;
if (preference === 'system') {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction(() => document.body.hasAttribute('data-ds-dark-theme'), { timeout: 15000 });
  out.theme.dark = await themeSnapshot();
  await page.screenshot({ path: path.join(outDir, 'e4-workbench-dark.png') });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction(() => !document.body.hasAttribute('data-ds-dark-theme'), { timeout: 15000 });
  out.theme.light = await themeSnapshot();
  await page.screenshot({ path: path.join(outDir, 'e4-workbench-light.png') });
  out.theme.toggleVerified = out.theme.dark.darkAttribute === true && out.theme.light.darkAttribute === false;
} else {
  const expectedDark = preference === 'dark';
  out.theme.pinned = await themeSnapshot();
  await page.emulateMedia({ colorScheme: expectedDark ? 'light' : 'dark' });
  await page.waitForTimeout(1500);
  out.theme.afterOppositeMedia = await themeSnapshot();
  out.theme.toggleVerified = out.theme.pinned.darkAttribute === expectedDark && out.theme.afterOppositeMedia.darkAttribute === expectedDark;
}

const pluginsResponse = await rpc('pluginManager/listPlugins', {});
const pluginEntries = Array.isArray(pluginsResponse.json?.result?.value) ? pluginsResponse.json.result.value : [];
out.plugins = {
  listStatus: pluginsResponse.status,
  count: pluginEntries.length,
  enabledCount: pluginEntries.filter((entry) => entry.enabled === true).length,
  entries: pluginEntries.map((entry) => ({
    entryId: entry.entryId ?? entry.id ?? null,
    enabled: entry.enabled ?? null,
    source: entry.source ?? null,
    type: entry.type ?? null,
  })),
};
const bundlesResponse = await rpc('pluginManager/listBundles', {});
const bundleEntries = Array.isArray(bundlesResponse.json?.result?.value) ? bundlesResponse.json.result.value : [];
out.plugins.bundles = {
  status: bundlesResponse.status,
  count: bundleEntries.length,
  names: bundleEntries.map((entry) => entry.name ?? entry.id ?? null),
};

const picker = await rpc('directoryPicker/list', {});
const pickerValue = picker.json?.result?.value ?? null;
out.workspacePicker = {
  status: picker.status,
  path: pickerValue?.path ?? null,
  entryCount: Array.isArray(pickerValue?.entries) ? pickerValue.entries.length : null,
  entries: (pickerValue?.entries ?? []).slice(0, 20).map((entry) => entry.name ?? entry.path),
  defaultsToSandboxWorkspace: pickerValue?.path === '/workspace',
};

const runtime = await page.evaluate(async () => {
  const response = await fetch('/metaontoos-platform/personal-runtime', { credentials: 'same-origin', cache: 'no-store' });
  return { status: response.status, body: await response.json().catch(() => null) };
});
out.runtime = runtime;

out.verdict = {
  workbenchLoaded: out.page.textHead.includes('新会话') && out.page.textHead.includes('数据中心') && pageErrors.length === 0,
  themeServiceWorks: out.theme.toggleVerified === true,
  pluginServiceWorks: out.plugins.listStatus === 200 && out.plugins.count > 0,
  bundleServiceWorks: out.plugins.bundles.status === 200 && out.plugins.bundles.count > 0,
  nativeSettingsWorks: out.settings.status === 200 && out.settings.namespaceCount > 0,
  // The sandbox-policy namespace is not exposed through settings/describe; containment is
  // evidenced separately by docker-inspect.json plus in-container exec (uid/read-only/etc.).
  sandboxPolicyExposedInSettings: Boolean(out.settings.sandboxPolicy),
  workspacePickerConfined: out.workspacePicker.defaultsToSandboxWorkspace === true,
  personalRuntimeReady: out.runtime.status === 200 && out.runtime.body?.status === 'ready',
  noPageErrors: pageErrors.length === 0,
};
out.verdict.e4Overall = out.verdict.workbenchLoaded && out.verdict.themeServiceWorks
  && out.verdict.pluginServiceWorks && out.verdict.bundleServiceWorks
  && out.verdict.nativeSettingsWorks && out.verdict.workspacePickerConfined
  && out.verdict.personalRuntimeReady && out.verdict.noPageErrors;

fs.writeFileSync(path.join(outDir, 'e4-result.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify({
  verdict: out.verdict,
  page: out.page,
  runtime: out.runtime,
  theme: {
    preference: out.theme.preference,
    initialAttr: out.theme.initial.darkAttribute,
    dark: out.theme.dark ?? null,
    light: out.theme.light ?? null,
  },
  settings: { status: out.settings.status, namespaceCount: out.settings.namespaceCount, namespaces: out.settings.namespaces, sandboxPolicy: out.settings.sandboxPolicy, theme: out.settings.theme },
  plugins: { listStatus: out.plugins.listStatus, count: out.plugins.count, enabledCount: out.plugins.enabledCount, bundleCount: out.plugins.bundles.count, bundleNames: out.plugins.bundles.names },
  workspacePicker: out.workspacePicker,
  pageErrors,
}, null, 2));
await browser.close();
if (!out.verdict.e4Overall) process.exitCode = 2;
