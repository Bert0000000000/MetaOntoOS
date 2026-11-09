import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID,randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
test('shared HTTP API enforces authentication, validation, secrecy, stale conflicts and ontology permissions',async()=>{
  const config={...await readConfig(),workspaceId:'test-shared-api-'+randomUUID(),vaultKey:randomBytes(32).toString('base64url')};
  const app=await createApp(config),server=app.getHttpAdapter().getInstance();
  const request=async(method:'GET'|'POST',path:string,payload?:Record<string,unknown>,authorized=true)=>server.inject({method,url:'/api/shared'+path,payload,headers:authorized?{authorization:`Bearer ${config.apiToken}`}:{}});
  try{
    assert.equal((await request('GET','/state',undefined,false)).statusCode,401);
    let response=await request('GET','/state');assert.equal(response.statusCode,200);let state=response.json().state;
    const command=async(action:string,payload:Record<string,unknown>={})=>{const r=await request('POST','/commands',{action,payload,revision:state.revision});if(r.statusCode===200)state=r.json().state;return r;};
    assert.equal((await command('member-status',{id:config.operatorId,status:'disabled'})).statusCode,422);
    const secret='http-secret-'+randomBytes(16).toString('hex');response=await command('credential-save',{id:'api-key',name:'API凭据',subjectIds:[config.operatorId],resourceIds:['ontology'],secret});assert.equal(response.statusCode,200);assert.equal(response.body.includes(secret),false);
    assert.equal((await command('settings-save',{...state.settings.draft,concurrency:'5'})).statusCode,422);
    assert.equal((await request('POST','/commands',{action:'dsh-save',payload:{id:'shell',enabled:false},revision:0})).statusCode,409);
    assert.equal((await request('POST','/credentials/check',{id:'api-key',subjectId:config.operatorId,resourceId:'ontology'})).json().ok,true);
    assert.equal((await request('GET','/history')).body.includes(secret),false);
    assert.equal((await command('role-save',{id:'block-ontology',name:'拒绝本体',grants:[{resourceId:'ontology',actions:['read','write'],effect:'deny',recordScope:'all',hiddenFields:[]}]})).statusCode,200);
    await command('role-publish',{id:'block-ontology'});
    await command('member-save',{id:config.operatorId,name:'操作员',email:'',kind:'human',roleIds:['administrator','block-ontology']});
    const denied=await server.inject({method:'GET',url:'/api/ontology/archive/model',headers:{authorization:`Bearer ${config.apiToken}`}});assert.equal(denied.statusCode,403);
    assert.equal((await server.inject({method:'GET',url:'/api/%6fntology/archive/model',headers:{authorization:`Bearer ${config.apiToken}`}})).statusCode,403);
    await command('member-save',{id:config.operatorId,name:'操作员',email:'',kind:'human',roleIds:['administrator']});
    // The archive read does not bootstrap; initialize the isolated workspace via the read-only draft list.
    assert.equal((await server.inject({method:'GET',url:'/api/ontology/drafts',headers:{authorization:`Bearer ${config.apiToken}`}})).statusCode,200);
    assert.equal((await server.inject({method:'GET',url:'/api/ontology/archive/model',headers:{authorization:`Bearer ${config.apiToken}`}})).statusCode,200);
    const readonly=await createApp({...config,sharedReadOnly:true});try{const ro=readonly.getHttpAdapter().getInstance();assert.equal((await ro.inject({method:'GET',url:'/api/shared/state',headers:{authorization:`Bearer ${config.apiToken}`}})).json().canManage,false);assert.equal((await ro.inject({method:'POST',url:'/api/shared/commands',payload:{action:'settings-publish',revision:state.revision,payload:{}},headers:{authorization:`Bearer ${config.apiToken}`}})).statusCode,403);}finally{await readonly.close();}
  }finally{
    await app.close();const saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')),admin=postgres(saved.databaseUrl,{max:1});
    try{await admin.begin(async tx=>{await tx`delete from metaontoos_shared.secrets where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ontology.model_history where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ontology.workspaces where id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});}finally{await admin.end();}
  }
});
