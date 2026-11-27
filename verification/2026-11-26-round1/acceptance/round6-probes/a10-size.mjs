import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const {chromium} = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const browser = await chromium.launch({headless: true});
const page = await browser.newPage();
try {
  await page.goto('http://127.0.0.1:3103/login', {waitUntil: 'networkidle', timeout: 30000});
  await page.locator('input[type=email]').fill(account.email);
  await page.locator('input[type=password]').fill(account.password);
  await page.getByRole('button', {name: '登录并进入工作台'}).click();
  await page.waitForURL('**/workbench', {timeout: 30000, waitUntil: 'commit'});
  await page.waitForTimeout(1500);

  const call = async (prefix, method, pathname, body) => page.evaluate(async ({prefix, method, pathname, body}) => {
    const response = await fetch(`/metaontoos-platform/${prefix}${pathname}`, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : {'content-type': 'application/json'},
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { /* keep raw */ }
    return {status: response.status, body: parsed ?? text};
  }, {prefix, method, pathname, body});

  const versions = ['22', '23.1', '23.2', 'auto-23', 'snapshot-4', 'snapshot-5'];
  const results = [];
  for (const version of versions) {
    const read = await call('ontology-kernel-api', 'GET', `/models/local-ontology/versions/${encodeURIComponent(version)}`);
    const body = read.body;
    const definition = body?.definition ?? body?.model?.definition ?? body?.model ?? null;
    let compactBytes = null;
    if (definition && typeof definition === 'object') compactBytes = Buffer.byteLength(JSON.stringify(definition), 'utf8');
    let impact = null;
    if (definition) {
      const response = await call('data-api', 'POST', '/impact/model', {modelId: 'local-ontology', version, candidateDefinition: definition});
      impact = {status: response.status, code: response.body?.code ?? null, message: response.body?.message ?? null};
    }
    results.push({version, readStatus: read.status, bodyKeys: body && typeof body === 'object' ? Object.keys(body) : null, compactBytes, impact});
  }
  const out = {probedAt: new Date().toISOString(), runtime: '770f9105', versions: results};
  fs.writeFileSync(path.join(here, 'a10-size.json'), JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out, null, 2));
} finally {
  await browser.close();
}
