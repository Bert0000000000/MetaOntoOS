import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCKING_RULES,
  matchText,
  collectStrings,
  scanPayload,
  objectProbeFor,
  demoObjectProbesFor,
  evaluateCleanliness,
  evaluateConsistency,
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
  for (const value of [
    'object-f4cad2e8-7009-4fe7-81e2-c70c4c7dc118',
    'fff4c8e2a1b3d5f7',
    '演示设备台账',
    '物料主数据',
    '供应商准入',
    '库存情况',
  ]) {
    const hits = matchText(value).filter((hit) => hit.severity === 'block');
    assert.deepEqual(hits, [], `“${value}” 不应命中阻断规则：${hits.map((hit) => hit.ruleId).join(',')}`);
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
  assert.equal(hits[0].severity, 'block');
});

test('清洁度：命中阻断即 FAIL，并给出中心/字段证据', () => {
  const result = evaluateCleanliness([
    probe({id: 'a', center: '数据中心', body: {items: [{name: 'R8 验证服务'}]}}),
    probe({id: 'b', center: '本体中心', body: {items: [{name: '物料'}]}}),
    probe({id: 'c', center: '应用中心', body: {}}),
    probe({id: 'd', center: 'AI 中心', body: {}}),
    probe({id: 'e', center: '共享配置', body: {}}),
    probe({id: 'f', center: '版本列表', body: {}}),
  ]);
  assert.equal(result.status, 'fail');
  assert.equal(result.hits.length, 1);
  assert.equal(result.hits[0].center, '数据中心');
  assert.ok(result.checks.some((check) => check.id === 'CLEAN-a' && check.status === 'fail'));
});

test('清洁度：采集失败记 UNVERIFIED，不当作通过', () => {
  const result = evaluateCleanliness([
    probe({id: 'a', center: '数据中心', status: 503, ok: false, body: null}),
    probe({id: 'b', center: '本体中心', body: {}}),
    probe({id: 'c', center: '应用中心', body: {}}),
    probe({id: 'd', center: 'AI 中心', body: {}}),
    probe({id: 'e', center: '共享配置', body: {}}),
    probe({id: 'f', center: '版本列表', body: {}}),
  ]);
  assert.equal(result.status, 'unverified');
  assert.ok(result.checks.some((check) => check.id === 'CLEAN-a' && check.status === 'unverified'));
});

test('清洁度：缺一个中心即未覆盖（UNVERIFIED）', () => {
  const result = evaluateCleanliness([
    probe({id: 'a', center: '数据中心', body: {}}),
    probe({id: 'b', center: '本体中心', body: {}}),
    probe({id: 'c', center: '应用中心', body: {}}),
    probe({id: 'd', center: 'AI 中心', body: {}}),
  ]);
  assert.equal(result.status, 'unverified');
  assert.ok(result.checks.some((check) => check.id === 'CLEAN-COVERAGE-共享配置'));
});

const baseProbes = (overrides = {}) => {
  const map = {
    'ontology-active': probe({
      id: 'ontology-active', center: '本体中心',
      body: {definition: {modelId: 'local-ontology', version: 'snapshot-5', objectTypes: [{id: 't1', name: '物料'}]}},
    }),
    'registration-context': probe({id: 'registration-context', center: '本体中心', body: {modelId: 'local-ontology', version: 'auto-23', revision: 28}}),
    'semantic-catalog': probe({id: 'semantic-catalog', center: '数据中心', body: {models: []}}),
    'data-services': probe({id: 'data-services', center: '数据中心', body: {items: []}}),
    'apps': probe({id: 'apps', center: '应用中心', body: {items: [{status: 'published'}]}}),
    ...overrides,
  };
  return Object.values(map);
};

test('一致性：生效版本与语义服务绑定不一致即 FAIL（P0-1 特征）', () => {
  const result = evaluateConsistency(baseProbes({
    'data-services': probe({
      id: 'data-services', center: '数据中心',
      body: {items: [{name: 'F5 恢复的语义物料只读服务', status: 'published', definition: {source: {kind: 'semantic', modelVersion: '23.1'}}}]},
    }),
  }));
  assert.equal(result.status, 'fail');
  const c4 = result.checks.find((check) => check.id === 'CONSIST-C4');
  assert.equal(c4.status, 'fail');
  assert.match(c4.detail, /23\.1/);
});

test('一致性：演示主线对象计数为 0 即 FAIL（点开是空的）', () => {
  const result = evaluateConsistency(baseProbes({
    'demo-object-物料': probe({id: 'demo-object-物料', center: '数据中心', label: '演示对象 物料（物料）', body: {total: 0}}),
    'demo-object-库存': probe({id: 'demo-object-库存', center: '数据中心', label: '演示对象 库存（库存情况）', body: {total: 0}}),
    'demo-object-供应商': probe({id: 'demo-object-供应商', center: '数据中心', label: '演示对象 供应商（供应商）', body: {total: 0}}),
  }));
  const c6 = result.checks.find((check) => check.id === 'CONSIST-C6');
  assert.equal(c6.status, 'fail');
  assert.match(c6.detail, /物料（物料）=0/);
});

test('一致性：没有生效模型直接 FAIL，不允许降级成通过', () => {
  const result = evaluateConsistency(baseProbes({
    'ontology-active': probe({id: 'ontology-active', center: '本体中心', status: 503, ok: false, body: {code: 'MODEL_HEAD_UNAVAILABLE'}}),
  }));
  const c2 = result.checks.find((check) => check.id === 'CONSIST-C2');
  assert.equal(c2.status, 'fail');
});

test('一致性：已发布应用不足 3 个即 FAIL（P0-3）', () => {
  const result = evaluateConsistency(baseProbes());
  const c5 = result.checks.find((check) => check.id === 'CONSIST-C5');
  assert.equal(c5.status, 'fail');
  assert.match(c5.detail, /1 个/);
});

test('汇总：FAIL 优先于 UNVERIFIED，二者都不算通过', () => {
  const fail = summarize({status: 'fail', checks: [], hits: []}, {status: 'pass', checks: []});
  assert.equal(fail.status, 'fail');
  const unverified = summarize({status: 'unverified', checks: [], hits: []}, {status: 'pass', checks: []}, {only: 'cleanliness'});
  assert.equal(unverified.status, 'unverified');
  assert.equal(unverified.parts.length, 1);
});

test('业务对象首屏查询优先选集工作区生效的模型', () => {
  const query = objectProbeFor({models: [
    {model: {modelId: 'a', version: '1'}, active: true, workspaceActive: false},
    {model: {modelId: 'b', version: '2'}, active: true, workspaceActive: true},
  ]});
  assert.match(query.path, /modelId=b&version=2/);
  assert.equal(objectProbeFor({models: []}), null);
});

test('演示对象探针按类型名匹配物料/库存/供应商，缺类型则跳过', () => {
  const probes = demoObjectProbesFor({definition: {
    modelId: 'm', version: 'v',
    objectTypes: [{id: 'o1', name: '物料'}, {id: 'o2', name: '库存情况'}],
  }});
  assert.deepEqual(probes.map((item) => item.id), ['demo-object-物料', 'demo-object-库存']);
  assert.match(probes[0].path, /typeId=o1/);
  assert.deepEqual(demoObjectProbesFor({definition: {modelId: 'm', version: 'v', objectTypes: []}}), []);
});

test('阻断规则表本身自洽：ID 唯一且都有标签', () => {
  const ids = BLOCKING_RULES.map((rule) => rule.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(BLOCKING_RULES.every((rule) => rule.label && rule.test instanceof RegExp));
});
