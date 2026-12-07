import {devLogin,makeClient,prefix,gateway,save,record,mask} from './data10-lib.mjs';
const out={generated:new Date().toISOString(),checks:[],observations:[]};
const add=(id,title,verdict,expected,actual,note)=>out.checks.push({id,title,verdict,expected,actual,note});
const session=await devLogin();
const {call}=makeClient({cookie:session.cookie});
const KERNEL=prefix+'/ontology-kernel-api';

const active=await call('GET',KERNEL+'/models/active');
await save('semantic-active.json',active);
add('R10-00','读取语义内核活动模型',active.status===200?'pass':'fail','200',`${active.status} ${active.json?.code??active.json?.message??''}`);
const model=active.json?.model??active.json?.active??active.json;
out.model={modelId:model?.modelId,version:model?.version,status:model?.status,keys:model&&typeof model==='object'?Object.keys(model).slice(0,14):null};

const list=await call('GET',KERNEL+'/models?page=1&pageSize=20');
await save('semantic-models.json',list);
out.models={status:list.status,items:Array.isArray(list.json?.models)?list.json.models.length:null,total:list.json?.total??null};
add('R10-00b','分页读取语义模型列表',list.status===200?'pass':'fail','200',`${list.status} items=${out.models.items} total=${out.models.total}`);
const noParams=await call('GET',KERNEL+'/models');
add('R10-00c','模型列表缺少分页参数必须 400',noParams.status===400?'pass':'fail','400',`${noParams.status} ${noParams.json?.message??''}`);

const mid=model?.modelId, ver=model?.version;
let types=[];
if(mid&&ver){
 const detail=await call('GET',KERNEL+'/models/'+encodeURIComponent(mid)+'/versions/'+encodeURIComponent(ver));
 await save('semantic-model-detail.json',detail);
 types=detail.json?.definition?.objectTypes??detail.json?.objectTypes??[];
 out.detail={status:detail.status,typeCount:types.length,keys:detail.json&&typeof detail.json==='object'?Object.keys(detail.json):null};
 add('R10-00d','读取模型版本定义',detail.status===200&&types.length>0?'pass':'fail','200 且含 objectTypes',`${detail.status} objectTypes=${types.length}`);
}
const simple=types.filter(t=>!(t.properties??[]).some(p=>p.required));
const chosen=simple[0]??types[0];
out.objectTypeProbe=chosen?{typeId:chosen.id,name:chosen.name,props:(chosen.properties??[]).length,required:(chosen.properties??[]).filter(p=>p.required).map(p=>p.id)}:null;

const pm=prefix+'/data-api/records';
if(chosen){
 const objectId='acc10-temp-'+Date.now();
 const write=await call('POST',pm+'/'+encodeURIComponent(chosen.id),{headers:{Origin:gateway},body:{objectId,values:{},expectedRevision:0,operationId:'acc10-op-'+Date.now()}});
 await save('record-write.json',write);
 out.recordWrite={status:write.status,code:write.json?.code,message:mask(String(write.json?.message??''))};
 add('R10-01','写入临时平台记录',[200,422,409].includes(write.status)?'pass':'fail','200 或 422/409',`${write.status} ${write.json?.code??''}`,mask(String(write.json?.message??'')));
 if(write.status===200){
  const read=await call('GET',pm+'/'+encodeURIComponent(chosen.id)+'/'+encodeURIComponent(objectId));
  await save('record-read.json',read);
  out.recordRead={status:read.status,revision:read.json?.record?.revision};
  add('R10-02','读回临时平台记录',read.status===200?'pass':'fail','200',`${read.status} revision=${read.json?.record?.revision}`);
  const hist=await call('GET',pm+'/'+encodeURIComponent(chosen.id)+'/'+encodeURIComponent(objectId)+'/history?limit=5');
  await save('record-history.json',hist);
  add('R10-03','读取平台记录历史',hist.status===200?'pass':'fail','200',`${hist.status} revisions=${hist.json?.revisions?.length??''}`);
  const bad=await call('GET',pm+'/'+encodeURIComponent(chosen.id)+'/'+encodeURIComponent(objectId)+'/history?limit=99');
  await save('record-history-badlimit.json',bad);
  add('R10-04','历史 limit 越界必须 400',bad.status===400?'pass':'fail','400',`${bad.status} ${bad.json?.code??''}`);
 }
 const del=await call('DELETE',pm+'/'+encodeURIComponent(chosen.id)+'/'+encodeURIComponent(objectId));
 await save('record-delete.json',del);
 out.recordDelete={status:del.status,code:del.json?.code,message:mask(String(del.json?.message??''))};
 add('R10-05','DELETE 平台记录到达业务层（非宿主 403）',del.status!==403&&del.status!==405?'pass':'fail','业务层应答',`${del.status} ${del.json?.code??''} ${mask(String(del.json?.message??''))}`,'501 PLATFORM_RECORD_DELETE_UNSUPPORTED 属已记录设计决策（内核无删除命令）');
 const badType=await call('GET',pm+'/no-such-type/acc10-unknown');
 await save('record-badtype.json',badType);
 add('R10-06','未知对象类型读取必须 404/422',[404,422].includes(badType.status)?'pass':'fail','404/422',`${badType.status} ${badType.json?.code??''}`);
 const unknown=await call('GET',pm+'/'+encodeURIComponent(chosen.id)+'/acc10-unknown-object');
 await save('record-unknown.json',unknown);
 add('R10-07','读取不存在记录必须 404',unknown.status===404?'pass':'fail','404',`${unknown.status} ${unknown.json?.code??''}`);
 const extra=await call('POST',pm+'/'+encodeURIComponent(chosen.id),{headers:{Origin:gateway},body:{objectId:'acc10-x',values:{},expectedRevision:0,operationId:'acc10-o',extra:1}});
 await save('record-write-extra.json',extra);
 add('R10-08','写入多余字段必须 422',extra.status===422?'pass':'fail','422',`${extra.status} ${extra.json?.code??''}`);
}
await record('probe-04b-records',out);
console.log(JSON.stringify({activeStatus:active.status,model:out.model,models:out.models,detail:out.detail,objectTypeProbe:out.objectTypeProbe,recordWrite:out.recordWrite,recordRead:out.recordRead,recordDelete:out.recordDelete,checks:out.checks.map(c=>`${c.verdict} ${c.id} :: ${c.actual}`)},null,1));
