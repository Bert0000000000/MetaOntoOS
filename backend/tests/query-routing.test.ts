import {test} from 'node:test';
import assert from 'node:assert/strict';
import {routeRead} from '../src/ontology/query-routing.ts';

const none = {kernel: false, projection: false};
const kernelOnly = {kernel: true, projection: false};
const both = {kernel: true, projection: true};

test('ontology reads follow the configured authority', () => {
  for (const kind of ['model', 'object', 'relation'] as const) {
    assert.equal(routeRead(kind, kernelOnly).target, 'kernel');
    assert.equal(routeRead(kind, none).target, 'postgres');
  }
});

test('type adjacency prefers the projection but never invents one', () => {
  assert.equal(routeRead('adjacency', both).target, 'projection');
  assert.equal(routeRead('adjacency', kernelOnly).target, 'kernel', 'without a projection the kernel still holds the model');
  assert.equal(routeRead('adjacency', none).target, 'postgres');
});

test('facts never route to the graph', () => {
  assert.equal(routeRead('fact', both).target, 'postgres');
  assert.equal(routeRead('fact', kernelOnly).target, 'postgres');
});

test('every route carries a reason, so a caller can report why it used that store', () => {
  for (const kind of ['model', 'object', 'relation', 'adjacency', 'fact'] as const) {
    for (const capabilities of [none, kernelOnly, both]) {
      assert.ok(routeRead(kind, capabilities).reason.length > 0);
    }
  }
});
