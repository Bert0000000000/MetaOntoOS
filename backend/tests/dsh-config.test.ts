import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/app.ts';
import type {RuntimeConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {initialSharedState,applySharedCommand} from '../src/shared/domain.ts';
import {DomainError} from '../src/ontology/domain.ts';
import {PgDialect} from 'drizzle-orm/pg-core';
import type {SQL} from 'drizzle-orm';
import type {SharedState} from '../../frontend/packages/workbench/src/contracts/shared.ts';

const config:RuntimeConfig={
  databaseUrl:'postgres://fixture:fixture@127.0.0.1:1/fixture',apiToken:'fixture-private-host-token-00000000000',
  port:3199,workspaceId:'fixed-workspace',operatorId:'fixed-owner',vaultKey:Buffer.alloc(32,1).toString('base64url'),
  webOrigin:'http://127.0.0.1:3103',auth:{url:'http://127.0.0.1:1',anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'owner@example.test',bootstrapTokenHash:'0'.repeat(64)}
};

test('only the private dsh config GET bypasses account login; business routes still require a session',async t=>{
  // Database bootstrap is unrelated to HTTP routing; no test opens a real database.
  t.mock.method(SharedRepository.prototype,'prepare',async()=>{});
  const state=initialSharedState(config.operatorId);
  const reader=t.mock.method(SharedRepository.prototype,'readPublishedDshConfig',async()=>({version:state.dsh.version,flags:state.dsh.effective!}));
  const brandReader=t.mock.method(SharedRepository.prototype,'readPublishedBrand',async()=>({version:state.brand.version,brand:state.brand.effective!}));
  const app=await createApp(config),server=app.getHttpAdapter().getInstance();
  const headers={authorization:'Bearer '+config.apiToken};
  try {
    for(const authorization of [undefined,'Bearer wrong','Basic '+config.apiToken]){
      const response=await server.inject({method:'GET',url:'/api/internal/dsh/config',headers:authorization?{authorization}:{}});
      assert.equal(response.statusCode,401);
      assert.equal(response.json().code,'UNAUTHORIZED');
      const brand=await server.inject({method:'GET',url:'/api/internal/dsh/brand',headers:authorization?{authorization}:{}});
      assert.equal(brand.statusCode,401);
      assert.equal(brand.json().code,'UNAUTHORIZED');
    }
    const response=await server.inject({method:'GET',url:'/api/internal/dsh/config',headers});
    assert.equal(response.statusCode,200);
    assert.deepEqual(response.json(),{version:1,flags:{plan:true,goal:true,subagents:true,agentTeams:false,mcp:false,webSearch:true,webFetch:true,fileEditing:true,shell:true,backgroundJobs:true,sessionLog:false}});
    const brand=await server.inject({method:'GET',url:'/api/internal/dsh/brand',headers});
    assert.equal(brand.statusCode,200);
    assert.deepEqual(brand.json(),{version:1,brand:state.brand.effective});
    assert.equal(brandReader.mock.callCount(),1);
    const spoofed=await server.inject({method:'GET',url:'/api/internal/dsh/config?workspaceId=other&operatorId=other',headers:{...headers,'x-workspace-id':'other','x-operator-id':'other'}});
    assert.deepEqual(spoofed.json(),response.json());
    for(const url of ['/api/shared/state','/api/shared/history','/api/ontology/model','/api/ontology/drafts','/api/auth/session','/api/auth/accounts']){
      const business=await server.inject({method:'GET',url,headers});
      assert.equal(business.statusCode,401,url);
      assert.equal(business.json().code,'UNAUTHORIZED',url);
    }
    for(const method of ['HEAD','POST','PUT','DELETE'] as const){
      const result=await server.inject({method,url:'/api/internal/dsh/config',headers:{...headers,origin:config.webOrigin!}});
      assert.ok(result.statusCode>=400,method+' must not read published config');
    }
    reader.mock.mockImplementation(async()=>{throw new DomainError('fixture unavailable',503,'DSH_CONFIG_UNAVAILABLE');});
    const unavailable=await server.inject({method:'GET',url:'/api/internal/dsh/config',headers});
    assert.equal(unavailable.statusCode,503);assert.equal(unavailable.json().code,'DSH_CONFIG_UNAVAILABLE');
  }finally{
    await app.close();
  }
});

test('private host reads and persists version metadata without a business identity',async t=>{
  t.mock.method(SharedRepository.prototype,'prepare',async()=>{});
  let record:{current:string;status:'update-available';checkedAt:string;official:{tag:string;version:string}[];recommended:{tag:string;version:string};updateAvailable:boolean;message:string;error:null;autoCheck:{enabled:boolean;intervalMinutes:number;nextCheckAt:string};updatedAt:string}|null=null;
  t.mock.method(SharedRepository.prototype,'readDshVersion',async()=>record);
  const save=t.mock.method(SharedRepository.prototype,'persistDshVersion',async(value:unknown)=>{record=value as typeof record;return value;});
  const app=await createApp(config),server=app.getHttpAdapter().getInstance(),headers={authorization:'Bearer '+config.apiToken,origin:config.webOrigin!};
  const value={current:'0.2.1-alpha.2',status:'update-available' as const,checkedAt:'2026-10-17T00:00:00.000Z',official:[{tag:'latest',version:'0.2.0-rc.2'},{tag:'next',version:'0.2.1-rc.2'},{tag:'alpha',version:'0.2.1-alpha.5'}],recommended:{tag:'alpha',version:'0.2.1-alpha.5'},updateAvailable:true,message:'官方 alpha 通道有更新版本 0.2.1-alpha.5。',error:null,autoCheck:{enabled:true,intervalMinutes:360,nextCheckAt:'2026-10-17T06:00:00.000Z'},updatedAt:'2026-10-17T00:00:00.000Z'};
  try{
    const empty=await server.inject({method:'GET',url:'/api/internal/dsh/version',headers});assert.equal(empty.statusCode,200);assert.equal(empty.json(),null);
    const saved=await server.inject({method:'POST',url:'/api/internal/dsh/version',payload:value,headers});assert.equal(saved.statusCode,200);assert.deepEqual(saved.json(),value);assert.equal(save.mock.callCount(),1);
    const readback=await server.inject({method:'GET',url:'/api/internal/dsh/version',headers});assert.deepEqual(readback.json(),value);
    assert.equal((await server.inject({method:'GET',url:'/api/internal/dsh/version'})).statusCode,401);
    assert.ok([404,405].includes((await server.inject({method:'PUT',url:'/api/internal/dsh/version',headers})).statusCode));
    assert.equal((await server.inject({method:'GET',url:'/api/shared/state',headers})).statusCode,401);
  }finally{await app.close();}
});

function databaseFixture(initial:SharedState|null){
  let state=initial;
  const queries:{sql:string;params:unknown[]}[]=[],options:unknown[]=[];
  const dialect=new PgDialect();
  const tx={execute:async(query:SQL)=>{
    const built=dialect.sqlToQuery(query);queries.push(built);
    assert.match(built.sql,/^select /i,'trusted config reads cannot mutate state');
    if(built.sql.includes('set_config')){
      assert.deepEqual(built.params,[config.workspaceId,config.operatorId]);return [];
    }
    assert.match(built.sql,/state\s*->\s*'dsh'/i,'read only the dsh projection');
    assert.deepEqual(built.params,[config.workspaceId]);
    assert.doesNotMatch(built.sql,/for update/i);
    return state?[{dsh:structuredClone(state.dsh)}]:[];
  }};
  const connection={client:{end:async()=>{}},db:{transaction:async(run:(tx:unknown)=>Promise<unknown>,configuration:unknown)=>{options.push(configuration);return run(tx);}}} as unknown as NonNullable<ConstructorParameters<typeof SharedRepository>[1]>;
  return {connection,queries,options,setState:(value:SharedState|null)=>{state=value;}};
}

test('trusted published dsh reads follow publish, preserve drafts and bypass business principal permissions',async()=>{
  let state=initialSharedState(config.operatorId);
  const fixture=databaseFixture(state);
  const repo=new SharedRepository({...config,principalId:'missing-business-principal',sessionCreatedAt:'2000-01-01T00:00:00.000Z'},fixture.connection);
  const read=()=>repo.readPublishedDshConfig();
  try {
    const initial=await read();
    assert.equal(initial.version,1);assert.equal(initial.flags!.shell,true);
    state=applySharedCommand(state,config.operatorId,{revision:state.revision,action:'dsh-save',payload:{id:'shell',enabled:false}});fixture.setState(state);
    const saved=structuredClone(state);
    assert.deepEqual(await read(),initial,'draft must not be returned before publication');
    assert.deepEqual(state,saved,'reading must preserve the saved draft');
    state=applySharedCommand(state,config.operatorId,{revision:state.revision,action:'dsh-publish',payload:{}});fixture.setState(state);
    const published=await read();
    assert.equal(published.version,2);assert.equal(published.flags!.shell,false);
    assert.deepEqual(Object.keys(published).sort(),['flags','version']);
    assert.ok(fixture.options.every(option=>(option as {accessMode:string}).accessMode==='read only'));
    assert.equal(fixture.queries.length,6);
  }finally{await repo.close();}
});

test('missing workspace or unpublished effective configuration fails closed without bootstrap',async()=>{
  const fixture=databaseFixture(null),repo=new SharedRepository(config,fixture.connection);
  const read=()=>repo.readPublishedDshConfig();
  try {
    await assert.rejects(read(),error=>(error as {status:number}).status===503);
    const unpublished=initialSharedState(config.operatorId);unpublished.dsh.effective=null;fixture.setState(unpublished);
    await assert.rejects(read(),error=>(error as {status:number}).status===503);
    assert.equal(fixture.queries.length,4);
  }finally{await repo.close();}
});
