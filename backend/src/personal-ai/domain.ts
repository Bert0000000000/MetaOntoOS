import type {PersonalAiCommand,PersonalAiState} from '../../../frontend/packages/workbench/src/contracts/personal-ai.ts';
import {DomainError} from '../ontology/domain.ts';
const invalid=()=>new DomainError('个人 AI 配置内容无效。');
function object(value:unknown,keys:string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))throw invalid();return value as Record<string,unknown>;}
function text(value:unknown,max:number):value is string{return typeof value==='string'&&value.length>=1&&value.length<=max&&!/[\u0000-\u001f\u007f-\u009f]/.test(value)&&value.trim().length>0;}
function id(value:unknown):value is string{return typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value);}
export function initialPersonalAiState():PersonalAiState{return {revision:0,providers:[],defaultProviderId:null,defaultModel:null};}
export function validatePersonalAiCommand(value:unknown):PersonalAiCommand{
 const command=object(value,['revision','action','payload']);if(!Number.isSafeInteger(command.revision)||Number(command.revision)<0)throw invalid();
 if(command.action==='provider-save'){
  const p=object(command.payload,['id','name','kind','baseUrl','models','apiKey','removeApiKey']);
  if(!id(p.id)||!text(p.name,120)||p.kind!=='deepseek'&&p.kind!=='openai-compatible'||!text(p.baseUrl,2048)||!Array.isArray(p.models)||p.models.length<1||p.models.length>64||!p.models.every(m=>text(m,200))||new Set(p.models).size!==p.models.length||p.apiKey!==undefined&&!text(p.apiKey,4096)||p.removeApiKey!==undefined&&typeof p.removeApiKey!=='boolean'||p.removeApiKey===true&&p.apiKey!==undefined)throw invalid();
  try{const url=new URL(p.baseUrl);if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash||/[?#]/.test(p.baseUrl))throw invalid();}catch{throw invalid();}
 }else if(command.action==='provider-delete'){if(!id(object(command.payload,['id']).id))throw invalid();}
 else if(command.action==='default-set'){const p=object(command.payload,['providerId','model']);if(!id(p.providerId)||!text(p.model,200))throw invalid();}
 else throw invalid();
 return command as unknown as PersonalAiCommand;
}
export function applyPersonalAiCommand(state:PersonalAiState,value:unknown):PersonalAiState{
 const command=validatePersonalAiCommand(value);
 if(command.revision!==state.revision)throw new DomainError('修订已变化，请重新读取并核对。',409,'REVISION_CONFLICT');
 const next=structuredClone(state);
 if(command.action==='provider-save'){
  const p=command.payload,old=next.providers.find(v=>v.id===p.id);
  if(!old&&next.providers.length>=16)throw invalid();
  const changed=p.apiKey!==undefined||p.removeApiKey===true;
  const item={id:p.id,name:p.name,kind:p.kind,baseUrl:p.baseUrl,models:[...p.models],hasApiKey:p.apiKey!==undefined||p.removeApiKey!==true&&Boolean(old?.hasApiKey),credentialVersion:(old?.credentialVersion??0)+(changed?1:0),updatedAt:new Date().toISOString()};
  if(old)next.providers[next.providers.indexOf(old)]=item;else next.providers.push(item);
  if(next.defaultProviderId===p.id&&!p.models.includes(next.defaultModel!)){next.defaultProviderId=null;next.defaultModel=null;}
 }else if(command.action==='provider-delete'){
  const id=command.payload.id;if(!next.providers.some(p=>p.id===id))throw invalid();next.providers=next.providers.filter(p=>p.id!==id);
  if(next.defaultProviderId===id){next.defaultProviderId=null;next.defaultModel=null;}
 }else{
  const p=command.payload;if(!next.providers.some(provider=>provider.id===p.providerId&&provider.models.includes(p.model)))throw invalid();next.defaultProviderId=p.providerId;next.defaultModel=p.model;
 }
 next.revision++;return next;
}
