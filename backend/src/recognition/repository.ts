import {createHash,randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {sql} from 'drizzle-orm';
import {OntologyRepository,type OntologyTransaction} from '../ontology/repository.ts';
import {DomainError,assertRevision,type OntologyModel} from '../ontology/domain.ts';
import {validateRecognitionResult,adoptRecognitionCandidates,keys,text,fingerprint,defaultRecognitionSelections} from './domain.ts';
import {resetRecognitionWorkflow,recognitionDraft} from './workflow.ts';
import {captureLocalSources} from '../ontology/local-sources.ts';
import {ensureFileBindings} from '../ontology/file-bindings.ts';
import {boundedRecognitionFile,persistParsedData,storedDataSet,assertStoredAssetEnabled} from '../data/file-store.ts';
import {buildRecognitionIndex,suggestRecognitionIndexFields} from './instance-index.ts';
import {loadEngineInput} from './engine-input.ts';
import type {ObjectStoreLike} from '../storage/object-store.ts';
import {legacyDigest} from '../shared/identity.ts';
import {validateLinkedData,resolveLinkDataSets} from './link-validation.ts';
import {kernelAdoptionSelections,hasLinkExisting} from './kernel-adoption-selection.ts';
import {restoreWorkbenchModelOrSynthesize} from '../ontology-kernel/model-projection.ts';
import type {RecognitionTask,RecognitionRun,RecognitionFile,RecognitionAnalysisResult,RecognitionAdoptionInput,RecognitionAdoptionResult,RecognitionSelection,SaveRecognitionDraftInput,BuildRecognitionIndexInput,SuggestRecognitionIndexInput,RecognitionIndexSuggestion} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import type {AdoptRecognitionCandidatesPayload,ModelDefinition,Receipt} from '../ontology-kernel/contracts.ts';
import type {InternalModelHead} from '../ontology-kernel/internal-model-writer.ts';
import type {CommittedInternalOperation,KernelAdoptionReceipt,RecognitionAdoptionPlan,StoredKernelAdoption} from './kernel-adoption-contracts.ts';
import policy from '../../../frontend/packages/workbench/src/contracts/recognition-policy.json' with {type:'json'};
export const recognitionAnalysisLeaseMs=policy.analysisTimeoutMs+60000;
const rows=<T>(value:unknown)=>value as T[];
const now=()=>new Date().toISOString();
function recover(task:RecognitionTask):RecognitionTask{
  if(task.status==='running'){
    const run=task.runs.find(run=>run.id===task.activeRunId);
    if(!run||Date.now()-Date.parse(run.startedAt)>recognitionAnalysisLeaseMs){
      const error={code:'ANALYSIS_INTERRUPTED',message:'分析进程中断或租约到期，原件已保留，请重新分析。'};task={...structuredClone(task),status:'interrupted',error};
      const active=task.runs.find(run=>run.id===task.activeRunId);if(active){active.status='interrupted';active.error=error;active.finishedAt=new Date(Date.parse(active.startedAt)+recognitionAnalysisLeaseMs).toISOString();}delete task.activeRunId;
    }
  }return task;
}
async function taskRow(tx:OntologyTransaction,workspace:string,id:string):Promise<RecognitionTask>{
  text(id,100);const result=rows<{payload:RecognitionTask}>(await tx.execute(sql`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${workspace} and id=${id} for update`));
  if(!result[0])throw new DomainError('识别任务不存在。',404,'NOT_FOUND');return recover(result[0].payload);
}
/** Same task read without the row lock: kernel-first planning must not take write locks. */
async function taskRowRead(tx:OntologyTransaction,workspace:string,id:string):Promise<RecognitionTask>{
  text(id,100);const result=rows<{payload:RecognitionTask}>(await tx.execute(sql`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${workspace} and id=${id}`));
  if(!result[0])throw new DomainError('识别任务不存在。',404,'NOT_FOUND');return recover(result[0].payload);
}
/** A stored adoption receipt must still identify a positive kernel (or legacy PG) revision. */
function storedAdoptionReceipt(result:unknown,taskId:string):Receipt|null{
  const value=result&&typeof result==='object'?result as Record<string,any>:{};
  const receipt=value.kernel?.receipt;
  if(receipt&&typeof receipt.revision==='number'&&Number.isSafeInteger(receipt.revision)&&receipt.revision>0)return {kind:'adoptRecognitionCandidates',entityId:taskId,revision:receipt.revision};
  const revision=value.snapshot?.revision;
  if(typeof revision==='number'&&Number.isSafeInteger(revision)&&revision>0)return {kind:'adoptRecognitionCandidates',entityId:taskId,revision};
  return null;
}
/**
 * Rebuilds the adopted entries from a committed kernel definition. No model is re-applied: the
 * candidate identities come from the immutable task, and link binding ids are read from the written
 * model. Used only when the PostgreSQL applied write failed after the kernel commit.
 */
function recoverAdopted(task:RecognitionTask,model:import('../ontology/domain.ts').OntologyModel,selections:RecognitionAdoptionInput['selections']):RecognitionAdoptionResult['adopted']{
  const adopted:RecognitionAdoptionResult['adopted']=[];
  for(const selection of selections){
    const candidate=task.candidates.find(item=>item.id===selection.candidateId);
    if(!candidate)throw new DomainError('候选不存在。',404,'CANDIDATE_NOT_FOUND');
    if(selection.mode==='link-existing'){
      const sources=(model.sources??[]) as any[],bindings=(model.working.bindings??[]) as any[],ids=new Set<string>();
      for(const selected of selection.sources){
        const file=task.files.find(item=>item.id===selected.fileId);
        if(!file)continue;
        for(const binding of bindings){
          if(binding.objectId!==selection.targetObjectId||binding.sourceEntity!==selected.sheet)continue;
          const source=sources.find(item=>item.id===binding.sourceId);
          const provenance=source?.provenance?.some((entry:any)=>entry.taskId===task.id&&entry.fileId===file.id);
          const sha=source?.assetRef?.sha256??source?.entities?.find((entry:any)=>entry.id===selected.sheet)?.assetRef?.sha256;
          if(provenance&&(sha===undefined||sha===file.sha256))ids.add(String(binding.id));
        }
      }
      adopted.push({candidateId:selection.candidateId,kind:'object',id:selection.targetObjectId,mode:'link-existing',bindingIds:[...ids]});
    }else adopted.push({candidateId:selection.candidateId,kind:candidate.kind,id:String(candidate.definition.id)});
  }
  return adopted;
}
async function save(tx:OntologyTransaction,workspace:string,task:RecognitionTask):Promise<RecognitionTask>{
  task.revision++;task.updatedAt=now();
  await tx.execute(sql`update metaontoos_ontology.recognition_tasks set payload=${JSON.stringify(task)}::jsonb,revision=${task.revision} where workspace_id=${workspace} and id=${task.id}`);return task;
}
export class RecognitionRepository {
  constructor(public readonly ontology:OntologyRepository,private readonly objectStore?:ObjectStoreLike){}
  engineInput(id:string,revision:number,instructions=''){return this.ontology.withRecognitionTransaction(async(tx,current,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);assertRevision(task.revision,revision);
    if(task.status!=='running')throw new DomainError('分析任务已结束。',409,'TASK_STATE');
    const prepared=await loadEngineInput(tx,scope.workspaceId,task,instructions);
    prepared.input.existingTypes=current.model.working.objects.map(o=>({id:o.id,name:o.name,properties:o.properties.map(p=>({id:p.id,name:p.name,dataType:p.type}))}));
    if(prepared.input.existingTypes.length>100||JSON.stringify(prepared.input.existingTypes).length>100000)throw new DomainError('现有模型超过引擎支持的100个定义或上下文大小，请缩小工作区模型范围。',422,'ENGINE_EXISTING_TYPES_LIMIT');
    return prepared;
  },'read');}
  get(id:string):Promise<RecognitionTask>{return this.ontology.withRecognitionTransaction((tx,_current,scope)=>taskRow(tx,scope.workspaceId,id),'read');}
  private async requestTask(tx:OntologyTransaction,workspace:string,requestId:string,fingerprintValue:string):Promise<RecognitionTask|undefined>{
    const [row]=rows<{payload:RecognitionTask;request_fingerprint:string|null}>(await tx.execute(sql`select payload,request_fingerprint from metaontoos_ontology.recognition_tasks where workspace_id=${workspace} and request_id=${requestId} for update`));
    if(!row)return;
    if(row.request_fingerprint!==fingerprintValue)throw new DomainError('同一上传请求标识已用于不同文件。',409,'REQUEST_CONFLICT');
    return recover(row.payload);
  }
  findCreateRequest(requestId:string,fingerprintValue:string):Promise<RecognitionTask|undefined>{return this.ontology.withRecognitionTransaction(async(tx,_current,scope)=>this.requestTask(tx,scope.workspaceId,requestId,fingerprintValue),'read');}
  list():Promise<RecognitionTask[]>{return this.ontology.withRecognitionTransaction(async(tx,_current,scope)=>{
    const result=rows<{payload:RecognitionTask}>(await tx.execute(sql`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${scope.workspaceId} order by payload->>'createdAt' desc limit 20`));
    return result.map(row=>{const task=recover(row.payload);return {...task,files:task.files.map(file=>({...file,tables:[],blocks:[]})),runs:task.runs.map(({result,...run})=>run),candidates:[],...(task.workflow?{workflow:{...task.workflow,review:undefined,confirmation:undefined,ranges:undefined}}:{})};});
  },'read');}
  /** Uploads each original and returns its storage key. Empty when no object store is configured. */
  private async storedOriginals(originals:{fileId:string;bytes:Buffer}[]):Promise<Map<string,string>>{
    if(!this.objectStore)throw new DomainError('未配置对象存储，无法保存原件。',503,'OBJECT_STORAGE_UNAVAILABLE');
    const keys=new Map<string,string>();
    for(const original of originals){
      keys.set(original.fileId,await this.objectStore.put(this.ontology.workspaceId,createHash('sha256').update(original.bytes).digest('hex'),original.bytes,'application/octet-stream'));
    }
    return keys;
  }
  async create(entry:'upload'|'conversation',files:RecognitionFile[],originals:{fileId:string;bytes:Buffer}[],requestId?:string,fingerprintValue?:string):Promise<RecognitionTask>{
    // Originals are uploaded before the transaction opens: a network call inside it would hold the
    // workspace lock for the length of an HTTP round trip, and a failure after the task row exists
    // would leave a task whose attachments were never stored.
    const storage=await this.storedOriginals(originals);
    return this.ontology.withRecognitionTransaction(async(tx,current,scope)=>{
    if(requestId){
      text(requestId,100);if(!fingerprintValue)throw new DomainError('上传请求标识缺少内容摘要。',422,'INVALID_REQUEST');
      const existing=await this.requestTask(tx,scope.workspaceId,requestId,fingerprintValue);if(existing)return existing;
    }
    for(const file of files)if(file.status==='parsed')file.dataSetId=await persistParsedData(tx,scope.workspaceId,file);
    const selections=defaultRecognitionSelections(files);
    files=files.map(boundedRecognitionFile);
    const task:RecognitionTask={id:randomUUID(),revision:0,entry,files,selections,createdAt:now(),updatedAt:now(),status:files.every(file=>file.status==='parsed')?'parsed':'parse-failed',candidates:[],questions:[],runs:[],targetModelRevision:current.revision};
    task.workflow=resetRecognitionWorkflow(task,1);
    const inserted=rows<{payload:RecognitionTask}>(await tx.execute(sql`insert into metaontoos_ontology.recognition_tasks(workspace_id,id,revision,payload,request_id,request_fingerprint) values(${scope.workspaceId},${task.id},0,${JSON.stringify(task)}::jsonb,${requestId??null},${fingerprintValue??null}) on conflict (workspace_id,request_id) do nothing returning payload`));
    if(!inserted.length){
      if(!requestId||!fingerprintValue)throw new DomainError('识别任务写入冲突，请重新读取。',409,'REQUEST_CONFLICT');
      const existing=await this.requestTask(tx,scope.workspaceId,requestId,fingerprintValue);if(!existing)throw new DomainError('识别任务写入冲突，请重新读取。',409,'REQUEST_CONFLICT');return existing;
    }
    for(const original of originals){
      const file=files.find(file=>file.id===original.fileId)!,key=storage.get(file.id);
      await tx.execute(sql`insert into metaontoos_ontology.recognition_attachments(workspace_id,task_id,id,sha256,storage_key) values(${scope.workspaceId},${task.id},${file.id},${file.sha256},${key??null})`);
      // Content-addressed registry: one row per workspace+sha, first write wins. It is bookkeeping,
      // so the same bytes uploaded again must not fail or rewrite the entry.
      if(key)await tx.execute(sql`insert into metaontoos_storage.objects(workspace_id,sha256,size,content_type,storage_key) values(${scope.workspaceId},${file.sha256},${original.bytes.length},'application/octet-stream',${key}) on conflict (workspace_id,sha256) do nothing`);
    }
    return task;
  },'write','write');}
  removeFile(id:string,fileId:string,revision:number):Promise<RecognitionTask>{return this.ontology.withRecognitionTransaction(async(tx,_current,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);assertRevision(task.revision,revision);
    if(task.status==='running')throw new DomainError('请先取消正在进行的分析。',409,'TASK_STATE');
    text(fileId,100);const index=task.files.findIndex(file=>file.id===fileId);
    if(index<0)throw new DomainError('识别文件不存在。',404,'NOT_FOUND');
    if(task.files.length<=1)throw new DomainError('识别任务至少保留一个文件；如需更换全部文件，请新建识别。',422,'FILE_REQUIRED');
    task.files.splice(index,1);task.selections=task.selections.filter(selection=>selection.fileId!==fileId);
    task.candidates=[];task.questions=[];task.status=task.files.every(file=>file.status==='parsed')?'parsed':'parse-failed';delete task.error;
    task.workflow=resetRecognitionWorkflow(task,1);
    return save(tx,scope.workspaceId,task);
  });}
  buildIndex(id:string,input:BuildRecognitionIndexInput):Promise<RecognitionTask>{const captured=structuredClone(input);return this.ontology.withRecognitionTransaction(async(tx,current,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);assertRevision(task.revision,captured.revision);
    if(task.workflow?.status!=='completed')throw new DomainError('请先完成人工确认入库，再建立索引关联。',409,'TASK_STATE');
    const build=await buildRecognitionIndex(tx,scope.workspaceId,task,current,captured);
    task.indexes=[...(task.indexes??[]),build].slice(-20);
    return save(tx,scope.workspaceId,task);
  });}
  suggestIndexFields(id:string,input:SuggestRecognitionIndexInput):Promise<RecognitionIndexSuggestion[]>{const captured=structuredClone(input);return this.ontology.withRecognitionTransaction(async(tx,current,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);assertRevision(task.revision,captured.revision);
    if(task.workflow?.status!=='completed')throw new DomainError('请先完成人工确认入库，再识别索引连接字段。',409,'TASK_STATE');
    return suggestRecognitionIndexFields(tx,scope.workspaceId,current,captured.relationId,captured.fromBindingId,captured.toBindingId);
  },'read');}
  saveDraft(id:string,input:SaveRecognitionDraftInput):Promise<RecognitionTask>{return this.ontology.withRecognitionTransaction(async(tx,current,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);assertRevision(task.revision,input.revision);
    const aliases=input.step===4&&Object.values(input.review?.decisions??{}).some(d=>d?.mode==='link-existing')?await resolveLinkDataSets(tx,scope,task,current.model):new Map<string,string>();
    task.workflow=recognitionDraft(task,input,current.model,current.revision,aliases);
    if(task.workflow.confirmation){
      const plan=adoptRecognitionCandidates(task,task.workflow.confirmation,current.model,aliases);
      const model=ensureFileBindings(plan.model,captureLocalSources(task,plan.adopted.filter(a=>a.mode!=='link-existing'),current.updatedAt));
      const pin=await validateLinkedData(tx,scope,task,task.workflow.confirmation,{...current,model},plan.adopted);
      if(pin)task.workflow.confirmationPlan=pin;
    }
    return save(tx,scope.workspaceId,task);
  });}
  async originals(id:string):Promise<{fileId:string;name:string;bytes:Buffer}[]>{
    // Keys inside the transaction, bytes afterwards: no network round trip while the row is locked.
    const {task,keys}=await this.ontology.withRecognitionTransaction(async(tx,_snapshot,scope)=>{
      const task=await taskRow(tx,scope.workspaceId,id),result=rows<{id:string;storage_key:string|null}>(await tx.execute(sql`select id,storage_key from metaontoos_ontology.recognition_attachments where workspace_id=${scope.workspaceId} and task_id=${id}`));
      return {task,keys:result};
    },'read');
    const out:{fileId:string;name:string;bytes:Buffer}[]=[];
    for(const file of task.files){
      const row=keys.find(key=>key.id===file.id);
      if(!row?.storage_key||!this.objectStore)throw new DomainError('原始附件不可用。',503,'ORIGINAL_UNAVAILABLE');
      const bytes=await this.objectStore.get(this.ontology.workspaceId,file.sha256);
      if(!bytes)throw new DomainError('原始附件不可用。',503,'ORIGINAL_UNAVAILABLE');
      out.push({fileId:row.id,name:file.name,bytes:Buffer.from(bytes)});
    }
    return out;
  }
  prepare(id:string,revision:number,files:RecognitionFile[],selections:RecognitionSelection[]):Promise<RecognitionTask>{return this.ontology.withRecognitionTransaction(async(tx,current,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);assertRevision(task.revision,revision);if(task.status==='running')throw new DomainError('请先取消正在进行的分析。',409,'TASK_STATE');
    if(files.some(file=>file.status!=='parsed'))throw new DomainError('所选表头或有效范围无效，请核对原始文件。',422,'INVALID_SELECTION');
    for(const file of files)file.dataSetId=await persistParsedData(tx,scope.workspaceId,file,selections.filter(selection=>selection.fileId===file.id).map(({fileId:_id,...selection})=>selection));
    files=files.map(boundedRecognitionFile);
    task.files=files;task.selections=selections;task.candidates=[];task.questions=[];task.status='parsed';task.targetModelRevision=current.revision;delete task.error;
    task.workflow=resetRecognitionWorkflow(task,1);
    return save(tx,scope.workspaceId,task);
  },'write','write');}
  begin(id:string,revision:number):Promise<{task:RecognitionTask;snapshot:import('../../../frontend/packages/workbench/src/contracts/ontology.ts').OntologySnapshot;runId:string}>{return this.ontology.withRecognitionTransaction(async(tx,snapshot,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);assertRevision(task.revision,revision);
    if(task.status==='running')throw new DomainError('该任务已有进行中的分析。',409,'TASK_STATE');
    if(task.files.some(file=>file.status!=='parsed'))throw new DomainError('请先处理未解析或不支持的文件。',422,'INPUT_NOT_PARSED');
    // Every inference path (tables, text, or mixed legacy transport) shares this gate.
    for(const file of task.files){
      const dataset=file.dataSetId?await storedDataSet(tx,scope.workspaceId,file.dataSetId):undefined;
      if(!dataset||dataset.sha256!==file.sha256)throw new DomainError('文件的已保存数据集尚未就绪，请先重新解析原文件。',422,'ENGINE_DATA_UNAVAILABLE');
      for(const table of file.tables)await assertStoredAssetEnabled(tx,scope.workspaceId,dataset.id,table.sheet);
      if(file.blocks.length)await assertStoredAssetEnabled(tx,scope.workspaceId,dataset.id,'','document');
    }
    if(task.runs.length>=10)throw new DomainError('单任务最多10次分析，请创建新任务。',422,'RUN_LIMIT');
    const runId=randomUUID(),run:RecognitionRun={id:runId,startedAt:now(),targetModelRevision:snapshot.revision,status:'running',provenance:'server-analyzer'};
    task.runs.push(run);task.status='running';task.activeRunId=runId;task.targetModelRevision=snapshot.revision;task.candidates=[];task.questions=[];delete task.error;
    task.workflow=resetRecognitionWorkflow(task,2);
    return {task:await save(tx,scope.workspaceId,task),snapshot,runId};
  });}
  settle(id:string,runId:string,result:RecognitionAnalysisResult|undefined,error:{code:string;message:string}|undefined,model:OntologyModel):Promise<RecognitionTask>{return this.ontology.withRecognitionTransaction(async(tx,_snapshot,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);if(task.status!=='running'||task.activeRunId!==runId)return task;
    const run=task.runs.find(run=>run.id===runId)!;
    if(result){run.result=validateRecognitionResult(task,result,model);task.candidates=run.result.candidates;task.questions=run.result.questions;run.status='succeeded';task.status='ready';}
    else{run.status='failed';run.error=error;task.status='failed';task.error=error;
      // A failed re-analysis must not replace the last reviewable result: keep the
      // candidates of the newest successful run together with the model revision they
      // were produced against, so review can continue and adoption still reports
      // MODEL_CHANGED when the active model moved on.
      const prior=[...task.runs].reverse().find(item=>item.id!==runId&&item.status==='succeeded'&&item.result);
      if(prior?.result){task.candidates=prior.result.candidates;task.questions=prior.result.questions;task.targetModelRevision=prior.targetModelRevision;}}
    task.workflow=resetRecognitionWorkflow(task,result?3:2);
    run.finishedAt=now();delete task.activeRunId;return save(tx,scope.workspaceId,task);
  });}
  submitCandidates(id:string,revision:number,result:unknown):Promise<RecognitionTask>{return this.ontology.withRecognitionTransaction(async(tx,snapshot,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);assertRevision(task.revision,revision);
    if(task.status==='running'||task.status==='cancelled'||task.files.some(file=>file.status!=='parsed'))throw new DomainError('当前任务状态不接受候选，请先重新准备文件。',409,'TASK_STATE');
    if(task.runs.length>=10)throw new DomainError('单任务最多10次分析。',422,'RUN_LIMIT');
    const validated=validateRecognitionResult(task,result,snapshot.model);task.candidates=validated.candidates;task.questions=validated.questions;task.targetModelRevision=snapshot.revision;task.status='ready';delete task.error;
    task.runs.push({id:randomUUID(),startedAt:now(),finishedAt:now(),targetModelRevision:snapshot.revision,status:'succeeded',provenance:'caller-reported',result:validated});
    task.workflow=resetRecognitionWorkflow(task,3);
    return save(tx,scope.workspaceId,task);
  });}
  cancel(id:string,revision:number):Promise<RecognitionTask>{return this.ontology.withRecognitionTransaction(async(tx,_current,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);assertRevision(task.revision,revision);
    const run=task.runs.find(run=>run.id===task.activeRunId);if(run){run.status='cancelled';run.finishedAt=now();}
    delete task.activeRunId;task.status='cancelled';task.candidates=[];task.questions=[];delete task.error;return save(tx,scope.workspaceId,task);
  });}
  adopt(id:string,input:RecognitionAdoptionInput):Promise<RecognitionAdoptionResult>{const captured=structuredClone(input);return this.ontology.withRecognitionTransaction(async(tx,current,scope)=>{
    keys(captured,['requestId','revision','modelRevision','acknowledgeModelChange','selections']);text(captured.requestId,100);
    if(captured.acknowledgeModelChange!==undefined&&typeof captured.acknowledgeModelChange!=='boolean')throw new DomainError('模型变更核对选项格式无效。');
    const task=await taskRow(tx,scope.workspaceId,id),hash=fingerprint(captured),prior=rows<{payload_hash:string;result:RecognitionAdoptionResult}>(await tx.execute(sql`select payload_hash,result from metaontoos_ontology.recognition_adoptions where workspace_id=${scope.workspaceId} and task_id=${id} and request_id=${captured.requestId}`))[0];
    // Rows written before the serialisation was unified carry the retired collation ordering.
    if(prior){if(prior.payload_hash!==hash&&prior.payload_hash!==legacyDigest(captured))throw new DomainError('同一采纳请求标识不能用于不同内容。',409,'IDEMPOTENCY_CONFLICT');return prior.result;}
    if(task.workflow?.confirmation&&fingerprint(task.workflow.confirmation)!==hash)throw new DomainError('人工确认内容已变化，请返回第三步重新确认。',409,'REVIEW_CHANGED');
    assertRevision(task.revision,captured.revision);assertRevision(current.revision,captured.modelRevision);
    if(task.targetModelRevision!==current.revision&&captured.acknowledgeModelChange!==true)throw new DomainError('本体已更新；请刷新模型并核对候选，再明确确认按最新模型采纳。',409,'MODEL_CHANGED');
    const aliases=Array.isArray(captured.selections)&&captured.selections.some(s=>s?.mode==='link-existing')?await resolveLinkDataSets(tx,scope,task,current.model):new Map<string,string>();
    const next=adoptRecognitionCandidates(task,captured,current.model,aliases),capturedAt=new Date().toISOString(),capturedSources=captureLocalSources(task,next.adopted,capturedAt,captured.selections);
    const model=ensureFileBindings(next.model,capturedSources.filter(source=>next.adopted.some(a=>a.mode!=='link-existing'&&a.id===source.objectId)));
    const pin=await validateLinkedData(tx,scope,task,captured,{...current,model},next.adopted);
    if(pin&&(!task.workflow?.confirmation||task.workflow.confirmationPlan!==pin))throw new DomainError('关联来源计划已变化，请重新读取任务与模型并完成人工确认。',409,'REVIEW_CHANGED');
    const snapshot=isDeepStrictEqual(model,current.model)?current:await this.ontology.persistRecognitionModel(tx,model,current);
    const result:RecognitionAdoptionResult={requestId:captured.requestId,taskId:id,candidateIds:next.adopted.map(item=>item.candidateId),snapshot,adopted:next.adopted,localSources:captureLocalSources(task,next.adopted,snapshot.updatedAt,captured.selections)};
    await tx.execute(sql`insert into metaontoos_ontology.recognition_adoptions(workspace_id,task_id,request_id,payload_hash,result) values(${scope.workspaceId},${id},${captured.requestId},${hash},${JSON.stringify(result)}::jsonb)`);
    // Advance the review base after our own write so remaining candidates can be
    // adopted in a later selection. Each run retains its original analysis base.
    task.targetModelRevision=snapshot.revision;
    task.workflow={...(task.workflow??resetRecognitionWorkflow(task,3)),step:4,status:'completed',adoptedCandidateIds:[...new Set([...(task.workflow?.adoptedCandidateIds??[]),...result.candidateIds])],completedAt:now()};
    await save(tx,scope.workspaceId,task);return result;
  });}
  /**
   * Slice 2B read-only plan: task/candidates/sources live in PostgreSQL, the base model is the
   * kernel head supplied by the caller. The legacy outbox, snapshot and mirror are never touched.
   */
  planKernelAdoption(input:{operationId:string;payload:AdoptRecognitionCandidatesPayload;base:InternalModelHead}):Promise<RecognitionAdoptionPlan>{
    const captured=structuredClone(input.payload),base=structuredClone(input.base);
    return this.ontology.withRecognitionPlanTransaction(async(tx,scope,workspaceRevision)=>{
      text(input.operationId,100);
      const task=await taskRowRead(tx,scope.workspaceId,captured.taskId);
      if(task.status!=='ready')throw new DomainError('当前候选未就绪。',409,'TASK_STATE');
      const model=restoreWorkbenchModelOrSynthesize(base.definition);
      const selections=kernelAdoptionSelections(captured,task,model);
      if(!selections.length)throw new DomainError('请至少选择一个可采纳候选。',422,'INVALID_CANDIDATE');
      if(selections.length>50)throw new DomainError('请选择1到50个候选。',422,'INVALID_CANDIDATE');
      const adoptionInput:RecognitionAdoptionInput={requestId:input.operationId,revision:task.revision,modelRevision:base.revision,acknowledgeModelChange:true,selections};
      const aliases=hasLinkExisting(captured)?await resolveLinkDataSets(tx,scope,task,model):new Map<string,string>();
      const next=adoptRecognitionCandidates(task,adoptionInput,model,aliases);
      // Deterministic business timestamp: a replay of the same operation must reproduce the same
      // kernel command digest even if it runs after the PostgreSQL applied write failed.
      const adoptedAt=task.updatedAt,capturedSources=captureLocalSources(task,next.adopted,adoptedAt,selections);
      const nextModel=ensureFileBindings(next.model,capturedSources.filter(source=>next.adopted.some(item=>item.id===source.objectId)));
      // Source storage/identity scan only; read-only and confined to this authorized transaction.
      await validateLinkedData(tx,scope,task,adoptionInput,{schemaVersion:1,revision:workspaceRevision,source:'database',updatedAt:adoptedAt,model:nextModel},next.adopted);
      return {task,taskRevision:task.revision,workspaceRevision,payloadHash:fingerprint({taskId:captured.taskId,candidates:captured.candidates}),selections,adopted:next.adopted,localSources:captureLocalSources(task,next.adopted,adoptedAt,selections),model:nextModel,adoptedAt};
    });
  }
  /**
   * Rebuilds the business receipt from the committed kernel revision after a PG applied failure.
   * The written definition is only read back; the model is neither re-adopted nor re-projected.
   */
  recoverKernelAdoption(input:{operationId:string;payload:AdoptRecognitionCandidatesPayload;committed:CommittedInternalOperation}):Promise<RecognitionAdoptionPlan>{
    const captured=structuredClone(input.payload),committed=input.committed;
    return this.ontology.withRecognitionPlanTransaction(async(tx,scope,workspaceRevision)=>{
      text(input.operationId,100);
      const task=await taskRowRead(tx,scope.workspaceId,captured.taskId);
      const model=restoreWorkbenchModelOrSynthesize(committed.definition);
      const selections=kernelAdoptionSelections(captured,task,model);
      if(!selections.length)throw new DomainError('请至少选择一个可采纳候选。',422,'INVALID_CANDIDATE');
      const adoptedAt=task.updatedAt,adopted=recoverAdopted(task,model,selections);
      return {task,taskRevision:task.revision,workspaceRevision,payloadHash:fingerprint({taskId:captured.taskId,candidates:captured.candidates}),selections,adopted,localSources:captureLocalSources(task,adopted,adoptedAt,selections),model,adoptedAt};
    });
  }
  /** Immutable adoption receipt written after a kernel commit; `null` means no PG applied record. */
  findKernelAdoption(input:{taskId:string;operationId:string}):Promise<StoredKernelAdoption|null>{
    return this.ontology.withRecognitionPlanTransaction(async(tx,scope)=>{
      text(input.operationId,100);
      const [row]=rows<{payload_hash:string;result:unknown}>(await tx.execute(sql`select payload_hash,result from metaontoos_ontology.recognition_adoptions where workspace_id=${scope.workspaceId} and task_id=${input.taskId} and request_id=${input.operationId}`));
      if(!row)return null;
      const receipt=storedAdoptionReceipt(row.result,input.taskId);
      if(!receipt)throw new DomainError('已记录的采纳回执不完整，请人工核对。',503,'RECONCILIATION_REQUIRED');
      return {payloadHash:row.payload_hash,receipt};
    });
  }
  /**
   * PostgreSQL applied write: one immutable adoption row plus the task workflow advance. Runs after
   * the kernel committed, in a transaction that never reads the kernel, never writes the snapshot and
   * never enqueues/flushes mirror intents. A concurrent duplicate returns the first stored receipt.
   */
  recordKernelAdoption(input:{operationId:string;payloadHash:string;plan:RecognitionAdoptionPlan;kernel:KernelAdoptionReceipt}):Promise<{receipt:Receipt}>{
    const plan=input.plan,kernel=input.kernel,candidateIds=input.plan.adopted.map(item=>item.candidateId);
    return this.ontology.withRecognitionRecordTransaction(async(tx,scope)=>{
      text(input.operationId,100);
      // No model content is stored here: the receipt points at the kernel revision (the authority).
      const stored={requestId:input.operationId,taskId:plan.task.id,candidateIds,adopted:plan.adopted,localSources:plan.localSources,snapshot:{updatedAt:plan.adoptedAt},kernel,schemaVersion:1};
      const inserted=rows<{request_id:string}>(await tx.execute(sql`insert into metaontoos_ontology.recognition_adoptions(workspace_id,task_id,request_id,payload_hash,result) values(${scope.workspaceId},${plan.task.id},${input.operationId},${input.payloadHash},${JSON.stringify(stored)}::jsonb) on conflict (workspace_id,task_id,request_id) do nothing returning request_id`));
      if(!inserted.length){
        // The table is insert-only for the runtime role (no UPDATE grant), so the existing row is
        // immutable and never needs a lock; the primary key already serializes the insert.
        const [prior]=rows<{payload_hash:string;result:unknown}>(await tx.execute(sql`select payload_hash,result from metaontoos_ontology.recognition_adoptions where workspace_id=${scope.workspaceId} and task_id=${plan.task.id} and request_id=${input.operationId}`));
        if(!prior||prior.payload_hash!==input.payloadHash)throw new DomainError('同一采纳操作标识不能用于不同内容。',409,'OPERATION_CONFLICT');
        return {receipt:storedAdoptionReceipt(prior.result,plan.task.id)??kernel.receipt};
      }
      const task=await taskRow(tx,scope.workspaceId,plan.task.id);
      // The kernel revision is the authoritative "target" after kernel-first adoption; the legacy PG
      // revision did not advance. Workflow ids are merged so a duplicate replay is harmless.
      task.targetModelRevision=kernel.revision;
      task.workflow={...(task.workflow??resetRecognitionWorkflow(task,3)),step:4,status:'completed',adoptedCandidateIds:[...new Set([...(task.workflow?.adoptedCandidateIds??[]),...candidateIds])],completedAt:plan.adoptedAt};
      await save(tx,scope.workspaceId,task);
      return {receipt:kernel.receipt};
    });
  }
  /**
   * Production path for the `adoptRecognitionCandidates` kernel command (Phase 3 §5.3, D7).
   *
   * The task and its candidates are read server-side (candidate content is never trusted from the
   * command), the model change is derived by the same pure adoption function the legacy path uses,
   * and the write goes through the ontology internal model-change channel (PG outbox → kernel
   * `saveModel` draft on an `auto-*` version). It does not write the graph and never publishes.
   *
   * Idempotency marker: the kernel operationId is stored as `recognition_adoptions.request_id`
   * (immutable INSERT-only table). A replay returns the stored snapshot revision, which is the
   * receipt the command already reported.
   */
  adoptForKernel(operationId:string,payload:AdoptRecognitionCandidatesPayload):Promise<{taskId:string;revision:number;adopted:RecognitionAdoptionResult['adopted']}>{
    const captured=structuredClone(payload);
    return this.ontology.withRecognitionTransaction(async(tx,current,scope)=>{
      text(operationId,100);const task=await taskRow(tx,scope.workspaceId,captured.taskId);
      // Decision hash (not the whole command) so a replay after the model advanced still matches.
      const hash=fingerprint({taskId:captured.taskId,candidates:captured.candidates});
      const [prior]=rows<{payload_hash:string;result:RecognitionAdoptionResult}>(await tx.execute(sql`select payload_hash,result from metaontoos_ontology.recognition_adoptions where workspace_id=${scope.workspaceId} and task_id=${captured.taskId} and request_id=${operationId}`));
      if(prior){
        if(prior.payload_hash!==hash)throw new DomainError('同一操作标识不能用于不同的候选内容。',409,'OPERATION_CONFLICT');
        return {taskId:captured.taskId,revision:prior.result.snapshot.revision,adopted:prior.result.adopted};
      }
      if(task.status!=='ready')throw new DomainError('当前候选未就绪。',409,'TASK_STATE');
      // create keeps the v1 contract; link-existing uses the reviewed target/source plan and the
      // legacy planner validates registration, evidence and binding conflicts server-side.
      const selections=kernelAdoptionSelections(captured,task,current.model);
      if(!selections.length)throw new DomainError('请至少选择一个可采纳候选。',422,'INVALID_CANDIDATE');
      if(selections.length>50)throw new DomainError('请选择1到50个候选。',422,'INVALID_CANDIDATE');
      const input:RecognitionAdoptionInput={requestId:operationId,revision:task.revision,modelRevision:current.revision,acknowledgeModelChange:true,selections};
      const aliases=hasLinkExisting(captured)?await resolveLinkDataSets(tx,scope,task,current.model):new Map<string,string>();
      const next=adoptRecognitionCandidates(task,input,current.model,aliases),capturedAt=new Date().toISOString(),capturedSources=captureLocalSources(task,next.adopted,capturedAt,selections);
      const model=ensureFileBindings(next.model,capturedSources.filter(source=>next.adopted.some(item=>item.id===source.objectId)));
      // Legacy parity: a link-existing selection is fully rechecked against the registered sources and
      // the stored originals before anything is persisted. The kernel command has no workflow
      // confirmation payload, so only the data/integrity scan is reused (no confirmation fingerprint
      // comparison), then the resulting model revision goes through the internal outbox channel.
      await validateLinkedData(tx,scope,task,input,{...current,model},next.adopted);
      const snapshot=isDeepStrictEqual(model,current.model)?current:await this.ontology.persistRecognitionModel(tx,model,current);
      const result:RecognitionAdoptionResult={requestId:operationId,taskId:captured.taskId,candidateIds:next.adopted.map(item=>item.candidateId),snapshot,adopted:next.adopted,localSources:captureLocalSources(task,next.adopted,snapshot.updatedAt,selections)};
      await tx.execute(sql`insert into metaontoos_ontology.recognition_adoptions(workspace_id,task_id,request_id,payload_hash,result) values(${scope.workspaceId},${captured.taskId},${operationId},${hash},${JSON.stringify(result)}::jsonb) on conflict (workspace_id,task_id,request_id) do nothing`);
      // Advance the review base after our own write so remaining candidates can be adopted later.
      task.targetModelRevision=snapshot.revision;
      task.workflow={...(task.workflow??resetRecognitionWorkflow(task,3)),step:4,status:'completed',adoptedCandidateIds:[...new Set([...(task.workflow?.adoptedCandidateIds??[]),...result.candidateIds])],completedAt:now()};
      await save(tx,scope.workspaceId,task);
      return {taskId:captured.taskId,revision:snapshot.revision,adopted:result.adopted};
    });
  }
}
