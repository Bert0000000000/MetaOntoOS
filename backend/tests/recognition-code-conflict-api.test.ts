import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import type {RecognitionTask,RecognitionAnalysisResult} from '../../frontend/packages/workbench/src/contracts/recognition.ts';
import {memoryObjectStore} from './helpers/memory-object-store.ts';
const config={...await readConfig(),legacyModeling:{mode:'writable' as const}},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));

test('duplicate-code candidates persist unchanged; unresolved selected conflicts roll back while select-one and edited-code adoption succeed',async()=>{
  for(const strategy of ['one','edited'] as const){
    const scope='test-recognition-code-'+randomUUID(),local={...config,workspaceId:scope},admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(local),ontology=new OntologyRepository(local),app=await createApp(local,{objectStore:memoryObjectStore().store}),server=app.getHttpAdapter().getInstance(),headers={authorization:`Bearer ${config.apiToken}`};
    const request=(method:'POST'|'GET',path:string,payload?:any)=>server.inject({method,url:'/api/ontology/recognition/tasks'+path,payload,headers});
    try{
      await shared.load();let task=(await request('POST','',{entry:'upload',files:[{name:'a.csv',base64:Buffer.from('设备,编码\n泵,A').toString('base64')}]})).json<RecognitionTask>();
      const evidence={fileId:task.files[0].id,sha256:task.files[0].sha256,location:{kind:'table' as const,sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:2},quote:'设备\t编码',kind:'inference' as const,explanation:'不同对象采用了相同建议编码，等待用户审核。'};
      const result:RecognitionAnalysisResult={candidates:['one','two'].map(id=>({id:'candidate-'+id,kind:'object' as const,definition:{id,key:'equipment',name:'设备'+id,parentId:'',identifier:'待确认',description:'文件推断',lifecycle:['active'],semanticRefs:[],properties:[]},evidence:[evidence],rationale:'需要人工审核编码',questions:[]})),questions:[],execution:{provider:'reported-test',model:'reported-test',runId:randomUUID()}};
      const submitted=await request('POST',`/${task.id}/candidates`,{revision:task.revision,result});assert.equal(submitted.statusCode,200,submitted.body);task=submitted.json();assert.equal(task.status,'ready');assert.deepEqual(task.candidates.map(candidate=>candidate.definition.key),['equipment','equipment']);
      assert.deepEqual((await request('GET',`/${task.id}`)).json().candidates,result.candidates);
      const before=await ontology.load(),historyBefore=await admin`select revision,snapshot from metaontoos_ontology.model_history where workspace_id=${scope} order by revision`,input={requestId:randomUUID(),revision:task.revision,modelRevision:before.revision,selections:task.candidates.map(candidate=>({candidateId:candidate.id}))};
      const unresolved=await request('POST',`/${task.id}/adopt`,input);assert.equal(unresolved.statusCode,409);assert.equal(unresolved.json().code,'CANDIDATE_CONFLICT');assert.deepEqual(await ontology.load(),before);
      assert.deepEqual(await admin`select revision,snapshot from metaontoos_ontology.model_history where workspace_id=${scope} order by revision`,historyBefore);assert.equal((await admin`select request_id from metaontoos_ontology.recognition_adoptions where workspace_id=${scope}`).length,0);
      assert.deepEqual((await request('GET',`/${task.id}`)).json().candidates,result.candidates);
      const selections=strategy==='one'?[{candidateId:'candidate-one'}]:task.candidates.map(candidate=>({candidateId:candidate.id,definition:{...candidate.definition,key:'equipment-'+candidate.definition.id}}));
      const adopted=await request('POST',`/${task.id}/adopt`,{...input,selections});assert.equal(adopted.statusCode,200,adopted.body);
      assert.deepEqual((await ontology.load()).model.working.objects.map(object=>[object.id,object.key]),strategy==='one'?[['one','equipment']]:[['one','equipment-one'],['two','equipment-two']]);
    }finally{
      await app.close();await ontology.close();await shared.close();await admin.begin(async tx=>{for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe(`delete from metaontoos_ontology.${table} where workspace_id=$1`,[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;for(const table of ['history','secrets'])await tx.unsafe(`delete from metaontoos_shared.${table} where workspace_id=$1`,[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});await admin.end();
    }
  }
});
