import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validateModel} from '../src/ontology/domain.ts';
import {applyModelingCommand,checkPublication} from '../src/ontology/modeling.ts';

import {stateFixture} from './object-state-fixture.ts';
const context={workspaceId:'test',secret:'test-secret'};
test('enum default is validated against explicit draft then frozen semantic values; decimal and date remain typed',()=>{
 const s=stateFixture(),p=s.model.working.objects[0].properties[3];
 s.model.semantics.items=[{id:'status',versions:[],draft:{name:'状态',key:'status',kind:'enum',definition:'状态',scope:'test',changeNote:'initial',source:{title:'test',version:'1',location:'1',excerpt:'state',available:true},settings:{values:[{value:'未复核',name:'未复核',meaning:'尚未复核'}]}}}];
 Object.assign(p,{type:'enum',enumSemanticId:'status',enumSemanticIdVersion:'__draft__'});
 assert.doesNotThrow(()=>validateModel(s.model));
 const check=checkPublication(s,{kind:'object',objectId:'orders'},context);
 const published=applyModelingCommand(s,{type:'publish-object',objectId:'orders',version:'1.0',scope:'test',changeNote:'test',reviewToken:check.reviewToken},context);
 assert.notEqual((published.releases[0].snapshot.objects as any[])[0].properties[3].enumSemanticIdVersion,'__draft__');
 assert.doesNotThrow(()=>validateModel(published));
 p.defaultRule={kind:'literal',value:'not-allowed'};assert.throws(()=>validateModel(s.model),/默认/);
 for(const [type,value] of [['number','0.1'],['date','2026-10-20'],['boolean',false]]){
  Object.assign(p,{type,defaultRule:{kind:'literal',value}});delete p.enumSemanticId;delete p.enumSemanticIdVersion;assert.doesNotThrow(()=>validateModel(s.model));
 }
 for(const [type,value] of [['number',0.1],['number','1e999'],['date','2026-02-30'],['boolean','false']]){
  Object.assign(p,{type,defaultRule:{kind:'literal',value}});assert.throws(()=>validateModel(s.model),/默认/);
 }
});
test('typed defaults reject wrong type, source ownership, unknown grammar and unsupported platform type at save boundary',()=>{
 for(const mutate of [
  (p:any)=>p.defaultRule.value=true,(p:any)=>p.origin='source',(p:any)=>p.defaultRule.kind='expression',
  (p:any)=>p.defaultRule.extra=1,(p:any)=>p.type='reference',
 ]){
  const s=stateFixture();mutate(s.model.working.objects[0].properties[3]);
  assert.throws(()=>validateModel(s.model),/默认/);
 }
});
test('identity runtime contract rejects ambiguity, mutable keys and unknown runtime grammar',()=>{
 for(const mutate of [
  (s:any)=>s.model.working.identityRules[0].runtime.version=2,
  (s:any)=>s.model.working.identityRules[0].keys=['review'],
  (s:any)=>s.model.working.identityRules[0].keys=[],
  (s:any)=>s.model.working.identityRules.push({...s.model.working.identityRules[0],id:'another'}),
 ]){
  const s=stateFixture();mutate(s);assert.throws(()=>validateModel(s.model),/身份/);
 }
});
test('explicit null clears extension while omission preserves; formal publication freezes contracts',()=>{
 const s=stateFixture();validateModel(s.model);
 const object=structuredClone(s.model.working.objects[0]);delete object.properties[3].defaultRule;
 let next=applyModelingCommand(s,{type:'save-definition',collection:'objects',definition:object},context);
 assert.deepEqual(next.working.objects[0].properties[3].defaultRule,{kind:'literal',value:'未复核'});
 object.properties[3].defaultRule=null;
 next=applyModelingCommand({...s,model:next},{type:'save-definition',collection:'objects',definition:object},context);
 assert.equal(next.working.objects[0].properties[3].defaultRule,null);
 const check=checkPublication(s,{kind:'object',objectId:'orders'},context);
 const published=applyModelingCommand(s,{type:'publish-object',objectId:'orders',version:'1.0',scope:'test',changeNote:'test',reviewToken:check.reviewToken},context);
 assert.deepEqual((published.releases[0].snapshot.objects as any[])[0].properties[3].defaultRule,{kind:'literal',value:'未复核'});
 const invalid=stateFixture();invalid.model.working.objects[0].properties[3].defaultRule={kind:'literal',value:5} as any;
 assert.equal(checkPublication(invalid,{kind:'object',objectId:'orders'},context).canPublish,false);
 const rule={...s.model.working.identityRules[0],runtime:null};
 assert.equal(applyModelingCommand(s,{type:'save-definition',collection:'identityRules',definition:rule as any},context).working.identityRules[0].runtime,null);
});
