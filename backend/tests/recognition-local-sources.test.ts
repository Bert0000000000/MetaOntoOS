import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureLocalSources} from '../src/ontology/local-sources.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import type {RecognitionTask} from '../../frontend/packages/workbench/src/contracts/recognition.ts';
import {previewLocalData} from '../src/ontology/local-data-preview.ts';

test('local raw-file sampling skips formatted blank rows but retains zero and false beyond the old sample window',async()=>{
  const bytes=Buffer.from('编码,名称\n'+Array.from({length:23},()=>',').join('\n')+'\n0,false\nA,泵');
  const {files}=await parseRecognitionFiles([{name:'spaced.csv',base64:bytes.toString('base64')}],{nonEmptyPreview:true});
  assert.equal(files[0].tables[0].dataRowCount,2);
  assert.deepEqual(files[0].tables[0].rows,[{row:1,values:['编码','名称']},{row:25,values:['0','false']},{row:26,values:['A','泵']}]);
  const ordinary=await parseRecognitionFiles([{name:'spaced.csv',base64:bytes.toString('base64')}]);assert.equal(ordinary.files[0].tables[0].rows.length,20,'ordinary recognition must retain its original coordinate sample');
});

test('a frozen source with reserved blank rows is empty and never displays fabricated records',async()=>{
  const bytes=Buffer.from('编码,名称\n,\n,\n,'),file=(await parseRecognitionFiles([{name:'empty.csv',base64:bytes.toString('base64')}])).files[0];
  const localFile={taskId:'task',fileId:file.id,name:file.name,size:file.size,sha256:file.sha256,format:file.format,entry:'upload' as const,adoptedAt:'2026-10-16T00:00:00Z',available:true,previewStatus:'saved' as const,tables:file.tables,excerpts:[]};
  const information={revision:1,objectId:'object',objects:[{objectId:'object',objectName:'设备',propertyCount:0,origin:'file' as const,files:[localFile],storage:{table:'metaontoos_ontology.objects',objectKey:'equipment',status:'available' as const,definitionRecords:1,businessRecords:null,fields:[],columns:[]}}]};
  const result=await previewLocalData(information,[{taskId:'task',fileId:file.id,sha256:file.sha256,bytes}]);
  assert.equal(result.status,'empty');assert.equal(result.localData!.files[0].tables[0].rows.length,1);assert.equal(result.localData!.files[0].tables[0].dataRowCount,0);
});

test('an old frozen sample ending before actual records reparses its verified original instead of reporting empty',async()=>{
  const bytes=Buffer.from('编码,名称\n'+Array.from({length:23},()=>',').join('\n')+'\n0,false\nA,泵'),file=(await parseRecognitionFiles([{name:'spaced.csv',base64:bytes.toString('base64')}])).files[0];
  const {dataRowCount:_ignored,...oldTable}=file.tables[0];
  const localFile={taskId:'task',fileId:file.id,name:file.name,size:file.size,sha256:file.sha256,format:file.format,entry:'upload' as const,adoptedAt:'2026-10-16T00:00:00Z',available:true,previewStatus:'saved' as const,tables:[oldTable],excerpts:[]};
  const information={revision:1,objectId:'object',objects:[{objectId:'object',objectName:'设备',propertyCount:0,origin:'file' as const,files:[localFile],storage:{table:'metaontoos_ontology.objects',objectKey:'equipment',status:'available' as const,definitionRecords:1,businessRecords:null,fields:[],columns:[]}}]};
  const result=await previewLocalData(information,[{taskId:'task',fileId:file.id,sha256:file.sha256,bytes}]);
  assert.equal(result.localData!.files[0].retrieval,'original-attachment');assert.deepEqual(result.localData!.files[0].tables[0].rows[1],{row:25,values:['0','false']});
});

test('many objects citing one large table keep bounded frozen previews and retain every source identity',async()=>{
  const {files}=await parseRecognitionFiles([{name:'large.csv',base64:Buffer.from('编码\n'+'A'.repeat(24000)).toString('base64')}]);
  const at='2026-10-16T00:00:00Z',candidates=Array.from({length:50},(_,i)=>({id:'candidate-'+i,kind:'object' as const,definition:{id:'object-'+i,key:'object_'+i,name:'本体'+i,parentId:'',identifier:'编码',description:'',lifecycle:[],semanticRefs:[],properties:[]},evidence:[{fileId:files[0].id,sha256:files[0].sha256,location:{kind:'table' as const,sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:1},quote:'编码',kind:'direct' as const,explanation:''}],rationale:'',questions:[]}));
  const task:RecognitionTask={id:'task',revision:1,entry:'upload',createdAt:at,updatedAt:at,status:'ready',files,selections:[],runs:[],candidates,questions:[],targetModelRevision:0};
  const sources=captureLocalSources(task,candidates.map(candidate=>({candidateId:candidate.id,kind:'object',id:candidate.definition.id})),at);
  assert.equal(sources.length,50);assert.ok(sources.every(source=>source.files[0].sha256===files[0].sha256));
  assert.equal(sources[0].files[0].previewStatus,'saved');assert.equal(sources.at(-1)!.files[0].previewStatus,'unavailable');
  assert.ok(JSON.stringify(sources).length<300000,'an adoption receipt must not repeat the same large preview without a total budget');
});
