import type {OntologyModel} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {MappingPlan} from '../../../frontend/packages/workbench/src/contracts/data-mapping.ts';
import type {ObjectType} from '../ontology-kernel/contracts.ts';
import {canonicalDigest} from '../ontology-kernel/validation.ts';
import {mappingIdentityColumns} from './validation.ts';
import type {Candidate,InternalIssue} from './contracts.ts';

/**
 * Only the rules whose meaning is already structured can run during mapping: identity rules name
 * required keys, and value rules name the authoritative source of a property. Free-text business
 * rules stay review aids — executing an arbitrary expression here would be a new language, not a
 * check. A file asset carries no source identity, so a value rule cannot be verified against it.
 */
export type CompiledRule =
  | {kind:'identity';id:string;name:string;keys:string[]}
  | {kind:'value';id:string;name:string;propertyId:string;authoritativeSourceId:string};

export function compileRules(model:OntologyModel,type:ObjectType,ruleIds:string[]):CompiledRule[]{
  const selected=new Set(ruleIds),result:CompiledRule[]=[];
  for(const rule of model.working.identityRules) if(selected.has(String(rule.id))&&rule.objectId===type.id) result.push({kind:'identity',id:String(rule.id),name:String(rule.name||rule.id),keys:(rule.keys as unknown as string[]).map(String)});
  for(const rule of model.working.valueRules) if(selected.has(String(rule.id))&&rule.objectId===type.id) result.push({kind:'value',id:String(rule.id),name:String(rule.name||rule.id),propertyId:String(rule.propertyId),authoritativeSourceId:String(rule.authoritativeSourceId||'')});
  return result;
}

export function evaluateRules(compiled:CompiledRule[],plan:MappingPlan,objects:Candidate[],source:{sourceId?:string}|{assetId?:string}):InternalIssue[]{
  const issues:InternalIssue[]=[];if(!compiled.length)return issues;
  const mapped=new Set(plan.fields.map(field=>field.propertyId));
  // Every identity column must map to a property named by the identity rule. For the legacy
  // single-column form this is the same one-property check as before.
  const identityProperties=mappingIdentityColumns(plan).map(columnId=>plan.fields.find(field=>field.columnId===columnId)?.propertyId);
  const sourceId='sourceId' in source?source.sourceId:undefined;
  for(const rule of compiled){
    if(rule.kind==='identity'){
      if(!rule.keys.length)continue;
      const missing=rule.keys.filter(key=>!mapped.has(key));
      if(missing.length){issues.push({row:0,code:'RULE_IDENTITY_KEY',message:`识别规则「${rule.name}」要求映射关键属性：${missing.join('、')}。`});continue;}
      if(!identityProperties.length||identityProperties.some(property=>!property||!rule.keys.includes(property))){issues.push({row:0,code:'RULE_IDENTITY_COLUMN',message:`映射主键必须来自识别规则「${rule.name}」的关键属性。`});continue;}
      const seen=new Map<string,number>();
      for(const object of objects){
        const tuple=rule.keys.map(key=>String(object.values[key]??''));
        if(tuple.some(value=>!value.trim())){issues.push({row:object.row,code:'RULE_IDENTITY_KEY',message:`识别规则「${rule.name}」的关键属性不能为空。`,keyDigest:object.keyDigest});continue;}
        const digest=canonicalDigest(tuple),previous=seen.get(digest);
        if(previous!==undefined)issues.push({row:object.row,code:'RULE_IDENTITY_KEY',message:`识别规则「${rule.name}」要求关键属性组合唯一，与第 ${previous} 行重复。`,keyDigest:object.keyDigest});
        else seen.set(digest,object.row);
      }
    }else{
      if(!mapped.has(rule.propertyId)){issues.push({row:0,code:'RULE_VALUE_PROPERTY',message:`取值规则「${rule.name}」要求的业务属性尚未映射。`});continue;}
      // A file asset has no source identity to compare with; the selection is surfaced as
      // unverifiable in the mapping context instead of being silently treated as compliant.
      if(sourceId&&rule.authoritativeSourceId&&rule.authoritativeSourceId!==sourceId)issues.push({row:0,code:'VALUE_SOURCE_NOT_AUTHORITATIVE',message:`取值规则「${rule.name}」要求从权威来源取值，当前映射来源不是该来源。`});
    }
  }
  return issues;
}
