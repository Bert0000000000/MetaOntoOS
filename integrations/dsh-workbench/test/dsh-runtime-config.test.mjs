import test from 'node:test';
import assert from 'node:assert/strict';
import {transformPreset,validatePublishedConfig,featureIds,policyId} from '../src/dsh-runtime-config.mjs';

const flags=Object.fromEntries(featureIds.map(id=>[id,true]));flags.agentTeams=false;
const fixture=()=>({id:'custom',model:'existing-model',persona:{keep:true},plugins:[
  {id:'shell',name:'@deepseek-ai/dsh-tool-pwsh',disabled:{__jsExpr:"process.platform !== 'win32'"},config:{timeoutMs:123}},
  {id:'planning',name:'cordis:group',group:true,config:[{id:'plan',name:'@deepseek-ai/dsh-plan-mode',config:{section:'existing guidance'}}]},
  {id:'delegation',name:'cordis:group',group:true,config:[{id:'spawn',name:'@deepseek-ai/dsh-tool-subagent',config:{provider:'custom'}},{id:'workflow',name:'@deepseek-ai/dsh-workflow-ptc'}]},
  {id:'web',name:'@deepseek-ai/dsh-tool-web',config:{searchTimeoutMs:100,search:false}},
  {id:'fs',name:'@deepseek-ai/dsh-tool-fs'},
  {id:'private-native',name:'custom-plugin',config:{opaque:'preserved-value'}}
]});
test('published contract rejects incomplete, conflicting and invalid versions',()=>{
  assert.deepEqual(validatePublishedConfig({version:2,flags}),{version:2,flags});
  for(const input of [{version:-1,flags},{version:1,flags:{plan:true}},{version:1,flags:{...flags,agentTeams:true}},{version:1,flags:{...flags,unexpected:true}}])assert.throws(()=>validatePublishedConfig(input));
});
test('managed disable and re-enable preserves native predicates, settings and independent plugins',()=>{
  const before=fixture(),off={...flags,plan:false,shell:false,subagents:false,webFetch:false,backgroundJobs:false,fileEditing:false};
  const disabled=transformPreset(before,{version:2,flags:off},'file:///host/policy.mjs');
  assert.equal(disabled.plugins[0].disabled,true);assert.equal(disabled.plugins[0].config.enableRunInBackground,false);
  assert.equal(disabled.plugins[1].config[0].disabled,true);assert.equal(disabled.plugins[2].config[1].disabled,true);
  assert.equal(disabled.plugins[3].config.fetch,false);assert.equal(disabled.plugins[4].disabled,undefined);
  assert.deepEqual(disabled.plugins[5],before.plugins[5]);assert.equal(before.plugins.length,6);
  const enabled=transformPreset(disabled,{version:3,flags},'file:///host/policy.mjs');
  assert.deepEqual(enabled.plugins.slice(0,6),before.plugins);
  assert.equal(enabled.model,before.model);assert.deepEqual(enabled.persona,before.persona);
  assert.equal(enabled.plugins.at(-1).id,policyId);assert.equal(enabled.plugins.at(-1).config.teamEligible,true);
  assert.deepEqual(transformPreset(enabled,{version:3,flags},'file:///host/policy.mjs'),enabled);
});
test('minimal stays minimal and team only replaces eligible delegation',()=>{
  const native={id:'minimal',plugins:[{id:'persona',name:'@deepseek-ai/dsh-persona'}]};
  const teams={...flags,subagents:false,agentTeams:true};
  const minimal=transformPreset(native,{version:3,flags:teams},'file:///host/policy.mjs');
  assert.equal(minimal.plugins.length,2);assert.equal(minimal.plugins.at(-1).config.teamEligible,false);
  assert.equal(minimal.plugins.at(-1).inject.includes('agentTeams'),false);
  const standard=transformPreset(fixture(),{version:3,flags:teams},'file:///host/policy.mjs');
  assert.equal(standard.plugins.at(-1).config.teamEligible,true);assert.equal(standard.plugins[2].config[0].disabled,true);
  assert.equal(standard.plugins.at(-1).inject.includes('agentTeams'),true);
});
