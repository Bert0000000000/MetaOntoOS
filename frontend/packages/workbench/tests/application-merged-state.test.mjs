import test from 'node:test';
import assert from 'node:assert/strict';
import {validateApplicationResponse} from '../src/contracts/application-response.mjs';
import {createHttpApplicationService} from '../src/services/http-application-service.ts';
import {succeededView} from './application-fixtures.mjs';
function merged(){
 const v=succeededView();v.proposal.targets[0].revision=2;
 v.proposal.result.changes[0].revision=3;
 v.proposal.result.changes[0].values={...v.proposal.targets[0].after,retained:'first-action',flag:false};
 return v;
}
test('complete persisted state accepts retained fields while frozen assignments remain correlated',async()=>{
 const v=merged(),p=v.proposal;
 // Preserve the existing wider response-key contract for C1 formal property IDs.
 p.result.changes[0].values['k'.repeat(4000)]='v'.repeat(4000);
 assert.equal(validateApplicationResponse('read',v,{id:p.id}),v);
 const service=createHttpApplicationService({fetch:async()=>new Response(JSON.stringify(v),{headers:{'Content-Type':'application/json'}})});
 assert.deepEqual(await service.execute(p.id,{digest:p.digest,revision:1,idempotencyKey:'same-key'}),v);
 assert.deepEqual(await service.read(p.id),v);service.dispose();
});
test('merged-state acceptance preserves assignment, identity, revision and retained-value boundaries',()=>{
 const mutations=[
  v=>{v.proposal.result.changes[0].values.review='wrong';},
  v=>{delete v.proposal.result.changes[0].values.review;},
  v=>{v.proposal.result.changes[0].businessIdentityKey='other';},
  v=>{v.proposal.result.changes[0].revision=4;},
  v=>{v.proposal.result.changes.push(structuredClone(v.proposal.result.changes[0]));},
  v=>{v.proposal.result.errorCode='failure';},
  ...[null,1,{},[], 'x'.repeat(4001)].map(value=>v=>{v.proposal.result.changes[0].values.retained=value;}),
  ...['','x'.repeat(4001)].map(key=>v=>{v.proposal.result.changes[0].values[key]='invalid';}),
  v=>{Object.assign(v.proposal.result.changes[0].values,Object.fromEntries(Array.from({length:525},(_,i)=>['field'+i,'x'.repeat(4000)])));},
 ];
 for(const mutate of mutations){const v=merged();mutate(v);assert.throws(()=>validateApplicationResponse('read',v,{id:v.proposal.id}),e=>e.code==='INVALID_APPLICATION_RESPONSE');}
 // Audit values must pass the same independent validation, even if the main receipt is valid.
 const v=merged();v.audit.at(-1).result=structuredClone(v.proposal.result);v.audit.at(-1).result.changes[0].values.retained={bad:true};
 assert.throws(()=>validateApplicationResponse('read',v,{id:v.proposal.id}),e=>e.code==='INVALID_APPLICATION_RESPONSE');
});
