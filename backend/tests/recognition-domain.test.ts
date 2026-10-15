import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyModel} from '../src/ontology/domain.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import {validateRecognitionResult,adoptRecognitionCandidates} from '../src/recognition/domain.ts';
import type {RecognitionTask,RecognitionAnalysisResult} from '../../frontend/packages/workbench/src/contracts/recognition.ts';
const object=(id:string,key=id)=>({id,key,name:'设备',parentId:'',description:'来自文件',identifier:'统一标识',lifecycle:['active'],semanticRefs:[],properties:[{id:'code',key:'code',name:'编码',type:'string',origin:'source',required:false,description:'等待业务确认'}]});
async function fixture(){const {files}=await parseRecognitionFiles([{name:'a.csv',base64:Buffer.from('设备,编码\n泵,A').toString('base64')}]);
  const task:RecognitionTask={id:'task',revision:0,entry:'upload',createdAt:'2026-10-15',updatedAt:'2026-10-15',status:'parsed',files,selections:[],runs:[],candidates:[],questions:[],targetModelRevision:0};
  const evidence={fileId:files[0].id,sha256:files[0].sha256,location:{kind:'table' as const,sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:2},quote:'设备\t编码',kind:'inference' as const,explanation:'表头提示设备对象，需确认业务唯一性。'};
  const result:RecognitionAnalysisResult={candidates:[{id:'candidate',kind:'object',definition:object('equipment'),evidence:[evidence],rationale:'业务推断',questions:['编码是否唯一？']}],questions:[],execution:{provider:'test-injected',model:'controlled-test',runId:'run'}};
  return {task,result};}
test('validates exact file hash, visible source range and verbatim quote; never trusts invented evidence',async()=>{
  const {task,result}=await fixture();assert.equal(validateRecognitionResult(task,result,emptyModel()).candidates[0].id,'candidate');
  for(const patch of [{sha256:'0'.repeat(64)},{fileId:'other'},{quote:'不在原文'},{location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1000,columnStart:1,columnEnd:2}},{location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:1.5}}]){
    const copy=structuredClone(result);Object.assign(copy.candidates[0].evidence[0],patch);assert.throws(()=>validateRecognitionResult(task,copy,emptyModel()),(e:any)=>e.code==='INVALID_EVIDENCE');
  }
  const invalid=structuredClone(result);invalid.candidates[0].definition.properties=[{id:'bad'}] as any;assert.throws(()=>validateRecognitionResult(task,invalid,emptyModel()));
  assert.throws(()=>validateRecognitionResult(task,{...result,execution:{model:'invented'}} as any,emptyModel()));
});
test('text evidence offsets must identify exact extracted text; quote cannot cite neighboring text',async()=>{
  const {task,result}=await fixture();task.files[0].tables=[];task.files[0].blocks=[{id:'paragraph-1',label:'段落1',text:'客户负责设备'}];
  result.candidates[0].evidence[0].location={kind:'text',blockId:'paragraph-1',start:4,end:6};result.candidates[0].evidence[0].quote='设备';validateRecognitionResult(task,result,emptyModel());
  result.candidates[0].evidence[0].location={kind:'text',blockId:'paragraph-1',start:0,end:2};assert.throws(()=>validateRecognitionResult(task,result,emptyModel()),(e:any)=>e.code==='INVALID_EVIDENCE');
});
test('selective adoption preserves all unrelated content/history, supports edits and rejects collisions/references atomically',async()=>{
  const {task,result}=await fixture();task.candidates=result.candidates;task.status='ready';
  const model=emptyModel();model.custom={nested:'keep'};model.working.custom=['keep'];model.semantics.extra='keep';model.working.objects.push(object('existing'));model.releases=[{version:'1',snapshot:structuredClone(model.working),custom:'immutable'}];
  const input={requestId:'request',revision:0,modelRevision:0,selections:[{candidateId:'candidate',definition:{...object('equipment'),name:'维护设备'}}]};
  const resultModel=adoptRecognitionCandidates(task,input,model).model;assert.equal(resultModel.working.objects[1].name,'维护设备');assert.deepEqual(resultModel.releases,model.releases);assert.deepEqual(resultModel.custom,model.custom);assert.deepEqual(model.working.objects.map(o=>o.id),['existing']);
  for(const definition of [object('existing'),object('new','existing'),{...object('equipment'),parentId:'missing'}])assert.throws(()=>adoptRecognitionCandidates(task,{...input,selections:[{candidateId:'candidate',definition}]},model));
  assert.throws(()=>adoptRecognitionCandidates(task,{...input,selections:[{candidateId:'missing'}]},model));
  assert.throws(()=>adoptRecognitionCandidates(task,{...input,selections:[{candidateId:'candidate'},{candidateId:'candidate'}]},model));
});
test('existing business-code conflicts remain reviewable, while duplicate definition IDs and invalid match claims are rejected',async()=>{
  const {task,result}=await fixture(),model=emptyModel();model.working.objects.push(object('existing','equipment'));
  result.candidates[0].existingMatchId='existing';assert.equal(validateRecognitionResult(task,result,model).candidates[0].definition.key,'equipment');
  task.candidates=result.candidates;task.status='ready';
  const input={requestId:'review',revision:0,modelRevision:0,selections:[{candidateId:'candidate'}]};assert.throws(()=>adoptRecognitionCandidates(task,input,model),(e:any)=>e.code==='CANDIDATE_CONFLICT');
  const adopted=adoptRecognitionCandidates(task,{...input,selections:[{candidateId:'candidate',definition:{...object('equipment'),key:'maintenanceEquipment'}}]},model);assert.equal(adopted.model.working.objects[1].key,'maintenanceEquipment');assert.deepEqual(adopted.model.working.objects[0],model.working.objects[0]);
  result.candidates[0].definition.id='existing';assert.throws(()=>validateRecognitionResult(task,result,model));
  result.candidates[0].definition.id='equipment';result.candidates[0].existingMatchId='invented';assert.throws(()=>validateRecognitionResult(task,result,model));
});
test('same-code candidates with distinct IDs remain editable and references still resolve only by ID',async()=>{
  const {task,result}=await fixture(),model=emptyModel(),first={...structuredClone(result.candidates[0]),kind:'object' as const,id:'first',definition:object('one','equipment')},second={...structuredClone(result.candidates[0]),kind:'object' as const,id:'second',definition:{...object('two','equipment'),parentId:'one'}};
  result.candidates=[first,second];assert.deepEqual(validateRecognitionResult(task,result,model).candidates.map(candidate=>candidate.definition.key),['equipment','equipment']);assert.equal(first.definition.key,'equipment');assert.equal(second.definition.key,'equipment');
  task.candidates=result.candidates;task.status='ready';const input={requestId:'duplicate-code',revision:0,modelRevision:0,selections:[{candidateId:'first'},{candidateId:'second'}]};
  assert.throws(()=>adoptRecognitionCandidates(task,input,model),(error:any)=>error.code==='CANDIDATE_CONFLICT');assert.equal(model.working.objects.length,0);
  assert.deepEqual(adoptRecognitionCandidates(task,{...input,selections:[{candidateId:'first'}]},model).model.working.objects.map(object=>[object.id,object.key]),[['one','equipment']]);
  const edited=adoptRecognitionCandidates(task,{...input,selections:[{candidateId:'first',definition:{...first.definition,key:'equipment-one'}},{candidateId:'second',definition:{...second.definition,key:'equipment-two'}}]},model).model;
  assert.deepEqual(edited.working.objects.map(object=>[object.id,object.key,object.parentId]),[['one','equipment-one',''],['two','equipment-two','one']]);
  const duplicateCandidate=structuredClone(result);duplicateCandidate.candidates[1].id='first';assert.throws(()=>validateRecognitionResult(task,duplicateCandidate,model));
  const duplicateDefinition=structuredClone(result);duplicateDefinition.candidates[1].definition.id='one';assert.throws(()=>validateRecognitionResult(task,duplicateDefinition,model),(error:any)=>error.code==='INVALID_CANDIDATE');
  const invalidReference=structuredClone(result);invalidReference.candidates[1].definition.parentId='invented';assert.throws(()=>validateRecognitionResult(task,invalidReference,model));
});
