import {test} from 'node:test';
import assert from 'node:assert/strict';
import {
  SEMANTIC_SCAN_LIMIT,SERVICE_LIMITS,isSemanticObject,projectSemanticPageRows,resolveServiceFilters,servicePagePagination,
  semanticServicePage,semanticServiceWindow,type ResolvedServiceFilter,
} from '../src/data/service.ts';
import type {DataColumnarColumn} from '../../frontend/packages/workbench/src/contracts/data.ts';
import type {SemanticObject,SemanticRelation} from '../../frontend/packages/workbench/src/contracts/semantic-data.ts';

const columns:DataColumnarColumn[]=[
  {id:'objectId',name:'编号',type:'string'},
  {id:'name',name:'名称',type:'string'},
  {id:'amount',name:'金额',type:'number'},
];
/** Scanned semantic prefix: every row has a distinct object id and a numeric amount. */
const rows=(count:number):string[][]=>Array.from({length:count},(_value,index)=>[`obj-${index+1}`,'同名',String(index+1)]);
const eq=(columnId:string,value:string):ResolvedServiceFilter=>resolveServiceFilters([{columnId,op:'eq',value}],columns)[0]!;

test('the semantic scan limit stays the data-service row cap it replaces',()=>{
  assert.equal(SEMANTIC_SCAN_LIMIT,1000);
  assert.equal(SERVICE_LIMITS.maxRows,1000);
});

test('an unfiltered prefix page reports the real total and the full totalPages',()=>{
  const page=semanticServicePage({columns,rows:rows(1000),total:1500,filters:[],selected:['objectId','name'],limit:1000,offset:0});
  assert.equal(page.total,1500);
  assert.equal(page.complete,true);
  assert.equal(page.scanned,1000);
  assert.equal(page.rowCount,1000);
  assert.deepEqual(page.rows[0],{row:1,values:['obj-1','同名']});
  assert.deepEqual(page.rows[999],{row:1000,values:['obj-1000','同名']});
  assert.deepEqual(page.columns.map(column=>column.id),['objectId','name']);
  const first=servicePagePagination(1,1000,page);
  assert.equal(first.kind,'ok');
  if(first.kind==='ok'){
    assert.equal(first.pagination.total,1500);
    assert.equal(first.pagination.totalPages,2);
    assert.equal(first.pagination.complete,true);
    assert.equal(first.pagination.truncated,undefined);
  }
  // The old runner refused any page whose window crossed row 1000; page 2 is now a valid window.
  assert.equal(servicePagePagination(2,1000,page).kind,'ok');
});

test('unfiltered windows past the prefix are read through the pinned page API',()=>{
  assert.deepEqual(semanticServiceWindow({filters:0,total:1500,scanned:1000,offset:0,limit:1000}),{kind:'prefix'});
  assert.deepEqual(semanticServiceWindow({filters:0,total:1500,scanned:1000,offset:1000,limit:1000}),{kind:'page',page:2,pageSize:1000});
  assert.deepEqual(semanticServiceWindow({filters:0,total:1500,scanned:1000,offset:1000,limit:500}),{kind:'page',page:3,pageSize:500});
  // A type that fits inside the prefix never needs a second kernel read.
  assert.deepEqual(semanticServiceWindow({filters:0,total:800,scanned:800,offset:0,limit:1000}),{kind:'prefix'});
  // A page that starts after the last object is a plain out-of-range page, with an exact total.
  assert.deepEqual(semanticServiceWindow({filters:0,total:1500,scanned:1000,offset:1500,limit:500}),{kind:'out-of-range',truncated:false});
  // A window that does not start on a page boundary cannot be served by page number.
  assert.deepEqual(semanticServiceWindow({filters:0,total:3000,scanned:1000,offset:1200,limit:1000}),{kind:'unaligned'});
  assert.deepEqual(semanticServiceWindow({filters:0,total:1500,scanned:1000,offset:1000,limit:400}),{kind:'unaligned'});
});

test('a filtered page past the scanned prefix is refused instead of served as empty',()=>{
  assert.deepEqual(semanticServiceWindow({filters:1,total:1500,scanned:1000,offset:1000,limit:1000}),{kind:'out-of-range',truncated:true});
  const filtered=semanticServicePage({columns,rows:rows(1000),total:1500,filters:[eq('amount','7')],selected:['objectId'],limit:1000,offset:0});
  assert.equal(filtered.total,1);
  assert.equal(filtered.rowCount,1);
  assert.equal(filtered.scanned,1000);
  // The confirmed match is exact, but the total is only a lower bound.
  assert.equal(filtered.complete,false);
  const page=servicePagePagination(1,1000,filtered);
  assert.equal(page.kind,'ok');
  if(page.kind==='ok'){
    assert.equal(page.pagination.total,1);
    assert.equal(page.pagination.totalPages,1);
    assert.equal(page.pagination.complete,false);
    assert.equal(page.pagination.truncated,true);
    assert.equal(page.pagination.totalIsLowerBound,true);
  }
  // Asking for the next filtered page cannot be answered from the prefix, so it is refused.
  assert.deepEqual(servicePagePagination(2,1000,filtered),{kind:'out-of-range',truncated:true});
});

test('a filter that only matches beyond the prefix is not reported as a complete empty result',()=>{
  const noMatch=semanticServicePage({columns,rows:rows(1000),total:1500,filters:[eq('name','不存在')],selected:['objectId'],limit:1000,offset:0});
  assert.equal(noMatch.total,0);
  assert.equal(noMatch.rowCount,0);
  assert.equal(noMatch.complete,false);
  assert.equal(noMatch.scanned,1000);
  const page=servicePagePagination(1,1000,noMatch);
  assert.equal(page.kind,'ok');
  if(page.kind==='ok'){
    assert.equal(page.pagination.totalPages,0);
    assert.equal(page.pagination.complete,false);
    assert.equal(page.pagination.truncated,true);
  }
  // A type that fits in the prefix is fully scanned, so an empty result is genuinely complete.
  const emptyComplete=semanticServicePage({columns,rows:rows(800),total:800,filters:[eq('name','不存在')],selected:['objectId'],limit:1000,offset:0});
  assert.equal(emptyComplete.total,0);
  assert.equal(emptyComplete.complete,true);
});

test('filtered matches inside the scanned prefix keep the exact match total and page boundaries',()=>{
  const filtered=semanticServicePage({columns,rows:rows(800),total:800,filters:[eq('name','同名')],selected:['objectId','amount'],limit:2,offset:0});
  assert.equal(filtered.total,800);
  assert.equal(filtered.complete,true);
  assert.equal(filtered.scanned,800);
  assert.equal(filtered.rowCount,2);
  const second=servicePagePagination(2,2,filtered);
  assert.equal(second.kind,'ok');
  if(second.kind==='ok'){
    assert.equal(second.pagination.totalPages,400);
    assert.equal(second.pagination.complete,true);
  }
  const last=semanticServicePage({columns,rows:rows(800),total:800,filters:[eq('name','同名')],selected:['amount'],limit:2,offset:798});
  assert.equal(last.rowCount,2);
  assert.deepEqual(last.rows.map(row=>row.row),[799,800]);
  assert.deepEqual(last.rows.map(row=>row.values),[['799'],['800']]);
  // One past the last page of an exactly counted result is a plain out-of-range page.
  assert.deepEqual(servicePagePagination(2,2,{total:2,scanned:800,complete:true}),{kind:'out-of-range',truncated:false});
  assert.equal(servicePagePagination(1,2,{total:2,scanned:800,complete:true}).kind,'ok');
});

test('an empty result keeps totalPages 0, page 1 valid and page 2 refused',()=>{
  const empty=semanticServicePage({columns,rows:[],total:0,filters:[],selected:['objectId'],limit:1000,offset:0});
  assert.equal(empty.total,0);
  assert.equal(empty.rowCount,0);
  assert.equal(empty.complete,true);
  assert.equal(empty.scanned,0);
  const first=servicePagePagination(1,1000,empty);
  assert.equal(first.kind,'ok');
  if(first.kind==='ok'){
    assert.equal(first.pagination.totalPages,0);
    assert.equal(first.pagination.total,0);
  }
  assert.deepEqual(servicePagePagination(2,1000,empty),{kind:'out-of-range',truncated:false});
});

test('an invalid page of an unfiltered high-cardinality type is still refused',()=>{
  const page=semanticServicePage({columns,rows:rows(1000),total:1500,filters:[],selected:['objectId'],limit:1000,offset:0});
  assert.deepEqual(servicePagePagination(3,1000,page),{kind:'out-of-range',truncated:false});
  // Page 2 is valid, and its rows are projected one-based from the page offset (repository path).
  const second=servicePagePagination(2,1000,page);
  assert.equal(second.kind,'ok');
  if(second.kind==='ok'){assert.equal(second.pagination.page,2);assert.equal(second.pagination.totalPages,2);}
});

test('a page read past the prefix projects objects onto the exact table header',()=>{
  const header:DataColumnarColumn[]=[
    {id:'objectId',name:'编号',type:'string'},
    {id:'revision',name:'版本',type:'number'},
    {id:'name',name:'名称',type:'string'},
    {id:'amount',name:'金额',type:'number'},
    {id:'missing',name:'缺列',type:'string'},
  ];
  const model={modelId:'local-ontology',version:'23.1',digest:'digest'};
  const page:SemanticObject[]=[
    {objectId:'obj-1001',typeId:'partner',model,revision:3,values:{name:'甲',amount:12,hidden:true}},
    {objectId:'obj-1002',typeId:'partner',model,revision:4,values:{name:'乙',amount:0.5}},
    {objectId:'obj-1003',typeId:'partner',model,revision:5,values:{}},
  ];
  // Masked properties are not in the header and are never emitted; a missing property is an empty cell.
  assert.deepEqual(projectSemanticPageRows(page,header),[
    ['obj-1001','3','甲','12',''],
    ['obj-1002','4','乙','0.5',''],
    ['obj-1003','5','','',''],
  ]);
  // Numeric and boolean values stay text cells, like the prefix table.
  assert.deepEqual(projectSemanticPageRows([{objectId:'obj-9',typeId:'partner',model,revision:1,values:{flag:true,amount:7.25}}],[
    {id:'objectId',name:'编号',type:'string'},
    {id:'flag',name:'标志',type:'boolean'},
    {id:'amount',name:'金额',type:'number'},
  ]),[['obj-9','true','7.25']]);
});

test('a relation page item is never projected as an object row',()=>{
  const model={modelId:'local-ontology',version:'23.1',digest:'digest'};
  const relation:SemanticRelation={relationId:'rel-1',typeId:'link',model,revision:1,authority:{kind:'platform'},participants:[],values:{}};
  const object:SemanticObject={objectId:'obj-1',typeId:'partner',model,revision:1,values:{}};
  assert.equal(isSemanticObject(relation),false);
  assert.equal(isSemanticObject(object),true);
  assert.deepEqual(projectSemanticPageRows([object],[{id:'objectId',name:'编号',type:'string'}]),[['obj-1']]);
});
