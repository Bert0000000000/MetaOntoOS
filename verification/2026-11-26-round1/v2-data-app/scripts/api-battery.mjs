import {createRequire} from 'node:module';
import {mkdir, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const require=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE??'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here='D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/v2-data-app';
const shots=resolve(here,'screenshots');await mkdir(shots,{recursive:true});
const origin='http://127.0.0.1:3103';
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:960}});
const report={startedAt:new Date().toISOString(),probes:[],ui:[]};
const probe=async(tag,method,path,body)=>{
  const t0=Date.now();
  const result=await page.evaluate(async ({method,path,body})=>{
    const opts={method,credentials:'same-origin',headers:{}};
    if(body!==undefined){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(body);}
    try{
      const r=await fetch(path,opts);
      const text=await r.text();
      let json=null;try{json=JSON.parse(text);}catch{}
      return {status:r.status,headers:{apiVersion:r.headers.get('x-metaontoos-api-version'),retryAfter:r.headers.get('retry-after'),contentType:r.headers.get('content-type')},text:text.slice(0,600),json,bytes:text.length};
    }catch(e){return {error:String(e)};}
  },{method,path,body});
  report.probes.push({tag,method,path,ms:Date.now()-t0,...result});
  return result;
};
try{
  await page.goto(origin+'/metaontoos-platform/auth/dev-login',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForURL(url=>!String(url).includes('dev-login'),{timeout:30000}).catch(()=>{});
  await page.goto(origin+'/workbench',{waitUntil:'domcontentloaded',timeout:60000});
  await page.waitForLoadState('networkidle',{timeout:60000}).catch(()=>{});
  await page.waitForTimeout(2500);

  const D='/metaontoos-platform/data-api',S='/metaontoos-platform/semantic-data-api',K='/metaontoos-platform/ontology-kernel-api',A='/metaontoos-platform/application-api',AI='/metaontoos-platform/ai-api',KB='/metaontoos-platform/knowledge-api';

  // A. Data center
  const assets=await probe('assets.list','GET',D+'/assets?page=1&pageSize=5');
  await probe('assets.pageSize.max','GET',D+'/assets?page=1&pageSize=1000');
  await probe('assets.page.zero','GET',D+'/assets?page=0&pageSize=5');
  await probe('assets.page.negative','GET',D+'/assets?page=-1&pageSize=5');
  await probe('assets.pageSize.junk','GET',D+'/assets?page=1&pageSize=abc');
  const assetId=assets.json?.items?.[0]?.id;
  if(assetId){
    await probe('asset.detail','GET',D+'/assets/'+encodeURIComponent(assetId));
    await probe('asset.versions','GET',D+'/assets/'+encodeURIComponent(assetId)+'/versions');
    await probe('asset.rows','GET',D+'/assets/'+encodeURIComponent(assetId)+'/rows?page=1&pageSize=5');
    await probe('asset.impact','GET',D+'/assets/'+encodeURIComponent(assetId)+'/impact');
  }
  await probe('asset.unknown','GET',D+'/assets/does-not-exist');
  await probe('integration.connectors','GET',D+'/integration/connectors');
  const sources=await probe('integration.sources','GET',D+'/integration/sources');
  const datasets=await probe('integration.datasets','GET',D+'/integration/datasets');
  await probe('integration.schedules','GET',D+'/integration/schedules');
  await probe('integration.runs','GET',D+'/integration/runs?limit=5');
  await probe('integration.runs.limit999','GET',D+'/integration/runs?limit=999');
  await probe('integration.events','GET',D+'/integration/events?limit=5');
  await probe('governance','GET',D+'/governance?page=1&pageSize=5');
  await probe('operations','GET',D+'/operations?limit=10');
  await probe('compute.definitions','GET',D+'/compute/definitions');
  await probe('compute.runs','GET',D+'/compute/runs?limit=5');
  const services=await probe('services.list','GET',D+'/services');
  const serviceId=services.json?.items?.[0]?.id;
  if(serviceId){
    await probe('service.detail','GET',D+'/services/'+encodeURIComponent(serviceId));
    await probe('service.consumers','GET',D+'/services/'+encodeURIComponent(serviceId)+'/consumers');
    await probe('service.invocations','GET',D+'/services/'+encodeURIComponent(serviceId)+'/invocations?page=1&pageSize=5');
  }
  await probe('service.unknown','GET',D+'/services/does-not-exist');
  await probe('metrics','GET',D+'/metrics');
  await probe('serviceCalls','GET',D+'/service-calls?limit=20');
  await probe('metadata.log','GET',D+'/metadata-changes/log?limit=5');
  await probe('metadata.projects','GET',D+'/metadata-changes/projects');
  await probe('notifications','GET',D+'/notifications?limit=10');

  // C. Semantic + kernel
  const catalog=await probe('semantic.status','GET',S+'/status');
  const semCatalog=await probe('semantic.catalog','GET',S+'/catalog');
  const models=semCatalog.json?.models??[];
  const active=models.find(m=>m.workspaceActive===true)??models.find(m=>m.active===true)??models[0];
  report.semanticSummary={dataRevision:semCatalog.json?.dataRevision,authorizationRevision:semCatalog.json?.authorizationRevision,models:models.map(m=>({model:m.model,active:m.active,workspaceActive:m.workspaceActive,objectTypes:(m.objectTypes??[]).length,relationTypes:(m.relationTypes??[]).length,fieldsPerType:(m.objectTypes??[]).slice(0,3).map(t=>({id:t.id,fields:(t.properties??t.fields??[]).length,propertyNames:(t.properties??t.fields??[]).map(p=>p.id??p.name)}))}))};
  if(active){
    const mid=active.model.modelId,ver=active.model.version;
    await probe('semantic.objects','GET',S+`/objects?modelId=${encodeURIComponent(mid)}&version=${encodeURIComponent(ver)}&page=1&pageSize=5`);
    await probe('semantic.objects.pageSize51','GET',S+`/objects?modelId=${encodeURIComponent(mid)}&version=${encodeURIComponent(ver)}&page=1&pageSize=51`);
    await probe('semantic.objects.missingVersion','GET',S+`/objects?modelId=${encodeURIComponent(mid)}&version=999`);
    await probe('semantic.objects.noModel','GET',S+'/objects?version=1');
    await probe('semantic.relations','GET',S+`/relations?modelId=${encodeURIComponent(mid)}&version=${encodeURIComponent(ver)}&page=1&pageSize=5`);
    const objects=await page.evaluate(async p=>{const r=await fetch(p,{credentials:'same-origin'});return r.ok?await r.json():null;},S+`/objects?modelId=${encodeURIComponent(mid)}&version=${encodeURIComponent(ver)}&page=1&pageSize=5`).catch(()=>null);
    const objId=objects?.items?.[0]?.id;
    if(objId){await probe('semantic.object.detail','GET',S+'/objects/'+encodeURIComponent(objId)+'?revision='+(objects.items[0].revision??''));}
    await probe('semantic.paths.invalid','GET',S+`/paths?modelId=${encodeURIComponent(mid)}&version=${encodeURIComponent(ver)}&from=x&to=x`);
    await probe('kernel.models','GET',K+'/models?page=1&pageSize=10');
    await probe('kernel.model.unpublished','GET',K+`/models/${encodeURIComponent(mid)}/versions/999`);
    await probe('kernel.projection','GET',K+'/projection');
  }

  // B. Application center
  const capBody={objectId:'x',version:'1.0.0',actionId:'y',flowId:'z'};
  await probe('application.capability.invalidTarget','POST',A+'/capability',capBody);
  await probe('application.proposals.list','POST',A+'/proposals/list',{limit:20});
  await probe('application.proposals.list.badLimit','POST',A+'/proposals/list',{limit:999});
  await probe('application.proposals.create.badBody','POST',A+'/proposals',{});
  await probe('application.proposal.unknown','GET',A+'/proposals/00000000-0000-4000-8000-000000000000');
  await probe('application.proposals.list.afterBad','POST',A+'/proposals/list',{limit:5,after:'not-a-uuid'});

  // C. AI center
  await probe('ai.employees','GET',AI+'/employees');
  await probe('ai.resources','GET',AI+'/resources');
  await probe('ai.runs','GET',AI+'/runs?limit=20');
  await probe('ai.modelCredentials','GET',AI+'/model-credentials');
  const kb=await probe('knowledge.documents','GET',KB+'/documents?page=1&pageSize=20');
  await probe('knowledge.documents.page2','GET',KB+'/documents?page=2&pageSize=2');
  await probe('knowledge.search','POST',KB+'/search',{query:'设备'});
  await probe('knowledge.similar','POST',KB+'/similar',{query:'设备'});
  const docs=kb.json?.items??[];
  report.knowledgeSummary={count:docs.length,replacementTitles:docs.filter(d=>/\uFFFD/.test(d.title)).map(d=>({id:d.id,title:d.title,sourceRef:d.sourceRef})),docs:docs.map(d=>({id:d.id,title:d.title,sourceKind:d.sourceKind,chunkCount:d.chunkCount}))};

  // Cross: data service detail + invoke (read-only)
  if(serviceId){
    const detail=await page.evaluate(async p=>{const r=await fetch(p,{credentials:'same-origin'});return r.ok?await r.json():null;},D+'/services/'+encodeURIComponent(serviceId)).catch(()=>null);
    report.serviceSample=detail;
    if(detail?.status==='published'){
      const inv=await probe('service.invoke','POST',D+'/services/'+encodeURIComponent(serviceId)+'/invoke',{requestId:'audit-'+Date.now()});
      report.invocationSample=inv.json;
    }
  }
  report.dataCenterSummary={assetCount:assets.json?.items?.length,assetsTotal:assets.json?.total??assets.json?.pagination,sourceCount:sources.json?.items?.length,datasetCount:datasets.json?.items?.length,serviceCount:services.json?.items?.length,services:services.json?.items};

  await page.screenshot({path:resolve(shots,'01-workbench-after-api.png')});
}catch(e){
  report.fatal=String(e);await page.screenshot({path:resolve(shots,'01-fatal.png')}).catch(()=>{});
}finally{
  await writeFile(resolve(here,'raw','api-battery.json'),JSON.stringify(report,null,2),'utf8');
  await browser.close();
  console.log('PROBES '+report.probes.length);
  for(const p of report.probes)console.log(`${p.tag} ${p.method} ${p.path} -> ${p.status??p.error} ${p.ms}ms bytes=${p.bytes??0}`);
}
