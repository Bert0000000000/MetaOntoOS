import test from 'node:test';
import assert from 'node:assert/strict';
import { inboxDrafts, changeInboxDraft } from '../src/features/ontology/object-draft-inbox.ts';
const draft = status => ({ id: 'd1', revision: 8, status, step: 4, maxStep: 4, createdAt: '', updatedAt: '', completionRequested: false, data: { id: 'o1', name: '设备', key: 'equipment', parentId: '', description: '', identifier: '编号', lifecycle: [], semanticRefs: [], properties: [] } });
test('inbox tabs hide completed drafts while searching names or object keys', () => {
  const items = [draft('draft'), draft('removed'), draft('completed')];
  assert.deepEqual(inboxDrafts(items, 'draft', 'EQUIP'), [items[0]]); assert.deepEqual(inboxDrafts(items, 'removed', '设备'), [items[1]]); assert.deepEqual(inboxDrafts(items, 'draft', 'missing'), []);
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
