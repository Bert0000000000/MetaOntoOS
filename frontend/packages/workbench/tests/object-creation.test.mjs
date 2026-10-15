import test from 'node:test';
import assert from 'node:assert/strict';
import { DraftSaveQueue } from '../src/features/ontology/object-creation.ts';
const draft = () => ({ id: 'd1', revision: 1, status: 'draft', step: 1, maxStep: 1, createdAt: '', updatedAt: '', completionRequested: false, data: { id: 'o1', name: '', key: '', parentId: '', description: '', identifier: '', lifecycle: [], semanticRefs: [], properties: [] } });
const pause = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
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
