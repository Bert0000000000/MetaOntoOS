import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {registerMetaOntoOSObjectQuery} from '../src/metaontoos-object-query-host.mjs';
import {createBindings} from '../src/recognition-native.mjs';

const typeId='ot-orders',version='v3',digest='d'.repeat(64);
const record={status:'published',revision:7,digest,definition:{modelId:typeId,version,objectTypes:[{id:typeId,name:'订单',properties:[]}],relationTypes:[]}};
const columns=[{id:'objectId',name:'对象ID',type:'string'},{id:'revision',name:'修订',type:'number'},{id:'amount',name:'金额',type:'number'},{id:'region',name:'区域',type:'string'}];
const row=(objectId,revision,amount,region)=>[objectId,String(revision),amount,region];
const tableBody=(rows,total,overrides={})=>({model:{modelId:typeId,version,digest},dataRevision:'5',columns,rows:rows.map((values,index)=>({row:index+1,values})),total,...overrides});
const json=(res,value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
const notFound=res=>json(res,{message:'secret backend detail'},404);
async function server(t,handler){const value=createServer(handler);await new Promise(done=>value.listen(0,'127.0.0.1',done));t.after(()=>{value.closeAllConnections();return new Promise(done=>value.close(done));});return {server:value,url:'http://127.0.0.1:'+value.address().port};}
/**
 * Register the tool against a local mock. `transport` mirrors the three real deployments: an
 * account-bound platform host (type-aware public adapter), the personal-runtime broker (backend
 * contract only) and a token-mode local host (backend contract, no session cookie).
 */
async function native(t,handler,{transport='platform'}={}){
 const upstream=await server(t,handler),url=upstream.url;
 const config={origin:url,token:'transport',authMode:'account'};
 if(transport==='broker')config.applicationTransport='personal-broker';
 if(transport==='token')delete config.authMode;
 const origin=transport==='broker'?'http://localhost:3103':url;
 const tools=new Map(),session={},agent={id:'agent',session};
 const ctx={agents:{get:()=>agent},sessions:{get:()=>session},effect:run=>run(),tools:{register:tool=>tools.set(tool.name,tool)}};
 const bindings=createBindings(ctx,config,{verify:async()=>({user:{id:'a',principalId:'a'},expiresAt:new Date(Date.now()+60000).toISOString()})});
 registerMetaOntoOSObjectQuery(ctx,{config,origin,bindings});
 await bindings.bind(agent.id,'metaontoos_session=a');
 return {bindings,tool:tools.get('metaontoos_object_query'),exec:{agent,signal:new AbortController().signal}};
}
const activePath='/metaontoos-platform/ontology-kernel-api/models/active?typeId='+typeId;
const versionPath='/metaontoos-platform/ontology-kernel-api/models/'+typeId+'/versions/'+version;
const tablePrefix='/metaontoos-platform/semantic-data-api/table?';
const tableQuery=raw=>new URLSearchParams(raw.slice(tablePrefix.length));
const rowsOf=(count,offset)=>{const all=Array.from({length:count},(_,index)=>row('id'+(offset+index),1,String(offset+index+1),'r'));return all;};

test('object query reads the type data plane, keeps exact aggregation and explicit coverage',async t=>{
 const seen=[];let tableCalls=0;
 const probe=await native(t,async(req,res)=>{
  seen.push({url:req.url,headers:req.headers});
  if(req.url===activePath)return json(res,record);
  if(req.url.startsWith(tablePrefix)){
   tableCalls++;const params=tableQuery(req.url),offset=Number(params.get('offset'));
   const all=[row('i1',1,'100.10','华东'),row('i2',1,'200.2','华东'),row('i3',3,'50','华南')];
   return json(res,tableBody(all.slice(offset,offset+1000),all.length));
  }
  notFound(res);
 });
 const query={objectId:typeId,mode:'published',pageSize:50,filters:[{propertyId:'region',op:'eq',value:'华东'}],aggregates:[{propertyId:'amount',op:'sum'}]};
 const result=await probe.tool.execute(query,probe.exec);
 assert.equal(tableCalls,1);
 assert.deepEqual(seen.map(item=>item.url),[activePath,tablePrefix+'typeId=ot-orders&typeVersion=v3&limit=1000&offset=0']);
 assert.equal(seen[1].headers.authorization,'Bearer transport');
 assert.equal(seen[1].headers.cookie,'metaontoos_session=a');
 assert.equal(seen[1].headers.origin,undefined);
 assert.equal(result.objectId,typeId);assert.equal(result.mode,'published');assert.equal(result.modelVersion,version);assert.equal(result.revision,7);
 assert.equal(result.complete,true);assert.equal(result.page,1);assert.equal(result.pageSize,50);
 assert.equal(result.totalRows,3);assert.equal(result.matchingCount,2);
 assert.deepEqual(result.fields,columns);
 assert.deepEqual(result.sums,{amount:'300.3'});
 assert.deepEqual(result.aggregates,{'sum:amount':'300.3'});
 assert.deepEqual(result.evidence,{complete:true,totalRows:3,scannedRows:3,sources:[]});
 assert.equal(result.rows.length,2);
 assert.equal(result.rows[0].recordId,'i1');
 assert.deepEqual(result.rows[0].values,{objectId:'i1',revision:1,amount:100.1,region:'华东'});
 assert.deepEqual(result.rows[0].rawValues,{objectId:'i1',revision:'1',amount:'100.10',region:'华东'});
 assert.ok(Number.isFinite(Date.parse(result.readAt)));
 assert.equal(result.limits.maxRows,5000);assert.equal(result.limits.tablePageSize,1000);assert.equal(result.limits.tableMaxPages,5);
 const description=probe.tool.description;
 for(const needle of ['对象类型 id','complete','scannedRows','totalRows','5000','aggregates','propertyId'])assert.ok(description.includes(needle),needle);
 // The retired PostgreSQL release surface is never invoked, not even as a fallback.
 assert.ok(seen.every(item=>!item.url.includes('/api/ontology/objects/query')));
});

test('multi-page scan reports complete coverage and slices the requested page',async t=>{
 const offsets=[];
 const probe=await native(t,async(req,res)=>{
  if(req.url===activePath)return json(res,record);
  if(req.url.startsWith(tablePrefix)){
   const params=tableQuery(req.url),offset=Number(params.get('offset'));offsets.push(offset);
   const all=rowsOf(2300,0);return json(res,tableBody(all.slice(offset,offset+1000),all.length));
  }
  notFound(res);
 });
 const result=await probe.tool.execute({objectId:typeId,mode:'published',page:2,pageSize:50,aggregates:[{propertyId:'amount',op:'count'}]},probe.exec);
 assert.deepEqual(offsets,[0,1000,2000]);
 assert.equal(result.complete,true);assert.equal(result.totalRows,2300);assert.equal(result.matchingCount,2300);
 assert.deepEqual(result.evidence,{complete:true,totalRows:2300,scannedRows:2300,sources:[]});
 assert.equal(result.rows.length,50);assert.equal(result.rows[0].recordId,'id50');
 assert.deepEqual(result.aggregates,{'count:amount':'2300'});
});

test('a total beyond the 5000-row window stays explicitly partial',async t=>{
 const offsets=[];
 const probe=await native(t,async(req,res)=>{
  if(req.url===activePath)return json(res,record);
  if(req.url.startsWith(tablePrefix)){
   const params=tableQuery(req.url),offset=Number(params.get('offset'));offsets.push(offset);
   const all=rowsOf(12000,0).map(values=>[values[0],values[1],'1',values[3]]);
   return json(res,tableBody(all.slice(offset,offset+1000),all.length));
  }
  notFound(res);
 });
 const result=await probe.tool.execute({objectId:typeId,mode:'published',page:1,pageSize:20,aggregates:[{propertyId:'amount',op:'sum'}]},probe.exec);
 assert.deepEqual(offsets,[0,1000,2000,3000,4000]);
 assert.equal(result.complete,false);assert.equal(result.totalRows,12000);assert.equal(result.matchingCount,5000);
 assert.deepEqual(result.evidence,{complete:false,totalRows:12000,scannedRows:5000,sources:[]});
 assert.equal(result.aggregates['sum:amount'],'5000');
 assert.equal(result.rows.length,20);
 // A partial scan is never presented as the whole result.
 assert.equal(result.complete&&result.totalRows===result.matchingCount,false);
});

test('filters and all five aggregates use exact decimal semantics',async t=>{
 const probe=await native(t,async(req,res)=>{
  if(req.url===activePath)return json(res,record);
  if(req.url.startsWith(tablePrefix)){
   const all=[row('a',1,'1','x'),row('b',2,'2','x'),row('c',3,'','y'),row('d',4,'4.5','x'),row('e',5,'-1.25','x')];
   return json(res,tableBody(all,all.length));
  }
  notFound(res);
 });
 const everything={objectId:typeId,mode:'published',aggregates:[
  {propertyId:'amount',op:'sum'},{propertyId:'amount',op:'avg'},{propertyId:'amount',op:'min'},
  {propertyId:'amount',op:'max'},{propertyId:'amount',op:'count'}
 ]};
 const all=await probe.tool.execute(everything,probe.exec);
 assert.deepEqual(all.sums,{amount:'6.25'});
 assert.deepEqual(all.aggregates,{'sum:amount':'6.25','avg:amount':'1.5625','min:amount':'-1.25','max:amount':'4.5','count:amount':'4'});
 assert.equal(all.matchingCount,5);
 const filtered=await probe.tool.execute({objectId:typeId,mode:'published',filters:[
  {propertyId:'region',op:'eq',value:'x'},{propertyId:'amount',op:'gte',value:'2'},{propertyId:'amount',op:'lt',value:'4.5'}
 ],aggregates:[{propertyId:'amount',op:'sum'}]},probe.exec);
 assert.equal(filtered.matchingCount,1);
 assert.deepEqual(filtered.sums,{amount:'2'});
 // Exact decimal comparison: '2.00' equals a '2' cell, and a non-number column only supports eq.
 const boundary=await probe.tool.execute({objectId:typeId,mode:'published',filters:[{propertyId:'amount',op:'eq',value:'2.00'}]},probe.exec);
 assert.equal(boundary.matchingCount,1);
 await assert.rejects(probe.tool.execute({objectId:typeId,mode:'published',filters:[{propertyId:'region',op:'gt',value:'x'}]},probe.exec),error=>error.code==='INVALID_OBJECT_QUERY');
 await assert.rejects(probe.tool.execute({objectId:typeId,mode:'published',filters:[{propertyId:'region',op:'eq',value:true}]},probe.exec),error=>error.code==='QUERY_VALUE_INVALID');
});

test('missing fields and non-numeric aggregates are rejected after the column projection is read',async t=>{
 let tableCalls=0;
 const probe=await native(t,async(req,res)=>{
  if(req.url===activePath)return json(res,record);
  if(req.url.startsWith(tablePrefix)){tableCalls++;return json(res,tableBody([row('a',1,'1','x')],1));}
  notFound(res);
 });
 for(const [args,code] of [
  [{objectId:typeId,mode:'published',filters:[{propertyId:'nope',op:'eq',value:'x'}]},'QUERY_PROPERTY_INVALID'],
  [{objectId:typeId,mode:'published',aggregates:[{propertyId:'nope',op:'count'}]},'QUERY_PROPERTY_INVALID'],
  [{objectId:typeId,mode:'published',aggregates:[{propertyId:'region',op:'sum'}]},'QUERY_PROPERTY_INVALID']
 ])await assert.rejects(probe.tool.execute(args,probe.exec),error=>error.code===code);
 assert.equal(tableCalls,3);
});

test('type resolution maps 404 to a typed actionable error and never leaks backend text',async t=>{
 let tableCalls=0;
 const probe=await native(t,async(req,res)=>{
  if(req.url===activePath)return notFound(res);
  tableCalls++;notFound(res);
 });
 await assert.rejects(probe.tool.execute({objectId:typeId,mode:'published'},probe.exec),error=>{
  assert.equal(error.code,'OBJECT_QUERY_TYPE_NOT_FOUND');
  assert.equal(error.status,404);
  assert.match(error.message,/对象类型/);
  assert.match(error.message,/objectId/);
  assert.ok(!error.message.includes('secret backend detail'));
  assert.ok(!error.message.includes('请先发布模型'));
  return true;
 });
 // An explicitly pinned version resolves through the immutable version read.
 const pinned=await native(t,async(req,res)=>{
  if(req.url===versionPath)return notFound(res);
  tableCalls++;notFound(res);
 });
 await assert.rejects(pinned.tool.execute({objectId:typeId,mode:'published',version},pinned.exec),error=>error.code==='OBJECT_QUERY_TYPE_NOT_FOUND');
 assert.equal(tableCalls,0);
});

test('401/403 map to OBJECT_QUERY_BUSINESS_READ_REJECTED without backend prose',async t=>{
 for(const [path,status] of [[activePath,403],['table',401]])await t.test(String(status),async t=>{
  const probe=await native(t,async(req,res)=>{
   if(req.url===activePath)return status===403?json(res,{code:'FORBIDDEN',message:'secret'},403):json(res,record);
   if(req.url.startsWith(tablePrefix))return json(res,{code:'UNAUTHORIZED',message:'secret'},401);
   notFound(res);
  });
  await assert.rejects(probe.tool.execute({objectId:typeId,mode:'published'},probe.exec),error=>{
   assert.equal(error.code,'OBJECT_QUERY_BUSINESS_READ_REJECTED');
   assert.equal(error.status,status);
   assert.ok(!error.message.includes('secret'));
   return true;
  });
 });
});

test('a revision change mid-scan maps to OBJECT_QUERY_REVISION_CHANGED',async t=>{
 const probe=await native(t,async(req,res)=>{
  if(req.url===activePath)return json(res,record);
  if(req.url.startsWith(tablePrefix)){
   const offset=Number(tableQuery(req.url).get('offset'));
   if(offset>0)return json(res,{code:'SEMANTIC_REVISION_CHANGED',message:'secret'},409);
   return json(res,tableBody(rowsOf(3000,0).slice(0,1000),3000));
  }
  notFound(res);
 });
 await assert.rejects(probe.tool.execute({objectId:typeId,mode:'published'},probe.exec),error=>error.code==='OBJECT_QUERY_REVISION_CHANGED'&&error.status===409);
});

test('a missing table route is OBJECT_QUERY_DATA_PLANE_UNAVAILABLE and never falls back to the release surface',async t=>{
 const seen=[];
 const probe=await native(t,async(req,res)=>{
  seen.push(req.url);
  if(req.url===activePath)return json(res,record);
  return notFound(res);
 });
 await assert.rejects(probe.tool.execute({objectId:typeId,mode:'published'},probe.exec),error=>error.code==='OBJECT_QUERY_DATA_PLANE_UNAVAILABLE');
 assert.ok(seen.every(url=>!url.includes('/api/ontology/objects/query')));
 // A malformed data-plane response is a different category from an unreachable route.
 const malformed=await native(t,async(req,res)=>{
  if(req.url===activePath)return json(res,record);
  if(req.url.startsWith(tablePrefix))return json(res,tableBody([row('a',1,'1','x')],1,{model:{modelId:typeId,version,digest:'e'.repeat(64)}}));
  notFound(res);
 });
 await assert.rejects(malformed.tool.execute({objectId:typeId,mode:'published'},malformed.exec),error=>error.code==='OBJECT_QUERY_RESPONSE_INVALID'&&error.status===502);
 const notJson=await native(t,async(req,res)=>{
  if(req.url===activePath)return json(res,record);
  res.writeHead(200,{'Content-Type':'text/plain'});res.end('not json');
 });
 await assert.rejects(notJson.tool.execute({objectId:typeId,mode:'published'},notJson.exec),error=>error.code==='OBJECT_QUERY_RESPONSE_INVALID');
 const unsupported=await native(t,async(req,res)=>{
  if(req.url===activePath)return json(res,record);
  return json(res,{message:'unsupported route shape'},400);
 });
 await assert.rejects(unsupported.tool.execute({objectId:typeId,mode:'published'},unsupported.exec),error=>error.code==='OBJECT_QUERY_DATA_PLANE_UNAVAILABLE');
 const brokenRows=await native(t,async(req,res)=>{
  if(req.url===activePath)return json(res,record);
  if(req.url.startsWith(tablePrefix))return json(res,{model:{modelId:typeId,version,digest},columns,rows:[{row:1,values:['a']}],total:1});
  notFound(res);
 });
  await assert.rejects(brokenRows.tool.execute({objectId:typeId,mode:'published'},brokenRows.exec),error=>error.code==='OBJECT_QUERY_RESPONSE_INVALID');
});

test('mode=draft keeps preset compatibility while reading the type-owned published version',async t=>{
 let seen;
 const probe=await native(t,async(req,res)=>{
  if(req.url===activePath){seen=req.url;return json(res,record);}
  if(req.url.startsWith(tablePrefix))return json(res,tableBody([row('a',1,'1','x')],1));
  notFound(res);
 });
 const result=await probe.tool.execute({objectId:typeId,mode:'draft'},probe.exec);
 assert.equal(result.mode,'draft');assert.equal(result.modelVersion,version);assert.equal(result.matchingCount,1);
 assert.equal(seen,activePath);
});

test('personal-runtime broker transport resolves the type from the directory and reads the backend contract',async t=>{
 const seen=[];let tableParams;
 const probe=await native(t,async(req,res)=>{
  seen.push(req.url);
  if(req.url==='/api/ontology/kernel/models?page=1&pageSize=50')return json(res,{engine:'neo4j',items:[{modelId:typeId,version,digest,revision:7,status:'published',active:true,activeInModel:true}],pagination:{page:1,pageSize:50,total:1,totalPages:1}});
  if(req.url==='/api/ontology/kernel/models/'+typeId+'/versions/'+version)return json(res,record);
  if(req.url.startsWith('/api/data/semantic/table?')){
   tableParams=new URLSearchParams(req.url.slice('/api/data/semantic/table?'.length));
   return json(res,tableBody([row('a',1,'9.5','x')],1));
  }
  notFound(res);
 },{transport:'broker'});
 const result=await probe.tool.execute({objectId:typeId,mode:'published',aggregates:[{propertyId:'amount',op:'sum'}]},probe.exec);
 assert.equal(result.modelVersion,version);assert.equal(result.sums.amount,'9.5');assert.equal(result.complete,true);
 assert.equal(tableParams.get('modelId'),typeId);assert.equal(tableParams.get('version'),version);assert.equal(tableParams.get('typeId'),typeId);
 assert.equal(tableParams.get('limit'),'1000');assert.equal(tableParams.get('offset'),'0');
 assert.deepEqual(seen,['/api/ontology/kernel/models?page=1&pageSize=50','/api/ontology/kernel/models/'+typeId+'/versions/'+version,'/api/data/semantic/table?modelId=ot-orders&version=v3&typeId=ot-orders&limit=1000&offset=0']);
});

test('token-mode local host reads the backend contract directly',async t=>{
 const seen=[];
 const probe=await native(t,async(req,res)=>{
  seen.push({url:req.url,authorization:req.headers.authorization});
  if(req.url==='/api/ontology/kernel/models/'+typeId+'/versions/'+version)return json(res,record);
  if(req.url.startsWith('/api/data/semantic/table?'))return json(res,tableBody([row('a',1,'1','x')],1));
  notFound(res);
 },{transport:'token'});
 const result=await probe.tool.execute({objectId:typeId,mode:'published',version},probe.exec);
 assert.equal(result.matchingCount,1);
 assert.deepEqual(seen.map(item=>item.url),['/api/ontology/kernel/models/ot-orders/versions/v3','/api/data/semantic/table?modelId=ot-orders&version=v3&typeId=ot-orders&limit=1000&offset=0']);
 assert.ok(seen.every(item=>item.authorization==='Bearer transport'));
});

test('binding revocation and argument grammar are enforced',async t=>{
 let probe;
 probe=await native(t,async(req,res)=>{
  probe.bindings.revoke();
  if(req.url===activePath)return json(res,record);
  return json(res,tableBody([row('a',1,'1','x')],1));
 });
 await assert.rejects(probe.tool.execute({objectId:typeId,mode:'published'},probe.exec));
 const query={objectId:typeId,mode:'published'};
 for(const args of [{...query,principalId:'a'},{...query,pageSize:101},{...query,filters:Array(11).fill({propertyId:'amount',op:'eq',value:'1'})},{...query,objectId:'坏 id'},{...query,version:'v1',mode:'draft'}])await assert.rejects(probe.tool.execute(args,probe.exec));
 const catalog=JSON.parse(await readFile(new URL('../../../frontend/packages/workbench/src/contracts/metaontoos-agent.json',import.meta.url),'utf8'));
 assert.ok(catalog.employee.allowedTools.includes('metaontoos_object_query'));
 assert.match(catalog.employee.instructions,/propertyId/);
 const packaging=await readFile(new URL('../scripts/build-personal-runtime.mjs',import.meta.url),'utf8');
 assert.match(packaging,/'metaontoos-object-query-host\.mjs'/);
 assert.match(packaging,/'object-query\.mjs'/);
});
