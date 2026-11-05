import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DomainError} from '../src/ontology/domain.ts';
import {validateDatasetInput} from '../src/data/http-domain.ts';
import {
  QUALITY_ISSUE_LIMIT, compareQualityChecks, enabledQualityRules, evaluateQualityRules,
  qualityReferenceValues, qualityRulesVersion, summarizeQualityCheck, validateQualityColumns,
  validateQualityPolicy, validateQualityRulesShape, type QualityRow,
} from '../src/data/dataset-quality.ts';
import type {DataContractColumn,DataQualityCheck,DataQualityRule} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const code=(expected:string)=>(error:unknown)=>error instanceof DomainError&&error.code===expected;
const rule=(value:Record<string,unknown>):DataQualityRule=>validateQualityRulesShape([value])[0]!;
const base=(id:string,type:string,columnIds:string[],params:Record<string,unknown>={},severity='error')=>({id,name:id,type,columnIds,severity,enabled:true,params});
const rows=(values:string[][]):QualityRow[]=>values.map((row,index)=>({row:index+1,values:row}));
const index=new Map([['/id',0],['/amount',1],['/note',2]]);
const columns:DataContractColumn[]=[
  {id:'/id',name:'编号',type:'unknown',nullable:true,unique:false},
  {id:'/amount',name:'金额',type:'unknown',nullable:true,unique:false},
  {id:'/note',name:'备注',type:'unknown',nullable:true,unique:false},
];
const dataset={name:'订单',description:'',sourceId:'11111111-1111-4111-8111-111111111111',sourceRevision:0,mode:'copy' as const,fields:[{name:'编号',path:'/id'}],status:'active' as const};

test('quality rules accept only the strict per-type parameter shape',()=>{
  assert.deepEqual(rule(base('rule_missing1','missing',['/id'])),{id:'rule_missing1',name:'rule_missing1',type:'missing',columnIds:['/id'],severity:'error',enabled:true,params:{}});
  assert.deepEqual(rule(base('rule_unique1','unique',['/id','/note'])).params,{});
  assert.deepEqual(rule(base('rule_format1','format',['/note'],{kind:'date'})).params,{kind:'date'});
  assert.deepEqual(rule(base('rule_format2','format',['/note'],{kind:'regex',pattern:'^[A-Z]{2}\\d+$'})).params,{kind:'regex',pattern:'^[A-Z]{2}\\d+$'});
  assert.deepEqual(rule(base('rule_range1','range',['/amount'],{kind:'number',min:0,max:10})).params,{kind:'number',min:0,max:10});
  assert.deepEqual(rule(base('rule_range2','range',['/note'],{kind:'date',from:'2026-01-01',to:'2026-12-31'})).params,{kind:'date',from:'2026-01-01',to:'2026-12-31'});
  assert.deepEqual(rule(base('rule_reference1','reference',['/id'],{datasetId:'a'.repeat(64),columnIds:['id']})).params,{datasetId:'a'.repeat(64),columnIds:['id']});
  for(const value of [
    {...base('rule_bad1','missing',['/id']),extra:true},
    {...base('rule_bad2','range',['/amount'],{kind:'number'})},
    {...base('rule_bad3','range',['/amount'],{kind:'number',min:5,max:1})},
    {...base('rule_bad4','range',['/amount'],{kind:'date',from:'2026-01-02',to:'2026-01-01'})},
    {...base('rule_bad7','format',['/id','/note'],{kind:'date'})},
    {...base('rule_bad8','reference',['/id'],{datasetId:'a'.repeat(64),columnIds:[]})},
    {...base('rule_bad9','reference',['/id','/note'],{datasetId:'a'.repeat(64),columnIds:['id']})},
    {...base('rule_bad10','format',['/note'],{kind:'date',pattern:'x'})},
    {...base('rule_bad11','missing',['/id'],{kind:'number'})},
    {...base('rule_bad12','unique',['/id']),severity:'fatal'},
    {...base('rule_bad13','unknown',['/id'])},
    {...base('rule_bad14','missing',[])},
    {...base('rule_bad15','missing',['/id','/id'])},
    {...base('rule_bad16','missing',['/id']),name:' 首尾空白 '},
    {...base('rule_bad17','missing',['/id']),id:'rule_BAD'},
  ])assert.throws(()=>validateQualityRulesShape([value]),code('INVALID_DATA_DATASET_INPUT'),JSON.stringify(value));
  assert.throws(()=>validateQualityRulesShape([base('rule_bad5','format',['/note'],{kind:'regex',pattern:'(a+)+$'})]),code('QUALITY_RULE_REGEX_UNSAFE'));
  assert.throws(()=>validateQualityRulesShape([base('rule_bad6','format',['/note'],{kind:'regex',pattern:'[a-z'})]),code('QUALITY_RULE_REGEX_UNSAFE'));
  assert.throws(()=>validateQualityRulesShape(Array.from({length:51},(_,index)=>base('rule_'+index,'missing',['/id']))),code('INVALID_DATA_DATASET_INPUT'));
  assert.throws(()=>validateQualityRulesShape([base('rule_dup1','missing',['/id']),base('rule_dup1','missing',['/note'])]),code('INVALID_DATA_DATASET_INPUT'));
});

test('column existence, range type compatibility and policy are checked against the structure',()=>{
  validateQualityColumns([rule(base('rule_ok01','missing',['/id']))],columns);
  assert.throws(()=>validateQualityColumns([rule(base('rule_bad1','missing',['/missing']))],columns),code('QUALITY_RULE_COLUMN_UNKNOWN'));
  const pgColumns:DataContractColumn[]=[
    {id:'id',name:'id',type:'int4',nullable:false,unique:true},
    {id:'label',name:'label',type:'text',nullable:true,unique:false},
    {id:'created_at',name:'created_at',type:'timestamptz',nullable:true,unique:false},
  ];
  validateQualityColumns([rule(base('rule_num1','range',['id'],{kind:'number',min:0}))],pgColumns);
  validateQualityColumns([rule(base('rule_date1','range',['created_at'],{kind:'date',from:'2026-01-01'}))],pgColumns);
  assert.throws(()=>validateQualityColumns([rule(base('rule_num2','range',['label'],{kind:'number',min:0}))],pgColumns),code('QUALITY_RULE_TYPE_MISMATCH'));
  assert.throws(()=>validateQualityColumns([rule(base('rule_date2','range',['label'],{kind:'date',from:'2026-01-01'}))],pgColumns),code('QUALITY_RULE_TYPE_MISMATCH'));
  assert.equal(validateQualityPolicy(undefined),undefined);
  assert.equal(validateQualityPolicy('block'),'block');
  assert.throws(()=>validateQualityPolicy('strict'),code('INVALID_DATA_DATASET_INPUT'));
});

test('the dataset request accepts quality rules and policy and rejects unknown keys',()=>{
  const qualityRules=[base('rule_missing1','missing',['/id'])];
  assert.deepEqual(validateDatasetInput({...dataset,qualityRules}).qualityRules,qualityRules);
  assert.equal(validateDatasetInput({...dataset,qualityPolicy:'warn'}).qualityPolicy,'warn');
  assert.deepEqual(validateDatasetInput({...dataset,qualityRules:[]}).qualityRules,[]);
  for(const value of [
    {...dataset,qualityRules:'missing'},
    {...dataset,qualityRules:[base('rule_bad1','missing',['/id']),{...base('rule_bad2','missing',['/id']),extra:1}]},
    {...dataset,qualityPolicy:'strict'},
    {...dataset,qualityRules:[{...base('rule_bad3','missing',['/id']),id:'bad'}]},
  ])assert.throws(()=>validateDatasetInput(value),code('INVALID_DATA_DATASET_INPUT'),JSON.stringify(value));
});

test('missing rules locate every empty row without echoing values',()=>{
  const rules=[rule(base('rule_missing1','missing',['/note']))];
  const result=evaluateQualityRules(rules,rows([['A','1','ok'],['B','2',''],['C','3','  ']]),index,new Map());
  assert.equal(result.failed,true);
  assert.equal(result.issueCount,2);
  assert.deepEqual(result.rules[0]!.issues.map(item=>[item.row,item.columnIds]),[[2,['/note']],[3,['/note']]]);
  assert.equal(JSON.stringify(result).includes('ok'),false);
});

test('unique reports every row in a duplicate group while duplicate reports only extra occurrences',()=>{
  const data=rows([['A','1','x'],['A','1','y'],['B','2','z'],['B','2','w'],['B','2','v']]);
  const unique=evaluateQualityRules([rule(base('rule_unique1','unique',['/id','/amount']))],data,index,new Map());
  assert.equal(unique.issueCount,5);
  assert.deepEqual(unique.rules[0]!.issues.map(item=>item.row),[1,2,3,4,5]);
  const duplicate=evaluateQualityRules([rule(base('rule_duplicate1','duplicate',['/id','/amount']))],data,index,new Map());
  assert.equal(duplicate.issueCount,3);
  assert.deepEqual(duplicate.rules[0]!.issues.map(item=>item.row),[2,4,5]);
  assert.match(duplicate.rules[0]!.issues[0]!.message,/首次出现在第 1 行/);
  assert.equal(evaluateQualityRules([{...rule(base('rule_unique2','unique',['/id'])),enabled:false}],data,index,new Map()).issueCount,0);
});

test('format and range rules reject invalid values and keep warnings from failing the check',()=>{
  const data=rows([['A','10','2026-01-01'],['B','abc','2026-13-01'],['C','200','']]);
  const results=evaluateQualityRules([
    rule(base('rule_format1','format',['/note'],{kind:'date'})),
    rule(base('rule_range1','range',['/amount'],{kind:'number',min:0,max:100})),
  ],data,index,new Map());
  assert.equal(results.failed,true);
  assert.deepEqual(results.rules.map(item=>[item.ruleId,item.issueCount]),[['rule_format1',1],['rule_range1',2]]);
  assert.deepEqual(results.rules[0]!.issues.map(item=>item.row),[2]);
  assert.deepEqual(results.rules[1]!.issues.map(item=>item.row),[2,3]);

  const warning=rule({...base('rule_format2','format',['/id'],{kind:'regex',pattern:'^[A-C]$'}),severity:'warning'});
  const warned=evaluateQualityRules([warning],rows([['D','1','']]),index,new Map());
  assert.equal(warned.rules[0]!.status,'warning');
  assert.equal(warned.failed,false);
  assert.equal(warned.issueCount,1);
});

test('reference rules check paired values against a readable target set and skip empty source cells',()=>{
  const targetRows=rows([['A'],['B']]);
  const target=qualityReferenceValues(targetRows,[0]);
  const data=rows([['A','1',''],['C','2',''],['','3','x']]);
  const results=evaluateQualityRules([rule(base('rule_reference1','reference',['/id'],{datasetId:'a'.repeat(64),columnIds:['id']}))],data,index,new Map([['rule_reference1',{values:target}]]));
  assert.deepEqual(results.rules[0]!.issues.map(item=>item.row),[2]);
  assert.throws(()=>evaluateQualityRules([rule(base('rule_reference2','reference',['/id'],{datasetId:'a'.repeat(64),columnIds:['id']}))],data,index,new Map()),code('QUALITY_REFERENCE_UNAVAILABLE'));
  const missing=rule(base('rule_reference3','reference',['/id'],{datasetId:'a'.repeat(64),columnIds:['id']}));
  assert.throws(()=>evaluateQualityRules([missing],rows([['A']]),new Map([['/other',0]]),new Map()),code('QUALITY_RUN_STRUCTURE_MISMATCH'));
});

test('issue storage is truncated honestly while issueCount stays exact',()=>{
  const data=rows(Array.from({length:QUALITY_ISSUE_LIMIT+50},()=>['','1','']));
  const result=evaluateQualityRules([rule(base('rule_missing1','missing',['/id']))],data,index,new Map());
  assert.equal(result.issueCount,QUALITY_ISSUE_LIMIT+50);
  assert.equal(result.rules[0]!.issues.length,QUALITY_ISSUE_LIMIT);
  assert.equal(result.truncated,true);
  assert.equal(result.rules[0]!.issueCount,QUALITY_ISSUE_LIMIT+50);
});

test('recheck differences count resolved, remaining and new issues by rule, row and column',()=>{
  const first=evaluateQualityRules([rule(base('rule_missing1','missing',['/note']))],rows([['A','1',''],['B','2',''],['C','3','x']]),index,new Map());
  const check:DataQualityCheck={status:'failed',evaluatedAt:'2026-11-05T00:00:00.000Z',runId:'22222222-2222-4222-8222-222222222222',scope:'all-committed-rows',rowCount:3,structureVersion:1,ruleVersion:'a'.repeat(64),ruleCount:1,issueCount:2,truncated:false,rules:first.rules};
  const second=evaluateQualityRules([rule(base('rule_missing1','missing',['/note']))],rows([['A','1',''],['B','2','x'],['C','3','x']]),index,new Map());
  assert.deepEqual(compareQualityChecks(check,second),{resolved:1,remains:1,new:0,partial:false});
  const third=evaluateQualityRules([rule(base('rule_missing1','missing',['/note']))],rows([['A','1',''],['B','2','y'],['C','3','']]),index,new Map());
  assert.deepEqual(compareQualityChecks(check,third),{resolved:1,remains:1,new:1,partial:false});
  assert.equal(compareQualityChecks(undefined,second),undefined);
});

test('the summary is stale when rules or structure change and exposes no issues',()=>{
  const rules=[rule(base('rule_missing1','missing',['/note']))],evaluated=evaluateQualityRules(rules,rows([['A','1','']]),index,new Map());
  const check:DataQualityCheck={status:'failed',evaluatedAt:'2026-11-05T00:00:00.000Z',runId:'22222222-2222-4222-8222-222222222222',scope:'all-committed-rows',rowCount:1,structureVersion:2,ruleVersion:qualityRulesVersion(rules),ruleCount:1,issueCount:1,truncated:false,rules:evaluated.rules};
  assert.deepEqual(summarizeQualityCheck(check,rules,2),{status:'failed',evaluatedAt:check.evaluatedAt,runId:check.runId,structureVersion:2,ruleVersion:check.ruleVersion,ruleCount:1,issueCount:1,truncated:false,failedRules:1,stale:false});
  assert.equal(summarizeQualityCheck(check,rules,3)!.stale,true);
  assert.equal(summarizeQualityCheck(check,enabledQualityRules(rules).map(item=>({...item,enabled:false})),2)!.stale,true);
  assert.equal(summarizeQualityCheck(undefined,rules,2),undefined);
  assert.equal(JSON.stringify(summarizeQualityCheck(check,rules,2)).includes('issues'),false);
});
