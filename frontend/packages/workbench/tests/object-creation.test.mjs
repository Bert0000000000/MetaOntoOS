import test from 'node:test';
import assert from 'node:assert/strict';
import { DraftSaveQueue, creationStepError } from '../src/features/ontology/object-creation.ts';
const draft = () => ({ id: 'd1', revision: 1, status: 'draft', step: 1, maxStep: 1, createdAt: '', updatedAt: '', completionRequested: false, data: { id: 'o1', name: '', key: '', parentId: '', description: '', identifier: '', lifecycle: [], semanticRefs: [], properties: [] } });
const pause = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
test('creation permits original Unicode and other nonblank object identifiers', () => {
  for (const key of ['设备编号', 'equipment', '42-设备']) assert.equal(creationStepError({ ...draft().data, name: '设备', key }, 1), '');
});
test('creation rejects blank name or identifier before navigation and preserves entered values', () => {
  const data = { ...draft().data, name: '设备', key: '   ' }; assert.match(creationStepError(data, 1), /对象标识/); assert.equal(data.key, '   ');
  assert.match(creationStepError({ ...data, name: ' ', key: 'equipment' }, 1), /对象名称/); assert.match(creationStepError({ ...data, identifier: ' ' }, 2), /身份/);
});
test('navigation waits for all inputs typed while a save is in flight and uses the new server revision', async () => {
  const gate = pause(); let server = draft(); const saved = [];
  const queue = new DraftSaveQueue(server, { save: async (id, input) => { saved.push(input); if (saved.length === 1) await gate.promise; assert.equal(input.revision, server.revision); server = { ...server, data: input.data, step: input.step ?? server.step, revision: server.revision + 1 }; return server; } });
  queue.update({ ...queue.state.data, name: 'first' }); const saving = queue.flush();
  queue.update({ ...queue.state.data, name: 'second' }); const moving = queue.goTo(2);
  assert.equal(queue.state.draft.step, 1); gate.resolve(); await saving; await moving;
  assert.equal(queue.state.data.name, 'second'); assert.equal(queue.state.draft.step, 2); assert.equal(server.data.name, 'second'); assert.deepEqual(saved.map(x => x.revision), [1, 2, 3]);
});
test('failed saves retain visible inputs and prevent close or navigation until explicit retry succeeds', async () => {
  let fail = true;
  const queue = new DraftSaveQueue(draft(), { save: async (id, input) => { if (fail) throw new Error('offline'); return { ...draft(), revision: 2, data: input.data, step: input.step ?? 1 }; } });
  queue.update({ ...queue.state.data, name: 'retained' }); await assert.rejects(queue.goTo(2), /offline/);
  assert.equal(queue.state.data.name, 'retained'); assert.equal(queue.state.draft.step, 1); assert.equal(queue.state.status, 'error');
  fail = false; await queue.retry(); assert.equal(queue.state.status, 'saved'); assert.equal(queue.state.draft.data.name, 'retained');
});
test('competing revisions stop autosave and preserve my input; explicit copy accepts server reset identity and progress', async () => {
  let saves = 0;
  const queue = new DraftSaveQueue(draft(), { save: async () => { saves++; throw Object.assign(new Error('conflict'), { status: 409 }); }, copy: async data => ({ ...draft(), id: 'd2', data: { ...data, id: 'o2' } }) });
  queue.update({ ...queue.state.data, name: 'mine' }); await assert.rejects(queue.flush());
  queue.update({ ...queue.state.data, description: 'new input' }); await assert.rejects(queue.flush()); assert.equal(saves, 1); assert.equal(queue.state.status, 'conflict');
  await queue.copyAsNew(); assert.equal(queue.state.draft.id, 'd2'); assert.equal(queue.state.data.id, 'o2'); assert.equal(queue.state.draft.step, 1); assert.equal(queue.state.data.name, 'mine'); assert.equal(queue.state.data.description, 'new input');
});
test('server readback mismatch never claims saved or drops client input', async () => {
  const queue = new DraftSaveQueue(draft(), { save: async () => ({ ...draft(), revision: 2 }) });
  queue.update({ ...queue.state.data, name: 'mine' }); await assert.rejects(queue.flush(), /读回/); assert.equal(queue.state.status, 'error'); assert.equal(queue.state.data.name, 'mine');
});
test('autosave joins an in-flight step change instead of racing its CAS revision', async () => {
  const gate = pause(); let server = draft(), calls = 0, active = 0;
  const queue = new DraftSaveQueue(server, { save: async (id, input) => {
    assert.equal(active++, 0, 'writes must serialize'); calls++; if (calls === 1) await gate.promise;
    assert.equal(input.revision, server.revision); server = { ...server, data: input.data, step: input.step ?? server.step, revision: server.revision + 1 }; active--; return server;
  } });
  const navigation = queue.goTo(2); await Promise.resolve(); await Promise.resolve();
  queue.update({ ...queue.state.data, name: 'typed while moving' }); const autosave = queue.flush();
  gate.resolve(); await navigation; await autosave; assert.equal(server.data.name, 'typed while moving'); assert.equal(server.step, 2);
});
test('copy keeps inputs typed while copying and uses new object identity for the pending follow-up save', async () => {
  const gate = pause(); const queue = new DraftSaveQueue(draft(), { copy: async data => { await gate.promise; return { ...draft(), id: 'd2', data: { ...data, id: 'o2' } }; }, save: async (id, input) => ({ ...draft(), id, revision: input.revision + 1, data: input.data }) });
  queue.update({ ...queue.state.data, name: 'before' }); const copying = queue.copyAsNew(); queue.update({ ...queue.state.data, name: 'after' }); gate.resolve(); await copying;
  assert.equal(queue.state.status, 'pending'); assert.equal(queue.state.data.name, 'after'); assert.equal(queue.state.data.id, 'o2'); await queue.flush(); assert.equal(queue.state.draft.data.name, 'after');
});
test('database jsonb key ordering does not invalidate an otherwise exact server readback', async () => {
  const original = draft(); const queue = new DraftSaveQueue(original, { save: async (id, input) => ({ ...original, revision: 2, data: Object.fromEntries(Object.entries(input.data).reverse()) }) });
  queue.update({ ...queue.state.data, name: 'ordered' }); await queue.flush(); assert.equal(queue.state.status, 'saved');
});
test('mismatching copy readback preserves the complete retained input and error buffer', async () => {
  const queue = new DraftSaveQueue(draft(), { save: async () => draft(), copy: async input => ({ ...draft(), id: 'd2', data: { ...input, id: 'o2', name: 'lost my input' } }) });
  queue.update({ ...queue.state.data, name: 'retained client input', semanticRefs: [{ semanticId: 's', version: '1' }] });
  await assert.rejects(queue.copyAsNew(), /读回/); assert.equal(queue.state.status, 'error'); assert.equal(queue.state.data.name, 'retained client input'); assert.equal(queue.state.draft.id, 'd1'); assert.equal(queue.state.data.id, 'o1'); assert.match(queue.state.error, /读回/);
});
test('copy rejects invalid state, progress or unchanged identity without adopting or marking saved', async () => {
  for (const override of [{ status: 'completed' }, { step: 4, maxStep: 4 }, { id: 'd1' }, { data: { ...draft().data, id: 'o1' } }]) {
    const queue = new DraftSaveQueue(draft(), { save: async () => draft(), copy: async input => ({ ...draft(), id: 'd2', data: { ...input, id: 'o2' }, ...override }) });
    queue.update({ ...queue.state.data, name: 'mine' }); await assert.rejects(queue.copyAsNew(), /读回/); assert.equal(queue.state.data.name, 'mine'); assert.equal(queue.state.status, 'error');
  }
});
test('copy mismatch also preserves newer inputs typed while the copy response is pending', async () => {
  const gate = pause(); const queue = new DraftSaveQueue(draft(), { save: async () => draft(), copy: async input => { await gate.promise; return { ...draft(), id: 'd2', data: { ...input, id: 'o2', description: 'wrong' } }; } });
  queue.update({ ...queue.state.data, name: 'before' }); const copying = queue.copyAsNew(); queue.update({ ...queue.state.data, name: 'after' }); gate.resolve(); await assert.rejects(copying, /读回/); assert.equal(queue.state.data.name, 'after'); assert.equal(queue.state.data.id, 'o1'); assert.equal(queue.state.status, 'error');
});
