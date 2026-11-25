import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {DomainError} from '../src/ontology/domain.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {RecognitionRepository} from '../src/recognition/repository.ts';
import {RecognitionServiceImpl} from '../src/recognition/service.ts';
import {memoryObjectStore} from './helpers/memory-object-store.ts';
import type {RecognitionTask,RecognitionAnalysisResult} from '../../frontend/packages/workbench/src/contracts/recognition.ts';

const rejected=Object.assign(new DomainError('逆向发现结果含无效引用或缺少可核对来源。',422,'ENGINE_RESULT_INVALID'));
const failing=async():Promise<RecognitionAnalysisResult>=>{throw rejected;};

test('a failed re-analysis keeps the last reviewable candidates and their model revision',async()=>{
  const config={...await readConfig(),legacyModeling:{mode:'writable' as const}},workspaceId='test-recognition-recovery-'+randomUUID();
  const adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
  const ontology=new OntologyRepository({...config,workspaceId}),repository=new RecognitionRepository(ontology,memoryObjectStore().store);
  const service=new RecognitionServiceImpl(repository),failingService=new RecognitionServiceImpl(repository,failing);
  const result=(task:RecognitionTask,ids:string[]):RecognitionAnalysisResult=>({candidates:ids.map(id=>({id:'candidate-'+id,kind:'object',definition:{id,key:id,name:'设备'+id,parentId:'',identifier:'由编码识别',description:'待审核',lifecycle:[],semanticRefs:[],properties:[]},evidence:[{fileId:task.files[0].id,sha256:task.files[0].sha256,location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:2},quote:'设备\t编码',kind:'inference',explanation:'根据表头提出对象建议。'}],rationale:'人工审核',questions:[]})),questions:[],execution:{provider:'reported-test',model:'reported-test',runId:randomUUID()}});
  try{
    let task=await service.create({entry:'upload',files:[{name:'recovery.csv',base64:Buffer.from('设备,编码\n泵,A').toString('base64')}]});
    task=await service.submitCandidates(task.id,{revision:task.revision,result:result(task,['first','second'])});
    const reviewRevision=task.targetModelRevision,reviewCandidates=task.candidates.map(candidate=>candidate.id);
    assert.deepEqual(reviewCandidates,['candidate-first','candidate-second']);

    const failed=await failingService.analyze(task.id,{revision:task.revision});
    assert.equal(failed.status,'failed');
    assert.equal(failed.error?.code,'ENGINE_RESULT_INVALID');
    assert.equal(failed.runs.at(-1)?.status,'failed');
    assert.deepEqual(failed.candidates.map(candidate=>candidate.id),reviewCandidates,'a failed run must not discard the last reviewable candidates');
    assert.equal(failed.targetModelRevision,reviewRevision,'restored candidates keep the model revision they were produced against');

    const again=await failingService.analyze(task.id,{revision:failed.revision});
    assert.equal(again.status,'failed');
    assert.deepEqual(again.candidates.map(candidate=>candidate.id),reviewCandidates,'repeated failures keep the same reviewable set');
    assert.equal(again.targetModelRevision,reviewRevision);

    const adopted=await service.adopt(task.id,{requestId:randomUUID(),revision:again.revision,modelRevision:reviewRevision,selections:[{candidateId:'candidate-first'}]});
    assert.deepEqual(adopted.snapshot.model.working.objects.map(object=>object.id),['first']);
  }finally{
    service.close();failingService.close();await ontology.close();
    assert.match(workspaceId,/^test-recognition-recovery-[a-f0-9-]{36}$/);
    await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe(`delete from metaontoos_ontology.${table} where workspace_id=$1`,[workspaceId]);await tx`delete from metaontoos_ontology.workspaces where id=${workspaceId}`;});
    await admin.end();
  }
});
