import type {ModelConfig} from '../../../frontend/packages/workbench/src/contracts/ai.ts';
import {hasModelConstraints,parseModelConfig} from '../../../frontend/packages/workbench/src/contracts/model-config.ts';
import {DomainError} from '../ontology/domain.ts';
import {assertModelParametersSupported} from './domain.ts';
import type {JsonValue} from '../../../frontend/packages/workbench/src/contracts/json.ts';
export interface ModelContextInput {system:string;messages:readonly {role:'user'|'assistant'|'tool';content:string}[];tools:readonly {name:string;description:string;inputSchema:{[key:string]:JsonValue}}[]}
export interface ModelContextEstimate {method:'utf8-bytes-plus-framing-v1';estimatedInputTokens:number;reservedOutputTokens:number;estimatedTotalTokens:number;contextLimit:number}
function invalid():never{throw new DomainError('上下文预检只接受有界的实际系统说明、文本消息和 JSON 工具声明。',422,'INVALID_MODEL_CONTEXT');}
function record(value:unknown,keys:string[]):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||keys.some(key=>!Object.hasOwn(value,key)))return invalid();return value as Record<string,unknown>;}
/** Server-owned helper for the future coordinator. No browser token estimate or request override is accepted.
 * One UTF-8 byte per estimated token plus fixed framing is deliberately conservative for text/JSON;
 * it is not a provider tokenizer, measured usage or support for multimodal payloads.
 */
export function preflightModelContext(config:ModelConfig,input:unknown):ModelContextEstimate{
 const parsed=parseModelConfig(config);if(!parsed)throw new DomainError('模型配置无效。');
 if(!hasModelConstraints(parsed))throw new DomainError('该模型版本尚未配置执行参数，请显式保存参数并重新发布。',422,'MODEL_EXECUTION_NOT_CONFIGURED');
 assertModelParametersSupported(parsed);
 const value=record(input,['system','messages','tools']);
 if(typeof value.system!=='string'||!Array.isArray(value.messages)||!value.messages.length||value.messages.length>2048||!Array.isArray(value.tools)||value.tools.length>128)invalid();
 let bytes=0,nodes=0;const ancestors=new Set<object>();
 const add=(size:number)=>{if(size>8*1024*1024-bytes)invalid();bytes+=size;};
 const count=(text:unknown)=>{if(typeof text!=='string')invalid();add(Buffer.byteLength(text as string,'utf8'));};
 // Count JSON's UTF-8 representation without materializing an escaped string or complete schema.
 const jsonString=(text:string)=>{
  add(2); // Quotes.
  for(let index=0;index<text.length;index++){
   const code=text.charCodeAt(index);
   if(code===34||code===92||code===8||code===9||code===10||code===12||code===13)add(2);
   else if(code<32)add(6);
   else if(code<128)add(1);
   else if(code<2048)add(2);
   else if(code>=0xd800&&code<=0xdbff){const next=text.charCodeAt(index+1);if(next>=0xdc00&&next<=0xdfff){add(4);index++;}else add(6);}
   else if(code>=0xdc00&&code<=0xdfff)add(6);
   else add(3);
  }
 };
 const json=(entry:unknown,depth=0):void=>{
  if(++nodes>50000||depth>32)invalid();
  if(entry===null){add(4);return;}
  if(typeof entry==='boolean'){add(entry?4:5);return;}
  if(typeof entry==='string'){jsonString(entry);return;}
  if(typeof entry==='number'){if(!Number.isFinite(entry))invalid();add(String(entry).length);return;}
  if(typeof entry!=='object'||ancestors.has(entry))invalid();
  if(!Array.isArray(entry)&&Object.getPrototypeOf(entry)!==Object.prototype&&Object.getPrototypeOf(entry)!==null)invalid();
  const keys=Object.keys(entry);
  if(Array.isArray(entry)&&(keys.length!==entry.length||keys.some((key,index)=>key!==String(index))))invalid();
  ancestors.add(entry);add(2); // Braces or brackets.
  let first=true;
  for(const key of keys){
   if(!first)add(1);first=false;
   if(!Array.isArray(entry)){jsonString(key);add(1);}
   json((entry as Record<string,unknown>)[key],depth+1);
  }
  ancestors.delete(entry);
 };
 count(value.system);
 for(const item of value.messages){const message=record(item,['role','content']);if(!['user','assistant','tool'].includes(String(message.role))||typeof message.role!=='string')invalid();count(message.content);}
 for(const item of value.tools){const tool=record(item,['name','description','inputSchema']);if(typeof tool.name!=='string'||!tool.name.trim()||tool.name.length>128||!tool.inputSchema||typeof tool.inputSchema!=='object'||Array.isArray(tool.inputSchema))invalid();count(tool.name);count(tool.description);json(tool.inputSchema);}
 const estimatedInputTokens=bytes+256+32*value.messages.length+64*value.tools.length,estimatedTotalTokens=estimatedInputTokens+parsed.maxOutputTokens;
 if(estimatedTotalTokens>parsed.contextLimit)throw new DomainError('实际上下文的保守估算加预留输出超过模型声明上限，请缩减输入或调整已发布配置。',422,'MODEL_CONTEXT_EXCEEDED');
 return {method:'utf8-bytes-plus-framing-v1',estimatedInputTokens,reservedOutputTokens:parsed.maxOutputTokens,estimatedTotalTokens,contextLimit:parsed.contextLimit};
}
