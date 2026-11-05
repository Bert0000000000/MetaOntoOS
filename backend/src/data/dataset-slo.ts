import {createHash} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import type {DataSloConfig,DataSloEvaluation,DataSloEvaluationSummary,DataSloKind} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';

/** Bounded stored history; list/detail only expose the latest summary. */
export const SLO_HISTORY_LIMIT=20;
/** One evidence line is bounded so 20 history entries stay inside the response budget. */
export const SLO_REASON_LIMIT=240;
export const SLO_KINDS:DataSloKind[]=['freshness','volume','schema','quality'];

function fail(code:string,message:string):never{throw new DomainError(message,422,code);}
function object(value:unknown,code:string,what:string):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail(code,'资产级 SLO 的'+what+'格式无效。');
  return value as Record<string,unknown>;
}
function keys(input:Record<string,unknown>,required:string[],optional:string[],code:string,what:string):void{
  if(required.some(key=>!Object.hasOwn(input,key))||Reflect.ownKeys(input).some(key=>typeof key!=='string'||![...required,...optional].includes(key)))fail(code,'资产级 SLO 的'+what+'包含缺失或不支持的参数。');
}
function integer(value:unknown,min:number,max:number,code:string,what:string):number{
  if(!Number.isSafeInteger(value)||Number(value)<min||Number(value)>max)fail(code,what+'须为 '+min+' 至 '+max+' 的整数。');
  return Number(value);
}

/**
 * Shape-only validation of the optional `slo` dataset key.
 *
 * There is no expression language: four fixed metric groups, each with a closed key set and an
 * inclusive integer threshold. At least one metric is required so an empty object never becomes a
 * silently "always passing" SLO. Undefined means the dataset has no SLO and is skipped entirely.
 */
export function validateSloConfig(value:unknown):DataSloConfig|undefined{
  if(value===undefined)return undefined;
  const code='INVALID_DATA_DATASET_INPUT',input=object(value,code,'配置');
  keys(input,[],['freshness','volume','schema','quality'],code,'配置');
  if(Reflect.ownKeys(input).length===0)fail('SLO_CONFIG_EMPTY','资产级 SLO 至少需要配置 freshness、volume、schema、quality 中的一项。');
  const config:DataSloConfig={};
  if(input.freshness!==undefined){
    const item=object(input.freshness,code,'新鲜度配置');keys(item,['maxAgeMinutes'],[],code,'新鲜度配置');
    config.freshness={maxAgeMinutes:integer(item.maxAgeMinutes,1,525600,code,'新鲜度上限（分钟）')};
  }
  if(input.volume!==undefined){
    const item=object(input.volume,code,'行数配置');keys(item,['minRowsPerRun','maxDropPercent'],[],code,'行数配置');
    config.volume={
      minRowsPerRun:integer(item.minRowsPerRun,0,1_000_000_000,code,'每次运行最小行数'),
      maxDropPercent:integer(item.maxDropPercent,0,100,code,'允许的最大行数下降百分比'),
    };
  }
  if(input.schema!==undefined){
    const item=object(input.schema,code,'结构配置');keys(item,['maxBreakingChanges'],[],code,'结构配置');
    config.schema={maxBreakingChanges:integer(item.maxBreakingChanges,0,1000,code,'允许的最大破坏性变更数')};
  }
  if(input.quality!==undefined){
    const item=object(input.quality,code,'质量配置');keys(item,['maxIssueCount'],[],code,'质量配置');
    config.quality={maxIssueCount:integer(item.maxIssueCount,0,1_000_000_000,code,'允许的最大质量问题数')};
  }
  return config;
}

const canonical=(value:unknown):unknown=>Array.isArray(value)?value.map(canonical):value!==null&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([key,item])=>[key,canonical(item)])):value;
/** The version that must match between an evaluation and the current configuration. */
export function sloConfigVersion(config:DataSloConfig):string{
  return createHash('sha256').update(JSON.stringify(canonical(config))).digest('hex');
}

/** The latest status for list/detail; a threshold change makes the stored result stale. */
export function summarizeSloEvaluation(evaluation:DataSloEvaluation|undefined,config:DataSloConfig|undefined):DataSloEvaluationSummary|undefined{
  if(!evaluation)return undefined;
  return {overall:evaluation.overall,evaluatedAt:evaluation.evaluatedAt,stale:!config||evaluation.configVersion!==sloConfigVersion(config)};
}
