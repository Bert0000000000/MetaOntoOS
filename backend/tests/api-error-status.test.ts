import {test} from 'node:test';
import assert from 'node:assert/strict';
import {apiErrorCause,apiErrorStatus} from '../src/app.ts';
import {DomainError} from '../src/ontology/domain.ts';

function postgresError(code:string,message:string):Error {
  return Object.assign(new Error(message),{name:'PostgresError',code});
}

test('api errors keep domain status and map database lock waits to a retryable state',()=>{
  assert.equal(apiErrorStatus(new DomainError('运行查询参数无效。',422,'INVALID_RUN_QUERY')),422);
  assert.equal(apiErrorStatus(new DomainError('数据服务暂不可用。',503,'DATA_UNAVAILABLE')),503);
  assert.equal(apiErrorStatus(new Error('boom')),500);
  assert.equal(apiErrorStatus(postgresError('57014','canceling statement due to statement timeout')),503);
  assert.equal(apiErrorStatus(postgresError('55P03','could not obtain lock on row')),503);
  assert.equal(apiErrorStatus(postgresError('23505','duplicate key value violates unique constraint')),500);
  assert.equal(apiErrorStatus(null),500);
});

test('api error cause logs are bounded and carry no request material',()=>{
  assert.deepEqual(apiErrorCause(postgresError('57014','canceling statement due to statement timeout')),{name:'PostgresError',code:'57014',message:'canceling statement due to statement timeout'});
  const long=Object.assign(new Error('x'.repeat(1000)),{code:42});
  assert.deepEqual(apiErrorCause(long),{name:'Error',code:null,message:'x'.repeat(300)});
  assert.equal(apiErrorCause(null),null);
  assert.equal(apiErrorCause(undefined),null);
});
