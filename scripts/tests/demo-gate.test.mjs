import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCKING_RULES,
  matchText,
  collectStrings,
  scanPayload,
  objectProbeFor,
  demoObjectProbesFor,
  demoTypesFor,
  pinnedObjectProbesFor,
  parseExpected,
  evaluateCleanliness,
  evaluateConsistency,
  evaluatePublishAvailability,
  summarize,
} from '../demo-gate.mjs';

const probe = (overrides) => ({
  id: 'x', center: '数据中心', label: '样例', method: 'GET', path: '/x', status: 200, ok: true, body: {},
  ...overrides,
});

test('阻断规则命中演示污染样本', () => {
  const cases = [
    ['ZZ-VERIFY-验证对象', 'ZZ'],
    ['文件：ZZ-BLACKBOX-设备台账.csv', 'ZZ'],
    ['TARGET-R7BIG-0001', 'R7BIG'],
    ['r7big-mx2it5ox-iz7sr-#85 多页过滤复测', 'R7BIG'],
    ['R8 验证服务 r8x-svc-mx2pl8ew', 'R8'],
    ['F4 验收员工 23.1', 'F4'],
    ['c8-deny-member-wvz5po', 'C8'],
    ['验收应用-合作伙伴状态', 'ACCEPTANCE'],
    ['ZZ-BLACKBOX-测试员工', 'TEST'],
  ];
  for (const [value, ruleId] of cases) {
    const ids = matchText(value).filter((hit) => hit.severity === 'block').map((hit) => hit.ruleId);
    assert.ok(ids.includes(ruleId), `“${value}” 应命中 ${ruleId}，实际 ${ids.join(',')}`);
  }
});

test('阻断规则不误伤十六进制哈希与正常业务名', () => {
  for (const value of ['object-f4cad2e8-7009-4fe7-81e2-c70c4c7dc118', 'fff4c8e2a1b3d5f7', '演示设备台账', '物料主数据', '供应商准入', '库存情况']) {
    assert.deepEqual(matchText(value).filter((hit) => hit.severity === 'block'), [], `“${value}” 不应命中阻断规则`);
  }
});

test('告警规则单独分级，不升格为阻断', () => {
  const hits = matchText('r3-97-probe');
  assert.ok(hits.some((hit) => hit.ruleId === 'PROBE_VERSION'));
  assert.ok(hits.every((hit) => hit.severity === 'warn'));
});

test('collectStrings 展平嵌套结构并保留字段路径', () => {
  const rows = collectStrings({items: [{name: '物料'}, {nested: {title: '库存'}}], total: 3});
  assert.deepEqual(rows.map((row) => row.path), ['$.items[0].name', '$.items[1].nested.title']);
  assert.deepEqual(rows.map((row) => row.value), ['物料', '库存']);
});

test('scanPayload 返回命中字段、规则与截断值', () => {
  const hits = scanPayload({items: [{name: 'R8 验证服务'}, {name: '物料'}]});
  assert.equal(hits.length, 1);
  assert.equal(hits[0].path, '$.items[0].name');
  assert.equal(hits[0].ruleId, 'R8');
});

test('清洁度：命中阻断即 FAIL，采集失败记 UNVERIFIED，缺中心即未覆盖', () => {
  const fail = evaluateCleanliness([
    probe({id: 'a', body: {items: [{name: 'R8 验证服务'}]}}),
    probe({id: 'b', center: '本体中心'}), probe({id: 'c', center: '应用中心'}), probe({id: 'd', center: 'AI 中心'}),
    probe({id: 'e', center: '共享配置'}), probe({id: 'f', center: '版本列表'}),
  ]);
  assert.equal(fail.status, 'fail');
  assert.equal(fail.hits.length, 1);
  const unverified = evaluateCleanliness([probe({id: 'a', status: 503, ok: false, body: null}), probe({id: 'b', center: '本体中心'})]);
  assert.equal(unverified.status, 'unverified');
  assert.ok(unverified.checks.some((check) => check.id === 'CLEAN-COVERAGE-共享配置'));
});

// ---------------------------------------------------------------- Option A fixtures

const TYPES = [
  {id: 'o-material', name: '物料'}, {id: 'o-inventory', name: '库存情况'}, {id: 'o-warehouse', name: '仓库'},
  {id: 'o-supplier', name: '供应商'}, {id: 'o-po', name: '采购订单主体'}, {id: 'o-pol', name: '采购订单明细'}, {id: 'o-bom', name: 'BOM'},
];
const RELEASES = [
  {objectId: 'o-material', version: '1.1', publication: 'formal'},
  {objectId: 'o-inventory', version: '1.0', publication: 'formal'},
  {objectId: 'o-warehouse', version: '1.0', publication: 'formal'},
  {objectId: 'o-supplier', version: '1.0', publication: 'formal'},
  {objectId: 'o-po', version: '1.0', publication: 'formal'},
  {objectId: 'o-pol', version: '1.0', publication: 'formal'},
  {objectId: 'o-bom', version: '1.0', publication: 'formal'},
];
const activeBody = (version = 'snapshot-8') => ({definition: {modelId: 'demo-ontology', version, objectTypes: TYPES, sections: {releases: RELEASES}}});

function rows(count, field, samples = []) {
  return Array.from({length: count}, (_, index) => {
    const sample = samples.find(([recordId]) => recordId === (field === 'property-poc-material-safety-stock' ? `MAT-${String(1001 + index).padStart(4, '0')}` : `R-${index}`));
    return {recordId: sample?.[0] ?? `R-${index}`, values: {[field]: sample?.[1] ?? 'x'}};
  });
}

const materialRows = () => {
  const list = rows(24, 'property-poc-material-safety-stock');
  list[0] = {recordId: 'MAT-1001', values: {'property-poc-material-safety-stock': '500'}};
  return list;
};
const inventoryRows = () => {
  const list = rows(48, 'property-poc-inv-available');
  list[0] = {recordId: 'INV-0001', values: {'property-poc-inv-available': '700'}};
  list[2] = {recordId: 'INV-0003', values: {'property-poc-inv-available': '22'}};
  list[3] = {recordId: 'INV-0004', values: {'property-poc-inv-available': '12'}};
  return list;
};
const supplierRows = () => {
  const list = rows(8, 'property-poc-supplier-grade');
  list[0] = {recordId: 'SUP-001', values: {'property-poc-supplier-grade': 'A'}};
  return list;
};

const releaseProbe = (key, count, {version = key === '物料' ? '1.1' : '1.0', typeId = TYPES.find((type) => type.name.startsWith(key))?.id, ok = true, body = null} = {}) => probe({
  id: `demo-object-${key}`, center: '数据中心', label: `release 数据面 · ${key} v${version}`,
  method: 'POST', path: '/ontology-api/objects/query', objectId: typeId, typeKey: key, releaseVersion: version,
  ok, body: ok ? (body ?? {matchingCount: count, rows: key === '物料' ? materialRows() : key === '库存' ? inventoryRows() : key === '供应商' ? supplierRows() : []}) : null,
});
const baselineProbe = (id, count) => probe({id: `release-baseline-${id}`, objectId: id, body: {matchingCount: count}, ok: true});
const pinnedProbe = (key, version, count) => probe({id: `pinned-object-${key}-${version}`, body: {matchingCount: count}});
const identityProbe = (id, decision, hiddenFields = []) => probe({id, method: 'POST', path: '/shared-api/evaluate', body: {decision, hiddenFields}});
const sharedState = () => probe({
  id: 'shared-state', center: '共享配置',
  body: {state: {groups: [{id: 'demo-operations', roleIds: []}, {id: 'demo-procurement', roleIds: []}], roles: [{id: 'demo-role-planner', effective: {grants: [{actions: ['read']}]}}]}},
});

const baseProbes = (overrides = {}) => {
  const map = {
    'ontology-active': probe({id: 'ontology-active', center: '本体中心', body: activeBody()}),
    'registration-context': probe({id: 'registration-context', center: '本体中心', body: {modelId: 'demo-ontology', version: 'snapshot-8', revision: 3}}),
    'data-services': probe({id: 'data-services', center: '数据中心', body: {items: ['物料', '库存', '供应商'].map((name, index) => ({
      name: `演示·${name}服务`, status: 'published', definition: {source: {kind: 'semantic', modelVersion: '1.0', typeId: ['o-material', 'o-inventory', 'o-supplier'][index]}},
    }))}}),
    'apps': probe({id: 'apps', center: '应用中心', body: {items: [{status: 'published'}, {status: 'published'}, {status: 'published'}]}}),
    'demo-object-物料': releaseProbe('物料', 24),
    'demo-object-库存': releaseProbe('库存', 48),
    'demo-object-供应商': releaseProbe('供应商', 8),
    'baseline-relations': probe({id: 'baseline-relations', body: {total: 216}}),
    'pinned-object-物料-1.0': pinnedProbe('物料', '1.0', 24),
    'pinned-object-库存-1.0': pinnedProbe('库存', '1.0', 48),
    'pinned-object-供应商-1.0': pinnedProbe('供应商', '1.0', 8),
    'identity-demo-admin': identityProbe('identity-demo-admin', 'allow'),
    'identity-demo-planner': identityProbe('identity-demo-planner', 'deny'),
    'identity-demo-warehouse': identityProbe('identity-demo-warehouse', 'deny'),
    'identity-demo-buyer': identityProbe('identity-demo-buyer', 'deny'),
    'identity-demo-viewer-data-read': identityProbe('identity-demo-viewer-data-read', 'allow', ['property-poc-material-safety-stock']),
    'shared-state': sharedState(),
    ...Object.fromEntries([['o-material', 24], ['o-inventory', 48], ['o-warehouse', 2], ['o-supplier', 8], ['o-po', 8], ['o-pol', 24], ['o-bom', 32]].map(([id, count]) => [`release-baseline-${id}`, baselineProbe(id, count)])),
    ...overrides,
  };
  return Object.values(map);
};

test('一致性：active 1.1 + release 数据面 24/48/8 通过；旧语义面 0 不再误报（红转绿）', () => {
  const result = evaluateConsistency(baseProbes({
    // 旧读取面：发布 1.1 后语义实例面 0（dress v3 误报来源）——新判定不得再读它。
    'semantic-objects': probe({id: 'semantic-objects', body: {total: 0}}),
    'semantic-catalog': probe({id: 'semantic-catalog', body: {models: [{model: {modelId: 'demo-ontology', version: 'snapshot-8'}, workspaceActive: true}]}}),
  }));
  assert.equal(result.status, 'pass', JSON.stringify(result.checks.filter((check) => check.status !== 'pass')));
  const c3 = result.checks.find((check) => check.id === 'CONSIST-C3');
  assert.equal(c3.status, 'pass');
  assert.match(c3.detail, /物料@1\.1=24/);
  assert.match(c3.detail, /146 对象 \/ 216 关系/);
});

test('一致性：C3 任一对象 release 计数为 0 即 FAIL', () => {
  const result = evaluateConsistency(baseProbes({'demo-object-物料': releaseProbe('物料', 0)}));
  const c3 = result.checks.find((check) => check.id === 'CONSIST-C3');
  assert.equal(c3.status, 'fail');
  assert.match(c3.detail, /物料@1\.1=0/);
});

test('一致性：C4 服务未显式 pin 1.0 或 pin 数据不一致即 FAIL', () => {
  const result = evaluateConsistency(baseProbes({
    'data-services': probe({id: 'data-services', body: {items: [{name: '物料服务', status: 'published', definition: {source: {kind: 'semantic', modelVersion: '1.1'}}}]}}),
  }));
  const c4 = result.checks.find((check) => check.id === 'CONSIST-C4');
  assert.equal(c4.status, 'fail');
  assert.match(c4.detail, /1\.1/);
  const mismatch = evaluateConsistency(baseProbes({'pinned-object-物料-1.0': pinnedProbe('物料', '1.0', 0)}));
  assert.equal(mismatch.checks.find((check) => check.id === 'CONSIST-C4').status, 'fail');
});

test('一致性：C7 平台状态 80 行非空与基线样本', () => {
  const pass = evaluateConsistency(baseProbes());
  assert.equal(pass.checks.find((check) => check.id === 'CONSIST-C7').status, 'pass');
  const nulls = materialRows().map((row) => ({...row, values: {'property-poc-material-safety-stock': null}}));
  const fail = evaluateConsistency(baseProbes({'demo-object-物料': releaseProbe('物料', 24, {body: {matchingCount: 24, rows: nulls}})}));
  assert.equal(fail.checks.find((check) => check.id === 'CONSIST-C7').status, 'fail');
  const wrongSample = materialRows(); wrongSample[0] = {recordId: 'MAT-1001', values: {'property-poc-material-safety-stock': '0'}};
  const sample = evaluateConsistency(baseProbes({'demo-object-物料': releaseProbe('物料', 24, {version: '1.0', body: {matchingCount: 24, rows: wrongSample}})}));
  assert.equal(sample.checks.find((check) => check.id === 'CONSIST-C7').status, 'fail');
});

test('一致性：C8 权限矩阵 admin allow / planner warehouse deny / buyer deny / viewer 掩码', () => {
  const pass = evaluateConsistency(baseProbes());
  assert.equal(pass.checks.find((check) => check.id === 'CONSIST-C8').status, 'pass');
  const fail = evaluateConsistency(baseProbes({'identity-demo-planner': identityProbe('identity-demo-planner', 'allow')}));
  assert.equal(fail.checks.find((check) => check.id === 'CONSIST-C8').status, 'fail');
  const noMask = evaluateConsistency(baseProbes({'identity-demo-viewer-data-read': identityProbe('identity-demo-viewer-data-read', 'allow', [])}));
  assert.equal(noMask.checks.find((check) => check.id === 'CONSIST-C8').status, 'fail');
  const groupRole = sharedState();
  groupRole.body.state.groups[0].roleIds = ['administrator'];
  assert.equal(evaluateConsistency(baseProbes({'shared-state': groupRole})).checks.find((check) => check.id === 'CONSIST-C8').status, 'fail');
  const wildcard = sharedState();
  wildcard.body.state.roles = [{id: 'demo-role-planner', effective: {grants: [{resourceId: '*', actions: ['read']}]}}];
  assert.equal(evaluateConsistency(baseProbes({'shared-state': wildcard})).checks.find((check) => check.id === 'CONSIST-C8').status, 'fail');
});

test('一致性：没有生效模型直接 FAIL；应用不足 3 个即 FAIL', () => {
  const noModel = evaluateConsistency(baseProbes({'ontology-active': probe({id: 'ontology-active', status: 503, ok: false, body: {code: 'MODEL_HEAD_UNAVAILABLE'}})}));
  assert.equal(noModel.checks.find((check) => check.id === 'CONSIST-C2').status, 'fail');
  const apps = evaluateConsistency(baseProbes({'apps': probe({id: 'apps', body: {items: [{status: 'published'}]}})}));
  assert.equal(apps.checks.find((check) => check.id === 'CONSIST-C5').status, 'fail');
});

test('汇总：FAIL 优先于 UNVERIFIED，--only 只输出对应部分', () => {
  assert.equal(summarize({status: 'fail', checks: [], hits: []}, {status: 'pass', checks: []}).status, 'fail');
  const only = summarize({status: 'pass', checks: [], hits: []}, {status: 'pass', checks: []}, {only: 'cleanliness'});
  assert.deepEqual(only.parts.map((part) => part.id), ['cleanliness']);
  const publish = {status: 'fail', checks: [{id: 'PUBLISH-01', status: 'fail', detail: 'x'}]};
  assert.deepEqual(summarize({status: 'pass', checks: [], hits: []}, {status: 'pass', checks: []}, {only: 'publish', publish}).parts.map((part) => part.id), ['publish']);
});

test('业务对象首屏查询优先选集工作区生效的模型', () => {
  const query = objectProbeFor({models: [
    {model: {modelId: 'a', version: '1'}, active: true, workspaceActive: false},
    {model: {modelId: 'b', version: '2'}, active: true, workspaceActive: true},
  ]});
  assert.match(query.path, /modelId=b&version=2/);
  assert.equal(objectProbeFor({models: []}), null);
});

test('演示对象与 pin 探针按 release 数据面生成', () => {
  const probes = demoObjectProbesFor(activeBody());
  assert.deepEqual(probes.map((item) => item.id), ['demo-object-物料', 'demo-object-库存', 'demo-object-供应商']);
  assert.equal(probes[0].path, '/ontology-api/objects/query');
  assert.equal(probes[0].body.request.version, '1.1');
  assert.equal(probes[0].body.request.objectId, 'o-material');
  assert.equal(demoObjectProbesFor({definition: {modelId: 'm', version: 'v', objectTypes: []}}).length, 0);
  const pinned = pinnedObjectProbesFor(activeBody(), {items: [
    {name: '物料服务', status: 'published', definition: {source: {kind: 'semantic', modelVersion: '1.0'}}},
    {name: '旧服务', status: 'retired', definition: {source: {kind: 'semantic', modelVersion: '0.9'}}},
  ]});
  assert.equal(pinned.length, 3);
  assert.ok(pinned.every((item) => item.id.endsWith('1.0') && item.body.request.version === '1.0'));
  assert.equal(pinnedObjectProbesFor(activeBody(), {items: []}).length, 0);
  assert.equal(demoTypesFor(activeBody()).length, 3);
});

test('parseExpected 解析并拒绝坏格式', () => {
  const parsed = parseExpected('物料=24,库存=48，供应商=8');
  assert.equal(parsed.error, undefined);
  assert.deepEqual([...parsed.value.entries()], [['物料', 24], ['库存', 48], ['供应商', 8]]);
  assert.match(parseExpected('物料').error, /格式/);
  assert.match(parseExpected('物料=abc').error, /格式/);
});

const publishProbe = (key, count, {version = '1.1'} = {}) => releaseProbe(key, count, {version});

test('发布后门禁：release 数据面 24/48/8 + pin 1.0 通过', () => {
  const expected = parseExpected('物料=24,库存=48,供应商=8').value;
  const result = evaluatePublishAvailability([
    publishProbe('物料', 24), publishProbe('库存', 48, {version: '1.0'}), publishProbe('供应商', 8, {version: '1.0'}),
    pinnedProbe('物料', '1.0', 24), pinnedProbe('库存', '1.0', 48), pinnedProbe('供应商', '1.0', 8),
  ], expected);
  assert.equal(result.status, 'pass');
  const first = result.checks.find((check) => check.id === 'PUBLISH-01');
  assert.match(first.detail, /物料=24\/期望24/);
  const second = result.checks.find((check) => check.id === 'PUBLISH-02');
  assert.match(second.detail, /物料@1\.0=24/);
});

test('发布后门禁：任何一项 0 或与期望不一致即 FAIL', () => {
  const expected = parseExpected('物料=24,库存=48,供应商=8').value;
  const zero = evaluatePublishAvailability([publishProbe('物料', 0), publishProbe('库存', 48), publishProbe('供应商', 8)], expected);
  assert.equal(zero.checks.find((check) => check.id === 'PUBLISH-01').status, 'fail');
  assert.match(zero.checks.find((check) => check.id === 'PUBLISH-01').detail, /读 0/);
  const mismatch = evaluatePublishAvailability([publishProbe('物料', 24), publishProbe('库存', 48), publishProbe('供应商', 9)], expected);
  assert.equal(mismatch.checks.find((check) => check.id === 'PUBLISH-01').status, 'fail');
});

test('发布后门禁：缺探针/缺期望值不当作通过', () => {
  assert.equal(evaluatePublishAvailability([], new Map([['物料', 24]])).status, 'unverified');
  const noExpectation = evaluatePublishAvailability([publishProbe('物料', 24), publishProbe('库存', 48), publishProbe('供应商', 8)]);
  assert.equal(noExpectation.status, 'pass');
  assert.match(noExpectation.checks.find((check) => check.id === 'PUBLISH-01').detail, /未提供期望计数/);
});
