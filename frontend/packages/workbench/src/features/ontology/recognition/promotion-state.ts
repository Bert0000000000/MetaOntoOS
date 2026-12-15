import type {ModelCommand,ModelDefinition} from '../../../contracts/ontology-kernel.ts';
import {prepareModelCommand} from '../../../services/model-contract-validation.ts';

const STORAGE_PREFIX='metaontoos-recognition-draft-mark-v1:';
const object=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value);
export type PendingDraftMark={command:Extract<ModelCommand,{kind:'saveModel'}>;draftVersion:string;targetVersion:string};
export type StoredDraftMark=PendingDraftMark&{warning:string};

/**
 * Server-added publish metadata must not make an already saved/published user version look like a
 * different document. Retried promotions compare everything else (objects, relations, sections,
 * source snapshot and internal markers) exactly, then ignore only publishBaseline metadata.
 */
export function promotedDefinitionMatches(existing:ModelDefinition,draft:ModelDefinition,targetVersion:string):boolean{
 try{
  const withoutPublishBase=(definition:ModelDefinition):ModelDefinition=>{
   const copy=structuredClone(definition);
   if(object(copy.sections)){
    const sections={...copy.sections};
    delete sections.publishBase;
    copy.sections=sections as ModelDefinition['sections'];
   }
   return copy;
  };
  return JSON.stringify(withoutPublishBase(existing))===JSON.stringify(withoutPublishBase({...structuredClone(draft),version:targetVersion}));
 }catch{return false;}
}

export function hasPromotedMarker(definition:ModelDefinition|undefined,targetVersion:string):boolean{
 const sections=object(definition?.sections)?definition!.sections as Record<string,unknown>:undefined;
 const marker=object(sections?.internalDraft)?sections!.internalDraft as Record<string,unknown>:undefined;
 return marker?.status==='promoted'&&marker.promotedVersion===targetVersion;
}

export const promotionMarkFallbackWarning=(draftVersion:string,expectedRevision:number):string=>
 `已发布成功，但旧内部草稿未标记，后续采纳前需审计。草稿 ${draftVersion}（原修订 ${expectedRevision}）标记结果尚未确认。原操作已保留，可稍后重试标记。完成审计或重试标记前，不能继续采纳或登记来源。`;

const storage=():Storage|undefined=>{
 try{return typeof window!=='undefined'?window.sessionStorage:undefined;}catch{return undefined;}
};
const storageKey=(identityKey?:string)=>STORAGE_PREFIX+encodeURIComponent(identityKey??'');

export function readPendingDraftMark(identityKey?:string):StoredDraftMark|null{
 try{
  const raw=storage()?.getItem(storageKey(identityKey));
  if(!raw)return null;
  const value=JSON.parse(raw) as unknown;
  if(!object(value)||typeof value.draftVersion!=='string'||!value.draftVersion||typeof value.targetVersion!=='string'||!value.targetVersion||!object(value.command))return null;
  const command=value.command;
  try{prepareModelCommand(command as unknown as ModelCommand);}catch{return null;}
  if(command.kind!=='saveModel')return null;
  const payload=command.payload as ModelDefinition;
  if(payload.version!==value.draftVersion)return null;
  const warning=typeof value.warning==='string'&&value.warning.trim()?value.warning:promotionMarkFallbackWarning(value.draftVersion,command.expectedRevision as number);
  return {command:command as unknown as PendingDraftMark['command'],draftVersion:value.draftVersion,targetVersion:value.targetVersion,warning};
 }catch{return null;}
}

export function persistPendingDraftMark(identityKey:string|undefined,value:StoredDraftMark):void{
 try{storage()?.setItem(storageKey(identityKey),JSON.stringify(value));}catch{/* Persistence is a recovery aid; the in-memory warning still blocks further adoption. */}
}

export function clearPendingDraftMark(identityKey?:string):void{
 try{storage()?.removeItem(storageKey(identityKey));}catch{/* Storage denial never turns a successful mark into a failure. */}
}
