import test from 'node:test';
import assert from 'node:assert/strict';
import {isModelCall} from '../src/contracts/model-call-response.ts';
import * as state from '../src/features/ai/model-check-state.ts';
const id='78c6791a-8436-45ca-8043-3f177a34af20';
const config={description:'',mode:'external',protocol:'openai-completions',modelId:'fixture-model',endpoint:'https://api.deepseek.com',credentialRef:'provider',capabilities:['text']};
const snapshot={resourceId:id,selection:{kind:'version',version:2,revision:5},config};
const call={id,actorId:'reader',resourceId:id,kind:'check',snapshot,stateVersion:1,status:'failed',createdAt:'2026-10-16T00:00:00.000Z',finishedAt:'2026-10-16T00:00:00.123Z',leaseUntil:'2026-10-16T00:01:00Z',errorCode:'PROVIDER_UNAVAILABLE',output:null,attempts:[{number:1,snapshot,state:'failed',errorCode:'PROVIDER_UNAVAILABLE'}]};
test('legacy absent attempt metadata remains readable as unknown while invalid supplied metadata is rejected',()=>{
 assert.equal(isModelCall(call),true);
 assert.equal(isModelCall({...call,cancellationRequestedAt:call.createdAt}),true);assert.equal(isModelCall({...call,cancellationRequestedAt:'invalid'}),false);
 for(const patch of [{credentialVersion:0},{requestId:'bad id'},{usage:{inputTokens:4}},{usage:{inputTokens:-1,outputTokens:2}},{startedAt:'invalid'}])assert.equal(isModelCall({...call,attempts:[{...call.attempts[0],...patch}]}),false);
 assert.equal(isModelCall({...call,attempts:[{...call.attempts[0],credentialVersion:null,startedAt:null,finishedAt:null,requestId:null,usage:null}]}),true);
});
test('elapsed uses persisted attempt boundaries and keeps missing or interrupted measurements unknown',()=>{
 assert.equal(typeof state.modelAttemptElapsedMs,'function');
 const elapsed=state.modelAttemptElapsedMs,attempt={...call.attempts[0],startedAt:call.createdAt,finishedAt:call.finishedAt};
 assert.equal(elapsed(attempt),123);assert.equal(elapsed({...attempt,finishedAt:null}),null);assert.equal(elapsed(call.attempts[0]),null);
 assert.equal(elapsed({...attempt,finishedAt:'2026-10-15T23:59:59Z'}),null);
 assert.equal(elapsed({...attempt,state:'unknown',errorCode:'WORKER_INTERRUPTED_UNKNOWN'}),null);
 assert.equal(elapsed({...attempt,state:'unknown',errorCode:'CANCELLATION_ACK_UNKNOWN'}),null);
 assert.equal(elapsed({...attempt,finishedAt:attempt.startedAt}),0,'clock precision may record an actual immediate completion');
});
export {call};
