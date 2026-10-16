import {randomUUID} from 'node:crypto';
import {sql} from 'drizzle-orm';
import {OntologyRepository,type OntologyTransaction} from '../ontology/repository.ts';
import {DomainError,assertRevision,type OntologyModel} from '../ontology/domain.ts';
import {validateRecognitionResult,adoptRecognitionCandidates,keys,text,fingerprint} from './domain.ts';
import {resetRecognitionWorkflow,recognitionDraft} from './workflow.ts';
import {captureLocalSources} from '../ontology/local-sources.ts';
import {boundedRecognitionFile,persistParsedData} from './data-store.ts';
import type {RecognitionTask,RecognitionRun,RecognitionFile,RecognitionAnalysisResult,RecognitionAdoptionInput,RecognitionAdoptionResult,RecognitionSelection,SaveRecognitionDraftInput} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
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
async function save(tx:OntologyTransaction,workspace:string,task:RecognitionTask):Promise<RecognitionTask>{
  task.revision++;task.updatedAt=now();
  await tx.execute(sql`update metaontoos_ontology.recognition_tasks set payload=${JSON.stringify(task)}::jsonb,revision=${task.revision} where workspace_id=${workspace} and id=${task.id}`);return task;
}
export class RecognitionRepository {
  constructor(public readonly ontology:OntologyRepository){}
  get(id:string):Promise<RecognitionTask>{return this.ontology.withRecognitionTransaction((tx,_current,scope)=>taskRow(tx,scope.workspaceId,id),'read');}
  list():Promise<RecognitionTask[]>{return this.ontology.withRecognitionTransaction(async(tx,_current,scope)=>{
    const result=rows<{payload:RecognitionTask}>(await tx.execute(sql`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${scope.workspaceId} order by payload->>'createdAt' desc limit 20`));
    return result.map(row=>{const task=recover(row.payload);return {...task,files:task.files.map(file=>({...file,tables:[],blocks:[]})),runs:task.runs.map(({result,...run})=>run),candidates:[],...(task.workflow?{workflow:{...task.workflow,review:undefined,confirmation:undefined,ranges:undefined}}:{})};});
  },'read');}
  create(entry:'upload'|'conversation',files:RecognitionFile[],originals:{fileId:string;bytes:Buffer}[]):Promise<RecognitionTask>{return this.ontology.withRecognitionTransaction(async(tx,current,scope)=>{
    for(const file of files)if(file.status==='parsed')file.dataSetId=await persistParsedData(tx,scope.workspaceId,file);
    files=files.map(boundedRecognitionFile);
    const task:RecognitionTask={id:randomUUID(),revision:0,entry,files,selections:[],createdAt:now(),updatedAt:now(),status:files.every(file=>file.status==='parsed')?'parsed':'parse-failed',candidates:[],questions:[],runs:[],targetModelRevision:current.revision};
    task.workflow=resetRecognitionWorkflow(task,1);
    await tx.execute(sql`insert into metaontoos_ontology.recognition_tasks(workspace_id,id,revision,payload) values(${scope.workspaceId},${task.id},0,${JSON.stringify(task)}::jsonb)`);
    for(const original of originals){const file=files.find(file=>file.id===original.fileId)!;await tx.execute(sql`insert into metaontoos_ontology.recognition_attachments(workspace_id,task_id,id,sha256,original) values(${scope.workspaceId},${task.id},${file.id},${file.sha256},decode(${original.bytes.toString('base64')},'base64'))`);}
    return task;
  });}
  saveDraft(id:string,input:SaveRecognitionDraftInput):Promise<RecognitionTask>{return this.ontology.withRecognitionTransaction(async(tx,current,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);assertRevision(task.revision,input.revision);
    task.workflow=recognitionDraft(task,input,current.model,current.revision);return save(tx,scope.workspaceId,task);
  });}
  originals(id:string):Promise<{fileId:string;name:string;bytes:Buffer}[]>{return this.ontology.withRecognitionTransaction(async(tx,_snapshot,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id),result=rows<{id:string;base64:string}>(await tx.execute(sql`select id,encode(original,'base64') as base64 from metaontoos_ontology.recognition_attachments where workspace_id=${scope.workspaceId} and task_id=${id}`));
    return task.files.map(file=>{const row=result.find(row=>row.id===file.id);if(!row)throw new DomainError('原始附件不可用。',503,'ORIGINAL_UNAVAILABLE');return {fileId:row.id,name:file.name,bytes:Buffer.from(row.base64,'base64')};});
  },'read');}
  prepare(id:string,revision:number,files:RecognitionFile[],selections:RecognitionSelection[]):Promise<RecognitionTask>{return this.ontology.withRecognitionTransaction(async(tx,current,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);assertRevision(task.revision,revision);if(task.status==='running')throw new DomainError('请先取消正在进行的分析。',409,'TASK_STATE');
    if(files.some(file=>file.status!=='parsed'))throw new DomainError('所选表头或有效范围无效，请核对原始文件。',422,'INVALID_SELECTION');
    for(const file of files)file.dataSetId=await persistParsedData(tx,scope.workspaceId,file,selections.filter(selection=>selection.fileId===file.id).map(({fileId:_id,...selection})=>selection));
    files=files.map(boundedRecognitionFile);
    task.files=files;task.selections=selections;task.candidates=[];task.questions=[];task.status='parsed';task.targetModelRevision=current.revision;delete task.error;
    task.workflow=resetRecognitionWorkflow(task,1);
    return save(tx,scope.workspaceId,task);
  });}
  begin(id:string,revision:number):Promise<{task:RecognitionTask;snapshot:import('../../../frontend/packages/workbench/src/contracts/ontology.ts').OntologySnapshot;runId:string}>{return this.ontology.withRecognitionTransaction(async(tx,snapshot,scope)=>{
    const task=await taskRow(tx,scope.workspaceId,id);assertRevision(task.revision,revision);
    if(task.status==='running')throw new DomainError('该任务已有进行中的分析。',409,'TASK_STATE');
    if(task.files.some(file=>file.status!=='parsed'))throw new DomainError('请先处理未解析或不支持的文件。',422,'INPUT_NOT_PARSED');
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
    else{run.status='failed';run.error=error;task.status='failed';task.error=error;}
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
    if(prior){if(prior.payload_hash!==hash)throw new DomainError('同一采纳请求标识不能用于不同内容。',409,'IDEMPOTENCY_CONFLICT');return prior.result;}
    if(task.workflow?.confirmation&&fingerprint(task.workflow.confirmation)!==hash)throw new DomainError('人工确认内容已变化，请返回第三步重新确认。',409,'REVIEW_CHANGED');
    assertRevision(task.revision,captured.revision);assertRevision(current.revision,captured.modelRevision);
    if(task.targetModelRevision!==current.revision&&captured.acknowledgeModelChange!==true)throw new DomainError('本体已更新；请刷新模型并核对候选，再明确确认按最新模型采纳。',409,'MODEL_CHANGED');
    const next=adoptRecognitionCandidates(task,captured,current.model),snapshot=await this.ontology.persistRecognitionModel(tx,next.model,current);
    const result:RecognitionAdoptionResult={requestId:captured.requestId,taskId:id,candidateIds:next.adopted.map(item=>item.candidateId),snapshot,adopted:next.adopted,localSources:captureLocalSources(task,next.adopted,snapshot.updatedAt)};
    await tx.execute(sql`insert into metaontoos_ontology.recognition_adoptions(workspace_id,task_id,request_id,payload_hash,result) values(${scope.workspaceId},${id},${captured.requestId},${hash},${JSON.stringify(result)}::jsonb)`);
    // Advance the review base after our own write so remaining candidates can be
    // adopted in a later selection. Each run retains its original analysis base.
    task.targetModelRevision=snapshot.revision;
    task.workflow={...(task.workflow??resetRecognitionWorkflow(task,3)),step:4,status:'completed',adoptedCandidateIds:[...new Set([...(task.workflow?.adoptedCandidateIds??[]),...result.candidateIds])],completedAt:now()};
    await save(tx,scope.workspaceId,task);return result;
  });}
}
