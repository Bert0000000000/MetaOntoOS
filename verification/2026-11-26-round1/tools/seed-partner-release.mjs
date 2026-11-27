import fs from 'node:fs';
import path from 'node:path';

const { chromium } = await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'acceptance', 'app-slice');
fs.mkdirSync(out, { recursive: true });
const account = JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json', 'utf8'));
const apply = process.argv.includes('--apply');
const result = { startedAt: new Date().toISOString(), apply, steps: [], errors: [] };

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const probe = async (pathname, init = {}) => page.evaluate(async ({ url, requestInit }) => {
  const response = await fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json', ...(requestInit.body ? { 'content-type': 'application/json' } : {}) }, ...requestInit });
  const text = await response.text();
  let json; try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: response.status, text, json };
}, { url: pathname, requestInit: init });
const step = (name, data) => { result.steps.push({ name, ...data }); console.log(name, JSON.stringify(data).slice(0, 600)); };
const fail = (name, data) => { result.errors.push({ name, ...data }); console.error('FAIL', name, JSON.stringify(data).slice(0, 1200)); };

function buildDraft(active) {
  const draft = structuredClone(active.definition);
  draft.version = '23.2';
  const working = draft.sections.source.working;
  const action = working.actions.find((item) => item.id === 'maintain-partner' && item.objectId === 'partner');
  if (!action) throw new Error('maintain-partner not found');
  delete action.precondition;
  action.parameters = [];
  action.execution = {
    provider: 'platform-property-update', version: 1, resourceId: 'application',
    assignments: [{ propertyId: 'partner-status', value: 'active' }],
    preconditions: [], amount: { kind: 'nonmonetary' },
  };
  const flow = working.flows.find((item) => item.id === 'partner-maintenance' && item.objectId === 'partner');
  if (!flow) throw new Error('partner-maintenance not found');
  flow.steps = [
    { id: 'start', kind: 'start', name: '开始', nextIds: ['maintain'], actionId: '', condition: '', inputs: '', outputs: '' },
    { id: 'maintain', kind: 'action', name: '执行维护', nextIds: ['end'], actionId: 'maintain-partner', condition: '', inputs: '', outputs: '' },
    { id: 'end', kind: 'end', name: '结束', nextIds: [], actionId: '', condition: '', inputs: '', outputs: '' },
  ];
  flow.endCondition = '';
  flow.exceptionPath = '';
  const identity = working.identityRules.find((item) => item.id === 'identity-partner' && item.objectId === 'partner');
  if (!identity) throw new Error('identity-partner not found');
  identity.runtime = { kind: 'exact-tuple', version: 1 };
  return draft;
}

function buildReleaseSnapshot(definition, objectId) {
  const working = definition.sections.source.working;
  const object = working.objects.find((item) => item.id === objectId);
  if (!object) throw new Error('partner object missing');
  const pick = (key) => (working[key] ?? []).filter((item) => item.objectId === objectId || item.id === objectId);
  const snapshot = {
    objectType: object,
    relationTypes: (definition.relationTypes ?? []).filter((relation) => relation.fromId === objectId || relation.toId === objectId),
    objects: [object],
    relations: pick('relations'),
    actions: pick('actions'),
    flows: pick('flows'),
    bindings: pick('bindings'),
    rules: pick('rules'),
    identityRules: pick('identityRules'),
    valueRules: pick('valueRules'),
    measures: pick('measures'),
    sources: structuredClone(definition.sections.source.sources ?? []),
    semantics: structuredClone(definition.sections.source.semantics ?? { items: [] }),
    references: [],
  };
  return snapshot;
}

try {
  const login = await page.goto('http://127.0.0.1:3103/login', { waitUntil: 'networkidle', timeout: 30000 });
  if (login?.status() !== 200) throw new Error(`login status ${login?.status()}`);
  await page.getByLabel('工作邮箱').fill(account.email);
  await page.getByLabel('密码').fill(account.password);
  await page.getByRole('button', { name: '登录并进入工作台' }).click();
  await page.waitForURL('**/workbench', { timeout: 30000 });

  const activeResponse = await probe('/metaontoos-platform/ontology-kernel-api/models/local-ontology/versions/23.1');
  if (activeResponse.status !== 200 || !activeResponse.json?.definition) throw new Error(`active model ${activeResponse.status} ${activeResponse.text.slice(0, 300)}`);
  const active = activeResponse.json;
  step('active-model', { status: activeResponse.status, revision: active.revision, digest: active.digest, version: active.definition.version });
  const draft = buildDraft(active);
  const snapshot = buildReleaseSnapshot(draft, 'partner');
  step('draft-plan', { version: draft.version, bytes: Buffer.byteLength(JSON.stringify(draft)), snapshotBytes: Buffer.byteLength(JSON.stringify(snapshot)), partnerObjects: snapshot.objects.length, partnerBindings: snapshot.bindings.length });
  fs.writeFileSync(path.join(out, 'draft-23.2.json'), JSON.stringify(draft, null, 2));
  fs.writeFileSync(path.join(out, 'release-snapshot.json'), JSON.stringify(snapshot, null, 2));

  if (!apply) { step('dry-run', { ok: true }); throw Object.assign(new Error('dry-run complete'), { dry: true }); }

  const save = await probe('/metaontoos-platform/ontology-kernel-api/commands', {
    method: 'POST',
    body: JSON.stringify({ operationId: 'seed-partner-23.2-v1', expectedRevision: 0, kind: 'saveModel', payload: draft }),
  });
  step('saveModel', { status: save.status, body: save.text.slice(0, 800) });
  if (save.status !== 200) throw new Error(`saveModel failed ${save.status} ${save.text.slice(0, 800)}`);
  const draftRevision = save.json?.receipt?.revision;
  if (!Number.isSafeInteger(draftRevision)) throw new Error('draft revision missing');

  const publication = await probe('/metaontoos-platform/ontology-kernel-api/commands', {
    method: 'POST',
    body: JSON.stringify({
      operationId: 'seed-partner-release-1.0-v1', expectedRevision: active.revision, kind: 'publishObjectRelease',
      payload: {
        modelId: 'local-ontology', objectId: 'partner', version: '1.0',
        source: { modelId: 'local-ontology', version: '23.2', revision: draftRevision },
        release: { objectId: 'partner', objectName: '业务伙伴', objectKey: 'partner', version: '1.0', note: 'Acceptance demo: partner formal object release seeded through kernel commands; not a product feature.', scope: 'acceptance', publication: 'formal', snapshot },
      },
    }),
  });
  step('publishObjectRelease', { status: publication.status, body: publication.text.slice(0, 1200) });
  if (publication.status !== 200) throw new Error(`publishObjectRelease failed ${publication.status} ${publication.text.slice(0, 1200)}`);

  const after = await probe('/metaontoos-platform/ontology-kernel-api/models/local-ontology/versions/23.1');
  const activeNow = await probe('/metaontoos-platform/ontology-kernel-api/models/active');
  step('after-release', { status: after.status, oldStatus: after.status, activeStatus: activeNow.status, activeBody: activeNow.text.slice(0, 500) });

  const selection = { objectId: 'partner', version: '1.0', actionId: 'maintain-partner', flowId: 'partner-maintenance' };
  const capability = await probe('/metaontoos-platform/application-api/capability', { method: 'POST', body: JSON.stringify(selection) });
  step('application-capability', { status: capability.status, body: capability.text.slice(0, 1200) });

  const proposal = await probe('/metaontoos-platform/application-api/proposals', {
    method: 'POST',
    body: JSON.stringify({ ...selection, filters: [], parameters: {}, idempotencyKey: 'seed-partner-acceptance-1' }),
  });
  step('application-proposal', { status: proposal.status, body: proposal.text.slice(0, 1200) });
  if (proposal.status === 200 && proposal.json?.id) {
    const current = await probe(`/metaontoos-platform/application-api/proposals/${proposal.json.id}`);
    step('application-proposal-read', { status: current.status, body: current.text.slice(0, 1000) });
    const digest = current.json?.digest ?? current.json?.record?.digest;
    const revision = current.json?.revision ?? current.json?.record?.revision;
    if (typeof digest === 'string' && Number.isSafeInteger(revision)) {
      const confirm = await probe(`/metaontoos-platform/application-api/proposals/${proposal.json.id}/confirm`, { method: 'POST', body: JSON.stringify({ digest, revision, idempotencyKey: 'seed-partner-confirm-1' }) });
      step('application-confirm', { status: confirm.status, body: confirm.text.slice(0, 1000) });
      const executed = await probe(`/metaontoos-platform/application-api/proposals/${proposal.json.id}/execute`, { method: 'POST', body: JSON.stringify({ digest, revision: revision + 1, idempotencyKey: 'seed-partner-execute-1' }) });
      step('application-execute', { status: executed.status, body: executed.text.slice(0, 1000) });
    }
  }
} catch (error) {
  if (!error?.dry) fail('uncaught', { message: String(error?.stack ?? error) });
} finally {
  result.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(out, 'seed-result.json'), JSON.stringify(result, null, 2));
  await browser.close();
}
console.log(`SUMMARY errors=${result.errors.length}; evidence=${path.join(out, 'seed-result.json')}`);
process.exit(result.errors.length && !apply ? 1 : 0);
