import {test} from 'node:test';
import assert from 'node:assert/strict';
import {captureLocalSources} from '../src/ontology/local-sources.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import type {RecognitionTask} from '../../frontend/packages/workbench/src/contracts/recognition.ts';
import {previewLocalData,validateLocalPreviewRequest} from '../src/ontology/local-data-preview.ts';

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

async function pagedSource(content='编码,名称\n,\n0,false\nA,甲\n,\nB,乙\nC,丙\nD,丁'){
  const bytes=Buffer.from(content);
  const file=(await parseRecognitionFiles([{name:'paged.csv',base64:bytes.toString('base64')}])).files[0];
  const source={taskId:'task',fileId:file.id,name:file.name,size:file.size,sha256:file.sha256,format:file.format,entry:'upload' as const,adoptedAt:'2026-10-16T00:00:00Z',available:true,previewStatus:'saved' as const,tables:file.tables,excerpts:[],tableSheets:['CSV'],textBlockIds:[]};
  return {target:{taskId:'task',fileId:file.id,sheet:'CSV'},originals:[{taskId:'task',fileId:file.id,sha256:file.sha256,bytes}],information:{revision:1,objectId:'object',objects:[{objectId:'object',objectName:'设备',propertyCount:0,origin:'file' as const,files:[source],storage:{table:'metaontoos_ontology.objects',objectKey:'equipment',status:'available' as const,definitionRecords:1,businessRecords:null,fields:[],columns:[]}}]}};
}

test('local paging reads disjoint real records through the last page and preserves sparse original row numbers',async()=>{
  const {information,originals,target}=await pagedSource(),before=structuredClone(information),pages=[];
  for(const page of [1,2,3]){
    const result=await previewLocalData(information,originals,undefined,{page,pageSize:2,target});
    const file=result.localData!.files[0],table=file.tables[0];
    assert.equal(file.retrieval,'original-attachment');
    assert.deepEqual(table.pagination,{page,pageSize:2,totalRows:5,totalPages:3,scope:'original'});
    pages.push(table.rows.filter(row=>row.row!==table.headerRow));
  }
  assert.deepEqual(pages,[[{row:3,values:['0','false']},{row:4,values:['A','甲']}],[{row:6,values:['B','乙']},{row:7,values:['C','丙']}],[{row:8,values:['D','丁']}]]);
  assert.deepEqual(information,before,'paging must not rewrite the adopted evidence');
});

test('a twenty-record page is not truncated by the recognition sample budget and page-size changes start at the requested position',async()=>{
  const fixture=await pagedSource('编码\n'+Array.from({length:135},(_,index)=>'M'+(index+1)).join('\n'));
  for(const [page,pageSize,first,last,totalPages] of [[1,20,'M1','M20',7],[2,20,'M21','M40',7],[7,20,'M121','M135',7],[1,50,'M1','M50',3]]){
    const result=await previewLocalData(fixture.information,fixture.originals,undefined,{page:page as number,pageSize:pageSize as number,target:fixture.target});
    const table=result.localData!.files[0].tables[0],rows=table.rows.filter(row=>row.row!==table.headerRow);
    assert.equal(rows[0].values[0],first);assert.equal(rows.at(-1)!.values[0],last);assert.equal(table.pagination!.totalRows,135);assert.equal(table.pagination!.totalPages,totalPages);
  }
});

test('paged originals honor immutable adopted header and column selections while old ambiguous ranges expose only saved samples',async()=>{
  const fixture=await pagedSource('标题,\n,\n编码,名称\n无关,排除\nA,甲\nB,乙\nC,丙\nD,排除');
  const selection={sheet:'CSV',headerRow:3,rowStart:5,rowEnd:7,columnStart:2,columnEnd:2};
  const parsed=(await parseRecognitionFiles([{name:'paged.csv',base64:fixture.originals[0].bytes.toString('base64')}],{selections:[selection]})).files[0];
  const source=fixture.information.objects[0].files[0];source.tables=parsed.tables;
  Object.assign(source,{tableSelections:[selection]});
  const read=()=>previewLocalData(fixture.information,fixture.originals,undefined,{page:2,pageSize:2,target:fixture.target});
  const table=(await read()).localData!.files[0].tables[0];
  assert.equal(table.headerRow,3);assert.equal(table.columnStart,2);assert.deepEqual(table.rows,[{row:3,values:['','名称']},{row:7,values:['','丙']}]);assert.equal(table.pagination!.scope,'original');
  delete (source as any).tableSelections;
  const historical=(await read()).localData!.files[0].tables[0];
  assert.equal(historical.pagination!.scope,'saved-sample');assert.equal(historical.pagination!.totalRows,3);assert.deepEqual(historical.rows[1],{row:7,values:['','丙']});
});

test('local paging rejects invalid bounds, unknown targets and pages beyond the last record instead of repeating page one',async()=>{
  for(const pagination of [{page:0,pageSize:20},{page:1.5,pageSize:20},{page:1,pageSize:101},{page:1,pageSize:0},{page:1,pageSize:20,target:{taskId:'task',fileId:'file'}},{page:1,pageSize:20,unexpected:true}])assert.throws(()=>validateLocalPreviewRequest({objectId:'object',mode:'local',pagination} as any));
  assert.doesNotThrow(()=>validateLocalPreviewRequest({objectId:'object',mode:'local',pagination:{page:1,pageSize:20}}));
  const {information,originals,target}=await pagedSource();
  for(const changed of [{...target,fileId:'foreign'},{...target,taskId:'foreign'},{...target,sheet:'unrelated'}])await assert.rejects(previewLocalData(information,originals,undefined,{page:1,pageSize:2,target:changed}));
  await assert.rejects(previewLocalData(information,originals,undefined,{page:4,pageSize:2,target}),/页码/);
});
