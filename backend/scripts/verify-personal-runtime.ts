/** Task 4: actual Nest/PostgreSQL + production account gateway + Docker + official browser + controlled SSE model. */
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import nodeHttp,{request as httpRequest} from 'node:http';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile,writeFile,unlink} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {providerFixture} from '../tests/identity-provider-fixture.ts';
// @ts-ignore passive fixture generation/close diagnostics
import {createRuntimeGeneration,unexpectedPoolFailures} from '../../integrations/dsh-workbench/verification/personal-runtime/runtime-diagnostics.mjs';
// @ts-ignore production auth transport used unchanged for timing diagnostics
import {requestAccountApi,sessionProjection} from '../../integrations/dsh-workbench/src/account-auth-host.mjs';
// @ts-ignore production gateway boundary
import {startPersonalRuntime} from '../../integrations/dsh-workbench/src/personal-runtime-server.mjs';
// @ts-ignore actual Docker boundary
import {dockerRun,createPersonalRuntimePool} from '../../integrations/dsh-workbench/src/personal-runtime-pool.mjs';
// @ts-ignore acceptance helper
import {startModelFixture} from '../../integrations/dsh-workbench/verification/personal-runtime/model-fixture.mjs';
// @ts-ignore fixture activation identity, not reusable Docker name
import {createActivationInspector} from '../../integrations/dsh-workbench/verification/personal-runtime/activation-inspector.mjs';
// @ts-ignore official browser helper
import {loginOwner,openOwnerWorkbench,configureProviders,nativeChat,captureThemes,safeScreenshot,isKnownOfficialShellDenial} from '../../integrations/dsh-workbench/verification/personal-runtime/browser.mjs';
// @ts-ignore runtime-matched official native RPC
import {MODEL_CATALOG_RPC} from '../../integrations/dsh-workbench/verification/personal-runtime/native-rpc.mjs';
// @ts-ignore native WS acceptance
import {verifyStreamIsolation,connectStream} from '../../integrations/dsh-workbench/verification/personal-runtime/streams.mjs';
// @ts-ignore meaningful native proof assertions
import {overlappingOwnerRequests,terminalTurnFor,findUploadedImage,imageAttachmentReadRequest,isAttachmentAccessDeniedErrorCode} from '../../integrations/dsh-workbench/verification/personal-runtime/assertions.mjs';
// @ts-ignore actual employee UI and personal native Remote boundary
import {verifyEmployeeNativeCatalog} from '../../integrations/dsh-workbench/verification/ai-service/employees/native-catalog.mjs';
// @ts-ignore employee catalog ontology fixture
import {seedEmployeeCatalogOntology} from '../../integrations/dsh-workbench/verification/ai-service/employees/catalog-fixture.mjs';
// @ts-ignore explicit disposable CI graph fixture
import {explicitCiOntologyKernel} from '../../integrations/dsh-workbench/verification/personal-runtime/ci-runtime-config.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url)),output=resolve(root,'integrations/dsh-workbench/verification/personal-runtime');
const base=await readConfig(),database=new URL(base.databaseUrl).pathname.slice(1),ci=process.env.CI==='true';
const resourceLimits=ci?(process.env.METAONTOOS_PERSONAL_RUNTIME_RESOURCE_LIMITS??'per-runtime'):'per-runtime';
assert.ok(['per-runtime','parent-aggregate'].includes(resourceLimits),'Unknown personal runtime resource limits policy');
const ciOntologyKernel=ci?explicitCiOntologyKernel({origin:process.env.METAONTOOS_CI_NEO4J_ORIGIN,password:process.env.METAONTOOS_CI_NEO4J_PASSWORD}):undefined;
if(ci)assert.ok(process.env.METAONTOOS_CI_DATABASE_URL&&database==='postgres','Explicit disposable CI database required');
else assert.ok(process.env.NODE_ENV==='test'&&process.env.METAONTOOS_ACCEPTANCE_MUTATIONS==='true'&&database==='metaontoos_personal_ai_928cde4c85'&&new URL(base.databaseUrl).port==='56422'&&database===process.env.METAONTOOS_TEST_DATABASE_NAME,'Exact dedicated test database required before any mutation');
const adminUrl=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl;
assert.equal(new URL(adminUrl).pathname,'/'+database);assert.equal(new URL(adminUrl).host,new URL(base.databaseUrl).host);
if(ci)assert.equal(new URL(adminUrl).href,new URL(process.env.METAONTOOS_CI_DATABASE_URL!).href);
const runId='native-acceptance-'+randomUUID(),workspaceId=runId,runtimeRoot=resolve(root,'.local',runId);
const privateValues=[base.apiToken,base.vaultKey!,randomUUID()],password=privateValues[2]+'-Fixture!',bootstrapToken=randomUUID();privateValues.push(password,bootstrapToken,base.databaseUrl,adminUrl,new URL(base.databaseUrl).password,new URL(adminUrl).password);
const owners=['a','b'].map(id=>{const channels=['primary','secondary'].map(channel=>({route:'acceptance-'+channel,key:'controlled-'+randomUUID(),model:'controlled-model-'+id+'-'+channel,answer:'CONTROLLED_NATIVE_ANSWER_'+id.toUpperCase()+'_'+channel.toUpperCase()}));return {id,email:id+'@example.test',channels,...channels[0],accountId:'',cookie:'',sessionId:'',savedProviders:0};});privateValues.push(...owners.flatMap(owner=>owner.channels.map(channel=>channel.key)));
const attachment={name:'private-a.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')};
const report:any={generatedAt:new Date().toISOString(),scope:'Controlled identity and model fixtures; actual Nest/PostgreSQL, production gateway, isolated Docker and official dsh browser',runId,database,resourceLimits,checks:[],pageErrors:[],unexpectedDenied:[],modelRequests:[],completed:false,cleanup:{database:false,volumes:false},externalProviderConfirmed:false};
const admin=postgres(adminUrl,{max:1,onnotice:()=>{}}),provider=await providerFixture(),model=await startModelFixture(owners,{latencyMs:2500,onRequest:(entry:any)=>console.log('MODEL controlled fixture request owner='+entry.owner+' channel='+entry.channel+' stream='+entry.stream+' modelMatches='+entry.modelMatches)});
let app:Awaited<ReturnType<typeof createApp>>|undefined,runtime:any,browser:any;let current='initialization';
const pages:any[]=[],contexts:any[]=[],poolNamespace=createHash('sha256').update(process.platform==='win32'?runtimeRoot.toLowerCase():runtimeRoot).digest('hex').slice(0,12);
const privateBindings=new Map<string,any>();
const observedActivations=new WeakMap<object,number>();let activationCount=0;
const inspectImageClient=createActivationInspector(async(instance:any)=>{
 const native=JSON.parse(await dockerRun(['inspect',instance.id]))[0];assert.equal(native.Config.Labels['io.metaontoos.personal-runtime.pool'],poolNamespace);assert.equal(native.Config.Labels['io.metaontoos.personal-runtime.kind'],'native');assert.equal(native.Image,report.imageId);
 const digest=String(await dockerRun(['exec',native.Id,'sha256sum','/opt/metaontoos/client.js'])).trim().split(/\s/)[0];assert.equal(digest,report.imageReceipt.clientSha);report.imageClientSha256=digest;report.imageClientShaSource='sha256sum inside every verified own immutable native container activation';(report.imageClientInspections??=[]).push({activation:observedActivations.get(instance),containerName:instance.id,container:native.Id,image:native.Image,clientSha256:digest});
});
const privateNativeOrigins=new Map<string,string>(),originalHttpRequest=nodeHttp.request;
nodeHttp.request=function(...args:any[]){const request=originalHttpRequest.apply(this,args as any),target=args[0] instanceof URL?args[0]:null,owner=target?privateNativeOrigins.get(target.origin):undefined;if(owner){const started=Date.now(),path=target.pathname;request.once('error',(error:any)=>(report.nativeUpstreamFailures??=[]).push({owner,path,code:error.code??null,syscall:error.syscall??null,name:error.name,reusedSocket:request.reusedSocket===true,elapsedMs:Date.now()-started,check:current}));}return request;} as typeof nodeHttp.request;
const inFlightEnsures=new Map<string,number>();
const check=async(name:string,run:()=>Promise<void>)=>{current=name;console.log('CHECK '+name);await run();report.checks.push(name);console.log('PASS '+name);};
const freePort=()=>new Promise<number>((done,reject)=>{const s=createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const port=(s.address() as {port:number}).port;s.close(()=>done(port));});});
const redact=(value:unknown)=>privateValues.filter(Boolean).reduce((text,key)=>text.split(key).join('[redacted]'),String(value));
const diagnosticRedact=(value:unknown)=>redact(value).replace(/([?&]token=)[^\s"&]+/gi,'$1[redacted]').replace(/(Bearer\s+)[^\s"',;]+/gi,'$1[redacted]').replace(/((?:dsh-auth-[^=\s]+?|metaontoos_session)=)[^\s;"']+/gi,'$1[redacted]').replace(/(METAONTOOS_[A-Z_]*(?:TOKEN|CAPABILITY|KEY)=)[^\s]+/g,'$1[redacted]').replace(/\b[A-Za-z0-9_-]{40,}\b/g,'[redacted-long-id]');
const observeGateway=(server:any)=>server.prependListener('request',(req:any,res:any)=>{
 const started=Date.now(),path=new URL(req.url,'http://fixture.invalid').pathname,chunks:Buffer[]=[];let length=0,finished=false,contentType:any=null;
 const observe=(chunk:any)=>{if(res.statusCode<400||chunk===undefined||chunk===null||typeof chunk==='function'||length>=1024)return;const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);const part=bytes.subarray(0,1024-length);chunks.push(part);length+=part.length;};
 const originalWrite=res.write,originalEnd=res.end,originalHead=res.writeHead;
 res.writeHead=function(status:any,...args:any[]){const headers=args.find(value=>value&&typeof value==='object'&&!Array.isArray(value));contentType=headers?.['content-type']??headers?.['Content-Type']??contentType;return originalHead.call(this,status,...args);};
 res.write=function(chunk:any,...args:any[]){observe(chunk);return originalWrite.call(this,chunk,...args);};
 res.end=function(chunk:any,...args:any[]){observe(chunk);return originalEnd.call(this,chunk,...args);};
 const record=(phase:string)=>{const entry:any={phase,path,method:req.method,status:res.statusCode,contentType:res.getHeader('content-type')??contentType,elapsedMs:Date.now()-started,check:current};if(res.statusCode>=400){try{const value=JSON.parse(Buffer.concat(chunks).toString());entry.code=diagnosticRedact(value.code??value.result?.error?.code??'');entry.message=diagnosticRedact(value.message??value.result?.error?.message??'').slice(0,256);}catch{entry.code='NON_JSON_OR_INCOMPLETE';}}(report.gatewayDiagnostics??=[]).push(entry);};
 req.once('aborted',()=>record('request-aborted'));res.once('finish',()=>{finished=true;if(res.statusCode>=400)record('response-finish');});res.once('close',()=>{if(!finished)record('response-close');});
});
const captureRuntime=async(stage='failure')=>{
 const ids=String(await dockerRun(['ps','-aq','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace])).trim().split(/\r?\n/).filter(Boolean);report.runtimeDiagnostics??=[];
 for(const id of ids){const info=JSON.parse(await dockerRun(['inspect',id]))[0];assert.equal(info.Config.Labels['io.metaontoos.personal-runtime.pool'],poolNamespace);const entry:any={stage,name:info.Name,state:info.State.Status,kind:info.Config.Labels['io.metaontoos.personal-runtime.kind'],exitCode:info.State.ExitCode};
  const result=await promisify(execFile)('docker',['logs','--tail','120',id],{windowsHide:true,maxBuffer:2*1024*1024}).catch(error=>({stdout:error.stdout??'',stderr:error.stderr??''}));
  const log=diagnosticRedact(result.stdout+'\n'+result.stderr);await writeFile(resolve(runtimeRoot,info.Name.replace(/^\//,'')+'-'+stage+'-runtime.log'),log,{mode:0o600});entry.errors=log.split(/\r?\n/).filter(line=>/error|failed|exception|unavailable|denied/i.test(line)).slice(-24);report.runtimeDiagnostics.push(entry);
 }
};
const diagnosePool=async()=>{
 report.privateNativeProbes=[];
 for(const owner of owners){const binding=privateBindings.get(owner.accountId);if(!binding)continue;
  try{const response=await fetch(runtime.origin+'/metaontoos-platform/dsh-runtime',{headers:{Cookie:owner.cookie,Origin:runtime.origin,'X-MetaOntoOS-Account-Match':owner.accountId},signal:AbortSignal.timeout(15000)});const value=await response.json() as any;(report.reconcilerDiagnostics??=[]).push({owner:owner.id,httpStatus:response.status,contentType:response.headers.get('content-type'),status:value.status??null,publishedVersion:value.publishedVersion??null,appliedVersion:value.appliedVersion??null,checkedAt:value.checkedAt??null,appliedAt:value.appliedAt??null,code:value.code??null});}catch(error){(report.reconcilerDiagnostics??=[]).push({owner:owner.id,failure:diagnosticRedact(error)});}
  for(let attempt=0;attempt<3;attempt++){
   const result:any={owner:owner.id,attempt,phase:'pool.ensure'},started=Date.now();
   try{
    const instance=await binding.pool.ensure(binding.owner);result.ensureMs=Date.now()-started;result.ensureReady=!!instance;
    for(const method of ['llm/listProviders','settings/describe']){
     const body=JSON.stringify({type:'client-request',rpcId:randomUUID(),method,payload:{args:{}}});
     const probe:any=await new Promise((done,reject)=>{const request=httpRequest(new URL('/api/'+method,instance.origin),{method:'POST',headers:{Host:instance.authority,Origin:runtime.origin,Cookie:instance.cookie+'; '+owner.cookie,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)},timeout:10000},response=>{const chunks:Buffer[]=[];response.on('data',chunk=>chunks.push(chunk));response.on('end',()=>{try{const value=JSON.parse(Buffer.concat(chunks).toString());done({method,status:response.statusCode,ok:value.result?.ok??null,code:value.result?.error?.code??value.code??null});}catch{done({method,status:response.statusCode,code:'NON_JSON'});}});});request.once('error',reject);request.once('timeout',()=>request.destroy(Error('probe timeout')));request.end(body);});
     (result.upstream??=[]).push(probe);
     const publicResponse=await fetch(runtime.origin+'/api/'+method,{method:'POST',headers:{Cookie:owner.cookie,Origin:runtime.origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':owner.accountId},body,signal:AbortSignal.timeout(15000)});const publicBody=await publicResponse.json() as any;
     (result.public??=[]).push({method,status:publicResponse.status,ok:publicBody.result?.ok??null,code:publicBody.result?.error?.code??publicBody.code??null});
    }
   }catch(error:any){result.failure={phase:result.ensureReady?'native-http':'pool.ensure',name:error.name,code:error.code??null,message:diagnosticRedact(error.message)};}
   report.privateNativeProbes.push(result);
   await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));console.log('DIAGNOSTIC owner='+owner.id+' attempt='+attempt+' ensure='+result.ensureReady+' upstream='+JSON.stringify(result.upstream??[])+' public='+JSON.stringify(result.public??[])+' failure='+JSON.stringify(result.failure??null));
  }
 }
};
const diagnoseOwnPrompt=async()=>{
 const owner=owners[0];if(!owner.cookie)return;
 const evidence:any={owner:'a',scope:'diagnostic controlled native prompt after original failed gate; never external proof',steps:[]};report.promptDiagnostic=evidence;
 const call=async(method:string,args:any)=>{const response=await fetch(runtime.origin+'/api/'+method,{method:'POST',headers:{Cookie:owner.cookie,Origin:runtime.origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':owner.accountId},body:JSON.stringify({type:'client-request',rpcId:randomUUID(),method,payload:{args}}),signal:AbortSignal.timeout(15000)});const value=await response.json() as any;evidence.steps.push({method,status:response.status,ok:value.result?.ok??null,code:value.result?.error?.code??value.code??null});assert.equal(response.status,200);assert.equal(value.result?.ok,true);return value.result.value;};
 try{
  const catalog=await call(MODEL_CATALOG_RPC,{});if(!JSON.stringify(catalog).includes(owner.model)){evidence.skipped='A own configured model is absent; no prompt sent';return;}
  const session=await call('session/create',{request:{cwd:'/workspace'}});await call('session/selectModel',{request:{sessionId:session.sessionId,provider:'acceptance-primary',model:owner.model}});
  const before=model.requests.filter((value:any)=>value.owner==='a').length,requestId=randomUUID();await call('session/prompt',{request:{requestId,sessionId:session.sessionId,mode:'queue',content:[{type:'text',text:'Diagnostic: return the controlled answer for my account.'}]}});
  const deadline=Date.now()+60000;while(Date.now()<deadline){const projections=await call('session/projections',{request:{sessionId:session.sessionId}}),page=await call('session/page',{request:{address:{kind:'session',sessionId:session.sessionId},throughSeq:projections.asOfSeq,maxMessages:100}}),terminal=terminalTurnFor(page.records,requestId);if(terminal){evidence.terminal={kind:terminal.reason.kind,code:terminal.reason.error?.code??null,message:diagnosticRedact(terminal.reason.error?.message??'')};evidence.ownAnswerInHistory=JSON.stringify(page).includes(owner.answer);break;}await new Promise(resolve=>setTimeout(resolve,1000));}
  evidence.controlledRequestObserved=model.requests.filter((value:any)=>value.owner==='a').length>before;if(!evidence.terminal)evidence.pendingAtDiagnosticDeadline=true;
 }catch(error){evidence.failure=diagnosticRedact(error);}
 await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));console.log('DIAGNOSTIC A controlled prompt '+JSON.stringify(evidence));
};
const snapshotPages=async()=>{
 const snapshots=[];
 for(let i=0;i<pages.length;i++){const page=pages[i];snapshots.push({owner:owners[i].id,path:new URL(page.url()==='about:blank'?'http://invalid/':page.url()).pathname,body:await page.locator('body').innerText().then((value:string)=>diagnosticRedact(value).slice(0,2000)).catch(()=>''),alerts:await page.getByRole('alert').allTextContents().then((values:string[])=>values.map(redact)),buttons:await page.getByRole('button').evaluateAll((nodes:Element[])=>nodes.map(node=>({text:node.textContent,ariaLabel:node.getAttribute('aria-label'),title:node.getAttribute('title'),role:node.getAttribute('role')}))).then((value:unknown)=>JSON.parse(diagnosticRedact(JSON.stringify(value)))),inputs:await page.locator('input').evaluateAll((nodes:Element[])=>nodes.map(node=>({ariaLabel:node.getAttribute('aria-label'),placeholder:node.getAttribute('placeholder'),type:node.getAttribute('type')}))),dialogs:await page.getByRole('dialog').allTextContents().then((values:string[])=>values.map(redact))});await safeScreenshot(page,resolve(runtimeRoot,'failure-'+i+'.png'),privateValues).catch(()=>{});}
 return snapshots;
};
try {
 await mkdir(output,{recursive:true});await mkdir(runtimeRoot,{recursive:true});
 report.sourceRevision=(await promisify(execFile)('git',['rev-parse','HEAD'],{cwd:root,windowsHide:true})).stdout.trim();report.runnerSha256=createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex');
 // No schema creation against an unspecified database. Missing migrations fail with a clear gate.
 assert.equal((await admin`select to_regclass('metaontoos_personal_ai.native_credentials') is not null as ready`)[0].ready,true,'Apply additive native credentials migration to the dedicated fixture first');
 const port=await freePort();assert.ok(![3103,3104].includes(port));const origin='http://127.0.0.1:'+port;
  const config={...base,...(ciOntologyKernel?{ontologyKernel:ciOntologyKernel}:{}),workspaceId,webOrigin:origin,auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
 app=await createApp(config);await app.listen(0,'127.0.0.1');const apiOrigin=await app.getUrl();
 const setup=async(cookie:string|undefined,path:string,payload?:unknown)=>{
  const response=await fetch(apiOrigin+path,{method:payload===undefined?'GET':'POST',headers:{Authorization:'Bearer '+config.apiToken,Origin:origin,...cookie?{Cookie:cookie}:{},...payload===undefined?{}:{'Content-Type':'application/json'}},...payload===undefined?{}:{body:JSON.stringify(payload)}});
  assert.equal(response.status,200,'Owned fixture setup '+path);return {body:await response.json() as any,cookie:response.headers.get('set-cookie')?.split(';')[0]};
 };
 const adminCookie=(await setup(undefined,'/api/auth/initialize',{email:config.auth.bootstrapEmail,password,bootstrapToken})).cookie!;privateValues.push(adminCookie);
 let shared=(await setup(adminCookie,'/api/shared/state')).body.state;
 for(const owner of owners){shared=(await setup(adminCookie,'/api/shared/commands',{revision:shared.revision,action:'member-save',payload:{id:owner.id,name:owner.id,kind:'human',email:owner.email,roleIds:[],delegateId:''}})).body.state;owner.accountId=(await setup(adminCookie,'/api/auth/accounts',{principalId:owner.id,email:owner.email,password})).body.id;}
 report.imageReceipt=JSON.parse(await readFile(resolve(root,'integrations/dsh-workbench/.local/personal-runtime-image.json'),'utf8'));
 const imageReference=process.env.PERSONAL_RUNTIME_IMAGE??report.imageReceipt.imageId;
 report.imageId=JSON.parse(await dockerRun(['image','inspect',imageReference]))[0].Id;assert.equal(report.imageId,report.imageReceipt.imageId);report.imageReference=imageReference;const image=report.imageId;
 const acceptanceDockerRun=async(args:string[])=>{
  const commandStarted=Date.now();
  if(['stop','rm'].includes(args[0])){
   try{const info=JSON.parse(await dockerRun(['inspect',args.at(-1)!]))[0];if(info.Config.Labels?.['io.metaontoos.personal-runtime.pool']===poolNamespace&&info.Config.Labels?.['io.metaontoos.personal-runtime.kind']==='native')await captureRuntime('before-'+args[0]);}catch{/* Diagnostic cannot weaken the actual ownership policy. */}
  }
  try{const result=await dockerRun(args);(report.dockerCommands??=[]).push({verb:args[0],...['volume','network','container'].includes(args[0])?{subcommand:args[1]}:{},elapsedMs:Date.now()-commandStarted,exitCode:0});return result;}catch(error:any){const entry={verb:args[0],elapsedMs:Date.now()-commandStarted,exitCode:error.code??null,resourceMissing:/No such (?:object|container|volume|network)|not found/i.test(error.stderr??'')};(report.dockerFailures??=[]).push(entry);(report.dockerCommands??=[]).push(entry);throw error;}
 };
 const proxyConfig={origin:apiOrigin,token:config.apiToken,authMode:'account'};
 const observedVerify=async(cookie:string)=>{const started=Date.now();try{const result=await requestAccountApi(proxyConfig,'/session',{cookie,timeoutMs:5000});if(result.status!==200){(report.authFailures??=[]).push({check:current,status:result.status,code:result.payload?.code,elapsedMs:Date.now()-started});throw Object.assign(Error('Personal runtime authorization unavailable.'),{status:[401,403].includes(result.status)?result.status:503});}return sessionProjection(result.payload);}catch(error:any){(report.authFailures??=[]).push({check:current,name:error.name,status:error.status??null,elapsedMs:Date.now()-started});throw error;}};
  const start=async()=>{const generation=createRuntimeGeneration(report,()=>current);const started=await startPersonalRuntime({config:proxyConfig,workspaceId,port,runtimeRoot,image,websiteRoot:resolve(root,'frontend/apps/website/dist'),verify:observedVerify,poolFactory:(options:any)=>{const pool=createPersonalRuntimePool({...options,resourceLimits,run:acceptanceDockerRun});return generation.pool({...pool,async ensure(owner:any){privateBindings.set(owner.accountId,{owner,pool});const started=Date.now(),concurrent=(inFlightEnsures.get(owner.accountId)??0)+1;inFlightEnsures.set(owner.accountId,concurrent);const event:any={generation:generation.record.id,startedAt:started,check:current,phase:'ensure',owner:owners.find(value=>value.accountId===owner.accountId)?.id??'fixture-other',inFlight:concurrent};try{const result=await pool.ensure(owner);if(!observedActivations.has(result)){observedActivations.set(result,++activationCount);(report.nativeActivations??=[]).push({activation:activationCount,containerName:result.id,observedAt:Date.now(),check:current});}await inspectImageClient(result);privateNativeOrigins.set(new URL(result.origin).origin,event.owner);event.ok=true;return result;}catch(error:any){event.ok=false;event.message=diagnosticRedact(error.message);event.failure={name:error.name,code:error.code??null};(report.poolFailures??=[]).push(event);throw error;}finally{inFlightEnsures.set(owner.accountId,(inFlightEnsures.get(owner.accountId)??1)-1);event.endedAt=Date.now();event.elapsedMs=event.endedAt-started;(report.poolEnsures??=[]).push(event);}}});}});observeGateway(started.server);return generation.runtime(started);};
 runtime=await start();assert.equal(runtime.origin,origin);
 let playwrightPackage=process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||resolve(root,'.github/ci/package.json');
 if(!ci&&!process.env.METAONTOOS_PLAYWRIGHT_PACKAGE)playwrightPackage='C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json';
 const {chromium}=createRequire(playwrightPackage)('playwright');browser=await chromium.launch({headless:true});
 for(const owner of owners){
  const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN',colorScheme:'light'}),page=await context.newPage();page.setDefaultTimeout(15000);contexts.push(context);pages.push(page);
  context.on('serviceworker',(worker:any)=>(report.browserWorkers??=[]).push({owner:owner.id,kind:'serviceworker',path:new URL(worker.url()).pathname}));
  page.on('worker',(worker:any)=>(report.browserWorkers??=[]).push({owner:owner.id,kind:'worker',path:new URL(worker.url()).pathname}));
  page.on('pageerror',(error:Error)=>report.pageErrors.push(redact(error.message)));
  page.on('console',(message:any)=>{if(message.type()==='error')(report.consoleErrors??=[]).push({owner:owner.id,text:diagnosticRedact(message.text()).slice(0,1000)});});
  context.on('requestfailed',(request:any)=>{const path=new URL(request.url()).pathname;if(path.startsWith('/api/'))(report.nativeRequestFailures??=[]).push({owner:owner.id,path,method:request.method(),check:current,message:diagnosticRedact(request.failure()?.errorText??'unknown')});});
  context.on('response',async(response:any)=>{
   const path=new URL(response.url()).pathname,method=response.request().method(),status=response.status();
   if(path.startsWith('/api/')&&status>=400){
    const entry:any={owner:owner.id,path,method,status,contentType:response.headers()['content-type']??null,check:current};
    if(isKnownOfficialShellDenial(entry)){report.knownOfficialShellDenied??=[];report.knownOfficialShellDenied.push(entry);return;}
    const lifecycle=['refresh and relogin preserve own provider catalog and own history','account change and expired login stop stale native access'].includes(current)&&[401,409].includes(status);if(lifecycle)(report.expectedDenied??=[]).push(entry);else report.unexpectedDenied.push(entry);
    try{if(path==='/api/credentials/describe')entry.args=response.request().postDataJSON()?.payload?.args;const text=await response.text();entry.response=diagnosticRedact(text.slice(0,1000));try{const value=JSON.parse(text);entry.code=value.code??value.result?.error?.code??null;}catch{entry.code='NON_JSON';}}catch{entry.bodyUnavailable=true;}
   }else if(path.startsWith('/metaontoos-platform/')&&path.includes('-api')&&status>=400)(report.businessDenied??=[]).push({owner:owner.id,path,status,check:current,fixtureHasBusinessRole:false});
  });
 }
 const rpcRaw=async(owner:typeof owners[number],method:string,args:any={},options:any={})=>{
  const response=await fetch(origin+'/api/'+method,{method:'POST',headers:{Cookie:owner.cookie,Origin:origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':options.accountMatch??owner.accountId},body:JSON.stringify({type:'client-request',rpcId:randomUUID(),method,payload:{args}})});
  return {status:response.status,value:await response.json() as any};
 };
 const rpc=async(owner:typeof owners[number],method:string,args:any={})=>{const response=await rpcRaw(owner,method,args);assert.equal(response.status,200,method+' HTTP');assert.equal(response.value.result?.ok,true,method+' result: '+JSON.stringify(response.value.result?.error));return response.value.result.value;};
 const closedStream=(socket:any,label:string)=>new Promise<void>((done,reject)=>{const timer=setTimeout(()=>{socket.terminate();reject(Error(label+' stale native stream remained open'));},15000);socket.once('close',()=>{clearTimeout(timer);done();});});
 const capabilityStatus=async(capability:string)=>{privateValues.push(capability);const url=new URL('/api/auth/session',runtime.brokerOrigin);url.hostname='127.0.0.1';const response=await fetch(url,{headers:{Authorization:'Bearer '+capability},signal:AbortSignal.timeout(15000)});await response.arrayBuffer();return response.status;};
 const history=async(owner:typeof owners[number],sessionId=owner.sessionId)=>{const projections=await rpc(owner,'session/projections',{request:{sessionId}});assert.equal(projections.kind,'sequenced');return rpc(owner,'session/page',{request:{address:{kind:'session',sessionId},throughSeq:projections.asOfSeq,maxMessages:100}});};
 const waitTurn=async(owner:typeof owners[number],sessionId:string,requestId:string,kind:string)=>{const deadline=Date.now()+90000;while(Date.now()<deadline){const page=await history(owner,sessionId),terminal=terminalTurnFor(page.records,requestId);if(terminal){assert.equal(terminal.reason.kind,kind,'Correlated request must reach expected terminal turn');return {terminal,page};}await new Promise(resolve=>setTimeout(resolve,250));}throw Error('No correlated native terminal turn for '+kind+' within90s');};
 const newSelectedSession=async(owner:typeof owners[number],channel=owner.channels[0])=>{const session=await rpc(owner,'session/create',{request:{cwd:'/workspace'}});await rpc(owner,'session/selectModel',{request:{sessionId:session.sessionId,provider:channel.route,model:channel.model}});return session.sessionId;};
 const prompt=async(owner:typeof owners[number],sessionId:string,marker:string)=>{const requestId=randomUUID(),result=await rpcRaw(owner,'session/prompt',{request:{requestId,mode:'queue',sessionId,content:[{type:'text',text:marker+' controlled acceptance'}]}});assert.equal(result.status,200);return {requestId,result};};
 const recover=async(owner:typeof owners[number])=>{const sessionId=await newSelectedSession(owner),marker='NATIVE_ACCEPTANCE:'+randomUUID(),sent=await prompt(owner,sessionId,marker);assert.equal(sent.result.value.result?.ok,true);const settled=await waitTurn(owner,sessionId,sent.requestId,'completed');assert.ok(JSON.stringify(settled.page).includes(owner.answer));assert.ok(model.requests.some((request:any)=>request.marker===marker&&request.owner===owner.id&&request.channel===owner.channels[0].route&&request.modelMatches));return {marker,terminal:settled.terminal};};
 const assertNoFallback=(marker:string,owner:typeof owners[number])=>{for(const request of [...model.requests,...model.rejected].filter((request:any)=>request.marker===marker)){assert.equal(request.owner,owner.id);assert.equal(request.channel,owner.channels[0].route);assert.equal(request.model,owner.model);assert.equal(request.keySha256,createHash('sha256').update(owner.key).digest('hex'));}};
 await check('ordinary A/B website login and official native models UI writes encrypted own credentials',async()=>{
  for(let i=0;i<owners.length;i++){
   const owner=owners[i];await loginOwner(pages[i],origin,owner,password);
   owner.cookie=(await contexts[i].cookies()).filter((c:any)=>!c.name.startsWith('dsh-auth-')).map((c:any)=>c.name+'='+c.value).join('; ');assert.ok(owner.cookie);privateValues.push(owner.cookie);
   assert.equal((await contexts[i].cookies()).some((c:any)=>c.name.startsWith('dsh-auth-')),false);
   await configureProviders(pages[i],owner,model.baseURL,(phase:string)=>{(report.progress??=[]).push({phase,at:new Date().toISOString()});console.log('PROGRESS '+phase);});
   const catalog=JSON.stringify(await rpc(owner,MODEL_CATALOG_RPC));for(const channel of owner.channels)assert.ok(catalog.includes(channel.model));for(const channel of owners[1-i].channels)assert.ok(!catalog.includes(channel.model));
  }
  const rows=await admin`select account_id,reference,envelope from metaontoos_personal_ai.native_credentials where workspace_id=${workspaceId} and domain='reference'`;
  for(const owner of owners)for(const channel of owner.channels){assert.ok(rows.some(row=>row.account_id===owner.accountId&&row.reference===channel.route.toUpperCase().replaceAll('-','_')+'_API_KEY'));assert.ok(!JSON.stringify(rows).includes(channel.key));}
 });
 await check('employee UI consumes the real own native catalog and enforces author versus reader permissions',async()=>{
  const command=async(action:string,payload:unknown)=>{const state=(await setup(adminCookie,'/api/shared/state')).body.state;return setup(adminCookie,'/api/shared/commands',{revision:state.revision,action,payload});};
  const ontology=await seedEmployeeCatalogOntology({
   listModels:async()=>(await setup(adminCookie,'/api/ontology/kernel/models?page=1&pageSize=50')).body,
   command:async(kind:string,payload:unknown,expectedRevision:number)=>(await setup(adminCookie,'/api/ontology/kernel/commands',{operationId:'employee-catalog-seed-'+randomUUID(),kind,payload,expectedRevision})).body,
  });
  report.employeeNativeCatalogOntology={modelId:ontology.modelId,version:ontology.version};
  await verifyEmployeeNativeCatalog({pages,owners,origin,command,admin,workspaceId,output,secrets:privateValues,report,ontology});
 });
 await check('actual concurrent native composer calls consume own provider/model/key and stream distinct answers',async()=>{
  const markers=Object.fromEntries(owners.map(owner=>[owner.id,'NATIVE_ACCEPTANCE:'+randomUUID()]));
  model.armBarrier({markers,channel:'acceptance-primary',timeoutMs:15000});
  const chats=await Promise.all(owners.map((owner,i)=>nativeChat(pages[i],owner,{marker:markers[owner.id],...i===0?{attachment}:{}})));
  for(let i=0;i<owners.length;i++){const owner=owners[i],other=owners[1-i];owner.sessionId=chats[i].sessionId;await waitTurn(owner,owner.sessionId,chats[i].requestId,'completed');for(const channel of other.channels)assert.equal((await pages[i].locator('body').innerText()).includes(channel.answer),false);assert.ok(model.requests.some((r:any)=>r.marker===markers[owner.id]&&r.owner===owner.id&&r.channel===owner.channels[0].route&&r.stream&&r.modelMatches));}
  assert.equal(model.barrier.status,'released');assert.ok(overlappingOwnerRequests(model.requests,markers),'Actual A/B chat request intervals must overlap; same-owner/title requests do not count');report.concurrentMarkers=markers;report.providerBarrier=model.barrier;
 });
 await check('official composer switches both owners to their distinct secondary channel and persists defaults',async()=>{
  report.nativeDefaultsBefore={};
  for(let i=0;i<owners.length;i++){const owner=owners[i],channel=owner.channels[1],chat=await nativeChat(pages[i],owner,{channel,newSession:false});assert.equal(chat.sessionId,owner.sessionId);await waitTurn(owner,owner.sessionId,chat.requestId,'completed');assert.ok(model.requests.some((request:any)=>request.marker===chat.marker&&request.owner===owner.id&&request.channel===channel.route&&request.model===channel.model&&request.modelMatches));
   const deadline=Date.now()+15000;let catalog;do{catalog=await rpc(owner,MODEL_CATALOG_RPC);if(catalog.default.provider===channel.route&&catalog.default.model===channel.model)break;await new Promise(resolve=>setTimeout(resolve,250));}while(Date.now()<deadline);assert.equal(catalog.default.provider,channel.route);assert.equal(catalog.default.model,channel.model);report.nativeDefaultsBefore[owner.id]=catalog.default;
  }
 });
 await check('original native settings light dark and 390px layout with reachable controls and no key readback',async()=>{report.nativeMobileLayout=await captureThemes(pages[0],output,privateValues);});
 await check('real official image upload has an owner readback baseline and B cannot reuse its exact reference',async()=>{
  const [a,b]=owners,page=await history(a);
  const reference=findUploadedImage(page,attachment.name);assert.ok(reference,'Official uploaded image must be durably referenced by A session');
  const own=await rpc(a,'session/attachment',imageAttachmentReadRequest(a.sessionId,reference)),bytes=Buffer.from(own.data,'base64');
  assert.equal(own.attachment.attachmentId,reference.attachmentId);assert.equal(own.attachment.name,attachment.name);assert.equal(own.attachment.mediaType,reference.mediaType);assert.equal(bytes.length,reference.bytes);assert.equal(bytes.length,own.attachment.bytes);assert.ok(bytes.length>0);assert.equal(own.attachment.width,1);assert.equal(own.attachment.height,1);
  const decoded=await pages[0].evaluate(async(images:any[])=>Promise.all(images.map(async image=>{const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(image.data),char=>char.charCodeAt(0))],{type:image.mediaType})),canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;const context=canvas.getContext('2d')!;context.drawImage(bitmap,0,0);const value={width:bitmap.width,height:bitmap.height,pixels:[...context.getImageData(0,0,bitmap.width,bitmap.height).data]};bitmap.close();return value;})),[{data:attachment.buffer.toString('base64'),mediaType:attachment.mimeType},{data:own.data,mediaType:reference.mediaType}]);
  assert.equal(decoded[1].width,1);assert.equal(decoded[1].height,1);assert.equal(decoded[0].pixels.length,decoded[1].pixels.length);assert.ok(decoded[0].pixels.every((value:number,index:number)=>Math.abs(value-decoded[1].pixels[index])<=4),'Decoded durable image must retain expected input pixels after official transcoding');
  assert.equal((await rpc(a,'session/attachment',imageAttachmentReadRequest(a.sessionId,reference))).data,own.data,'A must read exact same persisted bytes');
  for(const sessionId of [a.sessionId,b.sessionId]){const denied=await rpcRaw(b,'session/attachment',imageAttachmentReadRequest(sessionId,reference));assert.equal(denied.status,200);assert.equal(denied.value.result?.ok,false);assert.ok(isAttachmentAccessDeniedErrorCode(denied.value.result.error?.code),`B must receive an opaque official attachment denial, received ${String(denied.value.result.error?.code)}`);const serialized=JSON.stringify(denied.value);for(const secret of [own.data,attachment.name,reference.mediaType])assert.equal(serialized.includes(secret),false,'Cross-owner attachment bytes and metadata must not leak');}
  report.attachmentProof={ownerReadTwice:true,decodedImageMatches:true,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),foreignSessionDenied:true,foreignReferenceInOwnSessionDenied:true};
 });
 await check('refresh and relogin preserve own provider catalog and own history',async()=>{
  report.loginLifetime=[];
  for(let i=0;i<owners.length;i++){const owner=owners[i];await pages[i].reload();assert.ok(JSON.stringify(await rpc(owner,'session/list',{_request:{}})).includes(owner.sessionId));const before=privateBindings.get(owner.accountId).owner.capability;assert.equal(await capabilityStatus(before),200);const socket=await connectStream(origin,owner),closed=closedStream(socket,'Logout');const response=await pages[i].request.post(origin+'/metaontoos-platform/auth/logout',{data:{},headers:{Origin:origin}});assert.equal(response.status(),200);await closed;assert.equal(await capabilityStatus(before),401);await loginOwner(pages[i],origin,owner,password);owner.cookie=(await contexts[i].cookies()).map((c:any)=>c.name+'='+c.value).join('; ');privateValues.push(owner.cookie);assert.ok(JSON.stringify(await rpc(owner,MODEL_CATALOG_RPC)).includes(owner.model));assert.ok(JSON.stringify(await rpc(owner,'session/list',{_request:{}})).includes(owner.sessionId));const after=privateBindings.get(owner.accountId).owner.capability;assert.notEqual(after,before);assert.equal(await capabilityStatus(before),401);report.loginLifetime.push({owner:owner.id,oldSocketClosed:true,oldCapabilityRejectedAfterRelogin:true,rotated:true,beforeSha256:createHash('sha256').update(before).digest('hex'),afterSha256:createHash('sha256').update(after).digest('hex')});}
 });
 await check('cold production factory restore retains owner volumes, config and conversation history',async()=>{
  await Promise.all(pages.map(page=>page.goto('about:blank')));await runtime.close();runtime=await start();report.nativeDefaultsAfter={};
  for(let i=0;i<owners.length;i++){const owner=owners[i],catalog=await rpc(owner,MODEL_CATALOG_RPC);report.nativeDefaultsAfter[owner.id]=catalog.default;for(const channel of owner.channels)assert.ok(JSON.stringify(catalog).includes(channel.model));assert.deepEqual(catalog.default,report.nativeDefaultsBefore[owner.id],'Official saved personal default must survive cold factory restart');
   assert.ok(JSON.stringify(await rpc(owner,'session/list',{_request:{}})).includes(owner.sessionId));const restored=JSON.stringify(await history(owner));for(const channel of owner.channels)assert.ok(restored.includes(channel.answer),'Cold persisted history must include each own channel answer');
   const selected=(await rpc(owner,'session/projections',{request:{sessionId:owner.sessionId}})).values.modelSelection.next;assert.equal(selected.provider,owner.channels[1].route);assert.equal(selected.model,owner.channels[1].model);
   await openOwnerWorkbench(pages[i],origin);for(const [at,channel]of owner.channels.entries()){const chat=await nativeChat(pages[i],owner,{channel,newSession:at===0});await waitTurn(owner,chat.sessionId,chat.requestId,'completed');assert.ok(model.requests.some((request:any)=>request.marker===chat.marker&&request.owner===owner.id&&request.channel===channel.route&&request.modelMatches));}
  }
 });
 await check('guessed cross-owner session/attachment and stale account headers fail closed',async()=>{
  const [a,b]=owners;assert.equal((await rpcRaw(b,'settings/describe',{}, {accountMatch:a.accountId})).status,409);
  assert.equal((await rpcRaw(a,'credentials/resolve',{ref:'ACCEPTANCE_PRIMARY_API_KEY'})).status,403);
  assert.equal((await rpcRaw(b,'credentials/resolve',{ref:'ACCEPTANCE_PRIMARY_API_KEY'})).status,403);
  assert.ok(!JSON.stringify(await rpc(b,'session/list',{_request:{}})).includes(a.sessionId));
  const otherPage=await rpcRaw(b,'session/page',{request:{address:{kind:'session',sessionId:a.sessionId},throughSeq:1,maxMessages:20}});assert.equal(otherPage.value.result?.error?.code,'session/not-found');assert.ok(!JSON.stringify(otherPage.value).includes(a.answer));
  const unauthorized=await fetch(origin+'/api/settings/describe',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({type:'client-request',rpcId:randomUUID(),method:'settings/describe',payload:{args:{}}})});assert.equal(unauthorized.status,401);
  report.streams=await verifyStreamIsolation(origin,owners);
 });
 await check('missing and revoked A key cannot consume B credentials or a global fallback',async()=>{
  const [a,b]=owners,missingSession=await newSelectedSession(a),missingMarker='NATIVE_ACCEPTANCE:'+randomUUID();
  await rpc(a,'credentials/unset',{ref:'ACCEPTANCE_PRIMARY_API_KEY'});
  const description=await rpc(a,'credentials/describe',{refs:['ACCEPTANCE_PRIMARY_API_KEY']});assert.ok(!JSON.stringify(description).includes(a.key));
  const missing=await prompt(a,missingSession,missingMarker);let missingTerminal;
  if(missing.result.value.result?.ok)missingTerminal=(await waitTurn(a,missingSession,missing.requestId,'error')).terminal;
  else assert.equal(missing.result.value.result?.error?.code,'session/provider-credentials-unavailable');
  assertNoFallback(missingMarker,a);assert.equal(model.requests.some((request:any)=>request.marker===missingMarker),false,'Missing reference must never invoke any model');
  await rpc(a,'credentials/set',{ref:'ACCEPTANCE_PRIMARY_API_KEY',value:a.key});const missingRecovery=await recover(a);
  const revokedSession=await newSelectedSession(a),revokedMarker='NATIVE_ACCEPTANCE:'+randomUUID();model.revoke(a.key);
  const revoked=await prompt(a,revokedSession,revokedMarker);assert.equal(revoked.result.value.result?.ok,true);
  const revokedTerminal=(await waitTurn(a,revokedSession,revoked.requestId,'error')).terminal;
  assertNoFallback(revokedMarker,a);assert.ok(model.rejected.some((request:any)=>request.marker===revokedMarker&&request.owner==='a'&&request.channel===a.route&&request.status===401),'Correlated rejected turn must consume own revoked credential');
  model.restore(a.key);const revokedRecovery=await recover(a);report.keyFailures={missing:{marker:missingMarker,terminal:missingTerminal??'rejected-before-admission',recovery:missingRecovery},revoked:{marker:revokedMarker,terminal:revokedTerminal,recovery:revokedRecovery}};
  assert.ok(JSON.stringify(await rpc(b,MODEL_CATALOG_RPC)).includes(b.model));
 });
 await check('unreachable own provider fails without another account or provider fallback',async()=>{
  const a=owners[0],sessionId=await newSelectedSession(a),marker='NATIVE_ACCEPTANCE:'+randomUUID();
  const description=await rpc(a,'settings/describe'),ns=description.namespaces.find((value:any)=>value.ns==='llm-pi-ai');assert.ok(ns);
  await rpc(a,'settings/mutate',{ns:'llm-pi-ai',expectedRevision:ns.revision,ops:[{op:'set',path:['providers','acceptance-primary','baseURL'],value:'http://127.0.0.1:1/v1'}]});
  const sent=await prompt(a,sessionId,marker);assert.equal(sent.result.value.result?.ok,true);const terminal=(await waitTurn(a,sessionId,sent.requestId,'error')).terminal;
  assertNoFallback(marker,a);assert.equal(model.requests.some((request:any)=>request.marker===marker),false,'Unreachable route must not invoke secondary or B model during its entire turn');
  const fresh=await rpc(a,'settings/describe'),revision=fresh.namespaces.find((value:any)=>value.ns==='llm-pi-ai').revision;
  await rpc(a,'settings/mutate',{ns:'llm-pi-ai',expectedRevision:revision,ops:[{op:'set',path:['providers','acceptance-primary','baseURL'],value:model.baseURL}]});
  const recovery=await recover(a);report.unreachableFailure={marker,terminal,recovery};
 });
 await check('account change and expired login stop stale native access',async()=>{
  const [a,b]=owners,activeSocket=await connectStream(origin,b),switchSocket=await connectStream(origin,a),switchClosed=closedStream(switchSocket,'Account switch'),oldCapability=privateBindings.get(a.accountId).owner.capability;
  const closed=new Promise<void>((done,reject)=>{const timer=setTimeout(()=>{activeSocket.terminate();reject(Error('Expired account native stream remained open'));},10000);activeSocket.once('close',()=>{clearTimeout(timer);done();});});
  await pages[0].request.post(origin+'/metaontoos-platform/auth/login',{data:{email:b.email,password},headers:{Origin:origin}});
  await switchClosed;assert.equal(await capabilityStatus(oldCapability),401);report.accountSwitchLifetime={oldSocketClosed:true,oldCapabilityRejected:true};
  const changedCookie=(await contexts[0].cookies()).map((c:any)=>c.name+'='+c.value).join('; ');privateValues.push(changedCookie);
  assert.equal((await rpcRaw({...a,cookie:changedCookie},'settings/describe')).status,409);
  await admin`update metaontoos_identity.sessions set expires_at=created_at+interval '1 millisecond' where workspace_id=${workspaceId} and account_id=${b.accountId}`;
  assert.equal((await rpcRaw(b,'settings/describe')).status,401);await closed;await pages[1].reload();await pages[1].waitForURL(url=>url.pathname==='/login'||url.pathname==='/website/login');
 });
 assert.deepEqual(unexpectedPoolFailures(report.runtimeGenerations,report.poolFailures),[],'Unexpected serving/native pool failure');assert.equal(report.imageClientInspections.length,activationCount,'Every activation must have immutable image/client inspection');assert.equal(new Set(report.imageClientInspections.map((entry:any)=>entry.container)).size,activationCount,'Every recreated immutable container must be inspected');assert.ok(activationCount>=6,'Initial, relogin and cold activations for both owners must be inspected');assert.deepEqual((report.authFailures??[]).filter((event:any)=>!(event.status===401&&['refresh and relogin preserve own provider catalog and own history','account change and expired login stop stale native access'].includes(event.check))),[],'Unexpected authorization diagnostic failures');assert.deepEqual((report.gatewayDiagnostics??[]).filter((event:any)=>event.status>=500),[],'Unexpected native gateway server failures');assert.deepEqual(report.pageErrors,[],'Unexpected browser runtime errors');assert.deepEqual(report.unexpectedDenied,[],'Unexpected denied official browser calls');report.checksCompleted=true;
}catch(error){report.failure={check:current,message:redact(error)};console.error('Native personal runtime acceptance failed at '+current+'; safe report written.');process.exitCode=1;
 await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));
 await captureRuntime().catch(error=>{report.runtimeDiagnosticFailure=diagnosticRedact(error);});
 if(!ci&&process.env.METAONTOOS_PERSONAL_DIAGNOSE==='true'){await diagnosePool().catch(error=>{report.poolDiagnosticFailure=diagnosticRedact(error);});await diagnoseOwnPrompt().catch(error=>{report.promptDiagnosticFailure=diagnosticRedact(error);});}
 report.failure.pages=await snapshotPages();
 await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));
 if(!ci&&process.env.METAONTOOS_PERSONAL_DIAGNOSE==='true'){
  console.log('DIAGNOSTIC failure captured under '+runtimeRoot+'; retaining owned runtime for 180 seconds before cleanup.');
  const deadline=Date.now()+180000;
  while(Date.now()<deadline){try{const command=JSON.parse(await readFile(resolve(runtimeRoot,'diagnostic-command.json'),'utf8'));await unlink(resolve(runtimeRoot,'diagnostic-command.json'));if(command.action==='release')break;if(command.action==='snapshot')report.liveSnapshot=await snapshotPages();if(command.action==='probes')await diagnosePool();await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}catch(error:any){if(error.code!=='ENOENT')report.commandDiagnosticFailure=diagnosticRedact(error);}await new Promise(resolve=>setTimeout(resolve,1000));}
 }
}finally{
 const cleanupStage=async(stage:string)=>{report.cleanup.stage=stage;try{await mkdir(output,{recursive:true});await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));}catch(error){report.cleanup.reportFailure=diagnosticRedact(error);process.exitCode=1;}};
 await cleanupStage('browser');try{await browser?.close();}catch(error){report.cleanup.browserFailure=diagnosticRedact(error);process.exitCode=1;}
 await cleanupStage('factory');try{await runtime?.close();report.cleanup.runtime=true;}catch(error){report.cleanup.runtimeFailure=diagnosticRedact(error);process.exitCode=1;}
 nodeHttp.request=originalHttpRequest;
 for(const [name,close]of [['app',()=>app?.close()],['identity-provider',()=>provider.close()],['model-provider',()=>model.close()]] as const){await cleanupStage(name);try{await close();report.cleanup[name]=true;}catch(error){report.cleanup[name+'Failure']=diagnosticRedact(error);process.exitCode=1;}}report.modelRequests=model.requests;report.modelRejected=model.rejected;report.modelPeak=model.peak;report.providerBarrier=model.barrier;
 await cleanupStage('docker-owned-resources');
 try{
  report.cleanup.remainingContainers=String(await dockerRun(['ps','-aq','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace])).trim().split(/\r?\n/).filter(Boolean);assert.deepEqual(report.cleanup.remainingContainers,[],'Owned factory must remove native and lease containers');
  report.cleanup.remainingNetworks=String(await dockerRun(['network','ls','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace,'--format','{{.Name}}'])).trim().split(/\r?\n/).filter(Boolean);assert.deepEqual(report.cleanup.remainingNetworks,[],'Owned factory must remove own networks');
  const volumes=String(await dockerRun(['volume','ls','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace,'--format','{{.Name}}'])).trim().split(/\r?\n/).filter(Boolean);
  for(const name of volumes){const info=JSON.parse(await dockerRun(['volume','inspect',name]))[0];assert.equal(info.Labels?.['io.metaontoos.personal-runtime.pool'],poolNamespace);assert.equal(info.Labels?.['io.metaontoos.personal-runtime'],'true');assert.equal(String(await dockerRun(['ps','-aq','--filter','volume='+name])).trim(),'','No live/remaining container may use a removed volume');await dockerRun(['volume','rm',name]);}report.cleanup.volumes=true;
 }catch(error){report.cleanup.volumeFailure=redact(error);process.exitCode=1;}
 await cleanupStage('database-owned-rows');
 try{
  const tables=['metaontoos_ai.model_calls','metaontoos_ai.versions','metaontoos_ai.changes','metaontoos_ai.resources','metaontoos_personal_ai.native_credentials','metaontoos_personal_ai.secrets','metaontoos_personal_ai.configs','metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_shared.history','metaontoos_shared.secrets'];
  for(const table of tables)await admin`delete from ${admin(table)} where workspace_id=${workspaceId}`;
  // The ontology workspace row references the shared root (0020) and several ontology/application
  // children do not cascade, so clear the non-cascading children before both root rows.
  const rootChildren=['metaontoos_application.receipts','metaontoos_application.proposals','metaontoos_data.mapping_runs','metaontoos_data.object_state','metaontoos_ontology.model_history','metaontoos_ontology.draft_history','metaontoos_ontology.drafts','metaontoos_ontology.objects','metaontoos_ontology.recognition_tasks'];
  for(const table of rootChildren){const [row]=await admin`select to_regclass(${table}) as found`;if(row?.found)await admin`delete from ${admin(table)} where workspace_id=${workspaceId}`;}
  await admin`delete from metaontoos_ontology.workspaces where id=${workspaceId}`;
  await admin`delete from metaontoos_shared.workspaces where id=${workspaceId}`;
  for(const table of tables)assert.equal((await admin`select 1 from ${admin(table)} where workspace_id=${workspaceId}`).length,0);report.cleanup.database=true;
 }catch(error){report.cleanup.databaseFailure=redact(error);process.exitCode=1;}
 try{await admin.end();report.cleanup.connection=true;}catch(error){report.cleanup.connectionFailure=diagnosticRedact(error);process.exitCode=1;}report.cleanup.stage='complete';const unexpected=unexpectedPoolFailures(report.runtimeGenerations,report.poolFailures);report.poolFailureSummary={total:(report.poolFailures??[]).filter((event:any)=>event.failure).length,unexpected};if(unexpected.length)process.exitCode=1;report.completed=report.checksCompleted===true&&report.cleanup.runtime===true&&report.cleanup.database===true&&report.cleanup.volumes===true&&!process.exitCode;const safeReport=JSON.stringify(report,null,2);for(const path of [resolve(output,'report.json'),resolve(runtimeRoot,'report.json')]){try{await writeFile(path,safeReport,{mode:0o600});}catch(error){console.error('Independent report persistence failed: '+diagnosticRedact(error));process.exitCode=1;}}
}
if(report.completed&&report.cleanup.database&&report.cleanup.volumes)console.log('Native personal runtime acceptance passed; controlled providers only; owned resources cleaned.');
