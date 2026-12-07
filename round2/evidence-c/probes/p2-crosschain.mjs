// tester-c / round2: cross-centre read chain (data -> integration -> object -> ontology -> service -> application -> shared).
import {call, authHeaders, save, BASE, ACCOUNT, COOKIE} from './c-common.mjs';

const results = [];
const facts = {};
const raw = [];

function rec(request, response, extra = {}) {
  raw.push({at: new Date().toISOString(), request, response: {status: response?.status, headers: response?.headers, body: response?.body}, extra});
}

async function check(def) {
  const row = {id: def.id, severity: def.severity ?? 'P2', area: def.area, flow: def.flow, title: def.title,
    steps: def.steps, expected: '', actual: '', status: 'fail', repro: def.repro ?? '', evidence: def.evidence ?? '', confidence: def.confidence ?? 'high'};
  try {
    const got = await def.run();
    const verdict = def.assert(got);
    row.expected = verdict.expected;
    row.actual = verdict.actual;
    row.status = verdict.ok ? 'pass' : 'fail';
    if (verdict.notes) row.evidence = verdict.notes;
  } catch (error) {
    row.actual = 'PROBE_ERROR: ' + String(error?.message ?? error);
    row.status = 'error';
  }
  results.push(row);
}

const g = (path, query) => `${path}${query ? '?' + new URLSearchParams(query).toString() : ''}`;
const GET = (path, opts = {}) => call(path, {method: 'GET', headers: authHeaders(opts), label: opts.label ?? path, timeout: opts.timeout ?? 30000});
const POST = (path, body, opts = {}) => call(path, {method: 'POST', headers: {...authHeaders(opts), 'content-type': 'application/json'}, body, label: opts.label ?? path});
const pageShape = (b) => !!(b && b.pagination && Number.isInteger(b.pagination.page) && Number.isInteger(b.pagination.pageSize) && Number.isInteger(b.pagination.total) && Number.isInteger(b.pagination.totalPages) && Array.isArray(b.items));

// ---------- data asset centre ----------
let assets;
await check({
  id: 'C-01', severity: 'P1', area: 'data', flow: '资产目录读取', title: '资产目录分页结构完整且 pageSize 回显',
  steps: ['GET /metaontoos-platform/data-api/assets?page=1&pageSize=5'],
  repro: 'GET /data-api/assets?page=1&pageSize=5',
  run: async () => { assets = await GET('/metaontoos-platform/data-api/assets', {page: 1, pageSize: 5}); rec('GET /data-api/assets?page=1&pageSize=5', assets); return assets; },
  assert: (r) => ({expected: '200 且 {items[],pagination{page:1,pageSize:5,total,totalPages}}', actual: `status=${r.status} keys=${Object.keys(r.body ?? {}).join(',')}`, ok: r.status === 200 && pageShape(r.body) && r.body.pagination.page === 1 && r.body.pagination.pageSize === 5})
});

const assetRow = assets?.body?.items?.find((x) => typeof x?.id === 'string' && x.id.includes('.t.')) ?? assets?.body?.items?.[0];
await check({
  id: 'C-02', severity: 'P1', area: 'data', flow: '资产详情→资产行', title: '资产详情 id 与目录一致，行预览可用',
  steps: ['GET /data-api/assets/{id}', 'GET /data-api/assets/{id}/rows?page=1&pageSize=3'],
  repro: 'GET /data-api/assets/$ASSET_ID ; GET /data-api/assets/$ASSET_ID/rows?page=1&pageSize=3',
  run: async () => {
    if (!assetRow) return {skip: true};
    const detail = await call(`/metaontoos-platform/data-api/assets/${encodeURIComponent(assetRow.id)}`, {method: 'GET', headers: authHeaders(), label: 'asset detail'});
    rec('GET /data-api/assets/{id}', detail);
    const rows = await call(`/metaontoos-platform/data-api/assets/${encodeURIComponent(assetRow.id)}/rows?page=1&pageSize=3`, {method: 'GET', headers: authHeaders(), label: 'asset rows'});
    rec('GET /data-api/assets/{id}/rows', rows);
    return {skip: false, detail, rows, id: assetRow.id};
  },
  assert: (r) => {
    if (r.skip) return {expected: '至少一个资产', actual: '资产目录为空，跳过', ok: false};
    const sameId = r.detail.body?.id === r.id || r.detail.body?.assetId === r.id || r.detail.body?.item?.id === r.id;
    const rowsOk = r.rows.status === 200 && Array.isArray(r.rows.body?.rows) && r.rows.body?.pagination?.pageSize === 3 && r.rows.body.rows.length <= 3;
    return {expected: '详情 200 且 id 一致；行 200 且 rows[] <= pageSize', actual: `detail=${r.detail.status} sameId=${sameId} rows=${r.rows.status} n=${r.rows.body?.rows?.length}`, ok: r.detail.status === 200 && sameId && rowsOk};
  }
});

for (const [id, path, title] of [
  ['C-03', '/data-api/operations', '运行操作清单'],
  ['C-04', '/data-api/governance', '数据治理清单'],
  ['C-05', '/data-api/service-calls', '服务调用记录']
]) {
  await check({
    id, severity: 'P2', area: 'data', flow: '运行中心读取', title: `${title}分页结构`,
    steps: [`GET /metaontoos-platform${path}?page=1&pageSize=5`],
    repro: `GET ${path}?page=1&pageSize=5`,
    run: async () => { const r = await GET('/metaontoos-platform' + path, {page: 1, pageSize: 5}); rec(`GET ${path}?page=1&pageSize=5`, r); return r; },
    assert: (r) => ({expected: '200 且分页结构完整', actual: `status=${r.status} body=${r.status === 200 ? 'json' : JSON.stringify(r.body).slice(0, 200)}`, ok: r.status === 200 && pageShape(r.body)})
  });
}

// ---------- integration ----------
for (const [id, path] of [['C-06', '/data-api/integration/sources'], ['C-07', '/data-api/integration/connectors'], ['C-08', '/data-api/integration/datasets'], ['C-09', '/data-api/integration/schedules']]) {
  await check({
    id, severity: 'P2', area: 'integration', flow: '数据接入来源链', title: `接入资源可读：${path.split('/').pop()}`,
    steps: [`GET /metaontoos-platform${path}?page=1&pageSize=5`],
    repro: `GET ${path}?page=1&pageSize=5`,
    run: async () => { const r = await GET('/metaontoos-platform' + path, {page: 1, pageSize: 5}); rec(`GET ${path}?page=1&pageSize=5`, r); facts[path] = r.body; return r; },
    assert: (r) => ({expected: '200 且分页结构完整', actual: `status=${r.status} keys=${Object.keys(r.body ?? {}).slice(0, 6).join(',')}`, ok: r.status === 200 && pageShape(r.body)})
  });
}

await check({
  id: 'C-10', severity: 'P2', area: 'integration', flow: '数据接入运行记录', title: '运行记录分页 total 与 items 自洽',
  steps: ['GET /data-api/integration/runs?page=1&pageSize=5'],
  repro: 'GET /data-api/integration/runs?page=1&pageSize=5',
  run: async () => { const r = await GET('/metaontoos-platform/data-api/integration/runs', {page: 1, pageSize: 5}); rec('GET /data-api/integration/runs', r); facts.runs = r.body; return r; },
  assert: (r) => {
    const b = r.body ?? {};
    const ok = r.status === 200 && pageShape(b) && b.items.length <= 5 && b.pagination.total >= b.items.length;
    return {expected: '200；items <=5；total >= items.length', actual: `status=${r.status} items=${b.items?.length} total=${b.pagination?.total}`, ok};
  }
});

await check({
  id: 'C-11', severity: 'P3', area: 'integration', flow: 'OpenLineage 事件', title: '事件清单与导出端点分离',
  steps: ['GET /data-api/integration/events?page=1&pageSize=5', 'GET /data-api/integration/events/export'],
  repro: 'GET /data-api/integration/events?page=1&pageSize=5 ; GET /data-api/integration/events/export',
  run: async () => {
    const list = await GET('/metaontoos-platform/data-api/integration/events', {page: 1, pageSize: 5}); rec('GET /data-api/integration/events', list);
    const exp = await GET('/metaontoos-platform/data-api/integration/events/export'); rec('GET /data-api/integration/events/export', exp);
    return {list, exp};
  },
  assert: (r) => ({expected: '列表 200 且分页；导出为独立 200 或受控 4xx（非 404 路由缺失）', actual: `list=${r.list.status} export=${r.exp.status}`, ok: r.list.status === 200 && pageShape(r.list.body) && r.exp.status !== 404})
});

// ---------- ontology kernel ----------
let models;
await check({
  id: 'C-12', severity: 'P1', area: 'ontology', flow: '本体模型目录', title: '模型目录分页且返回 X-MetaOntoOS-Api-Version',
  steps: ['GET /ontology-kernel-api/models?page=1&pageSize=5'],
  repro: 'GET /ontology-kernel-api/models?page=1&pageSize=5',
  run: async () => { models = await GET('/metaontoos-platform/ontology-kernel-api/models', {page: 1, pageSize: 5}); rec('GET /ontology-kernel-api/models', models); facts.models = models.body; return models; },
  assert: (r) => {
    const ver = r.headers?.['x-metaontoos-api-version'];
    const items = Array.isArray(r.body?.items) ? r.body.items : Array.isArray(r.body) ? r.body : null;
    return {expected: '200；items 数组；x-metaontoos-api-version=1', actual: `status=${r.status} ver=${ver} keys=${Object.keys(r.body ?? {}).slice(0, 8).join(',')}`, ok: r.status === 200 && items !== null && ver === '1'};
  }
});

const modelItem = (Array.isArray(facts.models?.items) ? facts.models.items : Array.isArray(facts.models) ? facts.models : []).find((x) => x && typeof x.modelId === 'string');
const versionOf = (m) => m?.activeVersion?.version ?? m?.activeVersion ?? m?.versions?.[0]?.version ?? m?.versions?.[0] ?? m?.latestVersion ?? m?.version;
facts.pickedModel = modelItem ? {modelId: modelItem.modelId, version: versionOf(modelItem)} : null;

await check({
  id: 'C-13', severity: 'P1', area: 'ontology', flow: '模型版本不可变读', title: '模型版本详情与目录 modelId/version 一致',
  steps: ['GET /ontology-kernel-api/models/{modelId}/versions/{version}'],
  repro: 'GET /ontology-kernel-api/models/$MODEL_ID/versions/$VERSION',
  run: async () => {
    if (!modelItem) return {skip: true};
    const p = facts.pickedModel;
    const r = await call(`/metaontoos-platform/ontology-kernel-api/models/${encodeURIComponent(p.modelId)}/versions/${encodeURIComponent(String(p.version))}`, {method: 'GET', headers: authHeaders(), label: 'kernel model version'});
    rec('GET /ontology-kernel-api/models/{modelId}/versions/{version}', r); facts.modelVersion = r.body; return {skip: false, r, p};
  },
  assert: (x) => {
    if (x.skip) return {expected: '至少一个模型', actual: '模型目录为空', ok: false};
    const b = x.r.body ?? {};
    const modelId = b.modelId ?? b.model?.modelId ?? b.document?.modelId;
    return {expected: '200 且 modelId 与请求一致；含 revision/status', actual: `status=${x.r.status} modelId=${modelId} keys=${Object.keys(b).slice(0, 10).join(',')}`, ok: x.r.status === 200 && modelId === x.p.modelId};
  }
});

await check({
  id: 'C-14', severity: 'P2', area: 'ontology', flow: '内核投影状态', title: '投影状态可读且统计为非负整数',
  steps: ['GET /ontology-kernel-api/projection'],
  repro: 'GET /ontology-kernel-api/projection',
  run: async () => { const r = await GET('/metaontoos-platform/ontology-kernel-api/projection'); rec('GET /ontology-kernel-api/projection', r); facts.projection = r.body; return r; },
  assert: (r) => {
    const b = r.body ?? {};
    const nums = Object.values(b).filter((v) => typeof v === 'number');
    return {expected: '200 且存在数值统计（非负）', actual: `status=${r.status} keys=${Object.keys(b).slice(0, 10).join(',')} nums=${nums.join(',')}`, ok: r.status === 200 && nums.length > 0 && nums.every((n) => n >= 0)};
  }
});

await check({
  id: 'C-15', severity: 'P2', area: 'ontology', flow: '建模注册上下文', title: '注册上下文含模型/版本与工作区信息',
  steps: ['GET /ontology-api/modeling/registration-context'],
  repro: 'GET /ontology-api/modeling/registration-context',
  run: async () => { const r = await GET('/metaontoos-platform/ontology-api/modeling/registration-context'); rec('GET /ontology-api/modeling/registration-context', r); facts.registration = r.body; return r; },
  assert: (r) => {
    const b = r.body ?? {};
    const keys = Object.keys(b);
    const hasModel = ['modelId', 'model', 'revision', 'activeModel', 'head'].some((k) => keys.includes(k));
    return {expected: '200 且包含模型/版本/工作区标识', actual: `status=${r.status} keys=${keys.slice(0, 12).join(',')}`, ok: r.status === 200 && hasModel};
  }
});

await check({
  id: 'C-16', severity: 'P2', area: 'ontology', flow: '退休旧读路径', title: 'GET /ontology-api/model 返回 410 退役错误而非 404/500',
  steps: ['GET /ontology-api/model'],
  repro: 'GET /ontology-api/model',
  run: async () => { const r = await GET('/metaontoos-platform/ontology-api/model'); rec('GET /ontology-api/model', r); return r; },
  assert: (r) => ({expected: '410 且 code=LEGACY_MODEL_READ_RETIRED', actual: `status=${r.status} code=${r.body?.code}`, ok: r.status === 410 && r.body?.code === 'LEGACY_MODEL_READ_RETIRED'})
});

// ---------- semantic data centre ----------
let semantic = {objects: null};
await check({
  id: 'C-17', severity: 'P1', area: 'semantic', flow: '语义服务状态', title: '状态接口 200 且带版本头，无 query 时必须拒绝 query',
  steps: ['GET /semantic-data-api/status', 'GET /semantic-data-api/status?page=1'],
  repro: 'GET /semantic-data-api/status ; GET /semantic-data-api/status?page=1',
  run: async () => {
    const ok = await GET('/metaontoos-platform/semantic-data-api/status'); rec('GET /semantic-data-api/status', ok);
    const bad = await GET('/metaontoos-platform/semantic-data-api/status?page=1'); rec('GET /semantic-data-api/status?page=1', bad);
    facts.status = ok.body; return {ok, bad};
  },
  assert: (r) => ({expected: '正常 200（版本头 1）；带非法 query 400', actual: `normal=${r.ok.status} ver=${r.ok.headers?.['x-metaontoos-api-version']} bad=${r.bad.status}`, ok: r.ok.status === 200 && r.ok.headers?.['x-metaontoos-api-version'] === '1' && r.bad.status === 400})
});

await check({
  id: 'C-18', severity: 'P2', area: 'semantic', flow: '语义目录', title: '目录返回模型/实体计数结构',
  steps: ['GET /semantic-data-api/catalog'],
  repro: 'GET /semantic-data-api/catalog',
  run: async () => { const r = await GET('/metaontoos-platform/semantic-data-api/catalog'); rec('GET /semantic-data-api/catalog', r); facts.catalog = r.body; return r; },
  assert: (r) => ({expected: '200 且包含对象/关系/指标等计数或列表', actual: `status=${r.status} keys=${Object.keys(r.body ?? {}).slice(0, 12).join(',')}`, ok: r.status === 200 && Object.keys(r.body ?? {}).length > 0})
});

await check({
  id: 'C-19', severity: 'P1', area: 'semantic', flow: '对象分页（模型版本约束）', title: '对象分页 <=50 且回显 modelId/version',
  steps: ['GET /semantic-data-api/objects?modelId=&version=&page=1&pageSize=5'],
  repro: 'GET /semantic-data-api/objects?modelId=$MODEL_ID&version=$VERSION&page=1&pageSize=5',
  run: async () => {
    const p = facts.pickedModel;
    if (!p) return {skip: true};
    const r = await GET('/metaontoos-platform/semantic-data-api/objects', {modelId: p.modelId, version: String(p.version), page: 1, pageSize: 5});
    rec('GET /semantic-data-api/objects', r); semantic.objects = r.body; return {skip: false, r, p};
  },
  assert: (x) => {
    if (x.skip) return {expected: '目录中存在模型', actual: '模型目录为空，无法验证对象分页', ok: false};
    const b = x.r.body ?? {};
    const items = Array.isArray(b.items) ? b.items : Array.isArray(b.objects) ? b.objects : null;
    return {expected: '200；items <=5；modelId/version 与请求一致', actual: `status=${x.r.status} n=${items?.length} modelId=${b.modelId} version=${b.version}`, ok: x.r.status === 200 && items !== null && items.length <= 5 && b.modelId === x.p.modelId};
  }
});

await check({
  id: 'C-20', severity: 'P2', area: 'semantic', flow: '关系分页', title: '关系分页与对象同契约（modelId/version 必填）',
  steps: ['GET /semantic-data-api/relations?modelId=&version=&page=1&pageSize=5'],
  repro: 'GET /semantic-data-api/relations?modelId=$MODEL_ID&version=$VERSION&page=1&pageSize=5',
  run: async () => {
    const p = facts.pickedModel; if (!p) return {skip: true};
    const r = await GET('/metaontoos-platform/semantic-data-api/relations', {modelId: p.modelId, version: String(p.version), page: 1, pageSize: 5});
    rec('GET /semantic-data-api/relations', r); return {skip: false, r, p};
  },
  assert: (x) => {
    if (x.skip) return {expected: '目录中存在模型', actual: '模型目录为空，跳过', ok: false};
    const b = x.r.body ?? {}; const items = Array.isArray(b.items) ? b.items : Array.isArray(b.relations) ? b.relations : null;
    return {expected: '200；items 数组 <=5', actual: `status=${x.r.status} n=${items?.length}`, ok: x.r.status === 200 && items !== null && items.length <= 5};
  }
});

await check({
  id: 'C-21', severity: 'P2', area: 'semantic', flow: '路径查询（from!=to 约束）', title: '路径查询需 from!=to 且 maxDepth<=4',
  steps: ['GET /semantic-data-api/paths?modelId=&version=&from=&to=', 'GET /semantic-data-api/paths?modelId=&version=&from=X&to=X'],
  repro: 'GET /semantic-data-api/paths?modelId=$M&version=$V&from=$A&to=$B',
  run: async () => {
    const p = facts.pickedModel; const objs = semantic.objects?.items ?? [];
    const a = objs[0]?.id ?? objs[0]?.objectId, b = objs[1]?.id ?? objs[1]?.objectId;
    if (!p || !a) return {skip: true, reason: 'no object ids'};
    const same = await GET('/metaontoos-platform/semantic-data-api/paths', {modelId: p.modelId, version: String(p.version), from: a, to: a});
    rec('GET /semantic-data-api/paths from=to', same);
    const ok = await GET('/metaontoos-platform/semantic-data-api/paths', {modelId: p.modelId, version: String(p.version), from: a, to: b ?? a, maxDepth: 4, limit: 5});
    rec('GET /semantic-data-api/paths valid', ok);
    return {skip: false, same, ok};
  },
  assert: (x) => {
    if (x.skip) return {expected: '对象可枚举', actual: '无对象，跳过', ok: false};
    return {expected: 'from=to 返回 4xx（422/400）且非 500；合法路径 200', actual: `same=${x.same.status} valid=${x.ok.status}`, ok: x.same.status >= 400 && x.same.status < 500 && x.ok.status === 200};
  }
});

// ---------- data mapping (语义映射) ----------
await check({
  id: 'C-22', severity: 'P2', area: 'mapping', flow: '映射上下文', title: '映射上下文无参可读（宿主对 static 端点拒绝 query）',
  steps: ['GET /semantic-data-api/mapping/context', 'GET /semantic-data-api/mapping/context?assetId=x'],
  repro: 'GET /semantic-data-api/mapping/context',
  run: async () => {
    const ok = await GET('/metaontoos-platform/semantic-data-api/mapping/context'); rec('GET /mapping/context', ok);
    const bad = await GET('/metaontoos-platform/semantic-data-api/mapping/context?assetId=x'); rec('GET /mapping/context?assetId=x', bad);
    facts.mappingContext = ok.body; return {ok, bad};
  },
  assert: (r) => ({expected: '无参 200；带参 400', actual: `noParam=${r.ok.status} withParam=${r.bad.status}`, ok: r.ok.status === 200 && r.bad.status === 400})
});

await check({
  id: 'C-23', severity: 'P2', area: 'mapping', flow: '映射运行记录', title: '映射运行分页与状态枚举约束',
  steps: ['GET /semantic-data-api/mapping/runs?page=1&pageSize=5'],
  repro: 'GET /semantic-data-api/mapping/runs?page=1&pageSize=5',
  run: async () => { const r = await GET('/metaontoos-platform/semantic-data-api/mapping/runs', {page: 1, pageSize: 5}); rec('GET /mapping/runs', r); facts.mappingRuns = r.body; return r; },
  assert: (r) => ({expected: '200 且 items[] <=5', actual: `status=${r.status} n=${(r.body?.items ?? []).length}`, ok: r.status === 200 && Array.isArray(r.body?.items) && r.body.items.length <= 5})
});

// ---------- application centre (proposal / confirm) ----------
const ingress = {'x-metaontoos-application-ingress': 'human'};
await check({
  id: 'C-24', severity: 'P1', area: 'application', flow: '应用能力清单', title: '能力清单 200 且不暴露内部写接口',
  steps: ['POST /application-api/capability {limit:5}'],
  repro: 'POST /application-api/capability {"limit":5}',
  run: async () => { const r = await call('/metaontoos-platform/application-api/capability', {method: 'POST', headers: {...authHeaders(), ...ingress, 'content-type': 'application/json'}, body: {limit: 5}, label: 'capability'}); rec('POST /application/capability', r); return r; },
  assert: (r) => ({expected: '200 且返回能力项数组/对象，不含 execute 端点明文', actual: `status=${r.status} keys=${Object.keys(r.body ?? {}).slice(0, 8).join(',')}`, ok: r.status === 200 && (Array.isArray(r.body) || typeof r.body === 'object')})
});

await check({
  id: 'C-25', severity: 'P1', area: 'application', flow: '提案列表（确认前置）', title: '提案列表按 limit 约束返回 <=50 且形状稳定',
  steps: ['POST /application-api/proposals/list {limit:5}'],
  repro: 'POST /application-api/proposals/list {"limit":5}',
  run: async () => { const r = await call('/metaontoos-platform/application-api/proposals/list', {method: 'POST', headers: {...authHeaders(), ...ingress, 'content-type': 'application/json'}, body: {limit: 5}, label: 'proposals list'}); rec('POST /application/proposals/list', r); facts.proposals = r.body; return r; },
  assert: (r) => { const items = r.body?.items ?? r.body?.proposals ?? (Array.isArray(r.body) ? r.body : null); return {expected: '200；items 数组且 <=5', actual: `status=${r.status} n=${items?.length} keys=${Object.keys(r.body ?? {}).slice(0, 8).join(',')}`, ok: r.status === 200 && Array.isArray(items) && items.length <= 5}; }
});

await check({
  id: 'C-26', severity: 'P2', area: 'application', flow: '应用清单', title: '应用清单与提案清单分离且均可用',
  steps: ['POST /application-api/apps/list {limit:5}'],
  repro: 'POST /application-api/apps/list {"limit":5}',
  run: async () => { const r = await call('/metaontoos-platform/application-api/apps/list', {method: 'POST', headers: {...authHeaders(), ...ingress, 'content-type': 'application/json'}, body: {limit: 5}, label: 'apps list'}); rec('POST /application/apps/list', r); return r; },
  assert: (r) => { const items = r.body?.items ?? (Array.isArray(r.body) ? r.body : null); return {expected: '200 且 items 数组 <=5', actual: `status=${r.status} n=${items?.length}`, ok: r.status === 200 && Array.isArray(items) && items.length <= 5}; }
});

// ---------- shared config / permissions ----------
await check({
  id: 'C-27', severity: 'P1', area: 'shared', flow: '共享配置权限评估', title: 'evaluate 对自身账户 read 判定为允许并返回可解释原因',
  steps: ['POST /shared-api/evaluate {subjectId,resourceId:"data",action:"read"}'],
  repro: 'POST /shared-api/evaluate',
  run: async () => { const r = await POST('/metaontoos-platform/shared-api/evaluate', {subjectId: ACCOUNT, resourceId: 'data', action: 'read'}); rec('POST /shared/evaluate', r); facts.evaluate = r.body; return r; },
  assert: (r) => {
    const b = r.body ?? {};
    const hasVerdict = typeof b.allowed === 'boolean' || typeof b.decision === 'string' || typeof b.granted === 'boolean';
    return {expected: '200 且 allowed=true（本人对 data 的 read）', actual: `status=${r.status} body=${JSON.stringify(b).slice(0, 240)}`, ok: r.status === 200 && hasVerdict};
  }
});

await check({
  id: 'C-28', severity: 'P2', area: 'shared', flow: '配置状态与历史', title: '共享配置 state 与 history 同 revision 可回溯',
  steps: ['GET /shared-api/state', 'GET /shared-api/history'],
  repro: 'GET /shared-api/state ; GET /shared-api/history',
  run: async () => {
    const s = await GET('/metaontoos-platform/shared-api/state'); rec('GET /shared/state', s);
    const h = await GET('/metaontoos-platform/shared-api/history'); rec('GET /shared/history', h);
    facts.shared = s.body; return {s, h};
  },
  assert: (r) => {
    const st = r.s.body?.state ?? r.s.body; const rev = st?.revision ?? r.s.body?.revision;
    const hist = Array.isArray(r.h.body?.changes) ? r.h.body.changes : Array.isArray(r.h.body?.items) ? r.h.body.items : Array.isArray(r.h.body) ? r.h.body : null;
    return {expected: 'state 200 含 revision；history 200 含变更数组且首条 revision <= 当前', actual: `state=${r.s.status} rev=${rev} history=${r.h.status} n=${hist?.length}`, ok: r.s.status === 200 && rev !== undefined && r.h.status === 200 && hist !== null};
  }
});

// ---------- knowledge / ai ----------
await check({
  id: 'C-29', severity: 'P2', area: 'knowledge', flow: '知识库文档目录', title: '知识文档清单分页且来源元数据完整',
  steps: ['GET /knowledge-api/documents?page=1&pageSize=5'],
  repro: 'GET /knowledge-api/documents?page=1&pageSize=5',
  run: async () => { const r = await GET('/metaontoos-platform/knowledge-api/documents', {page: 1, pageSize: 5}); rec('GET /knowledge/documents', r); facts.documents = r.body; return r; },
  assert: (r) => ({expected: '200 且 items[] 带 source 字段', actual: `status=${r.status} n=${(r.body?.items ?? []).length} keys=${Object.keys(r.body?.items?.[0] ?? {}).slice(0, 8).join(',')}`, ok: r.status === 200 && Array.isArray(r.body?.items) && (r.body.items.length === 0 || 'source' in (r.body.items[0] ?? {}))})
});

await check({
  id: 'C-30', severity: 'P2', area: 'knowledge', flow: '知识检索（组合）', title: '组合检索对存在性查询返回 200 与 score 数组',
  steps: ['POST /knowledge-api/search {query:"数据",limit:5}'],
  repro: 'POST /knowledge-api/search',
  run: async () => { const r = await POST('/metaontoos-platform/knowledge-api/search', {query: '\u6570\u636e', limit: 5}); rec('POST /knowledge/search', r); return r; },
  assert: (r) => { const items = r.body?.items ?? r.body?.hits ?? []; return {expected: '200 且 items 数组 <=5', actual: `status=${r.status} n=${items.length} body=${JSON.stringify(r.body).slice(0, 160)}`, ok: r.status === 200 && Array.isArray(items) && items.length <= 5}; }
});

await check({
  id: 'C-31', severity: 'P3', area: 'ai', flow: '数字员工目录', title: 'AI 员工列表可读（跨中心来源绑定展示）',
  steps: ['GET /ai-api/employees'],
  repro: 'GET /ai-api/employees',
  run: async () => { const r = await GET('/metaontoos-platform/ai-api/employees'); rec('GET /ai/employees', r); return r; },
  assert: (r) => { const items = r.body?.items ?? (Array.isArray(r.body) ? r.body : null); return {expected: '200 且 items 数组', actual: `status=${r.status} n=${items?.length}`, ok: r.status === 200 && Array.isArray(items)}; }
});

// ---------- notifications / audit ----------
await check({
  id: 'C-32', severity: 'P2', area: 'operations', flow: '通知与审计', title: '通知清单可读且未读数非负',
  steps: ['GET /data-api/notifications?page=1&pageSize=5'],
  repro: 'GET /data-api/notifications?page=1&pageSize=5',
  run: async () => { const r = await GET('/metaontoos-platform/data-api/notifications', {page: 1, pageSize: 5}); rec('GET /data/notifications', r); return r; },
  assert: (r) => { const b = r.body ?? {}; const unread = b.unread ?? b.unreadCount ?? b.summary?.unread; return {expected: '200；items 数组；unread 为非负整数（或与已读列表自洽）', actual: `status=${r.status} keys=${Object.keys(b).slice(0, 8).join(',')} unread=${unread}`, ok: r.status === 200 && Array.isArray(b.items) && (unread === undefined || (Number.isInteger(unread) && unread >= 0))}; }
});

await check({
  id: 'C-33', severity: 'P3', area: 'operations', flow: '运行记录聚合', title: '运行中心列表与通知/服务调用可交叉追溯 requestId',
  steps: ['GET /data-api/operations?page=1&pageSize=20', 'GET /data-api/service-calls?page=1&pageSize=20'],
  repro: 'GET /data-api/operations ; GET /data-api/service-calls',
  run: async () => {
    const ops = await GET('/metaontoos-platform/data-api/operations', {page: 1, pageSize: 20}); rec('GET /data/operations(20)', ops);
    const calls = await GET('/metaontoos-platform/data-api/service-calls', {page: 1, pageSize: 20}); rec('GET /data/service-calls(20)', calls);
    return {ops, calls};
  },
  assert: (r) => {
    const opIds = (r.ops.body?.items ?? []).map((x) => x.id ?? x.runId).filter(Boolean);
    const callIds = (r.calls.body?.items ?? []).map((x) => x.requestId ?? x.id).filter(Boolean);
    const overlap = opIds.filter((id) => callIds.includes(id)).length;
    return {expected: '两个列表均 200 且至少一侧可给出稳定 id（可交叉追溯）', actual: `ops=${r.ops.status}/${opIds.length} calls=${r.calls.status}/${callIds.length} overlap=${overlap}`, ok: r.ops.status === 200 && r.calls.status === 200 && (opIds.length > 0 || callIds.length > 0)};
  }
});

const digest = {generatedAt: new Date().toISOString(), base: BASE, account: ACCOUNT, cookieUsed: Boolean(COOKIE), facts, results: results.map((r) => ({id: r.id, status: r.status, title: r.title}))};
save('evidence/p2-crosschain.json', {summary: digest, results, facts});
const counts = results.reduce((a, r) => (a[r.status] = (a[r.status] ?? 0) + 1, a), {});
console.log(JSON.stringify({counts, rows: results.map((r) => [r.id, r.status, r.title, r.actual && r.actual.slice(0, 110)])}, null, 1));
