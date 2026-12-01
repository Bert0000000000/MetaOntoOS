import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  BUSINESS_KEYS,
  PROJECTED_PROPERTY_COUNTS,
  canonicalDigest,
  kernelIdFor,
  projectModel,
  seedPlan,
  sha256Text,
} from '../lib/seed-spec.mjs';
import { buildArtifacts } from '../build-template.mjs';
import { assertDemoTarget, uuidFromText } from '../lib/http-client.mjs';
import { buildResetPlan, deletionOrder, inspectBaseline } from '../reset.mjs';
import { importRequestId, objectOperationId, relationInstanceId, relationOperationId } from '../load.mjs';

const artifacts = buildArtifacts();
const { seed, template, definition } = artifacts;

test('数据包 sha256 与 manifest 一致，模板可重复生成', () => {
  assert.equal(artifacts.digests.seedFile, artifacts.manifest.files.find((file) => file.path === 'seed.json').sha256);
  assert.equal(artifacts.digests.xlsxFile, artifacts.manifest.files.find((file) => file.path.endsWith('.xlsx')).sha256);
  const again = buildArtifacts();
  assert.equal(canonicalDigest(again.template), artifacts.digests.template);
  assert.equal(canonicalDigest(again.definition), artifacts.digests.modelDefinition);
});

test('7 对象属性数与规格一致，7 关系都有 from/to', () => {
  const counts = Object.fromEntries(definition.objectTypes.map((object) => [object.id, object.properties.length]));
  assert.deepEqual(counts, PROJECTED_PROPERTY_COUNTS);
  assert.equal(definition.objectTypes.length, 7);
  assert.equal(definition.relationTypes.length, 7);
  for (const relation of definition.relationTypes) {
    assert.equal(relation.roles.length, 2);
    assert.deepEqual(relation.roles.map((role) => role.id), ['from', 'to']);
    assert.ok(relation.from && relation.to);
  }
});

test('businessKey 146 条唯一，内核 ID 唯一且不等于包内 objectId', () => {
  const all = [];
  const seedIds = new Set();
  const canonicalKeys = new Set();
  for (const object of seed.objects) {
    const rows = seed.instances[object.objectTypeId];
    const keys = rows.map((row) => row.canonicalBusinessKey);
    assert.equal(new Set(keys).size, keys.length, `${object.objectTypeId} canonicalBusinessKey 重复`);
    for (const row of rows) {
      assert.equal(row.businessKeyHash, sha256Text(row.canonicalBusinessKey), `${row.objectId} businessKeyHash 不是 canonicalBusinessKey 的 sha256`);
      canonicalKeys.add(row.canonicalBusinessKey);
      seedIds.add(row.objectId);
      const id = kernelIdFor(object.objectTypeId, row);
      assert.notEqual(id, row.objectId);
      assert.match(id, /^demo-[a-z]+-[a-f0-9]{12}$/);
      assert.equal(id, `demo-${id.split('-')[1]}-${row.businessKeyHash.slice(0, 12)}`);
      all.push(id);
    }
  }
  assert.equal(all.length, 146);
  assert.equal(new Set(all).size, 146);
  assert.equal(seedIds.size, 146);
  assert.equal(canonicalKeys.size, 146);
});

test('模板包含 7 绑定 / 3 动作 / 3 流程 / 3 应用 / 3 服务 / 7 release', () => {
  assert.equal(template.model.working.bindings.length, 7);
  assert.equal(template.model.working.actions.length, 3);
  assert.equal(template.model.working.flows.length, 3);
  assert.equal(template.model.working.identityRules.length, 3);
  assert.equal(template.model.releases.length, 7);
  assert.equal(template.applications.length, 3);
  assert.equal(template.services.length, 3);
  assert.ok(template.model.releases.every((release) => release.publication === 'formal' && release.simulated === false));
});

test('每个绑定列都能在声明的 source entity 中找到', () => {
  const source = template.model.sources.find((item) => item.id === 'demo-source-物料360');
  assert.ok(source);
  for (const binding of template.model.working.bindings) {
    const entity = source.entities.find((item) => item.id === binding.sourceEntity);
    assert.ok(entity, `缺少 entity ${binding.sourceEntity}`);
    const fields = new Set(entity.fields);
    if (binding.sourceKey !== undefined) assert.ok(fields.has(binding.sourceKey), `sourceKey ${binding.sourceKey} 不在字段中`);
    for (const mapping of binding.mappings) assert.ok(fields.has(mapping.sourceField), `sourceField ${mapping.sourceField} 不在字段中`);
  }
});

test('动作参数全部绑定到 platform 属性，流程是 start→action→end', () => {
  const objects = new Map(template.model.working.objects.map((object) => [object.id, object]));
  for (const action of template.model.working.actions) {
    const object = objects.get(action.objectId);
    assert.ok(object);
    assert.ok(action.parameters.length >= 1);
    for (const parameter of action.parameters) {
      assert.equal(object.properties.find((property) => property.id === parameter.propertyId)?.origin, 'platform');
      assert.ok(action.execution.assignments.some((assignment) => assignment.parameter === parameter.name));
    }
    const flow = template.model.working.flows.find((item) => item.objectId === action.objectId);
    assert.ok(flow);
    assert.deepEqual(flow.steps.map((step) => step.kind), ['start', 'action', 'end']);
    assert.equal(flow.steps[1].actionId, action.id);
    assert.deepEqual(flow.steps[0].nextIds, [flow.steps[1].id]);
    assert.deepEqual(flow.steps[1].nextIds, [flow.steps[2].id]);
    assert.deepEqual(flow.steps[2].nextIds, []);
  }
});

test('7 条 release snapshot 与当前对象投影一致（避免发布即 modified）', () => {
  for (const release of template.model.releases) {
    const objectId = release.objectId;
    const owner = template.model.working.objects.find((object) => object.id === objectId);
    assert.ok(owner);
    assert.equal(release.snapshotVersion, '1.0');
    assert.equal(release.snapshotRevision, 1);
    assert.equal(release.snapshotDigest, canonicalDigest(release.snapshot));
    assert.ok(Array.isArray(release.snapshot.objects));
    assert.equal(release.snapshot.objects[0].id, objectId);
  }
});

test('id-map 覆盖 146 条且关系端点都能解析到内核 ID', () => {
  const { idMap } = buildArtifacts();
  assert.equal(idMap.count, 146);
  assert.equal(Object.keys(idMap.index).length, 146);
  for (const entry of idMap.entries) {
    assert.match(entry.kernelObjectId, /^demo-[a-z]+-[a-f0-9]{12}$/);
    assert.equal(idMap.index[entry.seedObjectId], entry.kernelObjectId);
  }
  for (const relation of seed.relationshipInstances) {
    assert.ok(idMap.index[relation.from.objectId], `缺少 ${relation.from.objectId}`);
    assert.ok(idMap.index[relation.to.objectId], `缺少 ${relation.to.objectId}`);
  }
});

test('模型投影带 sections.source 与 sections.releases，且不含额外顶层字段', () => {
  assert.deepEqual(Object.keys(definition).sort(), ['modelId', 'objectTypes', 'relationTypes', 'sections', 'version']);
  assert.equal(definition.sections.source.working.bindings.length, 7);
  assert.equal(definition.sections.releases.length, 7);
  assert.equal(definition.sections.source.releases.length, 7);
  assert.equal(definition.sections.snapshot.revision, 1);
});

test('seedPlan 计数 146 / 216', () => {
  const plan = seedPlan(seed);
  assert.equal(plan.instances, 146);
  assert.equal(plan.relationships, 216);
  assert.deepEqual(Object.values(plan.objectCounts), [24, 48, 2, 8, 8, 24, 32]);
});

test('demo 守卫拒绝非 demo 配置', () => {
  const base = {
    demo: true,
    workspaceId: 'demo-ontology',
    port: 3108,
    ontologyKernel: { namespace: 'metaontoos_demo' },
    objectStorage: { bucket: 'metaontoos-demo' },
  };
  assert.equal(assertDemoTarget(base).workspaceId, 'demo-ontology');
  assert.throws(() => assertDemoTarget({ ...base, demo: false }), /隔离守卫失败/);
  assert.throws(() => assertDemoTarget({ ...base, workspaceId: 'local-ontology' }), /local-ontology/);
  assert.throws(() => assertDemoTarget({ ...base, ontologyKernel: { namespace: 'metaontoos_local' } }), /namespace/);
  assert.throws(() => assertDemoTarget({ ...base, objectStorage: { bucket: 'originals' } }), /bucket/);
});

test('导入/对象/关系幂等键确定且格式合法', () => {
  const uuid = importRequestId('a'.repeat(64));
  assert.match(uuid, /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-a[a-f0-9]{3}-[a-f0-9]{12}$/);
  assert.equal(uuid, importRequestId('a'.repeat(64)));
  assert.equal(uuidFromText('x'), uuidFromText('x'));
  const objectId = kernelIdFor('object-poc-material', 'MAT-1001');
  assert.match(objectOperationId(objectId, { a: 1 }), /^demo-seed:obj:[a-f0-9]{24}$/);
  assert.match(relationOperationId('relation-poc-inventory-material', 'a', 'b'), /^demo-seed:rel:[a-f0-9]{24}$/);
  assert.match(relationInstanceId('relation-poc-inventory-material', 'a', 'b'), /^demo-rel-[a-f0-9]{20}$/);
});

test('reset 删除顺序子表先于父表', () => {
  const tables = [
    { table_schema: 'metaontoos_data', table_name: 'children' },
    { table_schema: 'metaontoos_data', table_name: 'parents' },
  ];
  const edges = [{ child_schema: 'metaontoos_data', child: 'children', parent_schema: 'metaontoos_data', parent: 'parents' }];
  const order = deletionOrder(tables, edges);
  assert.ok(order.indexOf('metaontoos_data.children') < order.indexOf('metaontoos_data.parents'));
});

test('reset 计划在 A1 下明确阻塞，且 baseline 不完整时列出缺口', () => {
  const config = {
    demo: true,
    workspaceId: 'demo-ontology',
    port: 3108,
    ontologyKernel: { namespace: 'metaontoos_demo', origin: 'http://127.0.0.1:57443' },
    objectStorage: { bucket: 'metaontoos-demo' },
  };
  const dir = mkdtempSync(join(tmpdir(), 'demo-reset-'));
  try {
    writeFileSync(join(dir, 'manifest.json'), '{}');
    mkdirSync(join(dir, 'minio'));
    const partial = inspectBaseline(dir);
    assert.equal(partial.complete, false);
    assert.ok(partial.missing.includes('pg.dump'));
    const plan = buildResetPlan({ config, baseline: dir });
    assert.equal(plan.isolation.kind, 'A1-logical');
    assert.equal(plan.ok, false);
    assert.ok(plan.blockers.some((item) => item.includes('--confirm=demo-ontology')));
    assert.ok(plan.blockers.some((item) => item.includes('baseline 不完整')));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
