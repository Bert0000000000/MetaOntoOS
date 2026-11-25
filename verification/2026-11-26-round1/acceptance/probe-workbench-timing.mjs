// Read-only timing probe for the workbench first screen and #44 residual stream errors.
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const require=createRequire('C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=require('playwright');
const here=dirname(fileURLToPath(import.meta.url));
const shots=resolve(here,'shots');
await mkdir(shots,{recursive:true});
const origin='http://127.0.0.1:3103';
const account=JSON.parse(await readFile('D:/Hermes/Runtime/MetaOntoOS/development/local-account.json','utf8'));
const report={probedAt:new Date().toISOString(),runtimeRevision:'0b6bbb6d1b07a06765b080d6d2409365f34fa6f4',loads:[],consoleErrors:[],wsFailures:0,http5xx:[],pageErrors:[]};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const browser=await chromium.launch({headless:true});
const page=await browser.newPage({viewport:{width:1480,height:960}});
page.on('console',message=>{
  if(message.type()!=='error')return;
  const text=message.text().slice(0,240);
  if(/WebSocket.*9230\/ingest.*403/.test(text))report.wsFailures++;
  if(report.consoleErrors.length<40)report.consoleErrors.push(text);
});
page.on('pageerror',error=>{if(report.pageErrors.length<10)report.pageErrors.push(String(error?.message??error).slice(0,300));});
page.on('response',response=>{const status=response.status();if(status>=500&&report.http5xx.length<20)report.http5xx.push({status,url:response.url().slice(0,200)});});
try{
  await page.goto(origin+'/login',{waitUntil:'domcontentloaded',timeout:60000});
  const email=page.locator('input[type="email"],input[name="email"],input[autocomplete="username"]').first();
  await email.waitFor({state:'visible',timeout:30000});
  await email.fill(account.email);
  await page.locator('input[type="password"],input[name="password"]').first().fill(account.password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForURL(url=>url.pathname.startsWith('/workbench'),{timeout:60000});
  for(const pass of [1,2]){
    const started=Date.now();
    const timeline=[];
    await page.goto(origin+'/workbench',{waitUntil:'domcontentloaded',timeout:60000});
    let visibleAt=null;
    for(let i=0;i<120;i++){
      const snapshot=await page.evaluate(()=>({centre:!!document.querySelector('button[aria-label="本体中心"]'),ready:!!document.querySelector('[data-testid="workbench-ready"]'),text:(document.body.innerText||'').replace(/\s+/g,' ').slice(0,120),loading:/Loading plugins|正在加载插件/.test(document.body.innerText||'')})).catch(()=>null);
      if(snapshot&&(snapshot.centre||snapshot.ready)){visibleAt=Date.now()-started;timeline.push({ms:visibleAt,...snapshot});break;}
      if(i%4===0)timeline.push({ms:Date.now()-started,centre:snapshot?.centre??null,loading:snapshot?.loading??null,text:snapshot?.text??null});
      await delay(250);
    }
    if(pass===1)await page.screenshot({path:resolve(shots,'20-workbench-first-paint.png')});
    await delay(1500);
    const final=await page.evaluate(()=>({url:location.href,centres:[...document.querySelectorAll('button[aria-label]')].map(b=>b.getAttribute('aria-label')).filter(Boolean).slice(0,15),text:(document.body.innerText||'').replace(/\s+/g,' ').slice(0,240)}));
    report.loads.push({pass,visibleAt,elapsed:Date.now()-started,timeline,final});
  }
  await page.screenshot({path:resolve(shots,'21-workbench-after-refresh.png')});
}catch(error){report.fatal=String(error?.stack??error);}
report.consoleErrorCount=report.consoleErrors.length;
report.wsFailures=report.wsFailures;
await writeFile(resolve(here,'probe-workbench-timing.json'),JSON.stringify(report,null,2)+'\n','utf8');
console.log(JSON.stringify(report,null,2));
await browser.close();
