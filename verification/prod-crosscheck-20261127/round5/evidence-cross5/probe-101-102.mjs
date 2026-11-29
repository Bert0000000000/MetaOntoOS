// Round5 #101 (identity forgery + security headers) and #102 (catalog scope) — final focused checks.
// All account-scoped reads go through makeCaller (it declares the session account, as the workbench does).
import { readFileSync } from 'node:fs';
import { login, makeCaller, rawFetch, save, slim, ACCOUNT, API } from './lib.mjs';

const cfg = JSON.parse(readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json', 'utf8'));
const direct = (path, opts = {}) => rawFetch(`http://127.0.0.1:3104${path}`, { ...opts, headers: { authorization: `Bearer ${cfg.apiToken}`, accept: 'application/json', origin: cfg.webOrigin, ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}), ...(opts.headers ?? {}) } });
const { cookie } = await login();
const call = makeCaller(cookie);
const FORGED = '00000000-0000-4000-8000-000000000000';
const out = { generatedAt: new Date().toISOString(), steps: {}, asserts101: {}, asserts102: {}, result: {} };
const step = (k, r, extra = {}) => { out.steps[k] = slim(r, extra); return out.steps[k]; };

// ---------- #101: forged account-match ----------
const reqObj = { request: { objectId: 'partner', mode: 'published', version: '1.1', pageSize: 3 } };
const edgeForged = await rawFetch(`${API}/ontology-api/objects/query`, { method: 'POST', headers: { cookie, 'x-metaontoos-account-match': FORGED, origin: 'http://127.0.0.1:3103', 'content-type': 'application/json' }, body: reqObj });
step('edge.objects_query.forged', edgeForged);
const directForged = await direct('/api/ontology/objects/query', { method: 'POST', body: reqObj, headers: { cookie, 'x-metaontoos-account-match': FORGED } });
step('direct.objects_query.forged', directForged);
const directCorrect = await direct('/api/ontology/objects/query', { method: 'POST', body: reqObj, headers: { cookie, 'x-metaontoos-account-match': ACCOUNT } });
step('direct.objects_query.correct', directCorrect);
const directAbsent = await direct('/api/ontology/objects/query', { method: 'POST', body: reqObj, headers: { cookie } });
step('direct.objects_query.absent', directAbsent);
const edgeBusinessForged = await rawFetch(`${API}/data-api/assets?page=1&pageSize=2`, { headers: { cookie, 'x-metaontoos-account-match': FORGED, origin: 'http://127.0.0.1:3103' } });
step('edge.business_prefix.forged', edgeBusinessForged);
const health3104 = await rawFetch('http://127.0.0.1:3104/api/health');
const assets3103 = await call('/data-api/assets?page=1&pageSize=2');
const root3103 = await rawFetch('http://127.0.0.1:3103/');
const login3103 = await rawFetch('http://127.0.0.1:3103/login');
const a101 = out.asserts101;
a101.forgedHeaderRejectedAtEdge = edgeForged.status === 409 && edgeForged.body?.code === 'ACCOUNT_CHANGED';
a101.directForgedRejected422 = directForged.status === 422 && directForged.body?.code === 'CALLER_IDENTITY_FORBIDDEN';
a101.directCorrectAccepted = directCorrect.status === 200 && directCorrect.body?.totalRows === 3;
a101.directAbsentAccepted = directAbsent.status === 200;
a101.businessPrefixRejectsForged = edgeBusinessForged.status === 409 && edgeBusinessForged.body?.code === 'ACCOUNT_CHANGED';
a101.headers = { health3104: health3104.headers, assets3103: assets3103.headers, root3103: root3103.headers, login3103: login3103.headers };
a101.headersComplete = [health3104, assets3103, root3103, login3103].every(r => r.headers?.['x-frame-options'] === 'SAMEORIGIN' && String(r.headers?.['content-security-policy'] ?? '').includes("frame-ancestors 'self'") && String(r.headers?.['strict-transport-security'] ?? '').includes('max-age=31536000') && r.headers?.['x-content-type-options'] === 'nosniff');

// ---------- #102: catalog scope, workspaceActive, explicit versions ----------
const kernel = await call('/ontology-kernel-api/models');
const models = kernel.body?.items ?? [];
const kernelLocal = models.filter(m => m.modelId === 'local-ontology');
step('kernel.models', kernel, { localOntology: kernelLocal.map(m => ({ version: m.version, status: m.status, active: m.active, workspaceActive: m.workspaceActive, digest: m.digest })) });
const activeRoute = await call('/ontology-kernel-api/models/active');
step('kernel.models.active', activeRoute, { version: activeRoute.body?.definition?.version ?? null, digest: activeRoute.body?.digest ?? null, status: activeRoute.body?.status ?? null });
const v6 = await call('/ontology-kernel-api/models/local-ontology/versions/snapshot-6');
step('kernel.version.snapshot-6', v6, { version: v6.body?.definition?.version ?? null, digest: v6.body?.digest ?? null, status: v6.body?.status ?? null, objectTypes: v6.body?.definition?.objectTypes?.length ?? null });
const vDraft = await call('/ontology-kernel-api/models/local-ontology/versions/23.2');
step('kernel.version.23.2', vDraft, { status: vDraft.status, versionStatus: vDraft.body?.status ?? null });

const catalog = await call('/semantic-data-api/catalog');
const local = (catalog.body?.models ?? []).filter(m => m.model?.modelId === 'local-ontology');
const catalogMap = local.map(m => ({ version: m.model.version, digest: m.model.digest, workspaceActive: m.workspaceActive, active: m.active, objectTypes: m.objectTypes?.length ?? 0, hasExclusiveType: (m.objectTypes ?? []).some(t => t.id === 'engine_ebbb526fb5bb0648263376f20d727560') }));
step('semantic.catalog', catalog, { localOntology: catalogMap });
const sem = (v, typeId = 'partner') => call(`/semantic-data-api/objects?modelId=local-ontology&version=${v}&typeId=${typeId}&page=1&pageSize=5`);
const v5Obj = await sem('snapshot-5');
step('semantic.objects.snapshot-5.partner', v5Obj, { model: v5Obj.body?.model ?? null, pagination: v5Obj.body?.pagination ?? null });
const v6Obj = await sem('snapshot-6');
step('semantic.objects.snapshot-6.partner', v6Obj, { model: v6Obj.body?.model ?? null, pagination: v6Obj.body?.pagination ?? null });
const t5 = await sem('snapshot-5', 'engine_ebbb526fb5bb0648263376f20d727560');
const t6 = await sem('snapshot-6', 'engine_ebbb526fb5bb0648263376f20d727560');
step('semantic.objects.type-exclusive.snapshot-5', t5);
step('semantic.objects.type-exclusive.snapshot-6', t6);
const draftObj = await sem('23.2');
step('semantic.objects.draft-23.2', draftObj);
const noVersion = await call('/semantic-data-api/objects?modelId=local-ontology&typeId=partner&page=1&pageSize=1');
step('semantic.objects.no-version', noVersion);

const a102 = out.asserts102;
const ws = kernelLocal.filter(m => m.workspaceActive === true);
a102.kernelWorkspaceActiveUnique = ws.length === 1 && ws[0].version === 'snapshot-5' && ws[0].active === true;
a102.activeRouteResolvesSnapshot5 = activeRoute.status === 200 && activeRoute.body?.definition?.version === 'snapshot-5';
const catWs = local.filter(m => m.workspaceActive === true);
a102.catalogWorkspaceActiveSnapshot5 = catWs.length === 1 && catWs[0].model.version === 'snapshot-5';
a102.catalogOnlyOneWorkspaceActive = local.filter(m => m.workspaceActive === true).length === 1;
a102.snapshot5DigestStable = catalogMap.find(c => c.version === 'snapshot-5')?.digest === '111e64f0cd5368dfbc3dd079f9031809a15612ea4959cdbe729f928c4a5496ee';
a102.snapshot6DigestStable = catalogMap.find(c => c.version === 'snapshot-6')?.digest === '1fda1061807f8b962a8023372016490b5771479e0dc70838ba2f91851af7ca98';
a102.snapshot6ExplicitReadable = v6.status === 200 && v6Obj.status === 200 && v6Obj.body?.model?.version === 'snapshot-6' && v6Obj.body?.model?.digest === '1fda1061807f8b962a8023372016490b5771479e0dc70838ba2f91851af7ca98';
a102.snapshot6KernelMatchesCatalog = v6.body?.digest === catalogMap.find(c => c.version === 'snapshot-6')?.digest;
a102.explicitVersionTypeIsolation = t5.status === 404 && t5.body?.code === 'MODEL_NOT_FOUND' && t6.status === 200;
a102.draftNotOnSemanticSurface = draftObj.status === 404 && draftObj.body?.code === 'MODEL_NOT_FOUND';
a102.kernelExposesDraftInternally = vDraft.status === 200 && vDraft.body?.status === 'draft';
a102.versionRequired = noVersion.status === 400;
a102.typeCountsDiffer = catalogMap.find(c => c.version === 'snapshot-5')?.objectTypes === 34 && catalogMap.find(c => c.version === 'snapshot-6')?.objectTypes === 35;
a102.semanticAdditivity = v5Obj.body?.pagination?.total === 0 && v6Obj.body?.pagination?.total === 0;

out.result['#101'] = Object.entries(a101).filter(([k]) => k !== 'headers').every(([, v]) => v === true) ? 'pass' : 'fail';
out.result['#102'] = Object.entries(a102).every(([, v]) => v === true) ? 'pass' : 'fail';
save('probe-101-102.json', out);
console.log(JSON.stringify({ result: out.result, a101: { ...a101, headers: undefined }, a102, catalog: catalogMap, active: { s: activeRoute.status, v: activeRoute.body?.definition?.version }, v6: { s: v6.status, d: v6.body?.digest }, t5: { s: t5.status, b: t5.body }, t6: { s: t6.status, b: t6.body?.model }, draft: { s: draftObj.status, b: draftObj.body }, nv: { s: noVersion.status, b: noVersion.body } }, null, 1).slice(0, 3400));
