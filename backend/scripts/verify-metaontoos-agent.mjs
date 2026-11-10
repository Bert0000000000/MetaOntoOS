import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {createHash,randomUUID,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {providerFixture} from '../tests/identity-provider-fixture.ts';
import {verifyTarget} from './local-target.mjs';
import {startPersonalRuntime} from '../../integrations/dsh-workbench/src/personal-runtime-server.mjs';
import {createPersonalRuntimePool,dockerRun} from '../../integrations/dsh-workbench/src/personal-runtime-pool.mjs';
import {startAgentModelFixture} from '../../integrations/dsh-workbench/verification/metaontoos-agent/model-fixture.mjs';
import {validateAgentChart} from '../../frontend/packages/workbench/src/contracts/agent-chart.mjs';

assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true','Explicit isolated workspace acceptance opt-in required');
verifyTarget();
const root=fileURLToPath(new URL('../../',import.meta.url)),integration=resolve(root,'integrations/dsh-workbench');
const topology=JSON.parse(await readFile(resolve(root,'development.json'),'utf8')),base=await readConfig(resolve(topology.runtimeRoot,'backend-config.json'));
const adminFile=process.env.METAONTOOS_ACCEPTANCE_ADMIN_FILE;assert.ok(adminFile,'Explicit existing local migration-admin file required');
const adminConfig=JSON.parse(await readFile(adminFile,'utf8'));assert.equal(new URL(base.databaseUrl).host,'127.0.0.1:56422');assert.equal(new URL(base.databaseUrl).pathname,'/postgres');assert.equal(new URL(adminConfig.databaseUrl).host,new URL(base.databaseUrl).host);assert.equal(new URL(adminConfig.databaseUrl).pathname,'/postgres');
const sql=createRequire(resolve(root,'backend/package.json'))('postgres')(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),provider=await providerFixture();
const runId='metaontoos-agent-'+randomUUID(),runtimeRoot=resolve(root,'.local/agent-acceptance',runId),workspaceId=runId,origin='http://127.0.0.1:3156';
await mkdir(runtimeRoot,{recursive:true});
const password='Agent-'+randomBytes(20).toString('hex')+'!',bootstrapToken=randomUUID(),modelKey='fixture-'+randomUUID();
const config={...base,workspaceId,webOrigin:origin,apiToken:randomBytes(32).toString('hex'),vaultKey:randomBytes(32).toString('base64url'),recognitionBridge:undefined,auth:{url:provider.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'agent-admin@example.test',bootstrapTokenHash:createHash('sha256').update(bootstrapToken).digest('hex')}};
const model=await startAgentModelFixture(modelKey),receipt=JSON.parse(await readFile(resolve(integration,'.local/personal-runtime-image.json'),'utf8'));
const image=receipt.imageId,poolNamespace=createHash('sha256').update(process.platform==='win32'?runtimeRoot.toLowerCase():runtimeRoot).digest('hex').slice(0,12);
const secrets=[base.databaseUrl,adminConfig.databaseUrl,config.apiToken,config.vaultKey,password,bootstrapToken,modelKey],clean=value=>secrets.filter(Boolean).reduce((text,key)=>text.split(key).join('[redacted]'),String(value));
const report={sourceRevision:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim(),sourceDirty:!!execFileSync('git',['diff','--name-only','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim(),curatedSourceDigest:receipt.digest,imageId:image,clientSha256:receipt.clientSha,checks:[],modelRequests:model.requests,charts:[],completed:false,cleanup:{},scope:'Controlled identity/model fixtures; actual NestJS/PostgreSQL, production broker/gateway, official dsh and isolated Docker; no browser fixture or external commercial inference.'};
let app,runtime,pool,apiOrigin,cookie,accountId,snapshot,sessionId,lastPage;const activations=[];
const check=async(name,run)=>{console.log('CHECK '+name);await run();report.checks.push(name);console.log('PASS '+name);};
async function api(path,method='GET',body,auth=cookie){const response=await fetch(apiOrigin+path,{method,headers:{Authorization:'Bearer '+config.apiToken,Origin:origin,...auth?{Cookie:auth}:{},...body===undefined?{}:{'Content-Type':'application/json'}},body:body===undefined?undefined:JSON.stringify(body)});const value=await response.json();assert.equal(response.status,200,path+' '+clean(JSON.stringify(value)).slice(0,300));return {value,cookie:response.headers.get('set-cookie')?.split(';')[0]};}
async function rpc(method,args={}){const response=await fetch(origin+'/api/'+method,{method:'POST',headers:{Cookie:cookie,Origin:origin,'X-MetaOntoOS-Account-Match':accountId,'Content-Type':'application/json'},body:JSON.stringify({type:'client-request',rpcId:randomUUID(),method,payload:{args}}),signal:AbortSignal.timeout(20000)});const envelope=await response.json();assert.equal(response.status,200,method+' HTTP '+clean(JSON.stringify(envelope)).slice(0,300));assert.equal(envelope.result?.ok,true,method+' '+clean(JSON.stringify(envelope.result?.error)));return envelope.result.value;}
const start=()=>startPersonalRuntime({config:{origin:apiOrigin,token:config.apiToken,authMode:'account'},workspaceId,port:3156,runtimeRoot,image,websiteRoot:resolve(process.env.METAONTOOS_ACCEPTANCE_WEBSITE_ROOT??resolve(root,'frontend/apps/website/dist')),poolFactory:options=>{pool=createPersonalRuntimePool(options);return {...pool,async ensure(owner){const instance=await pool.ensure(owner);if(!activations.some(item=>item.instance===instance))activations.push({owner,instance});return instance;}};}});
async function status(){const response=await fetch(origin+'/metaontoos-platform/dsh-runtime',{headers:{Cookie:cookie,Origin:origin}});assert.equal(response.status,200);return response.json();}
async function history(){const projection=await rpc('session/projections',{request:{sessionId}}),page=await rpc('session/page',{request:{address:{kind:'session',sessionId},throughSeq:projection.asOfSeq,maxMessages:100}});return {...page,records:page.records.map(record=>record.event??record)};}
async function until(run,label,timeout=60000){const limit=Date.now()+timeout;while(Date.now()<limit){const result=await run();if(result)return result;await delay(250);}throw Error(label+' timed out');}
async function cleanupRows(){
 const rows=await sql`select c.table_schema,c.table_name,c.column_name from information_schema.columns c join pg_tables t on t.schemaname=c.table_schema and t.tablename=c.table_name where c.table_schema ~ '^metaontoos_' order by c.table_schema,c.table_name`,tables=new Map();
 for(const row of rows){const name=row.table_schema+'.'+row.table_name,item=tables.get(name)??{name,columns:[]};item.columns.push(row.column_name);tables.set(name,item);}
 const edges=await sql`select conrelid::regclass::text as child,confrelid::regclass::text as parent from pg_constraint where contype='f'`,order=[];
 while(tables.size){const available=[...tables.values()].filter(table=>!edges.some(edge=>edge.parent===table.name&&edge.child!==table.name&&tables.has(edge.child)));assert.ok(available.length);for(const table of available){order.push(table);tables.delete(table.name);}}
 await sql.begin(async tx=>{for(const table of order){const column=table.columns.includes('workspace_id')?'workspace_id':table.name.endsWith('.workspaces')?'id':null;if(column)await tx`delete from ${tx(table.name)} where ${tx(column)}=${workspaceId}`;}});
 for(const table of order){const column=table.columns.includes('workspace_id')?'workspace_id':table.name.endsWith('.workspaces')?'id':null;if(column)assert.equal((await sql`select 1 from ${sql(table.name)} where ${sql(column)}=${workspaceId}`).length,0);}
}
try{
 app=await createApp(config);await app.listen(0,'127.0.0.1');apiOrigin=await app.getUrl();
 await check('own isolated account, published policy and persisted ontology fixture',async()=>{
  const initialized=await api('/api/auth/initialize','POST',{email:config.auth.bootstrapEmail,password,bootstrapToken},undefined);cookie=initialized.cookie;secrets.push(cookie);accountId=(await api('/api/auth/session')).value.user.id;
  let state=(await api('/api/shared/state')).value.state;state=(await api('/api/shared/commands','POST',{revision:state.revision,action:'dsh-publish',payload:{}})).value.state;
  snapshot=(await api('/api/ontology/archive/model')).value;
  const next=structuredClone(snapshot.model),prop=(id,name,key)=>({id,name,key,type:'string',origin:'platform',required:true,description:''}),object=(id,name,key,properties)=>({id,name,key,parentId:'',description:'Generated isolated acceptance fixture',identifier:properties[0].id,lifecycle:['active'],semanticRefs:[],properties});
  next.working.objects=[object('acceptance-orders','订单','AcceptanceOrder',[prop('order-id','订单号','orderId'),prop('order-total','金额','total')]),object('acceptance-customer','客户','AcceptanceCustomer',[prop('customer-id','客户号','customerId')])];
  snapshot=(await api('/api/ontology/model','PUT',{revision:snapshot.revision,model:next})).value;
  const rows=await sql`select snapshot from metaontoos_ontology.workspaces where id=${workspaceId}`;assert.equal(rows.length,1);assert.equal(rows[0].snapshot.revision,snapshot.revision);assert.deepEqual(rows[0].snapshot.model.working.objects.map(o=>o.properties.length),[2,1]);
 });
 runtime=await start();
 await check('real curated native preset is active without changing the default',async()=>{
  const state=await until(async()=>{const value=await status();return value.status==='applied'&&value.metaontoosPreset?.ready?value:null;},'native preset readiness',90000);assert.deepEqual(state.metaontoosPreset,{id:'metaontoos',managed:true,ready:true});
  const roster=await rpc('agentPresets/list'),preset=roster.presets.find(p=>p.id==='metaontoos');assert.equal(preset.name,'MetaOntoOS');assert.equal(preset.broken,undefined);assert.equal(preset.isDefault,false);
  const document=await rpc('agentPresets/read',{agentPreset:'metaontoos'});assert.ok(document.content.includes('metaontoos_ontology_chart'));report.preset={id:preset.id,name:preset.name,defaultChanged:preset.isDefault};
  const native=activations.at(-1).instance,info=JSON.parse(await dockerRun(['inspect',native.id]))[0];assert.equal(info.Image,image);assert.equal(info.Config.Labels['io.metaontoos.personal-runtime.pool'],poolNamespace);
  assert.equal(String(await dockerRun(['exec',info.Id,'sha256sum','/opt/metaontoos/client.js'])).trim().split(/\s/)[0],receipt.clientSha);report.nativeContainer=info.Id;
 });
 await check('native personal provider settings and explicit MetaOntoOS session',async()=>{
  const namespaces=await rpc('settings/describe'),ns=namespaces.namespaces.find(item=>item.ns==='llm-pi-ai');await rpc('credentials/set',{ref:'AGENT_ACCEPTANCE_KEY',value:modelKey});
  await rpc('settings/mutate',{ns:'llm-pi-ai',ops:[{op:'set',path:['providers','agent-acceptance'],value:{displayName:'Controlled Agent acceptance',apiKeyEnv:'AGENT_ACCEPTANCE_KEY',api:'openai-completions',baseURL:model.baseURL,models:[{id:'metaontoos-fixture',name:'MetaOntoOS fixture'}]}}],expectedRevision:ns.revision});
  const created=await rpc('session/create',{request:{cwd:'/workspace',agentPreset:'metaontoos'}});assert.equal(created.agentPreset,'metaontoos');sessionId=created.sessionId;await rpc('session/selectModel',{request:{sessionId,provider:'agent-acceptance',model:'metaontoos-fixture'}});
  const response=await fetch(origin+'/metaontoos-platform/recognition-session',{method:'POST',headers:{Cookie:cookie,Origin:origin,'X-MetaOntoOS-Account-Match':accountId,'Content-Type':'application/json'},body:JSON.stringify({sessionId})});assert.equal(response.status,200);assert.equal((await response.json()).bound,true);
 });
 await check('real Agent consumes persona and tool, persists accurate bar/line/pie values and targets',async()=>{
  for(const chart of ['bar','line','pie']){
   const requestId=randomUUID();await rpc('session/prompt',{request:{requestId,sessionId,mode:'queue',content:[{type:'text',text:'METAONTOOS_AGENT_ACCEPTANCE:'+chart+' 请读取当前本体并生成属性统计图。'}]}});
   const found=await until(async()=>{lastPage=await history();return lastPage.records.find(event=>event.type==='tool/result'&&event.data.message?.isError===false&&event.data.meta?.metaontoosChart?.chart===chart);},chart+' durable tool result');
   const value=validateAgentChart(found.data.meta.metaontoosChart);assert.equal(value.source.kind,'ontology-model');assert.equal(value.source.revision,snapshot.revision);assert.deepEqual(value.points,[{label:'订单',value:2,target:{kind:'ontology-object',objectId:'acceptance-orders'}},{label:'客户',value:1,target:{kind:'ontology-object',objectId:'acceptance-customer'}}]);report.charts.push(value);
   await until(async()=>{lastPage=await history();return lastPage.records.some(event=>event.type==='turn/end'&&event.seq>found.seq);},chart+' completed turn');
  }
  const calls=model.requests.filter(entry=>entry.kind==='request-tool');assert.equal(calls.length,3);assert.ok(calls.every(entry=>entry.personaReceived&&entry.skillReceived&&entry.toolOffered));assert.ok(model.requests.some(entry=>entry.kind==='after-tool'));
 });
 await check('cold native restart restores preset and all persisted chart metadata',async()=>{
  await runtime.close();runtime=await start();await until(async()=>(await status()).metaontoosPreset?.ready,'restored native preset',90000);const page=await history();const charts=page.records.filter(event=>event.type==='tool/result'&&event.data.meta?.metaontoosChart).map(event=>validateAgentChart(event.data.meta.metaontoosChart));assert.deepEqual(charts,report.charts);assert.ok(activations.length>=2);assert.notEqual(activations[0].instance,activations.at(-1).instance);report.coldRestored=true;
 });
 await check('unauthenticated native chart context is rejected',async()=>{const response=await fetch(origin+'/metaontoos-platform/recognition-session',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({sessionId})});assert.equal(response.status,401);});
 report.checksCompleted=true;
}catch(error){report.failure=clean(error.stack??error);process.exitCode=1;console.error('Agent acceptance failed: '+clean(error.message));
}finally{
 for(const [name,close]of [['runtime',()=>runtime?.close()],['app',()=>app?.close()],['identity',()=>provider.close()],['model',()=>model.close()]]){try{await close();report.cleanup[name]=true;}catch{report.cleanup[name]=false;process.exitCode=1;}}
 try{for(const name of String(await dockerRun(['volume','ls','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace,'--format','{{.Name}}'])).trim().split(/\r?\n/).filter(Boolean)){const info=JSON.parse(await dockerRun(['volume','inspect',name]))[0];assert.equal(info.Labels['io.metaontoos.personal-runtime.pool'],poolNamespace);assert.equal(String(await dockerRun(['ps','-aq','--filter','volume='+name])).trim(),'');await dockerRun(['volume','rm',name]);}report.cleanup.volumes=true;}catch{report.cleanup.volumes=false;process.exitCode=1;}
 try{await cleanupRows();report.cleanup.database=true;}catch(error){report.cleanup.database=false;report.cleanup.error=clean(error.message);process.exitCode=1;}await sql.end();
 report.completed=report.checksCompleted===true&&Object.values(report.cleanup).every(value=>value===true)&&!process.exitCode;await writeFile(resolve(runtimeRoot,'report.json'),JSON.stringify(report,null,2));await mkdir(resolve(integration,'verification/metaontoos-agent'),{recursive:true});await writeFile(resolve(integration,'verification/metaontoos-agent/report.json'),JSON.stringify(report,null,2));
}
if(report.completed)console.log('MetaOntoOS native Agent acceptance passed; generated workspace/volumes cleaned.');
