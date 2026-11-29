import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpKnowledgeService} from '../src/services/http-knowledge-service.ts';
import {activeOntologyVersions,bindingFromKey,bindingKey,loadOntologyVersions,parseOntologyVersions,publishedOntologyVersions} from '../src/features/ai/employees/ontology-binding.ts';
import {loadDataCenterSources,parseAssetSources,parseDatasetSources,sourceKey,sourceKindLabel} from '../src/features/ai/data-center-sources.ts';
import {emptyEmployeeConfig,parseEmployeeConfig} from '../src/contracts/employee-config.ts';

const digest='a'.repeat(64),datasetId='b'.repeat(64),assetId=datasetId+'.t.'+Buffer.from('采购台账').toString('base64url');
const page=(items,extra={})=>Response.json(pageBody(items,extra)),pageBody=(items,extra={})=>({items,pagination:{page:1,pageSize:100,total:items.length,totalPages:1},...extra});

test('employee config keeps legacy drafts readable and validates an explicit published binding',()=>{
 const legacy={description:'',role:'',responsibilities:[],instructions:'',useCases:[],boundaries:[],inputRequirements:'',outputRequirements:'',provider:{mode:'initiator-default'},skills:[],allowedTools:[]};
 assert.deepEqual(parseEmployeeConfig(legacy),{...emptyEmployeeConfig()});
 assert.deepEqual(parseEmployeeConfig({...legacy,ontology:{modelId:'local-ontology',version:'23.1'}}).ontology,{modelId:'local-ontology',version:'23.1'});
 for(const ontology of [{modelId:'bad id',version:'23.1'},{modelId:'local-ontology',version:''},{modelId:'local-ontology',version:'https://x'},{modelId:'local-ontology',version:'23.1',digest}])assert.equal(parseEmployeeConfig({...legacy,ontology}),null);
});

test('ontology directory offers every published version while labeling the active one',async()=>{
 const items=parseOntologyVersions({items:[
  {modelId:'local-ontology',version:'23.1',digest,revision:6,status:'published',active:true,workspaceActive:true},
  {modelId:'local-ontology',version:'23.0',digest,revision:5,status:'published',active:false,workspaceActive:false},
  {modelId:'local-ontology',version:'24.0',digest,revision:1,status:'draft',active:false,workspaceActive:false},
  {modelId:'bad id',version:'1',digest,revision:1,status:'published',active:true},
 ]});
 assert.deepEqual(publishedOntologyVersions(items).map(item=>bindingKey(item)),['local-ontology@23.1','local-ontology@23.0']);
 assert.deepEqual(activeOntologyVersions(items).map(item=>bindingKey(item)),['local-ontology@23.1']);
 assert.deepEqual(bindingFromKey('local-ontology@23.1'),{modelId:'local-ontology',version:'23.1'});
 assert.equal(bindingFromKey('local-ontology'),null);
 const calls=[];
 await loadOntologyVersions(async url=>{calls.push(url);return page([{modelId:'local-ontology',version:'23.1',digest,revision:6,status:'published',active:true,workspaceActive:true}]);},undefined,'/metaontoos-platform/ontology-kernel-api');
 assert.deepEqual(calls,['/metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=50']);
 await assert.rejects(loadOntologyVersions(async()=>new Response('{}',{status:503}),undefined,'/x'),/本体版本目录读取失败（HTTP 503）/);
});

test('knowledge sources are read from the Data Center catalogue and malformed or disabled rows are dropped',async()=>{
 assert.deepEqual(parseAssetSources(pageBody([{id:assetId,kind:'table',sheet:'采购台账',name:'采购台账',status:'active'},{id:datasetId,kind:'table',sheet:'采购台账',name:'not an asset'},{id:datasetId+'.t.x',kind:'table',sheet:'x',name:'disabled',status:'disabled'}])),[{kind:'asset',id:assetId,label:'采购台账',detail:'资产 · 采购台账'}]);
 assert.deepEqual(parseDatasetSources(pageBody([{id:datasetId,name:'采购数据集',revision:3,status:'active'},{id:'short',name:'非法'},{id:'c'.repeat(64),name:'停用',revision:1,status:'disabled'}])),[{kind:'dataset',id:datasetId,label:'采购数据集',detail:'数据集 · 修订 3'}]);
 const calls=[];
 const sources=await loadDataCenterSources(async url=>{calls.push(url);return url.includes('/assets')?page([{id:assetId,kind:'table',sheet:'采购台账',name:'采购台账',status:'active'}]):page([{id:datasetId,name:'采购数据集',revision:3,status:'active'}]);},undefined,'/metaontoos-platform/data-api');
 assert.deepEqual(calls,['/metaontoos-platform/data-api/assets?page=1&pageSize=50','/metaontoos-platform/data-api/integration/datasets']);
 assert.deepEqual(sources.map(sourceKey),['asset:'+assetId,'dataset:'+datasetId]);
 assert.equal(sourceKindLabel(sources[0].kind),'资产');assert.equal(sourceKindLabel(sources[1].kind),'数据集');
 await assert.rejects(loadDataCenterSources(async()=>new Response('{}',{status:403}),undefined,'/x'),/数据中心来源读取失败（HTTP 403）/);
});

test('knowledge substring search accepts display line breaks but rejects other control characters',async()=>{
 const service=createHttpKnowledgeService({baseUrl:'/metaontoos-platform/knowledge-api',fetch:async()=>Response.json({items:[{documentId:'doc-1',chunkId:'chunk-1',title:'设备台账',text:'设备台账\n第一行\t第二行',hidden:false}],hiddenFields:[]})});
 const result=await service.search('设备');
 assert.equal(result.items.length,1);
 assert.match(result.items[0].text,/设备台账\n第一行\t第二行/);
 const broken=createHttpKnowledgeService({fetch:async()=>Response.json({items:[{documentId:'doc-1',chunkId:'chunk-1',title:'设备台账',text:'bad\u0000text',hidden:false}],hiddenFields:[]})});
 await assert.rejects(broken.search('设备'),/检索结果无效/);
});

test('knowledge ingest submits the mandatory Data Center source reference and parses provenance back',async()=>{
 const requests=[];
 const service=createHttpKnowledgeService({baseUrl:'/metaontoos-platform/knowledge-api',fetch:async(url,init)=>{requests.push({url,body:JSON.parse(init.body)});return Response.json({reused:false,document:{id:'doc-1',title:'采购制度',sourceKind:'dataset',sourceRef:'采购数据集',sourceId:datasetId,sourceDigest:digest,contentHash:digest,chunkCount:1,createdAt:'2026-11-27T00:00:00.000Z'}});}});
 const result=await service.ingest({title:'采购制度',content:'采购审批流程。',source:{kind:'dataset',id:datasetId}});
 assert.deepEqual(requests,[{url:'/metaontoos-platform/knowledge-api/documents',body:{title:'采购制度',content:'采购审批流程。',source:{kind:'dataset',id:datasetId}}}]);
 assert.equal(result.document.sourceKind,'dataset');assert.equal(result.document.sourceId,datasetId);assert.equal(result.document.sourceDigest,digest);
 const missing=createHttpKnowledgeService({fetch:async()=>Response.json({id:'doc-2',title:'x',sourceKind:'manual',sourceRef:'x',sourceId:null,sourceDigest:null,contentHash:null,chunkCount:1,createdAt:'2026-11-27T00:00:00.000Z',reused:false})});
 await assert.rejects(missing.ingest({title:'x',content:'y',source:{kind:'asset',id:assetId}}),/入库结果无效/);
});
