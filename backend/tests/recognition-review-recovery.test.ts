import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionRepository} from '../src/recognition/repository.ts';
import {RecognitionServiceImpl} from '../src/recognition/service.ts';
import {memoryObjectStore} from './helpers/memory-object-store.ts';
import type {RecognitionTask,RecognitionAnalysisResult} from '../../frontend/packages/workbench/src/contracts/recognition.ts';

test('partial adoption remains reviewable and external model changes require explicit refreshed acknowledgement',async()=>{
  const config={...await readConfig(),legacyModeling:{mode:'writable' as const}},workspaceId='test-recognition-review-'+randomUUID();
  const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
  const ontology=new OntologyRepository({...config,workspaceId}),repository=new RecognitionRepository(ontology,memoryObjectStore().store),service=new RecognitionServiceImpl(repository);
  const create=()=>service.create({entry:'upload',files:[{name:'review.csv',base64:Buffer.from('设备,编码\n泵,A').toString('base64')}]});
  const result=(task:RecognitionTask,ids:string[]):RecognitionAnalysisResult=>({candidates:ids.map(id=>({id:'candidate-'+id,kind:'object',definition:{id,key:id,name:'设备'+id,parentId:'',identifier:'由编码识别',description:'待审核',lifecycle:[],semanticRefs:[],properties:[]},evidence:[{fileId:task.files[0].id,sha256:task.files[0].sha256,location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:2},quote:'设备\t编码',kind:'inference',explanation:'根据表头提出对象建议。'}],rationale:'人工审核',questions:[]})),questions:[],execution:{provider:'reported-test',model:'reported-test',runId:randomUUID()}});
  try{
    let task=await create();task=await service.submitCandidates(task.id,{revision:task.revision,result:result(task,['first','second'])});
    const initialRevision=task.targetModelRevision;
    const first=await service.adopt(task.id,{requestId:randomUUID(),revision:task.revision,modelRevision:initialRevision,selections:[{candidateId:'candidate-first'}]});
    task=await service.get(task.id);
    assert.equal(task.targetModelRevision,first.snapshot.revision,'remaining review must advance after its own adoption');
    assert.equal(task.runs[0].targetModelRevision,initialRevision,'original analysis context remains immutable');
    const second=await service.adopt(task.id,{requestId:randomUUID(),revision:task.revision,modelRevision:first.snapshot.revision,selections:[{candidateId:'candidate-second'}]});
    assert.deepEqual(second.snapshot.model.working.objects.map(object=>object.id),['first','second']);

    let concurrent=await create();concurrent=await service.submitCandidates(concurrent.id,{revision:concurrent.revision,result:result(concurrent,['third'])});
    const before=await ontology.load(),changed=structuredClone(before.model);
    changed.working.objects[0]!.description='另一位编辑者已修改';
    const latest=await ontology.saveModel(changed,before.revision);
    const input={requestId:randomUUID(),revision:concurrent.revision,modelRevision:latest.revision,selections:[{candidateId:'candidate-third'}]};
    await assert.rejects(service.adopt(concurrent.id,input),(error:any)=>error.status===409&&error.code==='MODEL_CHANGED');
    assert.deepEqual((await service.get(concurrent.id)).candidates,concurrent.candidates);
    const accepted=await service.adopt(concurrent.id,{...input,acknowledgeModelChange:true});
    assert.equal(accepted.snapshot.model.working.objects[0]!.description,'另一位编辑者已修改');
    assert.equal(accepted.snapshot.model.working.objects.at(-1)!.id,'third');
    assert.deepEqual(await service.adopt(concurrent.id,{...input,acknowledgeModelChange:true}),accepted);
  }finally{
    service.close();await ontology.close();
    assert.match(workspaceId,/^test-recognition-review-[a-f0-9-]{36}$/);
    await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe(`delete from metaontoos_ontology.${table} where workspace_id=$1`,[workspaceId]);await tx`delete from metaontoos_ontology.workspaces where id=${workspaceId}`;});
    await admin.end();
  }
});
