import {devLogin,makeClient,prefix,gateway,save,record,mask} from './data10-lib.mjs';
const out={generated:new Date().toISOString(),checks:[]};
const add=(id,title,verdict,expected,actual,note)=>out.checks.push({id,title,verdict,expected,actual,note});
const session=await devLogin();
const {call}=makeClient({cookie:session.cookie});
const K=prefix+'/ontology-kernel-api',D=prefix+'/data-api';

// active model -> a stable object type to read
const active=await call('GET',K+'/models/active');
const def=active.json?.definition??{};
out.model={modelId:def.modelId,version:def.version,types:(def.objectTypes??[]).length};
const demo=(def.objectTypes??[]).find(t=>/^object-create-/.test(t.id)&&!(t.properties??[]).some(p=>p.required));
const partner=(def.objectTypes??[]).find(t=>t.id==='partner');
const typeId=(partner??demo)?.id;
out.typeId=typeId;

// list a page of objects of that type (kernel read)
const objs=await call('GET',K+'/objects?typeId='+encodeURIComponent(typeId)+'&page=1&pageSize=3&dataRevision='+encodeURIComponent(active.json?.dataRevision??''));
await save('kernel-objects.json',objs);
out.objects={status:objs.status,keys:objs.json&&typeof objs.json==='object'?Object.keys(objs.json):null,items:Array.isArray(objs.json?.items)?objs.json.items.length:null};
add('R10-09','内核对象分页读取',objs.status===200?'pass':'fail','200',`${objs.status} items=${out.objects.items}`);
const first=objs.json?.items?.[0];
const objectId=first?.objectId??first?.id;
out.objectSample=first?{keys:Object.keys(first)}:null;

const pm=D+'/records';
if(typeId&&objectId){
 const rd=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId));
 await save('record-existing.json',rd);
 out.recordRead={status:rd.status,keys:rd.json&&typeof rd.json==='object'?Object.keys(rd.json):null,revision:rd.json?.record?.revision??rd.json?.revision};
 add('R10-10','读取既有平台记录',rd.status===200?'pass':'fail','200',`${rd.status} ${JSON.stringify(out.recordRead.keys)}`);
 const h=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId)+'/history');
 await save('record-existing-history.json',h);
 out.recordHistory={status:h.status,count:Array.isArray(h.json?.revisions)?h.json.revisions.length:h.json?.revisions};
 add('R10-11','读取既有平台记录历史（无 limit 参数）',h.status===200?'pass':'fail','200',`${h.status} revisions=${JSON.stringify(h.json?.revisions)?.slice(0,60)}`);
 const hb=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId)+'/history?limit=99');
 await save('record-history-badlimit.json',hb);
 add('R10-12','历史 limit=99 必须 400',hb.status===400?'pass':'fail','400',`${hb.status} ${hb.json?.code??hb.json?.message??''}`);
 const hq=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId)+'/history?limit=1');
 await save('record-history-limit1.json',hq);
 add('R10-13','历史 limit=1 合法',hq.status===200?'pass':'fail','200',`${hq.status}`);
 const hf=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId)+'/history?foo=1');
 add('R10-14','历史未知查询参数必须 400',hf.status===400?'pass':'fail','400',`${hf.status} ${hf.json?.code??''}`);
}

const ghost='acc10-ghost-'+Date.now();
if(typeId){
 const del=await call('DELETE',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(ghost));
 await save('record-delete-ghost.json',del);
 out.deleteGhost={status:del.status,code:del.json?.code,message:mask(String(del.json?.message??''))};
 add('R10-15','DELETE 不存在的平台记录到业务层（非宿主 403）',!([403,405].includes(del.status))?'pass':'fail','业务层应答 4xx/5xx 业务码',`${del.status} ${del.json?.code??''} ${mask(String(del.json?.message??''))}`,'501 PLATFORM_RECORD_DELETE_UNSUPPORTED=已记录设计决策');
 const badType=await call('DELETE',pm+'/no-such-type/'+encodeURIComponent(ghost));
 await save('record-delete-badtype.json',badType);
 add('R10-16','DELETE 未知类型的记录',!([403,405].includes(badType.status))?'pass':'fail','业务层应答',`${badType.status} ${badType.json?.code??''}`);
}
// write boundaries that must never mutate: extra field / missing keys / wrong revision shape
if(typeId){
 const extra=await call('POST',pm+'/'+encodeURIComponent(typeId),{headers:{Origin:gateway},body:{objectId:ghost,values:{},expectedRevision:0,operationId:'acc10-o',extra:1}});
 await save('record-write-extra.json',extra);
 add('R10-17','写入多余字段必须 422',extra.status===422?'pass':'fail','422',`${extra.status} ${extra.json?.code??''}`);
 const missing=await call('POST',pm+'/'+encodeURIComponent(typeId),{headers:{Origin:gateway},body:{objectId:ghost,values:{}}});
 await save('record-write-missing.json',missing);
 add('R10-18','写入缺字段必须 422',missing.status===422?'pass':'fail','422',`${missing.status} ${missing.json?.code??''}`);
 const noOrigin=await call('POST',pm+'/'+encodeURIComponent(typeId),{body:{objectId:ghost,values:{},expectedRevision:0,operationId:'acc10-o2'}});
 await save('record-write-noorigin.json',noOrigin);
 add('R10-19','同源 POST 缺 Origin 必须 403',noOrigin.status===403?'pass':'fail','403',`${noOrigin.status} ${noOrigin.json?.code??''}`);
 const cross=await call('POST',pm+'/'+encodeURIComponent(typeId),{headers:{Origin:'http://evil.example.com'},body:{objectId:ghost,values:{},expectedRevision:0,operationId:'acc10-o3'}});
 add('R10-20','跨源 POST 必须 403',cross.status===403?'pass':'fail','403',`${cross.status} ${cross.json?.code??''}`);
}
await record('probe-06-records',out);
console.log(JSON.stringify({model:out.model,typeId:out.typeId,objects:out.objects,objectSample:out.objectSample,recordRead:out.recordRead,recordHistory:out.recordHistory,deleteGhost:out.deleteGhost,checks:out.checks.map(c=>`${c.verdict} ${c.id} :: ${c.actual}`)},null,1));
