import test from 'node:test';
import assert from 'node:assert/strict';
import {startMetaOntoOSConversation} from '../src/start-metaontoos-agent.mjs';
test('employee starts a fresh explicit native MetaOntoOS session without a default-setting mutation',async()=>{
 const calls=[];
 const ctx={layout:{beginNavigation:()=>new AbortController().signal},remote:{session:{create:async args=>{calls.push(args);return {ok:true,value:{sessionId:'new-session',agentPreset:'metaontoos'}};}}},uiWorkspace:{openSession:id=>calls.push(id)}};
 await startMetaOntoOSConversation(ctx,{current:()=>true,cwd:'/workspace'});
 assert.deepEqual(calls,[{request:{cwd:'/workspace',agentPreset:'metaontoos'}},'new-session']);
});
test('late account changes, superseding navigation and native refusal do not open a session',async()=>{
 for(const mode of ['account','navigation','refusal','wrong-preset']){
  const abort=new AbortController(),opened=[];let valid=true;
  const ctx={layout:{beginNavigation:()=>abort.signal},remote:{session:{create:async()=>{if(mode==='account')valid=false;if(mode==='navigation')abort.abort();return mode==='refusal'?{ok:false,error:{message:'private-data'}}:{ok:true,value:{sessionId:'new-session',agentPreset:mode==='wrong-preset'?'standard':'metaontoos'}};}}},uiWorkspace:{openSession:id=>opened.push(id)}};
  await assert.rejects(startMetaOntoOSConversation(ctx,{current:()=>valid,cwd:'/workspace'}),error=>!error.message.includes('private-data'));assert.deepEqual(opened,[]);
 }
});
