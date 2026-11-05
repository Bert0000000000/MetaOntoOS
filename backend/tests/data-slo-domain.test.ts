import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DomainError} from '../src/ontology/domain.ts';
import {validateDatasetInput} from '../src/data/http-domain.ts';
import {sloConfigVersion,validateSloConfig} from '../src/data/dataset-slo.ts';
import type {DataSloConfig} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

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
