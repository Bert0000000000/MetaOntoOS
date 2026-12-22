import test from 'node:test';
import assert from 'node:assert/strict';
import {
  layoutOntologyGraph,
  fitOntologyGraphView,
  zoomOntologyGraphView,
  panOntologyGraphView,
  clampOntologyGraphScale,
  truncateOntologyGraphLabel,
  ontologyGraphIncidents,
  ontologyGraphStats,
  formatOntologyLifecycle,
  ONTOLOGY_GRAPH_MIN_SCALE,
  ONTOLOGY_GRAPH_MAX_SCALE,
  ONTOLOGY_GRAPH_MAX_FIT_SCALE,
  ONTOLOGY_GRAPH_COMPACT_LAYOUT,
} from '../src/framework/ontology-graph/ontology-graph-model.ts';

const object = (id, extra = {}) => ({
  id, key: id, name: id, parentId: '', description: '', lifecycle: ['active'], properties: [], semanticRefs: [], ...extra,
});
const relation = (a, b, id = `${a}-${b}`, extra = {}) => ({ id, name: `${a}→${b}`, a, b, roles: [], ...extra });
const metrics = (layout, node) => ({ left: node.x - node.width / 2, right: node.x + node.width / 2, top: node.y - node.height / 2, bottom: node.y + node.height / 2 });
const overlaps = (left, right) => left.left < right.right && left.right > right.left && left.top < right.bottom && left.bottom > right.top;

test('empty ontology stays empty: no invented nodes, edges or canvas bounds', () => {
  assert.deepEqual(layoutOntologyGraph([], []), { nodes: [], edges: [], width: 0, height: 0 });
  assert.deepEqual(ontologyGraphStats({ objects: [], relations: [] }), { objects: 0, relations: 0, properties: 0 });
});

test('published objects render as non-overlapping layered nodes with one edge per declared relation', () => {
  const objects = [object('partner'), object('work_item'), object('resource', { properties: [{ id: 'p1' }, { id: 'p2' }] })];
  const relations = [relation('partner', 'work_item'), relation('work_item', 'resource')];
  const layout = layoutOntologyGraph(objects, relations);
  assert.equal(layout.nodes.length, 3);
  assert.equal(layout.edges.length, 2);
  assert.deepEqual(layout.nodes.map(node => node.object.id), ['partner', 'work_item', 'resource']);
  assert.deepEqual(layout.nodes.map(node => node.level), [0, 1, 2]);
  assert.deepEqual(layout.edges.map(edge => edge.relation.id), relations.map(item => item.id));
  assert.equal(layout.nodes[0].degree, 1);
  assert.equal(layout.nodes[1].degree, 2);
  for (const [index, node] of layout.nodes.entries()) {
    const box = metrics(layout, node);
    assert.ok(box.left >= 0 && box.top >= 0 && box.right <= layout.width && box.bottom <= layout.height);
    for (const other of layout.nodes.slice(index + 1)) assert.equal(overlaps(box, metrics(layout, other)), false);
    assert.match(layout.edges[Math.min(index, 1)].path, /^M [-\d.]+ [-\d.]+ C /);
  }
  assert.deepEqual(ontologyGraphStats({ objects, relations }), { objects: 3, relations: 2, properties: 2 });
  assert.deepEqual(layoutOntologyGraph(objects, relations), layout, 'same model always gives the same layout');
});

test('dangling endpoints are ignored, duplicate ids coalesce, and isolated or disconnected objects still render', () => {
  const objects = [object('a'), object('a', { name: 'duplicate ignored' }), object('b'), object('island')];
  const relations = [relation('a', 'b'), relation('a', 'b', 'parallel'), relation('missing', 'a', 'dangling')];
  const layout = layoutOntologyGraph(objects, relations);
  assert.equal(layout.nodes.length, 3);
  assert.equal(layout.nodes.find(node => node.id === 'a').object.name, 'a');
  assert.equal(layout.edges.length, 2);
  assert.ok(layout.nodes.find(node => node.id === 'island'));
  const islandBox = metrics(layout, layout.nodes.find(node => node.id === 'island'));
  for (const node of layout.nodes.filter(node => node.id !== 'island')) assert.equal(overlaps(islandBox, metrics(layout, node)), false);
});

test('cycles, self-relations, reverse arrows and parent links terminate and keep distinct routes', () => {
  const objects = [object('a'), object('b'), object('c'), object('child', { parentId: 'c' })];
  const relations = [relation('a', 'b'), relation('b', 'a', 'back'), relation('a', 'a', 'self'), relation('c', 'a', 'reverse')];
  const layout = layoutOntologyGraph(objects, relations);
  assert.equal(layout.nodes.length, 4);
  assert.equal(layout.edges.length, 4);
  assert.equal(new Set(layout.edges.map(edge => edge.path)).size, 4, 'self loop, back edge and forward edge must not share geometry');
  const child = layout.nodes.find(node => node.id === 'child');
  assert.equal(child.level >= 0, true);
  assert.deepEqual(layoutOntologyGraph(objects.slice().reverse(), relations.slice().reverse()).nodes.map(node => node.id).sort(), ['a', 'b', 'c', 'child']);

  const compact = layoutOntologyGraph([object('a'), object('b')], [relation('a', 'b')], ONTOLOGY_GRAPH_COMPACT_LAYOUT);
  assert.equal(compact.nodes[0].width, ONTOLOGY_GRAPH_COMPACT_LAYOUT.nodeWidth);
  assert.equal(compact.nodes[0].height, ONTOLOGY_GRAPH_COMPACT_LAYOUT.nodeHeight);
});

test('long relation labels truncate for the canvas while whitespace is normalized', () => {
  assert.equal(truncateOntologyGraphLabel('  业务\u3000伙伴\n参与   业务事项  '), '业务 伙伴 参与 业务事项');
  const long = truncateOntologyGraphLabel('业务事项通过统一关系参与其上级业务流程并追溯到责任组织与岗位', 120);
  assert.ok(long.endsWith('…'));
  assert.ok(long.length < 30);
  assert.equal(truncateOntologyGraphLabel(''), '');
  const layout = layoutOntologyGraph([object('a'), object('b')], [relation('a', 'b', 'r', { name: '很长'.repeat(200) })]);
  if (layout.edges[0].label) assert.ok(layout.edges[0].label.width <= 180 && layout.edges[0].label.text.endsWith('…'));
});

test('fit centers the graph, caps magnification and clamps to usable viewport and scale bounds', () => {
  assert.deepEqual(fitOntologyGraphView(100, 100, 600, 400, 25), { x: 247.5, y: 147.5, scale: 1.05 });
  const large = fitOntologyGraphView(5000, 3000, 600, 400, 25);
  assert.equal(large.scale, 0.15);
  assert.equal(large.x, -75);
  assert.equal(large.y, -25);
  for (const bad of [0, -1, NaN, Infinity]) {
    const actual = fitOntologyGraphView(bad, bad, bad, bad, bad);
    assert.ok(Number.isFinite(actual.x) && Number.isFinite(actual.y));
    assert.ok(actual.scale >= ONTOLOGY_GRAPH_MIN_SCALE && actual.scale <= ONTOLOGY_GRAPH_MAX_FIT_SCALE);
  }
  assert.equal(clampOntologyGraphScale(NaN), 1);
  assert.equal(clampOntologyGraphScale(100), ONTOLOGY_GRAPH_MAX_SCALE);
  assert.equal(clampOntologyGraphScale(0.0001), ONTOLOGY_GRAPH_MIN_SCALE);
});

test('wheel zoom keeps the pointer anchored, respects bounds and ignores invalid factors', () => {
  const view = { x: 20, y: 30, scale: 1 };
  const anchor = { x: 350, y: 240 };
  for (const factor of [1.25, 0.8, 1.6, 0.7]) {
    const next = zoomOntologyGraphView(view, factor, anchor.x, anchor.y);
    const worldBefore = { x: (anchor.x - view.x) / view.scale, y: (anchor.y - view.y) / view.scale };
    const worldAfter = { x: (anchor.x - next.x) / next.scale, y: (anchor.y - next.y) / next.scale };
    assert.ok(Math.abs(worldBefore.x - worldAfter.x) < 0.001 && Math.abs(worldBefore.y - worldAfter.y) < 0.001);
  }
  const maxed = { x: 0, y: 0, scale: ONTOLOGY_GRAPH_MAX_SCALE };
  assert.equal(zoomOntologyGraphView(maxed, 2, 100, 100), maxed);
  assert.equal(zoomOntologyGraphView(view, 0, 100, 100), view);
  assert.equal(zoomOntologyGraphView(view, -2, 100, 100), view);
  assert.equal(zoomOntologyGraphView(view, NaN, 100, 100), view);
});

test('pan translates the full graph, leaves original view untouched and ignores non-finite gestures', () => {
  const original = { x: 12.34, y: -56.78, scale: 0.87 };
  assert.deepEqual(panOntologyGraphView(original, 24, -8), { x: 36.34, y: -64.78, scale: 0.87 });
  assert.deepEqual(original, { x: 12.34, y: -56.78, scale: 0.87 });
  assert.equal(panOntologyGraphView(original, 0, 0), original);
  assert.equal(panOntologyGraphView(original, NaN, 1), original);
  assert.equal(panOntologyGraphView(original, 1, Infinity), original);
});

test('detail relations are listed from the selected type perspective with labels and self relations', () => {
  const objects = [object('order', { name: '订单' }), object('customer', { name: '客户' })];
  const relations = [relation('order', 'customer', 'placed'), relation('customer', 'order', 'owns'), relation('order', 'order', 'changed')];
  const incidents = ontologyGraphIncidents({ objects, relations }, objects[0].id);
  assert.deepEqual(incidents.map(item => [item.direction, item.relation.id, item.other.id]), [
    ['outgoing', 'placed', 'customer'],
    ['incoming', 'owns', 'customer'],
    ['self', 'changed', 'order'],
  ]);
  assert.deepEqual(ontologyGraphIncidents({ objects, relations }, 'missing'), []);
  assert.equal(formatOntologyLifecycle('  ACTIVE '), '启用');
  assert.equal(formatOntologyLifecycle('已归档'), '已归档');
});
