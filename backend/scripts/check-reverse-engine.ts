import assert from 'node:assert/strict';
import {runReverseEngine} from '../src/recognition/engine-process.ts';

// Exercise the production subprocess protocol without network, credentials or database writes.
const sheet='readiness';
const stages:string[]=[];
const controller=new AbortController();
const timer=setTimeout(()=>controller.abort(),15000);
try {
 const result=await runReverseEngine({
  rows:[{sheet,row:2,values:{code:'A001'}}],headers:{[sheet]:['code']},
  context:'Readiness fixture',questions:[],existingTypes:[],
 },async request=>{
  stages.push(request.stage);
  if(request.stage==='concepts')return {
   schemaVersion:2,name:'Readiness',classes:[{id:'item',name:'Item',description:'Readiness fixture',
    properties:[{id:'code',name:'Code',dataType:'text'}],identity:['code'],identityStatus:'proposed',
    identityReason:'Fixture identifier',labelProperty:'code',accepted:false,
    evidence:[{kind:'source',detail:'Fixture source',sheet,columns:['code']}]}],
   relationships:[],mappings:[],notes:[],semantics:{context:'',questions:[],definitions:[]},
  };
  if(request.stage==='mapping')return {mappings:[{id:'item_source',classId:'item',sheet,bindings:{code:'code'},reason:'Fixture mapping',accepted:false}]};
  return {repairs:[]};
 },controller.signal);
 assert.ok(stages.includes('concepts')&&stages.includes('mapping'));
 assert.equal(result.draft.classes[0].id,'item');
 assert.equal(result.draft.mappings[0].bindings.code,'code');
 assert.equal(result.quality.fullDataRows,1);
 console.log('Reverse ontology engine ready (local fixture; no model or database calls).');
} catch(error) {
 console.error('Reverse ontology engine readiness failed:',error instanceof Error ? error.message : 'Unknown error',
  error && typeof error==='object' && 'code' in error ? error.code : 'ENGINE_CHECK_FAILED');
 process.exitCode=1;
} finally {clearTimeout(timer);}
