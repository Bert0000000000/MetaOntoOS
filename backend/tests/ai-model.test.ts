import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';
import {createApp} from '../src/app.ts';
import {readConfig} from '../src/config.ts';
import {SharedRepository} from '../src/shared/repository.ts';
import {AiRepository} from '../src/ai/repository.ts';
import type {ModelRegistrationConfig,ModelConstraints} from '../../frontend/packages/workbench/src/contracts/ai.ts';

const draft={description:'模型登记，不代表已检查',mode:'external',protocol:'openai-completions',modelId:'deepseek-flash',endpoint:'https://api.deepseek.com',credentialRef:'provider',capabilities:['text','tools']} satisfies ModelRegistrationConfig;
const constrained={...draft,endpoint:'https://inference.example.test/v1',contextLimit:8192,maxOutputTokens:1024,parameters:{temperature:0.4},taskTypes:['conversation','analysis']} satisfies ModelRegistrationConfig&ModelConstraints;

test('inference HTTP route admits legal escaped 2–8MiB DTOs and bounds AI and unrelated bodies before provider send',async()=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const {createServer}=await import('node:http');let sends=0;
 const provider=createServer(async(req,res)=>{for await(const _ of req){}sends++;res.setHeader('content-type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{role:'assistant',content:'bounded result'}}]}));});
 await new Promise<void>(r=>provider.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+(provider.address() as {port:number}).port;
 const config={...await readConfig(),auth:undefined,vaultKey:randomBytes(32).toString('base64url'),workspaceId:'test-ai-http-budget-'+randomUUID(),modelNetwork:{allowedOrigins:[{origin,addresses:['127.0.0.1']}]}};
 const admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),app=await createApp(config);
 try{
  await shared.prepare();const state=(await shared.load()).state;await shared.command({revision:state.revision,action:'credential-save',payload:{id:'fixture',name:'Fixture',subjectIds:[config.operatorId],resourceIds:['ai'],secret:'generated-fixture-key'}});
  await app.listen(0,'127.0.0.1');const base=await app.getUrl();
  const api=async(path:string,payload?:unknown)=>{const response=await fetch(base+path,{method:payload===undefined?'GET':'POST',headers:{authorization:'Bearer '+config.apiToken,'content-type':'application/json'},...(payload===undefined?{}:{body:JSON.stringify(payload)})});return {status:response.status,value:await response.json() as any};};
  const execution={...constrained,endpoint:origin+'/v1',mode:'internal',credentialRef:'fixture',contextLimit:500000,maxOutputTokens:100,timeoutMs:5000,retries:0,allowBackup:false,backup:null};
  const created=await api('/api/ai/resources',{kind:'model',key:'budget',name:'Budget fixture',config:execution});assert.equal(created.status,200);
  const payload={idempotencyKey:randomUUID(),selection:{kind:'draft',revision:0},taskType:'conversation',requiredCapabilities:['text'],context:{system:'',messages:[{role:'user',content:'\u0001'.repeat(400000)}],tools:[]}};
  assert.ok(Buffer.byteLength(JSON.stringify(payload))>2097152&&Buffer.byteLength(JSON.stringify(payload))<8388608);
  const started=await api('/api/ai/resources/'+created.value.id+'/calls',payload);assert.equal(started.status,200,JSON.stringify(started.value));
  let record:any;for(let i=0;i<100;i++){record=(await api('/api/ai/model-calls/'+started.value.id)).value;if(!['queued','running'].includes(record.status))break;await new Promise(r=>setTimeout(r,20));}
  assert.equal(record.status,'succeeded');assert.equal(sends,1);
  const oversized={...payload,idempotencyKey:randomUUID(),context:{...payload.context,messages:[{role:'user',content:'\u0001'.repeat(1500000)}]}};
  const bounded=(url:string,payload:unknown)=>app.getHttpAdapter().getInstance().inject({method:'POST',url,payload:JSON.stringify(payload),headers:{authorization:'Bearer '+config.apiToken,'content-type':'application/json'}});
  assert.equal((await bounded('/api/ai/resources/'+created.value.id+'/calls',oversized)).statusCode,413);
  assert.equal((await bounded('/api/shared/evaluate',payload)).statusCode,413);
  assert.equal((await api('/api/ai/resources/'+created.value.id+'/calls',{...payload,idempotencyKey:randomUUID(),context:{...payload.context,messages:[{role:'user',content:'x'.repeat(600000)}]}})).value.code,'MODEL_CONTEXT_EXCEEDED');
  assert.equal(sends,1,'body and domain budgets reject before any additional provider request');
 }finally{
  await app.close();await shared.close();provider.closeAllConnections();await new Promise<void>(r=>provider.close(()=>r()));
  try{await admin.begin(async tx=>{for(const table of ['model_calls','versions','changes','resources'])await tx`delete from ${tx('metaontoos_ai.'+table)} where workspace_id=${config.workspaceId}`;for(const table of ['secrets','history'])await tx`delete from ${tx('metaontoos_shared.'+table)} where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});}finally{await admin.end();}
 }
});
test('model constraints accept complete bounded configurations and preserve populated constraints on exact legacy saves',async()=>{
 const {validateCreate,validateSave}=await import('../src/ai/domain.ts');
 assert.deepEqual(validateCreate({key:'configured',kind:'model',name:'配置',config:constrained}).config,constrained);
 assert.deepEqual(validateSave({revision:2,name:'旧客户端',config:draft},constrained,'model').config,{...constrained,...draft});
 assert.deepEqual(validateSave({revision:2,name:'清空',config:{...constrained,parameters:{}}},constrained,'model').config,{...constrained,parameters:{}});
 for(const config of invalidConstraints())assert.throws(()=>validateCreate({key:'bad',kind:'model',name:'配置',config}));
 for(const config of [{...constrained,contextLimit:256,maxOutputTokens:1,parameters:{temperature:0}},{...constrained,contextLimit:2000000,maxOutputTokens:2000000,parameters:{temperature:2}}])assert.deepEqual(validateCreate({key:'edge',kind:'model',name:'边界',config}).config,config);
});
function invalidConstraints(){return [
 {...draft,contextLimit:8192},{...constrained,unknown:true},{...constrained,contextLimit:255},{...constrained,contextLimit:2000001},{...constrained,contextLimit:256.5},{...constrained,contextLimit:'8192'},
 {...constrained,maxOutputTokens:0},{...constrained,maxOutputTokens:8193},{...constrained,maxOutputTokens:1.5},{...constrained,parameters:[]},{...constrained,parameters:{temperature:NaN}},{...constrained,parameters:{temperature:Infinity}},{...constrained,parameters:{temperature:-0.1}},{...constrained,parameters:{temperature:2.1}},{...constrained,parameters:{temperature:null}},{...constrained,parameters:{top_p:1}},
 {...constrained,taskTypes:[]},{...constrained,taskTypes:['conversation','conversation']},{...constrained,taskTypes:['unknown']},{...constrained,taskTypes:'analysis'},{...constrained,taskTypes:[['analysis']]},
 Object.fromEntries(Object.entries(constrained).filter(([key])=>key!=='parameters'))
 ];}

test('server context preflight counts actual system, text and tool declarations with reserved output and rejects caller token authority',async()=>{
 const {preflightModelContext}=await import('../src/ai/model-context.ts');
 const config={...constrained,contextLimit:512,maxOutputTokens:100},input={system:'核对',messages:[{role:'user',content:'hello'}],tools:[{name:'find',description:'查找',inputSchema:{type:'object'}}]};
 const estimate=preflightModelContext(config,input);
 assert.deepEqual(estimate,{method:'utf8-bytes-plus-framing-v1',estimatedInputTokens:390,reservedOutputTokens:100,estimatedTotalTokens:490,contextLimit:512});
 assert.throws(()=>preflightModelContext(config,{...input,system:'x'.repeat(30)}),(error:unknown)=>error instanceof Error&&'code' in error&&error.code==='MODEL_CONTEXT_EXCEEDED');
 assert.throws(()=>preflightModelContext(config,{...input,tools:[{...input.tools[0],description:'x'.repeat(40)}]}));
 for(const extra of [{estimatedInputTokens:0},{endpoint:'https://override.test'},{credentialRef:'override'}])assert.throws(()=>preflightModelContext(config,{...input,...extra}));
 assert.throws(()=>preflightModelContext(draft,input),(error:unknown)=>error instanceof Error&&'code' in error&&error.code==='MODEL_EXECUTION_NOT_CONFIGURED');
 assert.throws(()=>preflightModelContext(config,{...input,messages:[{role:'user',content:[{type:'image_url'}]}]}));
 const cyclic:Record<string,unknown>={};cyclic.self=cyclic;
 assert.throws(()=>preflightModelContext(config,{...input,tools:[{...input.tools[0],inputSchema:cyclic}]}));
});

test('context JSON byte budget stops during traversal for cumulative values, keys, escaping and repeated shared subtrees',async t=>{
 const {preflightModelContext}=await import('../src/ai/model-context.ts');
 const config={...constrained,contextLimit:2000000,maxOutputTokens:1},text='x'.repeat(1024*1024),shared={enum:[text,text,text,text]};
 const schemas=[['cumulative values',{enum:Array(16).fill(text)}],['long keys',{['k'.repeat(8*1024*1024)]:null}],['control escapes',{enum:['\u0000'.repeat(2*1024*1024)]}],['shared subtrees',{first:shared,second:shared}]] as const;
 for(const [name,schema] of schemas)await t.test(name,()=>{
  let lateReads=0;Object.defineProperty(schema,'afterBudget',{enumerable:true,get(){lateReads++;return null;}});
  assert.throws(()=>preflightModelContext(config,{system:'',messages:[{role:'user',content:''}],tools:[{name:'t',description:'',inputSchema:schema}]}),(error:unknown)=>error instanceof Error&&'code' in error&&error.code==='INVALID_MODEL_CONTEXT');
  assert.equal(lateReads,0,'a declaration after the exhausted serialized-byte budget must never be read');
 });
 const subtree={type:'string'},input={system:'',messages:[{role:'user',content:''}],tools:[{name:'t',description:'',inputSchema:{a:subtree,b:subtree}}]};
 assert.equal(preflightModelContext(config,input).estimatedInputTokens,398,'a shared subtree counts once per serialized occurrence');
 assert.equal(preflightModelContext(config,{...input,tools:[{...input.tools[0],inputSchema:{'é':'😀\ud800'}}]}).estimatedInputTokens,372,'UTF-8 pairs and JSON-escaped lone surrogates have distinct costs');
 assert.equal(preflightModelContext(config,{...input,tools:[{...input.tools[0],inputSchema:{enum:['"','\\','\b','\f','\n','\r','\t','\u0000',true,false,null,1.5,-0]}}]}).estimatedInputTokens,429,'quotes, backslashes, short/control escapes, scalars and JSON punctuation count exactly');
});

test('context JSON arrays reject sparse indices compensated by named properties and count dense indices in order',async()=>{
 const {preflightModelContext}=await import('../src/ai/model-context.ts');
 const config={...constrained,contextLimit:512,maxOutputTokens:1},input=(values:unknown[])=>({system:'',messages:[{role:'user',content:''}],tools:[{name:'t',description:'',inputSchema:{enum:values}}]});
 const sparse=Array(2);sparse[1]=1;Object.assign(sparse,{foo:2});
 assert.throws(()=>preflightModelContext(config,input(sparse)),(error:unknown)=>error instanceof Error&&'code' in error&&error.code==='INVALID_MODEL_CONTEXT');
 const missing=Array(2);missing[1]=1;Object.assign(missing,{'01':2});
 assert.throws(()=>preflightModelContext(config,input(missing)),(error:unknown)=>error instanceof Error&&'code' in error&&error.code==='INVALID_MODEL_CONTEXT');
 assert.equal(preflightModelContext(config,input([null,1])).estimatedInputTokens,370,'dense array null and number include their actual serialized byte cost');
 assert.equal(preflightModelContext(config,input([1,2])).estimatedInputTokens,367,'dense numeric arrays retain index ordering and exact punctuation');
});

test('model constraints persist through API/restart, legacy CAS saves preserve new fields and old published payloads stay truthful',async()=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),workspaceId:'test-ai-constraints-'+randomUUID()},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),app=await createApp(config),repo=new AiRepository(config),server=app.getHttpAdapter().getInstance();
 const api=(method:'GET'|'POST'|'PUT',path:string,payload?:object)=>server.inject({method,url:'/api/ai/resources'+path,payload,headers:{authorization:`Bearer ${config.apiToken}`}});
 try{
  await shared.prepare();const state=(await shared.load()).state;await shared.command({revision:state.revision,action:'credential-save',payload:{id:'provider',name:'fixture',subjectIds:[config.operatorId],resourceIds:['ai'],secret:'generated-'+randomUUID()}});
  const old=(await api('POST','',{key:'legacy',kind:'model',name:'旧模型',config:draft})).json();assert.equal((await api('POST','/'+old.id+'/publish',{revision:0})).statusCode,200);
  const original=await admin`select * from metaontoos_ai.versions where workspace_id=${config.workspaceId} and resource_id=${old.id}`;
  const saved=await api('PUT','/'+old.id,{revision:1,name:'新约束',config:constrained});assert.equal(saved.statusCode,200,saved.body);assert.deepEqual(saved.json().draft,constrained);
  const fresh=await createApp(config);try{const read=await fresh.getHttpAdapter().getInstance().inject({method:'GET',url:'/api/ai/resources/'+old.id,headers:{authorization:`Bearer ${config.apiToken}`}});assert.deepEqual(read.json().draft,constrained);}finally{await fresh.close();}
  const before=(await api('GET','/'+old.id)).json(),history=await admin`select * from metaontoos_ai.changes where workspace_id=${config.workspaceId} order by revision`;
  for(const invalid of invalidConstraints())assert.equal((await api('PUT','/'+old.id,{revision:2,name:'invalid',config:invalid})).statusCode,422);
  assert.deepEqual((await api('GET','/'+old.id)).json(),before);assert.deepEqual(await admin`select * from metaontoos_ai.changes where workspace_id=${config.workspaceId} order by revision`,history);
  const legacySave=await api('PUT','/'+old.id,{revision:2,name:'旧客户端保存',config:draft});assert.equal(legacySave.statusCode,200);assert.deepEqual(legacySave.json().draft,{...constrained,...draft});
  assert.equal((await api('PUT','/'+old.id,{revision:2,name:'过期',config:draft})).statusCode,409);
  const beforeRejectedPublish=await admin`select * from metaontoos_ai.changes where workspace_id=${config.workspaceId} order by revision`;
  const unsupported=await api('POST','/'+old.id+'/publish',{revision:3});assert.equal(unsupported.statusCode,422);assert.equal(unsupported.json().code,'UNSUPPORTED_MODEL_PARAMETER');
  assert.deepEqual(await admin`select * from metaontoos_ai.changes where workspace_id=${config.workspaceId} order by revision`,beforeRejectedPublish);
  assert.equal((await api('GET','/'+old.id)).json().revision,3);
  const cleared={...constrained,...draft,parameters:{}};assert.equal((await api('PUT','/'+old.id,{revision:3,name:'清空温度',config:cleared})).statusCode,200);assert.equal((await api('POST','/'+old.id+'/publish',{revision:4})).statusCode,200);
  const versions=(await api('GET','/'+old.id+'/versions')).json().versions;assert.deepEqual(versions[0].config,draft);assert.deepEqual(versions[1].config,cleared);
  assert.deepEqual(await admin`select * from metaontoos_ai.versions where workspace_id=${config.workspaceId} and resource_id=${old.id} and version=1`,original);
  const resolved=await repo.resolvePublishedVersion(old.id,1);assert.deepEqual(resolved.config,draft);
  for(const [index,endpoint,protocol] of [[0,'https://inference.example.test/v1','openai-completions'],[1,'https://api.deepseek.com/v1','openai-responses']] as const){const created=await api('POST','',{key:'supported-'+index,kind:'model',name:'完整新配置',config:{...constrained,endpoint,protocol}});assert.equal(created.statusCode,200);assert.equal((await api('POST','/'+created.json().id+'/publish',{revision:0})).statusCode,200);}
  for(const [index,endpoint] of ['https://API.DeepSeek.COM/v1','HTTPS://api.deepseek.com/v1','https://api.deepseek.com./v1'].entries()){
   const created=await api('POST','',{key:'unsupported-'+index,kind:'model',name:'明确拒绝',config:{...constrained,endpoint}});assert.equal(created.statusCode,200);const id=created.json().id;
   const result=await api('POST','/'+id+'/publish',{revision:0});assert.equal(result.statusCode,422);assert.equal(result.json().code,'UNSUPPORTED_MODEL_PARAMETER');assert.equal((await api('GET','/'+id)).json().revision,0);
   assert.equal((await admin`select 1 from metaontoos_ai.changes where workspace_id=${config.workspaceId} and resource_id=${id}`).length,1);assert.equal((await admin`select 1 from metaontoos_ai.versions where workspace_id=${config.workspaceId} and resource_id=${id}`).length,0);
  }
 }finally{await Promise.all([app.close(),repo.close(),shared.close()]);try{await admin.begin(async tx=>{await tx`delete from metaontoos_ai.versions where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.resources where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.secrets where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});}finally{await admin.end();}}
});
test('model fields validate exact shapes, explicit protocols, bounded capabilities and API bases',async()=>{
 const {validateCreate,validateSave}=await import('../src/ai/domain.ts');
 assert.deepEqual(validateCreate({key:'model',kind:'model',name:'模型',config:draft}).config,draft);
 for(const config of [{...draft,endpoint:'/relative'},{...draft,endpoint:'https://a.test/#fragment'},{...draft,endpoint:'file:///secret'},{...draft,endpoint:'http://internal'},{...draft,modelId:''},{...draft,credentialRef:''},{...draft,description:'x'.repeat(4001)},{...draft,capabilities:['text','audio']},{...draft,mode:'guess'},{...draft,mode:['external']},{...draft,protocol:['openai-completions']},{...draft,endpoint:'https://a.test\n/path'}])assert.throws(()=>validateCreate({key:'model',kind:'model',name:'模型',config}));
 assert.equal(validateCreate({key:'internal',kind:'model',name:'内部',config:{...draft,mode:'internal',endpoint:'http://inference.internal:8080/v1'}}).kind,'model');
 assert.throws(()=>validateSave({revision:0,name:'方法',config:draft}));
});

test('model credential options use current actual AI actor scope without shared read and revoke inside the write fence',async()=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),workspaceId:'test-ai-model-scope-'+randomUUID()},foreignConfig={...config,workspaceId:'test-ai-model-foreign-'+randomUUID()},saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(saved.databaseUrl,{max:2,onnotice:()=>{}}),shared=new SharedRepository(config),foreignShared=new SharedRepository(foreignConfig),repo=new AiRepository(config),app=await createApp({...config,principalId:'model-writer',sessionCreatedAt:new Date().toISOString()});
 try{
  await shared.prepare();await foreignShared.prepare();let state=(await shared.load()).state;
  const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  await command('role-save',{id:'model-writer',name:'仅 AI',grants:[{resourceId:'ai',actions:['read','write','publish'],effect:'allow',recordScope:'all',hiddenFields:[]}]});await command('role-publish',{id:'model-writer'});
  await command('member-save',{id:'model-writer',name:'模型维护者',kind:'human',email:'',roleIds:['model-writer']});
  for(const [id,subjects,resources] of [['provider',['model-writer'],['ai']],['wrong-person',[config.operatorId],['ai']],['wrong-resource',['model-writer'],['shared']],['revoked',['model-writer'],['ai']]] as const)await command('credential-save',{id,name:id,subjectIds:[...subjects],resourceIds:[...resources],secret:'generated-fixture-'+randomUUID()});
  await command('credential-revoke',{id:'revoked'});
  const foreign=(await foreignShared.load()).state;await foreignShared.command({revision:foreign.revision,action:'credential-save',payload:{id:'foreign',name:'other workspace',subjectIds:[config.operatorId],resourceIds:['ai'],secret:'generated-fixture-'+randomUUID()}});
  const actor=repo.forActor({principalId:'model-writer',createdAt:new Date().toISOString()}),server=app.getHttpAdapter().getInstance(),api=(url:string)=>server.inject({method:'GET',url,headers:{authorization:`Bearer ${config.apiToken}`}});
  assert.equal((await api('/api/shared/state')).statusCode,403);const options=await api('/api/ai/model-credentials');assert.equal(options.statusCode,200);assert.deepEqual(options.json(),{credentials:[{id:'provider',name:'provider',version:1}]});
  assert.equal((await api('/api/ai/model-credentials?subjectId=spoof')).statusCode,422);
  for(const credentialRef of ['foreign','wrong-person','wrong-resource','revoked'])await assert.rejects(actor.create({key:'rejected',kind:'model',name:'不允许',config:{...draft,credentialRef}}),(e:any)=>e.code==='CREDENTIAL_UNAVAILABLE');
  const record=await actor.create({key:'accepted',kind:'model',name:'有效',config:draft});await actor.publish(record.id,{revision:0});
  await command('credential-rotate',{id:'provider',secret:'rotated-generated-fixture-'+randomUUID()});assert.equal((await actor.modelCredentials()).credentials[0]!.version,2);
  // This already-saved model cannot reuse an earlier options response after revocation.
  let ready!:()=>void,release!:()=>void;const locked=new Promise<void>(r=>ready=r),gate=new Promise<void>(r=>release=r);
  const revoke=admin.begin(async tx=>{const [row]=await tx`select state from metaontoos_shared.workspaces where id=${config.workspaceId} for update`;row!.state.credentials.find((c:any)=>c.id==='provider').status='revoked';await tx`update metaontoos_shared.workspaces set state=${tx.json(row!.state)} where id=${config.workspaceId}`;ready();await gate;});await locked;
  const pending=Promise.allSettled([actor.save(record.id,{revision:1,name:'应拒绝',config:draft}),actor.publish(record.id,{revision:1})]);release();await revoke;
  for(const result of await pending){assert.equal(result.status,'rejected');assert.equal((result as PromiseRejectedResult).reason.code,'CREDENTIAL_UNAVAILABLE');}
  assert.deepEqual(await actor.modelCredentials(),{credentials:[]});assert.equal((await actor.get(record.id)).revision,1);assert.equal((await actor.versions(record.id)).versions.length,1);assert.equal((await admin`select 1 from metaontoos_ai.changes where workspace_id=${config.workspaceId}`).length,2);
  const readOnly=new AiRepository({...config,sharedReadOnly:true});try{assert.deepEqual(await readOnly.modelCredentials(),{credentials:[{id:'wrong-person',name:'wrong-person',version:1}]});await assert.rejects(readOnly.create({key:'read-only',kind:'model',name:'只读',config:draft}),(e:any)=>e.status===403);}finally{await readOnly.close();}
 }finally{await Promise.all([app.close(),repo.close(),shared.close(),foreignShared.close()]);try{await admin.begin(async tx=>{for(const id of [config.workspaceId,foreignConfig.workspaceId]){await tx`delete from metaontoos_ai.versions where workspace_id=${id}`;await tx`delete from metaontoos_ai.changes where workspace_id=${id}`;await tx`delete from metaontoos_ai.resources where workspace_id=${id}`;await tx`delete from metaontoos_shared.secrets where workspace_id=${id}`;await tx`delete from metaontoos_shared.history where workspace_id=${id}`;await tx`delete from metaontoos_shared.workspaces where id=${id}`;}});}finally{await admin.end();}}
});

test('kind-bound model pages search the full selected catalogue and corrupt stored kind/config never mutates history',async()=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),workspaceId:'test-ai-model-pages-'+randomUUID()},saved=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(saved.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),repo=new AiRepository(config);
 try{await shared.prepare();const state=(await shared.load()).state;await shared.command({revision:state.revision,action:'credential-save',payload:{id:'provider',name:'provider',subjectIds:[config.operatorId],resourceIds:['ai'],secret:'generated-fixture-'+randomUUID()}});
  for(let i=0;i<23;i++)await repo.create({key:'model-'+i,kind:'model',name:i===22?'远页独有模型':'模型'+i,config:draft});
  const method=await repo.create({key:'method',kind:'method',name:'方法',config:{description:'',goal:'目标',situations:['核对'],assumptions:['来源']}});
  const first=await repo.list({kind:'model'});assert.equal(first.resources.length,20);assert.ok(first.nextCursor);assert.ok(Buffer.byteLength(JSON.stringify(first))<=8*1024*1024);
  const next=await repo.list({kind:'model',cursor:first.nextCursor});assert.equal(next.resources.length,3);assert.equal(next.nextCursor,null);assert.equal(new Set([...first.resources,...next.resources].map(r=>r.id)).size,23);
  assert.equal((await repo.list()).resources[0]!.id,method.id);assert.equal((await repo.list({kind:'model',search:'远页独有'})).resources.length,1);
  for(const query of [{kind:'method',cursor:first.nextCursor},{kind:'model',cursor:first.nextCursor,search:'changed'},{kind:'unknown'},{kind:['model','method']}])await assert.rejects(repo.list(query),(e:any)=>e.code==='INVALID_CURSOR');
  const id=first.resources[0]!.id;await admin`update metaontoos_ai.resources set draft=${admin.json(JSON.parse(JSON.stringify(method.draft)))} where workspace_id=${config.workspaceId} and id=${id}`;
  const history=await admin`select * from metaontoos_ai.changes where workspace_id=${config.workspaceId} order by resource_id,revision`;
  for(const run of [()=>repo.get(id),()=>repo.publish(id,{revision:0}),()=>repo.setStatus(id,{revision:0,status:'disabled'})])await assert.rejects(run(),(e:any)=>e.status===422);
  assert.deepEqual(await admin`select * from metaontoos_ai.changes where workspace_id=${config.workspaceId} order by resource_id,revision`,history);
 }finally{await Promise.all([repo.close(),shared.close()]);try{await admin.begin(async tx=>{await tx`delete from metaontoos_ai.versions where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.resources where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.secrets where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});}finally{await admin.end();}}
});
test('model registration persists through real API, is kind isolated and preserves immutable versions',async()=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),workspaceId:'test-ai-model-'+randomUUID()},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}}),shared=new SharedRepository(config),app=await createApp(config),repo=new AiRepository(config),server=app.getHttpAdapter().getInstance();
 const api=(method:'GET'|'POST'|'PUT',url:string,payload?:object)=>server.inject({method,url:'/api/ai'+url,payload,headers:{authorization:`Bearer ${config.apiToken}`}});
 try{
  await shared.prepare();let state=(await shared.load()).state;
  const command=async(action:string,payload:Record<string,unknown>)=>{state=(await shared.command({revision:state.revision,action,payload})).state;};
  await command('credential-save',{id:'provider',name:'模型凭据',subjectIds:[config.operatorId],resourceIds:['ai'],secret:'generated-test-material-'+randomUUID()});
  const created=await api('POST','/resources',{key:'deepseek',kind:'model',name:'DeepSeek 登记',config:draft});assert.equal(created.statusCode,200,created.body);
  const record=created.json();assert.equal(record.kind,'model');assert.deepEqual(record.draft,draft);
  assert.deepEqual((await api('GET','/resources')).json().resources,[]);
  assert.equal((await api('GET','/resources?kind=model')).json().resources[0].id,record.id);
  const fresh=await createApp(config);try{const read=await fresh.getHttpAdapter().getInstance().inject({method:'GET',url:'/api/ai/resources/'+record.id,headers:{authorization:`Bearer ${config.apiToken}`}});assert.deepEqual(read.json(),record);}finally{await fresh.close();}
  const invalid=[{...draft,protocol:'guess'},{...draft,endpoint:'https://a.test?key=x'},{...draft,endpoint:'https://u:p@a.test'},{...draft,capabilities:['tools']},{...draft,capabilities:['text','text']},{...draft,extra:'bad'},{description:'',goal:'x',situations:['x'],assumptions:['x']}];
  for(const config of invalid)assert.equal((await api('PUT','/resources/'+record.id,{revision:0,name:'bad',config})).statusCode,422);
  assert.equal((await api('GET','/resources/'+record.id)).json().revision,0);assert.equal((await admin`select 1 from metaontoos_ai.changes where workspace_id=${config.workspaceId}`).length,1);
  const published=await api('POST','/resources/'+record.id+'/publish',{revision:0});assert.equal(published.statusCode,200);assert.equal(published.json().publishedVersion,1);
  const versions=(await api('GET','/resources/'+record.id+'/versions')).json().versions;assert.equal(versions[0].kind,'model');assert.deepEqual(versions[0].config,draft);
  const updated={...draft,mode:'internal',endpoint:'http://inference.internal:8080/v1',protocol:'openai-responses'};
  assert.equal((await api('PUT','/resources/'+record.id,{revision:1,name:'内部模型',config:updated})).statusCode,200);assert.deepEqual((await api('GET','/resources/'+record.id+'/versions')).json().versions,versions);
  await assert.rejects(repo.save(record.id,{revision:1,name:'stale',config:updated}),(e:any)=>e.status===409);
  assert.equal((await api('POST','/resources/'+record.id+'/status',{revision:2,status:'disabled'})).statusCode,200);
  assert.equal((await api('PUT','/resources/'+record.id,{revision:3,name:'disabled',config:updated})).statusCode,409);assert.equal((await api('POST','/resources/'+record.id+'/publish',{revision:3})).statusCode,409);
  await assert.rejects(repo.resolvePublishedVersion(record.id,1),(e:any)=>e.code==='RESOURCE_DISABLED');
  await assert.rejects(admin.begin(async tx=>{await tx`set local role metaontoos_ontology_app`;await tx`update metaontoos_ai.versions set name='spoof' where workspace_id=${config.workspaceId}`;}));
 }finally{await Promise.all([app.close(),repo.close(),shared.close()]);try{await admin.begin(async tx=>{await tx`delete from metaontoos_ai.versions where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.changes where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_ai.resources where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.secrets where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.history where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});}finally{await admin.end();}}
});

test('publishing fixed backup validates current structural dependencies atomically and concurrent crossed versions serialize',async t=>{
 assert.equal(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS,'true');
 const config={...await readConfig(),auth:undefined,vaultKey:randomBytes(32).toString('base64url'),workspaceId:'test-ai-publish-backup-'+randomUUID()},admin=postgres(JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8')).databaseUrl,{max:2,onnotice:()=>{}}),shared=new SharedRepository(config),repo=new AiRepository(config);
 const execution={...constrained,credentialRef:'fixture',timeoutMs:1000,retries:0,allowBackup:false,backup:null};
 const create=async(patch:object={})=>repo.create({key:'f'+randomUUID().replaceAll('-',''),kind:'model',name:'Backup fixture',config:{...execution,...patch}});
 const raw=async(id:string)=>({resources:await admin`select * from metaontoos_ai.resources where workspace_id=${config.workspaceId} and id=${id}`,versions:await admin`select * from metaontoos_ai.versions where workspace_id=${config.workspaceId} and resource_id=${id} order by version`,changes:await admin`select * from metaontoos_ai.changes where workspace_id=${config.workspaceId} and resource_id=${id} order by revision`});
 const reject=async(id:string,revision:number,code:string)=>{const before=await raw(id);await assert.rejects(repo.publish(id,{revision}),(e:any)=>e.code===code,code);assert.deepEqual(await raw(id),before,'rejected publication has zero durable effects');};
 try{
  await shared.prepare();let state=(await shared.load()).state;
  for(const id of ['fixture','backup-fixture'])state=(await shared.command({revision:state.revision,action:'credential-save',payload:{id,name:id,subjectIds:[config.operatorId],resourceIds:['ai'],secret:'generated-'+id}})).state;
  const good=await create();await repo.publish(good.id,{revision:0});
  await t.test('missing model and missing exact published version reject before writes',async()=>{
   for(const [resourceId,version,code] of [[randomUUID(),1,'NOT_FOUND'],[good.id,42,'MODEL_VERSION_NOT_FOUND']] as const){const p=await create({allowBackup:true,backup:{resourceId,version}});await reject(p.id,0,code);}
  });
  await t.test('self, chained, wrong kind, disabled and unavailable credential backups reject',async()=>{
   const self=await create();await repo.save(self.id,{revision:0,name:self.name,config:{...execution,allowBackup:true,backup:{resourceId:self.id.toUpperCase(),version:1}}});await reject(self.id,1,'MODEL_BACKUP_CYCLE');
   const chained=await create({allowBackup:true,backup:{resourceId:good.id,version:1}});await repo.publish(chained.id,{revision:0});const primary=await create({allowBackup:true,backup:{resourceId:chained.id,version:1}});await reject(primary.id,0,'MODEL_BACKUP_CHAIN');
   const method=await repo.create({kind:'method',key:'method',name:'Method',config:{description:'Fixture method',goal:'goal',situations:['fixture'],assumptions:['fixture']}});const wrong=await create({allowBackup:true,backup:{resourceId:method.id,version:1}});await reject(wrong.id,0,'NOT_FOUND');
   const disabled=await create();await repo.publish(disabled.id,{revision:0});await repo.setStatus(disabled.id,{revision:1,status:'disabled'});const inactive=await create({allowBackup:true,backup:{resourceId:disabled.id,version:1}});await reject(inactive.id,0,'RESOURCE_DISABLED');
   const credential=await create({credentialRef:'backup-fixture'});await repo.publish(credential.id,{revision:0});state=(await shared.command({revision:state.revision,action:'credential-revoke',payload:{id:'backup-fixture'}})).state;const revoked=await create({allowBackup:true,backup:{resourceId:credential.id,version:1}});await reject(revoked.id,0,'CREDENTIAL_UNAVAILABLE');
   const legacy=await repo.create({kind:'model',key:'legacy',name:'Legacy',config:{...draft,credentialRef:'fixture'}});await repo.publish(legacy.id,{revision:0});const unconfigured=await create({allowBackup:true,backup:{resourceId:legacy.id,version:1}});await reject(unconfigured.id,0,'MODEL_EXECUTION_NOT_CONFIGURED');assert.equal((await repo.versions(legacy.id)).versions.length,1);
  });
  await t.test('publication does not invert model locks with an admitted runtime primary then backup read',async()=>{
   const {ModelCallRepository}=await import('../src/ai/model-call-repository.ts'),{sql}=await import('drizzle-orm');
   const pair=[await create(),await create()].sort((a,b)=>a.id.localeCompare(b.id)),low=pair[0]!,high=pair[1]!;
   await repo.publish(low.id,{revision:0});await repo.publish(high.id,{revision:0});
   await repo.save(low.id,{revision:1,name:low.name,config:{...execution,allowBackup:true,backup:{resourceId:high.id,version:1}}});
   await repo.save(high.id,{revision:1,name:high.name,config:{...execution,allowBackup:true,backup:{resourceId:low.id,version:1}}});
   let publisherPid=0,finished=false,entered=()=>{},release=()=>{};
   class ObservedPublisher extends AiRepository {protected override transaction<T>(action:any,run:(tx:any,state:any)=>Promise<T>):Promise<T>{return super.transaction(action,async(tx,state)=>{publisherPid=Number((await tx.execute(sql`select pg_backend_pid() as pid`))[0]!.pid);return run(tx,state);});}}
   const publisher=new ObservedPublisher(config),runtime=new ModelCallRepository(config),original=(runtime as any).snapshot;
   const ready=new Promise<void>(r=>{entered=r;}),barrier=new Promise<void>(r=>{release=r;});
   t.mock.method(runtime as any,'snapshot',async function(this:any,...args:any[]){const value=await original.apply(this,args);entered();await barrier;return value;});
   const running=runtime.createCall(high.id,'check',{idempotencyKey:randomUUID(),selection:{kind:'draft',revision:2}},randomUUID()).then(value=>({value}),error=>({error}));let publishing:Promise<any>|undefined;
   try{await ready;publishing=publisher.publish(low.id,{revision:2}).then(value=>({value}),error=>({error})).finally(()=>{finished=true;});
    let blocked=false;for(let i=0;i<200&&!finished&&!blocked;i++){if(publisherPid)blocked=Number((await admin`select cardinality(pg_blocking_pids(${publisherPid})) as count`)[0]!.count)>0;if(!finished&&!blocked)await new Promise(r=>setTimeout(r,5));}
    assert.ok(finished||blocked,'publisher has reached the contested model locks');release();
    const outcomes=await Promise.all([running,publishing]);for(const outcome of outcomes)assert.ok(!('error' in outcome),'runtime and publication must both commit without a deadlock victim');
   }finally{release();await Promise.allSettled([running,...(publishing?[publishing]:[])]);await Promise.all([publisher.close(),runtime.close()]);}
  });
  await t.test('two new drafts may refer to each others older non-backup versions without deadlock',async()=>{
   const a=await create(),b=await create();await repo.publish(a.id,{revision:0});await repo.publish(b.id,{revision:0});
   await repo.save(a.id,{revision:1,name:a.name,config:{...execution,allowBackup:true,backup:{resourceId:b.id,version:1}}});await repo.save(b.id,{revision:1,name:b.name,config:{...execution,allowBackup:true,backup:{resourceId:a.id,version:1}}});
   const result=await Promise.all([repo.publish(a.id,{revision:2}),repo.publish(b.id,{revision:2})]);assert.deepEqual(result.map(r=>r.publishedVersion),[2,2]);
  });
 }finally{await Promise.all([shared.close(),repo.close()]);try{await admin.begin(async tx=>{for(const table of ['model_calls','versions','changes','resources'])await tx`delete from ${tx('metaontoos_ai.'+table)} where workspace_id=${config.workspaceId}`;for(const table of ['secrets','history'])await tx`delete from ${tx('metaontoos_shared.'+table)} where workspace_id=${config.workspaceId}`;await tx`delete from metaontoos_shared.workspaces where id=${config.workspaceId}`;});}finally{await admin.end();}}
});
