import { test } from 'node:test';
import assert from 'node:assert/strict';
const implementation = await import('../src/navigation.mjs').catch(() => ({}));

test('each center opens a same-origin credential-free prototype page and rejects arbitrary navigation', () => {
  assert.equal(typeof implementation.prototypeUrl, 'function', 'center navigation is missing');
  assert.equal(implementation.prototypeUrl('ONTO'), '/metaontoos/index.html?embed=dsh&center=ONTO&page=objects');
  assert.equal(implementation.prototypeUrl('DATA'), '/metaontoos/index.html?embed=dsh&center=DATA&page=DATA-01');
  assert.equal(implementation.prototypeUrl('AI'), '/metaontoos/ai-center.html?embed=dsh&center=AI&page=AI-05');
  assert.equal(implementation.prototypeUrl('APP'), '/metaontoos/index.html?embed=dsh&center=APP&page=APP-01');
  assert.equal(implementation.prototypeUrl('SHARED'), '/metaontoos/index.html?embed=dsh&center=SHARED&page=SHARED-01');
  assert.throws(() => implementation.prototypeUrl('https://other.test/?token=secret'));
});

test('client navigation uses pages available in its immutable prototype snapshot', () => {
  assert.equal(implementation.prototypeUrl('AI', ['index.html']), '/metaontoos/index.html?embed=dsh&center=AI&page=AI-01');
  assert.equal(implementation.prototypeUrl('AI', ['index.html', 'ai-center.html']), '/metaontoos/ai-center.html?embed=dsh&center=AI&page=AI-05');
  assert.equal(implementation.prototypeUrl('ONTO', ['index.html']), '/metaontoos/index.html?embed=dsh&center=ONTO&page=objects');
});

test('form recovery owners remain stable per session and tab without sharing another iframe buffer', () => {
  assert.equal(typeof implementation.frameName, 'function', 'iframe recovery ownership is missing');
  const buffers = new Map();
  buffers.set(implementation.frameName('session-A', 'tab-ONTO'), 'A unsaved form');
  buffers.set(implementation.frameName('session-B', 'tab-ONTO'), 'B unsaved form');
  buffers.set(implementation.frameName('session-A', 'tab-APP'), 'A application form');
  assert.equal(buffers.size, 3);
  assert.equal(buffers.get(implementation.frameName('session-A', 'tab-ONTO')), 'A unsaved form');
  assert.equal(buffers.get(implementation.frameName('session-B', 'tab-ONTO')), 'B unsaved form');
  assert.equal(buffers.get(implementation.frameName('session-A', 'tab-APP')), 'A application form');
  assert.notEqual(implementation.frameName('a:b', 'c'), implementation.frameName('a', 'b:c'));
  assert.equal(implementation.frameName('session-A', 'tab-ONTO'), 'metaontoos:session-A:tab-ONTO');
  assert.throws(() => implementation.frameName('', 'tab-ONTO'));
});
