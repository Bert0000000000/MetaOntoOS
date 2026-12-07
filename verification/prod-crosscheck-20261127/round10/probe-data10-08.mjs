import {devLogin,makeClient,prefix,gateway,save,record,mask} from './data10-lib.mjs';
const out={generated:new Date().toISOString(),checks:[],notes:[]};
const add=(id,title,verdict,expected,actual,note)=>out.checks.push({id,title,verdict,expected,actual,note});
const s=await devLogin();
const {call}=makeClient({cookie:s.cookie});
const D=prefix+'/data-api',K=prefix+'/ontology-kernel-api',SEM=prefix+'/semantic-data-api';
const pick=(o,keys)=>{for(const k of keys){const v=o?.[k];if(typeof v==='string'&&v)return v;if(typeof v==='number')return String(v);}return undefined;};
const expect=(id,title,r,codes,note)=>{const v=codes.includes(r.status)?'pass':'fail';add(id,title,v,codes.join('/'),`${r.status} ${r.json?.code??r.json?.message??r.error??''}`.trim(),note);return r;};

// ---------- A. kernel model + objects (read) ----------
const active=await call('GET',K+'/models/active');
const def=active.json?.definition??{};
const models=await call('GET',K+'/models');
const dataRevision=models.json?.dataRevision??'';
const modelId=def.modelId,version=def.version;
const types=def.objectTypes??[];
const typeId=(types.find(t=>t.id==='partner')??types.find(t=>!(t.properties??[]).some(p=>p.required)))?.id;
out.model={modelId,version,types:types.length,dataRevision,typeId};
expect('R10-40','活动模型读取',active,[200]);
expect('R10-41','模型列表分页读取',models,[200]);
let objectId;
if(typeId){
 const qs=[`modelId=${encodeURIComponent(modelId)}`,`version=${encodeURIComponent(version)}`,'page=1','pageSize=3',`typeId=${encodeURIComponent(typeId)}`];
 if(dataRevision)qs.push('dataRevision='+encodeURIComponent(dataRevision));
 const objs=await call('GET',SEM+'/objects?'+qs.join('&'));
 await save('kernel-objects.json',objs);
 out.objects={status:objs.status,keys:objs.json&&typeof objs.json==='object'?Object.keys(objs.json):null,count:Array.isArray(objs.json?.items)?objs.json.items.length:null};
 expect('R10-42','内核对象分页（modelId+version+typeId 必填组合）',objs,[200]);
 objectId=pick(objs.json?.items?.[0],['objectId','id','key']);
 out.objectSample=objs.json?.items?.[0]?{keys:Object.keys(objs.json.items[0]).slice(0,10)}:null;
 expect('R10-43','内核对象缺少 modelId/version 必须 400',await call('GET',SEM+'/objects?page=1&pageSize=2&typeId='+encodeURIComponent(typeId??'partner')),[400]);
}

// ---------- B. platform records ----------
const pm=D+'/records';
if(typeId&&objectId){
 const rd=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId));
 await save('record-existing.json',rd);
 out.recordRead={status:rd.status,keys:rd.json&&typeof rd.json==='object'?Object.keys(rd.json):null};
 expect('R10-44','平台记录详情读取',rd,[200]);
 const ph=await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId)+'/history?limit=5');
 await save('record-existing-history.json',ph);
 expect('R10-45','平台记录历史 limit=5',ph,[200]);
 expect('R10-46','历史 limit=99 必须 400',await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId)+'/history?limit=99'),[400]);
 expect('R10-47','历史未知参数必须 400',await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId)+'/history?foo=1'),[400]);
 expect('R10-48','记录详情带查询参数必须 400',await call('GET',pm+'/'+encodeURIComponent(typeId)+'/'+encodeURIComponent(objectId)+'?x=1'),[400]);
 expect('R10-49','不存在记录必须 404',await call('GET',pm+'/'+encodeURIComponent(typeId)+'/acc10-ghost-'+Date.now()),[404]);
}
const ghost='acc10-ghost-'+Date.now();
const tid=typeId??'partner';
const delGhost=await call('DELETE',pm+'/'+encodeURIComponent(tid)+'/'+encodeURIComponent(ghost));
await save('record-delete-ghost.json',delGhost);
out.deleteGhost={status:delGhost.status,code:delGhost.json?.code,message:mask(String(delGhost.json?.message??''))};
add('R10-50','DELETE 平台记录到达业务层（501 设计决策，非宿主 403）',delGhost.status===501?'pass':([403,405].includes(delGhost.status)?'fail':'pass'),'501 PLATFORM_RECORD_DELETE_UNSUPPORTED',`${delGhost.status} ${delGhost.json?.code??''}`,mask(String(delGhost.json?.message??'')));
expect('R10-51','写入多余字段必须 422',await call('POST',pm+'/'+encodeURIComponent(tid),{headers:{Origin:gateway},body:{objectId:ghost,values:{},expectedRevision:0,operationId:'acc10-o',extra:1}}),[422]);
expect('R10-52','写入缺字段必须 422',await call('POST',pm+'/'+encodeURIComponent(tid),{headers:{Origin:gateway},body:{objectId:ghost,values:{}}}),[422]);
expect('R10-53','同源 POST 缺 Origin 必须 403',await call('POST',pm+'/'+encodeURIComponent(tid),{body:{objectId:ghost,values:{},expectedRevision:0,operationId:'acc10-o2'}}),[403]);
expect('R10-54','跨源 POST 必须 403',await call('POST',pm+'/'+encodeURIComponent(tid),{headers:{Origin:'http://evil.example.com'},body:{objectId:ghost,values:{},expectedRevision:0,operationId:'acc10-o3'}}),[403]);
expect('R10-55','记录删除带查询参数必须 400（宿主），后端为 422',await call('DELETE',pm+'/'+encodeURIComponent(tid)+'/'+encodeURIComponent(ghost)+'?x=1'),[400]);

// ---------- C. data-api lists ----------
const baskets={};
const lists=[['/assets','assets'],['/assets?page=2&pageSize=10','assets-p2'],['/assets?page=0&pageSize=10','assets-page0'],
 ['/assets?pageSize=1000','assets-bigpage'],['/notifications','notifications'],['/operations','operations'],
 ['/governance','governance'],['/service-calls','service-calls'],['/columnar','columnar'],['/columnar?sourceKind=compute-result','columnar-compute'],
 ['/columnar?sourceKind=bogus','columnar-bogus'],['/compute/definitions','compute-definitions'],['/compute/runs','compute-runs'],
 ['/services','services'],['/metrics','metrics'],['/integration/datasets','integration-datasets'],
 ['/integration/runs','integration-runs'],['/integration/events','integration-events'],
 ['/metadata-changes/proposals','metadata-proposals'],['/metadata-changes/log','metadata-log'],['/integration/sources','integration-sources']];
for(const [p,name] of lists){
 const r=await call('GET',D+p);await save('list-'+name+'.json',r);baskets[name]=r;
 const bad=p.includes('page=0')||p.includes('pageSize=1000')||p.includes('sourceKind=bogus');
 expect('L-'+name,`列表 ${p}`,r,bad?[400]:[200]);
}
const assetsItems=baskets['assets']?.json?.items??[];
const assetId=pick(assetsItems[0],['assetId','id','key']);
const snapshotId=pick(baskets['columnar']?.json?.items?.[0],['id']);
const defId=pick((baskets['compute-definitions']?.json?.items??baskets['compute-definitions']?.json?.definitions??[])[0],['id','definitionId']);
const runId=pick((baskets['compute-runs']?.json?.items??baskets['compute-runs']?.json?.runs??[])[0],['id','runId']);
const serviceId=pick((baskets['services']?.json?.items??baskets['services']?.json?.services??[])[0],['id','serviceId']);
const metricId=pick((baskets['metrics']?.json?.items??baskets['metrics']?.json?.metrics??baskets['metrics']?.json?.definitions??[])[0],['id','metricId']);
const dsItems=baskets['integration-datasets']?.json?.items??baskets['integration-datasets']?.json?.datasets??[];
const enabledDs=dsItems.find(x=>!x?.disabled&&x?.status!=='disabled'&&x?.status!=='retired')??dsItems[0];
const datasetId=pick(enabledDs,['id','datasetId','ref']);
out.ids={assetId,snapshotId,defId,runId,serviceId,metricId,datasetId,assetCount:assetsItems.length,snapshotCount:baskets['columnar']?.json?.items?.length};
out.assetSample=assetsItems[0]?{keys:Object.keys(assetsItems[0]).slice(0,12)}:null;

// ---------- D. details ----------
if(assetId){
 expect('D-asset','资产详情',await call('GET',D+'/assets/'+encodeURIComponent(assetId)),[200]);
 const rows=await call('GET',D+'/assets/'+encodeURIComponent(assetId)+'/rows?page=1&pageSize=5');
 await save('asset-rows.json',rows);
 expect('D-asset-rows','资产行 page/pageSize',rows,[200]);
 expect('D-asset-versions','资产版本列表',await call('GET',D+'/assets/'+encodeURIComponent(assetId)+'/versions'),[200]);
 if(datasetId){
  const im=await call('GET',D+'/assets/'+encodeURIComponent(datasetId)+'/impact');
  await save('asset-impact.json',im);
  expect('D-asset-impact','资产影响面（64hex 集成数据集）',im,[200]);
 }
 expect('D-asset-404','不存在资产必须 404',await call('GET',D+'/assets/'+'0'.repeat(64)+'.d'),[404]);
 expect('D-asset-badid','非法资产 id 宿主不匹配路由必须 404',await call('GET',D+'/assets/short-id'),[404]);
 expect('D-asset-put','资产 PUT 缺 Origin 必须 403',await call('PUT',D+'/assets/'+encodeURIComponent(assetId),{body:{}}),[403]);
}
if(snapshotId){
 expect('D-columnar-query','列式查询（空查询体）',await call('POST',D+'/columnar/'+snapshotId+'/query',{headers:{Origin:gateway},body:{}}),[200]);
 expect('D-columnar-query-page','列式查询（page/pageSize）',await call('POST',D+'/columnar/'+snapshotId+'/query',{headers:{Origin:gateway},body:{page:1,pageSize:2}}),[200]);
 expect('D-columnar-query-bad','列式查询不支持的 limit 参数必须 422',await call('POST',D+'/columnar/'+snapshotId+'/query',{headers:{Origin:gateway},body:{limit:5}}),[422]);
 expect('D-columnar-verify','列式校验（空体）',await call('POST',D+'/columnar/'+snapshotId+'/verify',{headers:{Origin:gateway},body:{}}),[200]);
 expect('D-columnar-get','列式快照无 GET 详情路由必须 405',await call('GET',D+'/columnar/'+snapshotId),[405]);
 expect('D-columnar-del-query','列式删除带查询参数必须 400（宿主）',await call('DELETE',D+'/columnar/'+snapshotId+'?x=1'),[400]);
}
if(defId){
 expect('D-compute-def','计算定义详情',await call('GET',D+'/compute/definitions/'+defId),[200]);
 expect('D-compute-def-query','计算定义详情带查询参数必须 422',await call('GET',D+'/compute/definitions/'+defId+'?x=1'),[422]);
}
if(runId){const r=await call('GET',D+'/compute/runs/'+runId);await save('compute-run.json',r);expect('D-compute-run','计算运行详情',r,[200]);}
if(serviceId){
 expect('D-service','数据服务详情',await call('GET',D+'/services/'+serviceId),[200]);
 expect('D-service-invocations','服务调用记录 page/pageSize',await call('GET',D+'/services/'+serviceId+'/invocations?page=1&pageSize=5'),[200]);
 expect('D-service-invocations-limit','服务调用记录 limit 参数必须 400',await call('GET',D+'/services/'+serviceId+'/invocations?limit=5'),[400]);
 expect('D-service-consumers','服务消费方列表',await call('GET',D+'/services/'+serviceId+'/consumers'),[200]);
}
if(metricId){
 expect('D-metric','指标定义详情',await call('GET',D+'/metrics/'+metricId),[200]);
 expect('D-metric-versions','指标版本列表',await call('GET',D+'/metrics/'+metricId+'/versions'),[200]);
}
if(datasetId){
 expect('D-dataset','集成数据集详情',await call('GET',D+'/integration/datasets/'+datasetId),[200]);
 const dr=await call('GET',D+'/integration/datasets/'+datasetId+'/rows?page=1&pageSize=5');
 await save('dataset-rows.json',dr);
 expect('D-dataset-rows','集成数据集行 page/pageSize（可能因停用 409）',dr,[200,409]);
}

// ---------- E. boundaries ----------
expect('B-method','不支持方法必须 405',await call('DELETE',D+'/assets'),[405]);
expect('B-route','未知路由必须 404',await call('GET',D+'/no-such-endpoint'),[404]);
expect('B-traversal','路径穿越必须 400/404',await call('GET',D+'/assets/..%2f..%2fetc'),[400,404]);
const nocookie=await call('GET',D+'/assets',{omitCookie:true});
await save('auth-nocookie.json',nocookie);
expect('B-nocookie','无 Cookie 必须 401',nocookie,[401]);
const badmatch=await call('GET',D+'/assets',{headers:{'x-metaontoos-account-match':'00000000-0000-4000-8000-000000000000'}});
await save('auth-badmatch.json',badmatch);
expect('B-badmatch','伪造账号匹配头必须拒绝',badmatch,[401,403,409]);
const crossGet=await call('GET',D+'/assets',{headers:{'Origin':'http://evil.example.com','Sec-Fetch-Site':'cross-site'}});
await save('auth-crosssite.json',crossGet);
expect('B-crosssite','跨站 GET 必须 403',crossGet,[403]);
expect('B-createcolumnar','POST /columnar 空体必须 422',await call('POST',D+'/columnar',{headers:{Origin:gateway},body:{}}),[422]);
expect('B-export-nourl','资产列式导出非法 id 必须 404',await call('POST',D+'/assets/short-id/columnar',{headers:{Origin:gateway},body:{}}),[404]);

out.tally=out.checks.reduce((m,c)=>(m[c.verdict]=(m[c.verdict]||0)+1,m),{});
await record('probe-08-regression',out);
console.log(JSON.stringify({ids:out.ids,model:out.model,tally:out.tally,failures:out.checks.filter(c=>c.verdict!=='pass').map(c=>`${c.verdict} ${c.id} :: ${c.actual} (期望 ${c.expected})`)},null,1));
