import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {emptyModel} from '../src/ontology/domain.ts';
import {projectOntologyModel} from '../src/ontology-kernel/model-projection.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';

const config:any={databaseUrl:'postgresql://u:p@127.0.0.1:1/none',apiToken:'token',port:1,workspaceId:'ws',operatorId:'op',ontologyKernel:{provider:'neo4j',origin:'http://127.0.0.1:1',username:'u',password:'p',namespace:'ns'}};
const snapshot=(revision:number)=>({schemaVersion:1,revision,source:'database',updatedAt:new Date().toISOString(),model:emptyModel()});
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
