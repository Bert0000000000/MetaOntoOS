import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureLocalSources} from '../src/ontology/local-sources.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import type {RecognitionTask} from '../../frontend/packages/workbench/src/contracts/recognition.ts';

test('many objects citing one large table keep bounded frozen previews and retain every source identity',async()=>{
  const {files}=await parseRecognitionFiles([{name:'large.csv',base64:Buffer.from('编码\n'+'A'.repeat(24000)).toString('base64')}]);
  const at='2026-10-16T00:00:00Z',candidates=Array.from({length:50},(_,i)=>({id:'candidate-'+i,kind:'object' as const,definition:{id:'object-'+i,key:'object_'+i,name:'本体'+i,parentId:'',identifier:'编码',description:'',lifecycle:[],semanticRefs:[],properties:[]},evidence:[{fileId:files[0].id,sha256:files[0].sha256,location:{kind:'table' as const,sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:1},quote:'编码',kind:'direct' as const,explanation:''}],rationale:'',questions:[]}));
  const task:RecognitionTask={id:'task',revision:1,entry:'upload',createdAt:at,updatedAt:at,status:'ready',files,selections:[],runs:[],candidates,questions:[],targetModelRevision:0};
  const sources=captureLocalSources(task,candidates.map(candidate=>({candidateId:candidate.id,kind:'object',id:candidate.definition.id})),at);
  assert.equal(sources.length,50);assert.ok(sources.every(source=>source.files[0].sha256===files[0].sha256));
  assert.equal(sources[0].files[0].previewStatus,'saved');assert.equal(sources.at(-1)!.files[0].previewStatus,'unavailable');
  assert.ok(JSON.stringify(sources).length<300000,'an adoption receipt must not repeat the same large preview without a total budget');
});
