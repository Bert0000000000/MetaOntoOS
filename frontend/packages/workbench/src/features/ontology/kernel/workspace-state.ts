import type {OntologyKernelService,ModelDefinition,ModelRecord,ModelKey,ModelDirectory,ModelCheck,ModelCommand,ModelReceipt,ModelCommandResult} from '../../../contracts/ontology-kernel.ts';
import {canonicalModelDigest,definition,identifier,sameKey,commandResult,modelRecord,prepareModelCommand} from '../../../services/model-contract-validation.ts';
import {modelError} from './model-messages.ts';

type Navigation={kind:'open';key:ModelKey;revision?:number}|{kind:'create';definition:ModelDefinition};
export type ModelEditorState={definition:ModelDefinition;saved?:ModelRecord;historical:boolean};
export type PendingModelCommand={command:ModelCommand;phase:'sending'|'unknown'|'committed';receipt?:ModelReceipt};
export type ModelWorkspaceState={directory?:ModelDirectory;directoryBusy:boolean;directoryError?:string;editor?:ModelEditorState;check?:ModelCheck;pending?:PendingModelCommand;busy?:'read'|'check'|'reconcile'|'readback';navigation?:Navigation;error?:string;notice?:string};
const empty=():ModelDefinition=>({modelId:'',version:'',objectTypes:[],relationTypes:[]});
const clone=<T>(v:T):T=>structuredClone(v);

/** An account-generation scoped, memory-only session. All late results are selection guarded. */
export class ModelWorkspaceSession {
 snapshot:ModelWorkspaceState={directoryBusy:false};
 private listeners=new Set<()=>void>();
 private disposed=false;
 private task=0;
 private directoryTask=0;
 private readAbort?:AbortController;
 private directoryAbort?:AbortController;
 private writeAbort?:AbortController;
 private readonly service:OntologyKernelService;
 constructor(service:OntologyKernelService){this.service=service;}
 subscribe(listener:()=>void){this.listeners.add(listener);return()=>{this.listeners.delete(listener);};}
 private set(patch:Partial<ModelWorkspaceState>){if(this.disposed)return;this.snapshot={...this.snapshot,...patch};for(const listener of this.listeners)listener();}
 get dirty(){const e=this.snapshot.editor;return !!e&&(!e.saved||JSON.stringify(e.definition)!==JSON.stringify(e.saved.definition));}
 get readonly(){const e=this.snapshot.editor;return !e||e.historical||e.saved?.status==='published'||!!this.snapshot.pending;}
 get protected(){return this.dirty||!!this.snapshot.pending;}
 get canPublish(){const s=this.snapshot,e=s.editor,c=s.check;return !this.readonly&&!this.dirty&&!s.busy&&!!e?.saved&&!!c?.valid&&c.status==='draft'&&c.revision===e.saved.revision&&c.model.digest===e.saved.digest&&sameKey(c.model,e.definition);}
 private cancelRead(){this.readAbort?.abort();this.task++;}
 dispose(){this.disposed=true;this.cancelRead();this.directoryAbort?.abort();this.writeAbort?.abort();this.listeners.clear();this.snapshot={directoryBusy:false};}

 async loadDirectory(page=1,reset=false){
  if(this.disposed)return;
  this.directoryAbort?.abort();const abort=new AbortController();this.directoryAbort=abort;const token=++this.directoryTask;
  const current=this.snapshot.directory;this.set({directoryBusy:true,directoryError:undefined});
  try{const value=await this.service.models({page,pageSize:20,...(!reset&&current?{dataRevision:current.dataRevision}:{})},abort.signal);if(!this.disposed&&token===this.directoryTask)this.set({directory:value});}
  catch(error){if(!this.disposed&&token===this.directoryTask&&!abort.signal.aborted)this.set({directory:undefined,directoryError:modelError(error)});}
  finally{if(!this.disposed&&token===this.directoryTask)this.set({directoryBusy:false});}
 }
 private async navigate(intent:Navigation){
  if(this.disposed)return;
  if(this.snapshot.pending){this.set({notice:'原操作尚未核对完成，请先核对操作或恢复已提交读回。'});return;}
  if(this.dirty){this.set({navigation:clone(intent)});return;}
  await this.performNavigation(intent);
 }
 async open(key:ModelKey,revision?:number){await this.navigate({kind:'open',key:clone(key),...(revision===undefined?{}:{revision})});}
 create(){void this.navigate({kind:'create',definition:empty()});}
 copyVersion(version:string){const e=this.snapshot.editor;if(!e||this.snapshot.pending)return;if(!identifier(version)||version===e.definition.version){this.set({error:'请输入不同的有效新版本标识。'});return;}void this.navigate({kind:'create',definition:{...clone(e.definition),version}});}
 async resolveNavigation(choice:'keep'|'discard'){
  const intent=this.snapshot.navigation;this.set({navigation:undefined});if(choice==='discard'&&intent)await this.performNavigation(intent);
 }
 private async performNavigation(intent:Navigation){
  this.cancelRead();this.set({editor:undefined,check:undefined,error:undefined,notice:undefined,busy:undefined,navigation:undefined});
  if(intent.kind==='create'){this.set({editor:{definition:clone(intent.definition),historical:false}});return;}
  const abort=new AbortController();this.readAbort=abort;const token=this.task;this.set({busy:'read'});
  try{const result=await this.service.model(intent.key.modelId,intent.key.version,intent.revision,abort.signal);
   if(this.disposed||token!==this.task||abort.signal.aborted)return;
   if(!result)throw Error('模型版本或指定修订不存在。');
   if(!await modelRecord(result,intent.key,intent.revision))throw Error('模型标识、修订或定义摘要与请求不一致。');
   if(this.disposed||token!==this.task||abort.signal.aborted)return;
   this.set({editor:{definition:clone(result.definition),saved:clone(result),historical:intent.revision!==undefined}});
  }catch(error){if(!this.disposed&&token===this.task&&!abort.signal.aborted)this.set({error:modelError(error)});}
  finally{if(!this.disposed&&token===this.task)this.set({busy:undefined});}
 }
 edit(value:ModelDefinition){if(this.readonly||this.snapshot.busy==='readback')return;const saved=this.snapshot.editor?.saved;if(saved&&!sameKey(saved.definition,value)){this.set({error:'已保存模型的标识和版本不能更换，请使用复制到新版本。'});return;}this.cancelRead();this.set({editor:{...this.snapshot.editor!,definition:clone(value)},check:undefined,busy:undefined,error:undefined,notice:undefined});}
 async check(){
  const e=this.snapshot.editor;if(!e?.saved||this.readonly||this.dirty||this.snapshot.busy)return;
  this.cancelRead();const token=this.task,abort=new AbortController();this.readAbort=abort;this.set({busy:'check',error:undefined,check:undefined});
  try{const result=await this.service.checkModel(e.definition.modelId,e.definition.version,e.saved.revision,abort.signal);
   if(this.disposed||token!==this.task||abort.signal.aborted)return;
   if(!sameKey(result.model,e.definition)||result.revision!==e.saved.revision||result.model.digest!==e.saved.digest||result.status!=='draft')throw Error('校验结果与已保存模型的版本、修订或摘要不一致，请重新读取。');
   this.set({check:clone(result),notice:result.valid?'发布校验通过，确认后可发布。':'发布校验未通过，请修正以下问题。'});
  }catch(error){if(!this.disposed&&token===this.task&&!abort.signal.aborted)this.set({error:modelError(error)});}
  finally{if(!this.disposed&&token===this.task)this.set({busy:undefined});}
 }
 async save(){const e=this.snapshot.editor;if(!e||this.readonly||this.snapshot.busy)return;if(!definition(e.definition)){this.set({error:'请填写有效的模型标识、版本及至少一个对象类型；属性、角色标识不能重复，角色基数须有效。'});return;}await this.send({operationId:crypto.randomUUID(),expectedRevision:e.saved?.revision??0,kind:'saveModel',payload:clone(e.definition)});}
 async publish(){if(!this.canPublish)return;const e=this.snapshot.editor!;await this.send({operationId:crypto.randomUUID(),expectedRevision:e.saved!.revision,kind:'publishModel',payload:{modelId:e.definition.modelId,version:e.definition.version}});}
 private async send(command:ModelCommand){
  let frozen:ModelCommand;try{frozen=prepareModelCommand(command);}catch(error){this.set({error:modelError(error)});return;}
  this.cancelRead();const abort=new AbortController();this.writeAbort=abort;
  this.set({pending:{command:frozen,phase:'sending'},check:undefined,error:undefined,notice:'正在提交，输入已冻结。'});
  let result:ModelCommandResult;try{result=await this.service.command(clone(frozen),abort.signal);}catch{result={state:'unknown',operationId:frozen.operationId,reconciliationRequired:true};}
  if(this.disposed||this.snapshot.pending?.command!==frozen)return;
  await this.acceptResult(frozen,result);
 }
 private async acceptResult(command:ModelCommand,result:ModelCommandResult){
  if(!commandResult(result,command.operationId,command)||result.state==='unknown'){this.set({pending:{command,phase:'unknown'},notice:'提交结果尚未确认。请核对原操作，核对前不能编辑或提交新操作。',busy:undefined});return;}
  if(result.state==='rejected'||result.state==='conflict'){this.set({pending:undefined,busy:undefined,error:modelError({code:result.code}),notice:'服务已明确拒绝此操作，输入已保留。'});return;}
  this.set({pending:{command,phase:'committed',receipt:clone(result.receipt)},busy:undefined,notice:'提交已确认，正在读取指定修订。'});await this.readCommitted();
 }
 async reconcile(){
  const p=this.snapshot.pending;if(!p||p.phase!=='unknown'||this.snapshot.busy)return;const abort=new AbortController();this.writeAbort=abort;this.set({busy:'reconcile',error:undefined});
  try{const marker=await this.service.operation(p.command.operationId,abort.signal);if(this.disposed||this.snapshot.pending?.command!==p.command)return;
   if(!marker){this.set({busy:undefined,notice:'操作标记尚未确认。保留原操作，请稍后继续核对。'});return;}
   if(marker.operationId!==p.command.operationId||!commandResult(marker.result,p.command.operationId,p.command)||marker.result.state!=='committed')throw Error('操作回执与原命令不一致，仍需核对。');
   await this.acceptResult(p.command,marker.result);
  }catch(error){if(!this.disposed&&this.snapshot.pending?.command===p.command)this.set({busy:undefined,error:modelError(error),notice:'结果尚未确认，请继续核对原操作。'});}
 }
 async readCommitted(){
  const p=this.snapshot.pending;if(!p||p.phase!=='committed'||!p.receipt||this.snapshot.busy)return;
  const abort=new AbortController();this.writeAbort=abort;this.set({busy:'readback',error:undefined});const key=p.command.payload;
  try{
   const result=await this.service.model(key.modelId,key.version,p.receipt.revision,abort.signal);
   if(this.disposed||this.snapshot.pending?.command!==p.command)return;
   const expectedDigest=p.command.kind==='saveModel'?await canonicalModelDigest(p.command.payload):this.snapshot.editor?.saved?.digest;
   if(this.disposed||this.snapshot.pending?.command!==p.command)return;
   if(!result||!await modelRecord(result,key,p.receipt.revision)||result.digest!==expectedDigest||result.status!==(p.command.kind==='publishModel'?'published':'draft'))throw Error('已提交修订的模型标识、状态或摘要不一致。');
   if(this.disposed||this.snapshot.pending?.command!==p.command)return;
   const latest=await this.service.model(key.modelId,key.version,undefined,abort.signal);
   if(this.disposed||this.snapshot.pending?.command!==p.command)return;
   if(!latest||!await modelRecord(latest,key)||latest.revision<result.revision||latest.revision===result.revision&&(latest.digest!==result.digest||latest.status!==result.status))throw Error('当前模型修订、状态或摘要读回未确认，请重试。');
   if(this.disposed||this.snapshot.pending?.command!==p.command)return;
   const historical=latest.revision!==result.revision||latest.digest!==result.digest||latest.status!==result.status;
   this.set({editor:{definition:clone(result.definition),saved:clone(result),historical},pending:undefined,busy:undefined,notice:historical?'提交修订已读回；当前版本已变化，此修订仅供历史查看，请读取当前版本继续。':'提交已确认并读回修订 '+result.revision+'。'});
   void this.loadDirectory(1,true);
  }catch(error){if(!this.disposed&&this.snapshot.pending?.command===p.command)this.set({busy:undefined,error:modelError(error),notice:'提交已确认，读回待恢复。请重新读取已提交修订，不要重新提交。'});}
 }
}

/** Account owner keeps this bound while other official centers are selected. */
export function bindModelWorkspaceReloadProtection(session:ModelWorkspaceSession,target:Pick<Window,'addEventListener'|'removeEventListener'>){
 const guard=(event:BeforeUnloadEvent)=>{if(session.protected){event.preventDefault();event.returnValue='';}};
 target.addEventListener('beforeunload',guard);return()=>target.removeEventListener('beforeunload',guard);
}
