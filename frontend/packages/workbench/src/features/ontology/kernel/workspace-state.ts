import type {OntologyModel} from '../../../contracts/ontology.ts';
import type {OntologyKernelService,ModelDefinition,ModelRecord,ModelKey,ModelDirectory,ModelCheck,ModelCommand,ModelReceipt,ModelCommandResult,PropertyDefinition,PropertyKind} from '../../../contracts/ontology-kernel.ts';
import {canonicalModelDigest,definition,identifier,commandResult,modelRecord,prepareModelCommand,record as isRecord} from '../../../services/model-contract-validation.ts';
import {projectWorkbenchModel,synthesizeWorkbenchModel,workbenchModelFromDefinition} from '../../../services/ontology-workbench-projection.ts';
import {normalizeOntologyModel} from '../../../services/modeling-helpers.ts';
import {objectDraftSnapshot} from '../../../services/object-publication.ts';
import {modelError} from './model-messages.ts';
import {DEFAULT_TYPE_VERSION,INVALID_TYPE_IDENTIFIER,TYPE_MODEL_MULTIPLE_OBJECTS,TYPE_MODEL_RESERVED_VERSION,TYPE_NAME_REQUIRED,TYPE_NAME_TOO_LONG,adoptObjectTypeIdentity,emptyTypeModel,isReservedInternalVersion,typeIdentifier,typeKey} from './type-model.ts';

type Navigation={kind:'open';key:ModelKey;revision?:number}|{kind:'create';model:OntologyModel;key:ModelKey;newType?:boolean;containerDraft?:boolean};
export type CreateTypeInput={modelId:string;name:string;key?:string};
export type CreateOntologyInput={modelId:string;name:string;domain?:string;description?:string;version?:string;objectName?:string;objectKey?:string};
/**
 * The workbench edits one `OntologyModel`; the kernel-shaped definition is projected from it.
 * `definition` is kept as a value (not a getter) so redraws and tests can read it without
 * re-projecting, and so an unsupported local form stays visible instead of throwing mid-render.
 */
/** `newTypeDraft` distinguishes a brand-new ontology from a version copied for an existing one. */
export type ModelEditorState={model:OntologyModel;key:ModelKey;saved?:ModelRecord;historical:boolean;definition:ModelDefinition;newTypeDraft?:boolean;containerDraft?:boolean};
export type PendingModelCommand={command:ModelCommand;phase:'sending'|'unknown'|'committed';receipt?:ModelReceipt};
export type ModelWorkspaceState={directory?:ModelDirectory;directoryBusy:boolean;directoryError?:string;editor?:ModelEditorState;check?:ModelCheck;pending?:PendingModelCommand;busy?:'read'|'check'|'reconcile'|'readback';navigation?:Navigation;error?:string;notice?:string};
const clone=<T>(v:T):T=>structuredClone(v);
const SNAPSHOT_TIME=()=>new Date().toISOString();
const emptyModel=():OntologyModel=>normalizeOntologyModel({schemaVersion:2,working:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]});
const isWorkbenchModel=(value:unknown):value is OntologyModel=>isRecord(value)&&isRecord((value as OntologyModel).working);
/** Snapshot metadata the kernel definition carries so a read can rebuild the old workbench header. */
const snapshotMeta=(saved?:ModelRecord):{revision:number;updatedAt:string}|undefined=>{
 const sections=(saved?.definition.sections??{}) as Record<string,unknown>,snapshot=sections.snapshot;
 return isRecord(snapshot)&&typeof snapshot.revision==='number'&&typeof snapshot.updatedAt==='string'?{revision:snapshot.revision,updatedAt:snapshot.updatedAt}:undefined;
};
/** Extra `sections` partitions the typed core cannot express; a save must never drop them. */
const extraSections=(saved?:ModelRecord):Record<string,unknown>=>{
 const sections=(saved?.definition.sections??{}) as Record<string,unknown>;
 return Object.fromEntries(Object.entries(sections).filter(([key])=>key!=='source'&&key!=='snapshot'));
};
/**
 * A canonical type draft acknowledges the publication baseline the platform wrote into its
 * server-owned `sections.publishBase`. The user content must still match the submitted payload
 * exactly; only that closed metadata object may be added or replaced by the service.
 */
export const acknowledgedSaveDigest=async(incoming:ModelDefinition,stored:ModelDefinition):Promise<string>=>{
 const submitted=await canonicalModelDigest(incoming);
 const raw=isRecord(stored.sections)?stored.sections.publishBase:undefined;
 if(!isRecord(raw)||typeof raw.version!=='string'||raw.version.length===0||typeof raw.revision!=='number'||!Number.isSafeInteger(raw.revision)||raw.revision<0||typeof raw.digest!=='string'||!/^[a-f0-9]{64}$/.test(raw.digest))return submitted;
 const canonicalType=Array.isArray(incoming.objectTypes)&&incoming.objectTypes.length===1&&incoming.objectTypes[0]?.id===incoming.modelId;
 if(!canonicalType)return submitted;
 const sections=isRecord(incoming.sections)?incoming.sections:{};
 const baseline={version:raw.version,revision:raw.revision,digest:raw.digest};
 return canonicalModelDigest({...incoming,sections:{...sections,publishBase:baseline}});
};
/**
 * Projection used for display and payloads. A local form the kernel refuses (unknown property
 * type/cardinality) is kept visible instead of crashing the editor; the strict projection still
 * gates the actual save, so nothing invalid can be written.
 */
const KINDS=new Set(['string','number','boolean','date','enum','reference']);
const CARDINALITIES=new Set(['1:1','1:n','n:1','n:n']);
const property = (value: unknown) => (isRecord(value) ? value : {});
/**
 * Unsupported local forms are caught on the model itself: the projection coerces e.g. a
 * non-string `type` through `String(...)`, so validating only the projected definition would
 * silently accept an array kind. The editor must refuse to project, not rewrite, such input.
 */
function unsupportedModel(model:OntologyModel):string|undefined{
 const objects=Array.isArray(model.working?.objects)?model.working.objects:[];
 if(objects.some(object=>(Array.isArray(object.properties)?object.properties:[]).some(item=>{const value=property(item);return typeof value.type!=='string'||!KINDS.has(value.type);})))return 'UNSUPPORTED_PROPERTY_TYPE';
 const relations=Array.isArray(model.working?.relations)?model.working.relations:[];
 return relations.some(item=>{const relation=property(item);return typeof relation.from!=='string'||typeof relation.to!=='string'||typeof relation.id!=='string'||!CARDINALITIES.has(typeof relation.cardinality==='string'?relation.cardinality:'n:n');})?'UNSUPPORTED_CARDINALITY':undefined;
}
function deriveDefinition(model:OntologyModel,key:ModelKey,saved?:ModelRecord):ModelDefinition{
 const meta=snapshotMeta(saved),unsupported=unsupportedModel(model);
 if(!unsupported)return projectWorkbenchModel(model,key,meta);
 const properties=(value:unknown):PropertyDefinition[]=>(Array.isArray(value)?value:[]).map(item=>{
  const value=property(item);
  return {id:String(value.id??''),kind:(value.type as PropertyKind),required:value.required===true,
   ...(typeof value.name==='string'?{name:value.name}:{}),...(typeof value.key==='string'?{key:value.key}:{}),
   ...(typeof value.origin==='string'?{origin:value.origin}:{}),...(typeof value.description==='string'?{description:value.description}:{})};
 });
 const objects=Array.isArray(model.working?.objects)?model.working.objects:[];
 return {modelId:key.modelId,version:key.version,
  objectTypes:objects.map(object=>({id:String(object.id),properties:properties(object.properties),...(typeof object.name==='string'?{name:object.name}:{}),...(typeof object.key==='string'?{key:object.key}:{}),...(typeof object.parentId==='string'?{parentId:object.parentId}:{}),...(typeof object.description==='string'?{description:object.description}:{})})),
  relationTypes:[],sections:{source:model,...(meta?{snapshot:meta}:{})}};
}
/** Build the save payload: the whole workbench model in `sections.source` plus its typed core. */
function payloadFor(editor:ModelEditorState):ModelDefinition{
 const unsupported=unsupportedModel(editor.model);
 if(unsupported)throw Object.assign(new Error('unsupported local form'),{code:unsupported});
 const projected=projectWorkbenchModel(editor.model,editor.key,snapshotMeta(editor.saved)??{revision:editor.saved?.revision??0,updatedAt:SNAPSHOT_TIME()});
 const extra=extraSections(editor.saved);
 if(!Object.keys(extra).length)return projected;
 return {...projected,sections:{...extra,...projected.sections}};
}
const editorState=(model:OntologyModel,key:ModelKey,saved?:ModelRecord,historical=false,newTypeDraft=false,containerDraft=false):ModelEditorState=>({model,key,...(saved?{saved}:{}),historical,definition:deriveDefinition(model,key,saved),...(newTypeDraft?{newTypeDraft:true}:{}),...(containerDraft?{containerDraft:true}:{})});
const ONTOLOGY_CONTAINER_PREFIX='ontology-';
/** Mirrors the kernel's `isOntologyContainerModelId`: an `ontology-*` id is an ontology container, never a canonical type model. */
const isOntologyContainerModelId=(modelId:string):boolean=>typeof modelId==='string'&&modelId.startsWith(ONTOLOGY_CONTAINER_PREFIX)&&modelId.length>ONTOLOGY_CONTAINER_PREFIX.length;
/**
 * ADR 0024 save guard for a draft that has never been saved: a canonical type model must become one
 * object type whose id is the model id. A historical `object-*` placeholder is rewritten once (with
 * its references); anything else with more than one object type is refused instead of publishing a
 * model library as an ontology. Saved models, ontology container drafts and `ontology-*` containers
 * (which may hold several object types and keep their own object ids) are never rewritten here.
 */
function newTypeIdentity(editor:ModelEditorState):{editor?:ModelEditorState;error?:string}{
 if(editor.saved||editor.containerDraft||isOntologyContainerModelId(editor.key.modelId))return {};
 const objects=Array.isArray(editor.model.working?.objects)?editor.model.working.objects:[];
 if(objects.length>1)return {error:TYPE_MODEL_MULTIPLE_OBJECTS};
 if(objects.length!==1)return {};
 const modelId=typeIdentifier(editor.key.modelId);
 if(!modelId||objects[0].id===modelId)return {};
   return {editor:editorState(adoptObjectTypeIdentity(editor.model,modelId),editor.key,undefined,false,editor.newTypeDraft===true,false)};
}

/** Bounded automatic readback recovery after a write command has already been confirmed. */
export type ModelWorkspaceSessionOptions={
 /** Extra automatic read attempts after the first readback of a confirmed commit fails. Default 3 (0 disables). */
 readbackRetries?:number;
 /** First automatic retry delay in milliseconds; doubles per retry. Default 400. */
 readbackRetryDelayMs?:number;
 /** Upper bound for a single automatic retry delay in milliseconds. Default 2000. */
 readbackRetryMaxDelayMs?:number;
 /** Injectable backoff sleep, used by tests to drive recovery deterministically. */
 sleep?:(ms:number)=>Promise<void>;
};
type ReadbackRecovery={command:ModelCommand;token:number;retriesScheduled:number};
const defaultSleep=(ms:number):Promise<void>=>new Promise(resolve=>{setTimeout(resolve,ms);});
const boundedInteger=(value:unknown,fallback:number,min:number,max:number):number=>typeof value==='number'&&Number.isSafeInteger(value)?Math.min(max,Math.max(min,value)):fallback;
const boundedDelay=(value:unknown,fallback:number):number=>typeof value==='number'&&Number.isFinite(value)?Math.min(10000,Math.max(0,value)):fallback;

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
 /** Automatic readback wake-ups for the currently confirmed command; never authorizes a write. */
 private recovery?:ReadbackRecovery;
 private readonly retryCount:number;
 private readonly retryDelayMs:number;
 private readonly retryMaxDelayMs:number;
 private readonly sleep:(ms:number)=>Promise<void>;
 private readonly service:OntologyKernelService;
 constructor(service:OntologyKernelService,options:ModelWorkspaceSessionOptions={}){
  this.service=service;
  this.retryCount=boundedInteger(options.readbackRetries,3,0,10);
  this.retryDelayMs=boundedDelay(options.readbackRetryDelayMs,400);
  this.retryMaxDelayMs=Math.max(this.retryDelayMs,boundedDelay(options.readbackRetryMaxDelayMs,2000));
  this.sleep=typeof options.sleep==='function'?options.sleep:defaultSleep;
 }
 subscribe(listener:()=>void){this.listeners.add(listener);return()=>{this.listeners.delete(listener);};}
 private set(patch:Partial<ModelWorkspaceState>){if(this.disposed)return;this.snapshot={...this.snapshot,...patch};for(const listener of this.listeners)listener();}
 get dirty(){const e=this.snapshot.editor;return !!e&&(!e.saved||JSON.stringify(e.model)!==JSON.stringify(workbenchModelFromDefinition(e.saved.definition)));}
 get readonly(){const e=this.snapshot.editor;return !e||e.historical||e.saved?.status==='published'||!!this.snapshot.pending;}
 get protected(){return this.dirty||!!this.snapshot.pending;}
 get canPublish(){const s=this.snapshot,e=s.editor,c=s.check;return !this.readonly&&!this.dirty&&!s.busy&&!!e?.saved&&!!c?.valid&&c.status==='draft'&&c.revision===e.saved.revision&&c.model.digest===e.saved.digest&&c.model.modelId===e.key.modelId&&c.model.version===e.key.version;}
 /** Invalidate waiting automatic wake-ups. Read-only: it never resends the already confirmed command. */
 private resetRecovery(){if(this.recovery){this.recovery.token++;this.recovery=undefined;}}
 private cancelRead(){this.readAbort?.abort();this.task++;}
 dispose(){this.disposed=true;this.resetRecovery();this.cancelRead();this.directoryAbort?.abort();this.writeAbort?.abort();this.listeners.clear();this.snapshot={directoryBusy:false};}

 async loadDirectory(page=1,reset=false){
  if(this.disposed)return;
  this.directoryAbort?.abort();const abort=new AbortController();this.directoryAbort=abort;const token=++this.directoryTask;
  const current=this.snapshot.directory;this.set({directoryBusy:true,directoryError:undefined});
  try{const value=await this.service.models({page,pageSize:20,...(!reset&&current?{dataRevision:current.dataRevision}:{})},abort.signal);if(!this.disposed&&token===this.directoryTask)this.set({directory:value});}
  catch(error){if(!this.disposed&&token===this.directoryTask&&!abort.signal.aborted)this.set({directory:undefined,directoryError:modelError(error)});}
  finally{if(!this.disposed&&token===this.directoryTask)this.set({directoryBusy:false});}
 }
 /**
  * Read one immutable kernel version without opening it in the editor. The version page uses this
  * for read-only comparison: it must never swap the working draft, clear a pending operation or
  * change the selected key, unlike `open`/`performNavigation`.
  */
  async readVersion(key:ModelKey):Promise<ModelRecord|null>{
   if(this.disposed)throw Error('工作台已关闭，无法读取版本。');
   if(!identifier(key.modelId)||!identifier(key.version))throw Error('版本标识无效，无法读取定义。');
   return this.service.model(key.modelId,key.version);
  }
  /**
   * Read one object type's own version directory (active, drafts, history and internal copies).
   * The generic workspace directory pages by version for the landing, so filtering its first page
   * hides every version of a type that sorts later. This scoped, server-filtered read keeps the
   * release page complete and its page count truthful without walking or truncating other types.
   */
  async loadModelVersions(modelId:string,page=1,signal?:AbortSignal):Promise<ModelDirectory>{
   if(this.disposed)throw Error('工作台已关闭，无法读取版本。');
   if(!identifier(modelId)||!Number.isSafeInteger(page)||page<1)throw Error('本体版本目录查询无效。');
   return this.service.models({modelId,page,pageSize:20},signal);
  }
 private async navigate(intent:Navigation){
  if(this.disposed)return;
  if(this.snapshot.pending){this.set({notice:'原操作尚未核对完成，请先核对操作或恢复已提交读回。'});return;}
  if(this.dirty){this.set({navigation:clone(intent)});return;}
  await this.performNavigation(intent);
 }
 async open(key:ModelKey,revision?:number){await this.navigate({kind:'open',key:clone(key),...(revision===undefined?{}:{revision})});}
 /**
  * Leave the workbench and show the ontology list again. Dirty drafts and unreconciled
  * operations stay where they are: the user gets a readable notice instead of losing input.
  */
 closeEditor(){
  if(this.disposed)return;
  if(this.snapshot.pending){this.set({notice:'原操作尚未核对完成，请先核对操作或恢复已提交读回。'});return;}
  if(this.dirty){this.set({notice:'当前有未保存修改。请先保存草稿，再返回本体列表。'});return;}
  this.cancelRead();
  this.set({editor:undefined,check:undefined,navigation:undefined,error:undefined,notice:undefined});
 }
 /** Start a new ontology (not a version); the version page collects the ontology identifier. */
 create(){void this.navigate({kind:'create',model:emptyModel(),key:{modelId:'',version:'1'}});}
 /**
  * ADR 0024 create path: the new ontology *is* its object type, so the draft is born as a kernel
  * type model — key `(modelId, 1.0)` and exactly one object type with `id === modelId`. The user
  * is no longer asked to fill a container id later and no `object-<uuid>` placeholder is created.
  */
 createType(input:CreateTypeInput):boolean{
  if(this.disposed)return false;
  if(this.snapshot.pending){this.set({notice:'原操作尚未核对完成，请先核对操作或恢复已提交读回。'});return false;}
  if(this.dirty){this.set({notice:'当前有未保存修改。请先保存草稿，再新建本体。'});return false;}
  const modelId=typeIdentifier(input.modelId);
  if(!modelId){this.set({error:INVALID_TYPE_IDENTIFIER});return false;}
  const name=typeof input.name==='string'?input.name.trim():'';
  if(!name){this.set({error:TYPE_NAME_REQUIRED});return false;}
  if(name.length>120){this.set({error:TYPE_NAME_TOO_LONG});return false;}
  const key=typeKey(typeof input.key==='string'?input.key:undefined,name,modelId);
  this.cancelRead();
  void this.navigate({kind:'create',model:emptyTypeModel(modelId,name,key),key:{modelId,version:DEFAULT_TYPE_VERSION},newType:true});
  return true;
 }
  /**
   * Create a multi-object ontology container draft. Unlike the legacy single-type shortcut
   * (`createType`), the container keeps its own `ontology-*` identity and is allowed to hold
   * several object types, interfaces and shared relation/action definitions.
   */
  createOntology(input:CreateOntologyInput):boolean{
   if(this.disposed)return false;
   if(this.snapshot.pending){this.set({notice:'原操作尚未核对完成，请先核对操作或恢复已提交读回。'});return false;}
   if(this.dirty){this.set({notice:'当前有未保存修改。请先保存草稿，再新建本体。'});return false;}
   const modelId=typeIdentifier(input.modelId);
   if(!modelId){this.set({error:INVALID_TYPE_IDENTIFIER});return false;}
   const name=typeof input.name==='string'?input.name.trim():'';
   if(!name){this.set({error:TYPE_NAME_REQUIRED});return false;}
   if(name.length>120){this.set({error:TYPE_NAME_TOO_LONG});return false;}
   const version=typeof input.version==='string'&&input.version.trim()?input.version.trim():DEFAULT_TYPE_VERSION;
   if(!identifier(version)||isReservedInternalVersion(version)){this.set({error:TYPE_MODEL_RESERVED_VERSION});return false;}
   const objectName=(typeof input.objectName==='string'&&input.objectName.trim())||`${name}核心对象`;
   if(objectName.length>120){this.set({error:TYPE_NAME_TOO_LONG});return false;}
   const objectKey=typeKey(input.objectKey,objectName,`object_type_${modelId}`);
   const objectId=`obj-${crypto.randomUUID()}`;
   const base=emptyTypeModel(modelId,objectName,objectKey);
   const object=base.working.objects[0];object.id=objectId;
   const domain=(typeof input.domain==='string'&&input.domain.trim())||'业务本体';
   const model=normalizeOntologyModel({...base,meta:{name,domain,description:typeof input.description==='string'?input.description.trim():''}} as OntologyModel);
   this.cancelRead();
   void this.navigate({kind:'create',model,key:{modelId,version},containerDraft:true});
   return true;
  }
 /**
  * Create a version of an existing ontology. The ontology identity never changes; only the
  * version label is new. Content is copied from the selected published/active version so the
  * new version is a real successor, not a separate model that happens to have a similar name.
  */
 async createVersion(base:ModelKey,version:string):Promise<boolean>{
  if(this.disposed||this.snapshot.pending)return false;
  if(!identifier(base.modelId)||!identifier(base.version)){this.set({error:'本体版本不存在，无法创建新版本。'});return false;}
  if(!identifier(version)||version===base.version){this.set({error:'请输入不同的有效新版本标识。'});return false;}
  if(isReservedInternalVersion(version)){this.set({error:TYPE_MODEL_RESERVED_VERSION});return false;}
  try{
   const record=await this.service.model(base.modelId,base.version);
   if(!record)throw Error('本体版本不存在，无法创建新版本。');
   const model=normalizeOntologyModel(workbenchModelFromDefinition(record.definition));
   await this.navigate({kind:'create',model,key:{modelId:base.modelId,version},...(isOntologyContainerModelId(base.modelId)?{containerDraft:true}:{})});
   return true;
  }catch(error){this.set({error:modelError(error)});return false;}
 }
 /** Only the identity of an unsaved model can still change; a saved model must be copied. */
 setKey(patch:Partial<ModelKey>){
  const e=this.snapshot.editor;if(!e||this.readonly)return;
  if(patch.version!==undefined&&isReservedInternalVersion(patch.version)){this.set({error:TYPE_MODEL_RESERVED_VERSION});return;}
 const key={modelId:patch.modelId??e.key.modelId,version:patch.version??e.key.version};
  if(e.saved&&(key.modelId!==e.key.modelId||key.version!==e.key.version)){this.set({error:'已保存本体版本的标识和版本不能更换，请使用复制到新版本。'});return;}
  this.cancelRead();this.set({editor:editorState(e.model,key,e.saved,e.historical,e.newTypeDraft===true,e.containerDraft===true),check:undefined,busy:undefined,error:undefined,notice:undefined});
 }
 /** A new version copies the whole workbench model (all partitions and extra sections). */
 copyVersion(version:string){const e=this.snapshot.editor;if(!e||this.snapshot.pending)return;if(!identifier(e.key.modelId)){this.set({error:'请先保存本体标识，再创建新版本。'});return;}if(isReservedInternalVersion(version)){this.set({error:TYPE_MODEL_RESERVED_VERSION});return;}if(!identifier(version)||version===e.key.version){this.set({error:'请输入不同的有效新版本标识。'});return;}const containerDraft=e.containerDraft===true||isOntologyContainerModelId(e.key.modelId);void this.navigate({kind:'create',model:clone(e.model),key:{modelId:e.key.modelId,version},...(containerDraft?{containerDraft:true}:{})});}
 async resolveNavigation(choice:'keep'|'discard'){
  const intent=this.snapshot.navigation;this.set({navigation:undefined});if(choice==='discard'&&intent)await this.performNavigation(intent);
 }
 private async performNavigation(intent:Navigation){
  this.cancelRead();this.set({editor:undefined,check:undefined,error:undefined,notice:undefined,busy:undefined,navigation:undefined});
  if(intent.kind==='create'){this.set({editor:editorState(clone(intent.model),clone(intent.key),undefined,false,intent.newType===true,intent.containerDraft===true)});return;}
  const abort=new AbortController();this.readAbort=abort;const token=this.task;this.set({busy:'read'});
  try{const result=await this.service.model(intent.key.modelId,intent.key.version,intent.revision,abort.signal);
   if(this.disposed||token!==this.task||abort.signal.aborted)return;
   if(!result)throw Error('本体版本或指定修订不存在。');
   if(!await modelRecord(result,intent.key,intent.revision))throw Error('本体版本标识、修订或定义摘要与请求不一致。');
   if(this.disposed||token!==this.task||abort.signal.aborted)return;
   const model=normalizeOntologyModel(workbenchModelFromDefinition(result.definition));
   this.set({editor:{model,key:clone(intent.key),saved:clone(result),historical:intent.revision!==undefined,definition:clone(result.definition)}});
  }catch(error){if(!this.disposed&&token===this.task&&!abort.signal.aborted)this.set({error:modelError(error)});}
  finally{if(!this.disposed&&token===this.task)this.set({busy:undefined});}
 }
 /**
  * Apply a whole workbench model (object/relation/definition partitions) to the editor.
  * A kernel definition may also be passed for headless callers and tests; it is opened through
  * the shared projection so the editor always edits one shape.
  */
 edit(value:OntologyModel|ModelDefinition){
  const e=this.snapshot.editor;if(this.readonly||this.snapshot.busy==='readback')return;
  let model:OntologyModel,key:ModelKey=e?.key??{modelId:'',version:''};
  if(isWorkbenchModel(value))model=normalizeOntologyModel(clone(value));
  else{
   // Typed-core shaped input (headless callers and tests). The live model keeps the lossless
   // `sections` partitions, so a definition-shaped edit is read as its typed core only.
   const value2=value as ModelDefinition;
   if(e?.saved&&(value2.modelId!==key.modelId||value2.version!==key.version)){this.set({error:'已保存本体版本的标识和版本不能更换，请使用复制到新版本。'});return;}
   key={modelId:value2.modelId??key.modelId,version:value2.version??key.version};
   model=normalizeOntologyModel(synthesizeWorkbenchModel(value2));
  }
  this.cancelRead();
  this.set({editor:editorState(model,key,e?.saved,e?.historical??false,e?.newTypeDraft===true,e?.containerDraft===true),check:undefined,busy:undefined,error:undefined,notice:undefined});
 }
 /** Convenience for the editor's object/property/collection mutations. */
 editModel(mutate:(model:OntologyModel)=>OntologyModel){
  const e=this.snapshot.editor;if(!e)return;this.edit(mutate(clone(e.model)));
 }
 /** Drop unsaved local edits and return to the last committed revision (or close an unsaved draft). */
 discardChanges():boolean{
  const e=this.snapshot.editor;if(!e||this.snapshot.pending)return false;
  if(!e.saved){this.cancelRead();this.set({editor:undefined,check:undefined,error:undefined,notice:undefined,navigation:undefined});return true;}
  const model=normalizeOntologyModel(workbenchModelFromDefinition(e.saved.definition));
  this.cancelRead();
  this.set({editor:editorState(model,e.key,e.saved,e.historical),check:undefined,error:undefined,notice:'已放弃未保存修改。',navigation:undefined});
  return true;
 }
 async check(){
  const e=this.snapshot.editor;if(!e?.saved||this.readonly||this.dirty||this.snapshot.busy)return;
  this.cancelRead();const token=this.task,abort=new AbortController();this.readAbort=abort;this.set({busy:'check',error:undefined,check:undefined});
  try{const result=await this.service.checkModel(e.key.modelId,e.key.version,e.saved.revision,abort.signal);
   if(this.disposed||token!==this.task||abort.signal.aborted)return;
   if(result.model.modelId!==e.key.modelId||result.model.version!==e.key.version||result.revision!==e.saved.revision||result.model.digest!==e.saved.digest||result.status!=='draft')throw Error('校验结果与已保存模型的版本、修订或摘要不一致，请重新读取。');
   this.set({check:clone(result),notice:result.valid?'发布校验通过，确认后可发布。':'发布校验未通过，请修正以下问题。'});
  }catch(error){if(!this.disposed&&token===this.task&&!abort.signal.aborted)this.set({error:modelError(error)});}
  finally{if(!this.disposed&&token===this.task)this.set({busy:undefined});}
 }
 /** Save the current editor through the one kernel command; resolves after the revision is read back. */
 async save():Promise<boolean>{
  const e=this.snapshot.editor;if(!e||this.readonly||this.snapshot.busy)return false;
  let payload:ModelDefinition;
  try{payload=payloadFor(e);}catch(error){this.set({error:modelError(error)});return false;}
  if(!definition(payload)){this.set({error:'请填写有效的本体标识、版本及至少一个对象类型；属性、角色标识不能重复，角色基数须有效。'});return false;}
  // Same closed envelope the transport uses, checked before the ADR 0024 identity guard so an
  // oversized draft keeps its own size error instead of a type-shape one.
  try{prepareModelCommand({operationId:crypto.randomUUID(),expectedRevision:e.saved?.revision??0,kind:'saveModel',payload});}
  catch(error){this.set({error:modelError(error)});return false;}
  const identity=newTypeIdentity(e);
  if(identity.error){this.set({error:identity.error});return false;}
  if(identity.editor){
   try{payload=payloadFor(identity.editor);}catch(error){this.set({error:modelError(error)});return false;}
   if(!definition(payload)){this.set({error:'请填写有效的本体标识、版本及至少一个对象类型；属性、角色标识不能重复，角色基数须有效。'});return false;}
   // Adopt the repaired identity in the live editor so the header and the payload agree.
   this.cancelRead();this.set({editor:identity.editor,check:undefined,error:undefined});
  }
  return this.send({operationId:crypto.randomUUID(),expectedRevision:e.saved?.revision??0,kind:'saveModel',payload});
 }
 async publish():Promise<boolean>{if(!this.canPublish)return false;const e=this.snapshot.editor!;return this.send({operationId:crypto.randomUUID(),expectedRevision:e.saved!.revision,kind:'publishModel',payload:{modelId:e.key.modelId,version:e.key.version}});}
 /**
  * Roll back the active publication to an already-published immutable version. This is a pointer
  * move: `expectedRevision` pins the currently active record so a concurrent publish cannot be
  * silently overwritten. No model content is edited or rewritten here.
  */
 async activateVersion(version:string, activeRevision:number):Promise<boolean>{
  const e=this.snapshot.editor;
  if(!e?.saved||this.dirty||this.snapshot.pending||this.snapshot.busy){this.set({error:'请先保存或放弃当前修改，再切换生效版本。'});return false;}
  if(!identifier(version)||isReservedInternalVersion(version)){this.set({error:'目标版本标识无效，无法切换生效版本。'});return false;}
  if(!Number.isInteger(activeRevision)||activeRevision<1){this.set({error:'未找到当前生效版本，请刷新版本历史后重试。'});return false;}
  return this.send({operationId:crypto.randomUUID(),expectedRevision:activeRevision,kind:'activateModel',payload:{modelId:e.key.modelId,version}});
 }
 /**
  * Publish one object version from the saved draft and let the kernel derive the next whole-model
  * snapshot. The draft must be clean so the server can prove no other object changed.
  */
 async publishObjectRelease(objectId:string,version:string,note=''):Promise<boolean>{
  const e=this.snapshot.editor;
  if(!e?.saved||e.saved.status!=='draft'||this.dirty||this.snapshot.pending||this.snapshot.busy){this.set({error:'请先保存当前草稿；对象发布要求工作区没有未保存输入。'});return false;}
  if(!/^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*))?$/.test(version)||version.length>32){this.set({error:'对象版本须为 1.2 或 1.2.3 形式。'});return false;}
  const object=e.model.working.objects.find(item=>item.id===objectId);
  if(!object){this.set({error:'当前编辑会话中找不到要发布的对象。'});return false;}
  if(!this.service.activeModel){this.set({error:'当前服务不支持读取当前生效快照。'});return false;}
  try{
   const active=await this.service.activeModel();
   if(!active||active.definition.modelId!==e.key.modelId)throw Error('当前生效快照与编辑对象不一致，请刷新目录后重试。');
   if(active.status!=='published')throw Error('当前生效快照不可用，请刷新目录后重试。');
   const snapshot=objectDraftSnapshot(e.model,objectId) as unknown as Record<string,unknown>;
   return this.send({operationId:crypto.randomUUID(),expectedRevision:active.revision,kind:'publishObjectRelease',payload:{
    modelId:e.key.modelId,objectId,version,
    source:{modelId:e.key.modelId,version:e.key.version,revision:e.saved.revision},
    release:{objectId,version,...(object.name?{objectName:object.name}:{}),...(object.key?{objectKey:object.key}:{}),...(note.trim()?{note:note.trim()}:{}),publication:'formal',snapshot},
   }});
  }catch(error){this.set({error:modelError(error)});return false;}
 }
 private async send(command:ModelCommand):Promise<boolean>{
  let frozen:ModelCommand;try{frozen=prepareModelCommand(command);}catch(error){this.set({error:modelError(error)});return false;}
  this.cancelRead();this.resetRecovery();const abort=new AbortController();this.writeAbort=abort;
  this.set({pending:{command:frozen,phase:'sending'},check:undefined,error:undefined,notice:'正在提交，输入已冻结。'});
  let result:ModelCommandResult;try{result=await this.service.command(clone(frozen),abort.signal);}catch{result={state:'unknown',operationId:frozen.operationId,reconciliationRequired:true};}
  if(this.disposed||this.snapshot.pending?.command!==frozen)return false;
  return this.acceptResult(frozen,result);
 }
 private async acceptResult(command:ModelCommand,result:ModelCommandResult):Promise<boolean>{
  if(!commandResult(result,command.operationId,command)||result.state==='unknown'){this.resetRecovery();this.set({pending:{command,phase:'unknown'},notice:'提交结果尚未确认。请核对原操作，核对前不能编辑或提交新操作。',busy:undefined});return false;}
  if(result.state==='rejected'||result.state==='conflict'){this.resetRecovery();this.set({pending:undefined,busy:undefined,error:modelError({code:result.code}),notice:'服务已明确拒绝此操作，输入已保留。'});return false;}
  this.set({pending:{command,phase:'committed',receipt:clone(result.receipt)},busy:undefined,notice:'提交已确认，正在读取指定修订。'});return this.readCommitted();
 }
 async reconcile(){
  const p=this.snapshot.pending;if(!p||p.phase!=='unknown'||this.snapshot.busy)return;this.resetRecovery();const abort=new AbortController();this.writeAbort=abort;this.set({busy:'reconcile',error:undefined});
  try{const marker=await this.service.operation(p.command.operationId,abort.signal);if(this.disposed||this.snapshot.pending?.command!==p.command)return;
   if(!marker){this.set({busy:undefined,notice:'操作标记尚未确认。保留原操作，请稍后继续核对。'});return;}
   if(marker.operationId!==p.command.operationId||!commandResult(marker.result,p.command.operationId,p.command)||marker.result.state!=='committed')throw Error('操作回执与原命令不一致，仍需核对。');
   await this.acceptResult(p.command,marker.result);
  }catch(error){if(!this.disposed&&this.snapshot.pending?.command===p.command)this.set({busy:undefined,error:modelError(error),notice:'结果尚未确认，请继续核对原操作。'});}
 }
  /**
   * Read back the exact revision a confirmed command produced, then update the editor from it.
   * A failed attempt keeps the confirmed receipt locked as `pending` (a write is never resent) and
   * schedules bounded automatic re-reads with a short backoff. Calling this method manually (the
   * “恢复读回” action) supersedes a waiting backoff and attempts immediately. Only reads run here.
   */
  async readCommitted():Promise<boolean>{
   const p=this.snapshot.pending;if(!p||p.phase!=='committed'||!p.receipt||this.snapshot.busy)return false;
   const recovery=this.recovery?.command===p.command?this.recovery:(this.recovery={command:p.command,token:0,retriesScheduled:0});
   const token=++recovery.token;
   const ok=await this.attemptReadback(p);
   if(ok)return true;
   if(this.disposed||this.snapshot.pending!==p||this.recovery!==recovery||recovery.token!==token)return false;
   this.scheduleAutomaticRetry(p,recovery);
   return false;
  }
  /** Schedule the next automatic readback; the retry budget bounds how many wake-ups can exist. */
  private scheduleAutomaticRetry(p:PendingModelCommand,recovery:ReadbackRecovery){
   if(this.retryCount<=0||recovery.retriesScheduled>=this.retryCount){this.set({notice:'提交已确认，读回待恢复。请重新读取已提交修订，不要重新提交。'});return;}
   const attempt=recovery.retriesScheduled+1;
   recovery.retriesScheduled=attempt;
   const delay=Math.min(this.retryMaxDelayMs,this.retryDelayMs*2**(attempt-1));
   const token=++recovery.token;
   this.set({notice:`提交已确认，读回待恢复，正在自动重试（第 ${attempt}/${this.retryCount} 次）…请勿重新提交。`});
   let wait:Promise<void>;
   try{wait=Promise.resolve(this.sleep(delay));}catch{wait=Promise.resolve();}
   void wait.then(()=>this.resumeAutomaticReadback(p,recovery,token),()=>this.resumeAutomaticReadback(p,recovery,token));
  }
  /** Run one scheduled readback attempt when its backoff elapses; superseded wake-ups simply exit. */
  private async resumeAutomaticReadback(p:PendingModelCommand,recovery:ReadbackRecovery,token:number):Promise<void>{
   if(this.disposed||this.recovery!==recovery||recovery.token!==token)return;
   const pending=this.snapshot.pending;
   if(pending!==p||pending.phase!=='committed'||!pending.receipt)return;
   if(this.snapshot.busy)return;
   const ok=await this.attemptReadback(pending);
   if(ok)return;
   if(this.disposed||this.snapshot.pending!==pending||this.recovery!==recovery||recovery.token!==token)return;
   this.scheduleAutomaticRetry(pending,recovery);
  }
  /**
   * One read-only verification pass over the committed receipt. Every guard compares the pending
   * snapshot identity captured before the await so a stale or superseded pass cannot touch state.
   */
  private async attemptReadback(p:PendingModelCommand):Promise<boolean>{
   if(this.disposed||this.snapshot.pending!==p||p.phase!=='committed'||!p.receipt)return false;
   const receipt=p.receipt;
   const abort=new AbortController();this.writeAbort=abort;this.set({busy:'readback'});
   try{
    let key:ModelKey;
    if(p.command.kind==='publishObjectRelease'){
     if(!this.service.activeModel)throw Error('当前服务不支持读取当前生效快照。');
     const active=await this.service.activeModel(abort.signal);
     if(this.disposed||this.snapshot.pending!==p)return false;
     if(!active)throw Error('对象版本已提交，但当前生效快照尚未可读。');
     key={modelId:active.definition.modelId,version:active.definition.version};
    }else key=p.command.payload as ModelKey;
    const result=await this.service.model(key.modelId,key.version,receipt.revision,abort.signal);
    if(this.disposed||this.snapshot.pending!==p)return false;
    if(!result)throw Error('已提交修订的本体版本标识、状态或摘要不一致。');
    let expectedDigest:string|undefined;
    if(p.command.kind==='saveModel')expectedDigest=await acknowledgedSaveDigest(p.command.payload,result.definition);
    else if(p.command.kind==='publishModel'){
     // Publishing must keep the exact saved content: compare against the draft digest the user validated.
     expectedDigest=this.snapshot.editor?.saved?.digest;
     if(expectedDigest===undefined)throw Error('已提交修订的本体版本标识、状态或摘要不一致。');
    }
    if(this.disposed||this.snapshot.pending!==p)return false;
    const expectedStatus=p.command.kind==='publishModel'||p.command.kind==='publishObjectRelease'||p.command.kind==='activateModel'?'published':'draft';
    if(!await modelRecord(result,key,receipt.revision)||(expectedDigest!==undefined&&result.digest!==expectedDigest)||result.status!==expectedStatus)throw Error('已提交修订的本体版本标识、状态或摘要不一致。');
    if(this.disposed||this.snapshot.pending!==p)return false;
    const latest=await this.service.model(key.modelId,key.version,undefined,abort.signal);
    if(this.disposed||this.snapshot.pending!==p)return false;
    if(!latest||!await modelRecord(latest,key)||latest.revision<result.revision||latest.revision===result.revision&&(latest.digest!==result.digest||latest.status!==result.status))throw Error('当前本体修订、状态或摘要读回未确认，请重试。');
    if(this.disposed||this.snapshot.pending!==p)return false;
    const historical=latest.revision!==result.revision||latest.digest!==result.digest||latest.status!==result.status;
    const model=normalizeOntologyModel(workbenchModelFromDefinition(result.definition));
    this.resetRecovery();
    this.set({editor:{model,key:clone(key),saved:clone(result),historical,definition:clone(result.definition)},check:undefined,pending:undefined,busy:undefined,error:undefined,notice:historical?'提交修订已读回；当前版本已变化，此修订仅供历史查看，请读取当前版本继续。':p.command.kind==='publishObjectRelease'?'对象版本已发布，并生成当前生效快照 '+key.version+'。':'提交已确认并读回修订 '+result.revision+'。'});
    void this.loadDirectory(1,true);
    return true;
   }catch(error){if(!this.disposed&&this.snapshot.pending===p)this.set({busy:undefined,error:modelError(error)});return false;}
  }
}

/** Account owner keeps this bound while other official centers are selected. */
export function bindModelWorkspaceReloadProtection(session:ModelWorkspaceSession,target:Pick<Window,'addEventListener'|'removeEventListener'>){
 const guard=(event:BeforeUnloadEvent)=>{if(session.protected){event.preventDefault();event.returnValue='';}};
 target.addEventListener('beforeunload',guard);return()=>target.removeEventListener('beforeunload',guard);
}

/** A snapshot-shaped view used by the existing read-only publication helpers. */
export function snapshotOf(session:ModelWorkspaceSession){
 const editor=session.snapshot.editor;if(!editor)return undefined;
 return {schemaVersion:1 as const,revision:editor.saved?.revision??0,updatedAt:snapshotMeta(editor.saved)?.updatedAt??'',source:'database' as const,model:editor.model};
}
