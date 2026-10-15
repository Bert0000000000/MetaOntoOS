/** Task 4: actual Nest/PostgreSQL + production account gateway + Docker + official browser + controlled SSE model. */
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {providerFixture} from '../tests/identity-provider-fixture.ts';
// @ts-ignore production auth transport used unchanged for timing diagnostics
import {requestAccountApi,sessionProjection} from '../../integrations/dsh-workbench/src/account-auth-host.mjs';
// @ts-ignore production gateway boundary
import {startPersonalRuntime} from '../../integrations/dsh-workbench/src/personal-runtime-server.mjs';
// @ts-ignore actual Docker boundary
import {dockerRun,createPersonalRuntimePool} from '../../integrations/dsh-workbench/src/personal-runtime-pool.mjs';
// @ts-ignore acceptance helper
import {startModelFixture} from '../../integrations/dsh-workbench/verification/personal-runtime/model-fixture.mjs';
// @ts-ignore official browser helper
import {loginOwner,configureProviders,nativeChat,captureThemes,safeScreenshot} from '../../integrations/dsh-workbench/verification/personal-runtime/browser.mjs';
// @ts-ignore native WS acceptance
import {verifyStreamIsolation,connectStream} from '../../integrations/dsh-workbench/verification/personal-runtime/streams.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url)),output=resolve(root,'integrations/dsh-workbench/verification/personal-runtime');
const base=await readConfig(),database=new URL(base.databaseUrl).pathname.slice(1),ci=process.env.CI==='true';
if(ci)assert.ok(process.env.METAONTOOS_CI_DATABASE_URL&&database==='postgres','Explicit disposable CI database required');
else assert.ok(process.env.NODE_ENV==='test'&&/^metaontoos_personal_ai_[a-f0-9]{10}$/.test(database)&&database===process.env.METAONTOOS_TEST_DATABASE_NAME,'Dedicated test database required before any mutation');
const adminUrl=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl;
assert.equal(new URL(adminUrl).pathname,'/'+database);assert.equal(new URL(adminUrl).host,new URL(base.databaseUrl).host);
if(ci)assert.equal(new URL(adminUrl).href,new URL(process.env.METAONTOOS_CI_DATABASE_URL!).href);
const runId='native-acceptance-'+randomUUID(),workspaceId=runId,runtimeRoot=resolve(root,'.local',runId);
const privateValues=[base.apiToken,base.vaultKey!,randomUUID()],password=privateValues[2]+'-Fixture!',bootstrapToken=randomUUID();privateValues.push(password,bootstrapToken,base.databaseUrl,adminUrl,new URL(base.databaseUrl).password,new URL(adminUrl).password);
const owners=['a','b'].map(id=>({id,email:id+'@example.test',key:'controlled-'+randomUUID(),model:'controlled-model-'+id,answer:'CONTROLLED_NATIVE_ANSWER_'+id.toUpperCase(),accountId:'',cookie:'',sessionId:''}));privateValues.push(...owners.map(o=>o.key));
const report:any={generatedAt:new Date().toISOString(),scope:'Controlled identity and model fixtures; actual Nest/PostgreSQL, production gateway, isolated Docker and official dsh browser',runId,database,checks:[],pageErrors:[],unexpectedDenied:[],modelRequests:[],completed:false,cleanup:{database:false,volumes:false},externalProviderConfirmed:false};
const admin=postgres(adminUrl,{max:1,onnotice:()=>{}}),provider=await providerFixture(),model=await startModelFixture(owners);
let app:Awaited<ReturnType<typeof createApp>>|undefined,runtime:any,browser:any;let current='initialization';
const pages:any[]=[],contexts:any[]=[],poolNamespace=createHash('sha256').update(process.platform==='win32'?runtimeRoot.toLowerCase():runtimeRoot).digest('hex').slice(0,12);
const check=async(name:string,run:()=>Promise<void>)=>{current=name;console.log('CHECK '+name);await run();report.checks.push(name);console.log('PASS '+name);};
const freePort=()=>new Promise<number>((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const port=(s.address() as {port:number}).port;s.close(()=>done(port));});});
const redact=(value:unknown)=>privateValues.filter(Boolean).reduce((text,key)=>text.split(key).join('[redacted]'),String(value));
const diagnosticRedact=(value:unknown)=>redact(value).replace(/([?&]token=)[^\s"&]+/gi,'$1[redacted]').replace(/(Bearer\s+)[^\s"',;]+/gi,'$1[redacted]').replace(/((?:dsh-auth-[^=\s]+?|metaontoos_session)=)[^\s;"']+/gi,'$1[redacted]').replace(/(METAONTOOS_[A-Z_]*(?:TOKEN|CAPABILITY|KEY)=)[^\s]+/g,'$1[redacted]').replace(/\b[A-Za-z0-9_-]{40,}\b/g,'[redacted-long-id]');
const captureRuntime=async(stage='failure')=>{
 const ids=String(await dockerRun(['ps','-aq','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace])).trim().split(/\r?\n/).filter(Boolean);report.runtimeDiagnostics??=[];
 for(const id of ids){const info=JSON.parse(await dockerRun(['inspect',id]))[0];assert.equal(info.Config.Labels['io.metaontoos.personal-runtime.pool'],poolNamespace);const entry:any={stage,name:info.Name,state:info.State.Status,kind:info.Config.Labels['io.metaontoos.personal-runtime.kind'],exitCode:info.State.ExitCode};
  const result=await promisify(execFile)('docker',['logs','--tail','120',id],{windowsHide:true,maxBuffer:2*1024*1024}).catch(error=>({stdout:error.stdout??'',stderr:error.stderr??''}));
  const log=diagnosticRedact(result.stdout+'\n'+result.stderr);await writeFile(resolve(runtimeRoot,info.Name.replace(/^\//,'')+'-'+stage+'-runtime.log'),log,{mode:0o600});entry.errors=log.split(/\r?\n/).filter(line=>/error|failed|exception|unavailable|denied/i.test(line)).slice(-24);report.runtimeDiagnostics.push(entry);
 }
};
try {
 await mkdir(output,{recursive:true});await mkdir(runtimeRoot,{recursive:true});
 // No schema creation against an unspecified database. Missing migrations fail with a clear gate.
 assert.equal((await admin`select to_regclass('metaontoos_personal_ai.native_credentials') is not null as ready`)[0].ready,true,'Apply additive native credentials migration to the dedicated fixture first');
 const port=await freePort();assert.ok(![3103,3104].includes(port));const origin='http://127.0.0.1:'+port;
 const config={...base,workspaceId,webOrigin:origin,auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
 app=await createApp(config);await app.listen(0,'127.0.0.1');const apiOrigin=await app.getUrl();
 const setup=async(cookie:string|undefined,path:string,payload?:unknown)=>{
  const response=await fetch(apiOrigin+path,{method:payload===undefined?'GET':'POST',headers:{Authorization:'Bearer '+config.apiToken,Origin:origin,...cookie?{Cookie:cookie}:{},...payload===undefined?{}:{'Content-Type':'application/json'}},...payload===undefined?{}:{body:JSON.stringify(payload)}});
  assert.equal(response.status,200,'Owned fixture setup '+path);return {body:await response.json() as any,cookie:response.headers.get('set-cookie')?.split(';')[0]};
 };
 const adminCookie=(await setup(undefined,'/api/auth/initialize',{email:config.auth.bootstrapEmail,password,bootstrapToken})).cookie!;privateValues.push(adminCookie);
 let shared=(await setup(adminCookie,'/api/shared/state')).body.state;
 for(const owner of owners){shared=(await setup(adminCookie,'/api/shared/commands',{revision:shared.revision,action:'member-save',payload:{id:owner.id,name:owner.id,kind:'human',email:owner.email,roleIds:[],delegateId:''}})).body.state;owner.accountId=(await setup(adminCookie,'/api/auth/accounts',{principalId:owner.id,email:owner.email,password})).body.id;}
 const image=process.env.PERSONAL_RUNTIME_IMAGE??'metaontoos-personal-dsh:0.2.1-alpha.2';
 report.imageId=JSON.parse(await dockerRun(['image','inspect',image]))[0].Id;
 const acceptanceDockerRun=async(args:string[])=>{
  if(['stop','rm'].includes(args[0])){
   try{const info=JSON.parse(await dockerRun(['inspect',args.at(-1)!]))[0];if(info.Config.Labels?.['io.metaontoos.personal-runtime.pool']===poolNamespace&&info.Config.Labels?.['io.metaontoos.personal-runtime.kind']==='native')await captureRuntime('before-'+args[0]);}catch{/* Diagnostic cannot weaken the actual ownership policy. */}
  }
  return dockerRun(args);
 };
 const proxyConfig={origin:apiOrigin,token:config.apiToken,authMode:'account'};
 const observedVerify=async(cookie:string)=>{const started=Date.now();try{const result=await requestAccountApi(proxyConfig,'/session',{cookie,timeoutMs:5000});if(result.status!==200){(report.authFailures??=[]).push({status:result.status,code:result.payload?.code,elapsedMs:Date.now()-started});throw Object.assign(Error('Personal runtime authorization unavailable.'),{status:[401,403].includes(result.status)?result.status:503});}return sessionProjection(result.payload);}catch(error:any){(report.authFailures??=[]).push({name:error.name,status:error.status??null,elapsedMs:Date.now()-started});throw error;}};
 const start=()=>startPersonalRuntime({config:proxyConfig,workspaceId,port,runtimeRoot,image,websiteRoot:resolve(root,'frontend/apps/website/dist'),recheckMs:300,verify:observedVerify,poolFactory:(options:any)=>createPersonalRuntimePool({...options,run:acceptanceDockerRun})});
 runtime=await start();assert.equal(runtime.origin,origin);
 let playwrightPackage=process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||resolve(root,'.github/ci/package.json');
 if(!ci&&!process.env.METAONTOOS_PLAYWRIGHT_PACKAGE)playwrightPackage='C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json';
 const {chromium}=createRequire(playwrightPackage)('playwright');browser=await chromium.launch({headless:true});
 for(const owner of owners){
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',colorScheme:'light'}),page=await context.newPage();page.setDefaultTimeout(15000);contexts.push(context);pages.push(page);
  page.on('pageerror',(error:Error)=>report.pageErrors.push(redact(error.message)));
  page.on('response',async(response:any)=>{const path=new URL(response.url()).pathname;if(path.startsWith('/api/')&&response.status()>=400){const entry:any={owner:owner.id,path,status:response.status(),check:current};if(path==='/api/credentials/describe'){try{entry.args=response.request().postDataJSON()?.payload?.args;entry.response=diagnosticRedact((await response.text()).slice(0,1000));}catch{}}const lifecycle=['refresh and relogin preserve own provider catalog and own history','account change and expired login stop stale native access'].includes(current)&&[401,409].includes(response.status());if(lifecycle)(report.expectedDenied??=[]).push(entry);else report.unexpectedDenied.push(entry);}});
 }
 const rpcRaw=async(owner:typeof owners[number],method:string,args:any={},options:any={})=>{
  const response=await fetch(origin+'/api/'+method,{method:'POST',headers:{Cookie:owner.cookie,Origin:origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':options.accountMatch??owner.accountId},body:JSON.stringify({type:'client-request',rpcId:randomUUID(),method,payload:{args}})});
  return {status:response.status,value:await response.json() as any};
 };
 const rpc=async(owner:typeof owners[number],method:string,args:any={})=>{const response=await rpcRaw(owner,method,args);assert.equal(response.status,200,method+' HTTP');assert.equal(response.value.result?.ok,true,method+' result: '+JSON.stringify(response.value.result?.error));return response.value.result.value;};
 const history=async(owner:typeof owners[number])=>{const projections=await rpc(owner,'session/projections',{request:{sessionId:owner.sessionId}});assert.equal(projections.kind,'sequenced');return rpc(owner,'session/page',{request:{address:{kind:'session',sessionId:owner.sessionId},throughSeq:projections.asOfSeq,maxMessages:100}});};
 await check('ordinary A/B website login and official native models UI writes encrypted own credentials',async()=>{
  for(let i=0;i<owners.length;i++){
   const owner=owners[i];await loginOwner(pages[i],origin,owner,password);
   owner.cookie=(await contexts[i].cookies()).filter((c:any)=>!c.name.startsWith('dsh-auth-')).map((c:any)=>c.name+'='+c.value).join('; ');assert.ok(owner.cookie);privateValues.push(owner.cookie);
   assert.equal((await contexts[i].cookies()).some((c:any)=>c.name.startsWith('dsh-auth-')),false);
   await configureProviders(pages[i],owner,model.baseURL);
   const catalog=JSON.stringify(await rpc(owner,'session/modelCatalog'));assert.ok(catalog.includes(owner.model));assert.ok(!catalog.includes(owners[1-i].model));
  }
  const rows=await admin`select account_id,reference,envelope from metaontoos_personal_ai.native_credentials where workspace_id=${workspaceId} and domain='reference'`;
  for(const owner of owners){assert.ok(rows.some(row=>row.account_id===owner.accountId&&row.reference==='ACCEPTANCE_PRIMARY_API_KEY'));assert.ok(!JSON.stringify(rows).includes(owner.key));}
 });
 await check('actual concurrent native composer calls consume own provider/model/key and stream distinct answers',async()=>{
  await Promise.all(owners.map((owner,i)=>nativeChat(pages[i],owner)));
  for(let i=0;i<owners.length;i++){const owner=owners[i],other=owners[1-i];assert.equal((await pages[i].locator('body').innerText()).includes(other.answer),false);const sessions=await rpc(owner,'session/list',{_request:{}});owner.sessionId=sessions.items[0]?.sessionId;assert.ok(owner.sessionId);assert.ok(model.requests.some((r:any)=>r.owner===owner.id&&r.stream&&r.modelMatches));}
  assert.ok(model.peak>=2,'Model requests must overlap');
 });
 await check('native official settings fit light/dark desktop and 390px mobile without key readback',async()=>{await captureThemes(pages[0],output,privateValues);});
 await check('refresh and relogin preserve own provider catalog and own history',async()=>{
  for(let i=0;i<owners.length;i++){const owner=owners[i];await pages[i].reload();assert.ok(JSON.stringify(await rpc(owner,'session/list',{_request:{}})).includes(owner.sessionId));await pages[i].request.post(origin+'/metaontoos-platform/auth/logout',{data:{},headers:{Origin:origin}});await loginOwner(pages[i],origin,owner,password);owner.cookie=(await contexts[i].cookies()).map((c:any)=>c.name+'='+c.value).join('; ');privateValues.push(owner.cookie);assert.ok(JSON.stringify(await rpc(owner,'session/modelCatalog')).includes(owner.model));assert.ok(JSON.stringify(await rpc(owner,'session/list',{_request:{}})).includes(owner.sessionId));}
 });
 await check('cold production factory restore retains owner volumes, config and conversation history',async()=>{
  await runtime.close();runtime=await start();for(const owner of owners){assert.ok(JSON.stringify(await rpc(owner,'session/modelCatalog')).includes(owner.model));assert.ok(JSON.stringify(await rpc(owner,'session/list',{_request:{}})).includes(owner.sessionId));assert.ok(JSON.stringify(await history(owner)).includes(owner.answer),'Cold persisted history must include own completed answer');}
 });
 await check('guessed cross-owner session/attachment and stale account headers fail closed',async()=>{
  const [a,b]=owners;assert.equal((await rpcRaw(b,'settings/describe',{}, {accountMatch:a.accountId})).status,409);
  assert.equal((await rpcRaw(a,'host/processes',{})).status,403);
  assert.ok(!JSON.stringify(await rpc(b,'session/list',{_request:{}})).includes(a.sessionId));
  for(const method of ['session/page','session/attachment']){const request=method==='session/attachment'?{sessionId:a.sessionId,attachmentId:randomUUID()}:{address:{kind:'session',sessionId:a.sessionId},throughSeq:1,maxMessages:20};const response=await rpcRaw(b,method,{request});assert.equal(response.value.result?.ok,false,method+' guessed other session must fail');assert.ok(!JSON.stringify(response.value).includes(a.answer));}
  const unauthorized=await fetch(origin+'/api/settings/describe',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({type:'client-request',rpcId:randomUUID(),method:'settings/describe',payload:{args:{}}})});assert.equal(unauthorized.status,401);
  report.streams=await verifyStreamIsolation(origin,owners);
 });
 await check('missing and revoked A key cannot consume B credentials or a global fallback',async()=>{
  const [a,b]=owners;const before=model.requests.filter((r:any)=>r.owner==='b').length;
  await rpc(a,'credentials/unset',{ref:'ACCEPTANCE_PRIMARY_API_KEY'});
  const description=await rpc(a,'credentials/describe',{refs:['ACCEPTANCE_PRIMARY_API_KEY']});assert.ok(!JSON.stringify(description).includes(a.key));
  // Explicit native prompt; a failed key resolution may return immediately or arrive as a session error.
  const missing=await rpcRaw(a,'session/prompt',{request:{requestId:randomUUID(),mode:'queue',sessionId:a.sessionId,content:[{type:'text',text:'missing-key acceptance'}]}});assert.equal(missing.status,200);assert.equal(missing.value.result?.error?.code,'session/provider-credentials-unavailable');
  await new Promise(resolve=>setTimeout(resolve,1200));assert.equal(model.requests.filter((r:any)=>r.owner==='b').length,before);
  await rpc(a,'credentials/set',{ref:'ACCEPTANCE_PRIMARY_API_KEY',value:a.key});model.revoke(a.key);
  const revoked=await rpcRaw(a,'session/prompt',{request:{requestId:randomUUID(),mode:'queue',sessionId:a.sessionId,content:[{type:'text',text:'revoked-key acceptance'}]}});assert.equal(revoked.status,200);assert.equal(revoked.value.result?.ok,true);
  await new Promise(resolve=>setTimeout(resolve,1200));assert.equal(model.requests.filter((r:any)=>r.owner==='b').length,before);assert.ok(model.rejected.some((request:any)=>request.owner==='a'&&request.status===401),'Revoked own credential must reach the controlled rejection');model.restore(a.key);
  assert.ok(JSON.stringify(await rpc(b,'session/modelCatalog')).includes(b.model));
 });
 await check('unreachable own provider fails without another account or provider fallback',async()=>{
  const a=owners[0],before=model.requests.length;
  await rpc(a,'session/cancel',{request:{sessionId:a.sessionId}});
  const description=await rpc(a,'settings/describe'),ns=description.namespaces.find((value:any)=>value.ns==='llm-pi-ai');assert.ok(ns);
  await rpc(a,'settings/mutate',{ns:'llm-pi-ai',expectedRevision:ns.revision,ops:[{op:'set',path:['providers','acceptance-primary','baseURL'],value:'http://127.0.0.1:1/v1'}]});
  const created=await rpc(a,'session/create',{request:{cwd:'/workspace'}}),sessionId=created.sessionId;
  await rpc(a,'session/selectModel',{request:{sessionId,provider:'acceptance-primary',model:a.model}});
  await rpc(a,'session/prompt',{request:{requestId:randomUUID(),mode:'queue',sessionId,content:[{type:'text',text:'unreachable acceptance'}]}});
  await new Promise(resolve=>setTimeout(resolve,1500));assert.equal(model.requests.length,before,'Unreachable route must not invoke configured secondary or B model');
  await rpc(a,'session/cancel',{request:{sessionId}});
  const fresh=await rpc(a,'settings/describe'),revision=fresh.namespaces.find((value:any)=>value.ns==='llm-pi-ai').revision;
  await rpc(a,'settings/mutate',{ns:'llm-pi-ai',expectedRevision:revision,ops:[{op:'set',path:['providers','acceptance-primary','baseURL'],value:model.baseURL}]});
 });
 await check('account change and expired login stop stale native access',async()=>{
  const [a,b]=owners,activeSocket=await connectStream(origin,b);
  const closed=new Promise<void>((done,reject)=>{const timer=setTimeout(()=>{activeSocket.terminate();reject(Error('Expired account native stream remained open'));},10000);activeSocket.once('close',()=>{clearTimeout(timer);done();});});
  await pages[0].request.post(origin+'/metaontoos-platform/auth/login',{data:{email:b.email,password},headers:{Origin:origin}});
  const changedCookie=(await contexts[0].cookies()).map((c:any)=>c.name+'='+c.value).join('; ');privateValues.push(changedCookie);
  assert.equal((await rpcRaw({...a,cookie:changedCookie},'settings/describe')).status,409);
  await admin`update metaontoos_identity.sessions set expires_at=created_at+interval '1 millisecond' where workspace_id=${workspaceId} and account_id=${b.accountId}`;
  assert.equal((await rpcRaw(b,'settings/describe')).status,401);await closed;await pages[1].reload();await pages[1].waitForURL(url=>url.pathname==='/website/login');
 });
 assert.deepEqual(report.pageErrors,[],'Unexpected browser runtime errors');assert.deepEqual(report.unexpectedDenied,[],'Unexpected denied official browser calls');report.completed=true;
}catch(error){report.failure={check:current,message:redact(error)};console.error('Native personal runtime acceptance failed at '+current+'; safe report written.');process.exitCode=1;
 await captureRuntime().catch(error=>{report.runtimeDiagnosticFailure=diagnosticRedact(error);});
 report.failure.pages=[];
 for(let i=0;i<pages.length;i++){const page=pages[i];report.failure.pages.push({owner:owners[i].id,path:new URL(page.url()==='about:blank'?'http://invalid/':page.url()).pathname,alerts:await page.getByRole('alert').allTextContents().then((values:string[])=>values.map(redact)),buttons:await page.getByRole('button').allTextContents().then((values:string[])=>values.map(redact)),dialogs:await page.getByRole('dialog').allTextContents().then((values:string[])=>values.map(redact))});await safeScreenshot(page,resolve(runtimeRoot,'failure-'+i+'.png'),privateValues).catch(()=>{});}
 await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));
 if(!ci&&process.env.METAONTOOS_PERSONAL_DIAGNOSE==='true'){console.log('DIAGNOSTIC failure captured under '+runtimeRoot+'; retaining owned runtime for 60 seconds before cleanup.');await new Promise(resolve=>setTimeout(resolve,60000));}
}finally{
 const cleanupStage=async(stage:string)=>{report.cleanup.stage=stage;await mkdir(output,{recursive:true});await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));};
 await cleanupStage('browser');try{await browser?.close();}catch(error){report.cleanup.browserFailure=diagnosticRedact(error);process.exitCode=1;}
 await cleanupStage('factory');try{await runtime?.close();report.cleanup.runtime=true;}catch(error){report.cleanup.runtimeFailure=diagnosticRedact(error);process.exitCode=1;}
 await cleanupStage('api-and-fixtures');await app?.close();await provider.close();await model.close();report.modelRequests=model.requests;report.modelRejected=model.rejected;report.modelPeak=model.peak;
 await cleanupStage('docker-owned-resources');
 try{
  report.cleanup.remainingContainers=String(await dockerRun(['ps','-aq','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace])).trim().split(/\r?\n/).filter(Boolean);assert.deepEqual(report.cleanup.remainingContainers,[],'Owned factory must remove native and lease containers');
  report.cleanup.remainingNetworks=String(await dockerRun(['network','ls','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace,'--format','{{.Name}}'])).trim().split(/\r?\n/).filter(Boolean);assert.deepEqual(report.cleanup.remainingNetworks,[],'Owned factory must remove own networks');
  const volumes=String(await dockerRun(['volume','ls','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace,'--format','{{.Name}}'])).trim().split(/\r?\n/).filter(Boolean);
  for(const name of volumes){const info=JSON.parse(await dockerRun(['volume','inspect',name]))[0];assert.equal(info.Labels?.['io.metaontoos.personal-runtime.pool'],poolNamespace);assert.equal(info.Labels?.['io.metaontoos.personal-runtime'],'true');assert.equal(String(await dockerRun(['ps','-aq','--filter','volume='+name])).trim(),'','No live/remaining container may use a removed volume');await dockerRun(['volume','rm',name]);}report.cleanup.volumes=true;
 }catch(error){report.cleanup.volumeFailure=redact(error);process.exitCode=1;}
 await cleanupStage('database-owned-rows');
 try{
  const tables=['metaontoos_personal_ai.native_credentials','metaontoos_personal_ai.secrets','metaontoos_personal_ai.configs','metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_shared.history','metaontoos_shared.secrets'];
  for(const table of tables)await admin`delete from ${admin(table)} where workspace_id=${workspaceId}`;
  await admin`delete from metaontoos_shared.workspaces where id=${workspaceId}`;
  for(const table of tables)assert.equal((await admin`select 1 from ${admin(table)} where workspace_id=${workspaceId}`).length,0);report.cleanup.database=true;
 }catch(error){report.cleanup.databaseFailure=redact(error);process.exitCode=1;}
 await admin.end();report.cleanup.stage='complete';await mkdir(output,{recursive:true});const safeReport=JSON.stringify(report,null,2);await writeFile(resolve(output,'report.json'),safeReport);await writeFile(resolve(runtimeRoot,'report.json'),safeReport,{mode:0o600});
}
if(report.completed&&report.cleanup.database&&report.cleanup.volumes)console.log('Native personal runtime acceptance passed; controlled providers only; owned resources cleaned.');
