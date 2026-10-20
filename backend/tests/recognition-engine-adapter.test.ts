import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PgDialect} from 'drizzle-orm/pg-core';
import type {SQL} from 'drizzle-orm';
import {adaptEngineResult,validateDiscovery} from '../src/recognition/engine-adapter.ts';
import {emptyModel} from '../src/ontology/domain.ts';
import {validateRecognitionResult,adoptRecognitionCandidates} from '../src/recognition/domain.ts';
import {loadEngineInput,engineSheetId,engineCell} from '../src/recognition/engine-input.ts';
import {ensureFileBindings} from '../src/ontology/file-bindings.ts';
function fixture(){
 const file=(id:string)=>({id,name:id,sha256:id,size:1,format:'csv',parser:'test',status:'parsed',availableSheets:[],blocks:[],warnings:[],tables:[{sheet:'Rows',headerRow:1,columnStart:1,columnCount:2,rowCount:2,sampledRows:2,sampleLimit:20,columns:[{column:1,name:'Supplier Code'},{column:2,name:'Region'}],rows:[{row:1,values:['Supplier Code','Region']},{row:2,values:['A','CN']}]}]});
 const task:any={id:'task',revision:1,status:'ready',files:[file('a'),file('b')],candidates:[],questions:[],runs:[],selections:[]};
 const sources=[{sheet:'opaque-a',fileId:'a',originalSheet:'Rows'},{sheet:'opaque-b',fileId:'b',originalSheet:'Rows'}];
 const draft={classes:[{id:'supplier',name:'供应商',properties:[{id:'code',name:'供应商编码',dataType:'string'},{id:'region',name:'区域',dataType:'string'}],identity:['code','region'],identityStatus:'confirmed'}],relationships:[],mappings:[{classId:'supplier',sheet:'opaque-b',bindings:{code:'Supplier Code',region:'Region'}}]};
 const snapshot:any={model:emptyModel()},execution={provider:'test',model:'test',runId:'run'};
 return {task,sources,draft,snapshot,execution};
}
function storedEngineFixture(task:any,disabledDataset?:string){
 const datasets=new Map<string,any>(task.files.map((file:any)=>[file.dataSetId,{id:file.dataSetId,sha256:file.sha256,metadata:{tables:file.tables.map((table:any)=>({...table,
  scope:'original',rowCount:200,dataRowCount:2,sampledRows:1,sampleLimit:1,rows:table.rows.slice(0,1),
  columns:table.columns.map((column:any)=>({...column,nonEmpty:2,distinct:2,types:{string:2}}))})),blocks:[]}}]));
 const dialect=new PgDialect();
 return {execute:async(query:SQL)=>{
  const {sql:text,params}=dialect.sqlToQuery(query),dataset=params.find(value=>typeof value==='string'&&datasets.has(value));
  if(typeof dataset!=='string')throw new Error('Engine queries must identify a stored fixture dataset.');
  if(text.includes('from metaontoos_ontology.recognition_data_sets'))return [datasets.get(dataset)];
  if(text.includes('from metaontoos_data.asset_settings'))return dataset===disabledDataset?[{status:'disabled'}]:[];
  if(text.includes('from metaontoos_ontology.recognition_data_rows'))return [{row:2,values:['0001','2026-01-01']},{row:200,values:['0002','2026-02-01']}];
  throw new Error('Unexpected SQL in read-only engine fixture: '+text);
 }};
}
test('aliases retain exact second-file provenance and composite identity remains proposed',()=>{
 const f=fixture(),r=adaptEngineResult(f.task,f.snapshot,{draft:f.draft,quality:{valid:true}},f.sources,f.execution),c:any=r.candidates[0];
 assert.equal(c.evidence[0].fileId,'b');assert.equal(c.evidence[0].quote,'Supplier Code\tRegion');assert.equal(c.definition.discovery.mappings[0].bindings[0].sourceField,'Supplier Code');
 assert.equal(c.definition.discovery.identity.length,2);assert.equal(c.definition.discovery.identityStatus,'proposed');assert.equal(c.definition.discovery.accepted,false);
 validateRecognitionResult(f.task,r,f.snapshot.model);
 assert.deepEqual(adaptEngineResult(f.task,f.snapshot,{draft:f.draft},f.sources,f.execution).candidates.map(c=>c.id),r.candidates.map(c=>c.id));
});
test('rejects invented source fields, classes and stale property references after edits',()=>{
 const f=fixture();f.draft.mappings[0].bindings.code='Invented';assert.throws(()=>adaptEngineResult(f.task,f.snapshot,{draft:f.draft},f.sources,f.execution));
 const g=fixture(),r=adaptEngineResult(g.task,g.snapshot,{draft:g.draft},g.sources,g.execution);g.task.candidates=r.candidates;
 const edited:any=structuredClone(r.candidates[0].definition);edited.properties.splice(0,1);
 assert.throws(()=>adoptRecognitionCandidates(g.task,{requestId:'r',revision:1,modelRevision:0,selections:[{candidateId:r.candidates[0].id,definition:edited}]},g.snapshot.model));
 const bad:any=structuredClone(r.candidates[0]);bad.definition.discovery.identity=['missing'];assert.throws(()=>validateDiscovery(bad,g.task,[bad.definition]));
 const erased:any=structuredClone(r.candidates[0].definition);delete erased.discovery;
 assert.throws(()=>adoptRecognitionCandidates(g.task,{requestId:'r',revision:1,modelRevision:0,selections:[{candidateId:r.candidates[0].id,definition:erased}]},g.snapshot.model));
 const badRelationship:any={...g.draft,relationships:[{id:'r',name:'关联',source:'supplier',target:'supplier',joins:[{sourceProperty:'code',targetProperty:'invented'}]}]};
 assert.throws(()=>adaptEngineResult(g.task,g.snapshot,{draft:badRelationship},g.sources,g.execution));
});
test('classification inheritance never becomes organizational parent and unmapped concepts fail explicitly',()=>{
 const f=fixture();(f.draft.classes[0] as any).parentClassId='supplier';
 const r=adaptEngineResult(f.task,f.snapshot,{draft:f.draft},f.sources,f.execution);assert.equal(r.candidates[0].definition.parentId,'');assert.ok(r.questions.length);
 f.draft.mappings=[];assert.throws(()=>adaptEngineResult(f.task,f.snapshot,{draft:f.draft},f.sources,f.execution),(e:any)=>e.code==='ENGINE_UNMAPPED_CLASS');
});
test('loads persisted rows beyond preview, preserving original strings and separate same-name sheets',async()=>{
 const f=fixture();for(const file of f.task.files)file.dataSetId='dataset-'+file.id;
 const tx=storedEngineFixture(f.task);
 const prepared=await loadEngineInput(tx as never,'authorized-workspace',f.task,'instructions');
 assert.equal(prepared.input.rows.length,4);assert.equal(prepared.input.rows[1].row,200);assert.equal(prepared.input.rows[0].values['Supplier Code'],'0001');
 assert.notEqual(prepared.sources[0].sheet,prepared.sources[1].sheet);assert.equal(prepared.sources[1].sheet,engineSheetId('b','Rows'));
});
test('engine input refuses a disabled stored sheet instead of returning its persisted rows',async()=>{
 const f=fixture();for(const file of f.task.files)file.dataSetId='dataset-'+file.id;
 const tx=storedEngineFixture(f.task,'dataset-b');
 await assert.rejects(loadEngineInput(tx as never,'authorized-workspace',f.task,'instructions'),error=>(error as {code?:string;status?:number}).code==='ASSET_DISABLED'&&(error as {status?:number}).status===409);
});
test('adoption uses explicit alias mappings and leaves composite source identity unresolved',()=>{
 const f=fixture(),r=adaptEngineResult(f.task,f.snapshot,{draft:f.draft},f.sources,f.execution),model=emptyModel();model.working.objects.push(r.candidates[0].definition as any);
 const source:any=[{objectId:r.candidates[0].definition.id,files:[{fileId:'b',taskId:'task',sha256:'b',name:'b',adoptedAt:'2026-10-19',available:true,dataSetId:'b',tables:f.task.files[1].tables}]}];
 const next=ensureFileBindings(model,source);
 assert.equal(next.working.bindings.length,0);assert.deepEqual(next.working.objects[0].discovery,model.working.objects[0].discovery);assert.ok(Array.isArray(next.sources)&&next.sources.length);
 const single:any=structuredClone(model);single.working.objects[0].discovery.identity.splice(1,1);assert.equal(ensureFileBindings(single,source).working.bindings[0].sourceKey,'Supplier Code');
});
test('numeric profiles preserve identifiers, date strings, blanks and noncanonical numbers',()=>{
 const quantity={name:'数量',types:{number:4}};
 assert.equal(engineCell('12.5',quantity),12.5);assert.equal(engineCell('001',quantity),'001');assert.equal(engineCell('9007199254740992',quantity),'9007199254740992');
 assert.equal(engineCell('12.00',quantity),'12.00');assert.equal(engineCell('',quantity),null);assert.equal(engineCell('2026-01-01',{name:'日期',types:{date:1}}),'2026-01-01');
 assert.equal(engineCell('123',{name:'客户编码',types:{number:1}}),'123');assert.match(engineSheetId('a','采购明细'),/^采购明细__/);
});
test('actual-shaped core draft keeps abstract parents reviewable without direct bindings',()=>{
 const f=fixture(),draft:any={...f.draft,schemaVersion:2,name:'采购模型',notes:['身份组合需要业务确认。'],semantics:{context:'采购',questions:[{id:'q',question:'区域是否属于身份？'}],definitions:[{target:'class:supplier',definition:'供货方',confirmed:true}]}};
 draft.classes[0]={...draft.classes[0],description:'具有区域身份的供货方',parentClassId:'party',labelProperty:'code',accepted:false,included:true,evidence:[{kind:'source',sheet:'opaque-b',columns:['Supplier Code'],detail:'原始编码'}]};
 draft.classes.unshift({id:'party',name:'参与方',description:'上位概念',properties:[{id:'code',name:'参与方编码',dataType:'text'}],identity:['code'],labelProperty:'code',accepted:false,parentClassId:null});
 draft.relationships=[{id:'association',name:'供应关联',source:'supplier',target:'supplier',joins:[{sourceProperty:'code',targetProperty:'code'},{sourceProperty:'region',targetProperty:'region'}],cardinality:'N:1',reason:'示例业务关系'}];
 const r=adaptEngineResult(f.task,f.snapshot,{draft,quality:{structureErrors:0,dataErrors:0,identities:[{classId:'supplier',rows:100}],findings:[]}},f.sources,f.execution);
 validateRecognitionResult(f.task,r,f.snapshot.model);
 const parent:any=r.candidates[0],child:any=r.candidates[1];assert.deepEqual(parent.definition.discovery.mappings,[]);assert.ok(parent.evidence.every((e:any)=>e.kind==='inference'));assert.equal(child.definition.parentId,'');assert.equal(child.definition.description,'具有区域身份的供货方');assert.equal(child.definition.discovery.semantics[0].confirmed,false);
 assert.ok(r.questions.includes('身份组合需要业务确认。'));assert.ok(r.questions.includes('区域是否属于身份？'));assert.equal(parent.definition.discovery.quality.identities.length,0);
 const adopted=emptyModel();adopted.working.objects.push(parent.definition);assert.equal(ensureFileBindings(adopted,[{objectId:parent.definition.id,files:[{fileId:'b',taskId:'task',sha256:'b',name:'b',adoptedAt:'2026-10-19',available:true,dataSetId:'b',tables:f.task.files[1].tables}]}] as any).working.bindings.length,0);
 draft.classes[1].evidence[0].columns=['invented'];assert.throws(()=>adaptEngineResult(f.task,f.snapshot,{draft},f.sources,f.execution));
});
test('unresolved default cardinality remains empty while reason, group semantics and diagnostic summary survive',()=>{
 const f=fixture(),draft:any={...f.draft,relationships:[{id:'r',name:'关联',source:'supplier',target:'supplier',joins:[],cardinality:'N:N',cardinalityStatus:'unresolved',cardinalityReason:'缺少目标身份',targetSelection:'group'}]};
 const repair={kind:'relationship',item:'r',reason:'补齐目标组合身份连接',before:[],after:[{sourceProperty:'code',targetProperty:'code'},{sourceProperty:'region',targetProperty:'region'}]};
 const identityRepair={kind:'identity',item:'supplier',reason:'修正组合身份',before:['code'],after:['code','region']};
 const quality={fullDataRows:300,repairRounds:2,policyVersion:'excel-native-v1',unmappedSheets:['未映射表'],repairs:[repair,identityRepair,{kind:'identity',item:'other',reason:'其他对象',before:[],after:['id']}]};
 const result=adaptEngineResult(f.task,f.snapshot,{draft,quality},f.sources,f.execution),relation:any=result.candidates.find(c=>c.kind==='relation');
 validateRecognitionResult(f.task,result,f.snapshot.model);
 assert.equal(relation.definition.cardinality,'');assert.equal(relation.definition.discovery.cardinalityStatus,'unresolved');assert.equal(relation.definition.discovery.cardinalityReason,'缺少目标身份');assert.equal(relation.definition.discovery.targetSelection,'group');assert.equal(relation.definition.discovery.proposedCardinality,'N:N');
 assert.equal(relation.definition.discovery.quality.fullDataRows,300);assert.equal(relation.definition.discovery.quality.repairRounds,2);assert.equal(relation.definition.discovery.quality.policyVersion,'excel-native-v1');assert.deepEqual(relation.definition.discovery.quality.repairs,[repair]);
 assert.deepEqual((result.candidates.find(c=>c.kind==='object')!.definition.discovery as any).quality.repairs,[identityRepair]);
 assert.ok(relation.questions.some((q:string)=>q.includes('基数尚未确定')));
});

test('all batch notes survive the legacy thirty-note summary in one reviewable location',()=>{
 const f=fixture(),reviewNotes=Array.from({length:65},(_,i)=>'批次说明'+i);
 const result=adaptEngineResult(f.task,f.snapshot,{draft:f.draft,quality:{reviewNotes}},f.sources,f.execution);
 assert.deepEqual((result.candidates[0].definition.discovery as any).analysisNotes,reviewNotes);
});
