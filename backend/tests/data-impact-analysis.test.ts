import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildImpactAnalysis,impactRequest,impactRunScope,impactServiceRequest,type ImpactBuildInput,type ImpactRunInput,type ImpactServiceInput} from '../src/data/impact-analysis.ts';
import type {ModelDefinition} from '../src/ontology-kernel/contracts.ts';

const digest='a'.repeat(64),sheet='设备台账',assetId=digest+'.t.'+Buffer.from(sheet,'utf8').toString('base64url');
const asset={id:assetId,datasetId:digest,kind:'table' as const,sheet,name:'设备',sourceName:'设备台账.xlsx'};
const dataset={id:digest,name:'设备',mode:'copy' as const,sourceKind:'file' as const};
const modelRef={modelId:'m-device',version:'1.0.0',digest:'b'.repeat(64)};
const definition:ModelDefinition={
 modelId:modelRef.modelId,version:modelRef.version,
 objectTypes:[
  {id:'t_device',name:'设备',properties:[{id:'p_code',kind:'string',required:true,name:'设备编码'},{id:'p_name',kind:'string',required:false,name:'设备名称'}]},
  {id:'t_site',name:'位置',properties:[{id:'p_site',kind:'string',required:false,name:'位置'}]},
 ],
 relationTypes:[{id:'r_device_site',name:'位于',roles:[{id:'from',objectTypeIds:['t_device'],min:1,max:1},{id:'to',objectTypeIds:['t_site'],min:0,max:1}]}],
 sections:{source:{working:{
  actions:[{id:'a_update',objectId:'t_device',name:'更新设备'}],
  flows:[{id:'f_update',objectId:'t_device',name:'设备更新流程',steps:[{id:'s1',kind:'action',actionId:'a_update'}]}],
 }}},
};
const run:ImpactRunInput={
 id:'11111111-1111-4111-8111-111111111111',status:'committed',updatedAt:'2026-11-05T01:00:00.000Z',
 plan:{datasetId:digest,sourceRunId:'22222222-2222-4222-8222-222222222222',model:modelRef,typeId:'t_device',identityColumnId:'column-1',fields:[{columnId:'column-2',propertyId:'p_code'},{columnId:'column-5',propertyId:'p_name'}],relations:[{relationId:'r_device_site',targetTypeId:'t_site'}],assetId,assetRevision:3},
 sourceColumns:[{id:'column-1',name:'设备ID'},{id:'column-2',name:'设备编码'},{id:'column-5',name:'设备名称'}],columnSource:'asset-worksheet',
};
const input=(overrides:Partial<ImpactBuildInput>={}):ImpactBuildInput=>({asset,dataset,runs:[run],models:[{...modelRef,published:true,definition}],publishedModels:[{...modelRef,published:true,definition}],otherRuns:[{id:'33333333-3333-4333-8333-333333333333',typeId:'t_device',model:{modelId:modelRef.modelId,version:modelRef.version}}],...overrides});

test('a real mapping link resolves columns to properties and lists application, semantic and mapping consumers',()=>{
 const report=buildImpactAnalysis(input()),mapping=report.mappings[0]!;
 assert.deepEqual(mapping.columns,[
  {columnId:'column-2',columnName:'设备编码',propertyId:'p_code',propertyName:'设备编码'},
  {columnId:'column-5',columnName:'设备名称',propertyId:'p_name',propertyName:'设备名称'},
 ]);
 assert.deepEqual(report.objects,[{typeId:'t_device',objectTypeName:'设备',properties:[{propertyId:'p_code',propertyName:'设备编码',kind:'string'},{propertyId:'p_name',propertyName:'设备名称',kind:'string'}]}]);
 assert.deepEqual(report.relations,[{typeId:'r_device_site',name:'位于',roles:[{roleId:'from',objectTypeIds:['t_device']},{roleId:'to',objectTypeIds:['t_site']}],source:'mapping'}]);
 assert.deepEqual(report.models,[{modelId:modelRef.modelId,version:modelRef.version,published:true}]);
 assert.deepEqual([...new Set(report.consumers.map(consumer=>consumer.kind))].sort(),['application-action','application-flow','mapping','semantic-query']);
 assert.equal(report.consumers.filter(consumer=>consumer.kind==='semantic-query').length,2);
 assert.match(report.consumers.find(consumer=>consumer.kind==='application-action')!.evidence,/a_update/);
 assert.match(report.consumers.find(consumer=>consumer.kind==='semantic-query')!.evidence,/semantic\/objects/);
 assert.deepEqual(report.warnings,[]);
});

test('missing column evidence becomes an explicit warning instead of a fabricated name',()=>{
 const partial=buildImpactAnalysis(input({runs:[{...run,sourceColumns:[{id:'column-2',name:'设备编码'}]}]}));
 assert.equal(partial.mappings[0]!.columns[1]!.columnName,'');
 assert.ok(partial.warnings.some(warning=>warning.startsWith('COLUMN_NAME_UNAVAILABLE')&&warning.includes('column-5')));
 const absent=buildImpactAnalysis(input({runs:[{...run,sourceColumns:[],columnSource:'missing'}]}));
 assert.ok(absent.warnings.some(warning=>warning.startsWith('SOURCE_COLUMNS_UNAVAILABLE')));
 assert.deepEqual(absent.mappings[0]!.columns.map(column=>column.columnName),['','']);
});

test('a stale file revision and a dataset-current fallback are reported, and hidden columns keep their names out of the result',()=>{
 const report=buildImpactAnalysis(input({runs:[{...run,revisionMismatch:true,columnSource:'dataset-current'}],hiddenFields:['column-5']}));
 assert.ok(report.warnings.some(warning=>warning.startsWith('ASSET_REVISION_CHANGED')));
 assert.ok(report.warnings.some(warning=>warning.startsWith('SOURCE_COLUMNS_FALLBACK')));
 assert.equal(report.mappings[0]!.columns[1]!.columnName,'');
 assert.ok(report.warnings.some(warning=>warning.startsWith('HIDDEN_COLUMNS')));
});

test('unrelated assets, other datasets and model filters are outside the analyzed scope',()=>{
 const otherAsset={...asset,id:digest+'.t.'+Buffer.from('另一张','utf8').toString('base64url')};
 assert.equal(impactRunScope(run.plan,asset),true);
 assert.equal(impactRunScope(run.plan,otherAsset),false);
 assert.equal(impactRunScope({...run.plan,assetId:undefined,datasetId:'c'.repeat(64)},asset),false);
 assert.equal(impactRunScope({...run.plan,assetId:undefined,datasetId:digest},asset),true);
 assert.equal(impactRunScope(run.plan,asset,{modelId:'m-other'}),false);
 assert.equal(impactRunScope(run.plan,asset,{modelId:modelRef.modelId,version:'2.0.0'}),false);
});

test('an unavailable kernel is an explicit warning and does not turn missing names into facts',()=>{
 const report=buildImpactAnalysis(input({models:[{...modelRef,published:false}],publishedModels:[],otherRuns:[],modelLookup:'unavailable',publishedLookup:'unavailable'}));
 assert.ok(report.warnings.some(warning=>warning.startsWith('KERNEL_UNAVAILABLE')));
 assert.ok(report.warnings.some(warning=>warning.startsWith('APPLICATION_SCAN_UNAVAILABLE')));
 assert.equal(report.warnings.some(warning=>warning.startsWith('PROPERTY_NOT_FOUND')),false);
 assert.deepEqual(report.objects[0]!.properties.map(property=>property.propertyName),['p_code','p_name']);
 assert.deepEqual(report.models,[{modelId:modelRef.modelId,version:modelRef.version,published:false}]);
 assert.deepEqual(report.consumers,[]);
});

test('published data services are consumers only when their exact source matches the analyzed asset, dataset or semantic type',()=>{
 const services:ImpactServiceInput[]=[
  {id:'svc-asset',name:'资产服务',status:'published',definition:{source:{kind:'asset',id:asset.id}}},
  {id:'svc-dataset',name:'数据集服务',status:'published',definition:{source:{kind:'dataset',id:dataset.id}}},
  {id:'svc-semantic',name:'语义服务',status:'published',definition:{source:{kind:'semantic',id:modelRef.modelId,modelVersion:modelRef.version,typeId:'t_device'}}},
  {id:'svc-other-asset',name:'不相关资产',status:'published',definition:{source:{kind:'asset',id:'other-asset'}}},
  {id:'svc-other-type',name:'不相关类型',status:'published',definition:{source:{kind:'semantic',id:modelRef.modelId,modelVersion:modelRef.version,typeId:'t_site'}}},
  {id:'svc-draft',name:'草稿服务',status:'draft',definition:{source:{kind:'asset',id:asset.id}}},
 ];
 const report=buildImpactAnalysis(input({services}));
 const matched=report.consumers.filter(consumer=>consumer.kind==='data-service');
 assert.deepEqual(matched.map(consumer=>consumer.id),['svc-asset','svc-dataset','svc-semantic']);
 assert.match(matched[0]!.evidence,/直接读取资产/);
 assert.match(matched[2]!.evidence,/m-device@1\.0\.0/);
 assert.equal(matched.some(consumer=>consumer.id==='svc-other-type'),false);
 assert.equal(matched.some(consumer=>consumer.id==='svc-draft'),false);
});

test('route and service envelopes accept an asset or dataset and reject ambiguous or extra filters',()=>{
 assert.deepEqual(impactRequest(assetId,{}),{assetId});
 assert.deepEqual(impactRequest(digest,{modelId:'m-device',version:'1.0.0'}),{datasetId:digest,modelId:'m-device',version:'1.0.0'});
 assert.deepEqual(impactServiceRequest({assetId}),{assetId});
 assert.throws(()=>impactRequest(assetId,{unknown:'x'}),{code:'INVALID_DATA_REQUEST'});
 assert.throws(()=>impactRequest(assetId,{version:'1.0.0'}),{code:'INVALID_DATA_REQUEST'});
 assert.throws(()=>impactRequest('not-an-asset',{}),{code:'INVALID_DATA_REQUEST'});
 assert.throws(()=>impactServiceRequest({}),{code:'INVALID_DATA_REQUEST'});
 assert.throws(()=>impactServiceRequest({assetId,datasetId:digest}),{code:'INVALID_DATA_REQUEST'});
});
