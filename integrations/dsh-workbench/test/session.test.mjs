import { test } from 'node:test';
import assert from 'node:assert/strict';
const implementation = await import('../src/open-center.mjs').catch(() => ({}));

test('no session requires an explicit creation and creates no model turn', async () => {
  assert.equal(typeof implementation.openCenter, 'function', 'workbench session coordination is missing');
  let current; let created = 0; const opened = [];
  const listeners = new Set();
  const ctx = {
    sidebarRight: { mounted: { getSnapshot: () => current, subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); } }, openTab: kind => opened.push(kind) },
    sessions: { create: async () => { created++; return 's-new'; } },
    uiWorkspace: { openSession: id => { current = id; for (const listener of listeners) listener(); } },
  };
  assert.deepEqual(await implementation.openCenter(ctx, 'ONTO'), { needsSession: true });
  assert.equal(created, 0); assert.deepEqual(opened, []);
  assert.deepEqual(await implementation.openCenter(ctx, 'ONTO', { create: true }), { opened: true });
  assert.equal(created, 1); assert.deepEqual(opened, ['metaontoos-ONTO']);
  await implementation.openCenter(ctx, 'DATA');
  assert.equal(created, 1); assert.equal(opened.at(-1), 'metaontoos-DATA');
});
