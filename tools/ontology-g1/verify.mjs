import assert from 'node:assert/strict';
import {createServer,request} from 'node:http';
import {randomBytes} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {inspectRuntime,sourceManifest,validateTarget} from '../ontology-g0/runtime.mjs';
import {Neo4jKernelStore} from '../../backend/src/ontology-kernel/neo4j/store.ts';
import {Neo4jClient} from '../../backend/src/ontology-kernel/neo4j/client.ts';
import {OntologyKernelService} from '../../backend/src/ontology-kernel/service.ts';
import {KernelError} from '../../backend/src/ontology-kernel/contracts.ts';
import {canonicalDigest} from '../../backend/src/ontology-kernel/validation.ts';

if(process.env.METAONTOOS_G1!=='1')throw new Error('G1 synthetic writes require METAONTOOS_G1=1');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const runtime=inspectRuntime('neo4j'); // Mandatory guard before any database write, including constraints.
const namespace='g1_'+new Date().toISOString().replace(/\D/g,'')+'_'+randomBytes(4).toString('hex');
validateTarget('neo4j',runtime.metadata.origin,namespace);
const workspaceId='synthetic_supply';
const options={origin:runtime.metadata.origin,...runtime.credentials,namespace};
const raw=new Neo4jClient(options),store=new Neo4jKernelStore(options);
const query=(statement,parameters={})=>raw.transaction(tx=>tx.query(statement,{namespace,workspaceId,...parameters}));
const [occupied]=await query('MATCH (n:OntoKernelEntity {namespace:$namespace}) RETURN count(n) AS count');
assert.equal(occupied.count,0,'Fresh namespace must not overwrite previous evidence');
await store.initialize();
const checks=[],snapshots={};
const output=resolve(root,'.superpowers/sdd/2026-10-23-neo4j-semantic-kernel',`g1-${namespace}.json`);
const manifest=await sourceManifest(root,[
  'backend/src/ontology-kernel/contracts.ts','backend/src/ontology-kernel/validation.ts','backend/src/ontology-kernel/service.ts',
  'backend/src/ontology-kernel/neo4j/client.ts','backend/src/ontology-kernel/neo4j/store.ts',
  'backend/tests/ontology-kernel-domain.test.ts','backend/tests/ontology-kernel-client.test.ts','backend/tests/ontology-kernel-service.test.ts',
  'backend/package.json','tools/ontology-g0/runtime.mjs','tools/ontology-g1/verify.mjs','tools/ontology-g1/README.md']);
const evidence={schema:'metaontoos.semantic-kernel.g1.v1',namespace,workspaceId,startedAt:new Date().toISOString(),runtime:runtime.metadata,
  source:{baseHead:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),manifest},checks,snapshots,
  remaining:['platform identity integration','general graph/path/aggregate/search authorization','native backup/restore','hard failures','cluster routing','upgrades','throughput','production migration']};
const alice={principalId:'synthetic-alice'};
let authorizationRevision='1';
const authorizer=async request=>{
  if(request.workspaceId!==workspaceId||request.principalId==='revoked'||(request.principalId==='restricted'&&request.action==='object:read'&&request.resourceId==='s1'))throw new KernelError('FORBIDDEN','Synthetic policy denied');
  if(request.principalId==='analyst'&&request.field==='price')throw new KernelError('FORBIDDEN','Synthetic field denied');
  return {revision:authorizationRevision};
};
const service=new OntologyKernelService(store,authorizer);
const command=(operationId,kind,payload,expectedRevision=0)=>({workspaceId,operationId,kind,payload,expectedRevision});
async function execute(operationId,kind,payload,expectedRevision=0){return service.execute(alice,command(operationId,kind,payload,expectedRevision));}
async function check(name,run){const start=performance.now();await run();checks.push({name,status:'pass',durationMs:Math.round(performance.now()-start)});console.log('PASS '+name);}
const committed=result=>assert.equal(result.state,'committed',JSON.stringify(result));
const rejected=(result,code)=>{assert.equal(result.state,'rejected',JSON.stringify(result));assert.equal(result.code,code);};
const model={modelId:'supply',version:'1',objectTypes:[
  {id:'product',properties:[{id:'name',kind:'string',required:true},{id:'price',kind:'number',required:true},{id:'active',kind:'boolean',required:true}]},
  {id:'material',properties:[{id:'name',kind:'string',required:true}]},{id:'supplier',properties:[{id:'name',kind:'string',required:true}]}],relationTypes:[
  {id:'bom',roles:[{id:'assembly',objectTypeIds:['product'],min:1,max:1},{id:'component',objectTypeIds:['material'],min:1,max:2}]},
  {id:'supply',roles:[{id:'product',objectTypeIds:['product'],min:1,max:1},{id:'material',objectTypeIds:['material'],min:1,max:1},{id:'supplier',objectTypeIds:['supplier'],min:1,max:1,maxRelationsPerObject:1}]}]};
const modelKey={modelId:model.modelId,version:model.version},ref={...modelKey,digest:canonicalDigest(model)};
const product={objectId:'p1',model:ref,typeId:'product',values:{name:'Synthetic product',price:12.5,active:true}};
const supply=id=>({relationId:id,model:ref,typeId:'supply',participants:[{roleId:'product',objectId:'p1'},{roleId:'material',objectId:'m1'},{roleId:'supplier',objectId:'s1'}],authority:{kind:'platform'}});
let proxy;
try{
  await check('draft accepts unresolved type; publication rejects without marker',async()=>{
    const draft=structuredClone(model);draft.relationTypes[1].roles[2].objectTypeIds=['missing'];committed(await execute('draft','saveModel',draft));
    rejected(await execute('invalid-publish','publishModel',modelKey,1),'UNKNOWN_OBJECT_TYPE');
    assert.equal(await service.readOperation(alice,{workspaceId,operationId:'invalid-publish'}),null);
    assert.equal((await service.readModel(alice,{workspaceId,key:modelKey})).status,'draft');
  });
  await check('corrected definition publishes atomically and retains draft history',async()=>{
    committed(await execute('correct','saveModel',model,1));committed(await execute('publish','publishModel',modelKey,2));
    const published=await service.readModel(alice,{workspaceId,key:modelKey});assert.deepEqual(published,{definition:model,status:'published',revision:3,digest:ref.digest});
    assert.equal((await service.readModel(alice,{workspaceId,key:modelKey,revision:1})).definition.relationTypes[1].roles[2].objectTypeIds[0],'missing');
    rejected(await execute('modify-published','saveModel',model,3),'MODEL_IMMUTABLE');
  });
  await check('objects preserve all primitive values and reject invalid types/unknown fields/digest',async()=>{
    committed(await execute('product','putObject',product));
    for(const [objectId,typeId] of [['m1','material'],['m2','material'],['s1','supplier']])committed(await execute(objectId,'putObject',{objectId,typeId,model:ref,values:{name:'Synthetic '+objectId}}));
    assert.deepEqual((await service.readObject(alice,{workspaceId,objectId:'p1'})).values,product.values);
    rejected(await execute('bad-value','putObject',{...product,objectId:'bad',values:{...product.values,price:'wrong'}}),'PROPERTY_TYPE');
    rejected(await execute('bad-field','putObject',{...product,objectId:'bad',values:{...product.values,extra:true}}),'UNKNOWN_PROPERTY');
    rejected(await execute('bad-digest','putObject',{...product,objectId:'bad',model:{...ref,digest:'wrong'}}),'MODEL_NOT_ACTIVE');
  });
  await check('binary BOM and ternary supply enforce role/type/cardinality/source authority',async()=>{
    committed(await execute('bom','putRelation',{relationId:'bom',model:ref,typeId:'bom',authority:{kind:'platform'},participants:[{roleId:'assembly',objectId:'p1'},{roleId:'component',objectId:'m1'}]}));
    rejected(await execute('bad-role','putRelation',{...supply('bad'),participants:[{roleId:'missing',objectId:'p1'}]}),'UNKNOWN_ROLE');
    rejected(await execute('bad-type','putRelation',{...supply('bad'),participants:[{roleId:'product',objectId:'m1'},...supply('bad').participants.slice(1)]}),'PARTICIPANT_TYPE');
    rejected(await execute('bad-cardinality','putRelation',{...supply('bad'),participants:supply('bad').participants.slice(0,2)}),'CARDINALITY');
    rejected(await execute('bad-source','putRelation',{...supply('bad'),authority:{kind:'source'}}),'AUTHORITY_FORBIDDEN');
    rejected(await execute('missing-object','putRelation',{...supply('bad'),participants:[{roleId:'product',objectId:'absent'},...supply('bad').participants.slice(1)]}),'OBJECT_NOT_FOUND');
    const otherRef={...ref,version:'unpublished'};
    rejected(await execute('bad-version','putObject',{...product,objectId:'bad',model:otherRef}),'MODEL_NOT_ACTIVE');
  });
  let winner;
  await check('two concurrent services compete for one supplier: exactly one committed',async()=>{
    const independent=new OntologyKernelService(new Neo4jKernelStore(options),authorizer);
    const results=await Promise.all([service.execute(alice,command('race-a','putRelation',supply('race-a'))),independent.execute(alice,command('race-b','putRelation',supply('race-b')))]);
    assert.equal(results.filter(r=>r.state==='committed').length,1);assert.equal(results.filter(r=>r.state==='rejected'&&r.code==='RELATION_LIMIT').length,1);
    winner=results.find(r=>r.state==='committed').receipt.entityId;
    const [actual]=await query(`MATCH (i:OntoKernelRelation {namespace:$namespace,workspaceId:$workspaceId})-[:HAS_REVISION]->(r:OntoKernelRelationRevision {namespace:$namespace,workspaceId:$workspaceId,typeId:'supply'})-[p:PARTICIPANT {roleId:'supplier'}]->(o:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId,objectId:'s1'}) WHERE r.revision=i.currentRevision RETURN count(DISTINCT i) AS count`);
    assert.equal(actual.count,1);snapshots.concurrent={results,independentCount:actual.count};
    assert.equal((await service.readRelation(alice,{workspaceId,relationId:winner})).participants.length,3);
  });
  await check('authorization projects fields, rejects workspace/revoked and hidden participants',async()=>{
    const projected=await service.readObject({principalId:'analyst'},{workspaceId,objectId:'p1'});assert.deepEqual(projected.values,{name:product.values.name,active:true});
    await assert.rejects(service.readObject(alice,{workspaceId:'other',objectId:'p1'}),{code:'FORBIDDEN'});
    await assert.rejects(service.readObject({principalId:'revoked'},{workspaceId,objectId:'p1',revision:1}),{code:'FORBIDDEN'});
    await assert.rejects(service.readRelation({principalId:'restricted'},{workspaceId,relationId:winner}),{code:'FORBIDDEN'});
    rejected(await service.execute({principalId:'restricted'},command('forbidden-participant','putRelation',supply('denied'))),'FORBIDDEN');
  });
  await check('authorization revision change rolls back real domain revision and operation marker',async()=>{
    // Initial resource + three property checks succeed; the first pre-commit recheck changes revision.
    let calls=0;const changing=new OntologyKernelService(new Neo4jKernelStore(options),async()=>({revision:++calls<=4?'before':'after'}));
    rejected(await changing.execute(alice,command('auth-change','putObject',{...product,objectId:'auth-change'})),'AUTHORIZATION_CHANGED');
    assert.equal(calls,5);assert.equal(await service.readObject(alice,{workspaceId,objectId:'auth-change'}),null);assert.equal(await service.readOperation(alice,{workspaceId,operationId:'auth-change'}),null);
    snapshots.authorizationRollback={authorizationCalls:calls,resourceChecksBeforeWrite:4,preCommitRecheckChanged:true,objectAbsent:true,markerAbsent:true};
  });
  await check('object and relation histories preserve original values and exact participant revisions',async()=>{
    committed(await execute('product-update','putObject',{...product,values:{name:'Updated synthetic product',price:15,active:false}},1));
    committed(await execute('relation-update','putRelation',{...supply(winner),participants:[{roleId:'product',objectId:'p1'},{roleId:'material',objectId:'m2'},{roleId:'supplier',objectId:'s1'}]},1));
    const prior=await service.readObject(alice,{workspaceId,objectId:'p1',revision:1});assert.deepEqual(prior.values,product.values);
    const oldRelation=await service.readRelation(alice,{workspaceId,relationId:winner,revision:1}),latest=await service.readRelation(alice,{workspaceId,relationId:winner});
    assert.equal(oldRelation.participants.find(p=>p.roleId==='product').objectRevision,1);assert.equal(latest.participants.find(p=>p.roleId==='product').objectRevision,2);
    assert.equal(oldRelation.participants.find(p=>p.roleId==='material').objectId,'m1');assert.equal(latest.participants.find(p=>p.roleId==='material').objectId,'m2');
    snapshots.history={prior,oldRelation,latest};
  });
  await check('idempotency binds principal and payload; optimistic conflict never creates marker',async()=>{
    const original=command('product','putObject',product);const again=await service.execute(alice,original);committed(again);assert.equal(again.receipt.revision,1);
    assert.equal((await service.readObject(alice,{workspaceId,objectId:'p1'})).revision,2);
    assert.equal((await service.execute(alice,{...original,payload:{...product,values:{...product.values,name:'conflict'}}})).code,'OPERATION_CONFLICT');
    rejected(await service.execute({principalId:'other-principal'},original),'FORBIDDEN');
    await assert.rejects(service.readOperation({principalId:'other-principal'},{workspaceId,operationId:'product'}),{code:'FORBIDDEN'});
    const stale=await execute('stale','putObject',product,1);assert.equal(stale.state,'conflict');assert.equal(stale.actualRevision,2);assert.equal(await service.readOperation(alice,{workspaceId,operationId:'stale'}),null);
  });
  const v2=structuredClone(model);v2.version='2';v2.objectTypes[0].properties.push({id:'sku',kind:'string',required:true});const ref2={modelId:'supply',version:'2',digest:canonicalDigest(v2)};
  await check('v2 drafts do not pollute v1; publishing v2 preserves old interpretation',async()=>{
    committed(await execute('v2-draft','saveModel',v2));assert.deepEqual((await service.readModel(alice,{workspaceId,key:modelKey})).definition,model);
    committed(await execute('draft-not-active','putObject',{...product,objectId:'draft-still-v1'}));
    committed(await execute('v2-publish','publishModel',{modelId:'supply',version:'2'},1));
    rejected(await execute('v1-no-longer-active','putObject',{...product,objectId:'blocked-old'}),'MODEL_NOT_ACTIVE');
    assert.deepEqual((await service.readObject(alice,{workspaceId,objectId:'p1',revision:1})).model,ref);
    assert.deepEqual((await service.readModel(alice,{workspaceId,key:modelKey})).definition,model);
    assert.equal((await service.readRelation(alice,{workspaceId,relationId:winner})).model.version,'1');
    committed(await execute('v2-object','putObject',{...product,objectId:'v2-product',model:ref2,values:{...product.values,sku:'synthetic-v2'}}));
    rejected(await execute('v2-mixed-participants','putRelation',{...supply('mixed'),model:ref2}),'MODEL_MISMATCH');
    committed(await execute('explicit-p1-v2','putObject',{...product,model:ref2,values:{...product.values,sku:'explicit-version-change'}},2));
    assert.equal((await service.readObject(alice,{workspaceId,objectId:'p1'})).revision,3);
    assert.deepEqual((await service.readObject(alice,{workspaceId,objectId:'p1',revision:2})).model,ref);
    assert.equal((await service.readRelation(alice,{workspaceId,relationId:winner})).participants.find(p=>p.objectId==='p1').objectRevision,2);
  });
  await check('new store/service instance reads persisted state and graph definitions are first-class',async()=>{
    const reconnected=new OntologyKernelService(new Neo4jKernelStore(options),authorizer);
    assert.deepEqual((await reconnected.readModel(alice,{workspaceId,key:{modelId:'supply',version:'2'}})).definition,v2);
    assert.equal((await reconnected.readObject(alice,{workspaceId,objectId:'p1'})).revision,3);
    assert.equal((await reconnected.readRelation(alice,{workspaceId,relationId:winner,revision:1})).participants.length,3);
    const [definitions]=await query(`MATCH (m:OntoKernelModelRevision {namespace:$namespace,workspaceId:$workspaceId,version:'1',status:'published'})-[:HAS_RELATION_TYPE]->(t:OntoKernelRelationType {namespace:$namespace,workspaceId:$workspaceId})-[:HAS_ROLE]->(r:OntoKernelRoleDefinition {namespace:$namespace,workspaceId:$workspaceId})-[:ALLOWS_TYPE]->(o:OntoKernelObjectType {namespace:$namespace,workspaceId:$workspaceId}) RETURN count(DISTINCT t) AS relationTypes,count(DISTINCT r) AS roles,count(DISTINCT o) AS objectTypes`);
    assert.deepEqual(definitions,{relationTypes:2,roles:5,objectTypes:3});
    const [identities]=await query(`MATCH (o:OntoKernelObject {namespace:$namespace,workspaceId:$workspaceId,objectId:'p1'})-[:HAS_REVISION]->(r:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId}) RETURN count(DISTINCT o) AS identities,count(r) AS revisions`);assert.deepEqual(identities,{identities:1,revisions:3});
    snapshots.graph={definitions,identities};
  });
  const authModel={modelId:'authorization-regression',version:'1',objectTypes:[{id:'thing',properties:[{id:'name',kind:'string',required:true},{id:'secret',kind:'string',required:false}]}],relationTypes:[{id:'optional',roles:[{id:'member',objectTypeIds:['thing'],min:0,max:1}]}]};
  const authRef={modelId:authModel.modelId,version:authModel.version,digest:canonicalDigest(authModel)};
  await check('relation removal authorizes old participants and rollback protects relation and marker',async()=>{
    committed(await execute('auth-model','saveModel',authModel));committed(await execute('auth-publish','publishModel',{modelId:authRef.modelId,version:authRef.version},1));
    committed(await execute('auth-hidden','putObject',{objectId:'auth-hidden',model:authRef,typeId:'thing',values:{name:'Synthetic hidden participant',secret:'Synthetic protected field'}}));
    const relation={relationId:'auth-relation',model:authRef,typeId:'optional',authority:{kind:'platform'},participants:[{roleId:'member',objectId:'auth-hidden'}]};
    committed(await execute('auth-relation','putRelation',relation));const before=await service.readRelation(alice,{workspaceId,relationId:'auth-relation'});
    let hiddenObjectChecks=0;
    const limited=new OntologyKernelService(new Neo4jKernelStore(options),async r=>{if(r.action==='object:read'&&r.resourceId==='auth-hidden'){hiddenObjectChecks++;throw new KernelError('FORBIDDEN','Synthetic participant denied');}return authorizer(r);});
    const removal=command('auth-remove','putRelation',{...relation,participants:[]},1);
    rejected(await limited.execute(alice,removal),'FORBIDDEN');assert.equal(hiddenObjectChecks,1);
    assert.deepEqual(await service.readRelation(alice,{workspaceId,relationId:'auth-relation'}),before);assert.equal(await service.readOperation(alice,{workspaceId,operationId:'auth-remove'}),null);
    let removedParticipantChecks=0;
    const revokeBeforeCommit=new OntologyKernelService(new Neo4jKernelStore(options),async r=>{if(r.action==='object:read'&&r.resourceId==='auth-hidden'&&++removedParticipantChecks===2)throw new KernelError('FORBIDDEN','Synthetic participant revoked');return authorizer(r);});
    rejected(await revokeBeforeCommit.execute(alice,{...removal,operationId:'auth-late-remove'}),'FORBIDDEN');assert.equal(removedParticipantChecks,2);
    assert.deepEqual(await service.readRelation(alice,{workspaceId,relationId:'auth-relation'}),before);assert.equal(await service.readOperation(alice,{workspaceId,operationId:'auth-late-remove'}),null);
    committed(await service.execute(alice,removal));hiddenObjectChecks=0;rejected(await limited.execute(alice,removal),'FORBIDDEN');assert.equal(hiddenObjectChecks,1);
    assert.equal((await service.readRelation(alice,{workspaceId,relationId:'auth-relation'})).revision,2);
    snapshots.removedParticipantAuthorization={deniedInitialRemoval:true,preCommitParticipantChecks:removedParticipantChecks,preCommitFailureRolledBack:true,revokedReplayCheckedOriginalParticipant:true,finalRevision:2};
  });
  await check('replay of field removal restores original authorization scope after revocation',async()=>{
    const removal=command('auth-remove-secret','putObject',{objectId:'auth-hidden',model:authRef,typeId:'thing',values:{name:'Synthetic field removed'}},1);
    committed(await service.execute(alice,removal));committed(await execute('auth-later-object','putObject',{...removal.payload,values:{name:'Synthetic later revision'}},2));
    const marker=await service.readOperation(alice,{workspaceId,operationId:'auth-remove-secret'});let secretFieldChecks=0;
    const revokedField=new OntologyKernelService(new Neo4jKernelStore(options),async r=>{if(r.action==='object:write'&&r.field==='secret'){secretFieldChecks++;throw new KernelError('FORBIDDEN','Synthetic field revoked');}return authorizer(r);});
    rejected(await revokedField.execute(alice,removal),'FORBIDDEN');assert.equal(secretFieldChecks,1);
    assert.equal((await service.readObject(alice,{workspaceId,objectId:'auth-hidden'})).revision,3);
    assert.deepEqual(await service.readOperation(alice,{workspaceId,operationId:'auth-remove-secret'}),marker);
    assert.deepEqual(Object.keys(marker).sort(),['digest','operationId','principalId','result']);
    snapshots.removedFieldReplayAuthorization={secretFieldChecks,replayState:'rejected',code:'FORBIDDEN',currentRevision:3,originalMarkerUnchanged:true,publicOperationKeys:Object.keys(marker).sort()};
  });
  await check('real HTTP proxy loses a successful commit response; marker reconciles without duplicate',async()=>{
    proxy=await droppingProxy(runtime.metadata.origin);
    const uncertainService=new OntologyKernelService(new Neo4jKernelStore({...options,origin:proxy.origin}),authorizer);
    const c=command('unknown-commit','putObject',{...product,objectId:'unknown-product',model:ref2,values:{...product.values,sku:'synthetic-unknown'}});
    const result=await uncertainService.execute(alice,c);assert.deepEqual(result,{state:'unknown',operationId:c.operationId,reconciliationRequired:true});
    assert.equal(proxy.evidence.droppedCommittedResponses,1);
    const fresh=new OntologyKernelService(new Neo4jKernelStore(options),authorizer);
    const marker=await fresh.readOperation(alice,{workspaceId,operationId:c.operationId});assert.equal(marker.result.state,'committed');assert.equal(marker.result.receipt.revision,1);
    assert.deepEqual((await fresh.readObject(alice,{workspaceId,objectId:'unknown-product'})).values,c.payload.values);
    assert.deepEqual(await fresh.execute(alice,c),marker.result);
    const [counts]=await query(`MATCH (i:OntoKernelObject {namespace:$namespace,workspaceId:$workspaceId,objectId:'unknown-product'})-[:HAS_REVISION]->(r:OntoKernelObjectRevision {namespace:$namespace,workspaceId:$workspaceId}) RETURN count(DISTINCT i) AS identities,count(r) AS revisions`);assert.deepEqual(counts,{identities:1,revisions:1});
    snapshots.unknown={result,marker,counts,proxy:proxy.evidence};
  });
  evidence.status='passed';
}catch(error){evidence.status='failed';evidence.failure={name:error.name,message:error.message,code:error.code};throw error;}
finally{
  if(proxy)await proxy.close();evidence.finishedAt=new Date().toISOString();await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(evidence,null,2)+'\n');console.log('Evidence '+output);
}

async function droppingProxy(targetOrigin){
  const target=new URL(targetOrigin),evidence={forwardedRequests:0,droppedCommittedResponses:0,upstreamCommitHadBookmarks:false};
  const server=createServer((incoming,outgoing)=>{
    if(!incoming.url?.startsWith('/db/neo4j/query/v2/tx')){outgoing.writeHead(400).end();return;}
    evidence.forwardedRequests++;
    const upstream=request({hostname:target.hostname,port:target.port,path:incoming.url,method:incoming.method,headers:{...incoming.headers,host:target.host}},response=>{
      const chunks=[];response.on('data',chunk=>chunks.push(chunk));response.on('end',()=>{
        const body=Buffer.concat(chunks);let parsed;try{parsed=JSON.parse(body.toString());}catch{}
        if(incoming.url.endsWith('/commit')&&!evidence.droppedCommittedResponses&&response.statusCode===202&&parsed?.bookmarks?.length&&!parsed.errors?.length){
          evidence.droppedCommittedResponses++;evidence.upstreamCommitHadBookmarks=true;outgoing.destroy();return;
        }
        outgoing.writeHead(response.statusCode,response.headers);outgoing.end(body);
      });response.on('error',()=>outgoing.destroy());
    });
    upstream.on('error',()=>outgoing.destroy());incoming.on('error',()=>upstream.destroy());incoming.pipe(upstream);
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  return {origin:`http://127.0.0.1:${server.address().port}`,evidence,close:async()=>{server.closeAllConnections();await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}};
}
