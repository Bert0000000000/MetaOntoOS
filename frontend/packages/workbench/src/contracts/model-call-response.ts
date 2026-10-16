import type {ModelCall} from './model-calls.ts';
import {parseModelConfig} from './model-config.ts';
const object=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
const states=['queued','running','succeeded','failed','cancelled','unknown'];
const date=(v:unknown)=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const uuid=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const code=(v:unknown)=>v===null||typeof v==='string'&&/^[A-Z0-9_]{1,100}$/.test(v);
const integer=(v:unknown,min=0):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=min;
function snapshot(v:unknown):v is Record<string,unknown>&{resourceId:string}{if(!object(v)||!uuid(v.resourceId)||!object(v.selection)||!integer(v.selection.revision)||!parseModelConfig(v.config))return false;return v.selection.kind==='draft'||v.selection.kind==='version'&&integer(v.selection.version,1);}
export function isModelCall(v:unknown):v is ModelCall{
 if(object(v)&&v.cancellationRequestedAt!==undefined&&!date(v.cancellationRequestedAt))return false;
 if(!object(v)||!uuid(v.id)||!uuid(v.resourceId)||typeof v.actorId!=='string'||!v.actorId||v.actorId.length>100||typeof v.kind!=='string'||!['check','inference'].includes(v.kind)||!snapshot(v.snapshot)||v.snapshot.resourceId!==v.resourceId||!integer(v.stateVersion)||typeof v.status!=='string'||!states.includes(v.status)||!date(v.createdAt)||!date(v.leaseUntil)||(v.finishedAt!==null&&!date(v.finishedAt))||!code(v.errorCode)||(v.output!==null&&(typeof v.output!=='string'||v.output.length>65536))||!Array.isArray(v.attempts)||v.attempts.length>8)return false;
 return v.attempts.every((a:unknown,i:number)=>object(a)&&a.number===i+1&&snapshot(a.snapshot)&&(a.credentialVersion==null||integer(a.credentialVersion,1))&&(a.startedAt==null||date(a.startedAt))&&(a.finishedAt==null||date(a.finishedAt))&&typeof a.state==='string'&&states.includes(a.state)&&code(a.errorCode)&&(a.requestId==null||typeof a.requestId==='string'&&/^[\w.-]{1,200}$/.test(a.requestId))&&(a.usage==null||object(a.usage)&&integer(a.usage.inputTokens)&&integer(a.usage.outputTokens)));
}
