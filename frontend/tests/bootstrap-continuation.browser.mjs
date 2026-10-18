import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createAccountAuthHandler} from '../../integrations/dsh-workbench/src/account-auth-host.mjs';
const root=resolve(import.meta.dirname,'../..');
const require=createRequire(resolve(root,'integrations/dsh-workbench/package.json'));
const browserRequire=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json');
const {chromium}=browserRequire('playwright');
const token='synthetic-owned-bootstrap-proof',password='Fixture-Only-Password-1!',email='bootstrap@example.test';
const user={id:'fixture-account',principalId:'fixture-person',email,label:'Initialization fixture'};
const session={user,expiresAt:'2099-01-01T00:00:00Z'};
const output=resolve(root,'.local/bootstrap-continuation'),report={scope:'Actual LoginPage and host grant over owned HTTP identity fixture; no real account credentials or provider writes',checks:[],errors:[]};
let initialized=false,browser,page,initializations=[];
const backend=createServer(async(req,res)=>{
  let text='';for await(const part of req)text+=part;
  const reply=(status,value,headers={})=>{res.writeHead(status,{'Content-Type':'application/json',...headers});res.end(JSON.stringify(value));};
  if(req.url==='/api/auth/config')return reply(200,{mode:'account',bootstrapRequired:!initialized,bootstrapEmail:email});
  if(req.url==='/api/auth/initialize'){
    const input=JSON.parse(text);assert.equal(input.bootstrapToken,token);assert.equal(input.password,password);initializations.push(input);initialized=true;
    return reply(200,session,{'Set-Cookie':'metaontoos_session=fixture-session; HttpOnly; SameSite=Strict; Path=/'});
  }
  if(initialized&&req.headers.cookie==='metaontoos_session=fixture-session')return reply(200,req.url.endsWith('/accounts')?{accounts:[user]}:session);
  return reply(401,{message:'unauthorized'});
});
const listen=async server=>{server.listen(0,'127.0.0.1');await once(server,'listening');return server.address().port;};
let host;
async function check(name,work){await work();report.checks.push({name,passed:true});console.log('PASS '+name);}
async function enabled(current){await current.waitForFunction(()=>document.querySelector('input[name=password]')?.disabled===false&&document.querySelector('input[name=confirmPassword]')?.disabled===false,{},{timeout:6000});}
try{
  await mkdir(output,{recursive:true});
  const compiled=await require('esbuild').build({stdin:{contents:"import React from 'react';import {createRoot} from 'react-dom/client';import {LoginPage} from './frontend/apps/website/src/features/auth/LoginPage';createRoot(document.getElementById('root')).render(<React.StrictMode><LoginPage/></React.StrictMode>);",resolveDir:root,loader:'tsx'},bundle:true,write:false,format:'iife',platform:'browser',alias:{react:resolve(root,'frontend/node_modules/react'),'react-dom':resolve(root,'frontend/node_modules/react-dom')},define:{'process.env.NODE_ENV':'"development"'}});
  const styles=(await Promise.all(['tokens','global','login','motion'].map(name=>readFile(resolve(root,'frontend/apps/website/src/styles/'+name+'.css'),'utf8')))).join('\n');
  const backendPort=await listen(backend);let origin,auth;
  host=createServer((req,res)=>{
    if(req.url.startsWith('/metaontoos-platform/auth'))return auth(req,res);
    if(req.url==='/fixture.js'){res.writeHead(200,{'Content-Type':'text/javascript'});return res.end(compiled.outputFiles[0].text);}
    res.writeHead(200,{'Content-Type':'text/html'});
    res.end(req.url==='/workbench'?'<h1>Initialized fixture workbench</h1>':'<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>'+styles+'</style></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>');
  });
  const port=await listen(host);origin='http://127.0.0.1:'+port;
  auth=createAccountAuthHandler({config:{origin:'http://127.0.0.1:'+backendPort,token:'owned-fixture-host-transport-long-enough',authMode:'account',bootstrapTokenHash:createHash('sha256').update(token).digest('hex')},authorize:()=>401,origin,authenticatedUrl:url=>url});
  browser=await chromium.launch({headless:true});
  const context=await browser.newContext({viewport:{width:1280,height:900},reducedMotion:'reduce'});
  await context.addInitScript(()=>{window.storageWrites=[];const set=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){window.storageWrites.push([key,value]);return set.call(this,key,value);};});
  page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',error=>report.errors.push(error.message));
  await check('plain login does not authorize the first administrator',async()=>{
    await page.goto(origin+'/login');await page.getByLabel('确认密码').waitFor();assert.equal(await page.getByLabel('设置密码',{exact:true}).isDisabled(),true);assert.equal(await page.getByLabel('确认密码').isDisabled(),true);
  });
  await check('authorized initialization remains usable after a full reload',async()=>{
    await page.goto(origin+'/');await page.goto(origin+'/login#setup='+token);await enabled(page);
    assert.equal(new URL(page.url()).hash,'');
    await page.reload();await enabled(page);
    await page.getByLabel('设置密码',{exact:true}).click({trial:true});await page.getByLabel('确认密码').click({trial:true});
    const cookies=await context.cookies();const grant=cookies.find(value=>value.name==='metaontoos_bootstrap');assert.ok(grant);assert.equal(grant.httpOnly,true);assert.equal(grant.sameSite,'Strict');assert.equal(grant.value.includes(token),false);assert.ok(grant.expires-Date.now()/1000<=601);
    assert.ok((await context.cookies(origin+'/login')).some(value=>value.name==='metaontoos_bootstrap'),'The login URL cookie set must retain its initialization continuation during browser handoff');
    assert.equal(await page.evaluate(()=>document.cookie.includes('metaontoos_bootstrap')),false);
    assert.equal(await page.evaluate(token=>JSON.stringify({html:document.documentElement.outerHTML,local:{...localStorage},session:{...sessionStorage},writes:window.storageWrites}).includes(token),token),false);
  });
  await check('a fresh handed-off tab has authorization without a URL fragment',async()=>{
    const fresh=await context.newPage();fresh.on('pageerror',error=>report.errors.push(error.message));await fresh.goto(origin+'/login');await enabled(fresh);assert.equal(new URL(fresh.url()).hash,'');page=fresh;
    await page.screenshot({path:resolve(output,'new-tab-ready.png')});
  });
  await check('another browser and forged cookies cannot initialize the administrator',async()=>{
    const outsider=await browser.newContext();const denied=await outsider.newPage();await denied.goto(origin+'/login');await denied.getByLabel('确认密码').waitFor();assert.equal(await denied.getByLabel('确认密码').isDisabled(),true);
    await outsider.addCookies([{name:'metaontoos_bootstrap',value:'forged.grant.value',domain:'127.0.0.1',path:'/'}]);await denied.reload();await denied.getByLabel('确认密码').waitFor();assert.equal(await denied.getByLabel('确认密码').isDisabled(),true);assert.equal(initializations.length,0);await outsider.close();
  });
  await check('password confirmation remains enforced and successful initialization clears the grant',async()=>{
    await page.getByLabel('设置密码',{exact:true}).fill(password);await page.getByLabel('确认密码').fill('Different-Fixture-Password-1!');await page.getByRole('button',{name:'初始化并进入工作台',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(initializations.length,0);
    const requests=[];page.on('request',request=>{if(request.url().endsWith('/initialize'))requests.push(request.postDataJSON());});
    await page.getByLabel('确认密码').fill(password);await page.getByRole('button',{name:'初始化并进入工作台',exact:true}).click();await page.getByRole('heading',{name:'Initialized fixture workbench'}).waitFor();
    assert.deepEqual(requests,[{email,password}]);assert.equal(initializations.length,1);assert.equal((await context.cookies()).some(value=>value.name==='metaontoos_bootstrap'),false);
  });
  assert.deepEqual(report.errors,[]);await context.close();
}catch(error){report.error=error.message;process.exitCode=1;console.error(error.message);await page?.screenshot({path:resolve(output,'failure.png'),mask:[page.locator('input[type=password]')]}).catch(()=>{});}
finally{await browser?.close();for(const server of [host,backend])if(server){server.closeAllConnections();await new Promise(done=>server.close(done));}await mkdir(output,{recursive:true});await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.checks.length,errors:report.errors,error:report.error??null}));}
