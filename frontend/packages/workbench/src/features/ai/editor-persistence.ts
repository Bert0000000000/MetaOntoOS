import type {AiCreateInput,AiSaveInput,AiResource,AiService} from '../../contracts/ai.ts';
import {AiServiceError} from '../../services/http-ai-service.ts';
import type {MethodEdit} from './editor-model.ts';
import type {ModelEdit} from './model-editor-model.ts';
import {methodEditStore,type RetainedMethodEdit} from './edit-session.ts';

export type AiEdit=MethodEdit|ModelEdit;
export interface EditorPersistenceOptions<E extends AiEdit,R extends AiResource>{
 kind:R['kind'];resource:R|null;service:AiService;retained?:RetainedMethodEdit|null;
 empty:()=>E;fromResource:(resource:R)=>E;input:(edit:E)=>AiCreateInput|AiSaveInput;
 acceptEdit:(edit:AiEdit)=>edit is E;acceptResource:(resource:AiResource)=>resource is R;
 onSaved:(resource:R)=>void;
}
export interface EditorPersistenceState<E extends AiEdit,R extends AiResource>{edit:E;error:string;busy:boolean;latest:R|null;committed:R|null;conflicted:boolean;dirty:boolean}

/** One save/readback/CAS state machine for the two AI registration forms. */
export function createEditorPersistence<E extends AiEdit,R extends AiResource>(options:EditorPersistenceOptions<E,R>){
 const {kind,resource,service,empty,fromResource,input,acceptEdit,acceptResource,onSaved}=options,initial=resource?fromResource(resource):empty(),candidate=options.retained;
 const retained=candidate&&(candidate.resource?.kind??candidate.kind??'method')===kind?candidate:null;
 const edit=retained&&acceptEdit(retained.edit)?retained.edit:initial,receipt=retained?.committed;
 let active=true,state:EditorPersistenceState<E,R>={edit,error:retained?.error??'',busy:Boolean(retained?.pending||receipt),latest:null,committed:receipt&&acceptResource(receipt)?receipt:null,conflicted:retained?.conflicted??false,dirty:JSON.stringify(edit)!==JSON.stringify(initial)};
 const listeners=new Set<(state:EditorPersistenceState<E,R>)=>void>();
 function update(patch:Partial<EditorPersistenceState<E,R>>){state={...state,...patch};state.dirty=JSON.stringify(state.edit)!==JSON.stringify(initial);for(const listener of listeners)listener(state);}
 function checked(record:AiResource):R{if(!acceptResource(record))throw Error(`${kind==='model'?'模型':'方法'}读取类型不匹配。`);return record;}
 function setEdit(value:E|((old:E)=>E)){update({edit:typeof value==='function'?value(state.edit):value});}
 async function submit(){const submitted=structuredClone(state.edit);update({error:'',busy:true});try{
  methodEditStore.set(service,{resource,kind,edit:submitted,committed:state.committed,conflicted:state.conflicted});
  const saved=checked(await methodEditStore.write(service,()=>{const value=input(submitted);if(resource){if(!('revision' in value))throw Error('已有资源必须使用原草稿修订保存。');return service.save(resource.id,value);}if(!('kind' in value)||value.kind!==kind)throw Error('新资源类型不匹配。');return service.create(value);}));
  if(!active)return;update({committed:saved});const readback=checked(await service.get(saved.id));if(active)onSaved(readback);
 }catch(error){if(active)update({error:error instanceof Error?error.message:'保存失败，输入仍保留。',conflicted:error instanceof AiServiceError&&error.status===409});}finally{if(active)update({busy:false});}}
 async function compare(){if(!resource)return;update({busy:true});try{const latest=checked(await service.get(resource.id));if(active)update({latest});}catch(error){if(active)update({error:error instanceof Error?error.message:'读取失败。'});}finally{if(active)update({busy:false});}}
 function adoptLatest(){if(!state.latest)return;update({edit:{...state.edit,revision:state.latest.revision},latest:null,conflicted:false,error:'已采用最新修订号，当前输入仍保留，请核对后保存。'});}
 return {snapshot:()=>state,setEdit,submit,compare,adoptLatest,isActive:()=>active,activate(){active=true;},deactivate(){active=false;},subscribe(listener:(value:EditorPersistenceState<E,R>)=>void){listeners.add(listener);return()=>{listeners.delete(listener);};}};
}
