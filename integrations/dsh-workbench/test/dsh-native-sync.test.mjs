import test from 'node:test';
import assert from 'node:assert/strict';
import {boundFeatureForBundle,boundFeatureForPlugin,overlayBundleEnvelope,overlayPluginEnvelope,boundChangeEnvelope} from '../src/dsh-native-sync.mjs';

test('no official bundle switch carries a shared capability flag in dsh 0.2.3',()=>{
  assert.equal(boundFeatureForBundle('@deepseek-ai/dsh-experimental-agent-team-profile'),undefined);
  const original={type:'server-response',rpcId:'r1',result:{ok:true,value:[
    {name:'@deepseek-ai/dsh-base',enabled:true},
    {name:'@deepseek-ai/dsh-web-app',enabled:true},
  ]}};
  const overlaid=overlayBundleEnvelope(original,{agentTeams:true});
  assert.deepEqual(overlaid.result.value,original.result.value);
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

test('a shared capability change returns the official ChangeResult envelope',()=>{
  const target='@deepseek-ai/dsh-experimental-plugin-market-bundle';
  assert.deepEqual(boundChangeEnvelope('r2',target,true),{
    type:'server-response',rpcId:'r2',result:{ok:true,value:{
      changed:true,application:'applied',stage:'enable',target,enabled:true,
    }},
  });
});
