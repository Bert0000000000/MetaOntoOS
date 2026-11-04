import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:http';
import {once} from 'node:events';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {OntologyRepository} from '../src/ontology/repository.ts';
import {memoryObjectStore} from './helpers/memory-object-store.ts';

test('browser uploads and registers five persisted rows, recovers lost success and opens conversation task',async()=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw Error('Disposable-workspace mutation opt-in required');
 const config={...await readConfig(),workspaceId:'test-registration-browser-'+randomUUID(),auth:undefined},scope=config.workspaceId;
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),ontology=new OntologyRepository(config);
 const require=createRequire(import.meta.url),integration=createRequire(new URL('../../integrations/dsh-workbench/package.json',import.meta.url));
 const {chromium}=require('../../docs/prototypes/tests/browser-runtime.cjs');
 const app=await createApp(config,{objectStore:memoryObjectStore().store});let browser:any,host:ReturnType<typeof createServer>|undefined;
 const csv='id,amount,status\n001,120000,unpaid\n002,80000,unpaid\n003,150000,paid\n004,100000,unpaid\n005,100001,unpaid';
 try{
  await shared.load();await app.listen(0,'127.0.0.1');
  const created=await app.getHttpAdapter().getInstance().inject({method:'POST',url:'/api/ontology/recognition/tasks',headers:{authorization:'Bearer '+config.apiToken},payload:{entry:'conversation',files:[{name:'conversation-orders.csv',base64:Buffer.from(csv).toString('base64')}]}});assert.equal(created.statusCode,200,created.body);const conversation=created.json();
  const bundle=integration('esbuild').buildSync({stdin:{resolveDir:fileURLToPath(new URL('../../frontend/packages/workbench/src',import.meta.url)),loader:'tsx',contents:`
   import React from 'react'; import {createRoot} from 'react-dom/client';
   import {DataPage} from './features/data/DataPage.tsx'; import './features/data/data.css';
   import {WorkbenchUIProvider} from './ui/WorkbenchUI.tsx';
   import {createHttpDataService} from './services/http-data-service.ts';import {createHttpRecognitionService} from './services/http-recognition-service.ts';import {createHttpOntologyServices} from './services/http-ontology-service.ts';
   const Button=({variant,size,icon,...props})=><button {...props}/>;
   const Modal=({children,onClose,title,open})=>open?<div role="dialog" aria-label={title} style={{position:'fixed',inset:'5%',zIndex:100,overflow:'auto',background:'white',padding:24,border:'1px solid #ccc'}}><h2>{title}</h2><button onClick={onClose}>关闭文件登记</button>{children}</div>:null;
   createRoot(document.getElementById('root')).render(<WorkbenchUIProvider value={{Button,Input:'input',Modal,Icon:'span'}}><DataPage service={createHttpDataService()} recognition={createHttpRecognitionService()} ontology={createHttpOntologyServices().ontology} recoveryKey="disposable-browser-account"/></WorkbenchUIProvider>);
  `},bundle:true,platform:'browser',format:'iife',write:false,outfile:'client.js',define:{'process.env.NODE_ENV':'"production"'}});
  const js=bundle.outputFiles.find((f:any)=>f.path.endsWith('.js'))!.text,css=bundle.outputFiles.find((f:any)=>f.path.endsWith('.css'))!.text;
  // @ts-ignore production host modules are JavaScript
  const {createDataApiHandler}=await import('../../integrations/dsh-workbench/src/data-api-host.mjs');
  // @ts-ignore production host modules are JavaScript
  const {createOntologyApiHandler}=await import('../../integrations/dsh-workbench/src/ontology-api-host.mjs');
  let origin='',dropSuccess=true;const options={config:{origin:await app.getUrl(),token:config.apiToken},authorize:(req:any)=>req.headers.cookie?.includes('fixture-connection=current')?undefined:401,origin:()=>origin};
  const data=createDataApiHandler(options),onto=createOntologyApiHandler(options);
  host=createServer((req,res)=>{
   if(req.url?.startsWith('/metaontoos-platform/data-api/')){
    void data(req,res);return;
   }
   if(req.url?.startsWith('/metaontoos-platform/ontology-api/')){void onto(req,res);return;}
   if(req.url==='/client.js'){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(js);return;}
   if(req.url==='/client.css'){res.writeHead(200,{'Content-Type':'text/css'});res.end(css);return;}
   if(req.url==='/favicon.ico'){res.writeHead(204);res.end();return;}
   res.writeHead(200,{'Content-Type':'text/html'});res.end('<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/client.css"><div id="root" style="height:100vh"></div><script src="/client.js"></script></html>');
  });host.listen(0,'127.0.0.1');await once(host,'listening');origin='http://127.0.0.1:'+(host.address() as {port:number}).port;
  browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1440,height:1000}});await context.addCookies([{name:'fixture-connection',value:'current',url:origin}]);const page=await context.newPage();const errors:string[]=[];page.on('pageerror',(e:Error)=>errors.push(e.message));
  await page.route('**/metaontoos-platform/data-api/registrations',async(route:any)=>{const response=await route.fetch();if(dropSuccess){dropSuccess=false;assert.equal(response.status(),200);await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Fixture lost successful receipt after commit',code:'RESPONSE_LOST'})});}else await route.fulfill({response});});
  await page.goto(origin,{waitUntil:'networkidle'});await page.getByRole('button',{name:'上传与登记',exact:true}).click();
  await page.getByLabel('选择数据文件').setInputFiles({name:'orders.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});await page.getByRole('button',{name:'上传并解析',exact:true}).click();
  await page.getByText('CSV · 已保存 5 行',{exact:false}).waitFor();await page.getByRole('button',{name:'登记为本体来源',exact:true}).click();
  await page.getByText('登记结果未知；',{exact:false}).waitFor({timeout:5000}).catch(async()=>{throw Error(await page.locator('body').innerText());});
  const [first]=await admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${scope} and payload->>'entry'='upload'`;assert.equal(first.payload.registrations.length,1);const requestId=first.payload.registrations[0].result.requestId;
  await page.getByRole('button',{name:'关闭文件登记',exact:true}).click();await page.getByRole('button',{name:'上传与登记',exact:true}).click();await page.getByRole('button',{name:'重试原登记请求',exact:true}).click();await page.getByText('已读回确认：来源已登记。',{exact:false}).waitFor();
  const [retried]=await admin`select payload from metaontoos_ontology.recognition_tasks where workspace_id=${scope} and id=${first.payload.id}`;assert.equal(retried.payload.registrations.length,1);assert.equal(retried.payload.registrations[0].result.requestId,requestId);
  await page.locator('[name="registration-task-id"]').fill(conversation.id);await page.getByRole('button',{name:'打开任务',exact:true}).click();await page.getByRole('heading',{name:'对话附件 · '+conversation.id,exact:true}).waitFor();await page.getByRole('button',{name:'登记为本体来源',exact:true}).click();await page.getByText('已读回确认：来源已登记。',{exact:false}).waitFor();
  const snapshot=await ontology.load();assert.equal(snapshot.model.working.objects.length,0);assert.equal((snapshot.model.sources as any[]).length,1);assert.deepEqual((snapshot.model.sources as any[])[0].entities[0].records,[]);
  const [counts]=await admin`select (select count(*)::int from metaontoos_ontology.recognition_data_sets where workspace_id=${scope}) as datasets,(select count(*)::int from metaontoos_ontology.recognition_data_rows where workspace_id=${scope}) as rows`;assert.deepEqual(counts,{datasets:1,rows:5});assert.deepEqual(errors,[]);
  const output=fileURLToPath(new URL('../../.superpowers/sdd/2026-10-20-acceptance-loop/task-4-browser/',import.meta.url));await mkdir(output,{recursive:true});await page.screenshot({path:output+'desktop.png',fullPage:true});await page.setViewportSize({width:390,height:844});await page.screenshot({path:output+'mobile.png',fullPage:true});await context.close();
 }finally{
  await browser?.close();host?.closeAllConnections();if(host)await new Promise<void>(resolve=>host!.close(()=>resolve()));await app.close();await ontology.close();await shared.close();
  try{await admin.begin(async tx=>{await tx`delete from metaontoos_data.asset_settings where workspace_id=${scope}`;for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;for(const table of ['history','secrets'])await tx.unsafe('delete from metaontoos_shared.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});}finally{await admin.end();}
 }
});
