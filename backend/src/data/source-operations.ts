import {DomainError} from '../ontology/domain.ts';
import type {DataSourceOperation,DataSourceOperationInputField,DataSourceOperationValue} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {integrationHash} from './integration-records.ts';

/** Payload-version limits; a dedicated receipt table can relax these in R5b. */
export const sourceOperationLimits={operations:20,inputKeys:20,inputStringBytes:1024,minResponseBytes:1024,responseBytes:256*1024,receipts:20,previewBytes:32*1024} as const;
const operationId=/^op_[a-z0-9]{4,32}$/;
const operationInputKey=/^[A-Za-z][A-Za-z0-9_]{0,63}$/;
const operationPathSegment=/^[A-Za-z0-9\-._~]+$/;
const control=/[\u0000-\u001f\u007f]/;
const operationInvalid=(message:string):never=>{throw new DomainError(message,422,'INVALID_DATA_SOURCE_OPERATIONS');};
const inputInvalid=(message:string):never=>{throw new DomainError(message,422,'INVALID_DATA_SOURCE_OPERATION_INPUT');};

function object(value:unknown,invalid:(message:string)=>never,message:string):Record<string,unknown>{
 if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))invalid(message);
 return value as Record<string,unknown>;
}
function operationPath(value:unknown):string{
 if(typeof value!=='string'||value.length<1||value.length>512||!value.startsWith('/')||/[\u0000-\u001f\u007f\\?#\s%]/.test(value))throw operationInvalid('操作路径必须是相对来源 origin 的固定路径，且不能包含查询串、片段、协议、主机或编码字符。');
 const segments=value.split('/');
 const middle=segments.slice(1,-1),last=segments.at(-1)!;
 if(middle.some(segment=>segment==='')||segments.slice(1).some(segment=>segment==='.'||segment==='..'||segment!==''&&!operationPathSegment.test(segment))||last!==''&&!operationPathSegment.test(last))throw operationInvalid('操作路径不能包含空段、.、.. 或未支持的字符。');
 // `origin + path` must stay on the declared origin; a protocol-relative value has already been rejected.
 let parsed:URL;try{parsed=new URL(value,'http://operation.invalid');}catch{throw operationInvalid('操作路径格式无效。');}
 if(parsed.origin!=='http://operation.invalid')throw operationInvalid('操作路径必须保持在来源 origin 内。');
 return value;
}
function primitive(value:unknown,type:'string'|'number'|'boolean'):value is DataSourceOperationValue{
 return type==='string'?typeof value==='string':type==='number'?typeof value==='number'&&Number.isFinite(value):typeof value==='boolean';
}
function enumKey(type:string,value:DataSourceOperationValue):string{return type+':'+String(value);}
function inputField(value:unknown):DataSourceOperationInputField{
 const code='操作输入字段声明无效。',field=object(value,operationInvalid,code);
 if(Reflect.ownKeys(field).some(key=>typeof key!=='string'||!['type','required','enum','maxLength','description'].includes(key)))throw operationInvalid(code);
 if(field.type!=='string'&&field.type!=='number'&&field.type!=='boolean')throw operationInvalid('操作输入字段类型必须是 string、number 或 boolean。');
 const type=field.type;
 if(field.required!==undefined&&typeof field.required!=='boolean')throw operationInvalid('操作输入字段的 required 必须是布尔值。');
 if(field.maxLength!==undefined&&(type!=='string'||!Number.isSafeInteger(field.maxLength)||Number(field.maxLength)<1||Number(field.maxLength)>sourceOperationLimits.inputStringBytes))throw operationInvalid('操作输入字段的 maxLength 只适用于 string，且必须为 1–1024。');
 if(field.description!==undefined&&(typeof field.description!=='string'||field.description.length>200||control.test(field.description)))throw operationInvalid('操作输入字段说明最多 200 字且不能包含控制字符。');
 let values:DataSourceOperationValue[]|undefined;
 if(field.enum!==undefined){
  if(!Array.isArray(field.enum)||field.enum.length<1||field.enum.length>20)throw operationInvalid('操作输入字段的 enum 必须包含 1–20 个值。');
  const seen=new Set<string>();
  for(const item of field.enum){if(!primitive(item,type)||seen.has(enumKey(type,item)))throw operationInvalid('操作输入字段的 enum 值必须与类型一致且不能重复。');seen.add(enumKey(type,item));}
  values=[...field.enum] as DataSourceOperationValue[];
 }
 return {type,...(field.required!==undefined?{required:field.required as boolean}:{}),...(values?{enum:values}:{}),...(field.maxLength!==undefined?{maxLength:Number(field.maxLength)}:{}),...(field.description!==undefined?{description:field.description as string}:{})};
}
function operationInputSchema(value:unknown):Record<string,DataSourceOperationInputField>|undefined{
 if(value===undefined)return undefined;
 const code='操作输入声明无效。',input=object(value,operationInvalid,code),keys=Reflect.ownKeys(input);
 if(keys.length>sourceOperationLimits.inputKeys)throw operationInvalid('单个操作最多声明 20 个输入字段。');
 const result:Record<string,DataSourceOperationInputField>=Object.fromEntries([]);
 for(const key of keys){
  if(typeof key!=='string'||!operationInputKey.test(key))throw operationInvalid('操作输入字段名必须以字母开头，且只包含字母、数字或下划线（最多 64 个字符）。');
  Object.defineProperty(result,key,{value:inputField(input[key]),enumerable:true,writable:true,configurable:true});
 }
 return result;
}
function operation(value:unknown):DataSourceOperation{
 const code='源操作声明无效。',item=object(value,operationInvalid,code);
 if(Reflect.ownKeys(item).some(key=>typeof key!=='string'||!['id','name','method','path','input','idempotency','maxResponseBytes','description'].includes(key)))throw operationInvalid(code);
 if(typeof item.id!=='string'||!operationId.test(item.id))throw operationInvalid('操作标识必须以 op_ 开头，后接 4–32 位小写字母或数字。');
 if(typeof item.name!=='string'||!item.name.trim()||item.name.trim().length>120||control.test(item.name))throw operationInvalid('操作名称必须为 1–120 字且不能包含控制字符。');
 if(item.method!=='GET'&&item.method!=='POST')throw operationInvalid('操作仅支持固定的 GET 或 POST。');
 if(item.idempotency!=='requestId'&&item.idempotency!=='none')throw operationInvalid('操作的幂等方式必须是 requestId 或 none。');
 if(item.description!==undefined&&(typeof item.description!=='string'||item.description.length>500||control.test(item.description)))throw operationInvalid('操作说明最多 500 字且不能包含控制字符。');
 if(item.maxResponseBytes!==undefined&&(!Number.isSafeInteger(item.maxResponseBytes)||Number(item.maxResponseBytes)<sourceOperationLimits.minResponseBytes||Number(item.maxResponseBytes)>sourceOperationLimits.responseBytes))throw operationInvalid('操作响应上限必须为 1024–262144 字节（256 KiB）。');
 return {id:item.id,name:item.name.trim(),method:item.method,path:operationPath(item.path),...(item.input!==undefined?{input:operationInputSchema(item.input)}:{}),idempotency:item.idempotency,...(item.maxResponseBytes!==undefined?{maxResponseBytes:Number(item.maxResponseBytes)}:{}),...(item.description!==undefined?{description:item.description as string}:{})};
}
/** Strict declaration validation; an empty array explicitly clears a source's operations. */
export function validateSourceOperations(value:unknown):DataSourceOperation[]{
 if(!Array.isArray(value)||value.length>sourceOperationLimits.operations)throw operationInvalid('源操作必须是最多 20 条的操作数组。');
 const ids=new Set<string>();
 return value.map(item=>{const checked=operation(item);if(ids.has(checked.id))throw operationInvalid('同一来源的操作标识不能重复。');ids.add(checked.id);return checked;});
}
/** Validate a caller's flat input against the declaration and return only declared keys. */
export function operationInput(operation:DataSourceOperation,value:unknown):Record<string,DataSourceOperationValue>{
 if(value===undefined)value={};
 const input=object(value,inputInvalid,'操作输入必须是扁平 JSON 对象。'),result:Record<string,DataSourceOperationValue>=Object.fromEntries([]);
 for(const key of Reflect.ownKeys(input))if(typeof key!=='string'||!operation.input||!Object.hasOwn(operation.input,key))throw inputInvalid('操作输入包含未声明的字段。');
 for(const [key,declared] of Object.entries(operation.input??{})){
  const present=Object.hasOwn(input,key),raw=input[key];
  if(!present){if(declared.required!==false)throw inputInvalid('缺少必填的操作输入：'+key+'。');continue;}
  if(!primitive(raw,declared.type))throw inputInvalid('操作输入类型不符：'+key+' 必须是 '+declared.type+'。');
  if(typeof raw==='string'){
   if(control.test(raw)||Buffer.byteLength(raw,'utf8')>(declared.maxLength??sourceOperationLimits.inputStringBytes))throw inputInvalid('操作输入过长或包含控制字符：'+key+'。');
  }
  if(declared.enum&&!declared.enum.some(item=>item===raw))throw inputInvalid('操作输入不在允许的枚举值内：'+key+'。');
  Object.defineProperty(result,key,{value:raw,enumerable:true,writable:true,configurable:true});
 }
 return result;
}
export function operationInputDigest(input:Record<string,DataSourceOperationValue>):string{return integrationHash(input);}
/** Fixed-path request construction: GET query values or POST JSON, in declaration order. */
export function operationRequest(operation:DataSourceOperation,input:Record<string,DataSourceOperationValue>):{path:string;body:string|null}{
 const entries=Object.keys(operation.input??{}).filter(key=>Object.hasOwn(input,key)).map(key=>[key,input[key]!] as const);
 if(operation.method==='GET'){
  const query=new URLSearchParams();
  for(const [key,value] of entries)query.set(key,String(value));
  const suffix=query.toString();
  return {path:suffix?operation.path+'?'+suffix:operation.path,body:null};
 }
 return {path:operation.path,body:JSON.stringify(Object.fromEntries(entries))};
}
export function boundResponsePreview(text:string,maxBytes=sourceOperationLimits.previewBytes):{preview:string;truncated:boolean}{
 const bytes=Buffer.from(text,'utf8');
 if(bytes.length<=maxBytes)return {preview:text,truncated:false};
 // Back off to a complete UTF-8 boundary so the preview is never larger than its byte budget.
 for(let end=maxBytes;end>0;end--)try{return {preview:new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,end)),truncated:true};}catch{/* partial trailing sequence */ }
 return {preview:'',truncated:true};
}
/** Replace a reserved/final receipt in place; oldest entries fall off the bounded payload list. */
export function boundReceipts<T extends {requestId:string;operationId:string}>(current:T[],item:T):{items:T[];evicted:number}{
 const index=current.findIndex(existing=>existing.requestId===item.requestId&&existing.operationId===item.operationId);
 const next=index<0?[item,...current]:current.map((existing,position)=>position===index?item:existing);
 const evicted=Math.max(0,next.length-sourceOperationLimits.receipts);
 return {items:next.slice(0,sourceOperationLimits.receipts),evicted};
}
