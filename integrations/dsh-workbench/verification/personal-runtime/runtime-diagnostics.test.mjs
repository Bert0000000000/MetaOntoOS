import test from 'node:test';
import assert from 'node:assert/strict';
import {createRuntimeGeneration,unexpectedPoolFailures} from './runtime-diagnostics.mjs';

test('only the production closed-branch code after explicit actual pool close is teardown cancellation',async()=>{
 const report={},generation=createRuntimeGeneration(report,()=> 'cold-restore');
 const coded={generation:generation.record.id,endedAt:Date.now(),failure:{code:'PERSONAL_RUNTIME_POOL_CLOSED'}};
 assert.deepEqual(unexpectedPoolFailures(report.runtimeGenerations,[coded]),[coded]);
 const order=[],pool=generation.pool({async close(){order.push('pool');}}),runtime=generation.runtime({async close(){order.push('runtime');await pool.close();}});
 await runtime.close();assert.deepEqual(order,['runtime','pool']);
 coded.endedAt=Date.now();assert.deepEqual(unexpectedPoolFailures(report.runtimeGenerations,[coded]),[]);
 const generic={...coded,failure:{code:null}},serving={...coded,endedAt:generation.record.poolClosingAt-1};
 assert.deepEqual(unexpectedPoolFailures(report.runtimeGenerations,[generic,serving]),[generic,serving]);
 assert.ok(generation.record.closingAt<=generation.record.poolClosingAt);assert.ok(generation.record.poolClosedAt<=generation.record.closedAt);
});
