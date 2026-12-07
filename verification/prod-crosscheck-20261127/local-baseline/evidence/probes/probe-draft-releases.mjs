// Read-only: capture object releases present on the internal draft model vs the active snapshot.
import {createRequire} from 'node:module';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const require=createRequire('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here=dirname(fileURLToPath(import.meta.url));
const origin='http://127.0.0.1:3103';
const account=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const report={probedAt:new Date().toISOString(),registration:null,active:null};
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1200,height:800}});
try{
  await page.goto(origin+'/login',{waitUntil:'networkidle',timeout:60000});
  await page.locator('input[type="email"]').first().fill(account.email);
  await page.locator('input[type="password"]').first().fill(account.password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(url=>url.pathname.startsWith('/workbench'),{timeout:90000});
  await page.waitForTimeout(1500);
  report.registration=await page.evaluate(async()=>{
    const r=await fetch('/metaontoos-platform/ontology-api/modeling/registration-context',{credentials:'include'});
    const j=await r.json();
    const m=j.model??{};
    const rel=(m.releases??[]).map(x=>({objectId:x.objectId,version:x.version,deleted:Boolean(x.deleted),publication:x.publication}));
    return {status:r.status,version:j.version,source:j.source,modelVersion:m.version,releases:rel,workingObjects:(m.working?.objects??[]).map(o=>o.id)};
  });
  report.active=await page.evaluate(async()=>{
    const out={};
    for(const version of ['auto-23','snapshot-5']){
      const r=await fetch('/metaontoos-platform/ontology-kernel-api/models/local-ontology/versions/'+version,{credentials:'include'});
      const j=await r.json();
      const d=j.definition??j;
      const rel=d?.sections?.source?.releases ?? d?.releases ?? [];
      out[version]={status:r.status,version:d.version,topKeys:Object.keys(d),releases:rel.map(x=>({objectId:x.objectId,version:x.version,deleted:Boolean(x.deleted),publication:x.publication}))};
    }
    return out;
  });
}catch(error){report.fatal=String(error?.stack??error);}
await writeFile(resolve(here,'..','probe-draft-releases-local.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify(report,null,2));
await browser.close();
