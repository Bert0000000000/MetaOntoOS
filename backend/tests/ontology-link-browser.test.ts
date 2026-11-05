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


test('browser reviews upload and conversation linkage, restores mappings and retries a committed unknown response',async()=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw Error('Disposable-workspace mutation opt-in required');
 const config={...await readConfig(),legacyModeling:{mode:'writable' as const},workspaceId:'test-link-browser-'+randomUUID(),auth:undefined},scope=config.workspaceId;
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),ontology=new OntologyRepository(config);
 const require=createRequire(import.meta.url),integration=createRequire(new URL('../../integrations/dsh-workbench/package.json',import.meta.url));
 const {chromium}=require('../../docs/prototypes/tests/browser-runtime.cjs');
 const app=await createApp(config,{objectStore:memoryObjectStore().store});let browser:any,host:ReturnType<typeof createServer>|undefined;
 const csv='id,amount,status\n001,120000.10,unpaid\n002,80000,unpaid\n003,150000,paid\n004,100000,unpaid\n005,100001,unpaid';
 const property=(id:string,type='string',origin='source')=>({id,key:id,name:id,type,origin,required:true,description:''});
 const object={id:'orders',key:'orders',name:'订单',parentId:'',identifier:'订单号',description:'preserve',lifecycle:[],semanticRefs:[],properties:[property('order-id'),property('amount','number'),property('status'),property('review-status','string','platform')]};
 try{
  await shared.load();let snapshot=await ontology.load();snapshot=await ontology.saveModel({...snapshot.model,working:{...snapshot.model.working,objects:[object]}},snapshot.revision);await app.listen(0,'127.0.0.1');
  const server=app.getHttpAdapter().getInstance();
  const request=async(method:string,url:string,payload?:any)=>{const r=await server.inject({method:method as any,url,headers:{authorization:'Bearer '+config.apiToken},payload});assert.equal(r.statusCode,200,r.body);return r.json();};
  const ids:string[]=[];
  for(const entry of ['upload','conversation']){
   let task=await request('POST','/api/ontology/recognition/tasks',{entry,files:[{name:entry+'-orders.csv',base64:Buffer.from(csv).toString('base64')}]});
   const file=task.files[0],candidate={id:'candidate-'+entry,kind:'object',definition:{...object,id:'candidate-orders-'+entry,properties:object.properties.slice(0,3).map(p=>({...p,id:'candidate-'+p.id}))},evidence:[{fileId:file.id,sha256:file.sha256,location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:3},quote:'id\tamount\tstatus',kind:'inference',explanation:'header'}],rationale:'review',questions:[]};
   task=await request('POST',`/api/ontology/recognition/tasks/${task.id}/candidates`,{revision:task.revision,result:{candidates:[candidate],questions:[],execution:{provider:'browser-fixture',model:'controlled',runId:randomUUID()}}});
   await request('POST','/api/data/registrations',{requestId:randomUUID(),taskId:task.id,taskRevision:task.revision,modelRevision:(await ontology.load()).revision,files:[{fileId:file.id,sheets:['CSV'],includeDocument:false}]});ids.push(task.id);
  }
  const bundle=integration('esbuild').buildSync({stdin:{resolveDir:fileURLToPath(new URL('../../frontend/packages/workbench/src',import.meta.url)),loader:'tsx',contents:`
   import React,{useRef,useState,useEffect} from 'react';import {createRoot} from 'react-dom/client';
   import {RecognitionReview} from './features/ontology/recognition/RecognitionReview.tsx';import './features/ontology/recognition/recognition.css';
   import {WorkbenchUIProvider} from './ui/WorkbenchUI.tsx';import {createHttpRecognitionService} from './services/http-recognition-service.ts';import {createHttpOntologyServices} from './services/http-ontology-service.ts';
   const service=createHttpRecognitionService(),ontology=createHttpOntologyServices().ontology,Button=({variant,size,icon,...props})=><button {...props}/>;
   function App(){const background=useRef(null),[snapshot,setSnapshot]=useState(null),[open,setOpen]=useState(true);useEffect(()=>{ontology.load().then(setSnapshot)},[]);return <WorkbenchUIProvider value={{Button,Input:'input',Icon:'span'}}><div ref={background}><button onClick={()=>setOpen(true)}>打开审核</button></div>{open&&snapshot&&<RecognitionReview taskId={new URLSearchParams(location.search).get('task')} service={service} ontology={ontology} snapshot={snapshot} onSnapshot={setSnapshot} onClose={()=>setOpen(false)} background={background} returnFocus={null} sessionId="synthetic-local-test-account"/>}</WorkbenchUIProvider>;}createRoot(document.getElementById('root')).render(<App/>);
  `},bundle:true,platform:'browser',format:'iife',write:false,outfile:'client.js',define:{'process.env.NODE_ENV':'"production"'}});
  const js=bundle.outputFiles.find((f:any)=>f.path.endsWith('.js'))!.text,css=bundle.outputFiles.find((f:any)=>f.path.endsWith('.css'))!.text;
  // @ts-ignore production host modules are JavaScript
  const {createDataApiHandler}=await import('../../integrations/dsh-workbench/src/data-api-host.mjs');
  // @ts-ignore production host modules are JavaScript
  const {createOntologyApiHandler}=await import('../../integrations/dsh-workbench/src/ontology-api-host.mjs');
  let origin='';const options={config:{origin:await app.getUrl(),token:config.apiToken},authorize:(req:any)=>req.headers.cookie?.includes('fixture-connection=current')?undefined:401,origin:()=>origin};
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

  let lose=true;const requests:any[]=[];
  await page.route('**/metaontoos-platform/ontology-api/recognition/tasks/*/adopt',async(route:any)=>{requests.push(route.request().postDataJSON());const response=await route.fetch();if(lose){lose=false;assert.equal(response.status(),200);await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'fixture committed response lost'})});}else await route.fulfill({response});});
  for(const [index,id] of ids.entries()){
   await page.goto(origin+'/?task='+id,{waitUntil:'networkidle'});
   await page.getByRole('button',{name:'编辑候选 订单',exact:true}).click();
   await page.getByLabel('采纳方式 订单',{exact:true}).selectOption('link-existing');await page.getByLabel('关联目标对象',{exact:true}).selectOption('orders');
   await page.getByLabel('CSV 来源标识',{exact:true}).selectOption('id');
   for(const [name,field] of [['order-id','id'],['amount','amount'],['status','status']]){
    await page.getByLabel('CSV '+name+' 源字段',{exact:true}).selectOption(field);await page.getByLabel('CSV '+name+' 目标属性',{exact:true}).selectOption(name);
   }
   await page.getByLabel('采纳 订单',{exact:true}).check();
   await page.getByRole('button',{name:'保存草稿并关闭',exact:true}).click();await page.getByRole('button',{name:'打开审核',exact:true}).click();
   await page.getByRole('button',{name:'编辑候选 订单',exact:true}).click();assert.equal(await page.getByLabel('关联目标对象',{exact:true}).inputValue(),'orders');assert.equal(await page.getByLabel('CSV amount 目标属性',{exact:true}).inputValue(),'amount');
   await page.getByLabel('已核对模型变化',{exact:true}).check();await page.getByRole('button',{name:'确认审核，下一步',exact:true}).click();
   await page.getByText('1 个关联已有对象',{exact:true}).waitFor();await page.getByRole('button',{name:'确认入库 (1)',exact:true}).click();
   if(index===0){await page.getByText('fixture committed response lost',{exact:true}).waitFor();await page.getByRole('button',{name:'确认入库 (1)',exact:true}).click();}
   await page.getByText('已完成审核 1 项。',{exact:true}).waitFor();
  }
  assert.deepEqual(requests[0],requests[1]);assert.equal(requests.length,3);
  const saved=await ontology.load();assert.deepEqual(saved.model.working.objects,[object]);assert.equal(saved.model.working.bindings.length,1);assert.equal(saved.model.releases.length,0);assert.deepEqual(errors,[]);
  const [counts]=await admin`select (select count(*)::int from metaontoos_ontology.recognition_data_sets where workspace_id=${scope}) as datasets,(select count(*)::int from metaontoos_ontology.recognition_data_rows where workspace_id=${scope}) as rows`;assert.deepEqual(counts,{datasets:1,rows:5});
  const output=fileURLToPath(new URL('../../.superpowers/sdd/2026-10-20-acceptance-loop/task-5-browser/',import.meta.url));await mkdir(output,{recursive:true});await page.screenshot({path:output+'completed.png',fullPage:true});await context.close();
 }finally{
  await browser?.close();host?.closeAllConnections();if(host)await new Promise<void>(resolve=>host!.close(()=>resolve()));await app.close();await ontology.close();await shared.close();
  try{await admin.begin(async tx=>{await tx`delete from metaontoos_data.asset_settings where workspace_id=${scope}`;for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','draft_history','model_history','objects','drafts'])await tx.unsafe('delete from metaontoos_ontology.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_ontology.workspaces where id=${scope}`;for(const table of ['history','secrets'])await tx.unsafe('delete from metaontoos_shared.'+table+' where workspace_id=$1',[scope]);await tx`delete from metaontoos_shared.workspaces where id=${scope}`;});}finally{await admin.end();}
 }
});
