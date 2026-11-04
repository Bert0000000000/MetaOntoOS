import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {sql} from 'drizzle-orm';
import {readConfig} from '../src/config.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {MappingRepository,publicRun} from '../src/data-mapping/repository.ts';
import {snapshot} from '../src/data-mapping/snapshot.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';

const dedicatedMapping=process.env.METAONTOOS_ACCEPTANCE_MUTATIONS==='true'&&process.env.NODE_ENV==='test'&&process.env.METAONTOOS_TEST_DATABASE_NAME==='metaontoos_personal_ai_146ddc8ebf';
test('real isolated PG stores immutable mapping inputs, enforces RLS/CAS and reads complete frozen source columns', {skip:!dedicatedMapping},async()=>{
 if(process.env.NODE_ENV!=='test'||process.env.METAONTOOS_TEST_DATABASE_NAME!=='metaontoos_personal_ai_146ddc8ebf')throw new Error('Dedicated test database required');
 const base=await readConfig();if(new URL(base.databaseUrl).pathname!=='/metaontoos_personal_ai_146ddc8ebf')throw new Error('Wrong DB');
 const workspaceId='test-mapping-'+randomUUID(),other='test-mapping-'+randomUUID();const ontology=new OntologyRepository({...base,workspaceId}),otherOntology=new OntologyRepository({...base,workspaceId:other});
 const client=postgres(base.databaseUrl,{max:2,onnotice:()=>{}}),db=drizzle(client),repo=new MappingRepository();
 const id=randomUUID(),datasetId=randomBytes(32).toString('hex'),sourceId=randomUUID(),sourceRunId=randomUUID();
 const scoped=(w:string,fn:(tx:any)=>Promise<any>)=>db.transaction(async tx=>{await tx.execute(sql`select set_config('metaontoos.workspace_id',${w},true),set_config('metaontoos.operator_id',${base.operatorId},true)`);return fn(tx);});
 const lease=(tx:any,w=workspaceId)=>({transaction:tx,workspaceId:w,principalId:base.operatorId,authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async()=>({revision:'1'})});
 const plan={datasetId,sourceRunId,model:{modelId:'m',version:'1',digest:'a'.repeat(64)},typeId:'t',identityColumnId:'column-1',fields:[]};
 const input={plan,source:{sourceId,datasetRevision:0,sourceRevision:0,rowCount:201,inputDigest:'a'.repeat(64)},graphRevision:'0',summary:{totalRows:201,validRows:0,issueCount:201,createCount:0,updateCount:0},issues:Array.from({length:201},(_,i)=>({row:i+1,code:'BAD',message:'fixed safe message',keyDigest:'private-'+i})),expected:[],comparison:null,planDigest:canonicalDigest(plan)};
 try{
  await ontology.load();await otherOntology.load();
  const run=await scoped(workspaceId,tx=>repo.insert(lease(tx),id,'fingerprint',input));assert.equal(run.status,'blocked');
  // Composite identity plans are stored and read back verbatim; the legacy single column stays supported.
  const compositeId=randomUUID(),compositePlan={datasetId,sourceRunId,model:plan.model,typeId:'t',identityColumnIds:['column-1','column-2'],fields:[]};
  await scoped(workspaceId,tx=>repo.insert(lease(tx),compositeId,'composite-fingerprint',{...input,plan:compositePlan,planDigest:canonicalDigest(compositePlan)}));
  const composite=await scoped(workspaceId,tx=>repo.find(lease(tx),compositeId));assert.deepEqual(composite!.input.plan.identityColumnIds,['column-1','column-2']);assert.equal(Object.hasOwn(composite!.input.plan,'identityColumnId'),false);
  const publicValue=publicRun(run,base.operatorId);assert.equal(publicValue.issues.length,200);assert.equal(publicValue.issuesTruncated,true);assert.equal(JSON.stringify(publicValue).includes('private-'),false);
  for(const column of ['input','actor_id','fingerprint','id','workspace_id'])await assert.rejects(scoped(workspaceId,tx=>tx.execute(sql.raw(`update metaontoos_data.mapping_runs set ${column}=${column} where id='${id}'`))),e=>(e as any).cause?.code==='42501');
  await assert.rejects(scoped(workspaceId,tx=>tx.execute(sql`delete from metaontoos_data.mapping_runs where id=${id}::uuid`)),e=>(e as any).cause?.code==='42501');
  assert.equal(await scoped(other,tx=>repo.find(lease(tx,other),id)),null);
  const updated=await scoped(workspaceId,tx=>repo.update(lease(tx),run,{state:'unknown',operationId:'mapping-'+id,reconciliationRequired:true}));assert.equal(Number(updated.revision),1);
  await assert.rejects(scoped(workspaceId,tx=>repo.update(lease(tx),run,{state:'unknown',operationId:'mapping-'+id,reconciliationRequired:true})),{code:'REVISION_CONFLICT'});
  await scoped(workspaceId,async tx=>{
   await tx.execute(sql`insert into metaontoos_data.http_sources(workspace_id,id,creation_request_id,creation_fingerprint,payload) values(${workspaceId},${sourceId}::uuid,${randomUUID()}::uuid,'test',${JSON.stringify({name:'synthetic',status:'active'})}::jsonb)`);
   await tx.execute(sql`insert into metaontoos_data.integration_datasets(workspace_id,id,source_id,creation_request_id,creation_fingerprint,payload,current_run_id,current_count,current_columns) values(${workspaceId},${datasetId},${sourceId}::uuid,${randomUUID()}::uuid,'test',${JSON.stringify({name:'synthetic',mode:'copy',status:'active',fields:[{name:'later changed'}]})}::jsonb,${sourceRunId}::uuid,201,'[]'::jsonb)`);
   const columns=[{id:'column-1',column:1,name:'Frozen key',types:{string:201}}];
   await tx.execute(sql`insert into metaontoos_data.integration_runs(workspace_id,id,dataset_id,request_id,request_fingerprint,kind,status,actor_id,source_revision,dataset_revision,snapshot,checkpoint,row_count,complete,lease_owner,lease_until) values(${workspaceId},${sourceRunId}::uuid,${datasetId},${randomUUID()}::uuid,'test','sync','succeeded',${base.operatorId},0,0,${JSON.stringify({columns:[],source:{},fields:[],mode:'copy'})}::jsonb,${JSON.stringify({columns})}::jsonb,201,true,${randomUUID()}::uuid,now())`);
   await tx.execute(sql`insert into metaontoos_data.integration_run_rows(workspace_id,run_id,row_index,values,raw_record) select ${workspaceId},${sourceRunId}::uuid,n,jsonb_build_array('key-'||n),'{}'::jsonb from generate_series(1,201) as n`);
  });
  const frozen=await scoped(workspaceId,tx=>snapshot(lease(tx),datasetId,sourceRunId));assert.equal(frozen.rows.length,201);assert.equal(frozen.rows.at(-1).values[0],'key-201');assert.equal(frozen.columns[0].name,'Frozen key');
  await scoped(workspaceId,tx=>tx.execute(sql`update metaontoos_data.integration_runs set row_count=202 where workspace_id=${workspaceId} and id=${sourceRunId}::uuid`));
  await assert.rejects(scoped(workspaceId,tx=>snapshot(lease(tx),datasetId,sourceRunId)),{code:'SOURCE_INCOMPLETE'});
 }finally{await client.end();await ontology.close();await otherOntology.close();}
});

test('fresh authenticated data source initializes only its empty PG workspace after authorization', {skip:!dedicatedMapping},async()=>{
 if(process.env.NODE_ENV!=='test'||process.env.METAONTOOS_TEST_DATABASE_NAME!=='metaontoos_personal_ai_146ddc8ebf')throw new Error('Dedicated test DB required');
 const {createHash}=await import('node:crypto'),{SharedRepository}=await import('../src/shared/repository.ts'),{IdentityService}=await import('../src/identity/service.ts'),{DataIntegrationRepository}=await import('../src/data/integration-repository.ts'),{providerFixture}=await import('./identity-provider-fixture.ts');
 const base=await readConfig();if(new URL(base.databaseUrl).pathname!=='/metaontoos_personal_ai_146ddc8ebf')throw new Error('Wrong DB');
 const provider=await providerFixture(),workspaceId='test-mapping-bootstrap-'+randomUUID(),bootstrapToken=randomBytes(32).toString('hex'),password='Bootstrap-Source-729!';
 const config={...base,workspaceId,vaultKey:randomBytes(32).toString('base64url'),dataNetwork:{allowedOrigins:[{origin:'http://127.0.0.1:56658',addresses:['127.0.0.1']}]},auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'bootstrap-source@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
 const shared=new SharedRepository(config),identity=new IdentityService(config),repo=new DataIntegrationRepository(config),client=postgres(config.databaseUrl,{max:1,onnotice:()=>{}});
 const counts=()=>client.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;const [row]=await tx`select (select count(*)::int from metaontoos_ontology.workspaces where id=${workspaceId}) as workspace,(select count(*)::int from metaontoos_ontology.model_history where workspace_id=${workspaceId}) as history,(select count(*)::int from metaontoos_data.http_sources where workspace_id=${workspaceId}) as sources`;return row;});
 const input={name:'Fresh source',description:'',status:'active' as const,config:{url:'http://127.0.0.1:56658/items',method:'GET' as const,query:{},body:null,auth:{kind:'none' as const},recordsPath:'/data',keyPath:'/id',pagination:{kind:'none' as const}}};
 try{
  await shared.prepare();const initialized=await identity.initialize({email:config.auth.bootstrapEmail,password,bootstrapToken});const cookie=initialized.cookie.split(';')[0]!,actor=await identity.resolve(cookie);
  assert.deepEqual(await counts(),{workspace:0,history:0,sources:0});
  await assert.rejects(repo.createSource({...input,requestId:randomUUID()}),{code:'UNAUTHORIZED'});assert.deepEqual(await counts(),{workspace:0,history:0,sources:0});
  await identity.logout(cookie);await assert.rejects(repo.forActor(actor).createSource({...input,requestId:randomUUID()}),{code:'UNAUTHORIZED'});assert.deepEqual(await counts(),{workspace:0,history:0,sources:0});
  const nextCookie=(await identity.login({email:config.auth.bootstrapEmail,password})).cookie.split(';')[0]!,nextActor=await identity.resolve(nextCookie);
  await repo.forActor(nextActor).sources();assert.deepEqual(await counts(),{workspace:0,history:0,sources:0});
  await assert.rejects(repo.forActor(nextActor).createSource({...input,config:{...input.config,auth:{kind:'bearer',credentialRef:'missing'}},requestId:randomUUID()}),{code:'DATA_CREDENTIAL_UNAVAILABLE'});assert.deepEqual(await counts(),{workspace:0,history:0,sources:0});
  let created:unknown,failureCode:string|undefined;try{created=await repo.forActor(nextActor).createSource({...input,requestId:randomUUID()});}catch(e){failureCode=(e as any).cause?.code??(e as any).code;}
  assert.ok(created,'Fresh authenticated createSource must succeed without ontology visit; actual '+failureCode);
  assert.deepEqual(await counts(),{workspace:1,history:1,sources:1});
  await client.begin(async tx=>{await tx`select set_config('metaontoos.workspace_id',${workspaceId},true),set_config('metaontoos.operator_id',${config.operatorId},true)`;const [row]=await tx`select revision,snapshot from metaontoos_ontology.workspaces where id=${workspaceId}`;assert.equal(Number(row!.revision),0);assert.deepEqual(row!.snapshot.model.working.objects,[]);assert.deepEqual(row!.snapshot.model.releases,[]);});
  await repo.forActor(nextActor).createSource({...input,requestId:randomUUID()});assert.deepEqual(await counts(),{workspace:1,history:1,sources:2});
 }finally{await client.end();await repo.close();await identity.close();await shared.close();await provider.close();}
});
