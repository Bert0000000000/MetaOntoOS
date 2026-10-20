import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {DomainError} from '../src/ontology/domain.ts';
import {dataPointer,discoverHttpFields,projectHttpRecords,validateDatasetInput,validateHttpConfig,validateSourceInput} from '../src/data/http-domain.ts';
import type {DataHttpConfig} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const config=():DataHttpConfig=>({url:'https://erp.example/api/orders',method:'GET',query:{status:'open'},body:null,auth:{kind:'none'},recordsPath:'/data',keyPath:'/id',pagination:{kind:'none'}});
const code=(expected:string)=>(error:unknown)=>error instanceof DomainError&&error.code===expected;

test('JSON Pointer reads own nested values, escaped keys and primitive values without losing zero or false',()=>{
  const value={data:[{'a/b':{'~flag':false},zero:0,empty:null}]};
  assert.equal(dataPointer(value,''),value);
  assert.equal(dataPointer(value,'/data/0/a~1b/~0flag'),false);
  assert.equal(dataPointer(value,'/data/0/zero'),0);
  assert.equal(dataPointer(value,'/data/0/empty'),null);
  assert.equal(dataPointer(value,'/data/0/missing'),undefined);
  assert.equal(dataPointer(value,'/toString'),undefined);
  assert.equal(dataPointer(value,'/data/01'),undefined);
  assert.equal(dataPointer(value,'/data/-'),undefined);
  assert.equal(dataPointer(null,'/field'),undefined);
  for(const path of ['data/0','/bad~2escape','/bad~','/bad\u0000'])assert.throws(()=>dataPointer(value,path),code('INVALID_DATA_POINTER'));
});

test('HTTP config keeps the resource URL, validates readonly request shape and rejects hidden parameters',()=>{
  assert.deepEqual(validateHttpConfig(config()),config());
  assert.deepEqual(validateHttpConfig({...config(),method:'POST',body:{filter:{enabled:false},ids:[0,null]}}).body,{filter:{enabled:false},ids:[0,null]});
  for(const change of [{method:'PUT'},{body:{}},{headers:{authorization:'bad'}},{workspaceId:randomUUID()},{recordsPath:'data'},{keyPath:'/bad~3'},{query:{x:0}},{auth:{kind:'none',credentialRef:'hidden'}},{auth:{kind:'bearer',credentialRef:''}},{body:undefined}])assert.throws(()=>validateHttpConfig({...config(),...change}),code('INVALID_DATA_HTTP_CONFIG'));
  for(const url of ['https://user:pass@erp.example/data','https://erp.example/data?a=1','https://erp.example/data?','https://erp.example/data#','https://erp.example/data#x','file:///etc/passwd','http://2130706433/data','http://0x7f000001/data','http://127.1/data','http://0177.0.0.1/data','http://%31%32%37.0.0.1/data','https://erp.example\\@127.0.0.1/data'])assert.throws(()=>validateHttpConfig({...config(),url}),code('INVALID_DATA_HTTP_CONFIG'),url);
  const circular:Record<string,unknown>={};circular.self=circular;
  for(const body of [circular,{value:undefined},{value:Infinity},new Date(),{value:BigInt(1)}])assert.throws(()=>validateHttpConfig({...config(),method:'POST',body}),code('INVALID_DATA_HTTP_CONFIG'));
});

test('pagination validates bounded sizes, page starts, independent parameters and cursor pointers',()=>{
  for(const pagination of [{kind:'page',parameter:'page',sizeParameter:'limit',size:100,start:1},{kind:'page',parameter:'page',sizeParameter:'limit',size:1,start:0},{kind:'offset',parameter:'offset',sizeParameter:'limit',size:20,start:0},{kind:'cursor',parameter:'cursor',sizeParameter:'limit',size:20,nextCursorPath:'/paging/next'}])assert.deepEqual(validateHttpConfig({...config(),pagination}).pagination,pagination);
  for(const pagination of [{kind:'none',size:10},{kind:'page',parameter:'p',sizeParameter:'s',size:0,start:1},{kind:'page',parameter:'p',sizeParameter:'s',size:101,start:1},{kind:'page',parameter:'p',sizeParameter:'s',size:10,start:2},{kind:'offset',parameter:'p',sizeParameter:'s',size:10,start:1},{kind:'page',parameter:'p',sizeParameter:'p',size:10,start:0},{kind:'cursor',parameter:'p',sizeParameter:'s',size:10,nextCursorPath:'next'},{kind:'cursor',parameter:'status',sizeParameter:'s',size:10,nextCursorPath:'/next'}])assert.throws(()=>validateHttpConfig({...config(),pagination}),code('INVALID_DATA_HTTP_CONFIG'));
});

test('only an explicit safe authentication header may carry a credential reference',()=>{
  assert.deepEqual(validateHttpConfig({...config(),auth:{kind:'header',headerName:'X-Api-Key',credentialRef:'erp-key'}}).auth,{kind:'header',headerName:'X-Api-Key',credentialRef:'erp-key'});
  for(const headerName of ['Host','Cookie','Content-Length','Content-Type','Connection','Proxy-Authorization','Forwarded','X-Forwarded-For','X-Real-IP','Sec-Fetch-Site','Accept','bad\r\nname'])assert.throws(()=>validateHttpConfig({...config(),auth:{kind:'header',headerName,credentialRef:'erp-key'}}),code('INVALID_DATA_HTTP_CONFIG'),headerName);
});

test('source and dataset validators strip validated request metadata and reject identity injection',()=>{
  const source={name:'  ERP订单  ',description:'业务只读接口',status:'active',config:config()};
  assert.deepEqual(validateSourceInput({...source,requestId:randomUUID(),revision:0}),{...source,name:'ERP订单'});
  for(const extra of [{workspaceId:randomUUID()},{id:randomUUID()},{requestId:'bad'},{revision:-1},{unexpected:true}])assert.throws(()=>validateSourceInput({...source,...extra}),code('INVALID_DATA_SOURCE_INPUT'));
  const dataset={name:'订单',description:'',sourceId:randomUUID(),sourceRevision:0,mode:'copy',fields:[{name:'编号',path:'/id'}],status:'active'};
  assert.deepEqual(validateDatasetInput({...dataset,requestId:randomUUID(),revision:1}),dataset);
  for(const change of [{sourceId:'bad'},{sourceRevision:-1},{mode:'snapshot'},{status:'enabled'},{fields:[]},{fields:[{name:'编号',path:'id'}]},{fields:[{name:'编号',path:'/id'},{name:'编号',path:'/other'}]},{fields:Array.from({length:51},(_,i)=>({name:'f'+i,path:'/f'+i}))},{actorId:randomUUID()},{revision:0.5},{requestId:'bad'}])assert.throws(()=>validateDatasetInput({...dataset,...change}),code('INVALID_DATA_DATASET_INPUT'));
});

test('field discovery uses the first twenty records, preserves order and escapes pointer segments',()=>{
  const records:unknown[]=[{'a/b':1,'~flag':false,nested:{id:'n'}},{later:null}];
  records.push(...Array.from({length:18},()=>({})),{outside:1});
  assert.deepEqual(discoverHttpFields(records),[{name:'a/b',path:'/a~1b'},{name:'~flag',path:'/~0flag'},{name:'nested',path:'/nested'},{name:'later',path:'/later'}]);
  assert.deepEqual(discoverHttpFields([0,false,null]),[{name:'值',path:''}]);
  assert.deepEqual(discoverHttpFields([]),[]);
  assert.equal(discoverHttpFields([Object.fromEntries(Array.from({length:60},(_,i)=>['field'+i,i]))]).length,50);
});

test('projection preserves source order, explicit null and page-local type counts',()=>{
  const result=projectHttpRecords([{id:'A1',amount:0,enabled:false,nullable:null,nested:{x:1}},{id:'A2',amount:2,enabled:true,nullable:'',nested:[1]}],[{name:'编号',path:'/id'},{name:'金额',path:'/amount'},{name:'启用',path:'/enabled'},{name:'空值',path:'/nullable'},{name:'缺失',path:'/missing'},{name:'嵌套',path:'/nested'}],11);
  assert.deepEqual(result.rows,[{row:11,values:['A1','0','false','null','','{"x":1}']},{row:12,values:['A2','2','true','','','[1]']}]);
  assert.deepEqual(result.columns.map(column=>({id:column.id,column:column.column,types:column.types})),[{id:'column-1',column:1,types:{string:2}},{id:'column-2',column:2,types:{number:2}},{id:'column-3',column:3,types:{boolean:2}},{id:'column-4',column:4,types:{null:1,string:1}},{id:'column-5',column:5,types:{missing:2}},{id:'column-6',column:6,types:{object:1,array:1}}]);
  assert.equal(projectHttpRecords([0],[{name:'值',path:''}]).rows[0]?.row,1);
  assert.throws(()=>projectHttpRecords([{value:'中'.repeat(6000)}],[{name:'内容',path:'/value'}]),code('DATA_CELL_TOO_LARGE'));
  assert.throws(()=>projectHttpRecords([],[],0),code('INVALID_DATA_FIELDS'));
});
