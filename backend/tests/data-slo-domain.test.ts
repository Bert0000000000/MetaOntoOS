import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DomainError} from '../src/ontology/domain.ts';
import {validateDatasetInput} from '../src/data/http-domain.ts';
import {
  SLO_HISTORY_LIMIT, compareSloEvaluations, evaluateSlo, sloConfigVersion, sloHistoryAfter,
  summarizeSloEvaluation, validateSloConfig, type SloEvaluationState,
} from '../src/data/dataset-slo.ts';
import {qualityRulesVersion} from '../src/data/dataset-quality.ts';
import type {
  DataContractChange, DataContractComparison, DataQualityCheck, DataSchemaDriftReport,
  DataSloConfig, DataSloEvaluation,
} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const code=(expected:string)=>(error:unknown)=>error instanceof DomainError&&error.code===expected;
const dataset={name:'订单',description:'',sourceId:'11111111-1111-4111-8111-111111111111',sourceRevision:0,mode:'copy' as const,fields:[{name:'编号',path:'/id'}],status:'active' as const};

test('SLO configuration accepts the four closed metric groups and rejects unknown or malformed keys',()=>{
  const config:DataSloConfig={
    freshness:{maxAgeMinutes:60},
    volume:{minRowsPerRun:1,maxDropPercent:50},
    schema:{maxBreakingChanges:0},
    quality:{maxIssueCount:0},
  };
  assert.deepEqual(validateSloConfig(config),config);
  assert.deepEqual(validateSloConfig({freshness:{maxAgeMinutes:1}}),{freshness:{maxAgeMinutes:1}});
  assert.deepEqual(validateSloConfig({volume:{minRowsPerRun:0,maxDropPercent:100}}),{volume:{minRowsPerRun:0,maxDropPercent:100}});
  assert.equal(validateSloConfig(undefined),undefined);
  const invalid:[unknown,string][]=[
    [{},'SLO_CONFIG_EMPTY'],
    [{freshness:{maxAgeMinutes:60},extra:true},'INVALID_DATA_DATASET_INPUT'],
    [{freshness:{maxAgeMinutes:0}},'INVALID_DATA_DATASET_INPUT'],
    [{freshness:{maxAgeMinutes:525601}},'INVALID_DATA_DATASET_INPUT'],
    [{freshness:{maxAgeMinutes:1.5}},'INVALID_DATA_DATASET_INPUT'],
    [{freshness:{maxAgeMinutes:'60'}},'INVALID_DATA_DATASET_INPUT'],
    [{freshness:{maxAgeMinutes:60,minRowsPerRun:1}},'INVALID_DATA_DATASET_INPUT'],
    [{volume:{minRowsPerRun:1}},'INVALID_DATA_DATASET_INPUT'],
    [{volume:{maxDropPercent:50}},'INVALID_DATA_DATASET_INPUT'],
    [{volume:{minRowsPerRun:-1,maxDropPercent:50}},'INVALID_DATA_DATASET_INPUT'],
    [{volume:{minRowsPerRun:1_000_000_001,maxDropPercent:50}},'INVALID_DATA_DATASET_INPUT'],
    [{volume:{minRowsPerRun:1,maxDropPercent:101}},'INVALID_DATA_DATASET_INPUT'],
    [{schema:{maxBreakingChanges:-1}},'INVALID_DATA_DATASET_INPUT'],
    [{schema:{maxBreakingChanges:1001}},'INVALID_DATA_DATASET_INPUT'],
    [{quality:{maxIssueCount:-1}},'INVALID_DATA_DATASET_INPUT'],
    [{quality:{maxIssueCount:1_000_000_001}},'INVALID_DATA_DATASET_INPUT'],
    [{quality:{maxIssueCount:0,unknown:1}},'INVALID_DATA_DATASET_INPUT'],
    [{freshness:[]},'INVALID_DATA_DATASET_INPUT'],
    ['freshness','INVALID_DATA_DATASET_INPUT'],
    [null,'INVALID_DATA_DATASET_INPUT'],
  ];
  for(const [value,expected] of invalid)assert.throws(()=>validateSloConfig(value),code(expected),JSON.stringify(value));
});

test('the dataset request accepts SLO thresholds and remains backwards compatible',()=>{
  const slo:DataSloConfig={freshness:{maxAgeMinutes:30},quality:{maxIssueCount:2}};
  assert.deepEqual(validateDatasetInput({...dataset,slo}).slo,slo);
  assert.equal(Object.hasOwn(validateDatasetInput(dataset),'slo'),false,'no SLO key is invented for an old dataset');
  assert.throws(()=>validateDatasetInput({...dataset,slo:{freshness:{maxAgeMinutes:0}}}),code('INVALID_DATA_DATASET_INPUT'));
  assert.throws(()=>validateDatasetInput({...dataset,slo:{volume:{minRowsPerRun:1}}}),code('INVALID_DATA_DATASET_INPUT'));
});

test('the SLO configuration version is canonical and changes with any threshold',()=>{
  const left:DataSloConfig={freshness:{maxAgeMinutes:60},volume:{minRowsPerRun:1,maxDropPercent:50}};
  const reordered:DataSloConfig={volume:{maxDropPercent:50,minRowsPerRun:1},freshness:{maxAgeMinutes:60}};
  assert.equal(sloConfigVersion(left),sloConfigVersion(reordered));
  assert.notEqual(sloConfigVersion(left),sloConfigVersion({...left,freshness:{maxAgeMinutes:61}}));
  assert.match(sloConfigVersion(left),/^[a-f0-9]{64}$/);
});

const now='2026-11-05T12:00:00Z',runId='33333333-3333-4333-8333-333333333333';
const state=(overrides:Partial<SloEvaluationState>={}):SloEvaluationState=>({now,qualityRules:[],structureVersion:1,...overrides});
const success=(id:string,finishedAt:string,rowCount:number)=>({id,finishedAt,rowCount});
const comparison=(result:DataContractComparison['result'],changes:DataContractChange[]=[]):DataContractComparison=>({result,changes,checkedAt:now,contractVersion:1,policy:'strict',source:'sync'});
const breaking=(column:string):DataContractChange=>({kind:'column-removed',severity:'BREAKING',column,message:'删除列 '+column,noted:false});
const drift=(blocking:boolean):DataSchemaDriftReport=>({added:[],removed:[],typeChanged:[],keyChanged:null,blocking,reasons:blocking?['critical:row-key-changed']:[],checkedAt:now,acknowledged:false,observed:null,deleteDetection:'none'});
const quality=(status:'passed'|'failed',issueCount:number,overrides:Partial<DataQualityCheck>={}):DataQualityCheck=>({status,evaluatedAt:now,runId,scope:'all-committed-rows',rowCount:10,structureVersion:1,ruleVersion:qualityRulesVersion([]),ruleCount:0,issueCount,truncated:false,rules:[],...overrides});

test('freshness is pass, fail or unknown at the inclusive boundary',()=>{
  const config:DataSloConfig={freshness:{maxAgeMinutes:60}};
  assert.deepEqual(evaluateSlo(config,state()).checks[0],{kind:'freshness',status:'unknown',code:'NO_SUCCESSFUL_RUN',reason:'尚无成功运行，无法判断数据新鲜度。'});
  const passing=evaluateSlo(config,state({lastSuccess:success(runId,'2026-11-05T11:00:00Z',10)})).checks[0]!;
  assert.equal(passing.status,'pass');assert.equal(passing.observed,60);assert.equal(passing.threshold,60);assert.equal(passing.runId,runId);
  const failing=evaluateSlo(config,state({lastSuccess:success(runId,'2026-11-05T10:59:00Z',10)})).checks[0]!;
  assert.equal(failing.status,'fail');assert.equal(failing.code,'AGE_EXCEEDED');assert.equal(failing.observed,61);
  assert.equal(evaluateSlo(config,state({lastSuccess:success(runId,'not-a-date',10)})).checks[0]!.code,'FINISHED_AT_INVALID');
});

test('volume treats a first run as unknown and applies both thresholds on later runs',()=>{
  const config:DataSloConfig={volume:{minRowsPerRun:10,maxDropPercent:50}};
  assert.equal(evaluateSlo(config,state()).checks[0]!.code,'NO_SUCCESSFUL_RUN');
  assert.equal(evaluateSlo(config,state({lastSuccess:success(runId,'2026-11-05T11:00:00Z',10)})).checks[0]!.code,'NO_PREVIOUS_SUCCESS');
  const below=evaluateSlo(config,state({lastSuccess:success(runId,'2026-11-05T11:00:00Z',9)})).checks[0]!;
  assert.equal(below.status,'fail');assert.equal(below.code,'ROW_COUNT_BELOW_MIN');
  const boundary=evaluateSlo(config,state({lastSuccess:success(runId,'2026-11-05T11:00:00Z',50),previousSuccess:success('b'.repeat(64),'2026-11-05T10:00:00Z',100)})).checks[0]!;
  assert.equal(boundary.status,'pass');assert.equal(boundary.observed,50);assert.equal(boundary.threshold,50);
  const exceeded=evaluateSlo(config,state({lastSuccess:success(runId,'2026-11-05T11:00:00Z',49),previousSuccess:success('b'.repeat(64),'2026-11-05T10:00:00Z',100)})).checks[0]!;
  assert.equal(exceeded.status,'fail');assert.equal(exceeded.code,'ROW_COUNT_DROP_EXCEEDED');assert.equal(exceeded.observed,51);
  assert.equal(evaluateSlo(config,state({lastSuccess:success(runId,'2026-11-05T11:00:00Z',0),previousSuccess:success('b'.repeat(64),'2026-11-05T10:00:00Z',0)})).checks[0]!.status,'fail');
  const growth=evaluateSlo({volume:{minRowsPerRun:0,maxDropPercent:0}},state({lastSuccess:success(runId,'2026-11-05T11:00:00Z',5),previousSuccess:success('b'.repeat(64),'2026-11-05T10:00:00Z',0)})).checks[0]!;
  assert.equal(growth.status,'pass');assert.equal(growth.observed,0);
});

test('schema fails on a recorded breaking comparison or blocking drift and is unknown without evidence',()=>{
  const config:DataSloConfig={schema:{maxBreakingChanges:0}};
  assert.equal(evaluateSlo(config,state()).checks[0]!.code,'NO_RUN');
  assert.equal(evaluateSlo(config,state({latestRun:{id:runId}})).checks[0]!.code,'SCHEMA_NOT_CHECKED');
  assert.equal(evaluateSlo(config,state({latestRun:{id:runId,contract:comparison('UNCHANGED')}})).checks[0]!.status,'pass');
  assert.equal(evaluateSlo(config,state({latestRun:{id:runId,contract:comparison('COMPATIBLE')}})).checks[0]!.status,'pass');
  assert.equal(evaluateSlo(config,state({latestRun:{id:runId,drift:drift(false)}})).checks[0]!.status,'pass');
  const failed=evaluateSlo(config,state({latestRun:{id:runId,contract:comparison('BREAKING',[breaking('备注')])}})).checks[0]!;
  assert.equal(failed.status,'fail');assert.equal(failed.code,'BREAKING_CHANGES_EXCEEDED');assert.equal(failed.runId,runId);assert.match(failed.reason,/备注/);
  assert.equal(evaluateSlo({schema:{maxBreakingChanges:1}},state({latestRun:{id:runId,contract:comparison('BREAKING',[breaking('备注')])}})).checks[0]!.status,'pass');
  const blocked=evaluateSlo({schema:{maxBreakingChanges:1000}},state({latestRun:{id:runId,drift:drift(true)}})).checks[0]!;
  assert.equal(blocked.status,'fail');assert.equal(blocked.code,'SCHEMA_DRIFT_BLOCKING');assert.match(blocked.reason,/row-key-changed/);
});

test('quality never turns a missing, stale or failing evaluation into a pass',()=>{
  const config:DataSloConfig={quality:{maxIssueCount:2}};
  assert.equal(evaluateSlo(config,state()).checks[0]!.code,'QUALITY_NOT_EVALUATED');
  assert.equal(evaluateSlo(config,state({qualityCheck:quality('passed',0)})).checks[0]!.status,'pass');
  assert.equal(evaluateSlo(config,state({qualityCheck:quality('passed',2)})).checks[0]!.status,'pass');
  assert.equal(evaluateSlo(config,state({qualityCheck:quality('passed',3)})).checks[0]!.status,'fail');
  const failed=evaluateSlo(config,state({qualityCheck:quality('failed',1)})).checks[0]!;
  assert.equal(failed.status,'fail');assert.equal(failed.observed,1);assert.equal(failed.threshold,2);
  const staleRules=evaluateSlo(config,state({qualityCheck:quality('passed',0,{ruleVersion:'a'.repeat(64)})}));
  assert.equal(staleRules.checks[0]!.code,'QUALITY_EVALUATION_STALE');
  assert.equal(evaluateSlo(config,state({qualityCheck:quality('passed',0),structureVersion:2})).checks[0]!.code,'QUALITY_EVALUATION_STALE');
});

test('overall precedence is fail, then unknown, then pass',()=>{
  const config:DataSloConfig={freshness:{maxAgeMinutes:60},volume:{minRowsPerRun:1,maxDropPercent:50},schema:{maxBreakingChanges:0},quality:{maxIssueCount:0}};
  assert.equal(evaluateSlo(config,state()).overall,'unknown');
  const failing=evaluateSlo(config,state({lastSuccess:success(runId,'2026-11-05T10:00:00Z',10),latestRun:{id:runId,contract:comparison('UNCHANGED')}}));
  assert.equal(failing.overall,'fail','freshness fails while volume and quality stay unknown');
  const passing=evaluateSlo(config,state({
    lastSuccess:success(runId,'2026-11-05T11:00:00Z',10),previousSuccess:success('b'.repeat(64),'2026-11-05T10:00:00Z',10),
    latestRun:{id:runId,contract:comparison('UNCHANGED')},qualityCheck:quality('passed',0),
  }));
  assert.deepEqual(passing.checks.map(item=>item.status),['pass','pass','pass','pass']);assert.equal(passing.overall,'pass');
  const unknown=evaluateSlo({freshness:{maxAgeMinutes:60},quality:{maxIssueCount:0}},state({lastSuccess:success(runId,'2026-11-05T11:00:00Z',10)}));
  assert.deepEqual(unknown.checks.map(item=>item.status),['pass','unknown']);assert.equal(unknown.overall,'unknown');
});

test('comparison reports new failures and only pass-resolved failures',()=>{
  const previous:DataSloEvaluation={evaluatedAt:'2026-11-05T10:00:00Z',overall:'fail',configVersion:'a'.repeat(64),checks:[
    {kind:'freshness',status:'pass',code:'WITHIN_MAX_AGE',reason:'ok'},
    {kind:'volume',status:'pass',code:'WITHIN_VOLUME_BOUNDS',reason:'ok'},
    {kind:'schema',status:'fail',code:'BREAKING_CHANGES_EXCEEDED',reason:'bad'},
    {kind:'quality',status:'unknown',code:'QUALITY_NOT_EVALUATED',reason:'none'},
  ]};
  const current={checks:[
    {kind:'freshness' as const,status:'fail' as const,code:'AGE_EXCEEDED',reason:'bad'},
    {kind:'volume' as const,status:'pass' as const,code:'WITHIN_VOLUME_BOUNDS',reason:'ok'},
    {kind:'schema' as const,status:'pass' as const,code:'WITHIN_SCHEMA_BOUNDS',reason:'ok'},
    {kind:'quality' as const,status:'unknown' as const,code:'QUALITY_NOT_EVALUATED',reason:'none'},
  ]};
  assert.deepEqual(compareSloEvaluations(previous,current),{newFailures:['freshness'],resolved:['schema']});
  assert.equal(compareSloEvaluations(undefined,current),undefined);
  const stillUnknown={checks:current.checks.map(item=>item.kind==='schema'?{...item,status:'unknown' as const}:item)};
  assert.deepEqual(compareSloEvaluations(previous,stillUnknown),{newFailures:['freshness'],resolved:[]});
});

test('history is bounded newest-last and keeps the previous evaluation exactly once',()=>{
  const evaluation=(index:number):DataSloEvaluation=>({evaluatedAt:'2026-11-05T'+String(index).padStart(2,'0')+':00:00Z',overall:'pass',configVersion:'a'.repeat(64),checks:[]});
  let history:DataSloEvaluation[]=[];
  for(let index=0;index<SLO_HISTORY_LIMIT+5;index++)history=sloHistoryAfter(history.at(-1),history,evaluation(index));
  assert.equal(history.length,SLO_HISTORY_LIMIT);
  assert.equal(history.at(-1)!.evaluatedAt,evaluation(SLO_HISTORY_LIMIT+4).evaluatedAt);
  assert.equal(new Set(history.map(item=>item.evaluatedAt)).size,SLO_HISTORY_LIMIT);
  const previous=evaluation(1);
  const next=sloHistoryAfter(previous,[previous],evaluation(2));
  assert.deepEqual(next.map(item=>item.evaluatedAt),[previous.evaluatedAt,evaluation(2).evaluatedAt]);
});

test('the stored summary marks a threshold change as stale',()=>{
  const config:DataSloConfig={freshness:{maxAgeMinutes:60}};
  const evaluation:DataSloEvaluation={evaluatedAt:now,overall:'pass',configVersion:sloConfigVersion(config),checks:[]};
  assert.deepEqual(summarizeSloEvaluation(evaluation,config),{overall:'pass',evaluatedAt:now,stale:false});
  assert.equal(summarizeSloEvaluation(evaluation,{freshness:{maxAgeMinutes:61}})!.stale,true);
  assert.equal(summarizeSloEvaluation(evaluation,undefined)!.stale,true);
  assert.equal(summarizeSloEvaluation(undefined,config),undefined);
});
