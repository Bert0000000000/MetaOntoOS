// Round10 ontology centre regression: active pointer, semantic catalog, archive reads, retired route.
import { login, raw, save, state, check } from './core10-lib.mjs';

const loginInfo = await login();
const G = (p, opts = {}) => raw('GET', p, { cookie: state.cookie, ...opts });

const ACTIVE_DIGEST = '111e64f0cd5368dfbc3dd079f9031809a15612ea4959cdbe729f928c4a5496ee';

let sharedRevision = null;
{
  const r = await G('/shared-api/state');
  sharedRevision = r.body?.state?.revision ?? null;
}

// models list
let listed = null;
{
  const r = await G('/ontology-kernel-api/models?page=1&pageSize=50');
  listed = r.body?.items ?? [];
  const statuses = listed.reduce((a, m) => { a[m.status] = (a[m.status] || 0) + 1; return a; }, {});
  const workspaceActive = listed.filter((m) => m.workspaceActive === true);
  const activeInModel = listed.filter((m) => m.activeInModel === true);
  check({
    id: 'D10-K1', area: 'ontology-kernel', method: 'GET', path: '/ontology-kernel-api/models?page=1&pageSize=50', expected: 200, response: r,
    assertions: [
      { what: '17 个模型版本（6 draft / 11 published）', ok: listed.length === 17 && statuses.draft === 6 && statuses.published === 11, got: `${listed.length}/${JSON.stringify(statuses)}` },
      { what: '唯一 workspaceActive = local-ontology/snapshot-5', ok: workspaceActive.length === 1 && workspaceActive[0].modelId === 'local-ontology' && workspaceActive[0].version === 'snapshot-5', got: workspaceActive.map((m) => `${m.modelId}/${m.version}`).join(',') },
      { what: '条目字段 modelId/version/digest/revision/status 齐全', ok: listed.every((m) => typeof m.modelId === 'string' && typeof m.version === 'string' && /^[a-f0-9]{64}$/.test(m.digest) && Number.isInteger(m.revision) && typeof m.status === 'string'), got: 'ok' },
      { what: 'activeInModel 共 4 个', ok: activeInModel.length === 4, got: activeInModel.length },
    ],
    detail: { statuses, workspaceActive: workspaceActive.map((m) => `${m.modelId}/${m.version}`), activeInModel: activeInModel.map((m) => `${m.modelId}/${m.version}`) },
  });
}

// active pointer
{
  const r = await G('/ontology-kernel-api/models/active');
  check({
    id: 'D10-K2', area: 'ontology-kernel', method: 'GET', path: '/ontology-kernel-api/models/active', expected: 200, response: r,
    assertions: [
      { what: 'definition.modelId/version = local-ontology/snapshot-5', ok: r.body?.definition?.modelId === 'local-ontology' && r.body?.definition?.version === 'snapshot-5', got: `${r.body?.definition?.modelId}/${r.body?.definition?.version}` },
      { what: 'digest 为 111e64f0…', ok: r.body?.digest === ACTIVE_DIGEST, got: r.body?.digest },
      { what: 'revision=6 status=published', ok: r.body?.revision === 6 && r.body?.status === 'published', got: `${r.body?.revision}/${r.body?.status}` },
      { what: 'definition 含 objectTypes/relationTypes/sections', ok: ['objectTypes', 'relationTypes', 'sections'].every((k) => k in (r.body?.definition ?? {})), got: Object.keys(r.body?.definition ?? {}).join(',') },
    ],
  });
}

// semantic catalog + status
{
  const r = await G('/semantic-data-api/catalog');
  const models = r.body?.models ?? [];
  const entry = models.find((m) => m.model?.modelId === 'local-ontology' && m.model?.version === 'snapshot-5');
  const activeModels = models.filter((m) => m.active === true);
  check({
    id: 'D10-K3', area: 'semantic-data', method: 'GET', path: '/semantic-data-api/catalog', expected: 200, response: r,
    assertions: [
      { what: 'catalog 含 11 个模型版本', ok: models.length === 11, got: models.length },
      { what: 'local-ontology/snapshot-5 的 digest 与 active 指针一致', ok: entry?.model?.digest === ACTIVE_DIGEST, got: entry?.model?.digest },
      { what: 'workspaceActive=true 唯一且为 snapshot-5', ok: models.filter((m) => m.workspaceActive === true).length === 1 && entry?.workspaceActive === true, got: models.filter((m) => m.workspaceActive === true).map((m) => `${m.model.modelId}/${m.model.version}`).join(',') },
      { what: 'active(模型内) 数量与 kernel 的 activeInModel=4 一致', ok: activeModels.length === 4, got: activeModels.length },
      { what: 'authorizationRevision 与 shared state.revision 数值一致', ok: String(r.body?.authorizationRevision) === String(sharedRevision), got: `${r.body?.authorizationRevision} (${typeof r.body?.authorizationRevision}) vs ${sharedRevision} (${typeof sharedRevision})` },
      { what: 'engine=neo4j dataRevision 为数字串', ok: r.body?.engine === 'neo4j' && /^[0-9]+$/.test(String(r.body?.dataRevision)), got: `${r.body?.engine}/${r.body?.dataRevision}` },
    ],
    detail: { count: models.length, workspaceActive: entry?.workspaceActive, activeModels: activeModels.map((m) => `${m.model.modelId}/${m.model.version}`) },
  });
  const s = await G('/semantic-data-api/status');
  check({ id: 'D10-K4', area: 'semantic-data', method: 'GET', path: '/semantic-data-api/status', expected: 200, response: s, assertions: [{ what: 'engine=neo4j state=ready', ok: s.body?.engine === 'neo4j' && s.body?.state === 'ready', got: `${s.body?.engine}/${s.body?.state}` }], note: '内核连通性（只读探测）' });
}

// archive reads
{
  const r = await G('/ontology-api/archive/model');
  check({
    id: 'D10-A1', area: 'ontology-archive', method: 'GET', path: '/ontology-api/archive/model', expected: 200, response: r,
    assertions: [
      { what: 'source=database revision=22', ok: r.body?.source === 'database' && r.body?.revision === 22, got: `${r.body?.source}/${r.body?.revision}` },
      { what: 'model.meta.key=enterprise_business', ok: r.body?.model?.meta?.key === 'enterprise_business', got: r.body?.model?.meta?.key },
      { what: 'model 含 sources/working/releases/semantics', ok: ['sources', 'working', 'releases', 'semantics'].every((k) => k in (r.body?.model ?? {})), got: Object.keys(r.body?.model ?? {}).join(',') },
    ],
  });
  const d = await G('/ontology-api/drafts');
  const drafts = Array.isArray(d.body) ? d.body : [];
  check({
    id: 'D10-A2', area: 'ontology-archive', method: 'GET', path: '/ontology-api/drafts', expected: 200, response: d,
    assertions: [
      { what: '13 个草稿，含 id/status/revision/step', ok: drafts.length === 13 && drafts.every((x) => typeof x.id === 'string' && typeof x.status === 'string' && Number.isInteger(x.revision) && Number.isInteger(x.step)), got: drafts.length },
      { what: '仅含 draft/removed/completed 状态', ok: drafts.every((x) => ['draft', 'removed', 'completed'].includes(x.status)) && drafts.some((x) => x.status === 'draft'), got: [...new Set(drafts.map((x) => x.status))].join(',') },
    ],
  });
  const f = await G('/ontology-api/drafts?status=draft');
  check({
    id: 'D10-A3', area: 'ontology-archive', method: 'GET', path: '/ontology-api/drafts?status=draft', expected: 200, response: f,
    assertions: [
      { what: '状态过滤参数被宿主放行并返回完整数组', ok: Array.isArray(f.body) && f.body.length === drafts.length && f.body.every((x) => ['draft', 'removed', 'completed'].includes(x.status)), got: Array.isArray(f.body) ? `${f.body.length} / ${[...new Set(f.body.map((x) => x.status))].join(',')}` : typeof f.body },
    ],
    note: 'P3 观察：后端 listDrafts 忽略 status 取值（源码 archiveFilters 注释已说明宿主仅放行、不在宿主过滤）；页面自身按 /drafts 取全量。',
  });
  const fz = await G('/ontology-api/drafts?status=zzz');
  check({ id: 'D10-A3b', area: 'ontology-archive', method: 'GET', path: '/ontology-api/drafts?status=zzz', expected: 200, response: fz, assertions: [{ what: '未定义 status 值同样被忽略（数组长度与全量一致）', ok: Array.isArray(fz.body) && fz.body.length === drafts.length, got: Array.isArray(fz.body) ? fz.body.length : typeof fz.body }], note: '佐证过滤无实际语义，属契约宽松点' });
  const bad = await G('/ontology-api/drafts?foo=1');
  check({ id: 'D10-A4', area: 'ontology-archive', method: 'GET', path: '/ontology-api/drafts?foo=1', expected: 400, response: bad });
  const rc = await G('/ontology-api/modeling/registration-context');
  check({
    id: 'D10-A5', area: 'ontology-archive', method: 'GET', path: '/ontology-api/modeling/registration-context', expected: 200, response: rc,
    assertions: [
      { what: 'revision=28 且 modelId=local-ontology', ok: rc.body?.revision === 28 && rc.body?.modelId === 'local-ontology', got: `${rc.body?.revision}/${rc.body?.modelId}` },
      { what: 'source=internal-draft version=auto-23', ok: rc.body?.source === 'internal-draft' && rc.body?.version === 'auto-23', got: `${rc.body?.source}/${rc.body?.version}` },
      { what: 'digest 为 64 位 hex 且 version/modelVersion 一致', ok: /^[a-f0-9]{64}$/.test(rc.body?.digest) && rc.body?.digest === rc.body?.modelDigest && rc.body?.version === rc.body?.modelVersion, got: rc.body?.digest?.slice(0, 12) },
    ],
  });
}

// retired/unknown/validation
{
  const retired = await G('/ontology-api/model');
  check({ id: 'D10-R1', area: 'ontology-routes', method: 'GET', path: '/ontology-api/model', expected: 410, response: retired, assertions: [{ what: 'code=LEGACY_MODEL_READ_RETIRED', ok: retired.body?.code === 'LEGACY_MODEL_READ_RETIRED', got: retired.body?.code }], note: 'Phase 5 退役路线明确回 410' });
  const unknown = await G('/ontology-api/nope');
  check({ id: 'D10-R2', area: 'ontology-routes', method: 'GET', path: '/ontology-api/nope', expected: 404, response: unknown });
  const badQuery = await G('/ontology-api/archive/model?x=1');
  check({ id: 'D10-R3', area: 'ontology-routes', method: 'GET', path: '/ontology-api/archive/model?x=1', expected: 400, response: badQuery, note: 'archive 读不接受查询参数' });
  const objBad = await raw('POST', '/ontology-api/objects/query', { body: {}, cookie: state.cookie });
  check({ id: 'D10-R4', area: 'ontology-routes', method: 'POST', path: '/ontology-api/objects/query', expected: 422, response: objBad, note: '对象查询信封校验先于后端' });
  const tasks = await G('/ontology-api/recognition/tasks');
  check({ id: 'D10-R5', area: 'ontology-routes', method: 'GET', path: '/ontology-api/recognition/tasks', expected: 200, response: tasks, assertions: [{ what: '返回任务数组（当前 20 条）', ok: Array.isArray(tasks.body) && tasks.body.length === 20, got: Array.isArray(tasks.body) ? tasks.body.length : typeof tasks.body }] });
  const wrongMethod = await raw('POST', '/ontology-api/archive/model', { body: {}, cookie: state.cookie });
  check({ id: 'D10-R6', area: 'ontology-routes', method: 'POST', path: '/ontology-api/archive/model', expected: 405, response: wrongMethod });
  const jsonRequired = await raw('POST', '/ontology-api/objects/query', { headers: { 'content-type': 'text/plain' }, body: {}, cookie: state.cookie });
  check({ id: 'D10-R7', area: 'ontology-routes', method: 'POST', path: '/ontology-api/objects/query', expected: 415, response: jsonRequired });
}

save('c-ontology.json', { at: new Date().toISOString(), login: loginInfo, checks: state.checks });
const bad = state.checks.filter((c) => !c.ok || (c.assertions || []).some((a) => !a.ok));
console.log(`\nontology checks=${state.checks.length} fail=${bad.length}${bad.length ? ' :: ' + bad.map((b) => b.id).join(',') : ''}`);
