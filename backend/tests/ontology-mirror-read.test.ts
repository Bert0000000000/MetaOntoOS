import {test} from 'node:test';
import assert from 'node:assert/strict';
import {KERNEL_MIRROR_SKIPPED_EMPTY,OntologyRepository} from '../src/ontology/repository.ts';
import {emptyModel} from '../src/ontology/domain.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';
import {INTERNAL_DRAFT_SCAN_LIMIT} from '../src/ontology/write-model-channel.ts';

const config:any={databaseUrl:'postgresql://u:p@127.0.0.1:1/none',apiToken:'token',port:1,workspaceId:'ws',operatorId:'op',ontologyKernel:{provider:'neo4j',origin:'http://127.0.0.1:1',username:'u',password:'p',namespace:'ns'}};
const snapshot=(revision:number)=>({schemaVersion:1,revision,source:'database',updatedAt:new Date().toISOString(),model:emptyModel()});
const populated=()=>{const model=emptyModel();model.working.objects.push({id:'object-a',name:'对象A',key:'object_a',parentId:'',description:'',identifier:'统一对象标识',lifecycle:[],semanticRefs:[],properties:[]});return model;};
const fakeStore=(tx:any)=>({transaction:async(_workspace:string,_write:boolean,run:any)=>run(tx)}) as any;

test('the kernel read only falls back to the snapshot for a genuinely empty mirror at the same revision',async()=>{
 const model=emptyModel(),revision=5,definition=projectOntologyModel(model,{modelId:'ws',version:'5'},{revision,updatedAt:new Date().toISOString()});
 const record={definition,revision,status:'draft',digest:canonicalDigest(definition)};
 const mirrored=new OntologyRepository(config);
 (mirrored as any).kernelStore=fakeStore({getModel:async()=>record,hasModelRevision:async()=>true});
 assert.deepEqual(await (mirrored as any).kernelModel(revision,snapshot(revision)),model,'an existing mirror is served from the graph');
 await mirrored.close();

 const empty=new OntologyRepository(config);
 (empty as any).kernelStore=fakeStore({getModel:async()=>null,hasModelRevision:async()=>false});
 assert.deepEqual(await (empty as any).kernelModel(revision,snapshot(revision)),model,'absent mirror falls back only while the snapshot is that revision');
 await empty.close();
});

test('a missing mirror whose snapshot is older fails instead of serving a stale model',async()=>{
 const repo=new OntologyRepository(config);
 (repo as any).kernelStore=fakeStore({getModel:async()=>null,hasModelRevision:async()=>false});
 await assert.rejects((repo as any).kernelModel(5,snapshot(4)),(error:any)=>error.status===503&&error.code==='KERNEL_NOT_READY');
 await repo.close();
});

test('an empty PostgreSQL workbench snapshot is skipped without a mirror intent',async t=>{
  const info=t.mock.method(console,'info',()=>{}),repo=new OntologyRepository(config),statements:unknown[]=[];
  (repo as any).scoped=async(run:any)=>run({execute:async(statement:unknown)=>{statements.push(statement);return [{revision:4,snapshot:snapshot(4),intents:0}];}});
  await (repo as any).enqueueCurrentModel();
  assert.equal(statements.length,1,'only the snapshot read runs: no empty model is projected or enqueued');
  const skipped=info.mock.calls.some(call=>call.arguments[0]===KERNEL_MIRROR_SKIPPED_EMPTY);
  assert.equal(skipped,true,'the skip is recorded once with an explicit state instead of failing health');
  await repo.close();
});

test('a snapshot with model content still enqueues exactly one mirror intent',async()=>{
  const repo=new OntologyRepository(config),statements:unknown[]=[];let reads=0;
  (repo as any).scoped=async(run:any)=>run({execute:async(statement:unknown)=>{statements.push(statement);reads+=1;return reads===1?[{revision:4,snapshot:{...snapshot(4),model:populated()},intents:0}]:[];}});
  await (repo as any).enqueueCurrentModel();
  assert.equal(statements.length,2,'the snapshot read is followed by one intent insert');
  await repo.close();
});

test('the kernel directory pages to the reported total instead of refusing a large typed catalog',async()=>{
  const records=Array.from({length:610},(_,index)=>{
    const modelId=`ot-${String(index).padStart(4,'0')}`,definition=projectOntologyModel(emptyModel(),{modelId,version:'1'},{revision:1,updatedAt:new Date().toISOString()});
    return {definition,revision:1,status:'draft' as const,digest:canonicalDigest(definition)};
  });
  const repo=new OntologyRepository(config);
  (repo as any).kernelStore=fakeStore({listModels:async({offset,limit}:{offset:number;limit:number})=>({items:records.slice(offset,offset+limit),total:records.length})});
  const directory=await (repo as any).kernelDirectory();
  assert.equal(directory.length,610,'every page is read; the old 200-version ceiling must not refuse a typed catalog');
  await repo.close();
});

test('the kernel directory fails loudly above the audit ceiling and on an incomplete page',async()=>{
  const repo=new OntologyRepository(config);
  (repo as any).kernelStore=fakeStore({listModels:async()=>({items:[],total:INTERNAL_DRAFT_SCAN_LIMIT+1})});
  await assert.rejects((repo as any).kernelDirectory(),(error:any)=>error.status===503&&error.code==='KERNEL_NOT_READY'&&error.message.includes(String(INTERNAL_DRAFT_SCAN_LIMIT)));
  await repo.close();

  const definition=projectOntologyModel(emptyModel(),{modelId:'ot-partial',version:'1'},{revision:1,updatedAt:new Date().toISOString()});
  const partial={definition,revision:1,status:'draft' as const,digest:canonicalDigest(definition)};
  const truncated=new OntologyRepository(config);let page=0;
  (truncated as any).kernelStore=fakeStore({listModels:async()=>({items:page++===0?[partial]:[],total:2})});
  await assert.rejects((truncated as any).kernelDirectory(),(error:any)=>error.status===503&&error.code==='KERNEL_NOT_READY'&&/不完整/.test(error.message));
  await truncated.close();
});
