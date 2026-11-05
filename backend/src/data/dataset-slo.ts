import {createHash} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import type {
  DataContractComparison, DataQualityCheck, DataQualityRule, DataSchemaDriftReport,
  DataSloCheck, DataSloComparison, DataSloConfig, DataSloEvaluation, DataSloEvaluationSummary,
  DataSloKind, DataSloStatus,
} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {qualityRulesVersion} from './dataset-quality.ts';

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

export interface SloRunEvidence {id:string;finishedAt:string;rowCount:number}
export interface SloLatestRunEvidence {id:string;contract?:DataContractComparison;drift?:DataSchemaDriftReport|null}
export interface SloEvaluationState {
  now:string;
  /** Newest successful complete run, the same version the row reader and quality check use. */
  lastSuccess?:SloRunEvidence;
  /** The successful run immediately before `lastSuccess`, if any. */
  previousSuccess?:SloRunEvidence;
  /** Newest run of any status; only its drift/contract evidence is used. */
  latestRun?:SloLatestRunEvidence;
  qualityCheck?:DataQualityCheck;
  qualityRules:DataQualityRule[];
  /** The contract version the current rules were validated against. */
  structureVersion:number;
}

function boundedReason(value:string):string{return value.length>SLO_REASON_LIMIT?value.slice(0,SLO_REASON_LIMIT):value;}
function check(kind:DataSloKind,status:DataSloStatus,evidenceCode:string,reason:string,extra:{runId?:string;observed?:number;threshold?:number}={}):DataSloCheck{
  return {kind,status,code:evidenceCode,reason:boundedReason(reason),...(extra.runId!==undefined?{runId:extra.runId}:{}),...(extra.observed!==undefined?{observed:extra.observed}:{}),...(extra.threshold!==undefined?{threshold:extra.threshold}:{})};
}
function minutesBetween(now:string,then:string):number|undefined{
  const start=Date.parse(then),end=Date.parse(now);
  if(!Number.isFinite(start)||!Number.isFinite(end))return undefined;
  return Math.floor((end-start)/60_000);
}
function percentage(value:number):number{return Math.round(value*100)/100;}

/**
 * Evaluate the configured thresholds against the current state. This is a point-in-time snapshot:
 * it never reads source data and never writes business facts. A check without the evidence it
 * needs is `unknown`, never `pass`. Overall precedence is fail > unknown > pass.
 */
export function evaluateSlo(config:DataSloConfig,state:SloEvaluationState):{overall:DataSloStatus;checks:DataSloCheck[]}{
  const checks:DataSloCheck[]=[];
  if(config.freshness){
    const max=config.freshness.maxAgeMinutes,run=state.lastSuccess;
    if(!run)checks.push(check('freshness','unknown','NO_SUCCESSFUL_RUN','尚无成功运行，无法判断数据新鲜度。'));
    else{
      const age=minutesBetween(state.now,run.finishedAt);
      if(age===undefined)checks.push(check('freshness','unknown','FINISHED_AT_INVALID','最近成功运行的完成时间不可解析，无法判断新鲜度。',{runId:run.id}));
      else if(age>max)checks.push(check('freshness','fail','AGE_EXCEEDED','最近成功运行距今 '+age+' 分钟，超过上限 '+max+' 分钟。',{runId:run.id,observed:age,threshold:max}));
      else checks.push(check('freshness','pass','WITHIN_MAX_AGE','最近成功运行距今 '+age+' 分钟，未超过上限 '+max+' 分钟。',{runId:run.id,observed:age,threshold:max}));
    }
  }
  if(config.volume){
    const {minRowsPerRun,maxDropPercent}=config.volume,current=state.lastSuccess,previous=state.previousSuccess;
    if(!current)checks.push(check('volume','unknown','NO_SUCCESSFUL_RUN','尚无成功运行，无法判断行数。'));
    else if(current.rowCount<minRowsPerRun)checks.push(check('volume','fail','ROW_COUNT_BELOW_MIN','最近成功运行 '+current.rowCount+' 行，低于下限 '+minRowsPerRun+' 行。',{runId:current.id,observed:current.rowCount,threshold:minRowsPerRun}));
    else if(!previous)checks.push(check('volume','unknown','NO_PREVIOUS_SUCCESS','最近成功运行 '+current.rowCount+' 行（下限 '+minRowsPerRun+' 行）；尚无上一次成功运行，无法比较行数下降幅度。',{runId:current.id}));
    else{
      // Growth (negative drop) is always inside the bound; a zero baseline cannot have dropped.
      const drop=percentage(previous.rowCount>0?(previous.rowCount-current.rowCount)/previous.rowCount*100:0);
      if(drop>maxDropPercent)checks.push(check('volume','fail','ROW_COUNT_DROP_EXCEEDED','最近成功运行 '+current.rowCount+' 行（下限 '+minRowsPerRun+' 行）；较上一次 '+previous.rowCount+' 行下降 '+drop+'%，超过上限 '+maxDropPercent+'%。',{runId:current.id,observed:drop,threshold:maxDropPercent}));
      else checks.push(check('volume','pass','WITHIN_VOLUME_BOUNDS','最近成功运行 '+current.rowCount+' 行（下限 '+minRowsPerRun+' 行）；较上一次 '+previous.rowCount+' 行下降 '+drop+'%，未超过上限 '+maxDropPercent+'%。',{runId:current.id,observed:drop,threshold:maxDropPercent}));
    }
  }
  if(config.schema){
    const max=config.schema.maxBreakingChanges,run=state.latestRun;
    if(!run)checks.push(check('schema','unknown','NO_RUN','尚无运行，未执行结构或契约比较。'));
    else if(!run.contract&&!run.drift)checks.push(check('schema','unknown','SCHEMA_NOT_CHECKED','最近一次运行没有结构或契约比较证据。',{runId:run.id}));
    else{
      const breaking=run.contract?.result==='BREAKING'?run.contract.changes.filter(change=>change.severity==='BREAKING'):[];
      const blocked=run.drift?.blocking===true;
      if(blocked){
        const reasons=(run.drift?.reasons??[]).slice(0,5).join('；');
        checks.push(check('schema','fail','SCHEMA_DRIFT_BLOCKING','最近一次运行的结构漂移阻断了同步'+(reasons?'：'+reasons:'')+'。',{runId:run.id,observed:breaking.length,threshold:max}));
      }else if(run.contract?.result==='BREAKING'&&breaking.length>max){
        const columns=[...new Set(breaking.map(change=>change.column).filter((column):column is string=>Boolean(column)))].slice(0,8).join('、');
        checks.push(check('schema','fail','BREAKING_CHANGES_EXCEEDED','最近一次运行的契约比较发现 '+breaking.length+' 项破坏性变更（上限 '+max+'）'+(columns?'：'+columns:'')+'。',{runId:run.id,observed:breaking.length,threshold:max}));
      }else checks.push(check('schema','pass','WITHIN_SCHEMA_BOUNDS','最近一次运行的契约比较发现 '+breaking.length+' 项破坏性变更（上限 '+max+'），结构漂移未阻断。',{runId:run.id,observed:breaking.length,threshold:max}));
    }
  }
  if(config.quality){
    const max=config.quality.maxIssueCount,evaluation=state.qualityCheck;
    if(!evaluation)checks.push(check('quality','unknown','QUALITY_NOT_EVALUATED','尚无质量评估，不能视为通过。'));
    else if(evaluation.ruleVersion!==qualityRulesVersion(state.qualityRules)||evaluation.structureVersion!==state.structureVersion)checks.push(check('quality','unknown','QUALITY_EVALUATION_STALE','最近一次质量评估已过期（规则或结构已变化），不能视为通过。',{runId:evaluation.runId}));
    else if(evaluation.status==='failed'||evaluation.issueCount>max)checks.push(check('quality','fail','QUALITY_ISSUES_EXCEEDED','最近质量评估'+(evaluation.status==='failed'?'未通过':'通过')+'，问题数 '+evaluation.issueCount+'（上限 '+max+'）。',{runId:evaluation.runId,observed:evaluation.issueCount,threshold:max}));
    else checks.push(check('quality','pass','QUALITY_WITHIN_LIMIT','最近质量评估通过，问题数 '+evaluation.issueCount+'（上限 '+max+'）。',{runId:evaluation.runId,observed:evaluation.issueCount,threshold:max}));
  }
  const overall:DataSloStatus=checks.some(item=>item.status==='fail')?'fail':checks.every(item=>item.status==='pass')?'pass':'unknown';
  return {overall,checks};
}

/** New failures and resolved failures relative to the previous evaluation; unknown is not resolved. */
export function compareSloEvaluations(previous:DataSloEvaluation|undefined,current:{checks:DataSloCheck[]}):DataSloComparison|undefined{
  if(!previous)return undefined;
  const before=new Map(previous.checks.map(item=>[item.kind,item.status])),after=new Map(current.checks.map(item=>[item.kind,item.status]));
  return {
    newFailures:SLO_KINDS.filter(kind=>after.get(kind)==='fail'&&before.get(kind)!=='fail'),
    resolved:SLO_KINDS.filter(kind=>before.get(kind)==='fail'&&after.get(kind)==='pass'),
  };
}

/** Append to the newest-last history, keeping the previous evaluation exactly once. */
export function sloHistoryAfter(previous:DataSloEvaluation|undefined,history:DataSloEvaluation[],evaluation:DataSloEvaluation):DataSloEvaluation[]{
  const entries=[...history];
  if(previous&&entries.at(-1)?.evaluatedAt!==previous.evaluatedAt)entries.push(previous);
  entries.push(evaluation);
  return entries.slice(-SLO_HISTORY_LIMIT);
}
