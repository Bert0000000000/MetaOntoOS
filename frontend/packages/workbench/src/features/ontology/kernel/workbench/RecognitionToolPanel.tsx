import React,{useEffect,useRef,useState} from 'react';
import type {CreateRecognitionInput,RecognitionCandidate,RecognitionEvidence,RecognitionFile,RecognitionService,RecognitionTask} from '../../../../contracts/recognition.ts';
import {validateUpload} from '../../recognition/review-state.ts';
import type {AdoptionLinkSource,ModelCommand,ModelCommandResult,ModelDefinition,ModelDirectoryItem,ModelReceipt,ModelRecord,OntologyKernelService} from '../../../../contracts/ontology-kernel.ts';
import type {OntologyModel,OntologyObject} from '../../../../contracts/ontology.ts';
import {commandResult,identifier,prepareModelCommand} from '../../../../services/model-contract-validation.ts';
import {workbenchModelFromDefinition} from '../../../../services/ontology-workbench-projection.ts';
import {modelError} from '../model-messages.ts';
import {useDialogTopLayer} from '../../use-dialog-top-layer';
import {NEW_TYPE_DESTINATION,adoptionError,autoDraftEntriesForModel,buildRecognitionAdoptionCommand,candidateDefinitionId,candidateTitle,existingTypeDestination,newTypeDestination,nextVersion,publishVersion,selectLiveAutoDraft,type AdoptionDestination} from '../../recognition/adoption-target.ts';
import {clearPendingDraftMark,hasPromotedMarker,persistPendingDraftMark,promotedDefinitionMatches,promotionMarkFallbackWarning,readPendingDraftMark,type PendingDraftMark,type StoredDraftMark} from '../../recognition/promotion-state.ts';
export {candidateTitle} from '../../recognition/adoption-target.ts';

const taskStatusNames:Record<string,string>={parsed:'已解析', 'parse-failed':'解析失败',running:'分析中',ready:'待审核',failed:'分析失败',cancelled:'已取消',interrupted:'已中断'};
const fileStatusNames:Record<string,string>={parsed:'已解析',unsupported:'格式不支持','parse-failed':'解析失败'};
const candidateKindNames:Record<string,string>={object:'业务对象',relation:'关系',semantic:'语义口径'};
const evidenceKindNames:Record<string,string>={direct:'直接证据',statistic:'统计证据',inference:'推断证据'};
const isRecord=(value:unknown):value is Record<string,unknown>=>Boolean(value&&typeof value==='object'&&!Array.isArray(value));
const records=(value:unknown):Record<string,unknown>[]=>Array.isArray(value)?value.filter(isRecord):[];
const text=(value:unknown):string=>typeof value==='string'?value:'';
/** Directory pages are capped at 50 entries; 40 pages cover the documented 2000-version budget. */
const targetTypePageSize=50,targetTypePageLimit=40;
export type RecognitionTargetType={modelId:string;version:string;revision:number;name:string};
/** `objectTypeName` is an additive directory projection; older hosts omit it and the type id is the label. */
function targetTypeName(entry:ModelDirectoryItem):string{
 const name=entry.objectTypeName;
 return typeof name==='string'&&name.trim()?name.trim():entry.modelId;
}
/** Only published active entries can receive candidates; each modelId is listed once across pages. */
export function collectRecognitionTargetTypes(items:ModelDirectoryItem[],seen:Set<string>):RecognitionTargetType[]{
 const types:RecognitionTargetType[]=[];
 for(const entry of items){
  if(entry.status!=='published'||!entry.active||seen.has(entry.modelId))continue;
  seen.add(entry.modelId);
  types.push({modelId:entry.modelId,version:entry.version,revision:entry.revision,name:targetTypeName(entry)});
 }
 return types;
}
/** A directory read failure must name its cause instead of looking like an empty type list. */
export function targetTypeLoadError(cause:unknown):string{
 const error=cause as {code?:unknown;message?:unknown;status?:unknown};
 const code=typeof error?.code==='string'?error.code:'';
 const reason=typeof error?.message==='string'?error.message.trim():'';
 const detail=reason?`${reason} `:'';
 if(code==='KERNEL_NOT_READY')return `内核模型目录尚未就绪（KERNEL_NOT_READY），无法读取目标对象类型。${detail}请稍后重试；若持续出现，请先审计内核模型目录。`;
 if(error?.status===503)return `内核服务暂不可用（503），无法读取目标对象类型。${detail}请稍后重试。`;
 return reason?`目标对象类型目录读取失败：${reason}`:'目标对象类型目录读取失败，请重试。';
}
/** A 409 means the reviewed revision moved; the user must re-read the type directory before retrying. */
export function targetTypeConflictError(code:string,target:RecognitionTargetType|null):string{
 const name=target?`“${target.name}”（${target.modelId}）`:'目标对象类型';
 if(code==='REVISION_CONFLICT')return `${name}的已发布生效版本已变化（核对时修订 ${target?.revision??'未知'}），请重新读取目标类型后再核对采纳。`;
 if(code==='MODEL_NOT_ACTIVE')return `${name}当前没有可写入的已发布生效版本，请重新选择目标对象类型。`;
 return '';
}
/** A new type's id collision/race gets its own guidance instead of asking to pick an existing type. */
function adoptionConflictError(code:string,destination:AdoptionDestination):string{
 if(destination.kind==='new-type'){
  if(code==='REVISION_CONFLICT')return `新对象类型“${destination.name}”（${destination.modelId}）在核对期间已出现草稿或已发布版本，请重新读取目标类型目录后再核对采纳。`;
  if(code==='MODEL_NOT_ACTIVE')return `新对象类型“${destination.name}”（${destination.modelId}）已存在草稿或已发布版本，或该标识暂不可写；请重新读取目标类型目录，确认是否应改为关联已有对象。`;
  return '';
 }
 return targetTypeConflictError(code,{modelId:destination.modelId,version:destination.baseVersion,revision:destination.revision,name:destination.name});
}
/** Short diagnostic detail for a draft-promotion mark failure (publish itself already succeeded). */
function draftMarkFailureReason(result:ModelCommandResult):string{
 if(result.state==='conflict')return `修订冲突（${result.code}）`;
 if(result.state==='rejected')return `服务拒绝（${result.code}）`;
 if(result.state==='unknown')return '提交结果未确认';
 return '回执未通过校验';
}

/** Read one selected file as base64 without the data-url prefix the recognition contract expects. */
export function readFileBase64(file:{name:string}):Promise<string>{
 return new Promise((resolve,reject)=>{
  if(typeof FileReader==='undefined'){reject(new Error('当前浏览器不支持读取文件内容，请使用受支持的浏览器。'));return;}
  const reader=new FileReader();
  reader.onload=()=>{const value=String(reader.result??''),comma=value.indexOf(',');resolve(comma>=0?value.slice(comma+1):value);};
  reader.onerror=()=>reject(new Error('读取文件内容失败，请重新选择文件。'));
  reader.readAsDataURL(file as unknown as Blob);
 });
}
export function evidenceLocation(evidence:RecognitionEvidence):string{
 const location=evidence.location as unknown as Record<string,unknown>;
 if(!location)return '未记录位置';
 if(location.kind==='table')return `工作表 ${String(location.sheet)} · 第 ${String(location.rowStart)}–${String(location.rowEnd)} 行 · 第 ${String(location.columnStart)}–${String(location.columnEnd)} 列`;
 return `文本块 ${String(location.blockId)} · 字符 ${String(location.start)}–${String(location.end)}`;
}
export function taskTitle(task:RecognitionTask):string{
 const names=task.files.map(file=>file.name).filter(Boolean);
 return names.length?names.join('、'):'识别任务 '+task.id;
}
/** Our own unmount/effect abort must never be reported as a service failure. */
export function isAbortFailure(cause:unknown):boolean{
 return Boolean(cause&&typeof cause==='object'&&(cause as {name?:unknown}).name==='AbortError');
}
/** Readable list-read failure; an abort or an empty reason means "nothing to show". */
export function listLoadError(cause:unknown):string{
 if(isAbortFailure(cause))return '';
 const reason=cause instanceof Error?cause.message.trim():typeof cause==='string'?cause.trim():'';
 const code=(cause as {code?:unknown})?.code,codeTag=typeof code==='string'&&code&&!reason.includes(code)?`（${code}）`:'';
 return reason?`识别任务列表读取失败：${reason}${codeTag}`:'识别任务列表读取失败，请重试。';
}
/** Keep the review count next to the task title so the first screen shows whether results exist. */
export function candidateReviewSummary(count:number):string{
 return `候选 ${count} 个待审核`;
}
/** A failed run keeps the last successful candidates; name their source so they are not misread as this run's output. */
export function failedRunCandidateNotice(task:Pick<RecognitionTask,'status'|'candidates'|'targetModelRevision'>):string{
 if(task.status!=='failed'||task.candidates.length===0)return '';
 return `候选来自最近一次成功的分析（模型修订 ${task.targetModelRevision}），不是本次失败运行的产出；仍可继续审核与采纳。`;
}

type LinkMapping={candidatePropertyId:string;targetPropertyId:string;sourceField:string};
type LinkState={targetObjectId:string;sources:AdoptionLinkSource[]};
type LinkCandidateSource={fileId:string;sheet:string;name:string;columns:string[]};
/** Candidate properties are the object definition's own properties (id/type come from the task). */
function candidateProperties(candidate:RecognitionCandidate):{id:string;name:string;type:string}[]{
 const definition=candidate.definition as Record<string,unknown>;
 return records(definition.properties).map(property=>({id:text(property.id),name:text(property.name)||text(property.key)||text(property.id),type:text(property.type)})).filter(property=>property.id);
}
/** Only parsed files/sheets that carry this candidate's own table evidence can be linked. */
export function linkCandidateSources(candidate:RecognitionCandidate,task:RecognitionTask):LinkCandidateSource[]{
 const found=new Map<string,LinkCandidateSource>();
 for(const evidence of candidate.evidence){
  const location=evidence.location as unknown as Record<string,unknown>;
  if(location?.kind!=='table')continue;
  const fileId=text(evidence.fileId),sheet=text(location.sheet);
  const file=task.files.find(item=>item.id===fileId&&item.status==='parsed'),table=file?.tables.find(item=>item.sheet===sheet);
  if(!file||!table)continue;
  const key=JSON.stringify([fileId,sheet]);
  if(!found.has(key))found.set(key,{fileId,sheet,name:file.name,columns:table.columns.map(column=>column.name)});
 }
 return [...found.values()].slice(0,10);
}
/** Target objects that can receive a link: prefer objects with source-origin properties. */
export function linkTargetObjects(model:OntologyModel|null):OntologyObject[]{
 if(!model)return [];
 const objects=model.working.objects;
 return [...objects].sort((left,right)=>Number(right.properties.some(p=>p.origin==='source'))-Number(left.properties.some(p=>p.origin==='source')));
}
function sourceTargetProperties(target:OntologyObject|undefined){return target?target.properties.filter(property=>property.origin==='source'):[];}
/**
 * Original discovery evidence constrains which source fields may be mapped for a candidate property.
 * When the task carries no discovery detail the kernel allows any unique column of the evidence table.
 */
function discoveredFields(candidate:RecognitionCandidate,fileId:string,sheet:string,propertyId:string):string[]|undefined{
 const discovery=candidate.definition.discovery;
 if(!isRecord(discovery))return undefined;
 const mappings=records(discovery.mappings).filter(mapping=>text(mapping.fileId)===fileId&&text(mapping.sheet)===sheet);
 if(!mappings.length)return undefined;
 const fields=mappings.flatMap(mapping=>records(mapping.bindings)).filter(binding=>text(binding.propertyId)===propertyId).map(binding=>text(binding.sourceField)).filter(Boolean);
 return fields.length?[...new Set(fields)]:undefined;
}
function seedRequiredMappings(candidate:RecognitionCandidate,target:OntologyObject|undefined,properties:{id:string;type:string}[]):LinkMapping[]{
 const mappings:LinkMapping[]=[];
 if(!target)return mappings;
 for(const property of target.properties.filter(item=>item.origin==='source'&&item.required)){
  const proposed=properties.find(item=>item.type===property.type&&!mappings.some(mapping=>mapping.candidatePropertyId===item.id));
  if(proposed)mappings.push({candidatePropertyId:proposed.id,targetPropertyId:property.id,sourceField:''});
 }
 return mappings;
}
function blankLink(candidate:RecognitionCandidate,task:RecognitionTask,targetObjectId:string,model:OntologyModel|null):LinkState{
 const target=linkTargetObjects(model).find(object=>object.id===targetObjectId);
 const properties=candidateProperties(candidate),targets=sourceTargetProperties(target);
 const sources=linkCandidateSources(candidate,task).map(source=>({fileId:source.fileId,sheet:source.sheet,sourceKey:'',mappings:seedRequiredMappings(candidate,target,properties)}));
 return {targetObjectId,sources};
}
/** Local preflight of the kernel link envelope; the server re-checks it against the working model. */
export function linkProblems(candidate:RecognitionCandidate,link:LinkState,model:OntologyModel|null,task:RecognitionTask):string[]{
 const problems:string[]=[];const target=linkTargetObjects(model).find(object=>object.id===link.targetObjectId);
 if(!target)return ['请选择目标对象类型中的目标对象。'];
 const targets=sourceTargetProperties(target),properties=candidateProperties(candidate);
 if(link.sources.length<1||link.sources.length>10)problems.push('请选择 1–10 个来源工作表。');
 for(const source of link.sources){
  const known=linkCandidateSources(candidate,task).find(item=>item.fileId===source.fileId&&item.sheet===source.sheet);
  if(!known)problems.push('来源工作表缺少该候选的原始证据，不能关联。');
  else if(!source.sourceKey)problems.push(`${known.name} / ${source.sheet}：请选择来源标识字段。`);
  else if(!known.columns.includes(source.sourceKey))problems.push(`${known.name} / ${source.sheet}：来源标识字段必须是该工作表列。`);
  if(source.mappings.length<1||source.mappings.length>50)problems.push(`${source.sheet}：需要 1–50 条属性映射。`);
  const candidatesSeen=new Set<string>(),targetsSeen=new Set<string>();
  for(const mapping of source.mappings){
   const proposed=properties.find(property=>property.id===mapping.candidatePropertyId),property=targets.find(item=>item.id===mapping.targetPropertyId);
   if(!proposed||!property)problems.push(`${source.sheet}：映射引用的候选/目标属性不存在。`);
   else{
    if(proposed.type!==property.type)problems.push(`${source.sheet}：${property.name} 与候选属性类型不同。`);
    if(!['string','number','boolean'].includes(property.type))problems.push(`${source.sheet}：${property.name} 类型暂不支持文件关联。`);
   }
   if(candidatesSeen.has(mapping.candidatePropertyId)||targetsSeen.has(mapping.targetPropertyId))problems.push(`${source.sheet}：属性映射不能重复。`);
   candidatesSeen.add(mapping.candidatePropertyId);targetsSeen.add(mapping.targetPropertyId);
   if(!mapping.sourceField)problems.push(`${source.sheet}：请为每条映射选择来源字段。`);
   else if(known&&!known.columns.includes(mapping.sourceField))problems.push(`${source.sheet}：来源字段必须属于该工作表。`);
   const allowed=discoveredFields(candidate,source.fileId,source.sheet,mapping.candidatePropertyId);
   if(allowed&&mapping.sourceField&&!allowed.includes(mapping.sourceField))problems.push(`${source.sheet}：${mapping.sourceField} 与候选原始发现来源不一致。`);
  }
  const mappedFields=new Set(source.mappings.map(mapping=>mapping.sourceField));
  if(source.sourceKey&&!mappedFields.has(source.sourceKey))problems.push(`${source.sheet}：来源标识字段也必须出现在字段映射中。`);
 }
 const mappedTargets=new Set(link.sources.flatMap(source=>source.mappings.map(mapping=>mapping.targetPropertyId)));
 for(const property of targets.filter(item=>item.required))if(!mappedTargets.has(property.id))problems.push(`目标必填来源属性“${property.name}”缺少映射。`);
 return [...new Set(problems)];
}

function fileSummary(file:RecognitionFile){
 return <article className="moo-recognition-file" key={file.id}>
  <h3>{file.name} <span className="moo-object-tag">{fileStatusNames[file.status]??file.status}</span></h3>
  <p className="moo-object-muted">{file.format} · {file.parser} · {Math.max(0,Math.round(file.size/1024))} KiB · {file.availableSheets.length} 个工作表 · {file.tables.length} 张解析表 · {file.blocks.length} 个文本块</p>
  {file.error&&<p className="moo-object-error" role="alert">{file.error.code}：{file.error.message}</p>}
  {file.warnings.length>0&&<details><summary>解析警告 {file.warnings.length} 条</summary><ul>{file.warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul></details>}
 </article>;
}
function candidateCard(candidate:RecognitionCandidate,selectable:boolean,checked:boolean,onToggle:(checked:boolean)=>void,link?:React.ReactNode){
 const definition=candidate.definition as Record<string,unknown>,key=String(definition.key??'');
 return <article className="moo-object-card moo-recognition-candidate" data-candidate-kind={candidate.kind} data-candidate-id={candidate.id}>
  <div className="moo-recognition-candidate-toolbar"><div><h3>{candidateTitle(candidate)} <span className="moo-recognition-candidate-kind">{candidateKindNames[candidate.kind]??candidate.kind}</span></h3><p>{key?`${key} · `:''}{candidate.id}</p></div><span className="moo-recognition-evidence-count">证据 {candidate.evidence.length} 条</span></div>
  {selectable&&<label className="moo-recognition-adopt-choice"><input type="checkbox" checked={checked} onChange={event=>onToggle(event.target.checked)} /> 采纳此候选（未勾选的候选按跳过记录）</label>}
  {link}
  {definition.description?<p>{String(definition.description)}</p>:<p className="moo-object-muted">尚未填写业务说明。</p>}
  <p className="moo-recognition-rationale">{candidate.rationale||'未记录推断依据。'}</p>
  {candidate.questions.length>0&&<section><h4>待确认问题</h4><ul>{candidate.questions.map((question,index)=><li key={index}>{question}</li>)}</ul></section>}
  {candidate.evidence.length>0&&<section><h4>来源证据</h4>{candidate.evidence.map((evidence,index)=><blockquote key={index}>
   <div className="moo-recognition-quote">{evidence.quote}</div>
   <p className="moo-object-muted">{evidenceKindNames[evidence.kind]??evidence.kind} · {evidenceLocation(evidence)}{evidence.explanation?` · ${evidence.explanation}`:''}</p>
  </blockquote>)}</section>}
 </article>;
}

/**
 * Recognition candidate review inside the single ontology workbench.
 *
 * The panel reads the recognition task/detail contract (files, evidence, candidates, status) and
 * offers an explicit, confirmed adoption that only uses the kernel `adoptRecognitionCandidates`
 * command. The operator chooses one adoption destination:
 * - a new independent ontology from exactly one create-mode object candidate (ADR 0024: the
 *   candidate's own definition id becomes the new type's model id and expected revision is 0), or
 * - an existing published object type: object candidates may only link onto an object of that type
 *   with a reviewed file/sheet/field plan, while relation/semantic candidates keep the create path.
 * The kernel re-checks every plan against the working model and registered sources. It never calls
 * the legacy `RecognitionService.adopt` write path.
 */
export function RecognitionToolPanel({service,kernel,taskId,onClose,identityKey}:{service?:RecognitionService;kernel?:OntologyKernelService;taskId?:string;onClose:()=>void;identityKey?:string}){
 const [tasks,setTasks]=useState<RecognitionTask[]>([]);
 const [task,setTask]=useState<RecognitionTask|null>(null);
 const [loading,setLoading]=useState(Boolean(service));
 const [listSettled,setListSettled]=useState(!service);
 const [listError,setListError]=useState('');
 const [error,setError]=useState(''),[attempt,setAttempt]=useState(0),[activeId,setActiveId]=useState(taskId??'');
 const [targetTypes,setTargetTypes]=useState<RecognitionTargetType[]>([]);
 const [targetTypeLoading,setTargetTypeLoading]=useState(Boolean(kernel));
 const [targetTypeError,setTargetTypeError]=useState('');
 const [targetTypeTruncated,setTargetTypeTruncated]=useState(false);
 const [selectedDestinationId,setSelectedDestinationId]=useState('');
 const [targetTypeAttempt,setTargetTypeAttempt]=useState(0);
 const [targetConflict,setTargetConflict]=useState(false);
 const [targets,setTargets]=useState<OntologyModel|null>(null),[targetsError,setTargetsError]=useState('');
 const [selected,setSelected]=useState<Set<string>>(()=>new Set());
 const [modes,setModes]=useState<Record<string,'create'|'link-existing'>>({}),[links,setLinks]=useState<Record<string,LinkState>>({});
 const [confirming,setConfirming]=useState(false);
 const [pending,setPending]=useState<{command:ModelCommand;phase:'sending'|'unknown';receipt?:ModelReceipt;destination:AdoptionDestination}|null>(null);
 const [writeError,setWriteError]=useState(''),[writeNotice,setWriteNotice]=useState(''),[forbidden,setForbidden]=useState(false);
  // File source registration and adoption promotion are explicit, separately confirmed steps:
  // registration writes sources into the type draft, adoption appends bindings, promotion creates
  // the next user version and publishes it. None of them infer a target from directory order.
  const [registrationBusy,setRegistrationBusy]=useState(false),[registrationError,setRegistrationError]=useState(''),[registrationNotice,setRegistrationNotice]=useState('');
   const [adoptionCommitted,setAdoptionCommitted]=useState(false),[adoptionDestination,setAdoptionDestination]=useState<AdoptionDestination|null>(null),[publishing,setPublishing]=useState(false),[publishError,setPublishError]=useState(''),[publishNotice,setPublishNotice]=useState('');
   // After a successful publish the consumed auto-* draft is marked via saveModel; a failed mark must
   // never turn publish success into an error, but the warning stays visible with a retry of the same
   // frozen command (same original draft revision, no blind write on top of newer edits).
   // A mark that could not be confirmed is persisted per account for the browser tab. Closing the
   // panel, switching task or remounting must not lose the warning or allow a second adoption to
   // reuse the still-live auto-* draft.
   const [storedDraftMark]=useState<StoredDraftMark|null>(()=>readPendingDraftMark(identityKey));
   const [pendingDraftMark,setPendingDraftMark]=useState<PendingDraftMark|null>(()=>storedDraftMark?{command:storedDraftMark.command,draftVersion:storedDraftMark.draftVersion,targetVersion:storedDraftMark.targetVersion}:null),[draftMarkWarning,setDraftMarkWarning]=useState(()=>storedDraftMark?.warning??''),[markingDraft,setMarkingDraft]=useState(false);
 const [uploadFiles,setUploadFiles]=useState<File[]>([]),[uploading,setUploading]=useState(false),[uploadError,setUploadError]=useState(''),[uploadNotice,setUploadNotice]=useState(''),[uploadInputKey,setUploadInputKey]=useState(0),[uploadDrag,setUploadDrag]=useState(false);
 const [analysisBusy,setAnalysisBusy]=useState(false),[analysisError,setAnalysisError]=useState(''),[analysisNotice,setAnalysisNotice]=useState('');
 const dialog=useRef<HTMLDialogElement>(null);
 const creatingNewType=selectedDestinationId===NEW_TYPE_DESTINATION;
 const selectedTarget=targetTypes.find(type=>type.modelId===selectedDestinationId)??null;
 useDialogTopLayer(dialog);
 useEffect(()=>{
  if(pendingDraftMark)persistPendingDraftMark(identityKey,{...pendingDraftMark,warning:draftMarkWarning||promotionMarkFallbackWarning(pendingDraftMark.draftVersion,pendingDraftMark.command.expectedRevision)});
  else clearPendingDraftMark(identityKey);
 },[identityKey,pendingDraftMark,draftMarkWarning]);
 useEffect(()=>{setActiveId(taskId??'');},[taskId]);
 useEffect(()=>{
  if(!service){setLoading(false);setListSettled(false);setTask(null);setTasks([]);setListError('');return;}
  const abort=new AbortController();setLoading(true);setListSettled(false);setError('');setListError('');
  void service.list(abort.signal).then(value=>{if(abort.signal.aborted)return;setTasks(value);setListError('');setListSettled(true);if(!activeId)setLoading(false);},cause=>{
   if(abort.signal.aborted)return;
   setListSettled(true);
   const message=listLoadError(cause);
   if(!message){if(!activeId)setLoading(false);return;}
   setTasks([]);setListError(message);if(!activeId)setLoading(false);
  });
  if(!activeId){setTask(null);return()=>abort.abort();}
  service.get(activeId,abort.signal).then(value=>{if(!abort.signal.aborted){setTask(value);setLoading(false);setUploadNotice('');}},cause=>{if(!abort.signal.aborted){setTask(null);setLoading(false);setError(cause instanceof Error?cause.message:'识别任务读取失败，请重试。');}});
  return()=>abort.abort();
 },[service,activeId,attempt]);
 /**
  * Adoption targets one explicitly selected published object type. The directory is walked to its
  * last page (50-entry pages, 40 pages / 2000 versions at most) because the kernel has no
  * workspace-level active pointer after ADR 0024; no directory order may decide the write target.
  */
 useEffect(()=>{
  if(!kernel){setTargetTypes([]);setTargetTypeLoading(false);setTargetTypeError('');setTargetTypeTruncated(false);return;}
  const abort=new AbortController();
  setTargetTypeLoading(true);setTargetTypeError('');setTargetTypeTruncated(false);
  void (async()=>{
   const seen=new Set<string>(),types:RecognitionTargetType[]=[];
   let truncated=false;
   try{
    for(let page=1;page<=targetTypePageLimit;page++){
     const directory=await kernel.models({page,pageSize:targetTypePageSize},abort.signal);
     if(abort.signal.aborted)return;
     types.push(...collectRecognitionTargetTypes(directory.items,seen));
     const totalPages=Math.max(1,directory.pagination.totalPages);
     if(page>=totalPages)break;
     if(page===targetTypePageLimit)truncated=true;
    }
   }catch(cause){
    if(abort.signal.aborted||isAbortFailure(cause))return;
    setTargetTypes([]);setTargetTypeError(targetTypeLoadError(cause));setTargetTypeLoading(false);
    return;
   }
   if(abort.signal.aborted)return;
   setTargetTypes(types);setTargetTypeTruncated(truncated);setTargetTypeLoading(false);
   setTargetTypeError(types.length?'':truncated?'内核模型目录超过 2000 个版本，仅扫描了前 40 页，仍未找到已发布且生效的对象类型。请稍后重试。':'');
   // A re-read keeps a still-existing selection or the new-type destination; a vanished type must be chosen again.
   setSelectedDestinationId(current=>current===NEW_TYPE_DESTINATION||types.some(type=>type.modelId===current)?current:'');
  })().catch(cause=>{
   if(abort.signal.aborted)return;
   setTargetTypes([]);setTargetTypeLoading(false);setTargetTypeError(targetTypeLoadError(cause));
  });
  return()=>abort.abort();
 },[kernel,targetTypeAttempt]);
 /** The selected type's published definition supplies the objects available for link-existing adoption. */
 useEffect(()=>{
  setTargets(null);setTargetsError('');
  if(!kernel||!selectedTarget)return;
  const abort=new AbortController();
  kernel.model(selectedTarget.modelId,selectedTarget.version,selectedTarget.revision,abort.signal).then(record=>{
   if(abort.signal.aborted)return;
   setTargets(record?workbenchModelFromDefinition(record.definition):null);
   if(!record)setTargetsError(`未能读取目标对象类型“${selectedTarget.name}”的已发布定义，关联已有对象暂不可用。`);
  },()=>{if(!abort.signal.aborted)setTargetsError(`未能读取目标对象类型“${selectedTarget.name}”的已发布定义，关联已有对象暂不可用。`);});
  return()=>abort.abort();
 },[kernel,selectedTarget]);
 /** Link plans reference objects of one type; switching the destination invalidates every reviewed link. */
 useEffect(()=>{setLinks({});setModes({});setConfirming(false);setTargetConflict(false);},[selectedDestinationId]);
 useEffect(()=>{setSelected(new Set());setModes({});setLinks({});setWriteError('');setWriteNotice('');setPending(null);setConfirming(false);setForbidden(false);setAdoptionCommitted(false);setAdoptionDestination(null);setPublishError('');setPublishNotice('');setRegistrationNotice('');setRegistrationError('');},[task?.id]);
 const open=(id:string)=>{setActiveId(id);setLoading(true);setError('');};
 function chooseUploadFiles(files:File[]){
  setUploadError('');setUploadNotice('');
  try{validateUpload(files.map(file=>({name:file.name,size:file.size})));}
  catch(cause){setUploadError(cause instanceof Error?cause.message:'文件选择无效，请重新选择。');setUploadFiles([]);setUploadInputKey(value=>value+1);return;}
  setUploadFiles(files);
 }
 async function uploadFilesNow(){
  if(!service||uploading||!uploadFiles.length)return;
  setUploading(true);setUploadError('');setUploadNotice('正在读取文件并上传…');
  try{
   const files=await Promise.all(uploadFiles.map(async file=>({name:file.name,base64:await readFileBase64(file)})));
   const created=await service.create({entry:'upload',files} satisfies CreateRecognitionInput);
   setUploadFiles([]);setUploadInputKey(value=>value+1);
   const refreshed=await service.list().catch(()=>null);
   const next=refreshed?refreshed.some(item=>item.id===created.id)?refreshed:[created,...refreshed]:[created,...tasks];
   setTasks(next);setUploadNotice('已上传并解析识别任务，正在读取任务…');setActiveId(created.id);setLoading(true);setError('');
   setAnalysisError('');setAnalysisNotice('');
 }catch(cause){setUploadError(cause instanceof Error?cause.message:'识别文件上传失败，请保留所选文件后重试。');}
 finally{setUploading(false);}
}
/** Start (or restart) the server-side AI analysis and follow the asynchronous run to completion. */
async function analyzeNow(){
 if(!service||!task||analysisBusy||task.status==='running')return;
 setAnalysisBusy(true);setAnalysisError('');setAnalysisNotice(task.candidates.length?'正在重新分析，将替换本任务尚未采纳的候选…':'正在启动 AI 分析…');
 try{
  let current=await service.analyze(task.id,{revision:task.revision});
  setTask(current);setTasks(previous=>previous.map(item=>item.id===current.id?current:item));
  const deadline=Date.now()+180000;
  const startedAt=Date.now();
  while(current.status==='running'&&Date.now()<deadline){
   await new Promise(resolve=>setTimeout(resolve,1500));
   current=await service.get(task.id);
   setTask(current);setTasks(previous=>previous.map(item=>item.id===current.id?current:item));
   if(current.status==='running')setAnalysisNotice(`AI 正在分析（已等待 ${Math.max(1,Math.round((Date.now()-startedAt)/1000))} 秒）…`);
  }
  if(current.status==='ready')setAnalysisNotice(`AI 分析完成：${current.candidates.length} 个候选待审核。`);
  else if(current.status==='failed'||current.status==='interrupted')setAnalysisError(current.error?`${current.error.code}：${current.error.message}`:'AI 分析失败，请重试或稍后刷新任务。');
  else if(current.status==='running')setAnalysisNotice('AI 分析仍在进行，可稍后点“刷新任务”查看结果。');
  else setAnalysisNotice('AI 分析已结束，请检查任务状态与候选。');
 }catch(cause){setAnalysisError(cause instanceof Error?cause.message:'AI 分析启动失败，请重试。');}
 finally{setAnalysisBusy(false);}
}
/** Re-read the selected task without changing its analysis state. */
async function refreshTask(){
 if(!service||!activeId)return;
 setLoading(true);setError('');
 try{const current=await service.get(activeId);setTask(current);setTasks(previous=>previous.map(item=>item.id===current.id?current:item));}
 catch(cause){setTask(null);setError(cause instanceof Error?cause.message:'识别任务读取失败，请重试。');}
 finally{setLoading(false);}
}
 const adoptionAvailable=Boolean(service&&kernel&&!targetTypeLoading&&!targetTypeError&&!forbidden&&!pending&&!pendingDraftMark&&task);
 const adopted=task?task.candidates.filter(candidate=>selected.has(candidate.id)):[];
 const destinationChosen=creatingNewType||Boolean(selectedTarget);
 const newTypeCandidate=creatingNewType&&adopted.length===1&&adopted[0].kind==='object'?adopted[0]:null;
 const provenanceNotice=task?failedRunCandidateNotice(task):'';
 const summarize=()=>adopted.map(candidate=>{
  if(creatingNewType){const id=candidateDefinitionId(candidate);return <li key={candidate.id}>{candidateTitle(candidate)} · {candidateKindNames[candidate.kind]??candidate.kind} · decision adopt · 新建独立本体（{id||'缺少定义标识'}）</li>;}
  const link=candidate.kind==='object'&&modes[candidate.id]==='link-existing'?links[candidate.id]:undefined;const target=link?linkTargetObjects(targets).find(object=>object.id===link.targetObjectId):undefined;return <li key={candidate.id}>{candidateTitle(candidate)} · {candidateKindNames[candidate.kind]??candidate.kind} · decision adopt{link?` · 关联已有对象 ${target?.name??link.targetObjectId} · ${link.sources.length} 个来源`:''}</li>;
 });
 const linkStates=()=>creatingNewType?[]:adopted.filter(candidate=>candidate.kind==='object'&&modes[candidate.id]==='link-existing').map(candidate=>({candidate,link:links[candidate.id]}));
 const planIssues=()=>{
  if(!task||!destinationChosen)return [];
  const issues:string[]=[];
  if(creatingNewType){
   if(!adopted.length)return issues;
   if(adopted.length>1)issues.push(`新建独立本体只能采纳 1 个对象候选；当前勾选了 ${adopted.length} 个候选。请只保留 1 个“新建对象”候选，或改选已有类型。`);
   const nonObjects=adopted.filter(candidate=>candidate.kind!=='object');
   if(nonObjects.length)issues.push(`新建独立本体只接受对象候选；当前勾选了${[...new Set(nonObjects.map(candidate=>candidateKindNames[candidate.kind]??candidate.kind))].join('、')}（${nonObjects.map(candidate=>candidateTitle(candidate)).join('、')}），请取消它们或改选已有类型。`);
   if(adopted.length===1&&adopted[0].kind==='object'){
    const candidate=adopted[0],id=candidateDefinitionId(candidate);
    if((modes[candidate.id]??'create')==='link-existing')issues.push('新建独立本体的对象候选必须按“新建对象”采纳，不能关联已有对象。请改回“新建对象”，或改选已有类型后再关联已有对象。');
    if(!identifier(id))issues.push(`对象候选“${candidateTitle(candidate)}”缺少可用的定义标识（definition.id），不能作为独立本体标识。请重新分析生成有效标识，或改选已有类型关联已有对象。`);
    else if(targetTypes.some(type=>type.modelId===id))issues.push(`候选的对象标识“${id}”已是已有的已发布对象类型。请改选该已有类型并“关联已有对象”，或重新分析生成新的对象标识后再新建独立本体。`);
   }
   return [...new Set(issues)];
  }
  if(!selectedTarget)return issues;
  for(const candidate of adopted)if(candidate.kind==='object'&&(modes[candidate.id]??'create')!=='link-existing')issues.push(`“${candidateTitle(candidate)}”是对象候选：已有对象类型不能追加新对象。请把采纳去向改为“新建为独立本体（来自单个对象候选）”来新建该对象，或把采纳方式改为“采纳并关联已有对象”并补全来源映射。`);
  issues.push(...linkStates().flatMap(({candidate,link})=>link?linkProblems(candidate,link,targets,task):['关联已有对象尚未配置。']));
  const seen=new Set<string>();
  for(const {link} of linkStates())for(const source of link?.sources??[]){
   const identity=JSON.stringify([link?.targetObjectId,source.fileId,source.sheet]);
   if(seen.has(identity))issues.push('同一目标对象/文件/工作表在多个候选计划中重复，内核会拒绝该采纳请求。');
   seen.add(identity);
  }
  return [...new Set(issues)];
 };
 const issues=planIssues();
 const currentDestination=():AdoptionDestination|null=>{
  if(creatingNewType){
   if(adopted.length!==1||adopted[0].kind!=='object'||modes[adopted[0].id]==='link-existing')return null;
   const destination=newTypeDestination(adopted[0]);
   return identifier(destination.modelId)?destination:null;
  }
  return selectedTarget?existingTypeDestination(selectedTarget):null;
 };
 const buildCommand=():ModelCommand|null=>{
  if(!task)return null;
  const destination=currentDestination();
  if(!destination)return null;
  return buildRecognitionAdoptionCommand({task,destination,selected,modes,links});
 };
 function accept(result:ModelCommandResult,frozen:ModelCommand,destination:AdoptionDestination){
  setPending(null);
  if(result.state==='unknown'){setPending({command:frozen,phase:'unknown',destination});setWriteNotice('提交结果尚未确认。请核对原操作，核对前不会再次提交。');return;}
  if(result.state==='rejected'||result.state==='conflict'){
   const specific=result.state==='conflict'?adoptionConflictError(result.code,destination):adoptionError(result.code),message=specific||modelError({code:result.code});
   setWriteError(message);setWriteNotice('服务已明确拒绝此操作，候选选择与关联配置已保留。');
   setTargetConflict(result.state==='conflict'&&(result.code==='REVISION_CONFLICT'||result.code==='MODEL_NOT_ACTIVE'));
   if(result.code==='FORBIDDEN'){setForbidden(true);setWriteError('当前账号没有本体写入权限，无法采纳识别候选。请联系管理员。');}
   return;
  }
  setWriteNotice(`已写入内核 draft（内部修订 ${result.receipt.revision}），尚未发布。${destination.kind==='new-type'?`请在下方发布新对象类型“${destination.name}”（${destination.modelId}）的首个用户版本 ${destination.baseVersion}。`:`请在下方发布“${destination.name}”的下一个用户版本。`}`);
  setAdoptionDestination(destination);
  setAdoptionCommitted(true);setPublishError('');setPublishNotice('');
  setWriteError('');setSelected(new Set());setModes({});setLinks({});
 }
 /**
  * Data-center registration for the selected object type. The file rows and their exact dataset
  * identity are registered as type sources in an internal draft; adoption can then link them.
  * Uses only the same-origin host routes with the current session (no identity headers).
  */
 async function registerSourcesNow(){
  if(!task||!selectedTarget||pendingDraftMark)return;
  const chosen=task.files.filter(file=>file.status==='parsed').map(file=>({fileId:file.id,sheets:file.tables.map(table=>table.sheet),includeDocument:file.blocks.length>0})).filter(file=>file.sheets.length>0||file.includeDocument);
  if(!chosen.length){setRegistrationError('该任务没有已解析的文件工作表可登记。');return;}
  setRegistrationBusy(true);setRegistrationError('');setRegistrationNotice('');
  try{
   const contextResponse=await fetch('/metaontoos-platform/ontology-api/modeling/registration-context?typeId='+encodeURIComponent(selectedTarget.modelId),{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});
   let context:Record<string,unknown>;
   try{context=await contextResponse.json() as Record<string,unknown>;}catch{throw Error('登记上下文响应无效。');}
   if(!contextResponse.ok)throw Object.assign(Error(typeof context.message==='string'?context.message:'登记上下文暂不可用。'),{status:contextResponse.status,code:typeof context.code==='string'?context.code:'REGISTRATION_CONTEXT_UNAVAILABLE'});
   if(typeof context.modelRevision!=='number'||typeof context.modelDigest!=='string')throw Error('登记上下文缺少内核修订或摘要，请刷新后重试。');
   const body={requestId:crypto.randomUUID(),taskId:task.id,taskRevision:task.revision,typeId:selectedTarget.modelId,modelRevision:context.modelRevision,modelDigest:context.modelDigest,workspaceRevision:typeof context.workspaceRevision==='number'?context.workspaceRevision:context.revision,files:chosen};
   const response=await fetch('/metaontoos-platform/data-api/registrations',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify(body)});
   let value:Record<string,unknown>;
   try{value=await response.json() as Record<string,unknown>;}catch{throw Error('登记响应无效。');}
   if(!response.ok)throw Object.assign(Error(typeof value.message==='string'?value.message:'文件来源登记失败。'),{status:response.status,code:typeof value.code==='string'?value.code:'REGISTRATION_FAILED'});
   const kernel=isRecord(value.kernel)?value.kernel:null;
   const draftVersion=kernel&&typeof kernel.version==='string'?kernel.version:'';
   setRegistrationNotice(`已把 ${chosen.length} 个文件工作表登记到目标对象类型${draftVersion?`（内部草稿 ${draftVersion}）`:''}。`);
   // The registration advances the task revision; re-read so the next adoption is checked against
   // the current task rather than the pre-registration copy.
   if(service){try{const latest=await service.get(task.id);setTask(latest);}catch{/* Adoption still re-reads the task server-side. */}}
  }catch(cause){
   const error=cause as {message?:unknown;code?:unknown;status?:unknown};
   setRegistrationError((typeof error.message==='string'&&error.message)||'文件来源登记失败，请重试。');
  }finally{setRegistrationBusy(false);}
 }
 /**
  * Promote the internal adoption draft into a user version and publish it. The remembered adoption
  * destination decides the version: a newly adopted type's first user version is 1.0, an existing
  * type moves from nextVersion(current). The draft is the only model head that carries the
  * registered sources and adopted bindings; publishing a new version is what makes them active for
  * data-center consumers. After a committed publish the consumed auto-* draft is marked as promoted
  * so later adoption/registration never reuse it as head.
  */
 async function publishAdoptionNow(){
  if(!kernel||!adoptionDestination)return;
  const destination=adoptionDestination;
  setPublishing(true);setPublishError('');setPublishNotice('');
  try{
   // Collect every auto-* draft of this modelId in directory order and read each definition:
   // consumed (promoted) drafts stay as immutable history, so the first directory entry is not
   // necessarily the live head. Never guess among unreadable, missing or multiple live drafts.
   const autoEntries:ModelDirectoryItem[]=[];
   let directoryTruncated=false;
   for(let page=1;page<=targetTypePageLimit;page++){
    const directory=await kernel.models({page,pageSize:targetTypePageSize});
    autoEntries.push(...autoDraftEntriesForModel(directory.items,destination.modelId));
    const totalPages=Math.max(1,directory.pagination.totalPages);
    if(page>=totalPages)break;
    if(page===targetTypePageLimit)directoryTruncated=true;
   }
   if(directoryTruncated)throw Error('内核模型目录超过 2000 个版本，无法完整确认该对象类型的可写内部草稿；请先审计内核模型目录。');
   const readAutoDrafts:{version:string;definition:ModelDefinition;revision:number;record:ModelRecord}[]=[];
   for(const entry of autoEntries){
    let record:ModelRecord|null;
    try{record=await kernel.model(destination.modelId,entry.version);}catch{record=null;}
    if(!record||record.status!=='draft')throw Error(`读取内部草稿 ${entry.version} 失败或内容不可用，无法确认它是否已消耗，不能猜测可写草稿；请刷新目录或审计内核草稿后再试。`);
    readAutoDrafts.push({version:entry.version,definition:record.definition,revision:record.revision,record});
   }
   const liveSelection=selectLiveAutoDraft(readAutoDrafts);
   if(!liveSelection.ok){
    if(liveSelection.reason==='none')throw Error(`未找到${destination.kind==='new-type'?`新对象类型“${destination.name}”（${destination.modelId}）`:'该对象类型'}的可写内部采纳草稿（不存在，或现有 auto-* 草稿均已被标记为已提升/已消耗）；旧草稿不会再次发布，请先完成${destination.kind==='new-type'?'新的采纳':'来源登记与采纳'}。`);
    throw Error(`发现该对象类型存在 ${liveSelection.versions.length} 个可写的内部 auto-* 草稿（${liveSelection.versions.join('、')}），无法确定要发布哪一个；请先审计内核模型目录，不会猜测旧草稿。`);
   }
   const draftVersion=liveSelection.draft.version;
   const draft=liveSelection.draft.record;
   // `model()` throws for an absent version instead of returning null, so probe with an explicit
   // 404 → absent mapping; otherwise the first free version would abort the promotion.
   const readVersion=async(version:string)=>{try{return await kernel.model(destination.modelId,version);}catch(error){if((error as {status?:number}).status===404)return null;throw error;}};
   const publishDraft=async(version:string,expectedRevision:number)=>{
    const result=await kernel.command({operationId:crypto.randomUUID(),expectedRevision,kind:'publishModel',payload:{modelId:destination.modelId,version}});
    if(result.state!=='committed')throw Object.assign(Error(modelError({code:result.state==='conflict'?result.code:'MODEL_PUBLISH_REJECTED'})),{code:result.state==='conflict'?result.code:undefined});
   };
   const finishPublish=async(targetVersion:string)=>{
    // The published user version is now authoritative. Mark the consumed auto-* draft through the
    // ordinary saveModel path using the initially read draft revision. A marking failure never
    // turns publish success into an error: it warns, keeps the exact frozen command for retry and
    // asks for an audit before later adoption. Never retry with a newer draft revision.
    const markCommand:Extract<ModelCommand,{kind:'saveModel'}>={
     operationId:crypto.randomUUID(),expectedRevision:draft.revision,kind:'saveModel',
     payload:{...draft.definition,sections:{...(draft.definition.sections??{}),internalDraft:{status:'promoted',promotedVersion:targetVersion,promotedAt:new Date().toISOString()}}},
    };
    const baseNotice=destination.kind==='new-type'
     ?`已发布新对象类型“${destination.name}”（${destination.modelId}）的首个用户版本 ${targetVersion}。它已出现在“采纳去向”的已有类型中，可继续选择它关联已有对象或采纳关系、语义候选。`
     :`已把采纳草稿发布为 ${destination.name} 的新版本 ${targetVersion}，来源与绑定随版本生效。`;
    let markResult:ModelCommandResult;
    try{markResult=await kernel.command(structuredClone(markCommand));}catch{markResult={state:'unknown',operationId:markCommand.operationId,reconciliationRequired:true};}
    if(!commandResult(markResult,markCommand.operationId,markCommand))markResult={state:'unknown',operationId:markCommand.operationId,reconciliationRequired:true};
    let alreadyMarked=false;
    if(markResult.state!=='committed'){
     try{const latest=await kernel.model(destination.modelId,draftVersion);alreadyMarked=hasPromotedMarker(latest?.definition,targetVersion);}catch{alreadyMarked=false;}
    }
    if(markResult.state==='committed'||alreadyMarked){
     setPublishNotice(`${baseNotice} 旧内部草稿 ${draftVersion} 已标记为已提升（promoted），后续采纳/登记不会复用该草稿。`);
     setDraftMarkWarning('');setPendingDraftMark(null);
    }else{
     const failure=draftMarkFailureReason(markResult);
     setPublishNotice(baseNotice);
     setPendingDraftMark({command:markCommand,draftVersion,targetVersion});
     setDraftMarkWarning(`已发布成功，但旧内部草稿未标记，后续采纳前需审计。草稿 ${draftVersion}（原修订 ${draft.revision}）标记失败：${failure}。${markResult.state==='conflict'?'草稿可能已被并发修改；不会自动改用新修订写入，请先审计旧草稿。':'原操作已保留，可稍后重试标记。'}完成审计或重试标记前，不能继续采纳或登记来源。`);
    }
    setAdoptionCommitted(false);setAdoptionDestination(null);setWriteNotice('');setPublishError('');
    if(destination.kind==='new-type')setSelectedDestinationId(destination.modelId);
    retryTargetTypes();
   };
   if(destination.kind==='new-type'){
    // A new type's first user version is exactly 1.0; never silently skip to 1.1.
    const targetVersion=destination.baseVersion;
    const existing=await readVersion(targetVersion);
    if(existing){
     if(existing.status==='draft'&&promotedDefinitionMatches(existing.definition,draft.definition,targetVersion)){
      await publishDraft(targetVersion,existing.revision);
      await finishPublish(targetVersion);
      return;
     }
     if(existing.status==='published'&&promotedDefinitionMatches(existing.definition,draft.definition,targetVersion)){
      // A previous publish response was lost after the kernel committed. The published user
      // version with exactly this content is authoritative; only finish the promotion mark.
      await finishPublish(targetVersion);
      return;
     }
     throw Error(`新对象类型“${destination.name}”（${destination.modelId}）已存在内容不同的用户版本 ${targetVersion}，不能再次作为首个版本发布；请重新读取目标类型目录核对后再操作。`);
    }
    const save=await kernel.command({operationId:crypto.randomUUID(),expectedRevision:0,kind:'saveModel',payload:{...draft.definition,version:targetVersion}});
    if(save.state!=='committed')throw Object.assign(Error(modelError({code:save.state==='conflict'?save.code:'MODEL_SAVE_REJECTED'})),{code:save.state==='conflict'?save.code:undefined});
    await publishDraft(targetVersion,save.receipt.revision);
    await finishPublish(targetVersion);
    return;
   }
   let targetVersion=nextVersion(destination.baseVersion);
   for(let attempt=0;attempt<20;attempt++){
    const existing=await readVersion(targetVersion);
    if(!existing)break;
    if(existing.status==='draft'&&promotedDefinitionMatches(existing.definition,draft.definition,targetVersion)){
     await publishDraft(targetVersion,existing.revision);
     await finishPublish(targetVersion);
     return;
    }
    if(existing.status==='published'&&promotedDefinitionMatches(existing.definition,draft.definition,targetVersion)){
     // Idempotent retry after a lost publish response: never allocate or publish a second copy.
     await finishPublish(targetVersion);
     return;
    }
    if(attempt===19)throw Error(`该对象类型的用户版本已占用到 ${targetVersion}，未能找到可写入的新版本；请刷新目录核对。`);
    targetVersion=nextVersion(targetVersion);
   }
   const save=await kernel.command({operationId:crypto.randomUUID(),expectedRevision:0,kind:'saveModel',payload:{...draft.definition,version:targetVersion}});
   if(save.state!=='committed')throw Object.assign(Error(modelError({code:save.state==='conflict'?save.code:'MODEL_SAVE_REJECTED'})),{code:save.state==='conflict'?save.code:undefined});
   await publishDraft(targetVersion,save.receipt.revision);
   await finishPublish(targetVersion);
  }catch(cause){
   const error=cause as {message?:unknown};
   setPublishError((typeof error.message==='string'&&error.message)||'发布采纳结果失败，请重试。');
  }finally{setPublishing(false);}
 }
 async function retryDraftMark(){
  if(!kernel||!pendingDraftMark||markingDraft)return;
  const pendingMark=pendingDraftMark;
  setMarkingDraft(true);
  let result:ModelCommandResult;
  try{result=await kernel.command(structuredClone(pendingMark.command));}catch{result={state:'unknown',operationId:pendingMark.command.operationId,reconciliationRequired:true};}
  if(!commandResult(result,pendingMark.command.operationId,pendingMark.command))result={state:'unknown',operationId:pendingMark.command.operationId,reconciliationRequired:true};
  let alreadyMarked=false;
  if(result.state!=='committed'){
   try{const latest=await kernel.model(pendingMark.command.payload.modelId,pendingMark.draftVersion);alreadyMarked=hasPromotedMarker(latest?.definition,pendingMark.targetVersion);}catch{alreadyMarked=false;}
  }
  if(result.state==='committed'||alreadyMarked){
   setPendingDraftMark(null);setDraftMarkWarning('');
   setPublishNotice(notice=>`${notice} 旧内部草稿 ${pendingMark.draftVersion} 已标记为已提升（promoted），后续采纳/登记不会复用。`);
  }else{
   const failure=draftMarkFailureReason(result);
   setDraftMarkWarning(`已发布成功，但旧内部草稿未标记，后续采纳前需审计。草稿 ${pendingMark.draftVersion}（原修订 ${pendingMark.command.expectedRevision}）重试标记失败：${failure}。${result.state==='conflict'?'草稿可能已被并发修改；不会自动改用新修订写入，请先审计旧草稿。':'原操作已保留，可稍后重试。'}完成审计或重试标记前，不能继续采纳或登记来源。`);
  }
  setMarkingDraft(false);
 }
 async function submit(){
  if(!kernel||!task)return;
  const destination=currentDestination();
  if(!destination||issues.length>0)return;
  const command=buildCommand();if(!command)return;
  let frozen:ModelCommand;try{frozen=prepareModelCommand(command);}catch(cause){setWriteError(cause instanceof Error?cause.message:'采纳请求不完整，请核对选择。');return;}
  setConfirming(false);setWriteError('');setTargetConflict(false);setWriteNotice('正在提交采纳请求…');setPublishNotice('');setPublishError('');
  setPending({command:frozen,phase:'sending',destination});
  let result:ModelCommandResult;try{result=await kernel.command(structuredClone(frozen));}catch{result={state:'unknown',operationId:frozen.operationId,reconciliationRequired:true};}
  if(!commandResult(result,frozen.operationId,frozen)){accept({state:'unknown',operationId:frozen.operationId,reconciliationRequired:true},frozen,destination);return;}
  accept(result,frozen,destination);
 }
 async function reconcile(){
  if(!kernel||!pending||pending.phase!=='unknown')return;
  let marker:unknown;
  try{marker=await kernel.operation(pending.command.operationId);}catch{marker=null;}
  const operation=marker as {operationId?:string;result?:ModelCommandResult}|null;
  if(!operation||!operation.result||!commandResult(operation.result,pending.command.operationId,pending.command)){setWriteNotice('操作标记尚未确认。保留原操作，请稍后继续核对。');return;}
  if(operation.result.state!=='committed'){setWriteNotice('操作标记未确认提交成功，仍需核对原操作。');return;}
  accept(operation.result,pending.command,pending.destination);
 }
 /** Re-read the type directory after a failed/stale read; a 409 must never be retried blindly. */
 function retryTargetTypes(){setWriteError('');setTargetConflict(false);setTargetTypeAttempt(value=>value+1);}
 function setSource(candidateId:string,fileId:string,sheet:string,patch:Partial<AdoptionLinkSource>){
  setLinks(current=>{const link=current[candidateId];if(!link)return current;return {...current,[candidateId]:{...link,sources:link.sources.map(source=>source.fileId===fileId&&source.sheet===sheet?{...source,...patch}:source)}};});
 }
 function linkEditor(candidate:RecognitionCandidate):React.ReactNode{
   if(candidate.kind!=='object'||!adoptionAvailable||creatingNewType)return undefined;
   const mode=modes[candidate.id]??'create',link=links[candidate.id],objects=linkTargetObjects(targets),properties=candidateProperties(candidate),sourceOptions=linkCandidateSources(candidate,task!);
   if(mode!=='link-existing')return <label className="moo-recognition-adopt-choice">采纳方式<select aria-label={`采纳方式 ${candidate.id}`} value={mode} onChange={event=>{const value=event.target.value as 'create'|'link-existing';setModes(current=>({...current,[candidate.id]:value}));if(value==='link-existing'&&!link)setLinks(current=>({...current,[candidate.id]:blankLink(candidate,task!,objects[0]?.id??'',targets)}));}}><option value="create">新建对象（已有类型不支持，请改用新建独立本体或关联已有对象）</option><option value="link-existing">采纳并关联已有对象</option></select></label>;
  const target=objects.find(object=>object.id===link?.targetObjectId),targetProps=sourceTargetProperties(target),available=link?linkProblems(candidate,link,targets,task!):[];
  return <div className="moo-recognition-link" role="group" aria-label={`关联已有对象 ${candidate.id}`}>
    <label className="moo-recognition-adopt-choice">采纳方式<select aria-label={`采纳方式 ${candidate.id}`} value={mode} onChange={event=>{const value=event.target.value as 'create'|'link-existing';setModes(current=>({...current,[candidate.id]:value}));if(value==='create')setLinks(current=>{const next={...current};delete next[candidate.id];return next;});}}><option value="create">新建对象（已有类型不支持，请改用新建独立本体或关联已有对象）</option><option value="link-existing">采纳并关联已有对象</option></select></label>
   <label className="moo-recognition-adopt-choice">已有关联对象<select aria-label={`关联目标对象 ${candidate.id}`} value={link?.targetObjectId??''} onChange={event=>setLinks(current=>({...current,[candidate.id]:blankLink(candidate,task!,event.target.value,targets)}))}><option value="">选择目标对象类型中的对象</option>{objects.map(object=><option key={object.id} value={object.id}>{object.name}（来源属性 {object.properties.filter(property=>property.origin==='source').length}）</option>)}</select></label>
   {target&&link?link.sources.map(source=>{const known=sourceOptions.find(item=>item.fileId===source.fileId&&item.sheet===source.sheet),fields=known?.columns??[];return <fieldset key={`${source.fileId}:${source.sheet}`} aria-label={`关联来源 ${candidate.id} ${source.fileId} ${source.sheet}`}>
    <legend>{known?.name||source.fileId} / {source.sheet} · 候选原始证据工作表 <button type="button" aria-label={`移除来源 ${candidate.id} ${source.fileId} ${source.sheet}`} disabled={link.sources.length<=1} onClick={()=>setLinks(current=>{const currentLink=current[candidate.id];if(!currentLink)return current;return {...current,[candidate.id]:{...currentLink,sources:currentLink.sources.filter(item=>!(item.fileId===source.fileId&&item.sheet===source.sheet))}};})}>移除来源</button></legend>
    <label className="moo-recognition-adopt-choice">来源标识字段<select aria-label={`来源标识字段 ${candidate.id} ${source.fileId} ${source.sheet}`} value={source.sourceKey} onChange={event=>{
     const value=event.target.value;
     setLinks(current=>{const currentLink=current[candidate.id];if(!currentLink)return current;return {...current,[candidate.id]:{...currentLink,sources:currentLink.sources.map(item=>item.fileId===source.fileId&&item.sheet===source.sheet?{...item,sourceKey:value,mappings:item.mappings.map(mapping=>mapping.sourceField?mapping:{...mapping,sourceField:mapping.candidatePropertyId===item.mappings[0]?.candidatePropertyId?value:mapping.sourceField})}:item)}};});
    }}><option value="">选择工作表列</option>{fields.map(field=><option key={field} value={field}>{field}</option>)}</select></label>
    {source.mappings.map((mapping,index)=><div className="moo-recognition-link-row" key={index}>
     <select aria-label={`候选属性 ${candidate.id} ${source.fileId} ${source.sheet} ${index}`} value={mapping.candidatePropertyId} onChange={event=>setSource(candidate.id,source.fileId,source.sheet,{mappings:source.mappings.map((item,position)=>position===index?{...item,candidatePropertyId:event.target.value}:item)})}><option value="">候选属性</option>{properties.map(property=><option key={property.id} value={property.id}>{property.name}（{property.type}）</option>)}</select>
     <select aria-label={`目标属性 ${candidate.id} ${source.fileId} ${source.sheet} ${index}`} value={mapping.targetPropertyId} onChange={event=>setSource(candidate.id,source.fileId,source.sheet,{mappings:source.mappings.map((item,position)=>position===index?{...item,targetPropertyId:event.target.value}:item)})}><option value="">目标来源属性</option>{targetProps.map(property=><option key={property.id} value={property.id}>{property.name}（{property.type}）</option>)}</select>
     <select aria-label={`来源字段 ${candidate.id} ${source.fileId} ${source.sheet} ${index}`} value={mapping.sourceField} onChange={event=>setSource(candidate.id,source.fileId,source.sheet,{mappings:source.mappings.map((item,position)=>position===index?{...item,sourceField:event.target.value}:item)})}><option value="">来源字段</option>{fields.map(field=><option key={field} value={field}>{field}</option>)}</select>
     <button type="button" aria-label={`移除映射 ${candidate.id} ${index}`} onClick={()=>setSource(candidate.id,source.fileId,source.sheet,{mappings:source.mappings.filter((_,position)=>position!==index)})}>移除映射</button>
    </div>)}
    <button type="button" aria-label={`添加映射 ${candidate.id} ${source.fileId} ${source.sheet}`} disabled={source.mappings.length>=50} onClick={()=>setSource(candidate.id,source.fileId,source.sheet,{mappings:[...source.mappings,{candidatePropertyId:'',targetPropertyId:'',sourceField:''}]})}>添加属性映射</button>
   </fieldset>;}) : <p className="moo-object-muted">请选择目标对象；来源文件/工作表来自该候选的真实表格证据（当前 {sourceOptions.length} 个）。</p>}
   {target&&link&&link.sources.length<Math.min(sourceOptions.length,10)&&<label className="moo-recognition-adopt-choice">添加来源工作表<select aria-label={`添加来源 ${candidate.id}`} value="" onChange={event=>{const option=sourceOptions.find(item=>JSON.stringify([item.fileId,item.sheet])===event.target.value);if(!option)return;setLinks(current=>{const currentLink=current[candidate.id];if(!currentLink||currentLink.sources.length>=10)return current;return {...current,[candidate.id]:{...currentLink,sources:[...currentLink.sources,{fileId:option.fileId,sheet:option.sheet,sourceKey:'',mappings:seedRequiredMappings(candidate,target,properties)}]}};});}}><option value="">选择候选证据中的其他工作表</option>{sourceOptions.filter(option=>!link.sources.some(source=>source.fileId===option.fileId&&source.sheet===option.sheet)).map(option=><option key={`${option.fileId}:${option.sheet}`} value={JSON.stringify([option.fileId,option.sheet])}>{option.name} / {option.sheet}</option>)}</select></label>}
   {available.length>0&&<ul className="moo-recognition-link-issues" role="alert">{available.map((issue,index)=><li key={index}>{issue}</li>)}</ul>}
  </div>;
 }
 const disabledReason=!service?'识别服务尚未接入。':!kernel?'缺少内核服务，不能采纳候选。':forbidden?'当前账号没有本体写入权限。':pendingDraftMark?'旧内部草稿尚未标记为已提升，后续采纳前请先重试标记或审计旧草稿。':targetTypeLoading?'正在读取内核对象类型目录…':targetTypeError?'目标对象类型目录读取失败，暂不能采纳候选。':!destinationChosen?'请选择采纳去向。':'';
 const candidateCount=task?.candidates.length??0;

  return <dialog ref={dialog} role="dialog" aria-modal="true" aria-labelledby="recognition-tool-title" className="moo-object-fullscreen moo-recognition moo-recognition-readonly moo-recognition-overlay" data-testid="ontology-recognition" onCancel={event=>{event.preventDefault();onClose();}}>
   <header className="moo-flow-header"><div><p className="moo-object-eyebrow">本体中心 · 文件辅助建模</p><h1 id="recognition-tool-title">识别候选审核</h1><p>读取识别任务的文件、候选定义与来源证据；采纳只经内核模型变更命令写入内部 draft，不自动发布。可把单个对象候选新建为独立本体，或选择已有类型关联已有对象；采纳后在本面板显式发布为新版本。</p></div><button type="button" aria-label="关闭识别审核" className="moo-recognition-close" onClick={onClose}>×</button></header>
  <div className="moo-flow-body moo-recognition-body">
   <aside className="moo-recognition-tasks"><h2>识别任务</h2><p className="moo-object-muted">任务与候选数据来自识别服务，模型写入走内核命令。</p>
    {service&&<section className="moo-recognition-upload" aria-label="上传识别文件">
     <div className="moo-recognition-upload-head"><h3>上传文档识别</h3><span>从文件开始建模</span></div>
     <label className={'moo-recognition-dropzone'+(uploadDrag?' is-dragging':'')} onDragOver={event=>{event.preventDefault();setUploadDrag(true);}} onDragLeave={()=>setUploadDrag(false)} onDrop={event=>{event.preventDefault();setUploadDrag(false);chooseUploadFiles(Array.from(event.dataTransfer?.files??[]));}}>
      <input key={uploadInputKey} className="moo-recognition-file-input" type="file" multiple accept=".xlsx,.csv,.docx,.pdf" aria-label="选择识别文件" disabled={uploading} onChange={event=>chooseUploadFiles(Array.from(event.target.files??[]))}/>
      <span className="moo-recognition-dropzone-icon" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4m0 0 4 4m-4-4L8 8"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg></span>
      <strong>选择或拖拽识别文件</strong>
      <small>支持 .xlsx/.csv/.docx/.pdf</small>
      <small>1–4 个文件 · 单文件 ≤8 MiB · 合计 ≤16 MiB</small>
     </label>
     {uploadFiles.length>0&&<p role="status" className="moo-recognition-upload-selected">已选择 {uploadFiles.length} 个文件：{uploadFiles.map(file=>file.name).join('、')}</p>}
     <button type="button" className="moo-recognition-upload-go" disabled={!uploadFiles.length||uploading} title={!uploadFiles.length?'请先选择 1–4 个识别文件':undefined} onClick={()=>void uploadFilesNow()}>{uploading?'正在上传并解析…':'上传并解析'}</button>
     <p className="moo-recognition-upload-hint">上传后自动解析并生成识别任务；未完成的任务保留在识别任务列表中。</p>
     {uploadError&&<p role="alert" className="moo-object-error moo-recognition-alert is-error">{uploadError}</p>}
     {uploadNotice&&<p role="status" className="moo-object-notice moo-recognition-alert is-success">{uploadNotice}</p>}
    </section>}
    {!service&&<p className="moo-object-muted">识别服务尚未接入。</p>}
    {service&&listError&&<div><p role="alert" className="moo-object-error">{listError}</p><button type="button" onClick={()=>setAttempt(value=>value+1)}>重试读取任务列表</button></div>}
    {service&&tasks.length===0&&listSettled&&!loading&&!listError&&<p className="moo-object-muted">暂无可审核的识别任务。</p>}
    {tasks.map(item=><button key={item.id} type="button" aria-pressed={activeId===item.id} onClick={()=>open(item.id)}><span>{taskTitle(item)}<small>{taskStatusNames[item.status]??item.status} · 修订 {item.revision}</small></span></button>)}
   </aside>
   <main className="moo-recognition-main">
    {!service&&<section className="moo-object-empty" role="status"><h2>识别服务尚未接入</h2><p>当前会话没有可用的识别服务，无法读取任务与候选；接入后此面板会读取识别任务、候选定义与证据，并可通过内核采纳命令写入 draft。</p></section>}
    {service&&loading&&<p role="status">正在读取识别任务…</p>}
    {service&&!loading&&error&&<div><p role="alert" className="moo-object-error">{error}</p><button type="button" onClick={()=>setAttempt(value=>value+1)}>重新读取识别任务</button></div>}
    {service&&!loading&&!error&&!task&&<section className="moo-object-empty" role="status"><h2>选择一个识别任务</h2><p>从左侧选择任务查看文件、候选定义与来源证据。也可以用 #ontology-recognition=&lt;taskId&gt; 直接打开。</p></section>}
    {service&&task&&<>
     <header className="moo-object-section-heading"><div><h2>{taskTitle(task)}</h2><p role="status"><span className="moo-object-tag">{taskStatusNames[task.status]??task.status}</span> <span className="moo-object-tag" data-testid="recognition-candidate-count">{candidateReviewSummary(candidateCount)}</span> 任务修订 {task.revision} · 目标本体修订 {task.targetModelRevision} · 更新于 {task.updatedAt}</p></div></header>
     <section className="moo-recognition-analysis" aria-label="AI 分析">
      <div><h2>AI 分析</h2><p className="moo-object-muted">文件已解析。确认文件与表格无误后开始 AI 分析，生成业务对象、关系与语义口径候选；分析只生成候选，不会直接写入模型。</p></div>
      <div className="moo-object-actions">
       {task.status==='running'?<span role="status" className="moo-object-notice">AI 正在分析，通常需要 30–60 秒，完成前请勿关闭面板…</span>:<button type="button" className="model-primary" disabled={analysisBusy||task.files.length===0||task.files.some(file=>file.status!=='parsed')} title={task.files.some(file=>file.status!=='parsed')?'存在未成功解析的文件，请先重新上传。':undefined} onClick={()=>void analyzeNow()}>{analysisBusy?'正在启动…':task.status==='ready'?'重新分析':'开始 AI 分析'}</button>}
       <button type="button" disabled={analysisBusy} onClick={()=>void refreshTask()}>刷新任务</button>
      </div>
      {analysisError&&<p role="alert" className="moo-object-error moo-recognition-alert is-error">{analysisError}</p>}
      {analysisNotice&&<p role="status" className="moo-object-notice moo-recognition-alert is-success">{analysisNotice}</p>}
     </section>
     <section className="moo-recognition-adoption" aria-label="采纳候选">
 <div><h3>本体变更摘要</h3><p className="moo-object-muted">先选择采纳去向：可把单个对象候选“新建为独立本体”（ADR 0024：一个本体就是一个对象类型），写入以候选定义标识命名的独立内核 auto-* draft，仅包含该对象类型；也可选择已有已发布对象类型，把对象候选“关联已有对象”并登记来源绑定（不改写目标对象定义），或采纳关系/语义口径候选。采纳不会自动发布；完成后在本面板显式发布为新版本。候选未勾选按跳过记录。</p></div>
      {kernel&&<div className="moo-recognition-target-type">
       <label>采纳去向<select name="recognition-target-type" aria-label="采纳去向" value={selectedDestinationId} disabled={targetTypeLoading||Boolean(pending)||publishing} onChange={event=>{setSelectedDestinationId(event.target.value);setLinks({});setModes({});setConfirming(false);setTargetConflict(false);setRegistrationNotice('');setRegistrationError('');}}>
        <option value="">请选择采纳去向</option>
        <option value={NEW_TYPE_DESTINATION}>新建为独立本体（来自单个对象候选）</option>
        {targetTypes.map(type=><option key={type.modelId} value={type.modelId}>已有类型：{type.name}</option>)}
       </select></label>
       {targetTypeLoading&&<p role="status" className="moo-object-muted">正在读取内核对象类型目录…</p>}
       {targetTypeTruncated&&!targetTypeError&&<p className="moo-object-muted">内核目录版本超过 2000 个，仅列出了前 40 页中的对象类型。</p>}
       {!targetTypeLoading&&!targetTypeError&&targetTypes.length===0&&<p role="status" className="moo-object-muted">内核目录中还没有已发布且生效的对象类型。可选择“新建为独立本体（来自单个对象候选）”，采纳并发布后即可在此选择新类型。</p>}
       {creatingNewType?<p role="status" className="moo-object-muted">新建独立本体：只采纳 1 个“新建对象”候选，内核以该候选的定义标识作为新对象类型的本体标识，写入只含该对象类型的 auto-* 草稿；发布后首个用户版本为 1.0。</p>:selectedTarget?<p role="status" className="moo-object-muted">目标对象类型：{selectedTarget.name}（{selectedTarget.modelId}）· 版本 {selectedTarget.version} · 已发布生效修订 {selectedTarget.revision}。</p>:<p className="moo-object-muted">请选择采纳去向：可把单个对象候选“新建为独立本体”，或选择已有类型关联已有对象。未选择前不会写入任何模型。</p>}
      </div>}
      {targetTypeError&&<div><p role="alert" className="moo-object-error">{targetTypeError}</p><button type="button" onClick={retryTargetTypes}>重试读取目标类型</button></div>}
      {targetsError&&<p role="alert" className="moo-object-error">{targetsError}</p>}
      {task&&selectedTarget&&kernel&&<section className="moo-recognition-source-registration" aria-label="文件来源登记">
       <p className="moo-object-muted">关联已有对象前，先把任务中已解析的文件/工作表登记为目标对象类型的来源。登记只写内部草稿，不发布。</p>
       <button type="button" disabled={registrationBusy||Boolean(pending)||Boolean(pendingDraftMark)} onClick={()=>void registerSourcesNow()}>{registrationBusy?'正在登记文件来源…':'登记当前文件来源'}</button>
       {registrationError&&<p role="alert" className="moo-object-error">{registrationError}</p>}
       {registrationNotice&&<p role="status" className="moo-object-notice">{registrationNotice}</p>}
      </section>}
      {disabledReason&&<p className="moo-object-notice" role="status">{disabledReason}</p>}
      {pending?.phase==='unknown'&&<div className="moo-object-notice"><p role="alert">提交结果尚未确认，请核对原操作；核对前不会再次提交。</p><button type="button" onClick={()=>void reconcile()}>核对原操作</button></div>}
      {writeError&&<div><p role="alert" className="moo-object-error">{writeError}</p>{targetConflict&&<button type="button" onClick={retryTargetTypes}>重新读取目标类型</button>}</div>}
      {writeNotice&&<p role="status" className="moo-object-notice">{writeNotice}</p>}
      {adoptionCommitted&&adoptionDestination&&<div className="moo-recognition-publish-adoption">
       <p role="status" className="moo-object-notice">{adoptionDestination.kind==='new-type'?`采纳结果已写入新对象类型“${adoptionDestination.name}”（${adoptionDestination.modelId}）的独立内部草稿。发布将创建该类型的首个用户版本 ${publishVersion(adoptionDestination)}，仅包含该对象类型，不会影响其他本体。`:`采纳结果已写入已有对象类型“${adoptionDestination.name}”（${adoptionDestination.modelId}）的内部草稿。发布将创建下一个用户版本 ${publishVersion(adoptionDestination)}（当前 ${adoptionDestination.baseVersion}），来源与绑定随版本生效。`}</p>
       <button type="button" disabled={publishing||Boolean(pending)||markingDraft} onClick={()=>void publishAdoptionNow()}>{publishing?'正在发布采纳结果…':adoptionDestination.kind==='new-type'?`发布为新对象类型“${adoptionDestination.name}”的首个版本 ${publishVersion(adoptionDestination)}`:'发布采纳结果为新版本'}</button>
      </div>}
      {publishError&&<p role="alert" className="moo-object-error">{publishError}</p>}
      {publishNotice&&<p role="status" className="moo-object-notice moo-recognition-publish-notice">{publishNotice}</p>}
      {draftMarkWarning&&<div className="moo-object-notice" role="alert"><p>{draftMarkWarning}</p>{pendingDraftMark&&<button type="button" disabled={markingDraft} onClick={()=>void retryDraftMark()}>{markingDraft?'正在重试标记旧内部草稿…':'重试标记旧内部草稿'}</button>}</div>}
      <p className="moo-object-muted">已选择采纳 {adopted.length} / {candidateCount} 个候选；其中关联已有对象 {linkStates().length} 个。</p>
      {issues.length>0&&<ul className="moo-recognition-link-issues" role="alert">{[...new Set(issues)].map((issue,index)=><li key={index}>{issue}</li>)}</ul>}
      <button type="button" disabled={!adoptionAvailable||!destinationChosen||!adopted.length||Boolean(pending)||issues.length>0} title={disabledReason||(issues.length?'请先处理采纳配置问题':undefined)} onClick={()=>setConfirming(true)}>核对采纳变更（{adopted.length}）</button>
     </section>
     {task.error&&<p className="moo-object-error" role="alert">{task.error.code}：{task.error.message}</p>}
     <section aria-label="识别任务状态"><h2>任务状态</h2>
      {provenanceNotice&&<p className="moo-object-notice" role="status" data-testid="recognition-failed-run-candidates">{provenanceNotice}</p>}
      <div className="moo-recognition-summary"><span>文件 {task.files.length}</span><span>候选项 {candidateCount}</span><span>分析运行 {task.runs.length}</span><span>待确认问题 {task.questions.length}</span><span>{task.workflow?.status==='completed'?'已入库':'未完成'}</span></div></section>
     <section aria-label="识别文件"><h2>文件</h2>{task.files.length?task.files.map(file=>fileSummary(file)):<p className="moo-object-muted">该任务没有可读取的文件记录。</p>}</section>
     <section aria-label="识别候选"><h2>候选定义 <span className="moo-modeling-count">{candidateCount}</span></h2><p className="moo-object-muted">候选按对象、关系与语义口径分组呈现；采纳前须由业务人员核对定义与证据。</p>{candidateCount?<div className="moo-recognition-candidates">{task.candidates.map(candidate=>candidateCard(candidate,adoptionAvailable,selected.has(candidate.id),checked=>setSelected(current=>{const next=new Set(current);if(checked)next.add(candidate.id);else next.delete(candidate.id);return next;}),selected.has(candidate.id)?linkEditor(candidate):undefined))}</div>:<p className="moo-object-muted">该任务尚无候选定义。</p>}</section>
     {task.questions.length>0&&<section aria-label="待确认问题"><h2>待确认问题</h2><ul>{task.questions.map((question,index)=><li key={index}>{question}</li>)}</ul></section>}
    </>}
   </main>
  </div>
  <footer className="moo-flow-footer"><p className="moo-object-muted">采纳只经内核 adoptRecognitionCandidates 命令；不调用旧识别直写草稿接口。</p><button type="button" onClick={onClose}>关闭识别审核</button></footer>
  {confirming&&task&&destinationChosen&&<div className="model-dialog-backdrop"><section role="dialog" aria-modal="true" aria-label="确认采纳识别候选" className="model-dialog">
   <h2>确认采纳 {adopted.length} 个识别候选</h2>
   {creatingNewType
    ?<><p>新建独立本体 <strong>{newTypeCandidate?candidateTitle(newTypeCandidate):''}</strong>（标识 <strong>{newTypeCandidate?candidateDefinitionId(newTypeCandidate):''}</strong>）· 首个用户版本 <strong>1.0</strong> · 预期修订 <strong>0</strong>。</p>
      <p>将写入只包含该对象类型的独立内核内部草稿（auto-* draft），不会自动发布；采纳完成后可在本面板显式发布为该类型的首个版本 1.0。</p></>
    :<><p>目标对象类型 <strong>{selectedTarget?.name}</strong>（{selectedTarget?.modelId}）· 版本 {selectedTarget?.version} · 已发布生效修订 <strong>{selectedTarget?.revision}</strong>。</p>
      <p>将写入内核内部本体版本变更通道（auto-* draft），不会自动发布；采纳完成后可显式发布为新版本。</p></>}
   <ul>{summarize()}</ul>
   <p className="moo-object-muted">未勾选的 {candidateCount-adopted.length} 个候选按 skip 记录，不改变模型。</p>
   <div className="model-toolbar"><button type="button" autoFocus onClick={()=>setConfirming(false)}>取消采纳</button><button type="button" className="model-primary" onClick={()=>void submit()}>确认采纳并写入内核</button></div>
  </section></div>}
 </dialog>;
}
