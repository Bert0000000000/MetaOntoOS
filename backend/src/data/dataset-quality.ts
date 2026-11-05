import {createHash} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import type {
  DataContractColumn,
  DataQualityCheck,
  DataQualityCheckSummary,
  DataQualityComparison,
  DataQualityIssue,
  DataQualityPolicy,
  DataQualityRule,
  DataQualityRuleParams,
  DataQualityRuleResult,
  DataQualityRuleType,
  DataQualitySeverity,
} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';

/** Rules are saved with the dataset payload; these bounds keep one evaluation inside the response budget. */
export const QUALITY_RULE_LIMIT=50;
export const QUALITY_RULE_COLUMN_LIMIT=8;
export const QUALITY_ISSUE_LIMIT=100;
export const QUALITY_CHECK_BYTES=50*1024;
export const QUALITY_MESSAGE_LIMIT=160;
/** A format regex is never run against a longer value; the value is reported instead. */
export const QUALITY_VALUE_LIMIT=256;
export const QUALITY_PATTERN_LIMIT=200;

const ruleIdPattern=/^rule_[a-z0-9]{4,32}$/;
const datasetIdPattern=/^[a-f0-9]{64}$/;
const ruleTypes:DataQualityRuleType[]=['missing','duplicate','format','range','unique','reference'];
const numericTypes=new Set(['int2','int4','int8','float4','float8','numeric','decimal','real','double precision','money','oid','smallint','integer','bigint','smallserial','serial','bigserial']);
const dateTypes=new Set(['date','timestamp','timestamptz','time','timetz','datetime']);
const datePattern=/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;
const numberPattern=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;

function fail(code:string,message:string):never{throw new DomainError(message,422,code);}
function object(value:unknown,code:string):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail(code,'质量规则格式无效。');
  return value as Record<string,unknown>;
}
function keys(input:Record<string,unknown>,required:string[],optional:string[],code:string):void{
  if(required.some(key=>!Object.hasOwn(input,key))||Reflect.ownKeys(input).some(key=>typeof key!=='string'||![...required,...optional].includes(key)))fail(code,'质量规则包含缺失或不支持的参数。');
}
function text(value:unknown,min:number,max:number):value is string{
  return typeof value==='string'&&value.length>=min&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
}
function uniqueTexts(value:unknown,min:number,max:number,code:string):string[]{
  if(!Array.isArray(value)||value.length<min||value.length>max)fail(code,'质量规则列数量无效。');
  const result:string[]=[];
  for(const item of value){
    if(!text(item,1,1024)||result.includes(item))fail(code,'质量规则列标识无效或重复。');
    result.push(item);
  }
  return result;
}
/** Conservative whitelist: no quantified group with an inner quantifier/alternation, no stacked quantifiers. */
function safePattern(pattern:string):boolean{
  if(pattern.length>QUALITY_PATTERN_LIMIT||/[\u0000-\u001f\u007f]/.test(pattern))return false;
  if(/\\[1-9]/.test(pattern))return false;
  if(/(?:[+*]|\{\d+,?\d*\})\s*(?:[+*]|\{\d+,?\d*\})/.test(pattern))return false;
  const stack:number[]=[];
  for(let index=0;index<pattern.length;index++){
    const character=pattern[index];
    if(character==='\\'){index++;continue;}
    if(character==='['){
      // Skip a character class; its quantifiers cannot backtrack catastrophically.
      for(index++;index<pattern.length&&pattern[index]!==']';index++)if(pattern[index]==='\\')index++;
      continue;
    }
    if(character==='('){
      if(pattern[index+1]==='?'&&pattern[index+2]==='<')return false;
      stack.push(index);
    }else if(character===')'){
      const start=stack.pop();
      if(start===undefined)return false;
      const after=/^(?:[+*]|\{\d+,?\d*\})/.exec(pattern.slice(index+1));
      if(after){
        const body=pattern.slice(start+1,index);
        if(/[+*]|\{\d+,?\d*\}|\|/.test(body))return false;
      }
    }
  }
  if(stack.length)return false;
  try{new RegExp(pattern);}catch{return false;}
  return true;
}
function isoDate(value:unknown):value is string{
  return typeof value==='string'&&value.length<=40&&datePattern.test(value)&&Number.isFinite(Date.parse(value));
}
function params(input:unknown,type:DataQualityRuleType,columnIds:string[],code:string):DataQualityRuleParams{
  const value=object(input,code);
  if(type==='missing'||type==='duplicate'||type==='unique'){keys(value,[],[],code);return {};}
  if(type==='reference'){
    keys(value,['datasetId','columnIds'],[],code);
    if(typeof value.datasetId!=='string'||!datasetIdPattern.test(value.datasetId))fail(code,'引用目标的资料集标识无效。');
    const target=uniqueTexts(value.columnIds,columnIds.length,QUALITY_RULE_COLUMN_LIMIT,code);
    if(target.length!==columnIds.length)fail(code,'引用规则的目标列必须与本数据集列一一对应。');
    return {datasetId:value.datasetId,columnIds:target};
  }
  if(type==='format'){
    keys(value,['kind'],['pattern'],code);
    if(value.kind!=='date'&&value.kind!=='number'&&value.kind!=='regex')fail(code,'格式规则须为 date、number 或 regex。');
    if(value.kind==='regex'){
      if(!text(value.pattern,1,QUALITY_PATTERN_LIMIT)||!safePattern(value.pattern))fail('QUALITY_RULE_REGEX_UNSAFE','格式规则的正则表达式无效或存在回溯风险。');
      return {kind:'regex',pattern:value.pattern};
    }
    if(value.pattern!==undefined)fail(code,'非正则格式规则不能携带 pattern。');
    return {kind:value.kind};
  }
  keys(value,['kind'],['min','max','from','to'],code);
  if(value.kind==='number'){
    if(value.from!==undefined||value.to!==undefined)fail(code,'数字范围规则不能使用日期边界。');
    if(value.min===undefined&&value.max===undefined)fail(code,'数字范围规则至少需要一个边界。');
    const min=value.min,max=value.max;
    if(min!==undefined&&(typeof min!=='number'||!Number.isFinite(min))||max!==undefined&&(typeof max!=='number'||!Number.isFinite(max)))fail(code,'数字范围边界无效。');
    if(typeof min==='number'&&typeof max==='number'&&min>max)fail(code,'数字范围下界不能大于上界。');
    return {kind:'number',...(typeof min==='number'?{min}:{}),...(typeof max==='number'?{max}:{})};
  }
  if(value.kind==='date'){
    if(value.min!==undefined||value.max!==undefined)fail(code,'日期范围规则不能使用数字边界。');
    if(value.from===undefined&&value.to===undefined)fail(code,'日期范围规则至少需要一个边界。');
    if(value.from!==undefined&&!isoDate(value.from)||value.to!==undefined&&!isoDate(value.to))fail(code,'日期范围边界须为 ISO 日期或时间。');
    if(typeof value.from==='string'&&typeof value.to==='string'&&Date.parse(value.from)>Date.parse(value.to))fail(code,'日期范围起点不能晚于终点。');
    return {kind:'date',...(typeof value.from==='string'?{from:value.from}:{}),...(typeof value.to==='string'?{to:value.to}:{})};
  }
  return fail(code,'范围规则须为 number 或 date。');
}

/** Shape-only validation; column existence and reference targets need the database and run separately. */
export function validateQualityRulesShape(value:unknown):DataQualityRule[]{
  const code='INVALID_DATA_DATASET_INPUT';
  if(!Array.isArray(value)||value.length>QUALITY_RULE_LIMIT)fail(code,'质量规则最多五十条。');
  const ids=new Set<string>(),rules:DataQualityRule[]=[];
  for(const item of value){
    const input=object(item,code);keys(input,['id','name','type','columnIds','severity','enabled','params'],[],code);
    if(typeof input.id!=='string'||!ruleIdPattern.test(input.id)||ids.has(input.id))fail(code,'质量规则标识须为 rule_ 前缀的小写标识且不得重复。');
    if(!text(input.name,1,120)||input.name!==input.name.trim())fail(code,'质量规则名称须为一至一百二十个不含首尾空白的字符。');
    if(!ruleTypes.includes(input.type as DataQualityRuleType))fail(code,'质量规则类型无效。');
    if(input.severity!=='error'&&input.severity!=='warning')fail(code,'质量规则严重级别须为 error 或 warning。');
    if(typeof input.enabled!=='boolean')fail(code,'质量规则启用状态无效。');
    const type=input.type as DataQualityRuleType,columnIds=uniqueTexts(input.columnIds,1,QUALITY_RULE_COLUMN_LIMIT,code);
    if((type==='format'||type==='range')&&columnIds.length!==1)fail(code,'格式与范围规则只能指定一个列。');
    ids.add(input.id);
    rules.push({id:input.id,name:input.name,type,columnIds,severity:input.severity as DataQualitySeverity,enabled:input.enabled,params:params(input.params,type,columnIds,code)});
  }
  return rules;
}

export function validateQualityPolicy(value:unknown):DataQualityPolicy|undefined{
  if(value===undefined)return undefined;
  if(value!=='off'&&value!=='warn'&&value!=='block')fail('INVALID_DATA_DATASET_INPUT','质量策略须为 off、warn 或 block。');
  return value;
}

const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value!==null&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>[key,canonical(item)])):value;
/** The version that must match between an evaluation and the current configuration. */
export function qualityRulesVersion(rules:DataQualityRule[]):string{
  return createHash('sha256').update(JSON.stringify(canonical(rules))).digest('hex');
}
export function enabledQualityRules(rules:DataQualityRule[]):DataQualityRule[]{return rules.filter(rule=>rule.enabled);}

/**
 * Rule columns are contract ids: a JSON Pointer for HTTP datasets, a column name for PostgreSQL.
 * Existence and range type compatibility are checked against the structure being saved.
 */
export function validateQualityColumns(rules:DataQualityRule[],columns:DataContractColumn[]):void{
  const byId=new Map(columns.map(column=>[column.id,column]));
  for(const rule of rules){
    for(const id of rule.columnIds){
      const column=byId.get(id);
      if(!column)fail('QUALITY_RULE_COLUMN_UNKNOWN','质量规则引用了当前结构中不存在的列：'+id+'。');
      if(rule.type==='range'){
        const type=column.type.toLowerCase();
        const compatible=type==='unknown'||(rule.params.kind==='number'?numericTypes.has(type):dateTypes.has(type));
        if(!compatible)fail('QUALITY_RULE_TYPE_MISMATCH','列 '+id+' 的类型 '+column.type+' 不支持此范围规则。');
      }
    }
  }
}

export interface QualityRow {row:number;values:string[]}
export interface QualityReferenceValues {values:Set<string>}
export function qualityReferenceValues(rows:QualityRow[],indexes:number[]):Set<string>{
  return new Set(rows.filter(row=>indexes.every(index=>(row.values[index]??'').trim()!=='')).map(row=>JSON.stringify(indexes.map(index=>row.values[index]??''))));
}

function ruleMessage(value:string):string{return value.length>QUALITY_MESSAGE_LIMIT?value.slice(0,QUALITY_MESSAGE_LIMIT):value;}
function issue(row:number,columnIds:string[],message:string):DataQualityIssue{return {row,columnIds,message:ruleMessage(message)};}
function valueIndexes(rule:DataQualityRule,index:Map<string,number>):number[]{
  const values=rule.columnIds.map(id=>index.get(id));
  if(values.some(value=>value===undefined))throw new DomainError('质量规则引用的列不在本次评估的数据版本中，请重新同步后评估。',409,'QUALITY_RUN_STRUCTURE_MISMATCH');
  return values as number[];
}
const isEmpty=(value:string|undefined)=>value===undefined||value.trim()==='';
function isIsoDateValue(value:string):boolean{return value.length<=40&&datePattern.test(value)&&Number.isFinite(Date.parse(value));}
function isNumberValue(value:string):boolean{return numberPattern.test(value)&&Number.isFinite(Number(value));}

export interface QualityEvaluation {rules:DataQualityRuleResult[];issueCount:number;truncated:boolean;failed:boolean;issueKeys:Set<string>}
/**
 * Pure evaluation over every committed row of the current run. Issues never echo cell values:
 * they locate the row and contract columns so masked field names are not leaked by the check.
 */
export function evaluateQualityRules(rules:DataQualityRule[],rows:QualityRow[],index:Map<string,number>,references:Map<string,QualityReferenceValues>):QualityEvaluation{
  let stored=0,issueCount=0,failed=false;
  const issueKeys=new Set<string>(),results:DataQualityRuleResult[]=[];
  for(const rule of rules){
    if(!rule.enabled)continue;
    const indexes=valueIndexes(rule,index),issues:DataQualityIssue[]=[];
    const add=(row:number,message:string)=>{issues.push(issue(row,rule.columnIds,message));if(rule.severity==='error')failed=true;};
    if(rule.type==='missing'){
      for(const item of rows)if(indexes.some(position=>isEmpty(item.values[position])))add(item.row,'必填列为空。');
    }else if(rule.type==='unique'||rule.type==='duplicate'){
      const groups=new Map<string,number[]>();
      for(const item of rows){
        const values=indexes.map(position=>item.values[position]??'');
        if(values.some(isEmpty))continue;
        const key=JSON.stringify(values),group=groups.get(key);
        if(group)group.push(item.row);else groups.set(key,[item.row]);
      }
      for(const group of groups.values()){
        if(group.length<2)continue;
        if(rule.type==='unique')for(const row of group)add(row,'重复值，共 '+group.length+' 条记录（唯一性）。');
        else for(const row of group.slice(1))add(row,'重复值，首次出现在第 '+group[0]+' 行。');
      }
    }else if(rule.type==='format'){
      const pattern=rule.params.kind==='regex'?new RegExp(rule.params.pattern!):undefined;
      for(const item of rows){
        const value=item.values[indexes[0]!]??'';if(isEmpty(value))continue;
        if(rule.params.kind==='number'&&!isNumberValue(value))add(item.row,'值不是有效数字。');
        else if(rule.params.kind==='date'&&!isIsoDateValue(value))add(item.row,'值不是有效日期。');
        else if(pattern){
          if(value.length>QUALITY_VALUE_LIMIT)add(item.row,'值超过 '+QUALITY_VALUE_LIMIT+' 字符，未执行格式匹配。');
          else if(!pattern.test(value))add(item.row,'值不符合格式规则。');
        }
      }
    }else if(rule.type==='range'){
      for(const item of rows){
        const value=item.values[indexes[0]!]??'';if(isEmpty(value))continue;
        if(rule.params.kind==='number'){
          if(!isNumberValue(value)){add(item.row,'值不是有效数字。');continue;}
          const number=Number(value);
          if(rule.params.min!==undefined&&number<rule.params.min||rule.params.max!==undefined&&number>rule.params.max)add(item.row,'值超出允许的数字范围。');
        }else{
          if(!isIsoDateValue(value)){add(item.row,'值不是有效日期。');continue;}
          const time=Date.parse(value);
          if(rule.params.from!==undefined&&time<Date.parse(rule.params.from)||rule.params.to!==undefined&&time>Date.parse(rule.params.to))add(item.row,'值超出允许的日期范围。');
        }
      }
    }else if(rule.type==='reference'){
      const target=references.get(rule.id);
      if(!target)throw new DomainError('质量规则的引用目标在评估时不可用。',409,'QUALITY_REFERENCE_UNAVAILABLE');
      for(const item of rows){
        const values=indexes.map(position=>item.values[position]??'');
        if(values.some(isEmpty))continue;
        if(!target.values.has(JSON.stringify(values)))add(item.row,'引用值在目标数据中不存在。');
      }
    }
    issueCount+=issues.length;
    const kept=issues.slice(0,Math.max(0,QUALITY_ISSUE_LIMIT-stored));
    stored+=kept.length;
    for(const item of kept)issueKeys.add(rule.id+'\u0000'+item.row+'\u0000'+item.columnIds.join(','));
    results.push({ruleId:rule.id,status:issues.length===0?'passed':rule.severity==='error'?'failed':'warning',checked:rows.length,issueCount:issues.length,issues:kept});
  }
  return {rules:results,issueCount,truncated:issueCount>stored,failed,issueKeys};
}

export function compareQualityChecks(previous:DataQualityCheck|undefined,current:{issueKeys:Set<string>;issueCount:number;truncated:boolean}):DataQualityComparison|undefined{
  if(!previous)return undefined;
  const before=new Set<string>();
  for(const rule of previous.rules)for(const item of rule.issues)before.add(rule.ruleId+'\u0000'+item.row+'\u0000'+item.columnIds.join(','));
  let remains=0;
  for(const key of before)if(current.issueKeys.has(key))remains++;
  let added=0;
  for(const key of current.issueKeys)if(!before.has(key))added++;
  return {resolved:before.size-remains,remains,new:added,partial:previous.truncated||current.truncated};
}

export function qualityCheckSize(check:DataQualityCheck):number{return Buffer.byteLength(JSON.stringify(check),'utf8');}

/** Keep the bounded fact reachable from list/detail without shipping every issue. */
export function summarizeQualityCheck(check:DataQualityCheck|undefined,rules:DataQualityRule[],structureVersion:number):DataQualityCheckSummary|undefined{
  if(!check)return undefined;
  return {
    status:check.status,evaluatedAt:check.evaluatedAt,runId:check.runId,
    structureVersion:check.structureVersion,ruleVersion:check.ruleVersion,ruleCount:check.ruleCount,
    issueCount:check.issueCount,truncated:check.truncated,
    failedRules:check.rules.filter(rule=>rule.status==='failed').length,
    stale:check.ruleVersion!==qualityRulesVersion(rules)||check.structureVersion!==structureVersion,
  };
}
