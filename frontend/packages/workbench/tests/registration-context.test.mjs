import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {compileFunction} from 'node:vm';
import {fileURLToPath} from 'node:url';
const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
const bundle=integrationRequire('esbuild').buildSync({stdin:{contents:"export {registrationContext,createHttpRegistrationContextService} from './services/http-registration-context-service.ts';",resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'ts'},bundle:true,platform:'node',format:'cjs',write:false});
const compiled={exports:{}};compileFunction(bundle.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
const {registrationContext,createHttpRegistrationContextService}=compiled.exports;
const digest='a'.repeat(64);
const model={schemaVersion:2,working:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]};
const head={revision:7,workspaceRevision:7,modelRevision:12,modelId:'supply',version:'auto-3',digest,modelVersion:'auto-3',modelDigest:digest,source:'internal-draft',model,readAt:'2026-11-06T00:00:00.000Z'};
test('the registration context envelope accepts only the internal-head contract, never a legacy snapshot',()=>{
 assert.deepEqual(registrationContext(structuredClone(head)),head);
 // Old backends omit the additive revision fields; those responses keep working.
 const legacy={revision:7,modelId:'supply',version:'auto-3',digest,source:'internal-draft',model,readAt:'2026-11-06T00:00:00.000Z'};
 assert.deepEqual(registrationContext(legacy),legacy);
 for(const invalid of [
  null,
  {schemaVersion:1,revision:7,source:'database',model},
  {...head,revision:-1},
  {...head,revision:1.5},
  {...head,modelId:''},
  {...head,version:'  '},
  {...head,digest:'xyz'},
  {...head,source:'active'},
  {...head,workspaceRevision:8},
  {...head,modelRevision:undefined},
  {...head,modelVersion:undefined},
  {...head,modelDigest:undefined},
  {...head,modelVersion:'auto-4'},
  {...head,modelDigest:'b'.repeat(64)},
  {...head,modelRevision:-1},
  {...head,model:{schemaVersion:1,revision:1,source:'database',model:{}}},
  {...head,model:{...model,working:{...model.working,bindings:undefined}}},
  {...head,readAt:'not-a-date'},
 ])assert.throws(()=>registrationContext(invalid),(error)=>error.code==='INVALID_REGISTRATION_CONTEXT');
});
test('the http service reads the fixed same-origin route and surfaces backend errors',async()=>{
 const calls=[];const fetcher=async(url,init)=>{calls.push({url,init});return{ok:true,status:200,headers:new Map([['content-type','application/json']]),json:async()=>structuredClone(head)};};
 fetcher.calls=calls;
 const service=createHttpRegistrationContextService({fetch:fetcher});
 const value=await service.load();
 assert.equal(value.source,'internal-draft');
 assert.equal(calls.length,1);assert.equal(calls[0].url,'/metaontoos-platform/ontology-api/modeling/registration-context');
 assert.equal(calls[0].init.method,'GET');assert.equal(calls[0].init.credentials,'same-origin');
 const denied=async()=>({ok:false,status:403,headers:new Map([['content-type','application/json']]),json:async()=>({message:'缺少权限',code:'FORBIDDEN'})});
 await assert.rejects(createHttpRegistrationContextService({fetch:denied}).load(),(error)=>error.status===403&&error.message==='缺少权限');
 const malformed=async()=>({ok:true,status:200,headers:new Map([['content-type','application/json']]),json:async()=>({revision:1})});
 await assert.rejects(createHttpRegistrationContextService({fetch:malformed}).load(),(error)=>error.code==='INVALID_REGISTRATION_CONTEXT');
});
