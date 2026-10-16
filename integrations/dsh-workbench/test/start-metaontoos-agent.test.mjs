import test from 'node:test';
import assert from 'node:assert/strict';
import {startMetaOntoOSConversation} from '../src/start-metaontoos-agent.mjs';
const workspaces=()=>({list:{getSnapshot:()=>({items:[{workspaceId:'default-workspace',sessionIds:['new-session']}]})},initializeDefault:async()=>({workspaceId:'default-workspace'})});
test('employee starts a fresh explicit native MetaOntoOS session without a default-setting mutation',async()=>{
 const calls=[];let catalogued=false;
 const ctx={workspaces:workspaces(),layout:{beginNavigation:()=>new AbortController().signal},remote:{session:{create:async args=>{calls.push(args);return {ok:true,value:{sessionId:'new-session',agentPreset:'metaontoos'}};}}},sessions:{list:{getSnapshot:()=>({ids:catalogued?['new-session']:[]})},refresh:async()=>{catalogued=true;calls.push('refresh');}},uiWorkspace:{openSession:id=>{assert.ok(catalogued,'official retain rejects identities missing from the client catalogue');calls.push(id);}}};
 await startMetaOntoOSConversation(ctx,{current:()=>true,cwd:'/workspace'});
 assert.deepEqual(calls,[{workspaceId:'default-workspace',agentPreset:'metaontoos'},'refresh','new-session']);
});
test('a preexisting catalogue pull is followed by a fresh pull, and silent failures stay closed',async()=>{
 for(const mode of ['inflight','denied']){
  let pulls=0;const opened=[],ids=[];
  const ctx={workspaces:workspaces(),layout:{beginNavigation:()=>new AbortController().signal},remote:{session:{create:async()=>({ok:true,value:{sessionId:'new-session',agentPreset:'metaontoos'}})}},sessions:{list:{getSnapshot:()=>({ids,byId:{'new-session':{id:'new-session'}}})},refresh:async()=>{pulls++;if(mode==='inflight'&&pulls===2)ids.push('new-session');}},uiWorkspace:{openSession:id=>opened.push(id)}};
  if(mode==='denied'){await assert.rejects(startMetaOntoOSConversation(ctx,{current:()=>true}));assert.deepEqual(opened,[]);}else{await startMetaOntoOSConversation(ctx,{current:()=>true});assert.deepEqual(opened,['new-session']);}
  assert.equal(pulls,2);
 }
});
test('account changes and superseding navigation while cataloguing never open the created session',async()=>{
 for(const mode of ['account','navigation','failure']){
  const navigation=new AbortController(),opened=[];let current=true;
  const ctx={workspaces:workspaces(),layout:{beginNavigation:()=>navigation.signal},remote:{session:{create:async()=>({ok:true,value:{sessionId:'new-session',agentPreset:'metaontoos'}})}},sessions:{refresh:async()=>{if(mode==='account')current=false;if(mode==='navigation')navigation.abort();if(mode==='failure')throw Error('private-catalogue-details');}},uiWorkspace:{openSession:id=>opened.push(id)}};
  await assert.rejects(startMetaOntoOSConversation(ctx,{current:()=>current}),error=>!error.message.includes('private-catalogue-details'));assert.deepEqual(opened,[]);
 }
});
test('late account changes, superseding navigation and native refusal do not open a session',async()=>{
 for(const mode of ['account','navigation','refusal','wrong-preset']){
  const abort=new AbortController(),opened=[];let valid=true;
  const ctx={workspaces:workspaces(),layout:{beginNavigation:()=>abort.signal},remote:{session:{create:async()=>{if(mode==='account')valid=false;if(mode==='navigation')abort.abort();return mode==='refusal'?{ok:false,error:{message:'private-data'}}:{ok:true,value:{sessionId:'new-session',agentPreset:mode==='wrong-preset'?'standard':'metaontoos'}};}}},uiWorkspace:{openSession:id=>opened.push(id)}};
  await assert.rejects(startMetaOntoOSConversation(ctx,{current:()=>valid,cwd:'/workspace'}),error=>!error.message.includes('private-data'));assert.deepEqual(opened,[]);
 }
});
test('unavailable or superseded default workspace never creates an ungrouped or replacement-preset session',async()=>{
 for(const mode of ['missing','failure','account','navigation']){
  const navigation=new AbortController();let valid=true,created=false;
  const ctx={layout:{beginNavigation:()=>navigation.signal},workspaces:{list:{getSnapshot:()=>({items:[]})},initializeDefault:async signal=>{assert.equal(signal,navigation.signal);if(mode==='account')valid=false;if(mode==='navigation')navigation.abort();if(mode==='failure')throw Error('private-workspace-details');return mode==='missing'?undefined:{workspaceId:'default-workspace'};}},remote:{session:{create:async()=>{created=true;}}}};
  await assert.rejects(startMetaOntoOSConversation(ctx,{current:()=>valid}),error=>!error.message.includes('private-workspace-details'));assert.equal(created,false);
 }
});
test('existing selected or sole custom workspace is reused and composer membership is awaited',async()=>{
 for(const selected of [undefined,'previous-session']){
  const listeners=new Set(),workspace={workspaceId:'custom',sessionIds:['previous-session']},calls=[];let phase='create';
  const ctx={layout:{beginNavigation:()=>new AbortController().signal},uiSession:{adapter:{current:{getSnapshot:()=>({key:selected})}}},workspaces:{list:{getSnapshot:()=>({items:selected?[{workspaceId:'other',sessionIds:[]},workspace]:[workspace]}),subscribe:fn=>{listeners.add(fn);queueMicrotask(()=>{workspace.sessionIds.push('new-session');phase='ready';fn();});return()=>listeners.delete(fn);}},initializeDefault:async()=>{throw Error('ineligible for existing custom workspaces');}},remote:{session:{create:async args=>{calls.push(args);return {ok:true,value:{sessionId:'new-session',agentPreset:'metaontoos'}};}}},sessions:{refresh:async()=>{},list:{getSnapshot:()=>({ids:['new-session']})}},uiWorkspace:{openSession:()=>{assert.equal(phase,'ready');calls.push('opened');}}};
  await startMetaOntoOSConversation(ctx,{current:()=>true});assert.deepEqual(calls,[{workspaceId:'custom',agentPreset:'metaontoos'},'opened']);assert.equal(listeners.size,0);
 }
});
