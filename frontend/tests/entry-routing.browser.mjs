import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import {dshRuntimePatch} from '../../integrations/dsh-workbench/src/dsh-runtime-patch.mjs';
import {featureIds} from '../../integrations/dsh-workbench/src/dsh-runtime-config.mjs';
import {dismissNativeSetup} from '../../integrations/dsh-workbench/scripts/browser-support.mjs';

// Routing acceptance uses actual website and dsh builds with an owned HTTP
// identity fixture. It never contacts a real Auth provider or business database.
const root=resolve(import.meta.dirname,'../..'),integration=resolve(root,'integrations/dsh-workbench');
const directory='.local/entry-routing-'+randomUUID(),runtimeRoot=resolve(integration,directory);
const websiteRoot=resolve(runtimeRoot,'website'),output=resolve(root,'.local/entry-routing/verification');
const require=createRequire(resolve(integration,'.local/package.json'));
const browserRequire=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=browserRequire('playwright');
const {initProfile}=await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-app-boot')).href);
const user={id:'routing-admin',principalId:'routing-person',email:'routing@example.test',label:'入口验收账号'};
const session=()=>({user,capabilities:{dshAdmin:true},expiresAt:new Date(Date.now()+3600000).toISOString()});
const password='Owned-Routing-Fixture-Only-1!',cookie='metaontoos_session=routing-fixture';
const report={scope:'Local routing with real website/dsh and synthetic HTTP identity; no provider or database writes',checks:[],pageErrors:[],assetFailures:[]};
let live=false,child,browser,page,log='';
const backend=createServer(async(req,res)=>{
  let raw='';for await(const chunk of req)raw+=chunk;
  const send=(status,value,headers={})=>{res.writeHead(status,{'Content-Type':'application/json',...headers});res.end(JSON.stringify(value));};
  const allowed=live&&req.headers.cookie===cookie;
  if(req.url==='/api/auth/config')return send(200,{mode:'account',bootstrapRequired:false,bootstrapEmail:user.email});
  if(req.url==='/api/auth/login'){
    const input=JSON.parse(raw);if(input.email!==user.email||input.password!==password)return send(401,{message:'账号或密码不正确。'});
    live=true;return send(200,session(),{'Set-Cookie':cookie+'; Path=/; HttpOnly; SameSite=Lax'});
  }
  if(req.url==='/api/auth/logout'){live=false;return send(200,{ok:true},{'Set-Cookie':'metaontoos_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'});}
  if(req.url==='/api/auth/session')return send(allowed?200:401,allowed?session():{message:'请先登录。'});
  if(req.url==='/api/auth/accounts')return send(allowed?200:401,allowed?{accounts:[user]}:{message:'请先登录。'});
  if(req.url==='/api/internal/dsh/config')return send(200,{version:1,flags:Object.fromEntries(featureIds.map(id=>[id,true]))});
  if(req.url==='/api/internal/dsh/brand')return send(200,{brand:{platformName:'HuntianOS',headline:'探索未至之境',badge:'预览版',iconSvg:'',wordmarkSvg:''}});
  return send(503,{message:'入口验收未连接业务数据库。'});
});
const listen=async server=>{server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port;};
const portServer=createServer(),port=await listen(portServer);await new Promise(done=>portServer.close(done));
const origin='http://127.0.0.1:'+port;
report.origin=origin;
async function check(name,run){await run();report.checks.push({name,passed:true});console.log('PASS '+name);}
async function layout(page){const size=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));assert.ok(size.scroll<=size.width+1,JSON.stringify(size));}
async function goto(current,url){await current.evaluate(()=>window.stop()).catch(()=>{});await current.goto(url,{waitUntil:'domcontentloaded'});}
async function openHome(){await page.getByTestId('metaontoos-home').waitFor();await dismissNativeSetup(page);await page.getByTestId('metaontoos-home').click();await page.getByTestId('platform-home').waitFor();}
async function build(args,cwd,env=process.env){const childBuild=spawn(process.execPath,args,{cwd,env,windowsHide:true,stdio:'inherit'});assert.equal((await once(childBuild,'exit'))[0],0,'Isolated routing build failed');}
async function stopNative(){if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}}
try{
  await mkdir(output,{recursive:true});
  await Promise.all([
    build([resolve(root,'frontend/node_modules/vite/bin/vite.js'),'build','--outDir',websiteRoot],resolve(root,'frontend/apps/website')),
    build([resolve(integration,'scripts/build.mjs'),'--platform','--client-only'],root,{...process.env,METAONTOOS_PLATFORM_DIR:directory}),
  ]);
  await readFile(resolve(websiteRoot,'index.html'));await readFile(resolve(runtimeRoot,'plugin/client.js'));
  const backendPort=await listen(backend),privateFile=resolve(runtimeRoot,'routing-api.json');
  await writeFile(privateFile,JSON.stringify({port:backendPort,apiToken:'owned-routing-fixture-transport-token-only',workspaceId:'routing-fixture',operatorId:'routing-fixture',auth:{}}));
  const home=resolve(runtimeRoot,'home');initProfile(resolve(home,'profiles/web'),['@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app']);
  const patch=resolve(runtimeRoot,'routing.patch.yml');
  await writeFile(patch,dshRuntimePatch()+`- id: web-runtime
  config:
    openBrowser: false
    printUrl: false
    surfaceContext: false
- id: ui-settings-models
  config:
    credentialOnboarding: false
- id: workspace-controller
  config:
    documentsDirectory: ${JSON.stringify(resolve(runtimeRoot,'documents'))}
- insert:
    - id: metaontoos-workbench
      name: ${JSON.stringify(pathToFileURL(resolve(runtimeRoot,'plugin/host.mjs')).href)}
`);
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(?:path|systemroot|windir|temp|tmp|comspec|pathext|userprofile|appdata|localappdata|home)$/i.test(key)));
  Object.assign(env,{DSH_HOME:home,METAONTOOS_PLATFORM_INSTANCE:'true',METAONTOOS_PLATFORM_DIR:directory,METAONTOOS_ONTOLOGY_CONFIG:privateFile,METAONTOOS_WEBSITE_ROOT:websiteRoot});
  child=spawn(process.execPath,[resolve(integration,'.local/node_modules/@deepseek-ai/dsh/lib/bin.js'),'--profile','web','--patch',patch,'--host','127.0.0.1','--port',String(port),'--no-open'],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  child.stdout.on('data',part=>{log+=part;});child.stderr.on('data',part=>{log+=part;});
  let ready=false;
  for(let attempt=0;attempt<150;attempt++){
    if(child.exitCode!==null||child.signalCode!==null)break;
    try{ready=(await fetch(origin+'/login',{signal:AbortSignal.timeout(500)})).ok;}catch{}
    if(ready)break;await delay(200);
  }
  assert.ok(ready,'Owned official dsh did not start; inspect startup.log');
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',reducedMotion:'reduce'});
  page=await context.newPage();page.setDefaultTimeout(15000);
  page.on('pageerror',error=>report.pageErrors.push(error.message));
  page.on('console',message=>{if(message.type()==='error')(report.consoleErrors??=[]).push(message.text().replace(/token=[^&\s]+/g,'token=[redacted]'));});
  page.on('response',response=>{if(['script','stylesheet'].includes(response.request().resourceType())&&response.status()>=400)report.assetFailures.push({path:new URL(response.url()).pathname,status:response.status()});});
  const website=()=>page.getByRole('heading',{name:/^为企业，构建\s*可行动的硅基大脑。$/});
  await check('anonymous root renders the official site at / and its login link opens /login',async()=>{
    await goto(page,origin+'/');await website().waitFor();await layout(page);
    assert.equal(new URL(page.url()).pathname,'/');
    await page.screenshot({path:resolve(output,'website-desktop.png')});
    await page.getByRole('link',{name:'登录平台',exact:true}).click();await page.getByRole('heading',{name:'登录平台',exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,'/login');await layout(page);await page.screenshot({path:resolve(output,'login-desktop.png')});
    await page.getByRole('link',{name:'返回官网',exact:true}).click();await website().waitFor();assert.equal(new URL(page.url()).pathname,'/');
  });
  await check('anonymous workbench entry asks for login and wrong credentials stay on the login page',async()=>{
    await page.locator('.hero-actions').getByRole('link',{name:'进入工作台',exact:true}).click();
    await page.getByLabel('工作邮箱',{exact:true}).fill(user.email);assert.equal(new URL(page.url()).pathname,'/login');
    await page.getByLabel('密码',{exact:true}).fill('incorrect-fixture');await page.getByRole('button',{name:'登录并进入工作台',exact:true}).click();
    await page.getByRole('alert').waitFor();assert.equal(new URL(page.url()).pathname,'/login');
  });
  await check('login completes official cookie exchange at /workbench and real native assets load',async()=>{
    await page.getByLabel('密码',{exact:true}).fill(password);await page.getByRole('button',{name:'登录并进入工作台',exact:true}).click();
    await page.waitForURL(url=>url.pathname==='/workbench'&&!url.search);
    await openHome();
    assert.equal(new URL(page.url()).search,'');await layout(page);await page.screenshot({path:resolve(output,'workbench-desktop.png')});
  });
  await check('signed-in users still see the website at / and re-enter the workbench without logging in again',async()=>{
    await goto(page,origin+'/');await website().waitFor();assert.equal(new URL(page.url()).pathname,'/');
    await page.locator('.hero-actions').getByRole('link',{name:'进入工作台',exact:true}).click();await openHome();
    assert.equal(new URL(page.url()).pathname,'/workbench');await page.evaluate(()=>window.stop()).catch(()=>{});await page.reload({waitUntil:"domcontentloaded"});await openHome();
  });
  await check('embedded official site returns to the same workbench document',async()=>{
    await page.evaluate(()=>{window.entryRoutingDocument='mounted';});
    await page.getByRole('link',{name:'官方网站',exact:true}).click();
    const frame=page.frameLocator('iframe[title="HuntianOS 官方网站"]');await frame.getByRole('heading',{name:/^为企业，构建\s*可行动的硅基大脑。$/}).waitFor();
    await frame.locator('.hero-actions').getByRole('link',{name:'进入工作台',exact:true}).click();await page.getByTestId('platform-home').waitFor();
    assert.equal(new URL(page.url()).pathname,'/workbench');assert.equal(await page.evaluate(()=>window.entryRoutingDocument),'mounted');
  });
  await check('legacy website and login URLs stay usable and logout returns to canonical /login',async()=>{
    await goto(page,origin+'/website/');await website().waitFor();
    await goto(page,origin+'/website/login');await page.getByRole('heading',{name:'登录平台',exact:true}).waitFor();
    await goto(page,origin+'/workbench');await openHome();
    await page.locator('.moo-home__account-trigger').click();await page.getByRole('button',{name:'退出登录',exact:true}).click();
    await page.waitForURL('**/login');await page.getByLabel('工作邮箱',{exact:true}).waitFor();
    await goto(page,origin+'/workbench/');await page.getByLabel('工作邮箱',{exact:true}).waitFor();assert.equal(new URL(page.url()).pathname,'/login');
  });
  const mobile=await browser.newContext({viewport:{width:390,height:844},locale:'zh-CN',reducedMotion:'reduce'}),phone=await mobile.newPage();
  await check('390px website and login retain usable navigation and no horizontal overflow',async()=>{
    await phone.goto(origin+'/');await phone.locator('.hero-actions').waitFor();await layout(phone);await phone.screenshot({path:resolve(output,'website-mobile.png')});
    await phone.getByRole('link',{name:'登录平台',exact:true}).click();await phone.getByLabel('工作邮箱',{exact:true}).waitFor();await layout(phone);await phone.screenshot({path:resolve(output,'login-mobile.png')});
    assert.equal(new URL(phone.url()).pathname,'/login');
  });
  await check('explicit local preview also enters native admission at /workbench and logout clears it',async()=>{
    await stopNative();
    await writeFile(privateFile,JSON.stringify({port:backendPort,apiToken:'owned-routing-fixture-transport-token-only',workspaceId:'routing-fixture',operatorId:'routing-fixture'}));
    child=spawn(process.execPath,[resolve(integration,'.local/node_modules/@deepseek-ai/dsh/lib/bin.js'),'--profile','web','--patch',patch,'--host','127.0.0.1','--port',String(port),'--no-open'],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',part=>{log+=part;});child.stderr.on('data',part=>{log+=part;});
    let previewReady=false;
    for(let attempt=0;attempt<150;attempt++){
      if(child.exitCode!==null||child.signalCode!==null)break;
      try{previewReady=(await fetch(origin+'/login',{signal:AbortSignal.timeout(500)})).ok;}catch{}
      if(previewReady)break;await delay(200);
    }
    assert.ok(previewReady,'Owned preview runtime did not start');
    const previewContext=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',reducedMotion:'reduce'});
    page=await previewContext.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>report.pageErrors.push(error.message));
    await goto(page,origin+'/workbench');await page.getByRole('heading',{name:'登录工作台',exact:true}).waitFor();assert.ok(['/login','/workbench'].includes(new URL(page.url()).pathname));
    await page.getByTestId('platform-preview').click();await openHome();
    assert.equal(new URL(page.url()).pathname,'/workbench');assert.equal(new URL(page.url()).search,'');assert.equal(new URL(page.url()).hash,'');
    await page.locator('.moo-home__account-trigger').click();await page.getByRole('button',{name:'退出预览',exact:true}).click();await page.getByRole('heading',{name:'登录工作台',exact:true}).waitFor();assert.ok(['/login','/workbench'].includes(new URL(page.url()).pathname));
    await previewContext.close();
  });
  assert.deepEqual(report.assetFailures,[]);assert.deepEqual(report.pageErrors,[]);
  await mobile.close();await context.close();
}catch(error){report.error=error.message;process.exitCode=1;console.error(error.message);if(page){report.failure=await page.evaluate(()=>({path:location.pathname,text:document.body.innerText.slice(0,3000),scripts:[...document.scripts].map(script=>({type:script.type,path:script.src?new URL(script.src).pathname:null})),base:document.querySelector('base')?.getAttribute('href')})).catch(()=>null);await page.screenshot({path:resolve(output,'failure.png'),mask:[page.locator('input[type="password"]')]}).catch(()=>{});}}
finally{
  await browser?.close();
  await stopNative();
  backend.closeAllConnections();await new Promise(done=>backend.close(done));
  await mkdir(output,{recursive:true});await writeFile(resolve(output,'startup.log'),log);await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({passed:report.checks.length,pageErrors:report.pageErrors,assetFailures:report.assetFailures,error:report.error??null}));
}
