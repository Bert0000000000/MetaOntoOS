import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyModel} from '../src/ontology/domain.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import {adoptRecognitionCandidates} from '../src/recognition/domain.ts';
import {recognitionDraft} from '../src/recognition/workflow.ts';
import {ensureRegisteredFileSources,ensureFileBindings} from '../src/ontology/file-bindings.ts';
import {captureLocalSources,localSourceInformation} from '../src/ontology/local-sources.ts';

export async function linkFixture(){
 const {files}=await parseRecognitionFiles([{name:'orders.csv',base64:Buffer.from('id,amount,status\n001,120000.10,unpaid\n002,80000,unpaid\n003,150000,paid\n004,100000,unpaid\n005,100001,unpaid').toString('base64')}]);
 const file=files[0];file.dataSetId='a'.repeat(64);
 const property=(id:string,type='string',origin='source')=>({id,key:id,name:id,type,origin,required:true,description:''});
 const target={id:'orders',key:'order',name:'订单',parentId:'',identifier:'已有订单号',description:'keep',lifecycle:['active'],semanticRefs:[],properties:[property('order-id'),property('amount','number'),property('status'),property('review-status','string','platform')],custom:{keep:true}};
 const candidate={id:'candidate',kind:'object',definition:{...structuredClone(target),id:'proposed',properties:target.properties.slice(0,3).map(p=>({...p,id:'candidate-'+p.id})),discovery:{version:1,engine:'reverse-ontology',accepted:false,identity:['candidate-order-id'],identityStatus:'proposed',mappings:[{fileId:file.id,sheet:'CSV',bindings:target.properties.slice(0,3).map((p,i)=>({propertyId:'candidate-'+p.id,sourceField:['id','amount','status'][i]}))}]}},evidence:[{fileId:file.id,sha256:file.sha256,location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:3},quote:'id\tamount\tstatus',kind:'inference',explanation:'header'}],rationale:'review',questions:[]};
 const task:any={id:'task',revision:3,status:'ready',entry:'upload',createdAt:'now',updatedAt:'now',files,selections:[],candidates:[candidate],questions:[],runs:[{id:'run',status:'succeeded'}],targetModelRevision:1};
 const base=emptyModel();base.working.objects=[target];base.releases=[{version:'old',snapshot:structuredClone(base.working)}];
 const model=ensureRegisteredFileSources(base,[{taskId:task.id,fileId:file.id,name:file.name,dataSetId:file.dataSetId,sha256:file.sha256,registeredAt:'now',tables:[{sheet:'CSV',fields:['id','amount','status'],range:{sheet:'CSV',headerRow:1,rowStart:2,rowEnd:6,columnStart:1,columnEnd:3}}]}]);
 const selection:any={candidateId:candidate.id,mode:'link-existing',targetObjectId:target.id,sources:[{fileId:file.id,sheet:'CSV',sourceKey:'id',mappings:target.properties.slice(0,3).map((p,i)=>({candidatePropertyId:'candidate-'+p.id,targetPropertyId:p.id,sourceField:['id','amount','status'][i]}))}]};
 const input:any={requestId:'link',revision:task.revision,modelRevision:1,selections:[selection]};
 return {task,model,input,selection,target};
}
test('explicit linkage keeps target deeply intact, original provenance and releases while creating only a source binding',async()=>{
 const {task,model,input,target}=await linkFixture(),before=structuredClone(task);
 const result=adoptRecognitionCandidates(task,input,model);
 assert.deepEqual(result.model.working.objects,[target]);assert.deepEqual(result.model.releases,model.releases);assert.deepEqual(task,before);
 assert.equal(result.model.working.bindings.length,1);
 assert.deepEqual(result.model.working.bindings[0].mappings,[{propertyId:'order-id',sourceField:'id'},{propertyId:'amount',sourceField:'amount'},{propertyId:'status',sourceField:'status'}]);
 assert.equal(result.adopted[0].id,target.id);assert.equal(result.adopted[0].mode,'link-existing');
 assert.deepEqual(adoptRecognitionCandidates(task,input,result.model).model,result.model);
});
test('link intent is durable and immutable confirmation includes exact target/mapping and model CAS',async()=>{
 const {task,model,selection}=await linkFixture();
 const {candidateId,...decision}=selection,review={resultGeneration:'run',edits:{candidate:task.candidates[0].definition},selected:['candidate'],decisions:{candidate:decision}};
 const draft:any={revision:3,step:3,instructions:'',review};
 assert.deepEqual(recognitionDraft(task,draft,model,1).review,review);
 const confirmed=recognitionDraft(task,{...draft,step:4,modelRevision:1},model,1);
 assert.deepEqual(confirmed.confirmation!.selections,[selection]);
 assert.throws(()=>recognitionDraft(task,{...draft,step:4,modelRevision:0},model,1));
});
test('link rejects missing registration, implicit edits, unsupported conversion, invalid origins and conflicting mappings',async()=>{
 const {task,model,input}=await linkFixture();
 for(const mutate of [
  (s:any)=>{s.targetObjectId='missing';},
  (s:any)=>{s.definition=task.candidates[0].definition;},
  (s:any)=>{s.sources[0].mappings[0].targetPropertyId='review-status';},
  (s:any)=>{s.sources[0].mappings[0].targetPropertyId='amount';},
  (s:any)=>{s.sources[0].mappings[0].sourceField='status';},
  (s:any)=>{s.sources[0].mappings.push(s.sources[0].mappings[0]);},
  (s:any)=>{s.sources[0].sourceKey='missing';},
  (s:any)=>{s.sources[0].mappings.splice(1,1);},
  (s:any)=>{s.sources.push(structuredClone(s.sources[0]));},
 ]){const bad=structuredClone(input);mutate(bad.selections[0]);assert.throws(()=>adoptRecognitionCandidates(task,bad,model));}
 assert.throws(()=>adoptRecognitionCandidates(task,input,{...model,sources:[]}),(e:any)=>e.code==='SOURCE_REGISTRATION_REQUIRED');
 const linked=adoptRecognitionCandidates(task,input,model).model;(linked.working.bindings[0] as any).sourceKey='status';
 assert.throws(()=>adoptRecognitionCandidates(task,input,linked),(e:any)=>e.code==='LINK_BINDING_CONFLICT');
 const mixed=structuredClone(input);mixed.selections.push({...input.selections[0],candidateId:'another'});
 task.candidates.push({...structuredClone(task.candidates[0]),id:'another'});
 assert.equal(adoptRecognitionCandidates(task,mixed,model).model.working.bindings.length,1);
});
test('mixed create/link keeps explicit creates and rejects dependencies on linked candidate IDs',async()=>{
 const {task,model,input}=await linkFixture(),create=structuredClone(task.candidates[0]);
 create.id='create-candidate';create.definition.id='new-object';create.definition.key='new-key';delete create.definition.discovery;
 task.candidates.push(create);
 const mixed={...input,selections:[...input.selections,{candidateId:create.id}]};
 assert.deepEqual(adoptRecognitionCandidates(task,mixed,model).model.working.objects.map(o=>o.id),['orders','new-object']);
 const relation={id:'relation-candidate',kind:'relation',definition:{id:'relation',key:'relation',name:'dependent',from:'proposed',to:'orders'},evidence:task.candidates[0].evidence,rationale:'dependency',questions:[]};
 task.candidates.push(relation);
 assert.throws(()=>adoptRecognitionCandidates(task,{...input,selections:[...input.selections,{candidateId:relation.id}]},model),(e:any)=>e.code==='LINK_DEPENDENCY_REVIEW');
 const changed=structuredClone(task);changed.candidates[0].definition.discovery.mappings[0].bindings[0].sourceField='invented';
 assert.throws(()=>adoptRecognitionCandidates(changed,input,model),(e:any)=>e.code==='ENGINE_RESULT_INVALID');
});
test('new linkage receipt freezes only reviewed sheets; repair never expands to other original evidence',async()=>{
 const {task,model,input}=await linkFixture(),file=task.files[0];
 file.tables.push({...structuredClone(file.tables[0]),sheet:'Unselected'});
 task.candidates[0].evidence.push({...structuredClone(task.candidates[0].evidence[0]),location:{...task.candidates[0].evidence[0].location,sheet:'Unselected'}});
 task.selections=['CSV','Unselected'].map(sheet=>({fileId:file.id,sheet,headerRow:1,rowStart:2,rowEnd:6,columnStart:1,columnEnd:3}));
 const before=structuredClone(task),linked=adoptRecognitionCandidates(task,input,model);
 const captured=captureLocalSources(task,linked.adopted,'now',input.selections);
 assert.deepEqual(captured[0].files[0].tableSheets,['CSV']);assert.deepEqual(captured[0].files[0].tables.map(t=>t.sheet),['CSV']);assert.equal(captured[0].files[0].tableSelections!.length,1);assert.deepEqual(task,before);
 assert.deepEqual(ensureFileBindings(linked.model,captured),linked.model);
 const removed=structuredClone(linked.model);removed.working.bindings=[];
 assert.throws(()=>ensureFileBindings(removed,captured),(e:any)=>e.code==='EXPLICIT_BINDING_REVIEW_REQUIRED');
});
test('reprepared task selects its current registered dataset rather than an older range sharing file provenance',async()=>{
 const {task,model,input}=await linkFixture(),old=structuredClone((model.sources as any[])[0]);old.id='old-range';old.assetRef.dataSetId='b'.repeat(64);old.entities[0].assetRef.dataSetId='b'.repeat(64);
 (model.sources as any[]).unshift(old);
 const linked=adoptRecognitionCandidates(task,input,model);
 assert.equal((linked.model.working.bindings[0].assetRef as any).dataSetId,task.files[0].dataSetId);
});
test('explicit evidence aggregation retains incompatible dataset/range scopes without rewriting history',async()=>{
 const {task,model,input}=await linkFixture(),linked=adoptRecognitionCandidates(task,input,model);
 task.selections=[{fileId:task.files[0].id,sheet:'CSV',headerRow:1,rowStart:2,rowEnd:6,columnStart:1,columnEnd:3}];
 const captured=captureLocalSources(task,linked.adopted,'now',input.selections);
 for(const changeDataset of [false,true]){
  const other=structuredClone(captured[0]);other.files[0].tableSelections![0].rowStart=3;if(changeDataset)other.files[0].dataSetId='b'.repeat(64);
  const adoptions:any=[{task:null,result:{adopted:linked.adopted,localSources:[captured[0],other],snapshot:{updatedAt:'now'}}}],before=structuredClone(adoptions);
  const result=localSourceInformation({model:linked.model,revision:1} as any,adoptions,[],[],{objects:model.working.objects,columns:[]});
  assert.equal(result.objects[0].files.length,2);assert.deepEqual(result.objects[0].files.map(f=>f.tableSelections![0].rowStart),[2,3]);assert.deepEqual(adoptions,before);
 }
});
