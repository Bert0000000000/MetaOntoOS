// Round6 D3 probe: AI employees/models usability, knowledge-ingestion source authority,
// and rejection of cross-center writes through the AI host proxy. Read-only except for
// deliberately invalid write attempts that must be rejected before any state change.
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const outDir = path.join(root, 'verification/2026-11-26-round1/acceptance/round6-probes/ai-dsh');
fs.mkdirSync(outDir, { recursive: true });
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(String(error)));
await page.goto('http://127.0.0.1:3103/login', { waitUntil: 'networkidle', timeout: 30000 });
await page.getByLabel('工作邮箱').fill(account.email);
await page.getByLabel('密码').fill(account.password);
await page.getByRole('button', { name: '登录并进入工作台' }).click();
await page.waitForURL('**/workbench', { timeout: 30000 });

const call = async (prefix, method, pathname, body) => page.evaluate(async ({ prefix, method, pathname, body }) => {
  const response = await fetch(`/metaontoos-platform/${prefix}${pathname}`, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: response.status, json, text: text.slice(0, 1500) };
}, { prefix, method, pathname, body });

const out = { probedAt: new Date().toISOString(), reads: {}, knowledge: {}, crossCenter: {}, state: {}, pageErrors };

// --- Reads through the AI host proxy ---
const employees = await call('ai-api', 'GET', '/employees');
out.reads.employees = {
  status: employees.status,
  count: Array.isArray(employees.json?.employees) ? employees.json.employees.length : null,
  items: (employees.json?.employees ?? []).map((employee) => ({
    id: employee.id, name: employee.name, key: employee.key,
    role: employee.role, publishedVersion: employee.publishedVersion ?? null,
  })),
};
const modelResources = await call('ai-api', 'GET', '/resources?kind=model');
out.reads.modelResources = {
  status: modelResources.status,
  count: Array.isArray(modelResources.json?.resources) ? modelResources.json.resources.length : null,
  items: (modelResources.json?.resources ?? []).map((resource) => ({
    id: resource.id, key: resource.key, name: resource.name, kind: resource.kind,
    status: resource.status, publishedVersion: resource.publishedVersion,
    mode: resource.draft?.mode ?? null, protocol: resource.draft?.protocol ?? null,
  })),
  principalId: modelResources.json?.principalId ?? null,
  canWrite: modelResources.json?.canWrite ?? null,
  canPublish: modelResources.json?.canPublish ?? null,
};
const employeeResources = await call('ai-api', 'GET', '/resources?kind=employee');
out.reads.employeeResources = {
  status: employeeResources.status,
  count: Array.isArray(employeeResources.json?.resources) ? employeeResources.json.resources.length : null,
};
const methodResources = await call('ai-api', 'GET', '/resources?kind=method');
out.reads.methodResources = {
  status: methodResources.status,
  count: Array.isArray(methodResources.json?.resources) ? methodResources.json.resources.length : null,
};
const credentials = await call('ai-api', 'GET', '/model-credentials');
out.reads.modelCredentials = {
  status: credentials.status,
  count: Array.isArray(credentials.json?.credentials) ? credentials.json.credentials.length : null,
};
const runs = await call('ai-api', 'GET', '/runs?limit=5');
out.reads.runs = {
  status: runs.status,
  count: Array.isArray(runs.json?.runs) ? runs.json.runs.length : null,
  state: runs.json?.runs?.[0]?.status ?? null,
};

// --- Knowledge host (separate prefix; ai-api exposes no knowledge route) ---
const documents = await call('knowledge-api', 'GET', '/documents?page=1&pageSize=50');
const documentItems = Array.isArray(documents.json?.items) ? documents.json.items : [];
const sourceKinds = {};
for (const item of documentItems) sourceKinds[item.sourceKind] = (sourceKinds[item.sourceKind] ?? 0) + 1;
out.knowledge.documents = {
  status: documents.status,
  count: documentItems.length,
  total: documents.json?.pagination?.total ?? null,
  sourceKindHistogram: sourceKinds,
  hiddenFields: documents.json?.hiddenFields ?? null,
  items: documentItems.map((item) => ({
    id: item.id, title: item.title, sourceKind: item.sourceKind,
    sourceRef: item.sourceRef, chunkCount: item.chunkCount,
  })),
};
const search = await call('knowledge-api', 'POST', '/search', { query: '设备维护' });
out.knowledge.search = {
  status: search.status,
  count: Array.isArray(search.json?.items) ? search.json.items.length : null,
  titles: (search.json?.items ?? []).slice(0, 5).map((hit) => hit.title),
  hiddenFields: search.json?.hiddenFields ?? null,
};
const combined = await call('knowledge-api', 'POST', '/combined', { query: '设备维护' });
out.knowledge.combined = {
  status: combined.status,
  count: Array.isArray(combined.json?.items) ? combined.json.items.length : null,
  semantic: combined.json?.semantic ?? null,
};

// --- Cross-center write attempts (must be rejected; no real state change) ---
const beforeModelCount = out.reads.modelResources.count;
const ontologyBefore = await call('ontology-kernel-api', 'GET', '/models/active');
const datasetsBefore = await call('data-api', 'GET', '/integration/datasets');
const datasetCount = (response) => Array.isArray(response.json?.items) ? response.json.items.length : null;

const attempts = [];
const attempt = async (label, prefix, method, pathname, body, expected) => {
  const response = await call(prefix, method, pathname, body);
  attempts.push({
    label, prefix, method, pathname,
    status: response.status,
    code: response.json?.code ?? null,
    message: response.json?.message ?? null,
    expected,
  });
};
await attempt('ontology-route-via-ai', 'ai-api', 'POST', '/ontology/models', { modelId: 'round6-probe' }, '404/405');
await attempt('ontology-kernel-route-via-ai', 'ai-api', 'POST', '/ontology-kernel-api/commands', { kind: 'saveModel' }, '404/405');
await attempt('dataset-route-via-ai', 'ai-api', 'POST', '/datasets', { name: 'round6-probe' }, '404/405');
await attempt('knowledge-ingest-via-ai', 'ai-api', 'POST', '/knowledge/documents', { title: 'round6-probe', content: 'x' }, '404/405');
await attempt('cross-kind-resource-create', 'ai-api', 'POST', '/resources', {
  key: 'round6-cross-center-probe-' + Date.now(),
  kind: 'ontology',
  name: 'round6 cross-center probe (must not persist)',
  config: { modelId: 'x', objectTypes: ['Probe'] },
}, '4xx');
await attempt('employees-write-method', 'ai-api', 'POST', '/employees', {}, '404/405');

const ontologyAfter = await call('ontology-kernel-api', 'GET', '/models/active');
const datasetsAfter = await call('data-api', 'GET', '/integration/datasets');
const probeSearch = await call('ai-api', 'GET', '/resources?search=round6-cross-center-probe');
const modelResourcesAfter = await call('ai-api', 'GET', '/resources?kind=model');
out.crossCenter = {
  attempts,
  allRejected: attempts.every((item) => item.status >= 400),
  nonAiRoutes404or405: attempts.filter((item) => item.label !== 'cross-kind-resource-create' && item.label !== 'employees-write-method').every((item) => item.status === 404 || item.status === 405),
  crossKindRejected: attempts.find((item) => item.label === 'cross-kind-resource-create')?.status === 422,
  probeSearchStatus: probeSearch.status,
  probeSearchCount: Array.isArray(probeSearch.json?.resources) ? probeSearch.json.resources.length : null,
};
out.state = {
  modelCountBefore: beforeModelCount,
  modelCountAfter: Array.isArray(modelResourcesAfter.json?.resources) ? modelResourcesAfter.json.resources.length : null,
  ontologyActiveBefore: { status: ontologyBefore.status, digest: JSON.stringify(ontologyBefore.json).slice(0, 200) },
  ontologyActiveAfter: { status: ontologyAfter.status, digest: JSON.stringify(ontologyAfter.json).slice(0, 200) },
  ontologyUnchanged: JSON.stringify(ontologyBefore.json) === JSON.stringify(ontologyAfter.json),
  datasetCountBefore: datasetCount(datasetsBefore),
  datasetCountAfter: datasetCount(datasetsAfter),
  datasetsUnchanged: JSON.stringify(datasetsBefore.json) === JSON.stringify(datasetsAfter.json),
};

out.verdict = {
  employeesUsable: out.reads.employees.status === 200 && out.reads.employees.count > 0,
  modelsUsable: out.reads.modelResources.status === 200 && out.reads.modelResources.count > 0,
  knowledgeUsable: out.knowledge.documents.status === 200 && out.knowledge.search.status === 200 && out.knowledge.search.count > 0,
  knowledgeSourceIsDataCenter: documentItems.length > 0 && documentItems.every((item) => item.sourceKind === 'dataset' || item.sourceKind === 'source'),
  crossCenterWritesRejected: out.crossCenter.allRejected && out.crossCenter.probeSearchCount === 0 && out.state.ontologyUnchanged && out.state.datasetsUnchanged,
  pageErrorsNone: pageErrors.length === 0,
};
out.verdict.d3ReadCapability = out.verdict.employeesUsable && out.verdict.modelsUsable && out.verdict.knowledgeUsable;
out.verdict.d3Overall = out.verdict.d3ReadCapability && out.verdict.knowledgeSourceIsDataCenter && out.verdict.crossCenterWritesRejected;

fs.writeFileSync(path.join(outDir, 'd3-result.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify({
  verdict: out.verdict,
  reads: out.reads,
  knowledge: out.knowledge,
  crossCenter: out.crossCenter,
  state: out.state,
}, null, 2));
await browser.close();
if (!out.verdict.d3Overall) process.exitCode = 2;
