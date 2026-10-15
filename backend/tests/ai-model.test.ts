import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {AiRepository} from '../src/ai/repository.ts';

const draft={description:'模型登记，不代表已检查',mode:'external',protocol:'openai-completions',modelId:'deepseek-flash',endpoint:'https://api.deepseek.com',credentialRef:'provider',capabilities:['text','tools']};
test('model fields validate exact shapes, explicit protocols, bounded capabilities and API bases',async()=>{
 const {validateCreate,validateSave}=await import('../src/ai/domain.ts');
 assert.deepEqual(validateCreate({key:'model',kind:'model',name:'模型',config:draft}).config,draft);
 for(const config of [{...draft,endpoint:'/relative'},{...draft,endpoint:'https://a.test/#fragment'},{...draft,endpoint:'file:///secret'},{...draft,endpoint:'http://internal'},{...draft,modelId:''},{...draft,credentialRef:''},{...draft,description:'x'.repeat(4001)},{...draft,capabilities:['text','audio']},{...draft,mode:'guess'},{...draft,mode:['external']},{...draft,protocol:['openai-completions']},{...draft,endpoint:'https://a.test\n/path'}])assert.throws(()=>validateCreate({key:'model',kind:'model',name:'模型',config}));
 assert.equal(validateCreate({key:'internal',kind:'model',name:'内部',config:{...draft,mode:'internal',endpoint:'http://inference.internal:8080/v1'}}).kind,'model');
 assert.throws(()=>validateSave({revision:0,name:'方法',config:draft}));
});

test('model credential options use current actual AI actor scope without shared read and revoke inside the write fence',async()=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),workspaceId:'test-ai-model-scope-'+randomUUID()},foreignConfig={...config,workspaceId:'test-ai-model-foreign-'+randomUUID()},saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(saved.databaseUrl,{max:2,onnotice:()=>{}}),shared=new SharedRepository(config),foreignShared=new SharedRepository(foreignConfig),repo=new AiRepository(config),app=await createApp({...config,principalId:'model-writer',sessionCreatedAt:new Date().toISOString()});
 try{
  await shared.prepare();await foreignShared.prepare();let state=(await shared.load()).state;
  const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  await command('role-save',{id:'model-writer',name:'仅 AI',grants:[{resourceId:'ai',actions:['read','write','publish'],effect:'allow',recordScope:'all',hiddenFields:[]}]});await command('role-publish',{id:'model-writer'});
  await command('member-save',{id:'model-writer',name:'模型维护者',kind:'human',email:'',roleIds:['model-writer']});
  for(const [id,subjects,resources] of [['provider',['model-writer'],['ai']],['wrong-person',[config.operatorId],['ai']],['wrong-resource',['model-writer'],['shared']],['revoked',['model-writer'],['ai']]] as const)await command('credential-save',{id,name:id,subjectIds:[...subjects],resourceIds:[...resources],secret:'generated-fixture-'+randomUUID()});
  await command('credential-revoke',{id:'revoked'});
  const foreign=(await foreignShared.load()).state;await foreignShared.command({revision:foreign.revision,action:'credential-save',payload:{id:'foreign',name:'other workspace',subjectIds:[config.operatorId],resourceIds:['ai'],secret:'generated-fixture-'+randomUUID()}});
  const actor=repo.forActor({principalId:'model-writer',createdAt:new Date().toISOString()}),server=app.getHttpAdapter().getInstance(),api=(url:string)=>server.inject({method:'GET',url,headers:{authorization:`Bearer ${config.apiToken}`}});
  assert.equal((await api('/api/shared/state')).statusCode,403);const options=await api('/api/ai/model-credentials');assert.equal(options.statusCode,200);assert.deepEqual(options.json(),{credentials:[{id:'provider',name:'provider',version:1}]});
  assert.equal((await api('/api/ai/model-credentials?subjectId=spoof')).statusCode,422);
  for(const credentialRef of ['foreign','wrong-person','wrong-resource','revoked'])await assert.rejects(actor.create({key:'rejected',kind:'model',name:'不允许',config:{...draft,credentialRef}}),(e:any)=>e.code==='CREDENTIAL_UNAVAILABLE');
  const record=await actor.create({key:'accepted',kind:'model',name:'有效',config:draft});await actor.publish(record.id,{revision:0});
  await command('credential-rotate',{id:'provider',secret:'rotated-generated-fixture-'+randomUUID()});assert.equal((await actor.modelCredentials()).credentials[0]!.version,2);
  // This already-saved model cannot reuse an earlier options response after revocation.
  let ready!:()=>void,release!:()=>void;const locked=new Promise<void>(r=>ready=r),gate=new Promise<void>(r=>release=r);
  const revoke=admin.begin(async tx=>{const [row]=await tx`select state from metaontoos_shared.workspaces where id=${config.workspaceId} for update`;row!.state.credentials.find((c:any)=>c.id==='provider').status='revoked';await tx`update metaontoos_shared.workspaces set state=${tx.json(row!.state)} where id=${config.workspaceId}`;ready();await gate;});await locked;
  const pending=Promise.allSettled([actor.save(record.id,{revision:1,name:'应拒绝',config:draft}),actor.publish(record.id,{revision:1})]);release();await revoke;
  for(const result of await pending){assert.equal(result.status,'rejected');assert.equal((result as PromiseRejectedResult).reason.code,'CREDENTIAL_UNAVAILABLE');}
  assert.deepEqual(await actor.modelCredentials(),{credentials:[]});assert.equal((await actor.get(record.id)).revision,1);assert.equal((await actor.versions(record.id)).versions.length,1);assert.equal((await admin`select 1 from metaontoos_ai.changes where workspace_id=${config.workspaceId}`).length,2);
  const readOnly=new AiRepository({...config,sharedReadOnly:true});try{assert.deepEqual(await readOnly.modelCredentials(),{credentials:[{id:'wrong-person',name:'wrong-person',version:1}]});await assert.rejects(readOnly.create({key:'read-only',kind:'model',name:'只读',config:draft}),(e:any)=>e.status===403);}finally{await readOnly.close();}
 }finally{await Promise.all([app.close(),repo.close(),shared.close(),foreignShared.close()]);try{await admin.begin(async tx=>{for(const id of [config.workspaceId,foreignConfig.workspaceId]){await tx`delete from metaontoos_ai.versions where workspace_id=${id}`;await tx`delete from metaontoos_ai.changes where workspace_id=${id}`;await tx`delete from metaontoos_ai.resources where workspace_id=${id}`;await tx`delete from metaontoos_shared.secrets where workspace_id=${id}`;await tx`delete from metaontoos_shared.history where workspace_id=${id}`;await tx`delete from metaontoos_shared.workspaces where id=${id}`;}});}finally{await admin.end();}}
});

test('kind-bound model pages search the full selected catalogue and corrupt stored kind/config never mutates history',async()=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),workspaceId:'test-ai-model-pages-'+randomUUID()},saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),repo=new AiRepository(config);
 try{await shared.prepare();const state=(await shared.load()).state;await shared.command({revision:state.revision,action:'credential-save',payload:{id:'provider',name:'provider',subjectIds:[config.operatorId],resourceIds:['ai'],secret:'generated-fixture-'+randomUUID()}});
  for(let i=0;i<23;i++)await repo.create({key:'model-'+i,kind:'model',name:i===22?'远页独有模型':'模型'+i,config:draft});
  const method=await repo.create({key:'method',kind:'method',name:'方法',config:{description:'',goal:'目标',situations:['核对'],assumptions:['来源']}});
  const first=await repo.list({kind:'model'});assert.equal(first.resources.length,20);assert.ok(first.nextCursor);assert.ok(Buffer.byteLength(JSON.stringify(first))<=8*1024*1024);
  const next=await repo.list({kind:'model',cursor:first.nextCursor});assert.equal(next.resources.length,3);assert.equal(next.nextCursor,null);assert.equal(new Set([...first.resources,...next.resources].map(r=>r.id)).size,23);
  assert.equal((await repo.list()).resources[0]!.id,method.id);assert.equal((await repo.list({kind:'model',search:'远页独有'})).resources.length,1);
  for(const query of [{kind:'method',cursor:first.nextCursor},{kind:'model',cursor:first.nextCursor,search:'changed'},{kind:'unknown'},{kind:['model','method']}])await assert.rejects(repo.list(query),(e:any)=>e.code==='INVALID_CURSOR');
  const id=first.resources[0]!.id;await admin`update metaontoos_ai.resources set draft=${admin.json(JSON.parse(JSON.stringify(method.draft)))} where workspace_id=${config.workspaceId} and id=${id}`;
  const history=await admin`select * from metaontoos_ai.changes where workspace_id=${config.workspaceId} order by resource_id,revision`;
  for(const run of [()=>repo.get(id),()=>repo.publish(id,{revision:0}),()=>repo.setStatus(id,{revision:0,status:'disabled'})])await assert.rejects(run(),(e:any)=>e.status===422);
  assert.deepEqual(await admin`select * from metaontoos_ai.changes where workspace_id=${config.workspaceId} order by resource_id,revision`,history);
 }finally{await Promise.all([repo.close(),shared.close()]);try{await admin.begin(async tx=>{await tx`delete from metaontoos_ai.versions where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.resources where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.secrets where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});}finally{await admin.end();}}
});
test('model registration persists through real API, is kind isolated and preserves immutable versions',async()=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),workspaceId:'test-ai-model-'+randomUUID()},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),app=await createApp(config),repo=new AiRepository(config),server=app.getHttpAdapter().getInstance();
 const api=(method:'GET'|'POST'|'PUT',url:string,payload?:object)=>server.inject({method,url:'/api/ai'+url,payload,headers:{authorization:`Bearer ${config.apiToken}`}});
 try{
  await shared.prepare();let state=(await shared.load()).state;
  const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  await command('credential-save',{id:'provider',name:'模型凭据',subjectIds:[config.operatorId],resourceIds:['ai'],secret:'generated-test-material-'+randomUUID()});
  const created=await api('POST','/resources',{key:'deepseek',kind:'model',name:'DeepSeek 登记',config:draft});assert.equal(created.statusCode,200,created.body);
  const record=created.json();assert.equal(record.kind,'model');assert.deepEqual(record.draft,draft);
  assert.deepEqual((await api('GET','/resources')).json().resources,[]);
  assert.equal((await api('GET','/resources?kind=model')).json().resources[0].id,record.id);
  const fresh=await createApp(config);try{const read=await fresh.getHttpAdapter().getInstance().inject({method:'GET',url:'/api/ai/resources/'+record.id,headers:{authorization:`Bearer ${config.apiToken}`}});assert.deepEqual(read.json(),record);}finally{await fresh.close();}
  const invalid=[{...draft,protocol:'guess'},{...draft,endpoint:'https://a.test?key=x'},{...draft,endpoint:'https://u:p@a.test'},{...draft,capabilities:['tools']},{...draft,capabilities:['text','text']},{...draft,extra:'bad'},{description:'',goal:'x',situations:['x'],assumptions:['x']}];
  for(const config of invalid)assert.equal((await api('PUT','/resources/'+record.id,{revision:0,name:'bad',config})).statusCode,422);
  assert.equal((await api('GET','/resources/'+record.id)).json().revision,0);assert.equal((await admin`select 1 from metaontoos_ai.changes where workspace_id=${config.workspaceId}`).length,1);
  const published=await api('POST','/resources/'+record.id+'/publish',{revision:0});assert.equal(published.statusCode,200);assert.equal(published.json().publishedVersion,1);
  const versions=(await api('GET','/resources/'+record.id+'/versions')).json().versions;assert.equal(versions[0].kind,'model');assert.deepEqual(versions[0].config,draft);
  const updated={...draft,mode:'internal',endpoint:'http://inference.internal:8080/v1',protocol:'openai-responses'};
  assert.equal((await api('PUT','/resources/'+record.id,{revision:1,name:'内部模型',config:updated})).statusCode,200);assert.deepEqual((await api('GET','/resources/'+record.id+'/versions')).json().versions,versions);
  await assert.rejects(repo.save(record.id,{revision:1,name:'stale',config:updated}),(e:any)=>e.status===409);
  assert.equal((await api('POST','/resources/'+record.id+'/status',{revision:2,status:'disabled'})).statusCode,200);
  assert.equal((await api('PUT','/resources/'+record.id,{revision:3,name:'disabled',config:updated})).statusCode,409);assert.equal((await api('POST','/resources/'+record.id+'/publish',{revision:3})).statusCode,409);
  await assert.rejects(repo.resolvePublishedVersion(record.id,1),(e:any)=>e.code==='RESOURCE_DISABLED');
  await assert.rejects(admin.begin(async tx=>{await tx`set local role metaontoos_ontology_app`;await tx`update metaontoos_ai.versions set name='spoof' where workspace_id=${config.workspaceId}`;}));
 }finally{await Promise.all([app.close(),repo.close(),shared.close()]);try{await admin.begin(async tx=>{await tx`delete from metaontoos_ai.versions where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.resources where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.secrets where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});}finally{await admin.end();}}
});
