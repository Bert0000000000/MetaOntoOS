import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {AiRepository} from '../src/ai/repository.ts';
import type {ActiveModelReader} from '../src/ontology-kernel/model-reader.ts';
import {DomainError} from '../src/ontology/domain.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {IdentityService} from '../src/identity/service.ts';
import {providerFixture} from './identity-provider-fixture.ts';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {emptyEmployeeConfig} from '../../frontend/packages/workbench/src/contracts/employee-config.ts';
// @ts-expect-error shared executable acceptance helper intentionally has no declaration file
import {assertAiDatabaseTarget} from '../../scripts/ai-acceptance-scope.mjs';
const binding={modelId:'local-ontology',version:'23.1'};
const complete={...emptyEmployeeConfig(),role:'资料分析员',responsibilities:['核对资料并标注出处'],skills:[{id:'source-review',name:'资料核对',description:'核对来源',content:'返回原文出处并区分推断。'}],ontology:binding};
// The employee repository validates bindings through ActiveModelReader. These database tests own
// their workspaces but not a live ontology kernel, so the reader is injected and its active pointer
// can be moved to prove the published employee does not drift with it.
let activeVersion=binding.version;
const reader:ActiveModelReader={readActiveWorkbenchModel:async(_identity,modelId:string)=>{
 if(modelId!==binding.modelId)throw new DomainError('model not found',404,'MODEL_NOT_FOUND');
 const digest=createHash('sha256').update(modelId+'@'+activeVersion).digest('hex');
 return {model:{modelId,version:activeVersion,objectTypes:[],relationTypes:[]} as any,modelRef:{modelId,version:activeVersion,digest},revision:6};
}};
// Published catalog: 23.1 stays published while the active pointer moves to 23.2. 23.0 is not
// published and must never be accepted as a binding.
const publishedLookup={findPublished:async(_identity:unknown,modelId:string,version:string)=>(modelId===binding.modelId&&version===binding.version?{digest:createHash('sha256').update(modelId+'@'+version).digest('hex')}:null)};
const code=(expected:string)=>(e:any)=>e.code===expected;
async function connection(){assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');const base=await readConfig(),saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));assertAiDatabaseTarget({applicationUrl:base.databaseUrl,adminUrl:saved.databaseUrl});return {base,admin:postgres(saved.databaseUrl,{max:2,onnotice:()=>{}})};}
async function cleanup(admin:ReturnType<typeof postgres>,workspaceId:string){assert.match(workspaceId,/^test-ai-employee-[0-9a-f-]{36}$/);await admin.begin(async tx=>{await tx`delete from metaontoos_ai.versions where workspace_id=${workspaceId}`;await tx`delete from metaontoos_ai.changes where workspace_id=${workspaceId}`;await tx`delete from metaontoos_ai.resources where workspace_id=${workspaceId}`;await tx`delete from metaontoos_identity.sessions where workspace_id=${workspaceId}`;await tx`delete from metaontoos_identity.accounts where workspace_id=${workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${workspaceId}`;});const [row]=await admin`select (select count(*) from metaontoos_ai.resources where workspace_id=${workspaceId})+(select count(*) from metaontoos_ai.versions where workspace_id=${workspaceId})+(select count(*) from metaontoos_ai.changes where workspace_id=${workspaceId})+(select count(*) from metaontoos_identity.sessions where workspace_id=${workspaceId})+(select count(*) from metaontoos_identity.accounts where workspace_id=${workspaceId})+(select count(*) from metaontoos_shared.history where workspace_id=${workspaceId})+(select count(*) from metaontoos_shared.workspaces where id=${workspaceId}) as remaining`;assert.equal(Number(row!.remaining),0);console.log('employee UUID cleanup',workspaceId,'remaining=0');}

test('employee persistence, CAS, immutable publication, rollback, server paging and active fixed-version API',async t=>{
 const {base,admin}=await connection(),workspaceId='test-ai-employee-'+randomUUID(),config={...base,auth:undefined,workspaceId},shared=new SharedRepository(config),repo=new AiRepository(config,undefined,reader,publishedLookup);let app:Awaited<ReturnType<typeof createApp>>|undefined;
 try{await shared.prepare();
  const created=await repo.create({kind:'employee',key:'analyst',name:'资料分析员',config:complete});assert.equal(created.kind,'employee');assert.equal(created.createdBy,config.operatorId);assert.deepEqual(created.draft,complete);
  await assert.rejects(repo.create({kind:'employee',key:'analyst',name:'重复',config:complete}),code('DUPLICATE_KEY'));
  const published=await repo.publish(created.id,{revision:0}),fixed=await repo.resolvePublishedVersion(created.id,1);assert.equal(fixed.kind,'employee');assert.deepEqual(fixed.config,complete);
  await repo.save(created.id,{revision:published.revision,name:'新草稿',config:{...complete,role:'新角色'}});assert.deepEqual((await repo.resolvePublishedVersion(created.id,1)).config,complete);assert.deepEqual(fixed.config,complete);
  await assert.rejects(repo.save(created.id,{revision:published.revision,name:'stale',config:complete}),code('REVISION_CONFLICT'));
  const fresh=new AiRepository(config,undefined,reader,publishedLookup);try{assert.equal((await fresh.get(created.id)).name,'新草稿');}finally{await fresh.close();}
  const incomplete=await repo.create({kind:'employee',key:'incomplete',name:'未完成员工',config:emptyEmployeeConfig()}),before=await admin`select * from metaontoos_ai.changes where workspace_id=${workspaceId} and resource_id=${incomplete.id}`;
  await assert.rejects(repo.publish(incomplete.id,{revision:0}),code('INCOMPLETE_EMPLOYEE'));assert.equal((await repo.get(incomplete.id)).revision,0);assert.equal((await repo.versions(incomplete.id)).versions.length,0);assert.deepEqual(await admin`select * from metaontoos_ai.changes where workspace_id=${workspaceId} and resource_id=${incomplete.id}`,before);
  const concurrent=await Promise.allSettled(['甲','乙'].map(role=>repo.save(created.id,{revision:2,name:'并发',config:{...complete,role}})));assert.equal(concurrent.filter(r=>r.status==='fulfilled').length,1);assert.ok(concurrent.some(r=>r.status==='rejected'&&r.reason.code==='REVISION_CONFLICT'));
  for(let i=0;i<21;i++)await repo.create({kind:'employee',key:'page-'+i,name:'分页员工 '+i,config:complete});const page=await repo.list({kind:'employee'});assert.equal(page.resources.length,20);assert.ok(page.nextCursor);const more=await repo.list({kind:'employee',cursor:page.nextCursor});assert.equal(more.resources.length,3);assert.ok(more.resources.every(r=>r.kind==='employee'));await assert.rejects(repo.list({kind:'method',cursor:page.nextCursor}),code('INVALID_CURSOR'));await assert.rejects(repo.list({kind:'employee',search:'changed',cursor:page.nextCursor}),code('INVALID_CURSOR'));assert.equal((await repo.list({kind:'employee',search:'分页员工 20'})).resources.length,1);
  const legacy={description:'',goal:'核对',situations:['核对'],assumptions:['来源']};await repo.create({kind:'method',key:'legacy',name:'旧方法',config:legacy});assert.equal((await repo.list()).resources[0]?.kind,'method');
  app=await createApp(config);const server=app.getHttpAdapter().getInstance(),request=(url:string)=>server.inject({method:'GET',url,headers:{authorization:'Bearer '+config.apiToken}});
  assert.equal((await request('/api/ai/resources/'+created.id+'/versions/1')).json().kind,'employee');assert.equal((await request('/api/ai/resources/'+created.id+'/versions/01')).statusCode,404);assert.equal((await request('/api/ai/resources/'+created.id+'/versions/9007199254740992')).statusCode,404);
  await repo.setStatus(created.id,{revision:3,status:'disabled'});assert.equal((await repo.versions(created.id)).versions.length,1);await assert.rejects(repo.resolvePublishedVersion(created.id,1),code('RESOURCE_DISABLED'));assert.equal((await request('/api/ai/resources/'+created.id+'/versions/1')).statusCode,409);assert.equal((await request('/api/ai/resources/'+created.id+'/versions')).statusCode,200);
  await t.test('late immutable version insertion failure leaves resource/history exact',async()=>{const old=await repo.get(incomplete.id);await repo.save(old.id,{revision:0,name:old.name,config:complete});const current=await repo.get(old.id);await admin`insert into metaontoos_ai.versions(workspace_id,resource_id,version,kind,name,config,at,actor_id) values(${workspaceId},${old.id},1,'employee','collision',${admin.json(complete)},now(),${config.operatorId})`;const history=await admin`select * from metaontoos_ai.changes where workspace_id=${workspaceId} and resource_id=${old.id} order by revision`;await assert.rejects(repo.publish(old.id,{revision:current.revision}));assert.deepEqual(await repo.get(old.id),current);assert.deepEqual(await admin`select * from metaontoos_ai.changes where workspace_id=${workspaceId} and resource_id=${old.id} order by revision`,history);});
  await t.test('publish requires a published bound ontology version and later active switches never rewrite it',async()=>{
   const unbound=await repo.create({kind:'employee',key:'unbound-binding',name:'未绑定',config:{...complete,ontology:null}});
   await assert.rejects(repo.publish(unbound.id,{revision:0}),(error:any)=>error.status===422&&error.code==='ONTOLOGY_BINDING_REQUIRED');
   await assert.rejects(repo.save(unbound.id,{revision:0,name:'未绑定',config:{...complete,ontology:{modelId:binding.modelId,version:'23.0'}}}),(error:any)=>error.status===422&&error.code==='ONTOLOGY_BINDING_INVALID');
   await assert.rejects(repo.create({kind:'employee',key:'missing-model',name:'不存在',config:{...complete,ontology:{modelId:'missing-ontology',version:'1'}}}),code('ONTOLOGY_BINDING_INVALID'));
   const pinned=await repo.create({kind:'employee',key:'pinned',name:'固定版本',config:complete}),published=await repo.publish(pinned.id,{revision:0});
   activeVersion='23.2';
   try{
    assert.deepEqual(((await repo.resolvePublishedVersion(pinned.id,1)).config as {ontology?:unknown}).ontology,binding);
    assert.deepEqual((await repo.runtimeEmployeeVersion(pinned.id,1)).ontology,binding);
    assert.deepEqual((await repo.runtimeEmployees()).employees.find(row=>row.id===pinned.id)?.ontology,binding);
    const saved=await repo.save(pinned.id,{revision:published.revision,name:'保留绑定草稿',config:complete});assert.deepEqual((saved.draft as {ontology?:unknown}).ontology,binding,'saving the same published binding is allowed after an active switch');
    await assert.rejects(repo.save(pinned.id,{revision:saved.revision,name:'未发布绑定',config:{...complete,ontology:{modelId:binding.modelId,version:'23.0'}}}),(error:any)=>error.status===422&&error.code==='ONTOLOGY_BINDING_INVALID');
   }finally{activeVersion=binding.version;}
  });
 }finally{await app?.close();await Promise.all([repo.close(),shared.close()]);try{await cleanup(admin,workspaceId);}finally{await admin.end();}}
});

test('employee mutations and fixed-version resolution recheck trusted persisted current session and role revocation without provider I/O',async()=>{
 const {base,admin}=await connection(),provider=await providerFixture(),workspaceId='test-ai-employee-'+randomUUID(),token=randomBytes(32).toString('base64url'),password='Fixture-Password-392!';
 const config={...base,workspaceId,vaultKey:randomBytes(32).toString('base64url'),auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'fixture@example.test',bootstrapTokenHash:createHash('sha256').update(token).digest('hex')}};
 const shared=new SharedRepository(config),identity=new IdentityService(config),repo=new AiRepository(config,undefined,reader,publishedLookup);
 try{await shared.prepare();const login=await identity.initialize({email:config.auth.bootstrapEmail,password,bootstrapToken:token}),cookie=login.cookie.split(';')[0]!,actor=await identity.resolve(cookie),bound=repo.forActor(actor),requests=provider.userRequests;provider.flags({holdUser:true});
  const created=await bound.create({kind:'employee',key:'trusted',name:'已授权员工',config:complete}),published=await bound.publish(created.id,{revision:0});assert.equal((await bound.resolvePublishedVersion(created.id,1)).kind,'employee');assert.equal(provider.userRequests,requests);
  await assert.rejects(repo.create({kind:'employee',key:'unbound',name:'不可信',config:complete}),code('UNAUTHORIZED'));
  const snapshots=await admin`select * from metaontoos_ai.changes where workspace_id=${workspaceId} order by revision`;await identity.logout(cookie);
  for(const run of [()=>bound.create({kind:'employee',key:'after-logout',name:'退出后',config:complete}),()=>bound.save(created.id,{revision:published.revision,name:'退出后',config:complete}),()=>bound.publish(created.id,{revision:published.revision}),()=>bound.setStatus(created.id,{revision:published.revision,status:'disabled'}),()=>bound.resolvePublishedVersion(created.id,1)])await assert.rejects(run(),code('UNAUTHORIZED'));
  assert.deepEqual(await admin`select * from metaontoos_ai.changes where workspace_id=${workspaceId} order by revision`,snapshots);assert.equal(provider.userRequests,requests);
  provider.flags({holdUser:false});const nextCookie=(await identity.login({email:config.auth.bootstrapEmail,password})).cookie.split(';')[0]!,next=repo.forActor(await identity.resolve(nextCookie));provider.flags({holdUser:true});
  let {state}=await shared.load();for(const command of [{action:'role-save',payload:{id:'deny-ai',name:'撤销员工权限',grants:[{resourceId:'ai',actions:['read','write','publish','manage'],effect:'deny',recordScope:'all',hiddenFields:[]}]}},{action:'role-publish',payload:{id:'deny-ai'}},{action:'member-save',payload:{id:config.operatorId,name:'操作员',kind:'human',email:config.auth.bootstrapEmail,roleIds:['administrator','deny-ai']}}])state=(await shared.command({...command,revision:state.revision})).state;
  await assert.rejects(next.resolvePublishedVersion(created.id,1),code('FORBIDDEN'));await assert.rejects(next.save(created.id,{revision:published.revision,name:'撤权后',config:complete}),code('FORBIDDEN'));await assert.rejects(next.versions(created.id),code('FORBIDDEN'));
 }finally{provider.flags({holdUser:false});await Promise.all([repo.close(),shared.close(),identity.close(),provider.close()]);try{await cleanup(admin,workspaceId);}finally{await admin.end();}}
});

test('runtime employee directory and fixed version expose published snapshots only',async()=>{
 const {base,admin}=await connection(),workspaceId='test-ai-employee-'+randomUUID(),config={...base,auth:undefined,workspaceId},shared=new SharedRepository(config),repo=new AiRepository(config,undefined,reader,publishedLookup);let app:Awaited<ReturnType<typeof createApp>>|undefined;
 try{await shared.prepare();
  const created=await repo.create({kind:'employee',key:'runtime',name:'运行时员工',config:complete}),published=await repo.publish(created.id,{revision:0});
  await repo.save(created.id,{revision:published.revision,name:'草稿名称',config:{...complete,role:'草稿角色',description:'草稿说明'}});
  const directory=await repo.runtimeEmployees();assert.equal(directory.employees.length,1);
  const [row]=directory.employees;assert.equal(row.id,created.id);assert.equal(row.key,'runtime');assert.equal(row.name,'运行时员工');assert.equal(row.role,'资料分析员');assert.equal(row.description,complete.description);assert.equal(row.publishedVersion,1);assert.deepEqual(row.ontology,binding);assert.ok(Number.isFinite(Date.parse(row.publishedAt)));
  const fixed=await repo.runtimeEmployeeVersion(created.id,1);assert.equal(fixed.employeeId,created.id);assert.equal(fixed.version,1);assert.equal(fixed.name,'运行时员工');assert.equal(fixed.publishedAt,row.publishedAt);assert.deepEqual(fixed.ontology,binding);assert.deepEqual(fixed.config,complete);
  app=await createApp(config);const server=app.getHttpAdapter().getInstance(),request=(url:string)=>server.inject({method:'GET',url,headers:{authorization:'Bearer '+config.apiToken}});
  const directoryResponse=await request('/api/ai/employees');assert.equal(directoryResponse.statusCode,200);assert.deepEqual(directoryResponse.json(),directory);
  const versionResponse=await request('/api/ai/employees/'+created.id+'/versions/1');assert.equal(versionResponse.statusCode,200);assert.deepEqual(versionResponse.json(),fixed);
  assert.equal((await request('/api/ai/employees/'+created.id+'/versions/2')).statusCode,404);
  const current=await repo.get(created.id);await repo.setStatus(created.id,{revision:current.revision,status:'disabled'});
  assert.deepEqual((await request('/api/ai/employees')).json(),{employees:[]});assert.equal((await request('/api/ai/employees/'+created.id+'/versions/1')).statusCode,409);
 }finally{await app?.close();await Promise.all([repo.close(),shared.close()]);try{await cleanup(admin,workspaceId);}finally{await admin.end();}}
});
