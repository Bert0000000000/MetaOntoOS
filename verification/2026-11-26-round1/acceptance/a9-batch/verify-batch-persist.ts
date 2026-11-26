import assert from 'node:assert/strict';
import {SourceImportService} from '../../../../backend/src/ontology-kernel/source-import.ts';
import {canonicalDigest} from '../../../../backend/src/ontology-kernel/validation.ts';

const definition = {modelId: 'a9', version: '1', objectTypes: [{id: 'device', properties: [{id: 'name', kind: 'string', required: true}]}], relationTypes: []};
const model = {modelId: 'a9', version: '1', digest: canonicalDigest(definition)};
const baseSource = {kind: 'http-snapshot', datasetId: 'd', sourceId: 's', runId: 'r', row: 1, keyDigest: 'PRIVATE', inputDigest: 'input-a9', mappingRunId: 'run-a9', planDigest: 'plan-a9'};
const baseObject = {objectId: 'obj-a9', typeId: 'device', model, values: {name: 'one'}, revision: 1, source: baseSource};

let objects: any[] = [];
const operations = new Map<string, any>();
const batchStore: any = {
  transaction: async (_w: string, write: boolean, fn: (tx: any) => Promise<any>) => {
    const next = structuredClone(objects);
    const tx = {
      getDataRevision: async () => write ? '2' : '1',
      getModel: async () => ({definition, digest: model.digest, revision: 2, status: 'published'}),
      getActiveModel: async () => model,
      getObjects: async (ids: string[]) => next.filter(o => ids.includes(o.objectId)),
      appendObjects: async (records: any[]) => { next.push(...records); },
      getOperation: async (id: string) => operations.get(id) ?? null,
      saveOperation: async (op: any) => { operations.set(op.operationId, op); },
    };
    const result = await fn(tx);
    if (write) objects = next;
    return result;
  },
};
const service = new SourceImportService(batchStore);
const lease = {workspaceId: 'w', principalId: 'a', authorizationRevision: '1', assertUnexpired: () => {}, authorizer: async () => ({revision: '1'})};
const batchId = 'b'.repeat(32);
const input = {
  id: 'batch-run', actorId: 'a', graphRevision: '1', planDigest: 'plan-a9', inputDigest: 'input-a9', batchId,
  model, expected: [{objectId: 'obj-a9', revision: 0, fields: ['name']}],
  objects: [{...baseObject, revision: 1, source: {...baseSource, mappingRunId: 'batch-run', batchId}}],
  digest: 'batch-digest',
};
const outcome = await service.apply(lease, input);
assert.equal(outcome.state, 'committed');
assert.equal(objects.length, 1);
assert.equal(objects[0].source.batchId, batchId, 'committed object must persist explicit batchId');
assert.equal(objects[0].source.mappingRunId, 'batch-run');

const wrongInput = {
  ...input, id: 'batch-wrong', digest: 'wrong-digest',
  expected: [{objectId: 'obj-wrong', revision: 0, fields: ['name']}],
  objects: [{...baseObject, objectId: 'obj-wrong', revision: 1, source: {...baseSource, mappingRunId: 'batch-wrong', batchId: 'c'.repeat(32)}}],
};
const wrong = await service.apply(lease, wrongInput);
assert.deepEqual(wrong, {state: 'rejected', operationId: 'mapping-batch-wrong', code: 'INVALID_SOURCE'});
assert.equal(objects.length, 1);

console.log(JSON.stringify({verdict: true, persistedBatchId: objects[0].source.batchId, persistedMappingRunId: objects[0].source.mappingRunId, mismatchRejected: wrong}, null, 2));
