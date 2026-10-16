import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
test('employee edits and single-flight receipts survive remount without late writes crossing discarded or identity sessions',async()=>{
 const {createEmployeeEditStore,newEmployeeEdit}=await import('../src/features/ai/employees/employee-edit-session.ts');
 const store=createEmployeeEditStore(),owner={},other={},edit=newEmployeeEdit();edit.name='未保存';store.set(owner,{resource:null,edit});edit.name='changed caller';assert.equal(store.get(owner).edit.name,'未保存');assert.equal(store.get(other),null);
 let finish;const gate=new Promise(r=>finish=r),run=store.write(owner,()=>gate);assert.equal(store.write(owner,()=>{throw Error('duplicate');}),run);assert.equal(store.get(owner).pending,true);
 const receipt={kind:'employee',id:'receipt',revision:0};finish(receipt);await run;store.set(owner,{resource:null,edit:newEmployeeEdit()});assert.equal(store.get(owner).committed.id,'receipt');assert.equal((await store.write(owner,()=>{throw Error('repeat');})).id,'receipt');
 store.clear(owner);let late;store.set(owner,{resource:null,edit:newEmployeeEdit()});const old=store.write(owner,()=>new Promise(r=>late=r));await Promise.resolve();store.clear(owner);const next=newEmployeeEdit();next.name='新身份输入';store.set(owner,{resource:null,edit:next});late(receipt);await old;assert.equal(store.get(owner).edit.name,'新身份输入');assert.equal(store.get(owner).committed,undefined);assert.equal(store.get(other),null);
});
test('actual employee hub defaults to employee and renders exactly three primary areas without requests in SSR',async()=>{
 const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
 const result=integrationRequire('esbuild').buildSync({stdin:{contents:`export * from './features/ai/AiHubPage.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react'],loader:{'.css':'empty'}});
 const compiled={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
 const {createHttpAiService}=await import('../src/services/http-ai-service.ts');
 const text=renderToStaticMarkup(React.createElement(compiled.exports.AiHubPage,{service:createHttpAiService({fetch:async()=>{throw Error('SSR must not send requests');}}),runtime:{models:async()=>({default:null,groups:[],unavailableProviders:[]}),openSettings(){}}}));
 for(const label of ['数字员工','A2A / MCP 连接','任务与测评'])assert.ok(text.includes(label));
 assert.equal((text.match(/data-ai-area=/g)||[]).length,3);assert.equal(text.includes('智能资源类型'),false);assert.ok(text.includes('data-ai-area="employees" aria-current="page"'));
});
test('employee HTTP decoder accepts safe employee snapshots and strictly resolves matching fixed version',async()=>{
 const {createHttpAiService}=await import('../src/services/http-ai-service.ts');
 const config={description:'',role:'x',responsibilities:['x'],instructions:'',useCases:[],boundaries:[],inputRequirements:'',outputRequirements:'',provider:{mode:'initiator-default'},skills:[],allowedTools:[]};
 const id='78c6791a-8436-45ca-8043-3f177a34af20',record={id,key:'employee',kind:'employee',name:'核对员',revision:1,status:'active',publishedVersion:1,draft:config,createdAt:'2026-10-16T00:00:00Z',updatedAt:'2026-10-16T00:00:00Z',createdBy:'person',updatedBy:'person'},version={resourceId:id,kind:'employee',name:record.name,version:1,config,at:record.createdAt,actorId:'person'};
 const seen=[],service=createHttpAiService({fetch:async url=>{seen.push(url);return Response.json(url.endsWith('/versions/1')?version:record);}});
 assert.deepEqual(await service.get(id),record);assert.deepEqual(await service.resolvePublishedVersion(id,1),version);assert.ok(seen[1].endsWith('/versions/1'));
 for(const bad of [{...version,version:2},{...version,resourceId:'other'},{...version,kind:'bogus'},{...version,config:{...config,provider:{mode:'named',providerId:'p',modelId:'m',endpoint:'bad'}}}])await assert.rejects(createHttpAiService({fetch:async()=>Response.json(bad)}).resolvePublishedVersion(id,1));
});
