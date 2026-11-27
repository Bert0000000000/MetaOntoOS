// Read-only round-2 probe: materialized objects, mapping receipt, bound-object modes.
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const require=createRequire('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here=dirname(fileURLToPath(import.meta.url));
const origin='http://127.0.0.1:3103';
const account=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:960}});
await page.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:60000});
await page.locator('input[type="email"],input[name="email"]').first().fill(account.email);
await page.locator('input[type="password"],input[name="password"]').first().fill(account.password);
await page.locator('button[type="submit"]').first().click();
await page.waitForURL(url=>!url.pathname.startsWith('/login'),{timeout:60000});
await page.goto(origin+'/workbench',{waitUntil:'domcontentloaded',timeout:60000});

const out={probedAt:new Date().toISOString()};
const call=async(name,path,init)=>{
  const started=Date.now();
  try{
    const response=await page.evaluate(async ({path,init})=>{
      const r=await fetch(path,{credentials:'same-origin',...init});
      const text=await r.text();
      let body=null;try{body=JSON.parse(text);}catch{body=text.slice(0,2000);}
      return {status:r.status,headers:{'cache-control':r.headers.get('cache-control'),'x-content-type-options':r.headers.get('x-content-type-options')},body};
    },{path,init});
    out[name]={...response,ms:Date.now()-started};
  }catch(error){out[name]={error:String(error?.message??error)};}
};

await call('activeModel','/metaontoos-platform/ontology-kernel-api/models/active');
await call('directory','/metaontoos-platform/ontology-kernel-api/models?page=1&pageSize=20');
await call('mappingRun','/metaontoos-platform/semantic-data-api/mapping/runs/669e7554-b7be-4644-b129-4701c18c5714');
await call('mappingCoverage','/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=eab6c3e47f44d37ad2cd6cd21859ef420653944b347c6058acd7b9e6a4e1ab61.t.54mp5paZ');
await call('objectsPage','/metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=23.1&page=1&pageSize=5');
await call('objectsMaterial','/metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=23.1&typeId=object-poc-material&page=1&pageSize=5');
await call('objectsSecondPage','/metaontoos-platform/semantic-data-api/objects?modelId=local-ontology&version=23.1&page=2&pageSize=5');
await call('relations','/metaontoos-platform/semantic-data-api/relations?modelId=local-ontology&version=23.1&page=1&pageSize=5');
const asset='eab6c3e47f44d37ad2cd6cd21859ef420653944b347c6058acd7b9e6a4e1ab61';
await call('assetDetail',`/metaontoos-platform/data-api/assets/${asset}`);
await call('assetRows',`/metaontoos-platform/data-api/assets/${asset}/rows?page=1&pageSize=5`);
for(const p of [1,2,3])await call('assetList'+p,`/metaontoos-platform/data-api/assets?page=${p}&pageSize=50`);

const first=out.objectsPage?.body?.items?.[0];
if(first?.objectId){
  await call('objectDetail','/metaontoos-platform/semantic-data-api/objects/'+encodeURIComponent(first.objectId));
  const request={objectId:first.objectId,mode:'published',version:'23.1'};
  await call('boundPublishedV231','/metaontoos-platform/ontology-api/objects/query',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({request})});
  await call('boundPublishedNoVersion','/metaontoos-platform/ontology-api/objects/query',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({request:{objectId:first.objectId,mode:'published'}})});
  await call('boundDraft','/metaontoos-platform/ontology-api/objects/query',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({request:{objectId:first.objectId,mode:'draft'}})});
}
for(const [name,objectId] of [['inventory','object-poc-inventory'],['warehouse','object-poc-warehouse'],['material','object-poc-material']]){
  await call('boundDraft_'+name,'/metaontoos-platform/ontology-api/objects/query',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({request:{objectId,mode:'draft'}})});
  await call('boundPublished_'+name,'/metaontoos-platform/ontology-api/objects/query',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({request:{objectId,mode:'published',version:'23.1'}})});
}
await call('assetDetailFull','/metaontoos-platform/data-api/assets/eab6c3e47f44d37ad2cd6cd21859ef420653944b347c6058acd7b9e6a4e1ab61.t.54mp5paZ');
await call('assetRowsFull','/metaontoos-platform/data-api/assets/eab6c3e47f44d37ad2cd6cd21859ef420653944b347c6058acd7b9e6a4e1ab61.t.54mp5paZ/rows?page=1&pageSize=5');
await writeFile(resolve(here,'probe-round2.json'),JSON.stringify(out,null,2)+'\n','utf8');
console.log(JSON.stringify({
  probedAt:out.probedAt,
  active:out.activeModel?.body?.definition?.version,
  mappingRun:{status:out.mappingRun?.status,runStatus:out.mappingRun?.body?.status,receipt:out.mappingRun?.body?.receipt,revision:out.mappingRun?.body?.revision},
  coverage:{status:out.mappingCoverage?.status,body:out.mappingCoverage?.body?.status,issueCount:out.mappingCoverage?.body?.issueCount},
  objects:{status:out.objectsPage?.status,total:out.objectsPage?.body?.pagination?.total,firstType:first?.type,firstSource:first?.source,detailStatus:out.objectDetail?.status},
  bound:{publishedV231:{status:out.boundPublishedV231?.status,code:out.boundPublishedV231?.body?.code,rows:out.boundPublishedV231?.body?.rows?.length},publishedNoVersion:{status:out.boundPublishedNoVersion?.status,code:out.boundPublishedNoVersion?.body?.code},draft:{status:out.boundDraft?.status,code:out.boundDraft?.body?.code,rows:out.boundDraft?.body?.rows?.length,totalRows:out.boundDraft?.body?.totalRows}},
  relations:{status:out.relations?.status,total:out.relations?.body?.pagination?.total},
  asset:{status:out.assetDetail?.status,rowCount:out.assetDetail?.body?.rowCount,sourceName:out.assetDetail?.body?.sourceName,rowsStatus:out.assetRows?.status,rows:out.assetRows?.body?.items?.length},
},null,2));
await browser.close();
