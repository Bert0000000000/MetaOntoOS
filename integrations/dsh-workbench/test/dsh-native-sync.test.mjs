import test from 'node:test';
import assert from 'node:assert/strict';
import {agentTeamBundle,boundFeatureForBundle,boundFeatureForPlugin,overlayBundleEnvelope,overlayPluginEnvelope,boundChangeEnvelope} from '../src/dsh-native-sync.mjs';

test('the official Team bundle reads the shared agentTeams flag',()=>{
  assert.equal(boundFeatureForBundle(agentTeamBundle),'agentTeams');
  assert.equal(boundFeatureForBundle('@deepseek-ai/dsh-experimental-session-search'),undefined);
  const original={type:'server-response',rpcId:'r1',result:{ok:true,value:[
    {name:agentTeamBundle,enabled:false},
    {name:'@deepseek-ai/dsh-experimental-session-search',enabled:false},
  ]}};
  const overlaid=overlayBundleEnvelope(original,{agentTeams:true});
  assert.equal(overlaid.result.value[0].enabled,true);
  assert.equal(overlaid.result.value[1].enabled,false);
  assert.equal(original.result.value[0].enabled,false);
  assert.deepEqual(overlayBundleEnvelope(original,{agentTeams:false}).result.value[0],{name:agentTeamBundle,enabled:false});
});

test('the official subagent row reads the shared subagents flag without touching other rows',()=>{
  assert.equal(boundFeatureForPlugin('include:subagent'),'subagents');
  assert.equal(boundFeatureForPlugin('include:agent-loop'),undefined);
  const original={type:'server-response',rpcId:'r3',result:{ok:true,value:[
    {entryId:'include:subagent',enabled:true},
    {entryId:'include:agent-loop',enabled:true},
  ]}};
  const overlaid=overlayPluginEnvelope(original,{subagents:false});
  assert.equal(overlaid.result.value[0].enabled,false);
  assert.equal(overlaid.result.value[1].enabled,true);
  assert.equal(original.result.value[0].enabled,true);
});

test('a shared Team change returns the official ChangeResult envelope',()=>{
  assert.deepEqual(boundChangeEnvelope('r2',agentTeamBundle,true),{
    type:'server-response',rpcId:'r2',result:{ok:true,value:{
      changed:true,application:'applied',stage:'enable',target:agentTeamBundle,enabled:true,
    }},
  });
});
