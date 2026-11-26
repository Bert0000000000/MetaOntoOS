import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {DataColumnarColumn,DataServiceDefinition} from '../../frontend/packages/workbench/src/contracts/data.ts';
import {
  SERVICE_QUOTA_WINDOW_MINUTES,dataServiceConsumerRegisterInput,dataServiceCreateInput,dataServiceDefinitionDigest,
  dataServiceInvocationKey,dataServiceInvocationQuery,dataServiceInvokeInput,dataServiceRevision,dataServiceUpdateInput,
  filterServiceRows,parseDataServiceDefinition,quotaAvailable,quotaWindowStart,resolveServiceFilters,selectServiceColumns,selectVisibleServiceColumns,serviceContractColumns,
} from '../src/data/service.ts';

const assetId='a'.repeat(64)+'.t.b3JkZXJz';
const metricId='11111111-1111-4111-8111-111111111111';
const base:DataServiceDefinition={source:{kind:'asset',id:assetId},columns:['column-1','column-2'],filters:[{columnId:'column-2',op:'gt',value:'10'}],maxRows:100,description:'订单只读契约'};
const columns:DataColumnarColumn[]=[{id:'column-1',name:'客户',type:'string'},{id:'column-2',name:'金额',type:'number'}];

test('service definitions reject unknown keys, bad sources, duplicates and unbounded rows',()=>{
  assert.deepEqual(parseDataServiceDefinition(base),base);
  assert.throws(()=>parseDataServiceDefinition({...base,extra:true}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>parseDataServiceDefinition({...base,columns:[]}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>parseDataServiceDefinition({...base,columns:['column-1','column-1']}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>parseDataServiceDefinition({...base,maxRows:0}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>parseDataServiceDefinition({...base,maxRows:1001}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>parseDataServiceDefinition({...base,description:'x'.repeat(501)}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>parseDataServiceDefinition({...base,source:{kind:'asset',id:metricId}}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>parseDataServiceDefinition({...base,source:{kind:'asset',id:assetId,version:1}}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>parseDataServiceDefinition({...base,source:{kind:'metric',id:'not-a-uuid'}}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.deepEqual(
    parseDataServiceDefinition({...base,source:{kind:'metric',id:metricId,version:2}}).source,
    {kind:'metric',id:metricId,version:2},
  );
  assert.deepEqual(parseDataServiceDefinition({...base,source:{kind:'semantic',id:'local-ontology',modelVersion:'23.1',typeId:'partner'},columns:['objectId','name']}).source,{kind:'semantic',id:'local-ontology',modelVersion:'23.1',typeId:'partner'});
  assert.throws(()=>parseDataServiceDefinition({...base,source:{kind:'semantic',id:'local-ontology',modelVersion:'23.1',typeId:'partner',version:1}}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>parseDataServiceDefinition({...base,source:{kind:'semantic',id:'local-ontology',modelVersion:'23.1',typeId:'partner',version:null}}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>parseDataServiceDefinition({...base,source:{kind:'asset',id:assetId,typeId:'partner'}}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>parseDataServiceDefinition({...base,source:{kind:'semantic',id:'local-ontology',typeId:'partner'}}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.deepEqual(parseDataServiceDefinition({...base,source:{kind:'semantic',id:'local-ontology',modelVersion:'23.1',typeId:'partner'},columns:['name']}).columns,['name']);
  assert.equal(parseDataServiceDefinition({...base,filters:undefined}).filters?.length??0,0);
});

test('create/update, consumer and invocation inputs are bounded and reject unknown keys',()=>{
  assert.deepEqual(dataServiceCreateInput({name:'  订单服务  ',definition:base}),{name:'订单服务',definition:base});
  assert.throws(()=>dataServiceCreateInput({name:' ',definition:base}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>dataServiceCreateInput({name:'订单服务',definition:base,extra:1}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.deepEqual(dataServiceUpdateInput({revision:2,name:'新名称'}),{revision:2,name:'新名称'});
  assert.throws(()=>dataServiceUpdateInput({revision:0,name:'x'}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>dataServiceUpdateInput({revision:2}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.deepEqual(dataServiceConsumerRegisterInput({}),{});
  assert.deepEqual(dataServiceConsumerRegisterInput({consumerId:'team-a@example.test',label:'分析组',quotaPerHour:0}),{consumerId:'team-a@example.test',label:'分析组',quotaPerHour:0});
  assert.throws(()=>dataServiceConsumerRegisterInput({consumerId:'../escape'}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>dataServiceConsumerRegisterInput({quotaPerHour:-1}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.deepEqual(dataServiceInvokeInput({requestId:'req-1',consumerId:'team-a',limit:5}),{requestId:'req-1',consumerId:'team-a',limit:5});
  assert.throws(()=>dataServiceInvokeInput({requestId:'req-1',limit:1001}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>dataServiceInvokeInput({requestId:'req-1',filters:[{columnId:'column-1',op:'drop-table',value:'x'}]}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>dataServiceInvokeInput({requestId:'req-1',workspaceId:'other'}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.deepEqual(dataServiceInvocationQuery({page:'2',pageSize:'50',status:'succeeded'}),{page:2,pageSize:50,status:'succeeded'});
  assert.throws(()=>dataServiceInvocationQuery({pageSize:101}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>dataServiceInvocationQuery({from:'2026-11-05T02:00:00.000Z',to:'2026-11-05T01:00:00.000Z'}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>dataServiceInvocationQuery({status:'pending'}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.equal(dataServiceRevision('12'),12);
  assert.throws(()=>dataServiceRevision('0'),{status:422,code:'INVALID_DATA_REQUEST'});
});

test('definition digest is canonical and filters resolve only against readable columns',()=>{
  const reordered:DataServiceDefinition={maxRows:100,description:'订单只读契约',filters:[{value:'10',op:'gt',columnId:'column-2'}],columns:['column-1','column-2'],source:{id:assetId,kind:'asset'}};
  assert.equal(dataServiceDefinitionDigest(base),dataServiceDefinitionDigest(reordered));
  assert.match(dataServiceDefinitionDigest(base),/^[a-f0-9]{64}$/);
  assert.notEqual(dataServiceDefinitionDigest({...base,columns:['column-2','column-1']}),dataServiceDefinitionDigest(base));

  const resolved=resolveServiceFilters(base.filters!,columns);
  assert.equal(resolved.length,1);
  const rows=[['A','5'],['A','11'],['B','20']];
  assert.deepEqual(filterServiceRows(rows,resolved),[['A','11'],['B','20']]);
  assert.throws(()=>resolveServiceFilters([{columnId:'column-9',op:'eq',value:'x'}],columns),{status:422,code:'SERVICE_UNKNOWN_COLUMN'});
  assert.throws(()=>resolveServiceFilters([{columnId:'column-1',op:'gt',value:'x'}],columns),{status:422,code:'SERVICE_TYPE_MISMATCH'});
  assert.throws(()=>resolveServiceFilters([{columnId:'column-2',op:'contains',value:'x'}],columns),{status:422,code:'SERVICE_TYPE_MISMATCH'});
});

test('selected columns keep contract order and enforce the row cap',()=>{
  const selected=selectServiceColumns(columns,[['A','5'],['B','20'],['C','30']],['column-2'],2);
  assert.deepEqual(selected.columns,[{id:'column-2',name:'金额',type:'number'}]);
  assert.deepEqual(selected.rows,[{row:1,values:['5']},{row:2,values:['20']}]);
  assert.equal(selected.rowCount,2);
  const second=selectServiceColumns(columns,[['A','5'],['B','20'],['C','30']],['column-2'],2,2);
  assert.deepEqual(second.rows,[{row:3,values:['30']}]);
  assert.equal(second.total,3);
  assert.equal(second.rowCount,1);
  assert.throws(()=>selectServiceColumns(columns,[],['column-9'],10),{status:422,code:'SERVICE_UNKNOWN_COLUMN'});
});

test('field masks remove selected columns before projection without inventing an unknown-column error',()=>{
  const visible=selectVisibleServiceColumns([columns[0]!],['column-1','column-2']);
  assert.deepEqual(visible,['column-1']);
  const page=selectServiceColumns([columns[0]!],[['A']],visible,10);
  assert.deepEqual(page.columns,[{id:'column-1',name:'客户',type:'string'}]);
  assert.deepEqual(page.rows,[{row:1,values:['A']}]);
  assert.deepEqual(selectVisibleServiceColumns([],['column-1']),[]);
});

test('only visible output columns can be used as filters',()=>{
  const source=[...columns,{id:'column-3',name:'备注',type:'string' as const} as DataColumnarColumn];
  const contract=serviceContractColumns(source,['column-1'],[]);
  assert.deepEqual(contract.map(column=>column.id),['column-1']);
  assert.throws(()=>resolveServiceFilters([{columnId:'column-3',op:'eq',value:'x'}],contract),{status:422,code:'SERVICE_UNKNOWN_COLUMN'});
  assert.deepEqual(serviceContractColumns(source,['column-1','column-3'],['column-3']).map(column=>column.id),['column-1']);
});

test('invocation pagination is bounded and cannot mix limit with page or pageSize',()=>{
  assert.deepEqual(dataServiceInvokeInput({requestId:'page-1',page:2,pageSize:10}),{requestId:'page-1',page:2,pageSize:10});
  assert.throws(()=>dataServiceInvokeInput({requestId:'page-1',page:0,pageSize:10}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>dataServiceInvokeInput({requestId:'page-1',page:1,pageSize:1001}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>dataServiceInvokeInput({requestId:'page-1',limit:10,pageSize:10}),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>dataServiceInvokeInput({requestId:'page-1',limit:10,page:2}),{status:422,code:'INVALID_DATA_SERVICE'});
});

test('quota semantics: zero is unlimited, positive values are an inclusive cap',()=>{
  assert.equal(SERVICE_QUOTA_WINDOW_MINUTES,60);
  assert.equal(quotaWindowStart(new Date('2026-11-05T12:00:00.000Z')).toISOString(),'2026-11-05T11:00:00.000Z');
  assert.equal(quotaAvailable(0,999_999),true);
  assert.equal(quotaAvailable(10,9),true);
  assert.equal(quotaAvailable(10,10),false);
  assert.equal(quotaAvailable(10,11),false);
  assert.equal(quotaAvailable(-1,0),false);
  assert.equal(quotaAvailable(10,-1),false);
});

test('invocation idempotency keys are stable per service, consumer and request',()=>{
  const first=dataServiceInvocationKey(metricId,'consumer-a','req-1');
  assert.equal(first,dataServiceInvocationKey(metricId,'consumer-a','req-1'));
  assert.notEqual(first,dataServiceInvocationKey(metricId,'consumer-b','req-1'));
  assert.notEqual(first,dataServiceInvocationKey(metricId,'consumer-a','req-2'));
  assert.throws(()=>dataServiceInvocationKey('not-a-uuid','consumer-a','req-1'),{status:422,code:'INVALID_DATA_REQUEST'});
  assert.throws(()=>dataServiceInvocationKey(metricId,'../escape','req-1'),{status:422,code:'INVALID_DATA_SERVICE'});
  assert.throws(()=>dataServiceInvocationKey(metricId,'consumer-a',''),{status:422,code:'INVALID_DATA_SERVICE'});
});
