/** Real backend analyzer -> verified personal gateway -> owner native technical Agent acceptance. */
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {createHash,randomUUID} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import postgres from 'postgres';
import {readConfig} from '../src/config.ts';
import {createApp} from '../src/app.ts';
import {createRecognitionAnalyzer} from '../src/recognition/transport.ts';
import {providerFixture} from '../tests/identity-provider-fixture.ts';
import type {RecognitionTask,RecognitionAnalysisResult} from '../../frontend/packages/workbench/src/contracts/recognition.ts';
import type {OntologySnapshot} from '../../frontend/packages/workbench/src/contracts/ontology.ts';
// @ts-ignore unchanged production account validation
import {requestAccountApi,sessionProjection} from '../../integrations/dsh-workbench/src/account-auth-host.mjs';
// @ts-ignore unchanged production gateway and Docker factory
import {startPersonalRuntime} from '../../integrations/dsh-workbench/src/personal-runtime-server.mjs';
// @ts-ignore unchanged production pool, instrumented only to locate owner receipts
import {createPersonalRuntimePool,dockerRun} from '../../integrations/dsh-workbench/src/personal-runtime-pool.mjs';
// @ts-ignore independent controlled HTTP provider fixture
import {startRecognitionModelFixture} from '../../integrations/dsh-workbench/verification/personal-recognition/model-fixture.mjs';

const root=fileURLToPath(new URL('../../',import.meta.url)),output=resolve(root,'integrations/dsh-workbench/verification/personal-recognition');
const hash=(value:unknown)=>createHash('sha256').update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
const base=await readConfig(),database=new URL(base.databaseUrl).pathname.slice(1);
assert.ok(process.env.NODE_ENV==='test'&&database==='metaontoos_personal_ai_928cde4c85'&&process.env.METAONTOOS_TEST_DATABASE_NAME===database,'Only the explicitly named dedicated personal AI test database is allowed');
const adminUrl=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl;
assert.equal(new URL(adminUrl).pathname,'/'+database,'Admin database must equal the dedicated app database');assert.equal(new URL(adminUrl).host,new URL(base.databaseUrl).host,'Admin and app database hosts must agree');
const image=process.env.PERSONAL_RECOGNITION_RUNTIME_IMAGE??'sha256:688dc030f0ecd840c8905b651c3ecc1703a328130af9a24fe42a920ff37bee01';
assert.match(image,/^sha256:[a-f0-9]{64}$/,'Acceptance requires an immutable image ID');
const runId='personal-recognition-'+randomUUID(),workspaceId=runId,runtimeRoot=resolve(root,'.local',runId),poolNamespace=hash(process.platform==='win32'?runtimeRoot.toLowerCase():runtimeRoot).slice(0,12);
const password=randomUUID()+'-Fixture!',bootstrapToken=randomUUID(),inferenceToken=randomUUID()+randomUUID();
const privateValues=[base.apiToken,base.vaultKey!,base.databaseUrl,adminUrl,new URL(base.databaseUrl).password,new URL(adminUrl).password,password,bootstrapToken,inferenceToken];
const owners=['a','b'].map((id,index)=>({id,email:id+'@recognition.example.test',accountId:'',cookie:'',sessionId:'',channels:['primary','secondary'].map((channel,at)=>({route:'recognition-'+channel,ref:'RECOGNITION_'+channel.toUpperCase()+'_API_KEY',key:'controlled-'+randomUUID(),model:'controlled-recognition-'+id+'-'+channel,answer:JSON.stringify({candidates:[],questions:[]},null,index*2+at)}))}));
privateValues.push(...owners.flatMap(owner=>owner.channels.map(channel=>channel.key)));
type Owner=typeof owners[number];type Channel=Owner['channels'][number];
const report:any={generatedAt:new Date().toISOString(),runId,workspaceId,database,imageId:image,scope:'Controlled HTTP Auth and model fixtures; real Nest/PostgreSQL, backend createRecognitionAnalyzer, production personal gateway, isolated native Docker technical Agent, official RPC and durable receipts. This is not business CRUD authorization or external provider proof.',completed:false,externalProviderConfirmed:false,checks:[],executions:[],modelRequests:[],modelRejected:[],cleanup:{runtime:false,database:false,volumes:false,networks:false}};
const redact=(value:unknown):string=>privateValues.filter(Boolean).reduce((text,key)=>text.split(key).join('[redacted]'),String(value)).replace(/postgres(?:ql)?:\/\/[^\s"']+/gi,'[redacted-database-url]').replace(/(Bearer\s+)[^\s"',;]+/gi,'$1[redacted]').replace(/((?:metaontoos_session|dsh-auth-[^=\s]+)=)[^\s;"']+/g,'$1[redacted]').replace(/\b[A-Za-z0-9_-]{40,}\b/g,'[redacted-long-id]');
const save=async()=>{await mkdir(output,{recursive:true});await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));};
const wait=()=>new Promise(done=>setTimeout(done,200));
const freePort=()=>new Promise<number>((done,reject)=>{const server=createServer();server.once('error',reject);server.listen(0,'127.0.0.1',()=>{const port=(server.address() as {port:number}).port;server.close(()=>done(port));});});
let current='initialization',app:Awaited<ReturnType<typeof createApp>>|undefined,runtime:any,auth:Awaited<ReturnType<typeof providerFixture>>|undefined,model:any,admin:ReturnType<typeof postgres>|undefined,debugRpc:((owner:Owner,method:string,args?:any)=>Promise<any>)|undefined;
const bindings=new Map<string,any>();
const check=async(name:string,run:()=>Promise<void>)=>{current=name;console.log('CHECK '+name);await run();report.checks.push(name);await save();console.log('PASS '+name);};

try{
 await save();await mkdir(runtimeRoot,{recursive:true});admin=postgres(adminUrl,{max:1,onnotice:()=>{}});
 report.sourceRevision=(await promisify(execFile)('git',['rev-parse','HEAD'],{cwd:root,windowsHide:true})).stdout.trim();report.runnerSha256=hash(await readFile(fileURLToPath(import.meta.url),'utf8'));
 assert.equal((await admin`select to_regclass('metaontoos_personal_ai.native_credentials') is not null as ready`)[0].ready,true,'Dedicated DB requires the additive native credentials migration');
 assert.equal(JSON.parse(await dockerRun(['image','inspect',image]))[0].Id,image,'The requested immutable image must be present');
 auth=await providerFixture();model=await startRecognitionModelFixture(owners,{onRequest:(entry:any)=>console.log('MODEL owner='+entry.owner+' channel='+entry.channel+' stage='+entry.stage)});
 const port=await freePort();assert.ok(![3103,3104].includes(port),'Acceptance may never bind the user delivery ports');const origin='http://127.0.0.1:'+port;
 const config={...base,workspaceId,webOrigin:origin,recognitionBridge:{origin,token:inferenceToken},auth:{url:auth.url,anonKey:'fixture-anon-key',serviceRoleKey:'fixture-service-key',bootstrapEmail:'admin@recognition.example.test',bootstrapTokenHash:hash(bootstrapToken)}};
 app=await createApp(config);await app.listen(0,'127.0.0.1');const apiOrigin=await app.getUrl();
 const setup=async(cookie:string|undefined,path:string,payload?:unknown)=>{
  const response=await fetch(apiOrigin+path,{method:payload===undefined?'GET':'POST',headers:{Authorization:'Bearer '+config.apiToken,Origin:origin,...cookie?{Cookie:cookie}:{},...payload===undefined?{}:{'Content-Type':'application/json'}},...payload===undefined?{}:{body:JSON.stringify(payload)},signal:AbortSignal.timeout(15000)});
  assert.equal(response.status,200,'Owned account setup '+path);return {body:await response.json() as any,cookie:response.headers.get('set-cookie')?.split(';')[0]};
 };
 await check('controlled HTTP Auth creates ordinary A and B with no business roles',async()=>{
  const administrator=(await setup(undefined,'/api/auth/initialize',{email:config.auth.bootstrapEmail,password,bootstrapToken})).cookie!;privateValues.push(administrator);
  let shared=(await setup(administrator,'/api/shared/state')).body.state;
  for(const owner of owners){shared=(await setup(administrator,'/api/shared/commands',{revision:shared.revision,action:'member-save',payload:{id:owner.id,name:owner.id,kind:'human',email:owner.email,roleIds:[],delegateId:''}})).body.state;owner.accountId=(await setup(administrator,'/api/auth/accounts',{principalId:owner.id,email:owner.email,password})).body.id;
   owner.cookie=(await setup(undefined,'/api/auth/login',{email:owner.email,password})).cookie!;assert.match(owner.cookie,/^metaontoos_session=[A-Za-z0-9_-]+$/);privateValues.push(owner.cookie);
   assert.deepEqual(shared.members.find((member:any)=>member.id===owner.id).roleIds,[]);
  }
  report.ordinaryAccounts=true;report.businessCrudConfirmed=false;
 });
 const proxyConfig={origin:apiOrigin,token:config.apiToken,authMode:'account'};
 const verify=async(cookie:string)=>{const result=await requestAccountApi(proxyConfig,'/session',{cookie,timeoutMs:5000});if(result.status!==200)throw Object.assign(Error('Personal account validation rejected.'),{status:[401,403].includes(result.status)?result.status:503});return sessionProjection(result.payload);};
 const start=()=>startPersonalRuntime({config:proxyConfig,workspaceId,port,runtimeRoot,image,websiteRoot:resolve(root,'frontend/apps/website/dist'),inferenceToken,recheckMs:300,verify,poolFactory:(options:any)=>{const pool=createPersonalRuntimePool(options);return {...pool,async ensure(owner:any){privateValues.push(owner.capability);const instance=await pool.ensure(owner);privateValues.push(instance.cookie);bindings.set(owner.accountId,{owner,instance});return instance;}};}});
 runtime=await start();
 assert.equal(runtime.origin,origin);report.gatewayPort=port;
 const rpc=async(owner:Owner,method:string,args:any={})=>{
  const response=await fetch(origin+'/api/'+method,{method:'POST',headers:{Cookie:owner.cookie,Origin:origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':owner.accountId},body:JSON.stringify({type:'client-request',rpcId:randomUUID(),method,payload:{args}}),signal:AbortSignal.timeout(120000)});
  assert.equal(response.status,200,'Official RPC '+method+' HTTP');const envelope=await response.json() as any;assert.equal(envelope.result?.ok,true,'Official RPC '+method+' '+String(envelope.result?.error?.code??''));return envelope.result.value;
 };
 debugRpc=rpc;
 const catalog=async(owner:Owner,phase:string,predicate:(value:any)=>boolean)=>{const deadline=Date.now()+20000;let value;do{value=await rpc(owner,'session/modelCatalog');if(predicate(value))return value;await wait();}while(Date.now()<deadline);report.catalogTimeout={owner:owner.id,phase,catalog:value};throw Error('Official native model catalog did not reach expected owner state: '+phase);};
 const select=async(owner:Owner,channel:Channel)=>{
  const session=await rpc(owner,'session/create',{request:{cwd:'/workspace'}}),selected=await rpc(owner,'session/selectModel',{request:{sessionId:session.sessionId,provider:channel.route,model:channel.model}}),projection=await rpc(owner,'session/projections',{request:{sessionId:session.sessionId}}),settings=await rpc(owner,'settings/describe');
  (report.nativeSelections??=[]).push({owner:owner.id,sessionId:session.sessionId,requested:{provider:channel.route,model:channel.model},selected,modelSelection:projection.values?.modelSelection,namespaces:settings.namespaces.map((view:any)=>({ns:view.ns,revision:view.revision,revisionType:typeof view.revision,providerIds:Object.keys(view.value?.providers??{})}))});
  assert.equal(projection.values.modelSelection.next.provider,channel.route,'Actual native session selection must match official RPC');assert.equal(projection.values.modelSelection.next.model,channel.model);owner.sessionId=session.sessionId;
  await catalog(owner,'saved-default-'+channel.route,value=>value.default?.provider===channel.route&&value.default?.model===channel.model);
 };
 await check('official native credentials and provider RPC persist distinct owner models under identical reference IDs',async()=>{
  for(const owner of owners){
   for(const channel of owner.channels){await rpc(owner,'credentials/set',{ref:channel.ref,value:channel.key});const description=await rpc(owner,'settings/describe'),namespace=description.namespaces.find((value:any)=>value.ns==='llm-pi-ai');assert.ok(namespace);
    await rpc(owner,'settings/mutate',{ns:'llm-pi-ai',expectedRevision:namespace.revision,ops:[{op:'set',path:['providers',channel.route],value:{displayName:channel.route,api:'openai-completions',baseURL:model.baseURL,apiKeyEnv:channel.ref,models:[{id:channel.model,name:channel.model,contextWindow:131072,maxTokens:65536,input:['text'],reasoningEfforts:false}]}}]});
   }
   const own=await catalog(owner,'configured-models',value=>owner.channels.every(channel=>JSON.stringify(value).includes(channel.model)));for(const other of owners.filter(value=>value!==owner))for(const channel of other.channels)assert.ok(!JSON.stringify(own).includes(channel.model),'Foreign owner models must be absent');await select(owner,owner.channels[0]);
  }
  const rows=await admin!`select account_id,reference,envelope from metaontoos_personal_ai.native_credentials where workspace_id=${workspaceId} and domain='reference'`;
  for(const owner of owners)for(const channel of owner.channels){assert.ok(rows.some(row=>row.account_id===owner.accountId&&row.reference===channel.ref));assert.ok(!JSON.stringify(rows).includes(channel.key),'Native key persistence must be encrypted');}
  report.sharedProviderIds=owners[0].channels.map(channel=>channel.route);report.sharedReferenceIds=owners[0].channels.map(channel=>channel.ref);
 });
 const policyResponse=await fetch(apiOrigin+'/api/internal/dsh/config',{headers:{Authorization:'Bearer '+config.apiToken},signal:AbortSignal.timeout(15000)});assert.equal(policyResponse.status,200);const publishedPolicy=await policyResponse.json() as any;assert.ok(Number.isSafeInteger(publishedPolicy.version)&&publishedPolicy.version>0);assert.equal(Object.keys(publishedPolicy.flags).length,11);assert.ok(Object.values(publishedPolicy.flags).every(value=>typeof value==='boolean'));report.publishedPolicy=publishedPolicy;
 const policyScript=await readFile(resolve(output,'native-policy-projection.mjs'),'utf8');
 const policyReadback=async(owner:Owner,phase:string)=>{
  const deadline=Date.now()+20000;let value:any;
  do{const response=await fetch(origin+'/metaontoos-platform/dsh-runtime',{headers:{Cookie:owner.cookie,Origin:origin},signal:AbortSignal.timeout(15000)});assert.equal(response.status,200,'Own native runtime status HTTP');value=await response.json();if(value.status==='applied'&&value.publishedVersion===publishedPolicy.version&&value.appliedVersion===publishedPolicy.version)break;await wait();}while(Date.now()<deadline);
  const status={status:value.status,publishedVersion:value.publishedVersion,appliedVersion:value.appliedVersion,flags:value.flags,features:value.features};(report.policyReadbacks??=[]).push({owner:owner.id,phase,...status});
  const roster=await rpc(owner,'agentPresets/list');report.policyReadbacks.at(-1).presets=roster.presets.map((preset:any)=>{const broken=String(preset.broken??'');return {id:preset.id,broken:!!preset.broken,reasonCode:!broken?null:/pending/i.test(broken)?'PENDING_SERVICE':'PRESET_UNAVAILABLE',pendingServices:['pluginManager','pluginPackages','hmr','hostRunner','clientRunner','agentTeams','loader','tools','systemPrompt','agents','clientModules'].filter(name=>new RegExp('\\b'+name+'\\b').test(broken)),modules:[...new Set(broken.match(/@deepseek-ai\/dsh-[a-z0-9-]+(?:\/[a-z0-9-]+)*/g)??[])]};});
  const binding=bindings.get(owner.accountId),info=JSON.parse(await dockerRun(['inspect',binding.instance.id]))[0];assert.equal(info.Config.Labels['io.metaontoos.personal-runtime.pool'],poolNamespace);const projection=JSON.parse(await dockerRun(['exec',info.Id,'node','--input-type=module','-e',policyScript]));report.policyReadbacks.at(-1).profile=projection;
  assert.equal(status.status,'applied','Native published configuration must actually be applied');assert.equal(status.publishedVersion,publishedPolicy.version);assert.equal(status.appliedVersion,publishedPolicy.version);assert.deepEqual(status.flags,publishedPolicy.flags);assert.deepEqual(status.features.map((feature:any)=>feature.id).sort(),Object.keys(publishedPolicy.flags).sort());
  assert.ok(projection.presets.length>0,'Official presets must be present');for(const preset of projection.presets){assert.equal(preset.hasManagedPolicy,true,'Every official preset must retain the actual managed policy');assert.equal(preset.policyVersion,publishedPolicy.version);assert.deepEqual(preset.flags,publishedPolicy.flags);assert.ok(preset.policyInject.includes('loader'));}
  assert.equal(projection.logEnabled,publishedPolicy.flags.sessionLog);assert.ok(projection.hostInject.includes('sessionPersistence'));assert.ok(projection.hostInject.includes('loader'));
  assert.deepEqual(roster.presets.map((preset:any)=>preset.id).sort(),['minimal','ptc','standard']);assert.ok(roster.presets.every((preset:any)=>!preset.broken));assert.ok(projection.disabledPresets.includes('cordis'));
  const denied=await fetch(origin+'/api/session/create',{method:'POST',headers:{Cookie:owner.cookie,Origin:origin,'Content-Type':'application/json','X-MetaOntoOS-Account-Match':owner.accountId},body:JSON.stringify({type:'client-request',rpcId:randomUUID(),method:'session/create',payload:{args:{request:{cwd:'/workspace',agentPreset:'cordis'}}}}),signal:AbortSignal.timeout(15000)});assert.equal(denied.status,403,'The management preset must be refused before native session creation');
 };
 const requiredPolicy=async(owner:Owner,phase:string)=>{try{await policyReadback(owner,phase);}catch(error){(report.policyFailures??=[]).push({owner:owner.id,phase,message:redact(error)});console.log('FAIL required native policy owner='+owner.id+' phase='+phase+'; independent consumer checks continue with completion blocked.');}};
 await check('published native policy has matching applied receipt, persisted preset flags and official session log readback',async()=>{for(const owner of owners)await requiredPolicy(owner,'active');assert.equal(report.policyFailures?.length??0,0);}).catch(()=>{});
 const now=new Date().toISOString();
 const snapshot:OntologySnapshot={schemaVersion:1,revision:0,updatedAt:now,source:'database',model:{schemaVersion:2,working:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[]},semantics:{items:[]},releases:[]}};
 const task=(marker:string):RecognitionTask=>({id:marker.replace(':','-'),revision:0,entry:'upload',createdAt:now,updatedAt:now,status:'parsed',files:[],selections:[],runs:[],candidates:[],questions:[],targetModelRevision:0});
 const invoke=(owner:Owner,marker:string,actor:{cookie:string;accountId:string}|undefined={cookie:owner.cookie,accountId:owner.accountId})=>createRecognitionAnalyzer({origin,token:inferenceToken},actor)(task(marker),snapshot,AbortSignal.timeout(120000),marker+' Controlled acceptance: load the skill first, then return an empty candidates/questions JSON object.');
 const observed=(marker:string)=>[...model.requests,...model.auxiliary,...model.rejected].filter((entry:any)=>entry.marker===marker);
 const assertOnly=(marker:string,owner:Owner,channel:Channel)=>{for(const entry of observed(marker)){assert.equal(entry.owner,owner.id,'Inference must use its verified owner');assert.equal(entry.channel,channel.route,'No secondary-provider fallback');assert.equal(entry.model,channel.model,'Inference must use current own default');assert.equal(entry.keySha256,hash(channel.key),'No other owner or administrator key fallback');}};
 const skillVersion=hash(await readFile(resolve(root,'integrations/dsh-workbench/skills/ontology-recognition/SKILL.md'),'utf8'));
 const readbackScript=await readFile(resolve(output,'native-receipt-readback.mjs'),'utf8');
 const receipts=async(owner:Owner,result:RecognitionAnalysisResult,marker:string,channel:Channel)=>{
  const execution=result.execution;assert.equal(execution.provider,channel.route);assert.equal(execution.model,channel.model);assert.equal(execution.skillVersion,skillVersion);assert.deepEqual(execution.tools,['ontology_recognition_load_skill']);assert.match(execution.configVersion!,/^[a-f0-9]{64}$/);assert.match(execution.agentId!,/^ontology-recognition-[a-f0-9-]+$/);assert.ok(execution.runId.startsWith(execution.agentId!+':'));
  const binding=bindings.get(owner.accountId);assert.ok(binding);const info=JSON.parse(await dockerRun(['inspect',binding.instance.id]))[0];assert.equal(info.Config.Labels['io.metaontoos.personal-runtime.pool'],poolNamespace);assert.equal(info.Config.Labels['io.metaontoos.personal-runtime.owner'],hash([workspaceId,owner.accountId]));
  const directory='/home/dsh/.metaontoos/recognition-receipts/',receiptText=await dockerRun(['exec',info.Id,'cat',directory+execution.agentId+'.json']),evidenceText=await dockerRun(['exec',info.Id,'cat',directory+execution.agentId+'.evidence.json']);
  assert.equal(await dockerRun(['exec',info.Id,'cat',directory+execution.agentId+'.json']),receiptText,'Request receipt must persist exact bytes');assert.equal(await dockerRun(['exec',info.Id,'cat',directory+execution.agentId+'.evidence.json']),evidenceText,'Execution evidence must persist exact bytes');
  const receipt=JSON.parse(receiptText),evidence=JSON.parse(evidenceText);assert.equal(receipt.input.task.id,task(marker).id);assert.ok(receipt.input.instructions.startsWith(marker));assert.deepEqual(receipt.selection,{provider:channel.route,model:channel.model});assert.equal(receipt.skillVersion,skillVersion);assert.deepEqual(evidence.execution,execution);assert.equal(evidence.sourceBindingHash,hash([]));assert.match(evidence.terminalHash,/^[a-f0-9]{64}$/);assert.deepEqual(evidence.header.tools.map((tool:any)=>tool.name),['ontology_recognition_load_skill']);
  const persisted=JSON.parse(await dockerRun(['exec',info.Id,'node','--input-type=module','-e',readbackScript,execution.agentId!]));assert.equal(persisted.terminalHash,evidence.terminalHash,'Independent public persistence reader must match the server receipt event hash');assert.equal(persisted.answerSha256,hash(channel.answer),'Exact owner JSON answer must survive independent persisted readback');assert.equal(persisted.provider,channel.route);assert.equal(persisted.model,channel.model);assert.equal(persisted.terminalKind,'completed');assert.equal(persisted.skillLoaderRecorded,true);assert.ok(persisted.eventCount>0);
  assertOnly(marker,owner,channel);const requests=model.requests.filter((entry:any)=>entry.marker===marker);assert.deepEqual(requests.map((entry:any)=>entry.stage),['load-skill','answer']);assert.equal(requests[1].skillVersion,skillVersion);assert.equal(requests[1].answerSha256,hash(channel.answer));
  report.executions.push({owner:owner.id,channel:channel.route,marker,execution,answerSha256:hash(channel.answer),requestReceiptSha256:hash(receiptText),evidenceReceiptSha256:hash(evidenceText),terminalHash:evidence.terminalHash,sourceBindingHash:evidence.sourceBindingHash,skillProvider:evidence.skillProvider,officialHistoryReadback:true,persistenceConsumer:'official-jsonl-read-only-reader',eventCount:persisted.eventCount});
 };
 const success=async(owner:Owner,channel:Channel)=>{const marker='PERSONAL_RECOGNITION:'+randomUUID(),result=await invoke(owner,marker);assert.deepEqual(result.candidates,[]);assert.deepEqual(result.questions,[]);await receipts(owner,result,marker,channel);};
 await check('real backend analyzers invoke each own native default, load the skill and durably read back isolated results',async()=>{await Promise.all(owners.map(owner=>success(owner,owner.channels[0])));assert.notEqual(report.executions[0].answerSha256,report.executions[1].answerSha256,'A and B raw answers have independent proof fingerprints');});
 await check('changing official saved defaults makes the next backend analyzer consume each own secondary model',async()=>{for(const owner of owners){await select(owner,owner.channels[1]);await success(owner,owner.channels[1]);}});
 await check('cold production factory restores both saved defaults and existing native session model selections',async()=>{
  await runtime.close();runtime=await start();report.coldDefaults={};
  for(const owner of owners){const channel=owner.channels[1],value=await catalog(owner,'cold-saved-default',value=>value.default?.provider===channel.route&&value.default?.model===channel.model),projection=await rpc(owner,'session/projections',{request:{sessionId:owner.sessionId}});assert.equal(projection.values.modelSelection.next.provider,channel.route);assert.equal(projection.values.modelSelection.next.model,channel.model);report.coldDefaults[owner.id]={default:value.default,sessionId:owner.sessionId,modelSelection:projection.values.modelSelection};await requiredPolicy(owner,'cold');await success(owner,channel);}
 });
 await check('missing and provider-revoked default credentials fail closed without owner, admin or secondary fallback',async()=>{
  report.failureCases=[];
  for(const owner of owners){const channel=owner.channels[0];await select(owner,channel);await rpc(owner,'credentials/unset',{ref:channel.ref});const missing='PERSONAL_RECOGNITION:'+randomUUID();await assert.rejects(invoke(owner,missing));assert.deepEqual(observed(missing),[],'Missing own key must not invoke a controlled provider');await rpc(owner,'credentials/set',{ref:channel.ref,value:channel.key});await success(owner,channel);
   model.revoke(channel.key);const revoked='PERSONAL_RECOGNITION:'+randomUUID();await assert.rejects(invoke(owner,revoked));assertOnly(revoked,owner,channel);assert.ok(model.rejected.some((entry:any)=>entry.marker===revoked&&entry.status===401),'Provider revocation must be observed at actual own provider');assert.equal(model.requests.some((entry:any)=>entry.marker===revoked),false);model.restore(channel.key);await success(owner,channel);
   report.failureCases.push({owner:owner.id,missingMarker:missing,revokedMarker:revoked,missingInvocations:0,revokedOnlyOwnCredential:true});
  }
 });
 await check('absent, mismatched, invalid and expired initiating actors never reach a model',async()=>{
  const before=model.requests.length+model.auxiliary.length+model.rejected.length,markers:string[]=[];const marker=()=>{const value='PERSONAL_RECOGNITION:'+randomUUID();markers.push(value);return value;};
  await assert.rejects(createRecognitionAnalyzer({origin,token:inferenceToken})(task(marker()),snapshot,AbortSignal.timeout(10000)));
  await assert.rejects(invoke(owners[0],marker(),{cookie:owners[1].cookie,accountId:owners[0].accountId}));
  await assert.rejects(invoke(owners[0],marker(),{cookie:'metaontoos_session=invalid-session',accountId:owners[0].accountId}));
  await assert.rejects(createRecognitionAnalyzer({origin,token:randomUUID()+randomUUID()},{cookie:owners[0].cookie,accountId:owners[0].accountId})(task(marker()),snapshot,AbortSignal.timeout(10000)));
  for(const owner of owners){await admin!`update metaontoos_identity.sessions set expires_at=created_at+interval '1 millisecond' where workspace_id=${workspaceId} and account_id=${owner.accountId}`;await assert.rejects(invoke(owner,marker()));}
  assert.equal(model.requests.length+model.auxiliary.length+model.rejected.length,before);for(const value of markers)assert.deepEqual(observed(value),[]);report.invalidActorModelInvocations=0;
 });
 current='required native policy application';assert.equal(report.policyFailures?.length??0,0,'Every active and cold required native policy receipt must pass');report.completed=true;
}catch(error:any){report.failure={check:current,message:redact(error),code:error?.code??null,status:error?.status??null};process.exitCode=1;console.error('Personal recognition acceptance failed at '+current+'; sanitized report saved.');
 report.nativeDiagnostics=[];
 for(const owner of owners){const binding=bindings.get(owner.accountId);if(!binding)continue;try{
  const info=JSON.parse(await dockerRun(['inspect',binding.instance.id]))[0];assert.equal(info.Config.Labels['io.metaontoos.personal-runtime.pool'],poolNamespace);const logs=await promisify(execFile)('docker',['logs','--tail','100',info.Id],{windowsHide:true,maxBuffer:2*1024*1024}).catch(error=>({stdout:error.stdout??'',stderr:error.stderr??''}));const entry:any={owner:owner.id,state:info.State.Status,errors:redact(logs.stdout+'\n'+logs.stderr).split(/\r?\n/).filter(line=>/error|warn|failed|unavailable/i.test(line)).slice(-24),technical:[]};report.nativeDiagnostics.push(entry);
  const names=JSON.parse(await dockerRun(['exec',info.Id,'node','--input-type=module','-e',"import {readdir} from 'node:fs/promises';const files=await readdir('/home/dsh/.metaontoos/recognition-receipts').catch(error=>error.code==='ENOENT'?[]:Promise.reject(error));process.stdout.write(JSON.stringify(files));"]));entry.receiptFiles=names;
  for(const name of names.filter((name:string)=>/^ontology-recognition-[a-f0-9-]+\.json$/.test(name))){const id=name.slice(0,-5);try{const projection=await debugRpc!(owner,'session/projections',{request:{sessionId:id}}),page=await debugRpc!(owner,'session/page',{request:{address:{kind:'session',sessionId:id},throughSeq:projection.asOfSeq,maxMessages:100}});entry.technical.push({id,projection,history:redact(JSON.stringify(page)).slice(0,24000)});}catch(error){entry.technical.push({id,failure:redact(error)});}}
 }catch(diagnostic){report.nativeDiagnostics.push({owner:owner.id,failure:redact(diagnostic)});}}
}
finally{
 const cleanup=async(name:string,run:()=>Promise<void>)=>{report.cleanup.stage=name;await save();try{await run();}catch(error){report.cleanup[name+'Failure']=redact(error);process.exitCode=1;}};
 await cleanup('runtime',async()=>{await runtime?.close();report.cleanup.runtime=true;});
 await cleanup('api-and-fixtures',async()=>{await app?.close();await auth?.close();await model?.close();report.modelRequests=model?.requests??[];report.modelAuxiliary=model?.auxiliary??[];report.modelRejected=model?.rejected??[];});
 await cleanup('docker-owned-resources',async()=>{
  const containers=String(await dockerRun(['ps','-aq','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace])).trim();assert.equal(containers,'','Factory must remove all containers belonging to this acceptance');
  const networks=String(await dockerRun(['network','ls','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace,'--format','{{.ID}}'])).trim().split(/\r?\n/).filter(Boolean);
  for(const id of networks){const info=JSON.parse(await dockerRun(['network','inspect',id]))[0];assert.equal(info.Labels?.['io.metaontoos.personal-runtime.pool'],poolNamespace);assert.equal(info.Labels?.['io.metaontoos.personal-runtime'],'true');assert.equal(Object.keys(info.Containers??{}).length,0,'Only an unattached owned network may be removed');await dockerRun(['network','rm',info.Id]);}report.cleanup.networks=true;
  const volumes=String(await dockerRun(['volume','ls','--filter','label=io.metaontoos.personal-runtime.pool='+poolNamespace,'--format','{{.Name}}'])).trim().split(/\r?\n/).filter(Boolean);
  for(const name of volumes){const info=JSON.parse(await dockerRun(['volume','inspect',name]))[0];assert.equal(info.Labels?.['io.metaontoos.personal-runtime.pool'],poolNamespace);assert.equal(info.Labels?.['io.metaontoos.personal-runtime'],'true');assert.equal(String(await dockerRun(['ps','-aq','--filter','volume='+name])).trim(),'','Only an unattached owned volume may be removed');await dockerRun(['volume','rm',name]);}report.cleanup.volumes=true;
 });
 await cleanup('database-owned-rows',async()=>{
  if(!admin)return;const tables=['metaontoos_personal_ai.native_credentials','metaontoos_personal_ai.secrets','metaontoos_personal_ai.configs','metaontoos_identity.sessions','metaontoos_identity.accounts','metaontoos_shared.history','metaontoos_shared.secrets'];
  for(const table of tables)await admin`delete from ${admin(table)} where workspace_id=${workspaceId}`;await admin`delete from metaontoos_shared.workspaces where id=${workspaceId}`;
  for(const table of tables)assert.equal((await admin`select 1 from ${admin(table)} where workspace_id=${workspaceId}`).length,0);report.cleanup.database=true;
 });
 await admin?.end();report.cleanup.stage='complete';if(process.exitCode||!Object.values({runtime:report.cleanup.runtime,database:report.cleanup.database,volumes:report.cleanup.volumes,networks:report.cleanup.networks}).every(Boolean))report.completed=false;await save();
}
if(report.completed)console.log('Personal recognition acceptance passed with controlled providers; exact owned resources cleaned; external provider remains unconfirmed.');
