import {test} from 'node:test';
import assert from 'node:assert/strict';
import {OntologyKernelService} from '../src/ontology-kernel/service.ts';
import type {KernelStore,ObjectRecord} from '../src/ontology-kernel/contracts.ts';
import {canonicalDigest} from '../src/ontology-kernel/validation.ts';
const definition={modelId:'m',version:'1',objectTypes:[{id:'t',properties:[{id:'name',kind:'string' as const,required:true}]}],relationTypes:[]};
const model={modelId:'m',version:'1',digest:canonicalDigest(definition)};
const source={kind:'http-snapshot' as const,datasetId:'d',sourceId:'s',runId:'r',row:1,keyDigest:'PRIVATE',inputDigest:'i',mappingRunId:'map',planDigest:'p'};
const object={objectId:'o',typeId:'t',model,values:{name:'one'},revision:1,source};
const store:KernelStore={transaction:async(_w,_write,fn)=>fn({getObject:async()=>object,getModel:async()=>({definition,digest:model.digest,revision:2,status:'published'}),getActiveModel:async()=>model,getOperation:async()=>null,appendObject:async()=>{},saveOperation:async()=>{}} as any)};
test('source objects refuse normal overwrites and public reads omit private key digest',async()=>{
 const service=new OntologyKernelService(store,async()=>({revision:'1'}));
 const result=await service.execute({principalId:'a'},{workspaceId:'w',operationId:'op',expectedRevision:1,kind:'putObject',payload:{objectId:'o',typeId:'t',model,values:{name:'changed'}}});
 assert.deepEqual(result,{state:'rejected',operationId:'op',code:'SOURCE_OBJECT_READ_ONLY'});
 const read=await service.readObject({principalId:'a'},{workspaceId:'w',objectId:'o'});
 assert.equal('keyDigest' in (read as any).source,false);assert.match((read as any).source.batchId,/^[a-f0-9]{32}$/);assert.equal((read as any).source.runId,'r');
});
import * as imports from '../src/ontology-kernel/source-import.ts';
test('source batch preflight validates N+1, commits atomically, replays marker first and reconciles behind write lock',async()=>{
 assert.equal(typeof imports.SourceImportService,'function');
 let objects:ObjectRecord[]=[],operations=new Map(),revision=5,failAppend=false;
 const batchStore:KernelStore={transaction:async(_w,write,fn)=>{const next=structuredClone(objects),ops=new Map(operations),r=revision+(write?1:0);const tx={getDataRevision:async()=>String(r),getModel:async()=>({definition,digest:model.digest,revision:2,status:'published'}),getActiveModel:async()=>model,getObjects:async(ids:string[])=>next.filter(o=>ids.includes(o.objectId)),appendObjects:async(records:ObjectRecord[])=>{next.push(...records);if(failAppend)throw new Error('write failed');},getOperation:async(id:string)=>ops.get(id)??null,saveOperation:async(o:any)=>{ops.set(o.operationId,o);}};const result=await fn(tx as any);if(write){objects=next;operations=ops;revision=r;}return result;}};
 const service=new imports.SourceImportService(batchStore),lease={workspaceId:'w',principalId:'a',authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async()=>({revision:'1'})};
 const input={id:'run',actorId:'a',graphRevision:'5',planDigest:'p',inputDigest:'i',model,expected:[{objectId:'o',revision:0,fields:['name']}],objects:[{...object,revision:1,source:{...source,mappingRunId:'run'}}],digest:'batch'};
 assert.equal((await service.apply(lease,input)).state,'committed');assert.equal(objects.length,1);
 assert.equal((await service.apply(lease,input)).state,'committed');assert.equal(objects.length,1);
 assert.equal((await service.reconcile(lease,input)).state,'committed');
 const stale={...input,id:'stale',digest:'different'};assert.equal((await service.apply(lease,stale)).state,'conflict');assert.equal(objects.length,1);
 failAppend=true;const failed={...input,id:'failed',digest:'failed',graphRevision:String(revision),expected:[{objectId:'other',revision:0,fields:['name']}],objects:[{...object,objectId:'other',source:{...source,mappingRunId:'failed'}}]};await assert.rejects(service.apply(lease,failed));assert.equal(objects.length,1);assert.equal(operations.has('mapping-failed'),false);
});
test('source batches reject an object from a different explicit batch id',async()=>{
 let objects:ObjectRecord[]=[];
 const batchStore:KernelStore={transaction:async(_w,write,fn)=>{const next=structuredClone(objects);const tx={getDataRevision:async()=>String(write?2:1),getModel:async()=>({definition,digest:model.digest,revision:2,status:'published'}),getActiveModel:async()=>model,getObjects:async(ids:string[])=>next.filter(o=>ids.includes(o.objectId)),appendObjects:async(records:ObjectRecord[])=>{next.push(...records);},getOperation:async()=>null,saveOperation:async()=>{}};const result=await fn(tx as any);if(write)objects=next;return result;}};
 const service=new imports.SourceImportService(batchStore),lease={workspaceId:'w',principalId:'a',authorizationRevision:'1',assertUnexpired:()=>{},authorizer:async()=>({revision:'1'})};
 const batchId='b'.repeat(32);const input={id:'batch-run',actorId:'a',graphRevision:'1',planDigest:'p',inputDigest:'i',batchId,model,expected:[{objectId:'batch-o',revision:0,fields:['name']}],objects:[{...object,objectId:'batch-o',revision:1,source:{...source,mappingRunId:'batch-run',batchId}}],digest:'batch'};
 assert.equal((await service.apply(lease,input)).state,'committed');
 const wrong={...input,id:'batch-wrong',digest:'wrong',expected:[{objectId:'batch-w',revision:0,fields:['name']}],objects:[{...object,objectId:'batch-w',revision:1,source:{...source,mappingRunId:'batch-wrong',batchId:'c'.repeat(32)}}]};
 assert.deepEqual(await service.apply(lease,wrong),{state:'rejected',operationId:'mapping-batch-wrong',code:'INVALID_SOURCE'});
});
