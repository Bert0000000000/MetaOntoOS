import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttpOntologyServices } from '../src/services/http-ontology-service.ts';
import { createOntologySeed } from '../src/services/ontology-service.ts';
const snapshot={schemaVersion:1,revision:4,updatedAt:'2026-10-15T00:00:00Z',source:'database',model:createOntologySeed()};
test('modeling HTTP persists through the protected API, validates revision, readback and synchronizes dashboard',async()=>{
  const calls=[],updates=[];
  const services=createHttpOntologyServices({fetch:async(url,init)=>{calls.push({url,init});return new Response(JSON.stringify(snapshot));},onSnapshot:s=>updates.push(s)});
  assert.equal(typeof services.modeling?.command,'function');
  const command={type:'delete-semantic',id:'draft-only'};
  assert.deepEqual(await services.modeling.command(command,3),snapshot);
  assert.equal(calls[0].url,'/metaontoos-platform/ontology-api/modeling/command');assert.deepEqual(JSON.parse(calls[0].init.body),{command,revision:3});assert.equal(calls[0].init.credentials,'same-origin');assert.equal(new Headers(calls[0].init.headers).has('authorization'),false);assert.equal(updates.length,1);
  await assert.rejects(services.modeling.command(command,-1),/修订/);
  const malformed=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify({...snapshot,revision:3}))});
  await assert.rejects(malformed.modeling.command(command,3),/修订|读回/);
  const wrong=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify(snapshot))});
  await assert.rejects(wrong.modeling.command({type:'save-semantic',id:'new-id',draft:{name:'未保存'}},3),/读回/);
});
test('modeling rejects malformed successful check/preview responses and preserves API errors',async()=>{
  const bad=createHttpOntologyServices({fetch:async()=>new Response('{}')});
  await assert.rejects(bad.modeling.check({kind:'model'}),/核对.*无效/);
  await assert.rejects(bad.modeling.preview({objectId:'o'}),/预览.*无效/);
  const conflict=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify({message:'核对已过期',code:'REVIEW_STALE'}),{status:409})});
  await assert.rejects(conflict.modeling.command({type:'publish-model'},4),e=>e.status===409&&e.code==='REVIEW_STALE');
});
test('modeling check and preview carry only the documented target/request and retain source provenance',async()=>{
  const calls=[],target={kind:'semantic',id:'s'},request={objectId:'o',mode:'draft'};
  const review={target,revision:4,reviewToken:'a'.repeat(64),errors:[],warnings:[],impacts:[],diff:[],breaking:false,canPublish:true};
  const preview={revision:4,mode:'draft',modelVersion:null,objectId:'o',status:'unavailable',message:'未接入',sources:[{bindingId:'b',sourceId:'s',sourceName:'已存来源',sourceEntity:'e',example:true,adapter:'persisted-registered-source-copy',status:'unavailable',message:'不可用',missingFields:[],rows:[]}]};
  const service=createHttpOntologyServices({fetch:async(url,init)=>{calls.push({url,init});return new Response(JSON.stringify(url.endsWith('/check')?review:preview));}}).modeling;
  assert.deepEqual(await service.check(target),review);assert.deepEqual(JSON.parse(calls[0].init.body),{target});
  assert.deepEqual(await service.preview(request),preview);assert.deepEqual(JSON.parse(calls[1].init.body),{request});
});
