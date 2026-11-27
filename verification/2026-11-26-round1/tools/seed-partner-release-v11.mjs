import fs from 'node:fs';
import path from 'node:path';

const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'acceptance', 'app-slice');
fs.mkdirSync(out, { recursive: true });
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const result = { startedAt: new Date().toISOString(), steps: [] };
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const probe = async (pathname, init = {}) => page.evaluate(async ({ url, requestInit }) => {
  const response = await fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json', ...(requestInit.body ? { 'content-type': 'application/json' } : {}) }, ...requestInit });
  const text = await response.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: response.status, text, json };
}, { url: pathname, requestInit: init });
const step = (name, data) => { result.steps.push({ name, ...data }); console.log(name, JSON.stringify(data).slice(0, 900)); };

function buildDraft(active) {
  const draft = structuredClone(active);
  const action = draft.sections.source.working.actions.find((item) => item.id === 'maintain-partner');
  action.description = '验收演示专用：经授权维护业务伙伴状态；不改变产品动作语义。';
  return draft;
}
function buildSnapshot(definition) {
  const working = definition.sections.source.working;
  const object = working.objects.find((item) => item.id === 'partner');
  const pick = (key) => (working[key] ?? []).filter((item) => item.objectId === 'partner');
  const sources = structuredClone(definition.sections.source.sources ?? []);
  const renames = { 'source-a': '业务伙伴示例 A', 'source-b': '业务伙伴示例 B', platform: '平台内业务伙伴示例' };
  for (const source of sources) {
    if (!renames[source.id]) continue;
    const entity = (source.entities ?? []).find((item) => item.id === 'partner');
    if (entity?.records?.[0]) entity.records[0].name = renames[source.id];
  }
  return {
    objectType: object, relationTypes: [],
    objects: [object], relations: [], actions: pick('actions'), flows: pick('flows'), bindings: pick('bindings'),
    rules: pick('rules'), identityRules: pick('identityRules'), valueRules: pick('valueRules'), measures: pick('measures'),
    sources, semantics: structuredClone(definition.sections.source.semantics ?? { items: [] }), references: [],
  };
}

try {
  const login = await page.goto('http://127.0.0.1:3103/login', { waitUntil: 'networkidle', timeout: 30000 });
  if (login?.status() !== 200) throw new Error(`login ${login?.status()}`);
  await page.getByLabel('工作邮箱').fill(account.email);
  await page.getByLabel('密码').fill(account.password);
  await page.getByRole('button', { name: '登录并进入工作台' }).click();
  await page.waitForURL('**/workbench', { timeout: 30000 });

  const activeResponse = await probe('/metaontoos-platform/ontology-kernel-api/models/active');
  if (activeResponse.status !== 200 || !activeResponse.json?.definition) throw new Error(`active ${activeResponse.status} ${activeResponse.text.slice(0, 300)}`);
  const active = activeResponse.json;
  const draftResponse = await probe('/metaontoos-platform/ontology-kernel-api/models/local-ontology/versions/23.2');
  if (draftResponse.status !== 200 || !draftResponse.json?.definition) throw new Error(`draft 23.2 ${draftResponse.status} ${draftResponse.text.slice(0, 300)}`);
  step('active', { revision: active.revision, version: active.definition.version, releases: active.definition.sections?.releases?.length ?? 0 });
  step('draft-base', { revision: draftResponse.json.revision, version: draftResponse.json.definition.version });
  const draft = buildDraft(draftResponse.json.definition);
  const snapshot = buildSnapshot(draft);
  step('plan', { version: draft.version, draftBytes: Buffer.byteLength(JSON.stringify(draft)), snapshotBytes: Buffer.byteLength(JSON.stringify(snapshot)) });

  const save = await probe('/metaontoos-platform/ontology-kernel-api/commands', { method: 'POST', body: JSON.stringify({ operationId: 'seed-partner-23.2-v2', expectedRevision: draftResponse.json.revision, kind: 'saveModel', payload: draft }) });
  step('saveModel', { status: save.status, body: save.text.slice(0, 700) });
  if (save.status !== 200) throw new Error(`saveModel ${save.status} ${save.text.slice(0, 700)}`);
  const publication = await probe('/metaontoos-platform/ontology-kernel-api/commands', {
    method: 'POST',
    body: JSON.stringify({
      operationId: 'seed-partner-release-1.1-v1', expectedRevision: active.revision, kind: 'publishObjectRelease',
      payload: { modelId: 'local-ontology', objectId: 'partner', version: '1.1', source: { modelId: 'local-ontology', version: '23.2', revision: save.json.receipt.revision }, release: { objectId: 'partner', objectName: '业务伙伴', objectKey: 'partner', version: '1.1', note: 'Acceptance demo: unique partner identities in the frozen release snapshot; not product code.', scope: 'acceptance', publication: 'formal', snapshot } },
    }),
  });
  step('publish', { status: publication.status, body: publication.text.slice(0, 900) });
  if (publication.status !== 200) throw new Error(`publish ${publication.status} ${publication.text.slice(0, 900)}`);

  const selection = { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' };
  const capability = await probe('/metaontoos-platform/application-api/capability', { method: 'POST', body: JSON.stringify(selection) });
  step('capability', { status: capability.status, body: capability.text.slice(0, 1200) });
  const proposal = await probe('/metaontoos-platform/application-api/proposals', { method: 'POST', body: JSON.stringify({ ...selection, filters: [], parameters: {}, idempotencyKey: 'seed-partner-acceptance-11' }) });
  step('proposal', { status: proposal.status, body: proposal.text.slice(0, 1200) });
  fs.writeFileSync(path.join(out, 'v11-probe.json'), JSON.stringify(result, null, 2));
} catch (error) {
  step('uncaught', { message: String(error?.stack ?? error) });
}
result.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(out, 'v11-result.json'), JSON.stringify(result, null, 2));
await browser.close();
console.log(`evidence=${path.join(out, 'v11-result.json')}`);
