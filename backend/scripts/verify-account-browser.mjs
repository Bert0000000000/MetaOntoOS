/** Real local GoTrue acceptance. Never initializes the user's administrator account. */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,cp,unlink} from 'node:fs/promises';
import {openSync,closeSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {request as httpsRequest} from 'node:https';
import {createServer} from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {verifyTarget} from './local-target.mjs';
import {dismissNativeSetup} from '../../integrations/dsh-workbench/scripts/browser-support.mjs';
import {accountWebserverPatch,accountWebserverEntry} from '../../integrations/dsh-workbench/src/account-webserver-patch.mjs';
import {verifyDshRuntime} from './dsh-runtime-acceptance.mjs';
import {dshRuntimePatch} from '../../integrations/dsh-workbench/src/dsh-runtime-patch.mjs';
import {verifyAiAccountSwitch} from './ai-account-acceptance.mjs';
import {verifyAiModelAccounts} from './ai-model-account-acceptance.mjs';
import {verifyAiModelExecutionAccounts} from './ai-model-execution-account-acceptance.mjs';
import {startModelProviderFixture} from '../../scripts/ai-model-provider-fixture.mjs';

if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Explicit isolated account acceptance authorization is required.');
verifyTarget();
const root=fileURLToPath(new URL('../../',import.meta.url)),integration=resolve(root,'integrations/dsh-workbench');
const topology=JSON.parse(await readFile(resolve(root,'development.json'),'utf8'));
const original=JSON.parse(await readFile(resolve(topology.runtimeRoot,'backend-config.json'),'utf8'));
assert.equal(original.workspaceId,'local-ontology');assert.equal(new URL(original.auth.url).origin,'https://127.0.0.1:56421');
const suffix=randomUUID(),workspaceId='auth-acceptance-'+suffix,caseRoot=resolve(topology.runtimeRoot,'acceptance',workspaceId);
await mkdir(caseRoot,{recursive:true});
const webPort=Number(process.env.METAONTOOS_ACCOUNT_WEB_PORT||3133),apiPort=Number(process.env.METAONTOOS_ACCOUNT_API_PORT||3134);
assert.ok([webPort,apiPort].every(port=>Number.isInteger(port)&&port>=1024&&port<=65535)&&webPort!==apiPort&&!['3103','3104'].some(port=>[webPort,apiPort].includes(Number(port))),'Use distinct isolated acceptance ports');
const configFile=resolve(caseRoot,'config.json'),origin='http://127.0.0.1:'+webPort;
const bootstrapToken=randomBytes(32).toString('base64url'),password='Aa1!'+randomBytes(18).toString('hex');
const adminEmail='metaontoos-auth-'+suffix+'@example.test',readerEmail='metaontoos-reader-'+suffix+'@example.test';
const writerEmail='metaontoos-writer-'+suffix+'@example.test',acceptanceEmails=[adminEmail,readerEmail,writerEmail];
const config={...original,port:apiPort,workspaceId,webOrigin:origin,auth:{...original.auth,bootstrapEmail:adminEmail,bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
const runtimeAcceptance=process.env.METAONTOOS_DSH_RUNTIME_ACCEPTANCE==='true';
const executionAcceptance=process.env.METAONTOOS_AI_EXECUTION_ACCEPTANCE==='true';
const modelAcceptance=process.env.METAONTOOS_AI_MODEL_ACCEPTANCE==='true'||executionAcceptance;
assert.ok(!(runtimeAcceptance&&modelAcceptance),'Run model registration and dsh runtime acceptance separately.');
const liveDirectory=runtimeAcceptance?'.local/dsh-runtime-live':'.local/account-auth-live';
const out=process.env.METAONTOOS_ACCOUNT_OUTPUT||resolve(integration,runtimeAcceptance?'verification/dsh-runtime':executionAcceptance?'verification/ai-service/model-execution/accounts':modelAcceptance?'verification/ai-service/model-registry/accounts':'verification/account-service');await mkdir(out,{recursive:true});
const report={at:new Date().toISOString(),origin,provider:'existing local Supabase Auth / GoTrue',workspace:workspaceId,checks:[],errors:[],consoleErrors:[],modelRequests:[]};
const secrets=[password,bootstrapToken,config.apiToken,config.databaseUrl,config.auth.anonKey,config.auth.serviceRoleKey];
const clean=value=>secrets.reduce((text,secret)=>text.split(secret).join('[redacted]'),String(value)).replace(/([?&](?:token|auth|secret)[^=]*=)[^\s&"'<>]+/gi,'$1[redacted]');
const postgres=createRequire(resolve(root,'backend/package.json'))('postgres');
const saved=JSON.parse(await readFile(resolve(root,'backend/.local/migration-admin.json'),'utf8'));
const admin=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}}),createdUsers=new Map(),children=[];
let browser,page,api,providerFixture,modelExecution;
const apiArgs=['--require',resolve(root,'backend/node_modules/tsx/dist/preflight.cjs'),'--import',pathToFileURL(resolve(root,'backend/node_modules/tsx/dist/loader.mjs')).href,resolve(root,'backend/src/main.ts')];
const env={...process.env,METAONTOOS_API_CONFIG:configFile,METAONTOOS_ONTOLOGY_CONFIG:configFile,TSX_TSCONFIG_PATH:resolve(root,'backend/tsconfig.json'),METAONTOOS_PLATFORM_INSTANCE:'true',METAONTOOS_PLATFORM_DIR:liveDirectory,METAONTOOS_WEBSITE_ROOT:runtimeAcceptance?resolve(root,'frontend/.local/dsh-runtime-frontend/dist'):resolve(integration,'.local/frontend-auth-stage'),DSH_HOME:resolve(caseRoot,'home')};
function launch(name,args,cwd=root){const log=openSync(resolve(caseRoot,name+'.log'),'a');let child;try{child=spawn(process.execPath,args,{cwd,env,windowsHide:true,stdio:['ignore',log,log]});}finally{closeSync(log);}child.on('error',()=>{});children.push(child);return child;}
async function stop(child){if(!child||child.exitCode!==null||child.signalCode!==null)return;child.kill();for(let i=0;i<100&&child.exitCode===null&&child.signalCode===null;i++)await delay(100);assert.ok(child.exitCode!==null||child.signalCode!==null,'owned acceptance process stopped');}
async function waitFor(check,label){for(let i=0;i<160;i++){if(await check())return;await delay(250);}throw new Error(label+' did not become ready');}
async function free(port){await new Promise((accept,reject)=>{const server=createServer();server.on('error',()=>reject(new Error('Acceptance port '+port+' is occupied; existing process retained.')));server.listen(port,'127.0.0.1',()=>server.close(accept));});}
async function check(name,run){try{await run();report.checks.push(name);console.log('PASS '+name);}catch(error){report.failedCheck=name;report.failureLocation=clean(error.stack?.split('\n').slice(1,5).join('\n'));throw error;}}
async function apiCall(path,method='GET',payload,current=page){return current.evaluate(async({path,method,payload})=>{const r=await fetch(path,{method,credentials:'same-origin',signal:AbortSignal.timeout(20000),headers:payload===undefined?{}:{'Content-Type':'application/json'},...(payload===undefined?{}:{body:JSON.stringify(payload)})});return {status:r.status,body:await r.json().catch(()=>null)};},{path,method,payload});}
async function waitForAccountReady(){await waitFor(async()=>{
  const session=await apiCall('/metaontoos-platform/auth/session'),accounts=await apiCall('/metaontoos-platform/auth/accounts');
  assert.ok(![401,403].includes(session.status)&&![401,403].includes(accounts.status),'existing account authorization must survive navigation/restart');
  if(session.status!==200||accounts.status!==200)return false;
  const guarded=await page.request.get(origin+'/metaontoos-platform/config');assert.ok(![401,403].includes(guarded.status()),'native admission must survive navigation/restart');
  return guarded.status()===200&&(await guarded.json()).authMode==='account';
},'Existing guarded account and platform configuration');}
async function provider(path,method='GET'){
  const ca=await readFile(config.auth.caFile);
  return new Promise((accept,reject)=>{const req=httpsRequest(new URL('/auth/v1/'+path,config.auth.url),{method,ca,headers:{apikey:config.auth.serviceRoleKey,Authorization:'Bearer '+config.auth.serviceRoleKey}},res=>{const parts=[];res.on('data',part=>parts.push(part));res.on('end',()=>{try{accept({status:res.statusCode,body:parts.length?JSON.parse(Buffer.concat(parts).toString()):null});}catch{reject(new Error('Invalid provider cleanup response'));}});});req.on('error',error=>reject(new Error('Provider request failed: '+(/^[A-Z0-9_]+$/.test(error.code??'')?error.code:'transport'))));req.setTimeout(8000,()=>req.destroy());req.end();});
}
async function snapshot(){
  const result={};
  const schemas=await admin`select nspname from pg_namespace where nspname ~ '^metaontoos_' or nspname='storage' order by nspname`;
  for(const {nspname:schema} of schemas){
    const tables=await admin`select tablename from pg_tables where schemaname=${schema} order by tablename`;result[schema]={};
    for(const {tablename} of tables){
      // Live canonical sessions may legitimately refresh while isolated tests run.
      // Preserve bindings, admission/revocation and expiry; exclude only rotating provider material.
      const rows=schema==='metaontoos_identity'&&tablename==='sessions'
        ?await admin`select (to_jsonb(t)-'envelope'-'provider_expires_at')::text as data from ${admin(schema+'.'+tablename)} t order by id`
        :await admin`select to_jsonb(t)::text as data from ${admin(schema+'.'+tablename)} t order by to_jsonb(t)::text`;
      result[schema][tablename]={count:rows.length,sha256:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};
    }
  }
  const users=await admin`select jsonb_build_object('id',id,'email',email,'created_at',created_at,'encrypted_password',encrypted_password,'aud',aud,'role',role,'is_super_admin',is_super_admin,'raw_app_meta_data',raw_app_meta_data,'raw_user_meta_data',raw_user_meta_data,'deleted_at',deleted_at,'banned_until',banned_until)::text as data from auth.users order by id`;result.authUsers={count:users.length,sha256:createHash('sha256').update(JSON.stringify(users)).digest('hex')};
  return result;
}
const before=await snapshot();
report.inventoryCoverage={schemas:Object.keys(before).filter(name=>name!=='authUsers'),tables:Object.entries(before).filter(([name])=>name!=='authUsers').flatMap(([schema,tables])=>Object.keys(tables).map(name=>schema+'.'+name)),authUsers:true};
const beforeUserIds=new Set((await admin`select id from auth.users`).map(user=>user.id));
try {
  await free(webPort);await free(apiPort);
  if(executionAcceptance){const token=randomBytes(32).toString('hex');secrets.push(token);providerFixture=await startModelProviderFixture(token);config.modelNetwork={allowedOrigins:[{origin:providerFixture.origin,addresses:['127.0.0.1']}]};config.acceptanceFixture={origin:providerFixture.origin,token};report.modelProviderFixture={kind:'owned loopback HTTP protocol fixture',actualExternalProviderCalls:0};}
  await writeFile(configFile,JSON.stringify(config),{mode:0o600});
  await cp(resolve(integration,runtimeAcceptance?'.local/dsh-runtime-check/plugin':'.local/account-auth-frontend-check/plugin'),resolve(integration,liveDirectory,'plugin'),{recursive:true});
  if(runtimeAcceptance){
    const runtimeRequire=createRequire(resolve(integration,'.local/package.json'));
    const {initProfile}=await import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/dsh-app-boot')).href);
    const bundles=[
      '@deepseek-ai/dsh-base','@deepseek-ai/dsh-web-app',
      '@deepseek-ai/dsh-experimental-ralph-bundle','@deepseek-ai/dsh-experimental-session-search',
      '@deepseek-ai/dsh-experimental-session-titles-bundle','@deepseek-ai/dsh-experimental-terminal-bundle',
      '@deepseek-ai/dsh-experimental-tool-worktree','@deepseek-ai/dsh-experimental-voice-input-bundle',
      '@deepseek-ai/dsh-experimental-agent-team-profile','@deepseek-ai/dsh-experimental-auto-review',
      '@deepseek-ai/dsh-experimental-badge-skill-bundle','@deepseek-ai/dsh-experimental-cot-translation-bundle',
      '@deepseek-ai/dsh-experimental-inspector-profile',
    ];
    initProfile(resolve(caseRoot,'home/profiles/web'),bundles);
    report.dshNativeBundles=bundles;
  }
  const client=await readFile(resolve(integration,liveDirectory,'plugin/client.js'));report.clientSha256=createHash('sha256').update(client).digest('hex');let servedClient=false;
  const documents=resolve(caseRoot,'documents');await mkdir(documents,{recursive:true});
  const patch=resolve(caseRoot,'workbench.patch.yml');
  await writeFile(patch,`${accountWebserverPatch(accountWebserverEntry)}${dshRuntimePatch()}- id: web-runtime\n  config:\n    openBrowser: false\n    printUrl: false\n    surfaceContext: false\n- id: workspace-controller\n  config:\n    documentsDirectory: ${JSON.stringify(documents)}\n- insert:\n    - id: metaontoos-workbench\n      name: ${JSON.stringify(pathToFileURL(resolve(integration,liveDirectory,'plugin/host.mjs')).href)}\n${runtimeAcceptance?`    - id: metaontoos-dsh-acceptance\n      name: ${JSON.stringify(pathToFileURL(resolve(root,'backend/scripts/fixtures/dsh-runtime-probe.mjs')).href)}\n`:''}`);
  api=launch('api',apiArgs,resolve(root,'backend'));
  await waitFor(async()=>{try{return (await fetch('http://127.0.0.1:'+apiPort+'/health')).ok;}catch{return false;}},'API');
  const workbenchArgs=[resolve(integration,'.local/node_modules/@deepseek-ai/dsh/lib/bin.js'),'--profile','web','--patch',patch,'--host','127.0.0.1','--port',String(webPort),'--no-open'];
  let workbench=launch('workbench',workbenchArgs);
  await waitFor(async()=>{try{const r=await fetch(origin+'/metaontoos-platform/auth/config');return r.ok&&(await r.json()).mode==='account';}catch{return false;}},'Workbench');
  const {chromium}=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');
  browser=await chromium.launch({headless:true});const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'});page=await context.newPage();page.setDefaultTimeout(15000);
  await context.addInitScript(()=>{window.accountAcceptanceWrites=[];const set=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){window.accountAcceptanceWrites.push({key,value});return set.call(this,key,value);};});
  page.on('pageerror',error=>report.errors.push(clean(error.message)));
  page.on('console',message=>{if(message.type()==='error')report.consoleErrors.push(clean(message.text()));else if(runtimeAcceptance&&message.type()==='warning'&&/initial Session restoration failed|new session failed/.test(message.text()))(report.sessionRestoreWarnings??=[]).push(clean(message.text()));});
  page.on('request',r=>{if(r.method()==='POST'&&/\b(?:prompt|send-message|chat\/completions|responses)\b/.test(new URL(r.url()).pathname))report.modelRequests.push(new URL(r.url()).pathname);});
  page.on('response',async r=>{if(new URL(r.url()).pathname==='/plugins/'){const data=await r.body().catch(()=>Buffer.alloc(0));servedClient ||= data.includes(client);}});
  if(runtimeAcceptance)page.on('response',async r=>{if(new URL(r.url()).pathname==='/api/session/create'){const body=await r.json().catch(()=>null);if(body?.result?.ok===false)(report.nativeSessionErrors??=[]).push(clean(body.result.error.message));}});
  const sockets=[];let documentGeneration=0;page.on('websocket',socket=>{
    const endpoint=new URL(socket.url());
    // The optional Inspector owns a separate loopback Worker listener. Only
    // workbench WebServer upgrades are admitted/revoked by the account gate.
    const state={closed:false,established:false,generation:documentGeneration,native:endpoint.host===new URL(origin).host,path:endpoint.pathname};
    sockets.push(state);socket.on('framesent',()=>state.established=true);socket.on('framereceived',()=>state.established=true);socket.on('close',()=>state.closed=true);socket.on('socketerror',()=>state.closed=true);
  });
  await check('真实GoTrue初始化仅专用验收管理员，原生门禁允许进入正式工作台',async()=>{
    await page.goto(origin+'/website/login#setup='+bootstrapToken,{waitUntil:'domcontentloaded'});
    await page.getByLabel('管理员邮箱',{exact:true}).waitFor();assert.equal(await page.getByLabel('管理员邮箱',{exact:true}).inputValue(),adminEmail);
    assert.equal(new URL(page.url()).hash,'');await page.getByLabel('设置密码',{exact:true}).fill(password);await page.getByLabel('确认密码',{exact:true}).fill(password);
    await page.getByRole('button',{name:'初始化并进入工作台',exact:true}).click();await page.waitForURL(url=>url.pathname==='/');await dismissNativeSetup(page,runtimeAcceptance?10000:3000);await page.getByTestId('platform-home').waitFor();
    const session=await apiCall('/metaontoos-platform/auth/session');assert.equal(session.status,200);assert.equal(session.body.user.email,adminEmail);createdUsers.set(session.body.user.id,adminEmail);
    assert.equal((await provider('admin/users/'+session.body.user.id)).body.email,adminEmail);
    const cookies=await context.cookies();assert.equal(cookies.find(cookie=>cookie.name==='metaontoos_session').httpOnly,true);
    assert.equal(await page.evaluate(()=>document.cookie.includes('metaontoos_session')),false);
  });
  if(runtimeAcceptance)await verifyDshRuntime({page,apiCall,check,waitFor,report,out,restartWorkbench:async()=>{
    await stop(workbench);await free(webPort);workbench=launch('workbench-restarted',workbenchArgs);
    await waitFor(async()=>{try{const r=await fetch(origin+'/metaontoos-platform/auth/config');return r.ok&&(await r.json()).mode==='account';}catch{return false;}},'Cold-restarted workbench');
    documentGeneration++;await page.goto(origin+'/website/login',{waitUntil:'domcontentloaded'});
    // Re-enter using the existing business session; the host may rotate its admission token.
    await page.evaluate(()=>{const form=document.createElement('form');form.method='POST';form.action='/metaontoos-platform/auth/enter';document.body.append(form);form.submit();});
    await page.waitForURL(url=>url.pathname==='/');await page.getByTestId('platform-home').waitFor();await dismissNativeSetup(page,10000);
  }});
  let state,draftId;
  await check('正式共享账号页创建真实Auth用户，角色绑定与本体持久读写贯通',async()=>{
    await page.getByTestId('metaontoos-center-SHARED').click();await page.getByTestId('shared-frontend').waitFor();
    state=(await apiCall('/metaontoos-platform/shared-api/state')).body.state;
    async function command(action,payload){const result=await apiCall('/metaontoos-platform/shared-api/commands','POST',{revision:state.revision,action,payload});assert.equal(result.status,200);state=result.body.state;}
    await command('role-save',{id:'acceptance-reader',name:'验收只读角色',grants:['ontology','ai'].map(resourceId=>({resourceId,actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]}))});await command('role-publish',{id:'acceptance-reader'});
    await command('member-save',{id:'acceptance-reader',name:'验收人员',kind:'human',email:readerEmail,roleIds:['acceptance-reader'],delegateId:''});
    await page.getByRole('button',{name:'刷新配置',exact:true}).click();const form=page.getByRole('form',{name:'创建登录账号'});
    await form.getByLabel('绑定人员').selectOption('acceptance-reader');await form.getByLabel('登录邮箱').fill(readerEmail);await form.getByLabel('初始密码').fill(password);
    await form.getByRole('button',{name:'创建登录账号',exact:true}).click();await page.getByText('登录账号已创建。',{exact:true}).waitFor();
    const accounts=await apiCall('/metaontoos-platform/auth/accounts');const reader=accounts.body.accounts.find(account=>account.email===readerEmail);assert.ok(reader);createdUsers.set(reader.id,readerEmail);
    const draft=await apiCall('/metaontoos-platform/ontology-api/drafts','POST',{});assert.equal(draft.status,200);draftId=draft.body.id;
    assert.ok((await apiCall('/metaontoos-platform/ontology-api/drafts')).body.some(draft=>draft.id===draftId));
    const model=(await apiCall('/metaontoos-platform/ontology-api/model')).body;
    assert.equal((await apiCall('/metaontoos-platform/ontology-api/modeling/command','POST',{revision:model.revision,command:{type:'save-semantic',id:'account-merge-semantic',draft:{name:'账号与建模接入验收',key:'account_merge_semantic',kind:'concept',definition:'仅用于隔离验收。',scope:'验收工作区',settings:{},changeNote:'首次'}}})).status,200);
    await page.screenshot({path:resolve(out,'members-and-accounts.png')});
    await page.getByTestId('metaontoos-center-ONTO').click();await page.getByTestId('ontology-frontend').waitFor();
    await page.getByRole('navigation',{name:'本体业务导航'}).getByRole('button',{name:'语义与口径',exact:true}).click();
    await page.getByRole('heading',{name:'账号与建模接入验收',exact:false}).waitFor();
    await page.screenshot({path:resolve(out,'merged-ontology.png')});
  });
  const aiMethod=!runtimeAcceptance?await verifyAiAccountSwitch({page,context,check,apiCall,admin,workspaceId,adminEmail,writerEmail,password,createdUsers,out,report}):null;
  const readerContext=await browser.newContext();const readerPage=await readerContext.newPage();await readerPage.goto(origin+'/website/login');
  await check('真实低权限账号可读但不可写，旧官方cookie也不能授予原生工作台权限',async()=>{
    assert.equal((await apiCall('/metaontoos-platform/auth/login','POST',{email:readerEmail,password:password+'x'},readerPage)).status,401);
    const login=await apiCall('/metaontoos-platform/auth/login','POST',{email:readerEmail,password},readerPage);assert.equal(login.status,200);
    assert.equal((await apiCall('/metaontoos-platform/ontology-api/drafts','GET',undefined,readerPage)).status,401); // Official admission is an independent boundary.
    const official=(await context.cookies()).filter(cookie=>cookie.name!=='metaontoos_session');await readerContext.addCookies(official);
    assert.equal((await apiCall('/metaontoos-platform/ontology-api/drafts','GET',undefined,readerPage)).status,200);
    assert.equal((await apiCall('/metaontoos-platform/ontology-api/drafts','POST',{},readerPage)).status,403);
    assert.equal((await apiCall('/metaontoos-platform/ontology-api/modeling/check','POST',{target:{kind:'semantic',id:'account-merge-semantic'}},readerPage)).status,200);
    assert.equal((await apiCall('/metaontoos-platform/ontology-api/modeling/preview','POST',{request:{objectId:'missing-object',mode:'draft'}},readerPage)).status,200);
    assert.equal((await apiCall('/metaontoos-platform/ontology-api/modeling/command','POST',{revision:0,command:{type:'delete-semantic',id:'account-merge-semantic'}},readerPage)).status,403);
    assert.equal((await apiCall('/metaontoos-platform/auth/accounts','GET',undefined,readerPage)).status,403);
    const ai=(await apiCall('/metaontoos-platform/ai-api/resources','GET',undefined,readerPage));assert.equal(ai.status,200,'AI read: '+JSON.stringify(ai));assert.equal(ai.body.canWrite,false);
    assert.equal((await apiCall('/metaontoos-platform/ai-api/resources','POST',{},readerPage)).status,403);
    if(aiMethod){
      assert.equal(ai.body.canPublish,false);assert.equal(ai.body.canManage,false);
      assert.equal((await apiCall('/metaontoos-platform/ai-api/resources/'+aiMethod.id+'/versions','GET',undefined,readerPage)).status,200);
      assert.equal((await apiCall('/metaontoos-platform/ai-api/resources/'+aiMethod.id+'/publish','POST',{revision:aiMethod.revision},readerPage)).status,403);
      assert.equal((await apiCall('/metaontoos-platform/ai-api/resources/'+aiMethod.id+'/status','POST',{revision:aiMethod.revision,status:'disabled'},readerPage)).status,403);
    }
    assert.equal((await readerPage.request.get(origin+'/',{maxRedirects:0})).status(),403);
    assert.equal((await readerPage.request.post(origin+'/metaontoos-platform/auth/enter',{headers:{Origin:origin},form:{},maxRedirects:0})).status(),403);
    const hostile=await page.request.post(origin+'/metaontoos-platform/auth/logout',{headers:{Origin:'https://hostile.invalid'},data:{}});assert.equal(hostile.status(),403);
    const noAccount=await browser.newContext();await noAccount.addCookies(official);assert.equal((await noAccount.request.get(origin+'/',{maxRedirects:0})).status(),401);await noAccount.close();
  });
  const aiModel=modelAcceptance?await verifyAiModelAccounts({page,context,readerPage,check,apiCall,waitForAccountReady,admin,workspaceId,adminEmail,writerEmail,password,out,report}):null;
  if(executionAcceptance)modelExecution=await verifyAiModelExecutionAccounts({page,readerPage,check,apiCall,admin,workspaceId,fixture:config.acceptanceFixture,secrets,report});
  await check('API进程重启后，原浏览器会话和数据库草稿均读回一致',async()=>{
    const beforePid=api.pid;await stop(api);api=launch('api-restarted',apiArgs,resolve(root,'backend'));
    await waitFor(async()=>{try{return (await fetch('http://127.0.0.1:'+apiPort+'/health')).ok;}catch{return false;}},'Restarted API');assert.notEqual(api.pid,beforePid);
    // Health alone does not prove that the existing account's guarded host path is ready.
    // Do not race the first cold permission lookup with native/client configuration loading.
    await waitForAccountReady();report.apiRestartGuardedReadiness=true;
    documentGeneration++;await page.reload({waitUntil:'domcontentloaded'});await dismissNativeSetup(page,runtimeAcceptance?10000:3000);await page.getByTestId('platform-home').waitFor();
    assert.equal((await apiCall('/metaontoos-platform/auth/session')).status,200);assert.ok((await apiCall('/metaontoos-platform/ontology-api/drafts')).body.some(draft=>draft.id===draftId));
    assert.ok((await apiCall('/metaontoos-platform/ontology-api/model')).body.model.semantics.items.some(item=>item.id==='account-merge-semantic'));
    if(aiModel){const model=(await apiCall('/metaontoos-platform/ai-api/resources/'+aiModel.id)).body;assert.deepEqual(model.draft,aiModel.draft);const versions=(await apiCall('/metaontoos-platform/ai-api/resources/'+aiModel.id+'/versions')).body.versions;assert.deepEqual(versions[0].config,aiModel.draft);report.aiModelParametersRestartReadback=true;}
  });
  await check('当前人员停用即时阻止旧会话业务访问，退出撤销会话及原生连接',async()=>{
    const current=(await apiCall('/metaontoos-platform/shared-api/state')).body.state;
    assert.equal((await apiCall('/metaontoos-platform/shared-api/commands','POST',{revision:current.revision,action:'member-status',payload:{id:'acceptance-reader',status:'disabled'}})).status,200);
    assert.equal((await apiCall('/metaontoos-platform/ontology-api/drafts','GET',undefined,readerPage)).status,403);
    assert.equal((await apiCall('/metaontoos-platform/ai-api/resources','GET',undefined,readerPage)).status,403);
    assert.equal((await apiCall('/metaontoos-platform/ontology-api/modeling/check','POST',{target:{kind:'model'}},readerPage)).status,403);
    await waitFor(()=>Promise.resolve(sockets.some(socket=>socket.native&&socket.path==='/api/remote.mux'&&socket.generation===documentGeneration&&socket.established&&!socket.closed)),'Current native connection reestablished');
    const activeSockets=sockets.filter(socket=>socket.native&&socket.generation===documentGeneration&&socket.established&&!socket.closed);assert.ok(activeSockets.length>0);
    report.nativeWebSocketPaths=[...new Set(activeSockets.map(socket=>socket.path))];
    report.independentDebugSocketsObserved=sockets.filter(socket=>!socket.native&&socket.path==='/ingest').length;
    if(modelExecution)await modelExecution.startLogoutCheck();
    const oldCookie=(await context.cookies()).find(cookie=>cookie.name==='metaontoos_session');
    assert.equal((await apiCall('/metaontoos-platform/auth/logout','POST',{})).status,200);
    assert.equal((await apiCall('/metaontoos-platform/auth/session')).status,401);
    assert.equal((await page.request.get(origin+'/',{maxRedirects:0})).status(),401);
    const replay=await browser.newContext();await replay.addCookies([oldCookie]);assert.equal((await replay.request.get(origin+'/metaontoos-platform/auth/session')).status(),401);await replay.close();
    await waitFor(()=>Promise.resolve(activeSockets.every(socket=>socket.closed)),'Native sockets revoked');report.nativeWebSocketsObserved=activeSockets.length;
    if(modelExecution)await modelExecution.finishLogoutCheck();
  });
  assert.equal(servedClient,true);report.servedClientMatches=true;
  assert.equal((await readFile(resolve(integration,liveDirectory,'plugin/client.js'))).equals(client),true);report.stableClient=true;
  assert.equal(await page.evaluate(values=>JSON.stringify(window.accountAcceptanceWrites).includes(values[0])||JSON.stringify(window.accountAcceptanceWrites).includes(values[1]),[password,bootstrapToken]),false);
  assert.deepEqual(report.errors,[]);assert.deepEqual(report.modelRequests,[]);
  if(runtimeAcceptance){assert.deepEqual(report.nativeSessionErrors??[],[]);assert.deepEqual(report.sessionRestoreWarnings??[],[]);}
}catch(error){process.exitCode=1;report.failure=clean(error.message);console.error(clean(error.message));if(runtimeAcceptance&&page){report.runtimeFailureDetail=await apiCall('/metaontoos-dsh-acceptance','POST',{action:'diagnose',label:'failure'}).catch(()=>null);console.error(clean(JSON.stringify(report.runtimeFailureDetail)));}await page?.screenshot({path:resolve(out,'failure.png')}).catch(()=>{});if(page)await writeFile(resolve(out,'failure-controls.json'),JSON.stringify({path:new URL(page.url()).pathname,buttons:await page.getByRole('button').allTextContents()},null,2));}
finally {
  await browser?.close();for(const child of [...children].reverse())await stop(child);
  await providerFixture?.close();
  try {
  const bindings=await admin`select id,email from metaontoos_identity.accounts where workspace_id=${workspaceId}`;
  for(const binding of bindings)if(acceptanceEmails.includes(binding.email)&&!beforeUserIds.has(binding.id))createdUsers.set(binding.id,binding.email);
  const listed=await provider('admin/users?page=1&per_page=1000');assert.equal(listed.status,200);
  for(const user of listed.body.users??[])if(acceptanceEmails.includes(user.email)&&!beforeUserIds.has(user.id))createdUsers.set(user.id,user.email);
  for(const [id,email] of createdUsers){const current=await provider('admin/users/'+id);assert.equal(current.body.email,email);assert.ok(email.includes(suffix));assert.equal((await provider('admin/users/'+id,'DELETE')).status,200);}
  await admin.begin(async tx=>{for(const table of ['metaontoos_ai.model_calls','metaontoos_ai.changes','metaontoos_ai.versions','metaontoos_ai.resources','metaontoos_personal_ai.native_credentials','metaontoos_personal_ai.secrets','metaontoos_personal_ai.configs','metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_ontology.draft_history','metaontoos_ontology.model_history','metaontoos_ontology.objects','metaontoos_ontology.drafts','metaontoos_shared.secrets','metaontoos_shared.history'])await tx`delete from ${tx(table)} where workspace_id=${workspaceId}`;await tx`delete from metaontoos_ontology.workspaces where id=${workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${workspaceId}`;});
  const after=await snapshot();assert.deepEqual(after,before);report.existingBusinessIdentityUsersAndStoragePreserved=true;report.generatedUsersCleaned=createdUsers.size;report.generatedWorkspaceCleaned=true;report.authAuditEvents='Provider may retain new audit events; live session token rotation fields and provider login timestamps are excluded from preservation hashes. No audit records were deleted.';
  }catch(error){process.exitCode=1;report.cleanupFailure=clean(error.message);console.error('Acceptance cleanup or preservation check failed; inspect its private proof.');}
  finally{await admin.end();await unlink(configFile).catch(()=>{});await unlink(resolve(integration,liveDirectory,'runtime.json')).catch(()=>{});}
  if(runtimeAcceptance){const counts=new Map();for(const error of report.consoleErrors){const first=error.split('\n')[0];counts.set(first,(counts.get(first)??0)+1);}report.consoleErrors=[...counts.keys()];report.consoleErrorCounts=Object.fromEntries(counts);}
  report.finishedAt=new Date().toISOString();await writeFile(resolve(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:!report.failure&&!report.cleanupFailure,checks:report.checks.length,preserved:report.existingBusinessIdentityUsersAndStoragePreserved,output:out}));
}
