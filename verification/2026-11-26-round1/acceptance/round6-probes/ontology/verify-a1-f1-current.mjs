import fs from 'node:fs';
const account=JSON.parse(fs.readFileSync('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const {chromium}=await import('file:///C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs');
const BASE='http://127.0.0.1:3103';
const out={startedAt:new Date().toISOString(),checks:{},verdict:false};
const browser=await chromium.launch({headless:true});
const page=await browser.newPage();
async function call(path){return page.evaluate(async path=>{const r=await fetch(`/metaontoos-platform${path}`,{credentials:'same-origin'});const text=await r.text();let body;try{body=JSON.parse(text)}catch{body=text.slice(0,1000)}return{status:r.status,body}},path)}
try{
  await page.goto(`${BASE}/login`,{waitUntil:'domcontentloaded'});
  await page.locator('input[type=email]').fill(account.email);
  await page.locator('input[type=password]').fill(account.password);
  await page.getByRole('button',{name:/登录|工作台/}).click();
  await page.waitForURL('**/workbench',{timeout:60000,waitUntil:'commit'});
  await page.waitForTimeout(2000);
  const a1=await call('/ontology-kernel-api/models/acceptance-r6-a1-20261125234631/versions/1?revision=1');
  const a1dir=await call('/ontology-kernel-api/models');
  const f1=await call('/ontology-kernel-api/models/acceptance-r6-f1-20261126000349/versions/1?revision=3');
  const catalog=await call('/semantic-data-api/catalog');
  const objects=await call('/semantic-data-api/objects?modelId=acceptance-r6-f1-20261126000349&version=1&typeId=object-f4cad2e8-7009-4fe7-81e2-c70c4c7dc118');
  const active=await call('/ontology-kernel-api/models/active');
  const f1Entry=catalog.body?.items?.find?.(x=>x.model?.modelId==='acceptance-r6-f1-20261126000349'&&x.model?.version==='1');
  const a1Entry=a1dir.body?.items?.find?.(x=>x.modelId==='acceptance-r6-a1-20261125234631'&&x.version==='1');
  out.checks.a1={status:a1.status,revision:a1.body?.revision,digest:a1.body?.digest,statusValue:a1.body?.status,objectTypes:a1.body?.definition?.objectTypes?.length,entry:a1Entry};
  out.checks.f1={status:f1.status,revision:f1.body?.revision,digest:f1.body?.digest,statusValue:f1.body?.status,objectTypes:f1.body?.definition?.objectTypes?.length,relationTypes:f1.body?.definition?.relationTypes?.length,entry:f1Entry};
  out.checks.catalog={status:catalog.status,entryFound:Boolean(f1Entry),itemCount:catalog.body?.items?.length};
  out.checks.objects={status:objects.status,itemCount:objects.body?.items?.length,modelDigest:objects.body?.model?.digest};
  out.checks.active={status:active.status,modelId:active.body?.modelId,version:active.body?.version,revision:active.body?.revision,digest:active.body?.digest};
  out.verdict=a1.status===200&&f1.status===200&&catalog.status===200&&Boolean(f1Entry)&&objects.status===200&&out.checks.a1.digest==='1808ab26c490de5bb70bacd0dbcc9519229b7b875879d80f6f16fecc66ff2d6b'&&f1.body?.digest==='7934e389d166a4227f861d0f6a51aafae578601ad8f2509ecc81e1f3cab20368'&&f1Entry?.model?.digest===f1.body?.digest;
}catch(error){out.error=String(error?.stack??error)}finally{
  out.finishedAt=new Date().toISOString();
  fs.mkdirSync('verification/2026-11-26-round1/acceptance/round6-probes/ontology',{recursive:true});
  fs.writeFileSync('verification/2026-11-26-round1/acceptance/round6-probes/ontology/a1-f1-current.json',JSON.stringify(out,null,2)+'\n');
  console.log(JSON.stringify(out,null,2));
  await browser.close();
}
