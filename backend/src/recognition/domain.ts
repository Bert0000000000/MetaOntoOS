import {DomainError,validateTransition,type OntologyModel} from '../ontology/domain.ts';
import {assertNoNewDeprecatedReferences} from '../../../frontend/packages/workbench/src/services/modeling-helpers.ts';
import {DRAFT_SEMANTIC_VERSION,resolveSemanticDefinition} from '../../../frontend/packages/workbench/src/services/object-publication.ts';
import {digest} from '../shared/identity.ts';
import {validateDiscovery} from './engine-adapter.ts';
import {linkExisting} from './link-existing.ts';
import type {RecognitionAdoptionResult} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import type {RecognitionAnalysisResult,RecognitionTask,RecognitionCandidate,RecognitionEvidence,RecognitionAdoptionInput,RecognitionFile,RecognitionSelection} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';

export function record(value:unknown,label='请求'):asserts value is Record<string,any>{if(!value||typeof value!=='object'||Array.isArray(value))throw new DomainError(`${label}格式无效。`);}
export function keys(value:unknown,allowed:string[]):asserts value is Record<string,any>{record(value);if(Object.keys(value).some(key=>!allowed.includes(key)))throw new DomainError('请求含有不支持的字段。');}
export function text(value:unknown,max=4000):asserts value is string{if(typeof value!=='string'||!value.trim()||value.length>max)throw new DomainError('文字为空或超出允许长度。');}
function stringList(value:unknown,max=50){if(!Array.isArray(value)||value.length>max)throw new DomainError('列表格式无效或超限。');for(const item of value)text(item);}
export function fingerprint(value:unknown):string{return digest(value);}
/** Full-range table selection used when an upload has not been narrowed yet. */
export function defaultRecognitionSelections(files:RecognitionFile[]):RecognitionSelection[]{
  return files.filter(file=>file.status==='parsed').flatMap(file=>file.availableSheets.flatMap(sheet=>{
    const table=file.tables.find(table=>table.sheet===sheet.sheet),headerRow=table?.headerRow??sheet.firstRow;
    if(headerRow>=sheet.lastRow)return [];
    return [{fileId:file.id,sheet:sheet.sheet,headerRow,rowStart:headerRow+1,rowEnd:sheet.lastRow,columnStart:1,columnEnd:sheet.columns}];
  }));
}
function evidence(task:RecognitionTask,input:unknown):void{
  const invalid=():never=>{throw new DomainError('来源依据不属于已解析的文件版本、预览范围或原文。',422,'INVALID_EVIDENCE');};
  try{
    keys(input,['fileId','sha256','location','quote','kind','explanation']);const e=input as unknown as RecognitionEvidence;
    const file=task.files.find(file=>file.id===e.fileId&&file.sha256===e.sha256&&file.status==='parsed');if(!file)invalid();
    text(e.quote,10000);text(e.explanation);if(!['direct','statistic','inference'].includes(e.kind))invalid();
    record(e.location);const l=e.location;
    if(l.kind==='table'){
      keys(l,['kind','sheet','rowStart','rowEnd','columnStart','columnEnd']);
      if(![l.rowStart,l.rowEnd,l.columnStart,l.columnEnd].every(Number.isSafeInteger)||l.rowStart<1||l.columnStart<1||l.rowEnd<l.rowStart||l.columnEnd<l.columnStart)invalid();
      const table=file!.tables.find(t=>t.sheet===l.sheet);if(!table||l.columnStart<table.columnStart||l.columnEnd>table.columnStart+table.columnCount-1||l.rowEnd-l.rowStart>=table.sampleLimit)invalid();
      const rows=table!.rows.filter(row=>row.row>=l.rowStart&&row.row<=l.rowEnd);if(rows.length!==l.rowEnd-l.rowStart+1)invalid();
      const actual=rows.map(row=>Array.from({length:l.columnEnd-l.columnStart+1},(_,i)=>row.values[l.columnStart+i-1]??'').join('\t')).join('\n');
      if(e.quote!==actual)invalid();
    }else if(l.kind==='text'){
      keys(l,['kind','blockId','start','end']);const block=file!.blocks.find(block=>block.id===l.blockId);
      if(!block||!Number.isSafeInteger(l.start)||!Number.isSafeInteger(l.end)||l.start<0||l.end<=l.start||l.end>block.text.length||block.text.slice(l.start,l.end)!==e.quote)invalid();
    }else invalid();
  }catch{invalid();}
}
function definition(candidate:RecognitionCandidate):void{
  // Shape failures are candidate-content problems the review UI can fix, so they keep one stable
  // command-level code (INVALID_CANDIDATE) instead of the generic DomainError VALIDATION default,
  // which the kernel adoption executor cannot map to a stable rejection.
  try{
    record(candidate.definition);const d=candidate.definition;text(d.id,100);text(d.name,200);text(d.key,100);
    if(d.id!==d.id.trim()||d.key!==d.key.trim())throw new DomainError('候选标识或编码不能包含首尾空白。');
    if(candidate.kind==='object'){
      if(!Array.isArray(candidate.definition.properties)||candidate.definition.properties.length>100)throw new DomainError('属性数量超限或格式无效。');
    }else if(candidate.kind==='relation'){text(candidate.definition.from,100);text(candidate.definition.to,100);}
    else if(candidate.kind==='semantic'){
      const s=candidate.definition;for(const k of ['definition','scope','changeNote'] as const)text(s[k]);
      if(!['concept','term','unit','enum','time','metric'].includes(s.kind))throw new DomainError('语义类型无效。');record(s.settings);
      if(s.synonyms!==undefined)stringList(s.synonyms);
    }else throw new DomainError('候选类型无效。');
  }catch(error){
    if(error instanceof DomainError&&error.code!=='VALIDATION')throw error;
    if(error instanceof DomainError)throw new DomainError(error.message,error.status,'INVALID_CANDIDATE');
    throw new DomainError('候选定义形状无效，请重新分析。',422,'INVALID_CANDIDATE');
  }
}
/**
 * Planner-level referential integrity for candidate batches (analysis review and adoption share it).
 *
 * The generic `validateTransition` path reports these as VALIDATION, which the kernel adoption
 * executor cannot surface as a stable rejection. Both classes are candidate-content problems found
 * before any model write:
 * - a relation candidate must name two endpoints that exist now or are created by the same batch;
 * - a metric semantic candidate must pin every `settings.inputConcepts` entry to a fixed semantic
 *   version or to a semantic draft that exists now / is created by the same batch.
 */
function candidateIntegrity(candidates:RecognitionCandidate[],model:OntologyModel):void{
  const invalid=(message:string):never=>{throw new DomainError(message,422,'INVALID_CANDIDATE');};
  const objectIds=new Set<string>([...model.working.objects.map(item=>String((item as {id:unknown}).id)),...candidates.filter(candidate=>candidate.kind==='object').map(candidate=>String(candidate.definition.id))]);
  const batchSemantics=new Set(candidates.filter(candidate=>candidate.kind==='semantic').map(candidate=>String(candidate.definition.id)));
  for(const candidate of candidates){
    const shape=candidate.definition as Record<string,unknown>;
    if(candidate.kind==='relation'){
      const from=typeof shape.from==='string'?shape.from:'',to=typeof shape.to==='string'?shape.to:'';
      if(!objectIds.has(from)||!objectIds.has(to))invalid('关系候选的起点或终点对象不存在，请重新分析或改选对象候选。');
    }
    if(candidate.kind==='semantic'&&shape.kind==='metric'){
      const settings=shape.settings&&typeof shape.settings==='object'&&!Array.isArray(shape.settings)?shape.settings as Record<string,unknown>:{};
      const inputs=settings.inputConcepts;
      if(!Array.isArray(inputs)||!inputs.length)invalid('指标候选缺少输入概念引用，请重新分析。');
      for(const input of inputs as Record<string,unknown>[]){
        const semanticId=typeof input.semanticId==='string'?input.semanticId:'',version=typeof input.version==='string'?input.version:'';
        if(!semanticId||!version)invalid('指标候选的输入概念引用格式无效，请重新分析。');
        const pinned=resolveSemanticDefinition(model,semanticId,version);
        const batchDraft=version===DRAFT_SEMANTIC_VERSION&&batchSemantics.has(semanticId);
        if(!pinned&&!batchDraft)invalid(`指标候选的输入概念 ${semanticId} 的固定版本或草稿不存在，请重新分析。`);
      }
    }
  }
}
function appendCandidates(model:OntologyModel,candidates:RecognitionCandidate[],review=false):OntologyModel{
  for(const candidate of candidates)definition(candidate);
  candidateIntegrity(candidates,model);
  const next=structuredClone(model);
  for(const candidate of candidates){
    definition(candidate);const d=structuredClone(candidate.definition);
    const existing=candidate.kind==='semantic'?next.semantics.items:next.working[candidate.kind==='object'?'objects':'relations'];
    const hasKey=(key:unknown)=>existing.some(item=>candidate.kind==='semantic'?(item as any).draft?.key===key||(item as any).versions?.some((v:any)=>v.snapshot.key===key):item.key===key);
    if(existing.some(item=>item.id===d.id))throw new DomainError('候选定义标识重复。',422,'INVALID_CANDIDATE');
    if(hasKey(d.key)){
      if(!review)throw new DomainError('候选编码已存在，请修改后重新采纳。',409,'CANDIDATE_CONFLICT');
      // Only the disposable validation copy gets a collision-free key. Original suggestions
      // retain their code so review can expose the conflict; references always use real IDs.
      d.key='recognition-review-'+fingerprint(d.id).slice(0,24);while(hasKey(d.key))d.key+='x';
    }
    if(candidate.kind==='semantic')next.semantics.items.push({id:d.id as string,versions:[],draft:d,deprecated:false});
    else if(candidate.kind==='object')next.working.objects.push(d as typeof candidate.definition);
    else next.working.relations.push(d);
  }
  validateTransition(model,next);try{assertNoNewDeprecatedReferences(model,next);}catch(error){throw new DomainError((error as Error).message);}
  return next;
}
export function validateRecognitionResult(task:RecognitionTask,input:unknown,model:OntologyModel):RecognitionAnalysisResult{
  if(JSON.stringify(input)?.length>512000)throw new DomainError('候选结果超出允许大小。',413,'CANDIDATE_LIMIT');
  keys(input,['candidates','questions','execution']);stringList(input.questions);keys(input.execution,['provider','model','runId','agentId','configVersion','skillVersion','tools']);
  for(const key of ['provider','model','runId'])text(input.execution[key],200);
  for(const key of ['agentId','configVersion','skillVersion'])if(input.execution[key]!==undefined)text(input.execution[key],200);
  if(input.execution.tools!==undefined)stringList(input.execution.tools);
  if(!Array.isArray(input.candidates)||input.candidates.length>50)throw new DomainError('候选最多50项。');
  const ids=new Set<string>();
  for(const raw of input.candidates){
    keys(raw,['id','kind','definition','evidence','rationale','questions','existingMatchId']);text(raw.id,100);text(raw.rationale);stringList(raw.questions);
    if(ids.has(raw.id))throw new DomainError('候选标识重复。');ids.add(raw.id);
    if(raw.existingMatchId!==undefined){text(raw.existingMatchId,100);const items=raw.kind==='semantic'?model.semantics.items:raw.kind==='object'?model.working.objects:model.working.relations;if(!items.some(item=>item.id===raw.existingMatchId))throw new DomainError('已有定义匹配标识不存在。',422,'INVALID_CANDIDATE');}
    if(!Array.isArray(raw.evidence)||!raw.evidence.length||raw.evidence.length>20)throw new DomainError('每个候选需要1到20条来源依据。');
    for(const e of raw.evidence)evidence(task,e);definition(raw as RecognitionCandidate);
  }
  // Validate cross-candidate and existing-model references together. No model is written.
  const objects=[...model.working.objects,...input.candidates.filter((c:any)=>c.kind==='object').map((c:any)=>c.definition)];
  for(const c of input.candidates)validateDiscovery(c,task,objects);
  appendCandidates(model,input.candidates as RecognitionCandidate[],true);
  return structuredClone(input) as RecognitionAnalysisResult;
}
export function adoptRecognitionCandidates(task:RecognitionTask,input:RecognitionAdoptionInput,model:OntologyModel,aliases:ReadonlyMap<string,string>=new Map()):{model:OntologyModel;adopted:RecognitionAdoptionResult['adopted']}{
  keys(input,['requestId','revision','modelRevision','acknowledgeModelChange','selections']);text(input.requestId,100);
  if(input.acknowledgeModelChange!==undefined&&typeof input.acknowledgeModelChange!=='boolean')throw new DomainError('模型变更核对选项格式无效。');
  // A failed run keeps the newest successful candidate set so review can still finish;
  // the repository pins targetModelRevision to that run, so a moved model needs the
  // explicit MODEL_CHANGED acknowledgement before adoption.
  if(task.status!=='ready'&&!(task.status==='failed'&&task.candidates.length>0))throw new DomainError('当前候选未就绪。',409,'TASK_STATE');
  if(!Array.isArray(input.selections)||!input.selections.length||input.selections.length>50)throw new DomainError('请选择1到50个候选。');
  const seen=new Set(),chosen:RecognitionCandidate[]=[],links:{candidate:RecognitionCandidate;selection:Extract<RecognitionAdoptionInput['selections'][number],{mode:'link-existing'}>}[]=[];
  for(const selection of input.selections){
    record(selection);
    keys(selection,selection.mode==='link-existing'?['candidateId','mode','targetObjectId','sources']:['candidateId','mode','definition']);text(selection.candidateId,100);
    const candidate=task.candidates.find(c=>c.id===selection.candidateId);if(!candidate||seen.has(candidate.id))throw new DomainError('候选不存在或选择重复。');seen.add(candidate.id);
    if(selection.mode==='link-existing'){links.push({candidate,selection});continue;}
    if(selection.mode!==undefined&&selection.mode!=='create')throw new DomainError('采纳模式无效。');
    if(candidate.definition.discovery!==undefined&&selection.definition!==undefined&&(selection.definition.discovery===undefined||fingerprint(selection.definition.discovery)!==fingerprint(candidate.definition.discovery)))throw new DomainError('发现来源元数据不能通过人工编辑替换，请重新分析。',422,'ENGINE_RESULT_INVALID');
    chosen.push({...structuredClone(candidate),...(selection.definition!==undefined?{definition:structuredClone(selection.definition)}:{})} as RecognitionCandidate);
  }
  const linkedIds=new Set(links.map(l=>l.candidate.definition.id));
  if(chosen.some(c=>c.kind==='relation'&&(linkedIds.has(c.definition.from)||linkedIds.has(c.definition.to))||c.kind==='object'&&linkedIds.has(c.definition.parentId)))throw new DomainError('关联已有对象后，依赖关系或父对象需重新核对最终对象和属性；请取消这些候选，完成关联后重新分析。',422,'LINK_DEPENDENCY_REVIEW');
  const next=appendCandidates(model,chosen);
  for(const candidate of chosen)validateDiscovery(candidate,task,next.working.objects);
  const adopted:RecognitionAdoptionResult['adopted']=chosen.map(candidate=>({candidateId:candidate.id,kind:candidate.kind,id:candidate.definition.id as string}));
  for(const {candidate,selection} of links){validateDiscovery(candidate,task,[...model.working.objects,...task.candidates.filter(c=>c.kind==='object').map(c=>c.definition)]);adopted.push({candidateId:candidate.id,kind:'object',id:selection.targetObjectId,mode:'link-existing',bindingIds:linkExisting(next,task,candidate,selection,aliases)});}
  validateTransition(model,next);
  return {model:next,adopted};
}
