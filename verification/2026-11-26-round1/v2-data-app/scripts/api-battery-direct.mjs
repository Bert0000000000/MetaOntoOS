import {createRequire} from 'node:module';
import {readFile, writeFile} from 'node:fs/promises';
const require=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE??'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here='D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology/verification/2026-11-26-round1/v2-data-app';
const cfg=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json','utf8'));
const token=cfg.apiToken??cfg.token??cfg.hostToken;
const web='http://127.0.0.1:3103',api='http://127.0.0.1:3104';
const browser=await chromium.launch({headless:true});
const page=await browser.newPage();
await page.goto(web+'/metaontoos-platform/auth/dev-login',{waitUntil:'domcontentloaded',timeout:60000});
await page.waitForURL(u=>!String(u).includes('dev-login'),{timeout:30000}).catch(()=>{});
await page.goto(web+'/workbench',{waitUntil:'networkidle',timeout:60000}).catch(()=>{});
await page.waitForTimeout(1000);
const cookies=await page.context().cookies();await browser.close();
const session=cookies.find(c=>c.name==='metaontoos_session');
const cookieHeader=`metaontoos_session=${session.value}`;
const out={startedAt:new Date().toISOString(),sessionUser:null,probes:[]};
const getSession=async()=>{const r=await fetch(api+'/api/auth/session',{headers:{Authorization:`Bearer ${token}`,Cookie:cookieHeader,Origin:web}}).catch(()=>null);if(r&&r.ok){out.sessionUser=(await r.json()).user;}return out.sessionUser;};
await getSession();
const probe=async(tag,method,path,{body,ingress=false,headers={}}={})=>{
  const t=Date.now();
  try{
    const h={Authorization:`Bearer ${token}`,Cookie:cookieHeader,Origin:web,Accept:'application/json',...(ingress?{'x-metaontoos-application-ingress':'human'}:{}),...headers};
    if(body!==undefined)h['Content-Type']='application/json';
    const r=await fetch(api+path,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body),redirect:'error'});
    const text=await r.text();
    let json=null;try{json=JSON.parse(text);}catch{}
    const rec={tag,method,path,status:r.status,ms:Date.now()-t,bytes:text.length,apiVersion:r.headers.get('x-metaontoos-api-version'),contentType:r.headers.get('content-type'),text:text.slice(0,500),json:json??undefined};
    out.probes.push(rec);return rec;
  }catch(e){const rec={tag,method,path,error:String(e),ms:Date.now()-t};out.probes.push(rec);return rec;}
};
try{
  const assets=await probe('assets.list','GET','/api/data/assets?page=1&pageSize=5');
  const total=assets.json?.total??assets.json?.pagination?.total;
  await probe('assets.page2','GET','/api/data/assets?page=2&pageSize=2');
  await probe('assets.pageSize.51','GET','/api/data/assets?page=1&pageSize=51');
  await probe('assets.pageSize.0','GET','/api/data/assets?page=1&pageSize=0');
  await probe('assets.page.0','GET','/api/data/assets?page=0&pageSize=5');
  await probe('assets.page.junk','GET','/api/data/assets?page=abc&pageSize=5');
  await probe('assets.pageSize.1000','GET','/api/data/assets?page=1&pageSize=1000');
  const assetId=assets.json?.items?.[0]?.id;
  if(assetId){
    await probe('asset.detail','GET','/api/data/assets/'+encodeURIComponent(assetId));
    await probe('asset.versions','GET','/api/data/assets/'+encodeURIComponent(assetId)+'/versions');
    await probe('asset.rows','GET','/api/data/assets/'+encodeURIComponent(assetId)+'/rows?page=1&pageSize=5');
    await probe('asset.rows.badLimit','GET','/api/data/assets/'+encodeURIComponent(assetId)+'/rows?page=1&pageSize=100000');
    await probe('asset.impact','GET','/api/data/assets/'+encodeURIComponent(assetId)+'/impact');
  }
  await probe('asset.unknown','GET','/api/data/assets/does-not-exist');
  await probe('asset.unknown.rows','GET','/api/data/assets/does-not-exist/rows?page=1&pageSize=5');
  await probe('integration.connectors','GET','/api/data/integration/connectors');
  const sources=await probe('integration.sources','GET','/api/data/integration/sources');
  const datasets=await probe('integration.datasets','GET','/api/data/integration/datasets');
  await probe('integration.source.detail','GET','/api/data/integration/sources/'+(sources.json?.items?.[0]?.id??'x'));
  await probe('integration.schedules','GET','/api/data/integration/schedules');
  await probe('integration.runs','GET','/api/data/integration/runs?limit=5');
  await probe('integration.runs.limit0','GET','/api/data/integration/runs?limit=0');
  await probe('integration.runs.limit1000','GET','/api/data/integration/runs?limit=1000');
  await probe('integration.events','GET','/api/data/integration/events?limit=5');
  await probe('governance','GET','/api/data/governance?page=1&pageSize=5');
  await probe('governance.pageSize100','GET','/api/data/governance?page=1&pageSize=100');
  await probe('operations','GET','/api/data/operations?limit=10');
  await probe('operations.limit0','GET','/api/data/operations?limit=0');
  await probe('compute.definitions','GET','/api/data/compute/definitions');
  await probe('compute.runs','GET','/api/data/compute/runs?limit=5');
  const services=await probe('services.list','GET','/api/data/services');
  const svc=services.json?.items?.[0];
  if(svc){
    await probe('service.detail','GET','/api/data/services/'+encodeURIComponent(svc.id));
    await probe('service.consumers','GET','/api/data/services/'+encodeURIComponent(svc.id)+'/consumers');
    await probe('service.invocations','GET','/api/data/services/'+encodeURIComponent(svc.id)+'/invocations?page=1&pageSize=5');
  }
  await probe('service.unknown','GET','/api/data/services/does-not-exist');
  await probe('metrics','GET','/api/data/metrics');
  await probe('metricDefinition.unknown','GET','/api/data/metrics/does-not-exist');
  await probe('serviceCalls','GET','/api/data/service-calls?limit=5');
  await probe('metadata.log','GET','/api/data/metadata-changes/log?limit=5');
  await probe('metadata.projects','GET','/api/data/metadata-changes/projects');
  await probe('notifications','GET','/api/data/notifications?limit=10');
  await probe('records.unknown','GET','/api/data/records/unknown/unknown');
  await probe('columnar','GET','/api/data/columnar');

  // semantic service contract
  await probe('semantic.status','GET','/api/data/semantic/status');
  const catalog=await probe('semantic.catalog','GET','/api/data/semantic/catalog');
  const kernelModels=await probe('kernel.models','GET','/api/ontology/kernel/models?page=1&pageSize=50');
  out.semanticModelsSummary=(catalog.json?.models??[]).map(m=>({model:m.model,active:m.active,activeInModel:m.activeInModel,workspaceActive:m.workspaceActive,objectTypes:m.objectTypes,relationTypes:m.relationTypes}));
  out.kernelModelsSummary=(kernelModels.json?.items??[]).map(m=>({modelId:m.modelId,version:m.version,status:m.status,active:m.active,activeInModel:m.activeInModel,workspaceActive:m.workspaceActive,digest:m.digest?.slice(0,12)}));
  const candidates=(catalog.json?.models??[]).filter(m=>m.workspaceActive===true);
  const pick=candidates[0]??(catalog.json?.models??[])[0];
  if(pick){
    const mid=pick.model?.modelId,ver=pick.model?.version;
    out.pickedModel={mid,ver,workspaceActive:pick.workspaceActive,active:pick.active};
    await probe('semantic.objects','GET',`/api/data/semantic/objects?modelId=${encodeURIComponent(mid)}&version=${encodeURIComponent(ver)}&page=1&pageSize=5`);
    await probe('semantic.objects.pageSize51','GET',`/api/data/semantic/objects?modelId=${encodeURIComponent(mid)}&version=${encodeURIComponent(ver)}&page=1&pageSize=51`);
    await probe('semantic.objects.missingVersion','GET',`/api/data/semantic/objects?modelId=${encodeURIComponent(mid)}&page=1&pageSize=5`);
    await probe('semantic.objects.unpublishedVersion','GET',`/api/data/semantic/objects?modelId=${encodeURIComponent(mid)}&version=999&page=1&pageSize=5`);
    await probe('semantic.relations','GET',`/api/data/semantic/relations?modelId=${encodeURIComponent(mid)}&version=${encodeURIComponent(ver)}&page=1&pageSize=5`);
    await probe('semantic.paths.invalid','GET',`/api/data/semantic/paths?modelId=${encodeURIComponent(mid)}&version=${encodeURIComponent(ver)}&from=x&to=y`);
    await probe('semantic.paths.maxDepth9','GET',`/api/data/semantic/paths?modelId=${encodeURIComponent(mid)}&version=${encodeURIComponent(ver)}&from=x&to=y&maxDepth=9`);
    await probe('semantic.model.version','GET',`/api/ontology/kernel/models/${encodeURIComponent(mid)}/versions/${encodeURIComponent(ver)}`);
    await probe('semantic.model.unpublished','GET',`/api/ontology/kernel/models/${encodeURIComponent(mid)}/versions/999`);
    await probe('kernel.models.active','GET','/api/ontology/kernel/models/active');
  }

  // application center (trusted ingress header mimics host)
  const cap=await probe('application.capability.invalidTarget','POST','/api/application/capability',{body:{objectId:'x',version:'1.0.0',actionId:'y',flowId:'z'},ingress:true});
  const list=await probe('application.proposals.list','POST','/api/application/proposals/list',{body:{limit:20},ingress:true});
  await probe('application.proposals.list.badLimit','POST','/api/application/proposals/list',{body:{limit:999},ingress:true});
  await probe('application.proposals.create.badBody','POST','/api/application/proposals',{body:{},ingress:true});
  await probe('application.proposal.unknown','GET','/api/application/proposals/00000000-0000-4000-8000-000000000000',{ingress:true});
  await probe('application.noIngress','POST','/api/application/proposals/list',{body:{limit:5}});
  await probe('application.capability.real','POST','/api/application/capability',{body:{objectId:'partner',version:'1.0.0',actionId:'update',flowId:'default'},ingress:true});
  out.applicationCapability=cap.json;out.applicationList=list.json;

  // AI center
  await probe('ai.employees','GET','/api/ai/employees');
  await probe('ai.resources','GET','/api/ai/resources');
  await probe('ai.runs','GET','/api/ai/runs?limit=20');
  await probe('ai.runs.limit1000','GET','/api/ai/runs?limit=1000');
  await probe('ai.modelCredentials','GET','/api/ai/model-credentials');
  const emp=(await probe('ai.employee.detail','GET','/api/ai/employees/'+(out.probes.find(p=>p.tag==='ai.employees')?.json?.employees?.[0]?.id??'x')+'/versions/1')).json;
  out.employeeSample=emp;
  const kb=await probe('knowledge.documents','GET','/api/knowledge/documents?page=1&pageSize=20');
  await probe('knowledge.documents.page2','GET','/api/knowledge/documents?page=2&pageSize=2');
  await probe('knowledge.documents.pageSize0','GET','/api/knowledge/documents?page=1&pageSize=0');
  await probe('knowledge.search','POST','/api/knowledge/search',{body:{query:'设备'}});
  await probe('knowledge.search.empty','POST','/api/knowledge/search',{body:{query:''}});
  await probe('knowledge.similar','POST','/api/knowledge/similar',{body:{query:'设备'}});
  await probe('knowledge.search.missing','POST','/api/knowledge/search',{body:{}});
  const docs=kb.json?.items??[];
  out.knowledgeSummary={total:kb.json?.total,count:docs.length,fffdDocs:docs.filter(d=>/\uFFFD/.test(d.title)||/\uFFFD/.test(d.sourceRef??'')).map(d=>({id:d.id,title:d.title,sourceRef:d.sourceRef})),allDocs:docs.map(d=>({id:d.id,title:d.title,sourceKind:d.sourceKind,chunkCount:d.chunkCount}))};
  await probe('knowledge.document.unknown','GET','/api/knowledge/documents/00000000-0000-4000-8000-000000000000');
}catch(e){out.fatal=String(e);}
out.finishedAt=new Date().toISOString();
await writeFile(here+'/raw/api-battery-direct.json',JSON.stringify(out,null,2),'utf8');
console.log('PROBES '+out.probes.length);
for(const p of out.probes)console.log(`${p.tag} ${p.method} ${p.path} -> ${p.status??p.error} ${p.ms}ms bytes=${p.bytes??0}`);
console.log('FFFD '+JSON.stringify(out.knowledgeSummary?.fffdDocs));
console.log('SERVICES '+JSON.stringify(out.probes.find(p=>p.tag==='services.list')?.json));
