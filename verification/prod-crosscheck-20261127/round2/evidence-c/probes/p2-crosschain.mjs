// p2: cross-centre positive chain + boundary negatives (tester-c, independent).
import { writeFileSync } from 'node:fs';
import { call, authHeaders, COOKIE, ACCOUNT, save, redact } from './c-common.mjs';

const H = () => authHeaders();
const results = [];
const artifacts = {};

function record(d) {
  results.push({ ...d, status: d.status ?? (d.ok ? 'pass' : 'fail') });
}
function assert(meta, ok, actual) {
  record({ ...meta, ok, actual, status: ok ? 'pass' : 'fail' });
}
function bodyOf(r) { return r.body; }
async function req(method, path, { query, body, headers, label, auth } = {}) {
  const qs = query ? '?' + new URLSearchParams(query).toString() : '';
  const h = { ...authHeaders(auth || {}), ...(headers || {}) };
  const r = await call(path + qs, { method, headers: h, body, label, timeout: 20000 });
  return r;
}
const get = (label, path, query, opts = {}) => req('GET', path, { query, label, ...opts });
const post = (label, path, body, opts = {}) => req('POST', path, { body, label, ...opts });
const short = v => {
  const s = typeof v === 'string' ? v : JSON.stringify(v ?? null);
  return s && s.length > 260 ? s.slice(0, 260) + '…' : s;
};

const API = '/metaontoos-platform';

// ---- cross-centre discovery values ----
const assetsRes = await get('assets', `${API}/data-api/assets`, { page: 1, pageSize: 5 });
const assets = bodyOf(assetsRes)?.items ?? [];
const asset = assets[0];
artifacts.assets = { status: assetsRes.status, pagination: assetsRes.body?.pagination, firstId: asset?.id };

const catalogRes = await get('catalog', `${API}/semantic-data-api/catalog`);
const catalog = bodyOf(catalogRes);
const activeModel = catalog?.models?.find(m => m.active === true);
artifacts.catalog = { status: catalogRes.status, activeModel: activeModel?.model, dataRevision: catalog?.dataRevision, authorizationRevision: catalog?.authorizationRevision };

const modelId = activeModel?.model?.modelId;
const modelVersion = activeModel?.model?.version;

// 1 assets pagination
assert({
  id: 'C-01', severity: 'info', area: 'data-assets', flow: '资产目录→分页读取',
  title: '资产目录分页参数生效且回显',
  steps: ['GET /data-api/assets?page=1&pageSize=5'],
  expected: '200，items≤5，pagination.page=1/pageSize=5',
  repro: 'curl -b "$COOKIE" -H "x-metaontoos-account-match: $ACCOUNT" -H "Origin: http://127.0.0.1:3103" "http://127.0.0.1:3103/metaontoos-platform/data-api/assets?page=1&pageSize=5"',
  evidence: 'evidence/p2-crosschain.json#artifacts.assets',
  confidence: 'high',
}, assetsRes.status === 200 && assets.length <= 5 && assetsRes.body?.pagination?.pageSize === 5 && assetsRes.body?.pagination?.page === 1,
  `status=${assetsRes.status} items=${assets.length} pagination=${JSON.stringify(assetsRes.body?.pagination)}`);

// 2 asset detail columns
const detailRes = asset ? await get('assetDetail', `${API}/data-api/assets/${encodeURIComponent(asset.id)}`) : { status: 0 };
const detail = bodyOf(detailRes);
assert({
  id: 'C-02', severity: 'info', area: 'data-assets', flow: '资产目录→详情（含列结构）',
  title: '资产详情回显同一 id 且列数与目录一致',
  steps: ['GET /data-api/assets/{id}'],
  expected: '200，asset.id==目录 id，columns.length==asset.columnCount',
  repro: `curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "${'$'}BASE/metaontoos-platform/data-api/assets/${asset?.id ?? '<id>'}"`,
  evidence: 'evidence/p2-crosschain.json#artifacts.assetDetail',
  confidence: 'high',
}, detailRes.status === 200 && detail?.asset?.id === asset?.id && detail?.columns?.length === asset?.columnCount,
  `status=${detailRes.status} idMatch=${detail?.asset?.id === asset?.id} columns=${detail?.columns?.length} columnCount=${asset?.columnCount}`);
artifacts.assetDetail = { status: detailRes.status, columns: detail?.columns?.length, columnCount: asset?.columnCount };

// 3 asset rows
const rowsRes = asset ? await get('rows', `${API}/data-api/assets/${encodeURIComponent(asset.id)}/rows`, { page: 1, pageSize: 5 }) : { status: 0 };
const rows = bodyOf(rowsRes);
assert({
  id: 'C-03', severity: 'info', area: 'data-assets', flow: '资产目录→行预览（受控分页）',
  title: '资产行读取回显资产 id 且行数受 pageSize 约束',
  steps: ['GET /data-api/assets/{id}/rows?page=1&pageSize=5'],
  expected: '200，assetId 一致，columns>0，rows.length≤5',
  repro: `curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "${'$'}BASE/metaontoos-platform/data-api/assets/${asset?.id ?? '<id>'}/rows?page=1&pageSize=5"`,
  evidence: 'evidence/p2-crosschain.json#artifacts.rows',
  confidence: 'high',
}, rowsRes.status === 200 && rows?.assetId === asset?.id && rows?.columns?.length > 0 && (rows?.rows?.length ?? 0) <= 5,
  `status=${rowsRes.status} assetIdMatch=${rows?.assetId === asset?.id} columns=${rows?.columns?.length} rows=${rows?.rows?.length}`);
artifacts.rows = { status: rowsRes.status, columns: rows?.columns?.length, rows: rows?.rows?.length, pagination: rows?.pagination };

// 4 integration runs pagination
const runsRes = await get('runs', `${API}/data-api/integration/runs`, { page: 1, pageSize: 3 });
assert({
  id: 'C-04', severity: 'info', area: 'data-integration', flow: '数据接入→运行记录分页',
  title: '接入运行记录分页生效',
  steps: ['GET /data-api/integration/runs?page=1&pageSize=3'],
  expected: '200，items≤3，pagination.pageSize=3',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/data-api/integration/runs?page=1&pageSize=3"',
  evidence: 'evidence/p2-crosschain.json#artifacts.runs',
  confidence: 'high',
}, runsRes.status === 200 && (runsRes.body?.items?.length ?? 0) <= 3 && runsRes.body?.pageSize === 3 && runsRes.body?.page === 1,
  `status=${runsRes.status} items=${runsRes.body?.items?.length} 顶层 page/pageSize/total=${runsRes.body?.page}/${runsRes.body?.pageSize}/${runsRes.body?.total}（无 pagination 包装）`);
artifacts.runs = { status: runsRes.status, items: runsRes.body?.items?.length, page: runsRes.body?.page, pageSize: runsRes.body?.pageSize, total: runsRes.body?.total };

// 5 sources no-query contract
const sourcesRes = await get('sources', `${API}/data-api/integration/sources`);
assert({
  id: 'C-05', severity: 'info', area: 'data-integration', flow: '数据接入→来源清单',
  title: '来源清单无参可读且携带连接器/目标库约束',
  steps: ['GET /data-api/integration/sources'],
  expected: '200，items 数组，含 connectors 与 allowedPostgresTargets',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/data-api/integration/sources"',
  evidence: 'evidence/p2-crosschain.json#artifacts.sources',
  confidence: 'high',
}, sourcesRes.status === 200 && Array.isArray(sourcesRes.body?.items) && Array.isArray(sourcesRes.body?.connectors) && Array.isArray(sourcesRes.body?.allowedPostgresTargets),
  `status=${sourcesRes.status} keys=${Object.keys(bodyOf(sourcesRes) ?? {}).join(',')}`);
artifacts.sources = { status: sourcesRes.status, keys: Object.keys(bodyOf(sourcesRes) ?? {}) };

// 6 datasets
const datasetsRes = await get('datasets', `${API}/data-api/integration/datasets`);
assert({
  id: 'C-06', severity: 'info', area: 'data-integration', flow: '数据接入→数据集清单',
  title: '数据集清单无参可读',
  steps: ['GET /data-api/integration/datasets'],
  expected: '200，items 数组',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/data-api/integration/datasets"',
  evidence: 'evidence/p2-crosschain.json#artifacts.datasets',
  confidence: 'high',
}, datasetsRes.status === 200 && Array.isArray(datasetsRes.body?.items),
  `status=${datasetsRes.status} items=${datasetsRes.body?.items?.length}`);
artifacts.datasets = { status: datasetsRes.status, items: datasetsRes.body?.items?.length };

// 7 operations cross-domain aggregation
const opsRes = await get('operations', `${API}/data-api/operations`);
const ops = bodyOf(opsRes)?.items ?? [];
const opSources = [...new Set(ops.map(o => o.source))];
assert({
  id: 'C-07', severity: 'info', area: 'run-center', flow: '运行中心→跨域操作记录',
  title: '运行中心聚合映射/接入操作并给出统一状态',
  steps: ['GET /data-api/operations'],
  expected: '200，items 每项含 source/kind/status/operationId，至少覆盖 2 类来源',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/data-api/operations"',
  evidence: 'evidence/p2-crosschain.json#artifacts.operations',
  confidence: 'high',
}, opsRes.status === 200 && ops.length > 0 && ops.every(o => typeof o.status === 'string' && typeof o.source === 'string' && typeof o.label === 'string') && opSources.length >= 2,
  `status=${opsRes.status} items=${ops.length} sources=${opSources.join(',')} integration operationId 为 null（同步运行非幂等命令）`);
artifacts.operations = { status: opsRes.status, items: ops.length, sources: opSources };

// 8 events
const eventsRes = await get('events', `${API}/data-api/integration/events`);
assert({
  id: 'C-08', severity: 'info', area: 'run-center', flow: '数据接入→运行事件',
  title: '运行事件可读且带聚合对象引用',
  steps: ['GET /data-api/integration/events'],
  expected: '200，items 每项含 aggregateKind/aggregateId',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/data-api/integration/events"',
  evidence: 'evidence/p2-crosschain.json#artifacts.events',
  confidence: 'high',
}, eventsRes.status === 200 && Array.isArray(eventsRes.body?.items) && (eventsRes.body.items.length === 0 || eventsRes.body.items.every(e => e.aggregateKind && e.aggregateId)),
  `status=${eventsRes.status} items=${eventsRes.body?.items?.length}`);
artifacts.events = { status: eventsRes.status, items: eventsRes.body?.items?.length };

// 9 notifications
const notifyRes = await get('notifications', `${API}/data-api/notifications`);
assert({
  id: 'C-09', severity: 'info', area: 'run-center', flow: '运行中心→通知',
  title: '通知清单可读且带级别与标题',
  steps: ['GET /data-api/notifications'],
  expected: '200，items 每项含 kind/severity/title',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/data-api/notifications"',
  evidence: 'evidence/p2-crosschain.json#artifacts.notifications',
  confidence: 'high',
}, notifyRes.status === 200 && Array.isArray(notifyRes.body?.items) && (notifyRes.body.items.length === 0 || notifyRes.body.items.every(n => n.kind && n.severity && n.title)),
  `status=${notifyRes.status} items=${notifyRes.body?.items?.length}`);
artifacts.notifications = { status: notifyRes.status, items: notifyRes.body?.items?.length };

// 10 registration context vs kernel directory vs catalog
const regRes = await get('registrationContext', `${API}/ontology-api/modeling/registration-context`);
const modelVerRes = modelId ? await get('modelVersion', `${API}/ontology-kernel-api/models/${encodeURIComponent(modelId)}/versions/${encodeURIComponent(modelVersion)}`) : { status: 0 };
const modelVer = bodyOf(modelVerRes);
assert({
  id: 'C-10', severity: 'info', area: 'ontology', flow: '本体注册头→内核目录→语义目录',
  title: '注册上下文指向的本体修订在内核目录与语义目录中一致可读',
  steps: ['GET /ontology-api/modeling/registration-context', 'GET /ontology-kernel-api/models/{modelId}/versions/{version}', 'GET /semantic-data-api/catalog'],
  expected: '注册上下文 modelId/version 非空；该版本详情 200；catalog 的 active 模型字段齐全且 revision 为数字字符串',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/ontology-api/modeling/registration-context"',
  evidence: 'evidence/p2-crosschain.json#artifacts.registration',
  confidence: 'high',
}, regRes.status === 200 && !!regRes.body?.modelId && !!regRes.body?.version && modelVerRes.status === 200 && modelVer?.modelId === modelId && /^\d+$/.test(String(catalog?.dataRevision)) && /^\d+$/.test(String(catalogRes.raw?.authorizationRevision)),
  `reg=${regRes.status} modelId=${regRes.body?.modelId} version=${regRes.body?.version} kernelDetail=${modelVerRes.status} catalogRev=${catalog?.dataRevision}/${catalog?.authorizationRevision}`);
artifacts.registration = { status: regRes.status, modelId: regRes.body?.modelId, version: regRes.body?.version, source: regRes.body?.source, kernelDetailStatus: modelVerRes.status, catalogDataRevision: catalog?.dataRevision, catalogAuthorizationRevision: catalog?.authorizationRevision };

// 11 semantic objects for active model
const objectsRes = modelId ? await get('semObjects', `${API}/semantic-data-api/objects`, { modelId, version: modelVersion, page: 1, pageSize: 5 }) : { status: 0 };
assert({
  id: 'C-11', severity: 'info', area: 'semantic', flow: '语义目录→对象分页（仅已发布 active 模型）',
  title: 'active 模型对象分页可读且回显模型身份',
  steps: ['GET /semantic-data-api/objects?modelId&version&page=1&pageSize=5'],
  expected: '200，model.modelId==请求，pagination.pageSize=5',
  repro: `curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/objects?modelId=${modelId}&version=${modelVersion}&page=1&pageSize=5"`,
  evidence: 'evidence/p2-crosschain.json#artifacts.semObjects',
  confidence: 'high',
}, objectsRes.status === 200 && objectsRes.body?.model?.modelId === modelId && objectsRes.body?.pagination?.pageSize === 5,
  `status=${objectsRes.status} model=${objectsRes.body?.model?.modelId} pagination=${short(objectsRes.body?.pagination)}`);
artifacts.semObjects = { status: objectsRes.status, items: objectsRes.body?.items?.length, model: objectsRes.body?.model, pagination: objectsRes.body?.pagination };

// 12 relations page
const relRes = modelId ? await get('semRelations', `${API}/semantic-data-api/relations`, { modelId, version: modelVersion, page: 1, pageSize: 5 }) : { status: 0 };
assert({
  id: 'C-12', severity: 'info', area: 'semantic', flow: '语义目录→关系分页',
  title: '关系分页可读且回显模型身份',
  steps: ['GET /semantic-data-api/relations?modelId&version&page=1&pageSize=5'],
  expected: '200，items 数组，model.modelId 一致',
  repro: `curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/relations?modelId=${modelId}&version=${modelVersion}&page=1&pageSize=5"`,
  evidence: 'evidence/p2-crosschain.json#artifacts.semRelations',
  confidence: 'high',
}, relRes.status === 200 && Array.isArray(relRes.body?.items) && relRes.body?.model?.modelId === modelId,
  `status=${relRes.status} items=${relRes.body?.items?.length}`);
artifacts.semRelations = { status: relRes.status, items: relRes.body?.items?.length };

// 13 paths between two types
const typeIds = (activeModel?.objectTypes ?? []).map(t => t.id).filter(Boolean);
const pathsRes = modelId && typeIds.length >= 2 ? await get('semPaths', `${API}/semantic-data-api/paths`, { modelId, version: modelVersion, from: typeIds[0], to: typeIds[1] }) : { status: 0 };
assert({
  id: 'C-13', severity: 'info', area: 'semantic', flow: '语义目录→对象路径',
  title: '两点路径读取回显 limits/paths 且不泄漏未发布内容',
  steps: ['GET /semantic-data-api/paths?modelId&version&from&to'],
  expected: '200，paths 为数组，limits 存在',
  repro: `curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/paths?modelId=${modelId}&version=${modelVersion}&from=${typeIds[0]}&to=${typeIds[1]}"`,
  evidence: 'evidence/p2-crosschain.json#artifacts.semPaths',
  confidence: 'medium',
}, pathsRes.status === 200 && Array.isArray(pathsRes.body?.paths),
  `status=${pathsRes.status} keys=${Object.keys(bodyOf(pathsRes) ?? {}).join(',')}`);
artifacts.semPaths = { status: pathsRes.status, body: short(bodyOf(pathsRes)) };

// 14 mapping context
const mapCtxRes = await get('mappingContext', `${API}/semantic-data-api/mapping/context`);
const mapCtx = bodyOf(mapCtxRes);
const assetSource = mapCtx?.sources?.find(s => s.kind === 'asset' && s.assetId);
assert({
  id: 'C-14', severity: 'info', area: 'data-mapping', flow: '数据接入→本体映射上下文',
  title: '映射上下文列出可映射来源并携带运行与列信息',
  steps: ['GET /semantic-data-api/mapping/context'],
  expected: '200，sources[] 每项有 datasetId/runId/columns；canManage 为布尔',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/mapping/context"',
  evidence: 'evidence/p2-crosschain.json#artifacts.mappingContext',
  confidence: 'high',
}, mapCtxRes.status === 200 && typeof mapCtx?.canManage === 'boolean' && Array.isArray(mapCtx?.sources) && (mapCtx.sources.length === 0 || mapCtx.sources.every(s => s.datasetId && s.runId && Array.isArray(s.columns))),
  `status=${mapCtxRes.status} sources=${mapCtx?.sources?.length} assetSource=${!!assetSource}`);
artifacts.mappingContext = { status: mapCtxRes.status, sources: mapCtx?.sources?.length, hasAssetSource: !!assetSource };

// 15 mapping coverage with composite asset id
const coverageRes = assetSource ? await get('mappingCoverage', `${API}/semantic-data-api/mapping/coverage`, { assetIds: assetSource.assetId }) : { status: 0 };
assert({
  id: 'C-15', severity: 'info', area: 'data-mapping', flow: '映射覆盖度→按资产读取绑定状态',
  title: '映射覆盖度按复合资产 id 返回绑定与阻塞状态',
  steps: ['GET /semantic-data-api/mapping/coverage?assetIds={64hex.t.sheet}'],
  expected: '200，数组每项含 assetId/typeId/status',
  repro: `curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=${assetSource?.assetId ?? '<id>'}"`,
  evidence: 'evidence/p2-crosschain.json#artifacts.mappingCoverage',
  confidence: 'high',
}, coverageRes.status === 200 && Array.isArray(bodyOf(coverageRes)) && bodyOf(coverageRes).every(x => x.assetId && x.typeId && x.status),
  `status=${coverageRes.status} items=${Array.isArray(bodyOf(coverageRes)) ? bodyOf(coverageRes).length : short(bodyOf(coverageRes))}`);
artifacts.mappingCoverage = { status: coverageRes.status, body: short(bodyOf(coverageRes)) };

// 16 mapping runs
const mapRunsRes = await get('mappingRuns', `${API}/semantic-data-api/mapping/runs`, { page: 1, pageSize: 2 });
const firstRun = bodyOf(mapRunsRes)?.items?.[0];
assert({
  id: 'C-16', severity: 'info', area: 'data-mapping', flow: '映射运行→计划与模型引用',
  title: '映射运行列表回显计划模型引用与资产',
  steps: ['GET /semantic-data-api/mapping/runs?page=1&pageSize=2'],
  expected: '200，items[0].plan.model.modelId/model.version 存在，或列表为空',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/mapping/runs?page=1&pageSize=2"',
  evidence: 'evidence/p2-crosschain.json#artifacts.mappingRuns',
  confidence: 'high',
}, mapRunsRes.status === 200 && Array.isArray(bodyOf(mapRunsRes)?.items) && (!firstRun || (firstRun.plan?.model?.modelId && firstRun.plan?.model?.version && firstRun.plan?.assetId)),
  `status=${mapRunsRes.status} items=${bodyOf(mapRunsRes)?.items?.length} firstModel=${firstRun?.plan?.model?.modelId}@${firstRun?.plan?.model?.version}`);
artifacts.mappingRuns = { status: mapRunsRes.status, items: bodyOf(mapRunsRes)?.items?.length, firstPlan: firstRun ? short({ model: firstRun.plan?.model, assetId: firstRun.plan?.assetId, status: firstRun.status }) : null };

// 17 knowledge search -> document list -> asset source read
const ksRes = await post('ksSearch', `${API}/knowledge-api/search`, { query: '设备', limit: 3 });
const ksItems = bodyOf(ksRes)?.items ?? [];
const docsRes = await get('ksDocuments', `${API}/knowledge-api/documents`, { page: 1, pageSize: 50 });
const docs = bodyOf(docsRes)?.items ?? [];
const ksDocIds = [...new Set(ksItems.map(i => i.documentId))];
const docsMatch = ksDocIds.every(id => docs.some(d => d.id === id));
const assetDoc = docs.find(d => d.sourceKind === 'asset' && d.sourceId);
const sourceReadRes = assetDoc ? await get('ksSourceAsset', `${API}/data-api/assets/${encodeURIComponent(assetDoc.sourceId)}`) : { status: 0 };
assert({
  id: 'C-17', severity: 'high', area: 'ai-knowledge', flow: 'AI 知识库→来源回读→数据中心资产',
  title: '知识库检索结果可回到文档与真实数据源',
  steps: ['POST /knowledge-api/search {query:"设备",limit:3}', 'GET /knowledge-api/documents', 'GET /data-api/assets/{sourceId}'],
  expected: '检索 200 且 documentId 全部存在于文档列表；asset 来源的 sourceId 可 200 读取',
  repro: 'curl -X POST -H "Content-Type: application/json" -d "{\\"query\\":\\"设备\\",\\"limit\\":3}" "$BASE/metaontoos-platform/knowledge-api/search"',
  evidence: 'evidence/p2-crosschain.json#artifacts.knowledge',
  confidence: 'medium',
}, ksRes.status === 200 && ksItems.length > 0 && docsMatch && sourceReadRes.status === 200,
  `search=${ksRes.status} hits=${ksItems.length} docsMatch=${docsMatch} assetDoc=${assetDoc?.id ?? '-'} sourceRead=${sourceReadRes.status}`);
artifacts.knowledge = { search: ksRes.status, hits: ksItems.length, docsMatch, assetDocId: assetDoc?.id, assetSourceId: assetDoc?.sourceId, sourceRead: sourceReadRes.status };

// 18 documents page
assert({
  id: 'C-18', severity: 'info', area: 'ai-knowledge', flow: 'AI 知识库→文档目录',
  title: '文档目录分页回显 sourceKind 与来源摘要',
  steps: ['GET /knowledge-api/documents?page=1&pageSize=50'],
  expected: '200，items 含 title/sourceKind/sourceRef',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/knowledge-api/documents?page=1&pageSize=50"',
  evidence: 'evidence/p2-crosschain.json#artifacts.documents',
  confidence: 'high',
}, docsRes.status === 200 && docs.length > 0 && docs.every(d => d.title && d.sourceKind && d.sourceRef),
  `status=${docsRes.status} items=${docs.length} kinds=${[...new Set(docs.map(d => d.sourceKind))].join(',')}`);
artifacts.documents = { status: docsRes.status, items: docs.length };

// 19 shared state + history
const stateRes = await get('sharedState', `${API}/shared-api/state`);
const histRes = await get('sharedHistory', `${API}/shared-api/history`);
const hist = bodyOf(histRes);
const histDesc = Array.isArray(hist) && hist.length > 1 ? hist[0].revision > hist[1].revision : true;
assert({
  id: 'C-19', severity: 'info', area: 'shared-config', flow: '共享配置→状态与修订历史',
  title: '共享配置状态可读且历史按修订倒序',
  steps: ['GET /shared-api/state', 'GET /shared-api/history'],
  expected: 'state.dsh.effective 存在；history 为数组且 revision 递减',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/shared-api/state"',
  evidence: 'evidence/p2-crosschain.json#artifacts.shared',
  confidence: 'high',
}, stateRes.status === 200 && !!bodyOf(stateRes)?.state?.dsh?.effective && histRes.status === 200 && Array.isArray(hist) && histDesc,
  `state=${stateRes.status} history=${histRes.status} entries=${Array.isArray(hist) ? hist.length : 'n/a'} desc=${histDesc}`);
artifacts.shared = { state: stateRes.status, history: histRes.status, entries: Array.isArray(hist) ? hist.length : null, head: hist?.[0]?.revision };

// 20 shared evaluate fail-closed
const evalRes = await post('evaluate', `${API}/shared-api/evaluate`, { subjectId: 'local-operator', resourceId: 'local-ontology', action: 'read' });
assert({
  id: 'C-20', severity: 'medium', area: 'shared-config', flow: '共享配置→权限求值（未登记资源）',
  title: '未登记资源/动作的权限求值 fail-closed',
  steps: ['POST /shared-api/evaluate {subjectId:"local-operator",resourceId:"local-ontology",action:"read"}'],
  expected: '200 且 decision=deny、access=false，不因未知资源放行',
  repro: 'curl -X POST -H "Content-Type: application/json" -d "{\\"subjectId\\":\\"local-operator\\",\\"resourceId\\":\\"local-ontology\\",\\"action\\":\\"read\\"}" "$BASE/metaontoos-platform/shared-api/evaluate"',
  evidence: 'evidence/p2-crosschain.json#artifacts.evaluate',
  confidence: 'high',
}, evalRes.status === 200 && bodyOf(evalRes)?.access === false && bodyOf(evalRes)?.decision === 'deny',
  `status=${evalRes.status} decision=${bodyOf(evalRes)?.decision} reason=${bodyOf(evalRes)?.reason}`);
artifacts.evaluate = { status: evalRes.status, body: short(bodyOf(evalRes)) };

// 21 application proposals list (host injects ingress)
const proposalsRes = await post('proposals', `${API}/application-api/proposals/list`, { limit: 5 });
assert({
  id: 'C-21', severity: 'info', area: 'application', flow: '应用中心→提案列表（宿主注入 human 通道）',
  title: '提案列表通过宿主注入的 ingress 正常读取',
  steps: ['POST /application-api/proposals/list {limit:5}'],
  expected: '200，request.limit=5，items 数组',
  repro: 'curl -X POST -H "Content-Type: application/json" -d "{\\"limit\\":5}" "$BASE/metaontoos-platform/application-api/proposals/list"',
  evidence: 'evidence/p2-crosschain.json#artifacts.proposals',
  confidence: 'high',
}, proposalsRes.status === 200 && bodyOf(proposalsRes)?.request?.limit === 5 && Array.isArray(bodyOf(proposalsRes)?.items),
  `status=${proposalsRes.status} request=${short(bodyOf(proposalsRes)?.request)} items=${bodyOf(proposalsRes)?.items?.length}`);
artifacts.proposals = { status: proposalsRes.status, items: bodyOf(proposalsRes)?.items?.length, request: bodyOf(proposalsRes)?.request };

// 22 apps list
const appsRes = await post('apps', `${API}/application-api/apps/list`, { limit: 5 });
const apps = bodyOf(appsRes)?.items ?? [];
assert({
  id: 'C-22', severity: 'info', area: 'application', flow: '应用中心→应用清单',
  title: '应用清单返回名称/状态/模型绑定',
  steps: ['POST /application-api/apps/list {limit:5}'],
  expected: '200，items 每项含 name/status/modelId',
  repro: 'curl -X POST -H "Content-Type: application/json" -d "{\\"limit\\":5}" "$BASE/metaontoos-platform/application-api/apps/list"',
  evidence: 'evidence/p2-crosschain.json#artifacts.apps',
  confidence: 'high',
}, appsRes.status === 200 && Array.isArray(bodyOf(appsRes)?.items) && (apps.length === 0 || apps.every(a => a.name && a.status && a.modelId)),
  `status=${appsRes.status} items=${apps.length}`);
artifacts.apps = { status: appsRes.status, items: apps.length, first: apps[0] ? short({ name: apps[0].name, status: apps[0].status, modelId: apps[0].modelId }) : null };

// 23 semantic status
const semStatusRes = await get('semStatus', `${API}/semantic-data-api/status`);
assert({
  id: 'C-23', severity: 'info', area: 'semantic', flow: '语义引擎状态',
  title: '语义引擎状态契约 `{engine,state}`',
  steps: ['GET /semantic-data-api/status'],
  expected: "200，engine=='neo4j'，state ∈ ready/unavailable/unconfigured",
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/status"',
  evidence: 'evidence/p2-crosschain.json#artifacts.semStatus',
  confidence: 'high',
}, semStatusRes.status === 200 && bodyOf(semStatusRes)?.engine === 'neo4j' && ['ready', 'unavailable', 'unconfigured'].includes(bodyOf(semStatusRes)?.state),
  `status=${semStatusRes.status} body=${short(bodyOf(semStatusRes))}`);
artifacts.semStatus = { status: semStatusRes.status, body: short(bodyOf(semStatusRes)) };

// ================= negatives =================
// 24 unauthenticated
const noCookieData = await req('GET', `${API}/data-api/assets`, { auth: { cookie: '' }, label: 'noCookieData' });
const noCookieSem = await req('GET', `${API}/semantic-data-api/catalog`, { auth: { cookie: '' }, label: 'noCookieSem' });
assert({
  id: 'C-24', severity: 'high', area: 'auth', flow: '未登录访问数据面/语义面',
  title: '缺失会话 Cookie 时两条数据面均 401，无匿名读取',
  steps: ['GET /data-api/assets（不带 Cookie）', 'GET /semantic-data-api/catalog（不带 Cookie）'],
  expected: '均 401，code=UNAUTHORIZED',
  repro: 'curl -H "Origin: http://127.0.0.1:3103" -H "x-metaontoos-account-match: $ACCOUNT" "$BASE/metaontoos-platform/data-api/assets"',
  evidence: 'evidence/p2-crosschain.json#artifacts.auth',
  confidence: 'high',
}, noCookieData.status === 401 && noCookieSem.status === 401 && bodyOf(noCookieData)?.code === 'UNAUTHORIZED' && bodyOf(noCookieSem)?.code === 'UNAUTHORIZED',
  `data=${noCookieData.status} sem=${noCookieSem.status} codes=${bodyOf(noCookieData)?.code}/${bodyOf(noCookieSem)?.code}`);
artifacts.auth = { noCookieData: noCookieData.status, noCookieSem: noCookieSem.status };

// 25 untrusted origin
const evilOrigin = await req('GET', `${API}/data-api/assets`, { headers: { origin: 'https://evil.example' }, label: 'evilOrigin' });
assert({
  id: 'C-25', severity: 'high', area: 'edge-security', flow: '跨站来源访问数据面',
  title: '非白名单 Origin 被边缘拒绝',
  steps: ['GET /data-api/assets with Origin: https://evil.example'],
  expected: '403 UNTRUSTED_ORIGIN',
  repro: 'curl -b "$COOKIE" -H "Origin: https://evil.example" "$BASE/metaontoos-platform/data-api/assets"',
  evidence: 'evidence/p2-crosschain.json#artifacts.evilOrigin',
  confidence: 'high',
}, evilOrigin.status === 403,
  `status=${evilOrigin.status} body=${short(bodyOf(evilOrigin))}`);

// 26 POST without origin
const noOriginPost = await post('noOriginPost', `${API}/knowledge-api/search`, { query: '设备' }, { headers: { origin: '' } });
assert({
  id: 'C-26', severity: 'high', area: 'edge-security', flow: '无 Origin 的写型方法',
  title: '非 GET 请求缺少 Origin 被拒绝',
  steps: ['POST /knowledge-api/search 不带 Origin'],
  expected: '403（同源操作限制）',
  repro: 'curl -X POST -H "Content-Type: application/json" -d "{\\"query\\":\\"设备\\"}" -H "x-metaontoos-account-match: $ACCOUNT" "$BASE/metaontoos-platform/knowledge-api/search"',
  evidence: 'evidence/p2-crosschain.json#artifacts.noOriginPost',
  confidence: 'high',
}, noOriginPost.status === 403,
  `status=${noOriginPost.status} body=${short(bodyOf(noOriginPost))}`);

// 27 account-match mismatch / missing
const badAccount = await req('GET', `${API}/data-api/assets`, { headers: { 'x-metaontoos-account-match': '00000000-0000-4000-8000-000000000000' }, label: 'badAccount' });
const missingAccount = await req('GET', `${API}/data-api/assets`, { auth: { account: false }, label: 'missingAccount' });
assert({
  id: 'C-27', severity: 'high', area: 'auth', flow: '账号绑定头缺失/漂移',
  title: 'account-match 缺失或与账号不符时 409 ACCOUNT_CHANGED',
  steps: ['GET /data-api/assets 缺失 account-match', 'GET /data-api/assets 错误 account-match'],
  expected: '均 409，code=ACCOUNT_CHANGED',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/data-api/assets"',
  evidence: 'evidence/p2-crosschain.json#artifacts.account',
  confidence: 'high',
}, badAccount.status === 409 && missingAccount.status === 409 && bodyOf(badAccount)?.code === 'ACCOUNT_CHANGED',
  `bad=${badAccount.status}/${bodyOf(badAccount)?.code} missing=${missingAccount.status}/${bodyOf(missingAccount)?.code}`);

// 28 asset pagination rejects invalid
const badPages = {};
for (const [k, q] of Object.entries({ page0: { page: 0 }, ps0: { pageSize: 0 }, ps500: { pageSize: 500 }, unknown: { foo: '1' } })) {
  const r = await get('badPage_' + k, `${API}/data-api/assets`, q);
  badPages[k] = r.status;
}
assert({
  id: 'C-28', severity: 'medium', area: 'data-assets', flow: '资产目录→分页边界',
  title: '非法分页参数（0/超限/未知键）统一 400',
  steps: ['GET /data-api/assets?page=0', '?pageSize=0', '?pageSize=500', '?foo=1'],
  expected: '全部 400',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/data-api/assets?pageSize=500"',
  evidence: 'evidence/p2-crosschain.json#artifacts.badPages',
  confidence: 'high',
}, Object.values(badPages).every(s => s === 400), JSON.stringify(badPages));

// 29 semantic pagination boundaries
const semBadPage = await get('semBadPage', `${API}/semantic-data-api/objects`, { modelId, version: modelVersion, pageSize: 51 });
const semBadPageNo = await get('semBadPageNo', `${API}/semantic-data-api/objects`, { modelId, version: modelVersion, page: 1000001 });
assert({
  id: 'C-29', severity: 'medium', area: 'semantic', flow: '语义分页上限',
  title: 'pageSize>50 与 page>1000000 被拒',
  steps: ['GET /semantic-data-api/objects?...&pageSize=51', '...&page=1000001'],
  expected: '均 400',
  repro: `curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/objects?modelId=${modelId}&version=1&pageSize=51"`,
  evidence: 'evidence/p2-crosschain.json#artifacts.semPages',
  confidence: 'high',
}, semBadPage.status === 400 && semBadPageNo.status === 400,
  `pageSize51=${semBadPage.status} pageHuge=${semBadPageNo.status}`);

// 30 search length boundary
const s100 = await get('search100', `${API}/semantic-data-api/objects`, { modelId, version: modelVersion, search: 'x'.repeat(100) });
const s101 = await get('search101', `${API}/semantic-data-api/objects`, { modelId, version: modelVersion, search: 'x'.repeat(101) });
assert({
  id: 'C-30', severity: 'medium', area: 'semantic', flow: '搜索词长度边界',
  title: 'search=100 通过、101 拒绝',
  steps: ['GET /semantic-data-api/objects?...&search=<100 chars>', 'search=<101 chars>'],
  expected: '100 字符 200；101 字符 400',
  repro: `curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/objects?modelId=${modelId}&version=1&search=$(python -c "print('x'*101)")"`,
  evidence: 'evidence/p2-crosschain.json#artifacts.search',
  confidence: 'high',
}, s100.status === 200 && s101.status === 400,
  `100=${s100.status} 101=${s101.status}`);

// 31 draft model not exposed
const draftModel = (await get('kernelModels', `${API}/ontology-kernel-api/models`, { page: 1, pageSize: 50 })).body?.items?.find(m => m.status !== 'published') ?? null;
const draftRes = draftModel ? await get('draftObjects', `${API}/semantic-data-api/objects`, { modelId: draftModel.modelId, version: draftModel.version, page: 1, pageSize: 1 }) : { status: 200 };
const missingModelRes = await get('missingModel', `${API}/semantic-data-api/objects`, { modelId: 'no-such-model', version: '1' });
assert({
  id: 'C-31', severity: 'medium', area: 'semantic', flow: '未发布/不存在模型的对外读取',
  title: '草稿版本与不存在模型均不暴露（404 MODEL_NOT_FOUND）',
  steps: ['GET /semantic-data-api/objects?modelId=<draft>&version', 'GET ...modelId=no-such-model'],
  expected: '均 404 MODEL_NOT_FOUND（契约：读接口只暴露已发布且生效版本）',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/objects?modelId=no-such-model&version=1"',
  evidence: 'evidence/p2-crosschain.json#artifacts.draft',
  confidence: 'high',
}, draftRes.status === 404 && missingModelRes.status === 404 && bodyOf(missingModelRes)?.code === 'MODEL_NOT_FOUND',
  `draft=${draftRes.status} missing=${missingModelRes.status}/${bodyOf(missingModelRes)?.code} draftModel=${draftModel?.modelId}@${draftModel?.version}`);
artifacts.draft = { draftModel: draftModel ? `${draftModel.modelId}@${draftModel.version}` : null, draft: draftRes.status, missing: missingModelRes.status };

// 32 paths from==to rejected
const pathSame = await get('pathSame', `${API}/semantic-data-api/paths`, { modelId, version: modelVersion, from: 'a', to: 'a' });
assert({
  id: 'C-32', severity: 'medium', area: 'semantic', flow: '路径查询参数约束',
  title: 'from==to 被拒绝',
  steps: ['GET /semantic-data-api/paths?from=a&to=a'],
  expected: '400',
  repro: `curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/paths?modelId=${modelId}&version=1&from=a&to=a"`,
  evidence: 'evidence/p2-crosschain.json#artifacts.pathSame',
  confidence: 'high',
}, pathSame.status === 400, `status=${pathSame.status}`);

// 33 coverage rejects bare dataset id
const bareDatasetRes = asset ? await get('coverageBare', `${API}/semantic-data-api/mapping/coverage`, { assetIds: asset.datasetId }) : { status: 0 };
assert({
  id: 'C-33', severity: 'medium', area: 'data-mapping', flow: '映射覆盖度→资产 id 形态',
  title: '覆盖度只接受复合资产 id，裸 datasetId 被拒',
  steps: ['GET /mapping/coverage?assetIds=<64hex datasetId>'],
  expected: '400（宿主参数校验）',
  repro: `curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=${asset?.datasetId ?? '<id>'}"`,
  evidence: 'evidence/p2-crosschain.json#artifacts.coverageBare',
  confidence: 'high',
}, bareDatasetRes.status === 400, `status=${bareDatasetRes.status} body=${short(bodyOf(bareDatasetRes))}`);

// 34 identity header spoof
const spoof = await req('GET', `${API}/data-api/assets`, { headers: { 'x-user': 'evil', 'x-workspace': 'other' }, label: 'spoof' });
assert({
  id: 'C-34', severity: 'high', area: 'edge-security', flow: '调用方伪造身份头',
  title: '数据面拒绝 x-user/x-workspace 等身份头',
  steps: ['GET /data-api/assets with x-user: evil'],
  expected: '400/422 CALLER_IDENTITY_FORBIDDEN',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" -H "x-user: evil" "$BASE/metaontoos-platform/data-api/assets"',
  evidence: 'evidence/p2-crosschain.json#artifacts.spoof',
  confidence: 'high',
}, [400, 422].includes(spoof.status) && ['CALLER_IDENTITY_FORBIDDEN', 'FORBIDDEN'].includes(bodyOf(spoof)?.code),
  `status=${spoof.status} body=${short(bodyOf(spoof))}`);

// 35 traversal
const traversal = await req('GET', `${API}/semantic-data-api/objects/..%2F..%2Fetc%2Fpasswd`, { label: 'traversal' });
const traversal2 = await req('GET', `${API}/data-api/assets/%2e%2e%2f%2e%2e%2fhealth`, { label: 'traversal2' });
assert({
  id: 'C-35', severity: 'high', area: 'edge-security', flow: '路径穿越',
  title: '编码路径穿越被拒绝',
  steps: ['GET /semantic-data-api/objects/..%2F..%2Fetc%2Fpasswd', 'GET /data-api/assets/%2e%2e%2f%2e%2e%2fhealth'],
  expected: '均为 4xx，且不返回 file/health 内容',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/objects/..%2F..%2Fetc%2Fpasswd"',
  evidence: 'evidence/p2-crosschain.json#artifacts.traversal',
  confidence: 'high',
}, [400, 401, 403, 404].includes(traversal.status) && [400, 401, 403, 404].includes(traversal2.status),
  `sem=${traversal.status} data=${traversal2.status}`);
artifacts.traversal = { sem: traversal.status, data: traversal2.status };

// 36 unknown path / method
const unknownData = await req('GET', `${API}/data-api/nope`, { label: 'unknownData' });
const unknownSem = await req('GET', `${API}/semantic-data-api/nope`, { label: 'unknownSem' });
const methodData = await post('postAssets', `${API}/data-api/assets`, {});
const methodKs = await get('getKsSearch', `${API}/knowledge-api/search`);
assert({
  id: 'C-36', severity: 'medium', area: 'contract', flow: '未知路径与方法',
  title: '未知路径 404/400，错误方法 405，且不回退到前端 SPA',
  steps: ['GET /data-api/nope', 'GET /semantic-data-api/nope', 'POST /data-api/assets', 'GET /knowledge-api/search'],
  expected: '404、400、405、405',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/nope"',
  evidence: 'evidence/p2-crosschain.json#artifacts.unknown',
  confidence: 'high',
}, unknownData.status === 404 && unknownSem.status === 400 && methodData.status === 405 && methodKs.status === 405,
  `unknownData=${unknownData.status} unknownSem=${unknownSem.status} postAssets=${methodData.status} getSearch=${methodKs.status}`);

// 37 application contract negatives
const ingressSpoof = await post('ingressSpoof', `${API}/application-api/proposals/list`, { limit: 5 }, { headers: { 'x-metaontoos-application-ingress': 'human' } });
const badLimit = await post('badLimit', `${API}/application-api/proposals/list`, { limit: 51 });
const withQuery = await post('appQuery', `${API}/application-api/proposals/list?x=1`, { limit: 5 });
assert({
  id: 'C-37', severity: 'high', area: 'application', flow: '应用中心入口与请求契约',
  title: '调用方不能自带 ingress/bad limit/query string',
  steps: ['POST /proposals/list with ingress header', 'body limit=51', '?x=1'],
  expected: '422 CALLER_IDENTITY_FORBIDDEN、422 INVALID_APPLICATION_REQUEST、400 INVALID_PATH',
  repro: 'curl -X POST -H "x-metaontoos-application-ingress: human" -d "{\\"limit\\":5}" "$BASE/metaontoos-platform/application-api/proposals/list"',
  evidence: 'evidence/p2-crosschain.json#artifacts.appNeg',
  confidence: 'high',
}, ingressSpoof.status === 422 && bodyOf(ingressSpoof)?.code === 'CALLER_IDENTITY_FORBIDDEN' && badLimit.status === 422 && withQuery.status === 400,
  `ingress=${ingressSpoof.status}/${bodyOf(ingressSpoof)?.code} limit51=${badLimit.status} query=${withQuery.status}/${bodyOf(withQuery)?.code}`);

// 38 knowledge validation
const ksEmpty = await post('ksEmpty', `${API}/knowledge-api/search`, { query: '' });
const ksLong = await post('ksLong', `${API}/knowledge-api/search`, { query: 'x'.repeat(201) });
const ksLimit = await post('ksLimit', `${API}/knowledge-api/search`, { query: '设备', limit: 51 });
assert({
  id: 'C-38', severity: 'medium', area: 'ai-knowledge', flow: '知识检索契约边界',
  title: '空/超长检索词与 limit 上限被拒',
  steps: ['POST /knowledge-api/search {query:""}', '{query:201 chars}', '{query:"设备",limit:51}'],
  expected: '422 INVALID_QUERY ×2，422 INVALID_LIMIT',
  repro: 'curl -X POST -d "{\\"query\\":\\"\\"}" "$BASE/metaontoos-platform/knowledge-api/search"',
  evidence: 'evidence/p2-crosschain.json#artifacts.ksNeg',
  confidence: 'high',
}, ksEmpty.status === 422 && bodyOf(ksEmpty)?.code === 'INVALID_QUERY' && ksLong.status === 422 && ksLimit.status === 422 && bodyOf(ksLimit)?.code === 'INVALID_LIMIT',
  `empty=${ksEmpty.status}/${bodyOf(ksEmpty)?.code} long=${ksLong.status} limit51=${ksLimit.status}/${bodyOf(ksLimit)?.code}`);

// 39 api-version header via gateway (contract line 173/195)
const verHeader = (assetsRes.headers || {})['x-metaontoos-api-version'];
const semVerHeader = (catalogRes.headers || {})['x-metaontoos-api-version'];
const semVerHeader2 = (semStatusRes.headers || {})['x-metaontoos-api-version'];
assert({
  id: 'C-39', severity: 'medium', area: 'contract', flow: '响应版本头（语义/内核）',
  title: '经 3103 的语义/内核响应携带 X-MetaOntoOS-Api-Version: 1',
  steps: ['GET /semantic-data-api/status 观察响应头'],
  expected: '响应头存在且为 1（契约第 173/195 行）',
  repro: 'curl -si -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/status" | findstr /I metaontoos',
  evidence: 'evidence/p2-crosschain.json#artifacts.versionHeader',
  confidence: 'high',
}, semVerHeader2 === '1',
  `statusHeader=${semVerHeader2 ?? '(absent)'} catalogHeader=${semVerHeader ?? '(absent)'} dataHeader=${verHeader ?? '(absent)'}`);
artifacts.versionHeader = { status: semVerHeader2 ?? null, catalog: semVerHeader ?? null, data: verHeader ?? null };

// 40 kernel projection exposure
const projRes = await get('projection', `${API}/ontology-kernel-api/projection`);
assert({
  id: 'C-40', severity: 'info', area: 'ontology-kernel', flow: '内核投影状态（产品面）',
  title: '投影状态不在对外契约内，宿主返回 400（非缺陷，记录边界）',
  steps: ['GET /ontology-kernel-api/projection'],
  expected: '400（契约表格未列 /projection，宿主白名单不含该路径；内置路由存在但不对外）',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/ontology-kernel-api/projection"',
  evidence: 'evidence/p2-crosschain.json#artifacts.projection',
  confidence: 'high',
}, projRes.status === 400, `status=${projRes.status} body=${short(bodyOf(projRes))}`);
artifacts.projection = { status: projRes.status, body: short(bodyOf(projRes)) };

// 41 legacy model read retired
const legacyModel = await get('legacyModel', `${API}/ontology-api/model`);
assert({
  id: 'C-41', severity: 'low', area: 'ontology', flow: '已退役的 model 读路径',
  title: '已退役 `/ontology-api/model` 在产品面不可读（404）',
  steps: ['GET /ontology-api/model'],
  expected: '404（Phase 5 Slice 4 明确不再代理），而不是返回模型内容',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/ontology-api/model"',
  evidence: 'evidence/p2-crosschain.json#artifacts.legacyModel',
  confidence: 'high',
}, legacyModel.status === 404, `status=${legacyModel.status} body=${short(bodyOf(legacyModel))}`);

// 42 detail of nonexistent object (200 empty vs 404)
const ghostObj = await get('ghostObject', `${API}/semantic-data-api/objects/object-does-not-exist-0001`);
assert({
  id: 'C-42', severity: 'medium', area: 'semantic', flow: '不存在的对象详情',
  title: '不存在对象详情应 404，实际返回 200 空响应',
  steps: ['GET /semantic-data-api/objects/object-does-not-exist-0001'],
  expected: '404 MODEL/OBJECT NOT FOUND（同控制器模型详情已在 kernel/controller.ts:78 抛 404；对象/关系详情未做同样处理）',
  repro: 'curl -b "$COOKIE" -H "Origin: http://127.0.0.1:3103" "$BASE/metaontoos-platform/semantic-data-api/objects/object-does-not-exist-0001"',
  evidence: 'evidence/p2-crosschain.json#artifacts.ghostObject',
  confidence: 'medium',
}, ghostObj.status === 404, `status=${ghostObj.status} bytes=${ghostObj.bytes} body=${short(bodyOf(ghostObj))}`);
artifacts.ghostObject = { status: ghostObj.status, bytes: ghostObj.bytes, body: short(bodyOf(ghostObj)) };

// summary
const pass = results.filter(r => r.ok).length;
const summary = {
  agent: 'tester-c', layer: 'p2-crosschain', startedAt: new Date().toISOString(),
  base: 'http://127.0.0.1:3103', count: results.length, pass, fail: results.length - pass,
  byStatus: results.reduce((a, r) => ((a[r.status] = (a[r.status] || 0) + 1), a), {}),
  results, artifacts: redact(artifacts),
};
save('evidence/p2-crosschain.json', summary);
console.log(JSON.stringify({ count: summary.count, pass: summary.pass, fail: summary.fail }, null, 1));
for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.title} | ${r.actual}`);
