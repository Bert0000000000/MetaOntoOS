import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpPlatformRecordsService} from '../src/services/http-platform-records-service.ts';

const model={modelId:'supply',version:'1',digest:'a'.repeat(64)};
const record={objectId:'d1',typeId:'device',model,revision:2,values:{name:'设备一',amount:2,enabled:true}};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
const fixture=(handler)=>{const calls=[];const service=createHttpPlatformRecordsService({fetch:async(url,init)=>{calls.push({url:String(url),init});return handler(calls.length,init);}});return {service,calls};};
const input={objectId:'d1',values:{name:'设备一'},expectedRevision:0,operationId:'op_create'};
const committed={state:'committed',operationId:'op_create',receipt:{kind:'putObject',entityId:'d1',revision:1},model,record:{...record,revision:1,values:{name:'设备一'}},replayed:false};
const revision=value=>({revision:value,typeId:record.typeId,model:record.model,values:record.values});

test('write, read and history use fixed same-origin record paths and verified envelopes',async()=>{
 const f=fixture((index)=>index===1?json(committed):index===2?json(record):json({objectId:'d1',typeId:'device',limit:20,truncated:false,revisions:[revision(2),revision(1)]}));
 const written=await f.service.write('device',input);assert.equal(written.receipt.revision,1);
 assert.equal(f.calls[0].url,'/metaontoos-platform/data-api/records/device');assert.equal(f.calls[0].init.method,'POST');
 assert.deepEqual(JSON.parse(f.calls[0].init.body),input);
 assert.deepEqual(await f.service.read('device','d1'),record);
 assert.equal(f.calls[1].url,'/metaontoos-platform/data-api/records/device/d1');assert.equal(f.calls[1].init.method,'GET');
 const history=await f.service.history('device','d1');assert.deepEqual(history.revisions.map(item=>item.revision),[2,1]);
 assert.equal(f.calls[2].url,'/metaontoos-platform/data-api/records/device/d1/history');
});

test('a missing record is null, while permission and conflict errors keep their code',async()=>{
 const missing=fixture(()=>json({code:'PLATFORM_RECORD_NOT_FOUND',message:'不存在'},404));
 assert.equal(await missing.service.read('device','d1'),null);
 const denied=fixture(()=>json({code:'FORBIDDEN',message:'没有权限'},403));
 await assert.rejects(denied.service.read('device','d1'),{status:403,code:'FORBIDDEN'});
 const conflict=fixture(()=>json({code:'REVISION_CONFLICT',message:'冲突'},409));
 await assert.rejects(conflict.service.write('device',input),{status:409,code:'REVISION_CONFLICT'});
 const unsupported=fixture(()=>json({code:'PLATFORM_RECORD_DELETE_UNSUPPORTED',message:'内核无删除命令'},501));
 await assert.rejects(unsupported.service.remove('device','d1'),{status:501,code:'PLATFORM_RECORD_DELETE_UNSUPPORTED'});
});

test('responses that disagree with the request are refused instead of becoming UI facts',async()=>{
 const wrongReceipt=fixture(()=>json({...committed,receipt:{...committed.receipt,revision:9}}));
 await assert.rejects(wrongReceipt.service.write('device',input),{code:'INVALID_PLATFORM_RECORD_RESPONSE'});
 const wrongObject=fixture(()=>json({...record,objectId:'other'}));
 await assert.rejects(wrongObject.service.read('device','d1'),{code:'INVALID_PLATFORM_RECORD_RESPONSE'});
 const unordered=fixture(()=>json({objectId:'d1',typeId:'device',limit:20,truncated:false,revisions:[revision(1),revision(2)]}));
 await assert.rejects(unordered.service.history('device','d1'),{code:'INVALID_PLATFORM_RECORD_RESPONSE'});
 const fakeDelete=fixture(()=>json({deleted:true}));
 await assert.rejects(fakeDelete.service.remove('device','d1'),{code:'INVALID_PLATFORM_RECORD_RESPONSE'});
});
