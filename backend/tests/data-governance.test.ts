import {test} from 'node:test';
import assert from 'node:assert/strict';
import {sourceCoverage,datasetFreshness} from '../src/data/governance.ts';

const model={working:{
  objects:[
    {id:'partner',name:'业务伙伴',properties:[{id:'name',name:'名称',origin:'source',required:true},{id:'status',name:'状态',origin:'source',required:false},{id:'local',name:'本地字段',origin:'platform',required:true}]},
    {id:'order',name:'订单',properties:[{id:'amount',name:'金额',origin:'source',required:true}]},
  ],
  bindings:[{objectId:'partner',mappings:[{propertyId:'name'}]}],
  valueRules:[{objectId:'partner',propertyId:'status',authoritativeSourceId:'source-a'},{objectId:'order',propertyId:'amount'}],
}};

test('source coverage reports external properties with no binding or authoritative value rule',()=>{
  const report=sourceCoverage(model);
  assert.deepEqual(report.summary,{objects:2,externalProperties:3,covered:2,uncovered:1});
  assert.deepEqual(report.items,[{objectId:'order',objectName:'订单',propertyId:'amount',propertyName:'金额',required:true,coveredBy:null}]);
  assert.equal(sourceCoverage({working:{objects:[],bindings:[],valueRules:[]}}).summary.uncovered,0);
});

test('freshness marks missing, old and recent datasets against the threshold',()=>{
  const now=new Date('2026-11-02T12:00:00.000Z');
  const report=datasetFreshness([
    {id:'fresh',name:'新数据',lastSuccessAt:'2026-11-02T11:00:00.000Z'},
    {id:'old',name:'旧数据',lastSuccessAt:'2026-10-30T11:00:00.000Z'},
    {id:'never',name:'从未成功',lastSuccessAt:null},
  ],now,24);
  assert.deepEqual(report.items.map(item=>[item.id,item.ageHours,item.stale]),[['fresh',1,false],['old',73,true],['never',null,true]]);
  assert.equal(report.stale,2);assert.equal(report.staleAfterHours,24);
});
