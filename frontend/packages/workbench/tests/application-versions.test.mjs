import test from 'node:test';
import assert from 'node:assert/strict';
import {validateApplicationRequest} from '../src/contracts/application.mjs';
import {validateApplicationResponse} from '../src/contracts/application-response.mjs';
import {appId,appDraft,publishedApp,app} from './application-fixtures.mjs';
const snapshot={...publishedApp,publishedVersion:1,publishedDefinitionVersion:1};
const definitionVersion=1;
const versionOne={appId,version:1,appRevision:1,appName:snapshot.name,definition:snapshot.publishedDefinition,definitionVersion,provider:snapshot.provider,publishedAt:snapshot.publishedAt,publishedBy:snapshot.publishedBy,snapshot};
const versionTwo={...versionOne,version:2,appRevision:2,definition:'b'.repeat(64),snapshot:{...snapshot,revision:2,publishedVersion:2,publishedDefinition:'b'.repeat(64),publishedAt:'2026-10-21T00:00:00Z',updatedAt:'2026-10-21T00:00:00Z'}};
const invalidResponse=error=>error.code==='INVALID_APPLICATION_RESPONSE';
test('version requests require exact UUID and positive safe integer version without query parameters',()=>{
 assert.deepEqual(validateApplicationRequest('app-versions',{appId}),{appId});
 assert.deepEqual(validateApplicationRequest('app-version-read',{appId,version:1}),{appId,version:1});
 assert.deepEqual(validateApplicationRequest('app-version-read',{appId,version:2147483647}),{appId,version:2147483647});
 for(const input of [{},{appId:'not-a-uuid'},{appId:appId.replace('66666666','AAAA6666')},{appId,extra:true},{appId,version:1},{appId:null}])
  assert.throws(()=>validateApplicationRequest('app-versions',input),e=>e.message==='INVALID_APPLICATION_CONTRACT',JSON.stringify(input));
 for(const version of [0,-1,1.5,'1',null,NaN,Infinity,2147483648])
  assert.throws(()=>validateApplicationRequest('app-version-read',{appId,version}),e=>e.message==='INVALID_APPLICATION_CONTRACT',String(version));
 for(const input of [{appId},{appId,version:1,extra:true},{appId,version:1,actor:'other'}])
  assert.throws(()=>validateApplicationRequest('app-version-read',input),e=>e.message==='INVALID_APPLICATION_CONTRACT',JSON.stringify(input));
});
test('version lists are descending summaries for one app and reject duplicates or foreign identifiers',()=>{
 const list={appId,items:[{...versionTwo,snapshot:undefined},versionTwo,versionOne].slice(1).map(({snapshot,...summary})=>summary)};
 assert.deepEqual(validateApplicationResponse('app-versions',list,{appId}),list);
 assert.deepEqual(validateApplicationResponse('app-versions',{appId,items:[]},{appId}),{appId,items:[]});
 for(const [value,expected] of [
  [{appId,items:[versionTwo,versionTwo]},{appId}],
  [{appId,items:[versionOne,versionTwo]},{appId}],
  [{appId,items:[{...versionOne,appId:'99999999-9999-4999-8999-999999999999'}]},{appId}],
  [{appId:'99999999-9999-4999-8999-999999999999',items:[]},{appId}],
  [{appId,items:[{...versionOne,version:0}]},{appId}],
  [{appId,items:[{...versionOne,definition:'short'}]},{appId}],
  [{appId,items:[{...versionOne,definitionVersion:0}]},{appId}],
  [{appId,items:[{...versionOne,publishedBy:null}]},{appId}],
  [{appId},{appId}],
 ])assert.throws(()=>validateApplicationResponse('app-versions',value,expected),invalidResponse);
});
test('version reads are self-consistent snapshots and must match the requested app and version',()=>{
 const view={version:versionOne};
 assert.deepEqual(validateApplicationResponse('app-version-read',view,{appId,version:1}),view);
 for(const [value,expected] of [
  [{version:versionOne},{appId,version:2}],
  [{version:{...versionOne,appId:'99999999-9999-4999-8999-999999999999'}},{appId,version:1}],
  [{version:{...versionOne,version:2}},{appId,version:2}],
  [{version:{...versionOne,appRevision:3}},{appId,version:1}],
  [{version:{...versionOne,definition:'c'.repeat(64)}},{appId,version:1}],
  [{version:{...versionOne,definitionVersion:2}},{appId,version:1}],
  [{version:{...versionOne,snapshot:{...snapshot,publishedVersion:2}}},{appId,version:1}],
  [{version:{...versionOne,snapshot:{...snapshot,publishedVersion:undefined}}},{appId,version:1}],
  [{version:{...versionOne,snapshot:{...snapshot,id:'99999999-9999-4999-8999-999999999999'}}},{appId,version:1}],
  [{version:{...versionOne,snapshot:{...appDraft,id:appId,...app,status:'draft',publishedVersion:1}}},{appId,version:1}],
  [{version:{...versionOne,snapshot:{...snapshot,publishedDefinition:'c'.repeat(64)}}},{appId,version:1}],
  [{version:{...versionOne,snapshot:{...snapshot,provider:'other@1'}}},{appId,version:1}],
  [{version:{...versionOne,snapshot:null}},{appId,version:1}],
  [{version:{...versionOne,publishedBy:{accountId:'other',principalId:'human'}}},{appId,version:1}],
 ])assert.throws(()=>validateApplicationResponse('app-version-read',value,expected),invalidResponse);
});
test('run summaries carry optional appVersion and run views carry exactly their pinned startup snapshot',()=>{
 const run={id:'77777777-7777-4777-8777-777777777777',appId,appName:snapshot.name,appRevision:1,appVersion:1,appDefinition:snapshot.publishedDefinition,status:'active',revision:0,startedAt:snapshot.publishedAt,updatedAt:snapshot.publishedAt,closedAt:null,eventCount:0,lastTrigger:null,events:[]};
 const view={run,appSnapshot:snapshot};
 assert.deepEqual(validateApplicationResponse('run-start',view,{appId}),view);
 assert.deepEqual(validateApplicationResponse('run-read',view,{id:run.id}),view);
 // Legacy responses without a version or snapshot stay valid.
 const legacyRun={...run};delete legacyRun.appVersion;
 assert.deepEqual(validateApplicationResponse('run-read',{run:legacyRun},{id:run.id}),{run:legacyRun});
 assert.deepEqual(validateApplicationResponse('run-read',{run},{id:run.id}),{run});
 // run-list sorts by descending run id, so the legacy item uses an older id.
 const legacyListed={...run,id:'77777777-7777-4777-8777-777777777770'};delete legacyListed.appVersion;
 assert.deepEqual(validateApplicationResponse('run-list',{request:{limit:20,appId},items:[run,legacyListed],nextCursor:null},{limit:20,appId}),{request:{limit:20,appId},items:[run,legacyListed],nextCursor:null});
 for(const version of [0,-1,1.5,'1',2147483648])assert.throws(()=>validateApplicationResponse('run-read',{run:{...run,appVersion:version}},{id:run.id}),invalidResponse,String(version));
 for(const [value,expected] of [
  [{run,appSnapshot:{...snapshot,id:'99999999-9999-4999-8999-999999999999'}},{id:run.id}],
  [{run,appSnapshot:{...snapshot,publishedDefinition:'c'.repeat(64)}},{id:run.id}],
  [{run,appSnapshot:{...snapshot,publishedVersion:2}},{id:run.id}],
  [{run,appSnapshot:{...snapshot,status:'retired',revision:2,retiredAt:'2026-10-22T00:00:00Z',retiredBy:{accountId:'account',principalId:'human'}}},{id:run.id}],
  [{run,appSnapshot:appDraft},{id:run.id}],
  [{run,appSnapshot:null},{id:run.id}],
  [{run:{...legacyRun,appDefinition:snapshot.publishedDefinition},appSnapshot:{...snapshot,publishedDefinition:'c'.repeat(64)}},{id:run.id}],
 ])assert.throws(()=>validateApplicationResponse('run-read',value,expected),invalidResponse);
});
test('published apps may carry publishedVersion while drafts never can',()=>{
 const value={app:snapshot};
 assert.deepEqual(validateApplicationResponse('app-read',value,{id:appId}),value);
 assert.deepEqual(validateApplicationResponse('app-read',{app:publishedApp},{id:appId}),{app:publishedApp});
 for(const version of [0,-1,1.5,'1',2147483648])
  assert.throws(()=>validateApplicationResponse('app-read',{app:{...snapshot,publishedVersion:version}},{id:appId}),invalidResponse,String(version));
 assert.throws(()=>validateApplicationResponse('app-read',{app:{...app,publishedVersion:1}},{id:appId}),invalidResponse);
});
