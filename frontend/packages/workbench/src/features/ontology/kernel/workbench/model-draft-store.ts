import type {OntologyModel,OntologyObject,OntologySnapshot} from '../../../../contracts/ontology.ts';
import type {ObjectCreationDraft,DraftSaveInput,DraftCompletion,ObjectDraftService} from '../../../../contracts/object-drafts.ts';
import {normalizeOntologyModel} from '../../../../services/modeling-helpers.ts';

const clone=<T>(v:T):T=>structuredClone(v);
const now=()=>new Date().toISOString();

/** Session-local object creation drafts. Nothing here is written to PostgreSQL or the kernel. */
export function blankObject(parentId=''):OntologyObject{
 return {id:`object-${crypto.randomUUID()}`,name:'',key:'',parentId,description:'',identifier:'',lifecycle:['active','inactive'],semanticRefs:[],properties:[]};
}
function draft(parentId=''):ObjectCreationDraft{
 const time=now();
 return {id:`draft-${crypto.randomUUID()}`,revision:1,status:'draft',step:1,maxStep:1,createdAt:time,updatedAt:time,completionRequested:false,data:blankObject(parentId)};
}
const conflict=(message:string)=>Object.assign(Error(message),{status:409});

/**
 * The single workbench keeps the four-step creation flow and the draft inbox, but a draft only
 * lives in the current editing session. Completing it returns a snapshot-shaped value the shell
 * applies to the session model; the model is only persisted through `saveModel`, never here.
 */
export class MemoryObjectDraftStore implements ObjectDraftService {
 private readonly drafts=new Map<string,ObjectCreationDraft>();
 private readonly view:()=>{model:OntologyModel;revision:number;updatedAt:string};
 constructor(view:()=>{model:OntologyModel;revision:number;updatedAt:string}){this.view=view;}
 private find(id:string){const value=this.drafts.get(id);if(!value)throw Error('创建草稿不存在，请重新打开草稿箱。');return value;}
 async list(){return [...this.drafts.values()].filter(item=>item.status!=='completed').map(item=>clone(item));}
 async create(parentId=''){const value=draft(parentId);this.drafts.set(value.id,value);return clone(value);}
 async save(id:string,input:DraftSaveInput){
  const current=this.find(id);
  if(input.revision!==current.revision)throw conflict('草稿已在其他操作中更新，请重新读取草稿箱后核对。');
  const next:ObjectCreationDraft={...current,revision:current.revision+1,data:clone(input.data),step:input.step??current.step,maxStep:Math.max(current.maxStep,input.step??current.step),updatedAt:now()};
  this.drafts.set(id,next);return clone(next);
 }
 async remove(id:string,revision:number){
  const current=this.find(id);
  if(revision!==current.revision)throw conflict('草稿已在其他操作中更新，请重新读取草稿箱后核对。');
  const next:ObjectCreationDraft={...current,revision:current.revision+1,status:'removed',updatedAt:now()};
  this.drafts.set(id,next);return clone(next);
 }
 async restore(id:string,revision:number){
  const current=this.find(id);
  if(revision!==current.revision)throw conflict('草稿已在其他操作中更新，请重新读取草稿箱后核对。');
  const next:ObjectCreationDraft={...current,revision:current.revision+1,status:'draft',updatedAt:now()};
  this.drafts.set(id,next);return clone(next);
 }
 async copy(data:OntologyObject){
  const value=draft(data.parentId??'');value.data={...clone(data),id:`object-${crypto.randomUUID()}`};value.maxStep=1;
  this.drafts.set(value.id,value);return clone(value);
 }
 async complete(id:string,revision:number):Promise<DraftCompletion>{
  const current=this.find(id);
  if(revision!==current.revision)throw conflict('草稿已在其他操作中更新，请重新读取草稿箱后核对。');
  const view=this.view();
  const model=normalizeOntologyModel(view.model);
  const objects=model.working.objects.filter(object=>object.id!==current.data.id);
  const nextModel:OntologyModel={...model,working:{...model.working,objects:[...objects,clone(current.data)]}};
  const snapshot:OntologySnapshot={schemaVersion:1,revision:view.revision,updatedAt:view.updatedAt,source:'database',model:nextModel};
  const completed:ObjectCreationDraft={...current,revision:current.revision+1,status:'completed',completionRequested:true,step:4,updatedAt:now()};
  this.drafts.set(id,completed);
  return {draft:clone(completed),snapshot,objectId:current.data.id};
 }
}
