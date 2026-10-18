import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';

const require = createRequire(import.meta.url);
const integrationRequire = createRequire(new URL('../../../../integrations/dsh-workbench/package.json', import.meta.url));
const { buildSync } = integrationRequire('esbuild');
const bundle = buildSync({
  stdin: {
    contents: `export { computeGraphLayout, GRAPH_NODE_METRICS, routeGraphEdge } from './features/ontology/graph-layout.ts';`,
    resolveDir: fileURLToPath(new URL('../src', import.meta.url)),
    loader: 'ts',
  },
  bundle: true,
  platform: 'node',
  format: 'cjs',
  write: false,
});
const compiled = { exports: {} };
compileFunction(bundle.outputFiles[0].text, ['require', 'module', 'exports'])(require, compiled, compiled.exports);
const { computeGraphLayout, GRAPH_NODE_METRICS, routeGraphEdge } = compiled.exports;

function denseModel() {
  const objects = Array.from({ length: 28 }, (_, index) => ({
    id: `root-${index}`,
    key: `root_${index}`,
    name: `根对象 ${index + 1}`,
  }));
  for (let index = 0; index < 5; index++) {
    objects.push({ id: `child-${index}`, key: `child_${index}`, name: `子对象 ${index + 1}` });
  }
  const edges = [
    { from: 'root-0', to: 'child-0', label: '组织归属', hierarchy: true },
    { from: 'root-0', to: 'child-1', label: '组织归属', hierarchy: true },
    { from: 'root-0', to: 'child-2', label: '组织归属', hierarchy: true },
    { from: 'root-0', to: 'child-3', label: '组织归属', hierarchy: true },
    { from: 'root-1', to: 'child-4', label: '组织归属', hierarchy: true },
  ];
  for (let index = 0; index < 29; index++) {
    edges.push({
      from: `root-${index % 28}`,
      to: `root-${(index * 3 + 5) % 28}`,
      label: `业务关系 ${index + 1}`,
      direction: 'forward',
    });
  }
  return { objects, edges };
}

function assertNoOverlap(nodes) {
  for (let left = 0; left < nodes.length; left++) {
    for (let right = left + 1; right < nodes.length; right++) {
      const a = nodes[left], b = nodes[right];
      const horizontal = a.x + a.width <= b.x || b.x + b.width <= a.x;
      const vertical = a.y + a.height <= b.y || b.y + b.height <= a.y;
      assert.ok(horizontal || vertical, `${a.id} overlaps ${b.id}`);
    }
  }
}

test('a dense business ontology wraps into a readable fixed-canvas layout instead of one long column', () => {
  const { objects, edges } = denseModel();
  const layout = computeGraphLayout(objects, edges, 'standard');
  assert.equal(layout.nodes.length, 33);
  assert.ok(layout.width <= 1100, `layout width ${layout.width} should fit the desktop viewport`);
  assert.ok(layout.height <= 500, `layout height ${layout.height} should stay near the fixed canvas`);
  assert.ok(layout.height < 3300 / 4, 'the old 28-root stack was roughly 3,300px tall');
  assert.equal(new Set(layout.nodes.map(node => `${node.x},${node.y}`)).size, 33);
  assertNoOverlap(layout.nodes);
  const fitScale = Math.min((1100 - 88) / layout.width, (560 - 88) / layout.height);
  assert.ok(fitScale >= 0.95, `fit scale ${fitScale} should keep labels readable at 100%`);
  const columns = new Set(layout.nodes.map(node => node.x));
  assert.ok(columns.size >= 4, 'flat roots should use several columns');
  assert.ok(Math.max(...layout.nodes.map(node => node.row)) <= 6, 'a hierarchy band should wrap after at most seven rows');
});

test('high-degree hubs are vertically centered in their reading column', () => {
  const objects = Array.from({ length: 28 }, (_, index) => ({ id: `root-${index}`, name: `根对象 ${index + 1}` }));
  const edges = Array.from({ length: 12 }, (_, index) => ({
    from: 'root-0',
    to: `root-${index + 1}`,
    label: `业务关系 ${index + 1}`,
  }));
  const layout = computeGraphLayout(objects, edges, 'standard');
  const hub = layout.positions.get('root-0');
  assert.ok(hub);
  const columnRows = layout.nodes.filter(node => node.subColumn === hub.subColumn).map(node => node.row);
  const centerRow = (Math.min(...columnRows) + Math.max(...columnRows)) / 2;
  assert.ok(Math.abs(hub.row - centerRow) <= 1, `hub row ${hub.row} should stay near column center ${centerRow}`);
});

test('a deep tree keeps every node after its parent and preserves finite non-overlapping positions', () => {
  const objects = [{ id: 'level-0', key: 'level_0', name: '第 0 层' }];
  const edges = [];
  for (let index = 1; index <= 20; index++) {
    objects.push({ id: `level-${index}`, key: `level_${index}`, name: `第 ${index} 层` });
    edges.push({ from: `level-${index - 1}`, to: `level-${index}`, label: '组织归属', hierarchy: true });
  }
  const layout = computeGraphLayout(objects, edges, 'standard');
  assertNoOverlap(layout.nodes);
  for (let index = 1; index <= 20; index++) {
    const parent = layout.positions.get(`level-${index - 1}`);
    const child = layout.positions.get(`level-${index}`);
    assert.ok(parent && child);
    assert.ok(child.x > parent.x, `level ${index} must remain after its parent`);
  }
  assert.equal(/NaN|Infinity/.test(JSON.stringify(layout.nodes)), false);
});

test('cyclic hierarchy and business-only graphs both get deterministic bounded positions', () => {
  const cyclic = computeGraphLayout(
    [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }, { id: 'c', name: '丙' }],
    [
      { from: 'a', to: 'b', label: '组织归属', hierarchy: true },
      { from: 'b', to: 'a', label: '组织归属', hierarchy: true },
      { from: 'a', to: 'c', label: '业务关系' },
    ],
    'compact',
  );
  assert.equal(cyclic.nodes.length, 3);
  assertNoOverlap(cyclic.nodes);
  assert.equal(/NaN|Infinity/.test(JSON.stringify(cyclic.nodes)), false);
  const businessOnly = computeGraphLayout(
    [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }],
    [{ from: 'a', to: 'b', label: '业务关系' }],
    'comfortable',
  );
  assert.equal(businessOnly.nodes[0].level, businessOnly.nodes[1].level);
  assertNoOverlap(businessOnly.nodes);
});

test('node size presets change the card dimensions and keep the layout bounded', () => {
  const { objects, edges } = denseModel();
  const compact = computeGraphLayout(objects, edges, 'compact');
  const standard = computeGraphLayout(objects, edges, 'standard');
  const comfortable = computeGraphLayout(objects, edges, 'comfortable');
  assert.ok(compact.metrics.nodeWidth < standard.metrics.nodeWidth);
  assert.ok(standard.metrics.nodeWidth < comfortable.metrics.nodeWidth);
  assert.ok(compact.metrics.nodeHeight < standard.metrics.nodeHeight);
  assert.ok(standard.metrics.nodeHeight < comfortable.metrics.nodeHeight);
  for (const layout of [compact, standard, comfortable]) assertNoOverlap(layout.nodes);
});

test('edge routing separates opposite curves and keeps self links outside the card', () => {
  const layout = computeGraphLayout(
    [{ id: 'a', name: '甲' }, { id: 'b', name: '乙' }],
    [{ from: 'a', to: 'b', label: '去程' }, { from: 'b', to: 'a', label: '回程' }, { from: 'a', to: 'a', label: '自身' }],
    'standard',
  );
  const a = layout.positions.get('a'), b = layout.positions.get('b');
  assert.ok(a && b);
  const forward = routeGraphEdge(a, b, layout.metrics, 0, 2, true);
  const backward = routeGraphEdge(b, a, layout.metrics, 1, 2, true);
  assert.notEqual(forward.path, backward.path);
  assert.notEqual(forward.labelX, backward.labelX);
  const self = routeGraphEdge(a, a, layout.metrics, 0, 1, false);
  const xs = self.path.match(/-?\d+(?:\.\d+)?/g).map(Number).filter((_, index) => index % 2 === 0);
  assert.ok(xs.some(x => x > a.x + a.width), 'self link must route outside the card');
});
