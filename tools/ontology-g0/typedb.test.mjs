import test from 'node:test';
import assert from 'node:assert/strict';
import { assertResponse, validateOptions, decodeResponse, expectNativeRejection } from './typedb.mjs';

test('negative constraint evidence accepts only its expected native code and verified readback', async () => {
  const native = code => async () => assertResponse(400, { code, message: 'native rejection' });
  assert.equal((await expectNativeRejection(native('CNT9'), ['CNT9'], async () => ({ count: 1 }))).code, 'CNT9');
  for (const action of [native('SYNTAX1'), native('CNT5'), async () => assertResponse(500, { code: 'CNT9', message: 'server failure' }), async () => { throw new Error('[CNT9] fetch failed'); }, async () => { throw new AggregateError([new Error('cleanup failed')]); }, async () => {}]) {
    await assert.rejects(expectNativeRejection(action, ['CNT9'], async () => ({ count: 1 })));
  }
  await assert.rejects(expectNativeRejection(native('CNT9'), ['CNT9'], async () => { throw new Error('readback failed'); }), /readback failed/);
});

test('schema endpoint plain TypeQL is preserved without treating arbitrary malformed JSON as success', () => {
  assert.equal(decodeResponse('define entity product;', '/v1/databases/g0_test/schema'), 'define entity product;');
  assert.throws(() => decodeResponse('not json', '/v1/transactions/open'));
  assert.deepEqual(decodeResponse('{"answers":[]}', '/v1/transactions/t/query'), { answers: [] });
});

test('TypeDB body-level errors and truncated answers cannot become passing evidence', () => {
  assert.throws(() => assertResponse(200, { error: { code: 'TYPE_ERROR', message: 'bad role' } }), /TYPE_ERROR/);
  assert.throws(() => assertResponse(200, { code: 'TYPE_ERROR', message: 'bad role' }), /TYPE_ERROR/);
  assert.throws(() => assertResponse(200, { answers: [], warning: 'answer limit exceeded' }), /incomplete/);
  assert.deepEqual(assertResponse(200, { answers: [] }), { answers: [] });
});

test('probe refuses remote hosts, unexpected ports and unsafe database names before connecting', () => {
  for (const origin of ['https://example.com', 'http://127.0.0.1:54321', 'http://admin:secret@127.0.0.1:56641']) {
    assert.throws(() => validateOptions({ origin, runId: 'g0_test' }));
  }
  assert.throws(() => validateOptions({ origin: 'http://127.0.0.1:56641', runId: '../main' }));
  assert.equal(validateOptions({ origin: 'http://127.0.0.1:56641', runId: 'g0_test' }).database, 'g0_g0_test');
});
