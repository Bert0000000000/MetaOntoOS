import type {AiResource,AiKind} from '../../contracts/ai.ts';
import type {MethodEdit} from './editor-model.ts';
import type {ModelEdit} from './model-editor-model.ts';
export interface RetainedMethodEdit{resource:AiResource|null;edit:MethodEdit|ModelEdit;kind?:AiKind;command?:'publish'|'status';targetStatus?:'active'|'disabled';committed?:AiResource|null;conflicted?:boolean;pending?:boolean;error?:string}
/** Input and mutation outcomes belong to the identity-bound session, independently of React mounts. */
export function createMethodEditStore(){
 const entries=new WeakMap<object,{value:RetainedMethodEdit;pending?:Promise<AiResource>}>();
 return {
  get(owner:object){const entry=entries.get(owner);return entry?{...structuredClone(entry.value),pending:Boolean(entry.pending)}:null;},
  set(owner:object,value:RetainedMethodEdit){const entry=entries.get(owner),copy=structuredClone(value);delete copy.pending;
   if(entry)entry.value={...entry.value,...copy,committed:entry.value.committed??copy.committed};else entries.set(owner,{value:copy});
  },
  clear(owner:object){entries.delete(owner);},
  write(owner:object,run:()=>Promise<AiResource>):Promise<AiResource>{
   const entry=entries.get(owner);if(!entry)return Promise.reject(new Error('编辑会话已结束，请重新打开方法。'));
   if(entry.pending)return entry.pending;
   if(entry.value.committed)return Promise.resolve(structuredClone(entry.value.committed));
   const pending=Promise.resolve().then(run).then(receipt=>{
    // A discarded session or replaced identity must never receive an old completion.
    if(entries.get(owner)===entry){entry.value={...entry.value,committed:structuredClone(receipt),conflicted:false,error:undefined};entry.pending=undefined;}
    return receipt;
   },error=>{
    if(entries.get(owner)===entry){entry.pending=undefined;entry.value={...entry.value,error:error instanceof Error?error.message:'保存失败，输入仍保留。',conflicted:typeof error==='object'&&error!==null&&error.status===409};}
    throw error;
   });entry.pending=pending;return pending;
  }
 };
}
export const methodEditStore=createMethodEditStore();
