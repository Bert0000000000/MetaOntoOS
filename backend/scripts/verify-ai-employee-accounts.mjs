/** Local actual GoTrue + Nest/PostgreSQL + production personal Docker gateway; generated accounts only. */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {createRequire} from 'node:module';
import {request as httpsRequest} from 'node:https';
import {createServer} from 'node:net';
import {execFileSync} from 'node:child_process';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {captureStatus} from './local-target.mjs';
import {startPersonalRuntime} from '../../integrations/dsh-workbench/src/personal-runtime-server.mjs';
import {dockerRun} from '../../integrations/dsh-workbench/src/personal-runtime-pool.mjs';
import {startModelFixture} from '../../integrations/dsh-workbench/verification/personal-runtime/model-fixture.mjs';
import {loginOwner,configureProviders,safeScreenshot} from '../../integrations/dsh-workbench/verification/personal-runtime/browser.mjs';
import {verifyEmployeeNativeCatalog} from '../../integrations/dsh-workbench/verification/ai-service/employees/native-catalog.mjs';

assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true','Explicit generated-account acceptance opt-in required');
assert.notEqual(process.env.CI,'true','This gate verifies the existing local GoTrue; CI uses a disposable controlled identity fixture');
const root=fileURLToPath(new URL('../../',import.meta.url)),integration=resolve(root,'integrations/dsh-workbench');
const topology=JSON.parse(await readFile(resolve(root,'development.json'),'utf8')),primary=resolve(topology.runtimeRoot,'backend-config.json'),base=await readConfig(primary);
assert.equal(base.workspaceId,'local-ontology');assert.equal(new URL(base.auth.url).origin,'https://127.0.0.1:56421');
const adminFile=resolve(root,'backend/.local/migration-admin.json'),adminConfig=JSON.parse(await readFile(adminFile,'utf8'));assert.equal(captureStatus().DB_URL,adminConfig.databaseUrl);assert.equal(new URL(base.databaseUrl).host,new URL(adminConfig.databaseUrl).host);assert.equal(new URL(base.databaseUrl).pathname,new URL(adminConfig.databaseUrl).pathname);
const sql=createRequire(resolve(root,'backend/package.json'))('postgres')(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
const suffix=randomUUID(),workspaceId='employee-accounts-'+suffix,caseRoot=resolve(topology.runtimeRoot,'acceptance',workspaceId),runtimeRoot=resolve(caseRoot,'native');
const output=resolve(integration,'verification/ai-service/employees/accounts');await mkdir(output,{recursive:true});await mkdir(caseRoot,{recursive:true});
const hash=value=>createHash('sha256').update(value).digest('hex'),sourceRevision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim();
const privateFiles=[primary,resolve(root,'backend/.local/runtime-config.json'),adminFile],privateHashes=()=>Promise.all(privateFiles.map(async file=>hash(await readFile(file))));
const beforePrivate=await privateHashes(),client=await readFile(resolve(integration,'.local/platform/plugin/client.js')),clientSha256=hash(client);
const password='Aa1!'+randomBytes(24).toString('hex'),bootstrapToken=randomBytes(32).toString('base64url'),adminEmail='employee-admin-'+suffix+'@example.test';
const owners=['a','b'].map(id=>({id:'employee-'+id,email:'employee-'+id+'-'+suffix+'@example.test',accountId:'',channels:['primary','secondary'].map(channel=>({route:'employee-'+channel,model:'employee-'+id+'-'+channel,answer:'EMPLOYEE_'+id+'_'+channel,key:'controlled-'+randomUUID()}))}));
const emails=[adminEmail,...owners.map(o=>o.email)],secrets=[password,bootstrapToken,base.apiToken,base.vaultKey,base.databaseUrl,adminConfig.databaseUrl,base.auth.anonKey,base.auth.serviceRoleKey,...owners.flatMap(o=>o.channels.map(c=>c.key))].filter(Boolean);
const clean=value=>secrets.reduce((text,secret)=>text.split(secret).join('[redacted]'),String(value)).replace(/([?&](?:token|auth|secret)[^=]*=)[^\s&"'<>]+/gi,'$1[redacted]');
const poolNamespace=hash(process.platform==='win32'?runtimeRoot.toLowerCase():runtimeRoot).slice(0,12),createdUsers=new Map(),report={startedAt:new Date().toISOString(),sourceRevision,workspaceId,provider:'Existing local Supabase Auth / GoTrue',clientSha256,checks:[],errors:[],cleanup:{},completed:false,actualExternalProviderCalls:0};
let app,runtime,browser,model,adminCookie,inventoryBefore;const pages=[],contexts=[];
const freePort=()=>new Promise((ok,no)=>{const s=createServer();s.once('error',no);s.listen(0,'127.0.0.1',()=>{const port=s.address().port;s.close(()=>ok(port));});});
async function check(name,run){console.log('CHECK '+name);try{await run();report.checks.push({name,passed:true});console.log('PASS '+name);}catch(error){report.checks.push({name,passed:false,error:clean(error.message)});throw error;}}
async function provider(path,method='GET'){
 const ca=await readFile(base.auth.caFile);return new Promise((ok,no)=>{const req=httpsRequest(new URL('/auth/v1/'+path,base.auth.url),{method,ca,headers:{apikey:base.auth.serviceRoleKey,Authorization:'Bearer '+base.auth.serviceRoleKey}},res=>{const parts=[];res.on('data',part=>parts.push(part));res.on('end',()=>{try{ok({status:res.statusCode,body:parts.length?JSON.parse(Buffer.concat(parts).toString()):null});}catch{no(Error('Invalid provider cleanup response'));}});});req.once('error',()=>no(Error('Local GoTrue transport failed')));req.setTimeout(8000,()=>req.destroy());req.end();});
}
async function inventory(){
 const result=[];const tables=await sql`select schemaname,tablename from pg_tables where schemaname ~ '^metaontoos_' or schemaname='storage' order by schemaname,tablename`;
 for(const {schemaname,tablename} of tables){const rows=schemaname==='metaontoos_identity'&&tablename==='sessions'?await sql`select (to_jsonb(t)-'envelope'-'provider_expires_at')::text as data from ${sql(schemaname+'.'+tablename)} t order by id`:await sql`select to_jsonb(t)::text as data from ${sql(schemaname+'.'+tablename)} t order by to_jsonb(t)::text`;result.push({table:schemaname+'.'+tablename,rows:rows.length,sha256:hash(JSON.stringify(rows))});}
 const users=await sql`select jsonb_build_object('id',id,'email',email,'created_at',created_at,'encrypted_password',encrypted_password,'aud',aud,'role',role,'is_super_admin',is_super_admin,'raw_app_meta_data',raw_app_meta_data,'raw_user_meta_data',raw_user_meta_data,'deleted_at',deleted_at,'banned_until',banned_until)::text as data from auth.users order by id`;result.push({table:'auth.users stable identity projection',rows:users.length,sha256:hash(JSON.stringify(users))});return result;
}
async function cleanupWorkspace(){
 const rows=await sql`select c.table_schema,c.table_name,c.column_name from information_schema.columns c join pg_tables t on t.schemaname=c.table_schema and t.tablename=c.table_name where c.table_schema ~ '^metaontoos_' order by c.table_schema,c.table_name`;
 const tables=new Map();for(const r of rows){const key=r.table_schema+'.'+r.table_name;const table=tables.get(key)||{name:key,columns:[]};table.columns.push(r.column_name);tables.set(key,table);}
 const edges=await sql`select conrelid::regclass::text as child,confrelid::regclass::text as parent from pg_constraint where contype='f'`,order=[];
 while(tables.size){const available=[...tables.values()].filter(t=>!edges.some(e=>e.parent===t.name&&e.child!==t.name&&tables.has(e.child)));assert.ok(available.length,'Owned cleanup dependency order');for(const table of available){order.push(table);tables.delete(table.name);}}
 await sql.begin(async tx=>{for(const table of order){const column=table.columns.includes('workspace_id')?'workspace_id':table.name.endsWith('.workspaces')?'id':null;if(column)await tx`delete from ${tx(table.name)} where ${tx(column)}=${workspaceId}`;}});
 for(const table of order){const column=table.columns.includes('workspace_id')?'workspace_id':table.name.endsWith('.workspaces')?'id':null;if(column)assert.equal((await sql`select 1 from ${sql(table.name)} where ${sql(column)}=${workspaceId}`).length,0);}report.cleanup.workspace=true;
}
const beforeUsers=new Set((await sql`select id from auth.users`).map(u=>u.id));
try{
 inventoryBefore=await inventory();report.inventoryCoverage={tables:inventoryBefore.map(r=>r.table),qualification:'All existing business/storage raw rows and stable Auth user identity fields; rotating session envelopes/provider expiry and GoTrue login/audit events excluded. No audit deletion.'};
 const port=await freePort(),origin='http://127.0.0.1:'+port;assert.ok(![3103,3104].includes(port));
 const config={...base,workspaceId,webOrigin:origin,apiToken:randomBytes(32).toString('hex'),vaultKey:randomBytes(32).toString('base64url'),auth:{...base.auth,bootstrapEmail:adminEmail,bootstrapTokenHash:hash(bootstrapToken)}};secrets.push(config.apiToken,config.vaultKey);
 app=await createApp(config);await app.listen(0,'127.0.0.1');const apiOrigin=await app.getUrl();
 const setup=async(cookie,path,payload)=>{const response=await fetch(apiOrigin+path,{method:payload===undefined?'GET':'POST',headers:{Authorization:'Bearer '+config.apiToken,Origin:origin,...cookie?{Cookie:cookie}:{},...payload===undefined?{}:{'Content-Type':'application/json'}},...payload===undefined?{}:{body:JSON.stringify(payload)}});assert.equal(response.status,200,'Owned API setup '+path);return {body:await response.json(),cookie:response.headers.get('set-cookie')?.split(';')[0]};};
 await check('Generated administrator and A/B accounts are created by the real GoTrue provider',async()=>{
  const initialized=await setup(undefined,'/api/auth/initialize',{email:adminEmail,password,bootstrapToken});adminCookie=initialized.cookie;assert.ok(adminCookie);secrets.push(adminCookie);
  const session=(await setup(adminCookie,'/api/auth/session')).body;assert.equal(session.user.email,adminEmail);createdUsers.set(session.user.id,adminEmail);
  let state=(await setup(adminCookie,'/api/shared/state')).body.state;for(const owner of owners){state=(await setup(adminCookie,'/api/shared/commands',{revision:state.revision,action:'member-save',payload:{id:owner.id,name:owner.id,kind:'human',email:owner.email,roleIds:[],delegateId:''}})).body.state;const account=(await setup(adminCookie,'/api/auth/accounts',{principalId:owner.id,email:owner.email,password})).body;owner.accountId=account.id;createdUsers.set(account.id,owner.email);assert.equal((await provider('admin/users/'+account.id)).body.email,owner.email);}
 });
 model=await startModelFixture(owners,{latencyMs:10});
 const imageReference=process.env.PERSONAL_RUNTIME_IMAGE||'metaontoos-personal-dsh:0.2.1-alpha.2',imageId=JSON.parse(await dockerRun(['image','inspect',imageReference]))[0].Id;report.imageId=imageId;
 const start=()=>startPersonalRuntime({config:{origin:apiOrigin,token:config.apiToken,authMode:'account'},workspaceId,port,runtimeRoot,image:imageId,websiteRoot:resolve(root,'frontend/apps/website/dist'),recheckMs:300});runtime=await start();assert.equal(runtime.origin,origin);
 const {chromium}=createRequire(process.env.METAONTOOS_PLAYWRIGHT_PACKAGE||'C:/Users/houuu/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/package.json')('playwright');browser=await chromium.launch({headless:true});
 await check('Normal A/B website login opens distinct personal native runtimes and saves own native Providers',async()=>{
  for(const owner of owners){const context=await browser.newContext({viewport:{width:1440,height:1000},locale:'zh-CN'}),page=await context.newPage();page.setDefaultTimeout(15000);contexts.push(context);pages.push(page);page.on('pageerror',error=>report.errors.push(clean(error.message)));await loginOwner(page,origin,owner,password);await configureProviders(page,owner,model.baseURL);const cookies=await context.cookies();assert.equal(cookies.some(c=>c.name.startsWith('dsh-auth-')),false);assert.equal(cookies.find(c=>c.name==='metaontoos_session').httpOnly,true);}
  const ids=String(await dockerRun(['ps','-aq','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace,'--filter','label=io.metaontoos.personal-runtime.kind=native'])).trim().split(/\r?\n/).filter(Boolean);assert.equal(ids.length,2);for(const id of ids){const info=JSON.parse(await dockerRun(['inspect',id]))[0];assert.equal(info.Image,imageId);assert.equal(info.Config.Labels['io.metaontoos.personal-runtime.pool'],poolNamespace);const digest=String(await dockerRun(['exec',id,'sha256sum','/opt/metaontoos/client.js'])).trim().split(/\s/)[0];assert.equal(digest,clientSha256);}report.nativeContainersMatchCanonicalClient=true;
 });
 await check('Employee form reads each real account native catalog; author saves/publishes while reader is denied',async()=>{
  const command=async(action,payload)=>{const state=(await setup(adminCookie,'/api/shared/state')).body.state;return setup(adminCookie,'/api/shared/commands',{revision:state.revision,action,payload});};await verifyEmployeeNativeCatalog({pages,owners,origin,command,admin:sql,workspaceId,output,secrets,report});
 });
 await check('Cold personal factory restart restores the same employee and only the signed-in owner catalog',async()=>{
  await Promise.all(pages.map(p=>p.goto('about:blank')));await runtime.close();runtime=await start();
  for(let i=0;i<owners.length;i++){const page=pages[i],owner=owners[i];await page.goto(origin+'/',{waitUntil:'domcontentloaded',timeout:100000});await page.getByTestId('platform-home').waitFor({timeout:30000});await page.getByTestId('metaontoos-center-AI').click();await page.getByRole('complementary',{name:'数字员工目录',exact:true}).getByRole('button').filter({hasText:'个人目录验收员工'}).click();const ownValue=JSON.stringify([owner.channels[0].route,owner.channels[0].model]);await page.waitForFunction(value=>[...document.querySelectorAll('[aria-label="个人提供方与模型"] optgroup option')].some(option=>option.value===value),ownValue);const values=await page.getByLabel('个人提供方与模型',{exact:true}).locator('optgroup option').evaluateAll(nodes=>nodes.map(n=>n.value));for(const channel of owners[1-i].channels)assert.ok(!values.includes(JSON.stringify([channel.route,channel.model])));}
 });
 await check('Logout revokes the current real account: cookie replay cannot resolve the employee version',async()=>{
  const page=pages[0],cookie=(await contexts[0].cookies()).find(c=>c.name==='metaontoos_session');assert.ok(cookie);const response=await page.request.post(origin+'/metaontoos-platform/auth/logout',{headers:{Origin:origin},data:{}});assert.equal(response.status(),200);const replay=await browser.newContext();await replay.addCookies([cookie]);const denied=await replay.request.get(origin+'/metaontoos-platform/ai-api/resources/'+report.employeeNativeCatalog.employeeId+'/versions/1',{headers:{Origin:origin}});assert.equal(denied.status(),401);await replay.close();report.currentLogoutBlocksResolution=true;
 });
 assert.deepEqual(report.errors,[]);assert.equal(model.requests.length,0);report.checksCompleted=true;
}catch(error){process.exitCode=1;report.error=clean(error.message);console.error(report.error);if(pages[0])try{await safeScreenshot(pages[0],resolve(output,'failure.png'),secrets);report.failureScreenshotSaved=true;}catch(screenshotError){report.failureScreenshotError=clean(screenshotError.message);}}
finally{
 const cleanup=async(name,run)=>{try{await run();}catch(error){process.exitCode=1;report.cleanup[name+'Error']=clean(error.message);}};
 try{
 await cleanup('browser',async()=>{await browser?.close();report.cleanup.browser=true;});await cleanup('runtime',async()=>{await runtime?.close();report.cleanup.runtime=true;});await cleanup('app',async()=>{await app?.close();report.cleanup.app=true;});await cleanup('model',async()=>{await model?.close();report.cleanup.model=true;});
 await cleanup('ownedDocker',async()=>{const ids=String(await dockerRun(['ps','-aq','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace])).trim();assert.equal(ids,'');const networks=String(await dockerRun(['network','ls','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace,'--format','{{.Name}}'])).trim();assert.equal(networks,'');const volumes=String(await dockerRun(['volume','ls','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace,'--format','{{.Name}}'])).trim().split(/\r?\n/).filter(Boolean);for(const name of volumes){const info=JSON.parse(await dockerRun(['volume','inspect',name]))[0];assert.equal(info.Labels['io.metaontoos.personal-runtime.pool'],poolNamespace);assert.equal(String(await dockerRun(['ps','-aq','--filter','volume='+name])).trim(),'');await dockerRun(['volume','rm',name]);}report.cleanup.ownedVolumes=true;report.cleanup.remainingContainers=0;report.cleanup.remainingNetworks=0;});
 await cleanup('users',async()=>{const bindings=await sql`select id,email from metaontoos_identity.accounts where workspace_id=${workspaceId}`;for(const binding of bindings)if(emails.includes(binding.email)&&!beforeUsers.has(binding.id))createdUsers.set(binding.id,binding.email);const listed=await provider('admin/users?page=1&per_page=1000');assert.equal(listed.status,200);for(const user of listed.body.users??[])if(emails.includes(user.email)&&!beforeUsers.has(user.id))createdUsers.set(user.id,user.email);for(const [id,email]of createdUsers){assert.ok(email.includes(suffix)&&!beforeUsers.has(id));assert.equal((await provider('admin/users/'+id)).body.email,email);assert.equal((await provider('admin/users/'+id,'DELETE')).status,200);}report.cleanup.generatedUsers=createdUsers.size;});
 await cleanup('database',cleanupWorkspace);
 await cleanup('preservation',async()=>{if(inventoryBefore){assert.deepEqual(await inventory(),inventoryBefore);report.qualifiedExistingDataPreserved=true;}});
 await cleanup('sourceAndPrivate',async()=>{assert.deepEqual(await privateHashes(),beforePrivate);report.privateConfigFilesCompared=privateFiles.length;report.privateConfigFilesUnchanged=true;assert.equal(hash(await readFile(resolve(integration,'.local/platform/plugin/client.js'))),clientSha256);assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim(),sourceRevision);report.sourceAndClientStable=true;});
 }finally{
 await cleanup('sql',async()=>{await sql.end();report.cleanup.sql=true;});report.finishedAt=new Date().toISOString();report.completed=report.checksCompleted===true&&report.cleanup.workspace===true&&report.qualifiedExistingDataPreserved===true&&report.privateConfigFilesUnchanged===true&&report.cleanup.ownedVolumes===true&&!process.exitCode;await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({completed:report.completed,checks:report.checks.length,generatedUsersCleaned:report.cleanup.generatedUsers,output}));
 }
}
