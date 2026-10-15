import {createHash} from 'node:crypto';
import type {ModelCheckInput,ModelInferenceInput,ModelSelection} from '../../../frontend/packages/workbench/src/contracts/model-calls.ts';
import type {ModelConfig} from '../../../frontend/packages/workbench/src/contracts/ai.ts';
import {hasModelExecution} from '../../../frontend/packages/workbench/src/contracts/model-config.ts';
import {DomainError} from '../ontology/domain.ts';
import {modelRequestBody} from './model-transport.ts';
export function parseCallInput(value:unknown,kind:'check'|'inference'):ModelCheckInput|ModelInferenceInput{
 const invalid=()=>{throw new DomainError('调用请求字段无效。',422,'INVALID_MODEL_CALL');};
 if(!value||typeof value!=='object'||Array.isArray(value))return invalid();const v=value as Record<string,unknown>,keys=kind==='check'?['idempotencyKey','selection']:['idempotencyKey','selection','taskType','requiredCapabilities','context'];
 if(Object.keys(v).length!==keys.length||keys.some(k=>!Object.hasOwn(v,k))||typeof v.idempotencyKey!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(v.idempotencyKey))return invalid();
 if(!v.selection||typeof v.selection!=='object'||Array.isArray(v.selection))return invalid();const s=v.selection as Record<string,unknown>;
 if(typeof s.kind!=='string'||!['draft','version'].includes(s.kind)||Object.keys(s).sort().join(',')!==(s.kind==='draft'?'kind,revision':'kind,revision,version')||!Number.isSafeInteger(s.revision)||Number(s.revision)<0||s.kind==='version'&&(!Number.isSafeInteger(s.version)||Number(s.version)<1))return invalid();
 if(kind==='inference'&&(typeof v.taskType!=='string'||!['conversation','analysis','extraction','generation'].includes(v.taskType)||!Array.isArray(v.requiredCapabilities)||!v.requiredCapabilities.includes('text')||v.requiredCapabilities.some(c=>!['text','tools'].includes(c))||new Set(v.requiredCapabilities).size!==v.requiredCapabilities.length))return invalid();
 return structuredClone(v) as unknown as ModelCheckInput|ModelInferenceInput;
}
export function operationInput(config:ModelConfig,input:ModelCheckInput|ModelInferenceInput):ModelInferenceInput{
 if(!hasModelExecution(config))throw new DomainError('该快照尚未配置完整的调用参数与执行策略。',422,'MODEL_EXECUTION_NOT_CONFIGURED');
 const value:ModelInferenceInput='context' in input?input:{...input,taskType:config.taskTypes[0]!,requiredCapabilities:['text'],context:{system:'This is a minimal availability check. Reply briefly with OK.',messages:[{role:'user',content:'OK?'}],tools:[]}};
 if(!config.taskTypes.includes(value.taskType)||value.requiredCapabilities.some(c=>!config.capabilities.includes(c))||value.context?.tools?.length&&(!config.capabilities.includes('tools')||!value.requiredCapabilities.includes('tools')))throw new DomainError('模型不满足本次任务或能力要求。',422,'MODEL_REQUIREMENTS_UNMET');
 modelRequestBody(config,value.context);return value;
}
export function callFingerprint(resourceId:string,kind:string,input:ModelCheckInput|ModelInferenceInput):string{
 const hash=createHash('sha256');let nodes=0,bytes=0;
 const write=(text:string)=>{bytes+=Buffer.byteLength(text);if(bytes>8*1024*1024)throw new DomainError('调用输入序列化大小超限。',422,'INVALID_MODEL_CONTEXT');hash.update(text);};
 const canonical=(value:unknown,depth=0):void=>{
  if(++nodes>60000||depth>40)throw new DomainError('调用输入嵌套或节点数超限。',422,'INVALID_MODEL_CONTEXT');
  if(value===null||typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value)){write(JSON.stringify(value));return;}
  if(Array.isArray(value)){write('[');value.forEach((entry,index)=>{if(index)write(',');canonical(entry,depth+1);});write(']');return;}
  if(value&&typeof value==='object'){write('{');Object.keys(value).sort().forEach((key,index)=>{if(index)write(',');write(JSON.stringify(key));write(':');canonical((value as Record<string,unknown>)[key],depth+1);});write('}');return;}
  throw new DomainError('调用输入必须是有限 JSON。',422,'INVALID_MODEL_CONTEXT');
 };
 canonical({resourceId,kind,input});return hash.digest('hex');
}
export const activeCall=(state:string)=>state==='queued'||state==='running';
export function snapshotSelection(selection:ModelSelection):ModelSelection{return {...selection};}
