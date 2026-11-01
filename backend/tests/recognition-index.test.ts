import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionRepository} from '../src/recognition/repository.ts';
import {RecognitionServiceImpl} from '../src/recognition/service.ts';
import {memoryObjectStore} from './helpers/memory-object-store.ts';
import type {RecognitionAnalysisResult,RecognitionTask} from '../../frontend/packages/workbench/src/contracts/recognition.ts';

const config=await readConfig(),adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
const file=(name:string,text:string)=>({name,base64:Buffer.from(text).toString('base64')});

test('upload request id is idempotent and platform instance indexes expose exact relation links',async()=>{
 const scope='test-recognition-index-'+randomUUID(),local={...config,workspaceId:scope},admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),ontology=new OntologyRepository(local),repo=new RecognitionRepository(ontology,memoryObjectStore().store),service=new RecognitionServiceImpl(repo);
 try{
  const customers=file('customers.csv','客户编号,客户名称\nC1,甲公司\nC2,乙公司'),orders=file('orders.csv','订单编号,客户编号\nO1,C1\nO2,C1\nO3,C9');
  const requestId='upload-'+randomUUID();
  const created=await service.create({entry:'upload',files:[customers,orders],requestId});
  assert.equal(created.files.length,2);assert.equal(created.selections.length,2);
  const retried=await service.create({entry:'upload',files:[customers,orders],requestId});
  assert.equal(retried.id,created.id,'a lost create response must return the same durable task');
  await assert.rejects(service.create({entry:'upload',files:[customers],requestId}),/不同文件/);

  const [customerFile,orderFile]=created.files,result:RecognitionAnalysisResult={candidates:[
   {id:'customer-candidate',kind:'object',definition:{id:'customer',name:'客户',key:'customer',parentId:'',description:'客户表',identifier:'客户编号',lifecycle:[],semanticRefs:[],properties:[{id:'customer-id',name:'客户编号',key:'客户编号',type:'string',origin:'source',required:true,description:''},{id:'customer-name',name:'客户名称',key:'客户名称',type:'string',origin:'source',required:false,description:''}]},evidence:[{fileId:customerFile!.id,sha256:customerFile!.sha256,location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:2},quote:'客户编号\t客户名称',kind:'direct',explanation:'客户表头'}],rationale:'客户表',questions:[]},
   {id:'order-candidate',kind:'object',definition:{id:'order',name:'订单',key:'order',parentId:'',description:'订单表',identifier:'订单编号',lifecycle:[],semanticRefs:[],properties:[{id:'order-id',name:'订单编号',key:'订单编号',type:'string',origin:'source',required:true,description:''},{id:'order-customer',name:'客户编号',key:'客户编号',type:'string',origin:'source',required:true,description:''}]},evidence:[{fileId:orderFile!.id,sha256:orderFile!.sha256,location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:2},quote:'订单编号\t客户编号',kind:'direct',explanation:'订单表头'}],rationale:'订单表',questions:[]},
   {id:'order-customer-relation',kind:'relation',definition:{id:'order-customer',name:'订单客户',key:'order_customer',from:'order',to:'customer',description:'订单通过客户编号关联客户'},evidence:[{fileId:orderFile!.id,sha256:orderFile!.sha256,location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:2},quote:'订单编号\t客户编号',kind:'inference',explanation:'订单表含客户编号'}],rationale:'订单客户关系',questions:[]},
  ],questions:[],execution:{provider:'test-provider',model:'test-model',runId:randomUUID()}};
  let task=await service.submitCandidates(created.id,{revision:created.revision,result});
  const adoption=await service.adopt(task.id,{requestId:'adopt-'+randomUUID(),revision:task.revision,modelRevision:0,selections:result.candidates.map(candidate=>({candidateId:candidate.id}))});
  const bindings=adoption.snapshot.model.working.bindings as Record<string,any>[],fromBinding=bindings.find(binding=>binding.objectId==='order'),toBinding=bindings.find(binding=>binding.objectId==='customer');
  assert.ok(fromBinding&&toBinding,'both objects must receive file bindings');
  task=await service.get(task.id);
  const suggestions=await service.suggestIndex(task.id,{revision:task.revision,relationId:'order-customer',fromBindingId:String(fromBinding.id),toBindingId:String(toBinding.id)});
  assert.equal(suggestions[0]?.fromField,'客户编号');assert.equal(suggestions[0]?.toField,'客户编号');assert.equal(suggestions[0]?.matched,1);
  task=await service.buildIndex(task.id,{revision:task.revision,relationId:'order-customer',fromBindingId:String(fromBinding.id),toBindingId:String(toBinding.id),fromField:'客户编号',toField:'客户编号'});
  const build=task.indexes!.at(-1)!;
  assert.equal(build.status,'partial');assert.equal(build.counts.matched,2);assert.equal(build.counts.orphansFrom,1);assert.equal(build.counts.orphansTo,1);assert.equal(build.counts.duplicateToKeys,0);
  const [links]=await admin`select count(*)::int as count from metaontoos_ontology.recognition_instance_links where workspace_id=${scope} and build_id=${build.id}`;
  const [instances]=await admin`select count(*)::int as count from metaontoos_ontology.recognition_object_instances where workspace_id=${scope} and build_id=${build.id}`;
  assert.equal(links.count,2);assert.equal(instances.count,5);

  const removable=await service.create({entry:'upload',files:[customers,orders],requestId:'remove-'+randomUUID()});
  const removed=await service.removeFile(removable.id,removable.files[0]!.id,removable.revision);
  assert.equal(removed.files.length,1);assert.equal(removed.selections.every(selection=>selection.fileId===removed.files[0]!.id),true);assert.equal(removed.status,'parsed');
 }finally{
  await ontology.close();await admin.begin(async tx=>{
   for(const table of ['recognition_instance_links','recognition_object_instances','recognition_index_builds','recognition_adoptions','recognition_attachments','recognition_tasks','recognition_data_aliases','recognition_data_rows','recognition_data_sets','model_history','draft_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[scope]);
   await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;
  });await admin.end();
 }
});
