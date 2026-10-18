import type {SharedEdit} from './editor-model.ts';
const actions=['member-save','group-save','resource-save','role-save','policy-save','settings-save','brand-save','identity-save','override-save'];
const record=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const strings=(v:unknown)=>Array.isArray(v)&&v.every(x=>typeof x==='string');
export function parseSharedEdit(raw:string|null):SharedEdit|null {
  try{const value:unknown=raw===null?null:JSON.parse(raw);if(!record(value)||typeof value.action!=='string'||!actions.includes(value.action)||typeof value.title!=='string'||!Number.isSafeInteger(value.revision)||Number(value.revision)<0||typeof value.existing!=='boolean'||!record(value.payload)||!record(value.base))return null;
    for(const p of [value.payload,value.base]){
      if('secret' in p||Object.keys(p).some(k=>['__proto__','constructor','prototype'].includes(k)))return null;
      for(const key of ['roleIds','memberIds'])if(key in p&&!strings(p[key]))return null;
      if(value.action==='role-save'&&(!Array.isArray(p.grants)||!p.grants.length||p.grants.some(g=>!record(g)||typeof g.resourceId!=='string'||!strings(g.actions)||!strings(g.hiddenFields)||!['allow','deny'].includes(String(g.effect))||!['all','own'].includes(String(g.recordScope)))))return null;
      if(value.action==='member-save'&&!['human','agent','service'].includes(String(p.kind)))return null;
    }
    return value as unknown as SharedEdit;
  }catch{return null;}
}
export function storeSharedEdit(storage:Pick<Storage,'setItem'|'removeItem'>,key:string,edit:SharedEdit|null):void {
  try{if(!edit||!actions.includes(edit.action)||'secret' in edit.payload){storage.removeItem(key);return;}storage.setItem(key,JSON.stringify(edit));}catch{/* Current inputs remain in the mounted form when storage is unavailable. */}
}
