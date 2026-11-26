// Acceptance probe: published data services must appear as downstream consumers in the
// asset-level and model-level impact reports. The probe publishes two temporary acceptance
// services (asset-backed and semantic-backed) and leaves them published for review.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const candidate = JSON.parse(fs.readFileSync(path.join(here, '../acceptance/app-slice/draft-23.2.json'), 'utf8'));
const {chromium} = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

const browser = await chromium.launch({headless: true});
const page = await browser.newPage();
try {
  await page.goto('http://127.0.0.1:3103/login', {waitUntil: 'networkidle', timeout: 30000});
  await page.getByLabel('工作邮箱').fill(account.email);
  await page.getByLabel('密码').fill(account.password);
  await page.getByRole('button', {name: '登录并进入工作台'}).click();
  await page.waitForURL('**/workbench', {timeout: 30000, waitUntil: 'commit'});
  await page.waitForTimeout(3000);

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

  const objects = await call('semantic-data-api', 'GET', '/objects?modelId=local-ontology&version=23.1&typeId=object-poc-material&pageSize=1');
  const first = objects.body?.items?.[0];
  const assetId = first?.source?.assetId;
  const datasetId = first?.source?.datasetId;
  if (objects.status !== 200 || !assetId) {
    throw new Error('semantic object source is unavailable: ' + JSON.stringify({status: objects.status, first}));
  }
  const semanticColumns = ['objectId', 'revision', ...Object.keys(first?.values ?? {})];
  const assetColumns = ['column-1', 'column-2'];

  const publish = async (name, definition) => {
    const existing = await call('data-api', 'GET', '/services');
    const previous = existing.body?.items?.find((item) => item.name === name);
    const created = previous ?? (await call('data-api', 'POST', '/services', {name, definition})).body;
    if (!created?.id) throw new Error('service creation failed: ' + JSON.stringify({name, created}));
    if (created.status !== 'published') {
      const result = await call('data-api', 'POST', `/services/${created.id}/publish`, {});
      if (result.status !== 200) throw new Error('service publish failed: ' + JSON.stringify({name, result}));
      return result.body;
    }
    return created;
  };

  const assetService = await publish('A10 资产影响验收服务', {
    source: {kind: 'asset', id: assetId},
    columns: assetColumns,
    maxRows: 10,
    description: '验收：用于 A10 资产级影响分析的数据服务，读取演示设备台账前两列。',
  });
  const semanticService = await publish('A10 语义影响验收服务', {
    source: {kind: 'semantic', id: 'local-ontology', modelVersion: '23.1', typeId: 'object-poc-material'},
    columns: semanticColumns,
    maxRows: 10,
    description: '验收：用于 A10 模型级影响分析的语义数据服务，读取 local-ontology@23.1 物料对象。',
  });

  const assetImpact = await call('data-api', 'GET', `/assets/${encodeURIComponent(assetId)}/impact`);
  const modelImpact = await call('data-api', 'POST', '/impact/model', {
    modelId: 'local-ontology', version: '23.2', candidateDefinition: candidate,
  });

  const assetConsumer = assetImpact.body?.consumers?.find((consumer) => consumer.kind === 'data-service' && consumer.id === assetService.id);
  const modelConsumer = modelImpact.body?.consumers?.dataServices?.find((consumer) => consumer.kind === 'data-service' && consumer.id === semanticService.id);
  const evidence = {
    probedAt: new Date().toISOString(),
    source: {assetId, datasetId, mappingRunId: first?.source?.mappingRunId},
    services: {
      asset: {id: assetService.id, name: assetService.name, status: assetService.status, source: assetService.definition?.source},
      semantic: {id: semanticService.id, name: semanticService.name, status: semanticService.status, source: semanticService.definition?.source},
    },
    assetImpact: {status: assetImpact.status, consumers: assetImpact.body?.consumers, warnings: assetImpact.body?.warnings},
    modelImpact: {status: modelImpact.status, model: modelImpact.body?.model, consumers: modelImpact.body?.consumers, warnings: modelImpact.body?.incomplete?.warnings},
    matched: {assetLevel: Boolean(assetConsumer), modelLevel: Boolean(modelConsumer)},
    verdict: assetImpact.status === 200 && modelImpact.status === 200 && Boolean(assetConsumer) && Boolean(modelConsumer)
      && /数据服务/.test(assetConsumer?.evidence ?? '') && /23\.1/.test(modelConsumer?.evidence ?? ''),
  };
  const out = path.join(here, '../acceptance/a10-impact');
  fs.mkdirSync(out, {recursive: true});
  fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify({verdict: evidence.verdict, assetStatus: assetImpact.status, modelStatus: modelImpact.status, assetService: assetConsumer?.id ?? null, modelService: modelConsumer?.id ?? null, serviceCount: assetImpact.body?.consumers?.filter((item) => item.kind === 'data-service').length ?? 0}, null, 2));
  if (!evidence.verdict) process.exitCode = 1;
} finally {
  await browser.close();
}
