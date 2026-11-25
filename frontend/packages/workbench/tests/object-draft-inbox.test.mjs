import test from 'node:test';
import assert from 'node:assert/strict';
import { inboxDrafts, changeInboxDraft } from '../src/features/ontology/object-draft-inbox.ts';
import { modelComponentDriver, findDataElement } from './model-workspace-component-driver.mjs';
const draft = status => ({ id: 'd1', revision: 8, status, step: 4, maxStep: 4, createdAt: '', updatedAt: '', completionRequested: false, data: { id: 'o1', name: '设备', key: 'equipment', parentId: '', description: '', identifier: '编号', lifecycle: [], semanticRefs: [], properties: [] } });
test('inbox tabs hide completed drafts while searching names or object keys', () => {
  const items = [draft('draft'), draft('removed'), draft('completed')];
  assert.deepEqual(inboxDrafts(items, 'draft', 'EQUIP'), [items[0]]); assert.deepEqual(inboxDrafts(items, 'removed', '设备'), [items[1]]); assert.deepEqual(inboxDrafts(items, 'draft', 'missing'), []);
});

for (const tab of ['draft', 'removed']) test(`${tab} inbox filters before newest-first ordering and preserves ties and source input`, () => {
  const item = (id, updatedAt, status = tab, key = 'equipment') => ({ ...draft(status), id, updatedAt, data: { ...draft(status).data, key } });
  const items = [
    item('a-old', '2026-10-15T01:00:00.000Z'),
    item('hidden-query', '2026-10-15T06:00:00.000Z', tab, 'other'),
    item('z-new', '2026-10-15T04:00:00.000Z'),
    item('tie-first', '2026-10-15T10:00:00.000+08:00'),
    item('hidden-tab', '2026-10-15T07:00:00.000Z', tab === 'draft' ? 'removed' : 'draft'),
    item('tie-second', '2026-10-15T02:00:00.000Z'),
    item('hidden-completed', '2026-10-15T08:00:00.000Z', 'completed'),
  ];
  const before = structuredClone(items);
  Object.freeze(items);
  const filtered = inboxDrafts(items, tab, '  EQUIP  ');
  assert.deepEqual(filtered.map(item => item.id), ['z-new', 'tie-first', 'tie-second', 'a-old']);
  assert.equal(filtered[0], items[2]);
  assert.notEqual(filtered, items);
  assert.deepEqual(items, before);
});
test('restore preserves original draft and object identity and requests the server CAS revision', async () => {
  const old = draft('removed'); let server = old;
  const saved = await changeInboxDraft({ restore: async (id, revision) => { assert.equal(id, old.id); assert.equal(revision, 8); server = { ...old, status: 'draft', revision: 9 }; return server; } }, old, 'restore');
  assert.equal(saved.id, old.id); assert.equal(saved.data.id, old.data.id); assert.equal(saved.step, 4); assert.equal(saved.revision, 9); assert.equal(old.status, 'removed');
});
test('completed drafts cannot be restored or removed and no endpoint is called', async () => {
  for (const action of ['restore', 'remove']) await assert.rejects(changeInboxDraft({}, draft('completed'), action), /状态/);
});
test('failed or mismatched restore never returns a successful optimistic draft', async () => {
  const old = draft('removed'); await assert.rejects(changeInboxDraft({ restore: async () => { throw new Error('409'); } }, old, 'restore'), /409/); assert.equal(old.status, 'removed');
  await assert.rejects(changeInboxDraft({ restore: async () => draft('completed') }, old, 'restore'), /读回/); assert.equal(old.status, 'removed');
});
test('the fullscreen draft inbox is a native dialog above host shell overlays', async () => {
  const driver = modelComponentDriver();
  const view = driver.mount(driver.ObjectDraftInbox, { service: { list: async () => [] }, readonly: false, onClose() {}, onCreate() {}, onContinue() {}, onChanged() {}, background: { current: null }, returnFocus: null });
  try {
    await view.flush();
    const root = findDataElement(view.tree, element => element.props['data-testid'] === 'object-draft-inbox');
    assert.equal(root.type, 'dialog');
  } finally { view.unmount(); }
});
