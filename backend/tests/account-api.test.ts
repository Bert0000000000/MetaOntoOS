import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {providerFixture} from './identity-provider-fixture.ts';
test('HTTP login binds real verified account to each business call and logout cannot fall back to the host owner',async()=>{
  const provider=await providerFixture(),bootstrapToken=randomUUID(),password='HTTP-Fixture-Password-729!';
  const config={...await readConfig(),workspaceId:'test-account-http-'+randomUUID(),webOrigin:'http://127.0.0.1:3103',auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
  const app=await createApp(config),server=app.getHttpAdapter().getInstance();
  const call=(method:'GET'|'POST'|'PUT',url:string,payload?:Record<string,unknown>,cookie?:string,origin=config.webOrigin)=>server.inject({method,url,payload,headers:{authorization:'Bearer '+config.apiToken,origin,...(cookie?{cookie}:{}),'x-operator-id':config.operatorId}});
  try {
    const meta=await call('GET','/api/auth/config');assert.equal(meta.statusCode,200);assert.equal(meta.json().bootstrapRequired,true);assert.equal(meta.body.includes(config.auth.serviceRoleKey),false);
    assert.equal((await call('GET','/api/ontology/model')).statusCode,401);
    assert.equal((await call('POST','/api/auth/initialize',{email:config.auth.bootstrapEmail,password,bootstrapToken},undefined,'https://hostile.invalid')).statusCode,403);
    assert.equal((await call('POST','/api/auth/initialize',{email:config.auth.bootstrapEmail,password,bootstrapToken,principalId:'attacker'})).statusCode,422);
    const initialized=await call('POST','/api/auth/initialize',{email:config.auth.bootstrapEmail,password,bootstrapToken});assert.equal(initialized.statusCode,200);assert.equal(initialized.json().user.principalId,config.operatorId);
    const cookie=String(initialized.headers['set-cookie']).split(';')[0];assert.match(String(initialized.headers['set-cookie']),/HttpOnly/);assert.equal(initialized.body.includes('cookie'),false);assert.equal(initialized.body.includes('refresh'),false);
    const adminSession=await call('GET','/api/auth/session',undefined,cookie);
    assert.equal(adminSession.statusCode,200);assert.deepEqual(adminSession.json().capabilities,{dshAdmin:true});
    assert.equal(adminSession.json().user.dshAdmin,undefined);assert.equal(adminSession.body.includes('sessionId'),false);
    assert.equal((await call('GET','/api/ontology/model',undefined,cookie)).statusCode,200);
    let state=(await call('GET','/api/shared/state',undefined,cookie)).json().state;
    const commands=async(action:string,payload:Record<string,unknown>)=>{const r=await call('POST','/api/shared/commands',{revision:state.revision,action,payload},cookie);assert.equal(r.statusCode,200);state=r.json().state;};
    await commands('role-save',{id:'reader-role',name:'Reader',grants:[{resourceId:'ontology',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}]});await commands('role-publish',{id:'reader-role'});
    await commands('member-save',{id:'reader',name:'Reader',kind:'human',email:'reader@example.test',roleIds:['reader-role'],delegateId:''});
    assert.equal((await call('POST','/api/auth/accounts',{principalId:'reader',email:'reader@example.test',password},cookie)).statusCode,200);
    assert.equal((await call('POST','/api/shared/commands',{revision:state.revision,action:'member-delete',payload:{id:'reader'}},cookie)).statusCode,409);
    assert.equal((await call('POST','/api/shared/commands',{revision:state.revision,action:'member-save',payload:{id:'reader',name:'Replacement',kind:'service',email:'',roleIds:[],delegateId:config.operatorId}},cookie)).statusCode,409);
    const loggedIn=await call('POST','/api/auth/login',{email:'reader@example.test',password});assert.equal(loggedIn.statusCode,200);const readerCookie=String(loggedIn.headers['set-cookie']).split(';')[0];
    assert.deepEqual((await call('GET','/api/auth/session',undefined,readerCookie)).json().capabilities,{dshAdmin:false});
    await commands('member-save',{id:'reader',name:'Administrator',kind:'human',email:'reader@example.test',roleIds:['administrator'],delegateId:''});
    assert.deepEqual((await call('GET','/api/auth/session',undefined,readerCookie)).json().capabilities,{dshAdmin:true});
    await commands('member-save',{id:'reader',name:'Administrator',kind:'human',email:'reader@example.test',roleIds:['reader-role'],delegateId:''});
    const demoted=await server.inject({method:'GET',url:'/api/auth/session',headers:{authorization:'Bearer '+config.apiToken,cookie:readerCookie,'x-role':'administrator','x-dsh-admin':'true'}});
    assert.equal(demoted.statusCode,200);assert.deepEqual(demoted.json().capabilities,{dshAdmin:false});
    assert.equal((await call('GET','/api/ontology/model',undefined,readerCookie)).statusCode,200);
    const modelingBefore=(await call('GET','/api/ontology/model',undefined,cookie)).json();
    const semanticCommand={type:'save-semantic',id:'account-semantic',draft:{name:'账号建模验收',key:'account_semantic',kind:'concept',definition:'仅验证持久建模和账号权限。',scope:'隔离验收工作区',settings:{},changeNote:'首次'}};
    const modelingSaved=await call('POST','/api/ontology/modeling/command',{revision:modelingBefore.revision,command:semanticCommand},cookie);
    assert.equal(modelingSaved.statusCode,200);const modelingRevision=modelingSaved.json().revision;
    assert.equal(modelingRevision,modelingBefore.revision+1);
    for(const path of ['check','%63heck']){
      const checked=await call('POST','/api/ontology/modeling/'+path,{target:{kind:'semantic',id:'account-semantic'}},readerCookie);
      assert.equal(checked.statusCode,200);assert.equal(checked.json().revision,modelingRevision);assert.equal(typeof checked.json().reviewToken,'string');
    }
    for(const path of ['preview','%70review']){
      const previewed=await call('POST','/api/ontology/modeling/'+path,{request:{objectId:'missing-object',mode:'draft'}},readerCookie);
      assert.equal(previewed.statusCode,200);assert.equal(previewed.json().revision,modelingRevision);assert.equal(previewed.json().status,'object-missing');
    }
    assert.equal((await call('POST','/api/ontology/modeling/command',{revision:modelingRevision,command:{...semanticCommand,draft:{...semanticCommand.draft,name:'reader must not write'}}},readerCookie)).statusCode,403);
    assert.equal((await call('GET','/api/ontology/model',undefined,readerCookie)).json().revision,modelingRevision);
    assert.equal((await call('GET','/api/ontology/model',undefined,readerCookie)).json().model.semantics.items[0].draft.name,'账号建模验收');
    assert.equal((await call('POST','/api/ontology/drafts',{},readerCookie)).statusCode,403);
    assert.equal((await call('GET','/api/auth/accounts',undefined,readerCookie)).statusCode,403);
    assert.equal((await call('POST','/api/auth/login',{email:'reader@example.test',password:'incorrect'})).statusCode,401);
    await commands('member-status',{id:'reader',status:'disabled'});
    assert.equal((await call('GET','/api/ontology/model',undefined,readerCookie)).statusCode,403);
    for(const [path,payload] of [
      ['check',{target:{kind:'semantic',id:'account-semantic'}}],
      ['preview',{request:{objectId:'missing-object',mode:'draft'}}],
      ['command',{revision:modelingRevision,command:semanticCommand}]
    ] as const)assert.equal((await call('POST','/api/ontology/modeling/'+path,payload,readerCookie)).statusCode,403);
    await commands('member-status',{id:'reader',status:'active'});
    await commands('member-save',{id:'reader',name:'Reader admin',kind:'human',email:'reader@example.test',roleIds:['administrator'],delegateId:''});
    assert.equal((await call('POST','/api/auth/logout',{},cookie)).statusCode,200);
    assert.equal((await call('GET','/api/ontology/model',undefined,cookie)).statusCode,401);
    assert.equal((await call('GET','/api/auth/session',undefined,cookie)).statusCode,401);
    assert.equal((await call('POST','/api/shared/commands',{revision:state.revision,action:'member-status',payload:{id:config.operatorId,status:'disabled'}},readerCookie)).statusCode,200);
    assert.equal((await server.inject({method:'GET',url:'/health'})).statusCode,200);
    const restarted=await createApp(config);
    try{assert.equal((await restarted.getHttpAdapter().getInstance().inject({method:'GET',url:'/api/auth/session',headers:{authorization:'Bearer '+config.apiToken,cookie:readerCookie}})).statusCode,200);}finally{await restarted.close();}
    for(let i=0;i<8;i++)assert.equal((await call('POST','/api/auth/login',{email:'unknown@example.test',password:'incorrect'})).statusCode,401);
    assert.equal((await call('POST','/api/auth/login',{email:'unknown@example.test',password:'incorrect'})).statusCode,429);
  } finally {
    await app.close();await provider.close();
    const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1});
    try{await admin.begin(async tx=>{
      for(const table of ['metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_ontology.draft_history','metaontoos_ontology.model_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_shared.history','metaontoos_shared.secrets'])await tx`delete from ${tx(table)} where workspace_id=${config.workspaceId}`;
      await tx`delete from metaontoos_ontology.workspaces where id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;
    });}finally{await admin.end();}
  }
});
