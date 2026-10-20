import type {OntologyProperty,OntologySemanticItem} from './ontology.ts';
/** Null is an explicit clear under mergeExtensions; omission preserves the prior annotation. */
export type PlatformValue=string|boolean;
export type PlatformDefaultRule={kind:'literal';value:PlatformValue}|null;
export type IdentityRuntimeRule={kind:'exact-tuple';version:1}|null;
export const OBJECT_STATE_LIMITS=Object.freeze({identityBytes:1024,scopeBytes:200});
export interface ObjectStateEvidence {
 businessIdentityKey:string;identitySchemaFingerprint:string;platformSchemaFingerprint:string;
 definitionFingerprint:string;revision:number;updatedAt:string|null;
}
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
export function enumValues(property:OntologyProperty,semantics:OntologySemanticItem[]):string[]{
 const item=semantics.find(item=>item.id===property.enumSemanticId);
 const definition=property.enumSemanticIdVersion==='__draft__'?item?.draft:item?.versions.find(v=>v.version===property.enumSemanticIdVersion)?.snapshot;
 const settings=record(definition?.settings)?definition.settings:{};
 if(definition?.kind!=='enum'||!Array.isArray(settings.values)||!settings.values.length||settings.values.some(v=>!record(v)||typeof v.value!=='string'))throw Error('枚举固定定义不可用。');
 return settings.values.map(v=>(v as {value:string}).value);
}
/** Numeric state is lexical decimal text; it never travels through IEEE arithmetic. */
export function validatePlatformValue(property:OntologyProperty,value:unknown,semantics:OntologySemanticItem[]):asserts value is PlatformValue {
 if(property.origin!=='platform')throw Error('只能维护平台属性。');
 if(property.type==='boolean'){if(typeof value!=='boolean')throw Error('布尔值类型错误。');return;}
 if(typeof value!=='string'||value.length>4000)throw Error('属性值类型或长度错误。');
 if(property.required&&!value.length)throw Error('必填属性不能为空。');
 if(property.type==='string')return;
 if(property.type==='number'){
  if(!/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)||value.replace(/[-.]/g,'').length>100)throw Error('数值需要有界十进制字符串。');
  return;
 }
 if(property.type==='date'){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value)throw Error('日期需要有效 YYYY-MM-DD。');
  return;
 }
 if(property.type==='enum'){if(!enumValues(property,semantics).includes(value))throw Error('枚举值不属于固定版本。');return;}
 throw Error('平台维护暂不支持此属性类型。');
}
export function validateDefaultRule(property:OntologyProperty,semantics:OntologySemanticItem[]):void{
 const rule=property.defaultRule;
 if(rule===undefined||rule===null)return;
 if(!record(rule)||Object.keys(rule).sort().join(',')!=='kind,value'||rule.kind!=='literal')throw Error('默认规则仅支持 literal 显式值或 null 清除。');
 try{validatePlatformValue(property,rule.value,semantics);}catch(error){throw Error('默认规则无效：'+(error as Error).message);}
}
export function validateIdentityRuntime(rule:Record<string,unknown>,properties:OntologyProperty[]):void{
 if(rule.runtime===undefined||rule.runtime===null)return;
 const runtime=rule.runtime;
 if(!record(runtime)||Object.keys(runtime).sort().join(',')!=='kind,version'||runtime.kind!=='exact-tuple'||runtime.version!==1)throw Error('身份运行规则仅支持 exact-tuple v1 或 null 清除。');
 if(!Array.isArray(rule.keys)||!rule.keys.length||rule.keys.length>8||new Set(rule.keys).size!==rule.keys.length)throw Error('身份键需要 1–8 个不同属性。');
 for(const key of rule.keys){
  const property=properties.find(p=>p.id===key);
  if(!property||property.origin!=='source'||!['string','number','boolean'].includes(property.type)||!property.required)throw Error('身份键必须是必填来源文本、数值或布尔属性。');
 }
}
