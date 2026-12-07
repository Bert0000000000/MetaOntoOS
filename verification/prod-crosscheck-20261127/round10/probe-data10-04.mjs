import {devLogin,makeClient,prefix,gateway,save,record,mask} from './data10-lib.mjs';
const out={generated:new Date().toISOString(),checks:[],observations:[]};
const add=(id,title,verdict,expected,actual,note)=>out.checks.push({id,title,verdict,expected,actual,note});
const session=await devLogin();
const {call}=makeClient({cookie:session.cookie});
const SEM=prefix+'/semantic-data-api';

const models=await call('GET',SEM+'/models');
await save('semantic-models.json',models);
out.models={status:models.status,code:models.json?.code,keys:models.json&&typeof models.json==='object'?Object.keys(models.json):null,items:Array.isArray(models.json?.items)?models.json.items.length:null};
const list=models.json?.items??[];
out.modelSample=list.slice(0,5);
const active=list.find(m=>m.active===true)??list[0];
let types=[];
if(active){
 const ver=await call('GET',SEM+'/models/'+encodeURIComponent(active.modelId)+'/versions/'+encodeURIComponent(active.version));
 await save('semantic-model-version.json',ver);
 types=(ver.json?.definition?.objectTypes??ver.json?.model?.objectTypes??[]);
 out.activeModel={modelId:active.modelId,version:active.version,status:ver.status,typeCount:types.length,typeIds:types.map(t=>t.id).slice(0,15)};
}else add('R10-00','读取活动模型','blocked','语义接口返回模型列表','models 不可读: '+models.status);

// Prefer a type with no required properties so a temp record can be created without inventing values.
const simple=types.filter(t=>!(t.properties??[]).some(p=>p.required));
const chosen=simple[0]??types[0];
out.objectTypeProbe=chosen?{typeId:chosen.id,properties:(chosen.properties??[]).length,required:(chosen.properties??[]).filter(p=>p.required).map(p=>p.id)}:null;

// ---- platform record write / read / history / delete boundaries ----
const pm=prefix+'/data-api/records';
if(chosen){
 const objectId='acc10-temp-'+Date.now();
 const write=await call('POST',pm+'/'+encodeURIComponent(chosen.id),{headers:{Origin:gateway},body:{objectId,values:{},expectedRevision:0,operationId:'acc10-op-'+Date.now()}});
 await save('record-write.json',write);
 out.recordWrite={status:write.status,code:write.json?.code,message:mask(String(write.json?.message??''))};
 add('R10-01','平台记录写入边界（空值应被模型校验拒绝或按类型接受）',[200,422,409].includes(write.status)?'pass':'fail','200 或 422/409',`${write.status} ${write.json?.code??''}`,write.status===200?'该对象类型无必填属性，写入成功，随后用 DELETE 清理':'');
 if(write.status===200){
  const read=await call('GET',pm+'/'+encodeURIComponent(chosen.id)+'/'+encodeURIComponent(objectId));
  await save('record-read.json',read);
  out.recordRead={status:read.status,revision:read.json?.record?.revision??read.json?.revision};
  add('R10-02','平台记录读回',read.status===200?'pass':'fail','200',`${read.status} revision=${read.json?.record?.revision??read.json?.revision}`);
  const hist=await call('GET',pm+'/'+encodeURIComponent(chosen.id)+'/'+encodeURIComponent(objectId)+'/history?limit=5');
  await save('record-history.json',hist);
  add('R10-03','平台记录历史读取',hist.status===200?'pass':'fail','200',`${hist.status} revisions=${hist.json?.revisions?.length??''}`);
  const badLimit=await call('GET',pm+'/'+encodeURIComponent(chosen.id)+'/'+encodeURIComponent(objectId)+'/history?limit=99');
  await save('record-history-badlimit.json',badLimit);
  add('R10-04','历史读取 limit 越界必须 400/422',[400,422].includes(badLimit.status)?'pass':'fail','400/422',`${badLimit.status} ${badLimit.json?.code??''}`);
 }
 const del=await call('DELETE',pm+'/'+encodeURIComponent(chosen.id)+'/'+encodeURIComponent(objectId));
 await save('record-delete.json',del);
 out.recordDelete={status:del.status,code:del.json?.code,message:mask(String(del.json?.message??''))};
 add('R10-05','DELETE 平台记录到达业务层（非宿主 403）',del.status!==403&&del.status!==405?'pass':'fail','业务层应答（5xx/4xx 业务码），不得为宿主 403',`${del.status} code=${del.json?.code??''}`,del.status===501?'内核无 delete 命令，显式 501 并注明需扩展 Command+ADR':'');

 // ---- record read: unknown ids ----
 const unknownRead=await call('GET',pm+'/'+encodeURIComponent(chosen.id)+'/acc10-unknown-object');
 await save('record-unknown.json',unknownRead);
 add('R10-06','读取不存在的平台记录必须 404',unknownRead.status===404?'pass':'fail','404',`${unknownRead.status} ${unknownRead.json?.code??''}`);
 const badType=await call('GET',pm+'/no-such-type/acc10-unknown');
 await save('record-badtype.json',badType);
 add('R10-07','未知对象类型必须 404/422',[404,422].includes(badType.status)?'pass':'fail','404/422',`${badType.status} ${badType.json?.code??''}`);
 // write with an extra field must be rejected by the strict input contract
 if(chosen){
  const extra=await call('POST',pm+'/'+encodeURIComponent(chosen.id),{headers:{Origin:gateway},body:{objectId:'acc10-x',values:{},expectedRevision:0,operationId:'acc10-o',extra:1}});
  await save('record-write-extra.json',extra);
  add('R10-08','平台记录写入多余字段必须 422',extra.status===422?'pass':'fail','422',`${extra.status} ${extra.json?.code??''}`);
 }
}
await record('probe-04-records',out);
console.log(JSON.stringify({models:out.models,activeModel:out.activeModel,objectTypeProbe:out.objectTypeProbe,recordWrite:out.recordWrite,recordRead:out.recordRead,recordDelete:out.recordDelete,checks:out.checks.map(c=>`${c.verdict} ${c.id} ${c.title} :: ${c.actual}`)},null,1));
