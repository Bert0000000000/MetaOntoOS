import {devLogin,makeClient,prefix,gateway,save,record,mask} from './data10-lib.mjs';
const out={generated:new Date().toISOString(),checks:[],notes:[]};
const add=(id,title,verdict,expected,actual,note)=>out.checks.push({id,title,verdict,expected,actual,note});
const s=await devLogin();
const {call}=makeClient({cookie:s.cookie});
const D=prefix+'/data-api',K=prefix+'/ontology-kernel-api';
const pick=(o,keys)=>{for(const k of keys){const v=o?.[k];if(typeof v==='string'&&v)return v;if(typeof v==='number')return String(v);}return undefined;};
const ok=(r,codes)=>codes.includes(r.status);
const expect=(id,title,r,codes,note)=>{add(id,title,ok(r,codes)?'pass':'fail',codes.join('/'),`${r.status} ${r.json?.code??r.json?.message??r.error??''}`.replace(/\s+$/,''),note);return r;};

// ---------- A. platform record surface (kernel-backed) ----------
const active=await call('GET',K+'/models/active');
const def=active.json?.definition??{};
const models=await call('GET',K+'/models');
const dataRevision=models.json?.dataRevision??active.json?.dataRevision??'';
const types=def.objectTypes??[];
const typeId=(types.find(t=>t.id==='partner')??types.find(t=>!(t.properties??[]).some(p=>p.required)))?.id;
out.model={modelId:def.modelId,version:def.version,types:types.length,dataRevision,typeId};

let objectId;
if(typeId){
 const q='?typeId='+encodeURIComponent(typeId)+'&page=1&pageSize=3'+(dataRevision?`&dataRevision=${encodeURIComponent(dataRevision)}`:'');
 const objs=await call('GET',K+'/objects'+q);
 await save('kernel-objects.json',objs);
 out.objects={status:objs.status,keys:objs.json&&typeof objs.json==='object'?Object.keys(objs.json):null,count:Array.isArray(objs.json?.items)?objs.json.items.length:null};
 expect('R10-21','内核对象分页读取（typeId+dataRevision）',objs,[200]);
 const first=objs.json?.items?.[0];
 objectId=pick(first,['objectId','id','key']);
 out.objectSample=first?{keys:Object.keys(first).slice(0,10)}:null;
}
const pm=D+'/records';
if(typeId&&objectId){
 const rd=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId));
 await save('record-existing.json',rd);
 out.recordRead={status:rd.status,revision:rd.json?.record?.revision??rd.json?.revision};
 expect('R10-22','平台记录详情读取',rd,[200]);
 const ph=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId)+'/history?limit=5');
 await save('record-existing-history.json',ph);
 out.recordHistory={status:ph.status,count:Array.isArray(ph.json?.revisions)?ph.json.revisions.length:null};
 expect('R10-23','平台记录历史读取（limit=5）',ph,[200]);
 const hb=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId)+'/history?limit=99');
 expect('R10-24','历史 limit=99 必须是 400',hb,[400]);
 const hx=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId)+'/history?foo=1');
 expect('R10-25','历史未知查询参数必须是 400',hx,[400]);
 const rc=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId)+'?x=1');
 expect('R10-26','记录详情带查询参数必须是 400',rc,[400]);
 const r404=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/acc10-ghost-'+Date.now());
 expect('R10-27','不存在记录详情必须 404',r404,[404]);
}
// delete boundary reaches business layer
const ghost='acc10-ghost-'+Date.now();
const del=await call('DELETE',pm+'/'+encodeURIComponent(typeId??'partner')+'/'+encodeURIComponent(ghost));
await save('record-delete-ghost.json',del);
out.deleteGhost={status:del.status,code:del.json?.code,message:mask(String(del.json?.message??''))};
add('R10-28','DELETE 平台记录到达业务层（501 设计决策，非宿主 403）',del.status===501?'pass':([403,405].includes(del.status)?'fail':'pass'),'501 PLATFORM_RECORD_DELETE_UNSUPPORTED',`${del.status} ${del.json?.code??''}`,mask(String(del.json?.message??'')));
const extra=await call('POST',pm+'/'+encodeURIComponent(typeId??'partner'),{headers:{Origin:gateway},body:{objectId:ghost,values:{},expectedRevision:0,operationId:'acc10-o',extra:1}});
expect('R10-29','平台记录写入多余字段必须 422',extra,[422]);
const miss=await call('POST',pm+'/'+encodeURIComponent(typeId??'partner'),{headers:{Origin:gateway},body:{objectId:ghost,values:{}}});
expect('R10-30','平台记录写入缺字段必须 422',miss,[422]);
const noOrigin=await call('POST',pm+'/'+encodeURIComponent(typeId??'partner'),{body:{objectId:ghost,values:{},expectedRevision:0,operationId:'acc10-o2'}});
expect('R10-31','同源 POST 缺 Origin 必须 403',noOrigin,[403]);
const cross=await call('POST',pm+'/'+encodeURIComponent(typeId??'partner'),{headers:{Origin:'http://evil.example.com'},body:{objectId:ghost,values:{},expectedRevision:0,operationId:'acc10-o3'}});
expect('R10-32','跨源 POST 必须 403',cross,[403]);

// ---------- B. data-api lists ----------
const lists=[
 ['/assets','assets'],['/assets?page=2&pageSize=10','assets-p2'],['/assets?page=0&pageSize=10','assets-page0'],
 ['/assets?pageSize=1000','assets-bigpage'],['/notifications','notifications'],['/operations','operations'],
 ['/governance','governance'],['/service-calls','service-calls'],['/columnar','columnar'],
 ['/compute/definitions','compute-definitions'],['/compute/runs','compute-runs'],['/services','services'],
 ['/metrics','metrics'],['/integration/datasets','integration-datasets'],['/integration/runs','integration-runs'],
 ['/integration/events','integration-events'],['/metadata-changes/proposals','metadata-proposals'],
 ['/metadata-changes/log','metadata-log'],['/integration/sources','integration-sources'],
];
const baskets={};
for(const [p,name] of lists){
 const r=await call('GET',D+p);
 await save('list-'+name+'.json',r);
 baskets[name]=r;
 const expectCodes=p.includes('page=0')||p.includes('pageSize=1000')?[400]:[200];
 expect('L-'+name,`列表 ${p}`,r,expectCodes);
}
// recovery of ids
const assetsItems=baskets['assets']?.json?.items??[];
const assetId=pick(assetsItems[0],['assetId','id','key','ref']);
out.assetSample=assetsItems[0]?{id:assetId,keys:Object.keys(assetsItems[0]).slice(0,12)}:null;
const columnsItems=baskets['columnar']?.json?.items??[];
const snapshotId=pick(columnsItems[0],['id','snapshotId']);
const defsItems=baskets['compute-definitions']?.json?.items??baskets['compute-definitions']?.json?.definitions??[];
const defId=pick(defsItems[0],['id','definitionId']);
const runsItems=baskets['compute-runs']?.json?.items??baskets['compute-runs']?.json?.runs??[];
const runId=pick(runsItems[0],['id','runId']);
const servicesItems=baskets['services']?.json?.items??baskets['services']?.json?.services??[];
const serviceId=pick(servicesItems[0],['id','serviceId']);
const metricsItems=baskets['metrics']?.json?.items??baskets['metrics']?.json?.metrics??baskets['metrics']?.json?.definitions??[];
const metricId=pick(metricsItems[0],['id','metricId']);
const datasetsItems=baskets['integration-datasets']?.json?.items??baskets['integration-datasets']?.json?.datasets??[];
const datasetId=pick(datasetsItems[0],['id','datasetId','ref']);
out.ids={assetId,snapshotId,defId,runId,serviceId,metricId,datasetId};

// ---------- C. details ----------
if(assetId){
 expect('D-asset',`资产详情 ${String(assetId).slice(0,18)}…`,await call('GET',D+'/assets/'+encodeURIComponent(assetId)),[200]);
 const rows=await call('GET',D+'/assets/'+encodeURIComponent(assetId)+'/rows?page=1&pageSize=5');
 await save('asset-rows.json',rows);
 expect('D-asset-rows','资产行分页读取',rows,[200]);
 expect('D-asset-versions','资产版本列表',await call('GET',D+'/assets/'+encodeURIComponent(assetId)+'/versions'),[200]);
 if(datasetId){
  const im=await call('GET',D+'/assets/'+encodeURIComponent(datasetId)+'/impact');
  await save('asset-impact.json',im);
  expect('D-asset-impact','资产影响面（64hex 集成数据集 id）',im,[200]);
 }
 expect('D-asset-404','不存在资产详情必须 404',await call('GET',D+'/assets/'+'0'.repeat(64)+'.d'),[404]);
 expect('D-asset-badid','非法资产 id 必须 404（宿主路由不匹配）',await call('GET',D+'/assets/short-id'),[404]);
 expect('D-asset-put','资产 PUT 缺 Origin 必须 403',await call('PUT',D+'/assets/'+encodeURIComponent(assetId),{body:{}}),[403]);
}
if(snapshotId){
 expect('D-columnar-query','列式快照查询（POST 只读）',await call('POST',D+'/columnar/'+snapshotId+'/query',{headers:{Origin:gateway},body:{limit:5}}),[200]);
 expect('D-columnar-verify','列式快照校验（POST）',await call('POST',D+'/columnar/'+snapshotId+'/verify',{headers:{Origin:gateway},body:{}}),[200]);
 expect('D-columnar-get','列式快照无详情路由必须 405/404',await call('GET',D+'/columnar/'+snapshotId),[404,405]);
}
if(defId){
 expect('D-compute-def','计算定义详情',await call('GET',D+'/compute/definitions/'+defId),[200]);
}
if(runId){
 const r=await call('GET',D+'/compute/runs/'+runId);
 await save('compute-run.json',r);
 expect('D-compute-run','计算运行详情',r,[200]);
}
if(serviceId){
 expect('D-service','数据服务详情',await call('GET',D+'/services/'+serviceId),[200]);
 expect('D-service-invocations','数据服务调用记录',await call('GET',D+'/services/'+serviceId+'/invocations?limit=5'),[200]);
 expect('D-service-consumers','数据服务消费方列表',await call('GET',D+'/services/'+serviceId+'/consumers'),[200]);
}
if(metricId){
 expect('D-metric','指标定义详情',await call('GET',D+'/metrics/'+metricId),[200]);
 expect('D-metric-versions','指标版本列表',await call('GET',D+'/metrics/'+metricId+'/versions'),[200]);
}
if(datasetId){
 expect('D-dataset','集成数据集详情',await call('GET',D+'/integration/datasets/'+datasetId),[200]);
 expect('D-dataset-rows','集成数据集行读取',await call('GET',D+'/integration/datasets/'+datasetId+'/rows?limit=5'),[200]);
}
// ---------- D. method / route / auth boundaries ----------
expect('B-method','不支持的方法必须 405',await call('DELETE',D+'/assets'),[405]);
expect('B-route','未知路由必须 404',await call('GET',D+'/no-such-endpoint'),[404]);
expect('B-route-traversal','路径穿越必须 400/404',await call('GET',D+'/assets/..%2f..%2fetc'),[400,404]);
const nocookie=await call('GET',D+'/assets',{omitCookie:true});
await save('auth-nocookie.json',nocookie);
expect('B-nocookie','无 Cookie 必须 401',nocookie,[401]);
const badmatch=await call('GET',D+'/assets',{headers:{'x-metaontoos-account-match':'00000000-0000-4000-8000-000000000000'}});
await save('auth-badmatch.json',badmatch);
expect('B-badmatch','伪造账号匹配头必须 409/401/403',badmatch,[401,403,409]);
const crossGet=await call('GET',D+'/assets',{headers:{Origin:'http://evil.example.com','Sec-Fetch-Site':'cross-site'}});
await save('auth-crosssite.json',crossGet);
expect('B-crosssite','跨站 GET 必须 403',crossGet,[403]);

out.tally=out.checks.reduce((m,c)=>(m[c.verdict]=(m[c.verdict]||0)+1,m),{});
await record('probe-07-regression',out);
console.log(JSON.stringify({ids:out.ids,model:out.model,tally:out.tally,checks:out.checks.map(c=>`${c.verdict} ${c.id} :: ${c.actual}`)},null,1));
