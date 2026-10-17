import test from 'node:test';
import assert from 'node:assert/strict';
import {createEmployeeConfigClient,createRunEventClient,parseEmployeeConfig,parseRuntimeEmployeeList,parseRuntimeEmployeeVersion} from '../host/employee-team/config-client.mjs';

const employeeId='11111111-1111-4111-8111-111111111111';
const publishedAt='2026-10-17T00:00:00.000Z';
const config={description:'从来源材料提取证据并交付分析记录。',role:'资料分析员',responsibilities:['核对资料并标注出处'],instructions:'保留原文出处。',useCases:['来源核对'],boundaries:['不执行外部写入'],inputRequirements:'资料和问题',outputRequirements:'结论及来源',provider:{mode:'initiator-default'},skills:[{id:'source-review',name:'资料核对',description:'核对来源',content:'返回原文出处并区分推断。'}],allowedTools:['skill']};
const summary={id:employeeId,key:'analyst',name:'资料分析员',role:'资料分析员',description:config.description,publishedVersion:1,publishedAt};
const version={employeeId,version:1,name:'资料分析员',config,publishedAt};
const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});

test('runtime employee client reads only the two exact account-bound paths',async()=>{
 const calls=[];
 const fetch=async(url,init)=>{calls.push({url,headers:init.headers,method:init.method??'GET'});return response(url.endsWith('/employees')?{employees:[summary]}:version);};
 const client=createEmployeeConfigClient({fetch,origin:'http://broker.test',capability:'A'.repeat(43)});
 const list=await client.list();
 assert.deepEqual(list,{employees:[summary]});
 assert.equal(Object.isFrozen(list),true);
 assert.equal(Object.isFrozen(list.employees[0]),true);
 const fixed=await client.version(employeeId,1);
 assert.deepEqual(fixed,version);
 assert.equal(Object.isFrozen(fixed.config),true);
 assert.deepEqual(calls.map(call=>call.url),['http://broker.test/api/ai/employees',`http://broker.test/api/ai/employees/${employeeId}/versions/1`]);
 assert.ok(calls.every(call=>call.method==='GET'&&call.headers.Authorization==='Bearer '+'A'.repeat(43)&&call.headers.Accept==='application/json'));
});

test('runtime employee client rejects malformed, duplicate, oversized and extra-field DTOs',async()=>{
 const fetch=async()=>response({employees:[summary,{...summary,id:'22222222-2222-4222-8222-222222222222'}]});
 const client=createEmployeeConfigClient({fetch,origin:'http://broker.test',capability:'A'.repeat(43)});
 await assert.rejects(client.list(),error=>error.code==='EMPLOYEE_RUNTIME_INVALID');
 assert.equal(parseRuntimeEmployeeList({employees:[summary,summary]}),null,'duplicate employee id');
 assert.equal(parseRuntimeEmployeeList({employees:[{...summary,extra:true}]}),null,'extra summary key');
 assert.equal(parseRuntimeEmployeeList({employees:Array.from({length:101},(_,index)=>({...summary,id:`${String(index).padStart(8,'0')}-1111-4111-8111-111111111111`,key:'analyst-'+index}))}),null,'directory bound');
 assert.equal(parseRuntimeEmployeeVersion({...version,extra:true}),null,'extra version key');
 assert.equal(parseEmployeeConfig({...config,extra:true}),null,'extra config key');
 assert.equal(parseEmployeeConfig({...config,skills:[{...config.skills[0],id:'Not_Kebab'}]}),null,'skill id');
 assert.equal(parseEmployeeConfig({...config,skills:[config.skills[0],config.skills[0]]}),null,'duplicate skill');
 assert.equal(parseEmployeeConfig({...config,provider:{mode:'named',providerId:'https://secret',modelId:'m'}}),null,'provider metadata');
 assert.equal(parseEmployeeConfig({...config,role:'汉'.repeat(101)}),null,'role bound');
});

test('runtime employee client keeps HTTP failures stable and does not echo response bodies',async()=>{
 for(const [status,code] of [[401,'EMPLOYEE_RUNTIME_UNAUTHORIZED'],[403,'EMPLOYEE_RUNTIME_FORBIDDEN'],[404,'EMPLOYEE_RUNTIME_NOT_FOUND'],[409,'EMPLOYEE_RUNTIME_DISABLED']]){
  const client=createEmployeeConfigClient({fetch:async()=>new Response('private provider detail',{status,headers:{'Content-Type':'application/json'}}),origin:'http://broker.test',capability:'A'.repeat(43)});
  await assert.rejects(client.list(),error=>error.code===code&&error.status===status&&!error.message.includes('private provider detail'));
 }
 const invalid=createEmployeeConfigClient({fetch:async()=>new Response('<html>not json</html>',{status:200,headers:{'Content-Type':'text/html'}}),origin:'http://broker.test',capability:'A'.repeat(43)});
 await assert.rejects(invalid.list(),error=>error.code==='EMPLOYEE_RUNTIME_FAILED');
});

test('runtime employee client bounds response bytes and observes caller cancellation',async()=>{
 const oversized=createEmployeeConfigClient({fetch:async()=>new Response(' '.repeat(1024*1024+1),{status:200,headers:{'Content-Type':'application/json'}}),origin:'http://broker.test',capability:'A'.repeat(43)});
 await assert.rejects(oversized.list(),error=>error.code==='EMPLOYEE_RUNTIME_TOO_LARGE');
 const abort=new AbortController();
 const pending=createEmployeeConfigClient({fetch:async(_url,init)=>new Promise((_resolve,reject)=>init.signal.addEventListener('abort',()=>reject(new DOMException('aborted','AbortError')),{once:true})),origin:'http://broker.test',capability:'A'.repeat(43)});
 const request=pending.list(abort.signal);abort.abort();await assert.rejects(request,error=>error.code==='EMPLOYEE_RUNTIME_ABORTED');
});

test('run event client posts one bounded account-bound batch and keeps failures stable',async()=>{
 let captured;
 const fetch=async(url,init)=>{captured={url,init};return response({accepted:1,duplicates:0,latestSeq:1});};
 const client=createRunEventClient({fetch,origin:'http://broker.test',capability:'A'.repeat(43)});
 const events=[{eventId:'11111111-1111-4111-8111-111111111111',runId:'22222222-2222-4222-8222-222222222222',seq:1}];
 assert.deepEqual(await client.send(events),{accepted:1,duplicates:0,latestSeq:1});
 assert.equal(captured.url,'http://broker.test/api/ai/runs/events');assert.equal(captured.init.method,'POST');assert.equal(captured.init.headers.Authorization,'Bearer '+'A'.repeat(43));assert.deepEqual(JSON.parse(captured.init.body),{events});
 for(const [status,code] of [[403,'EMPLOYEE_RUN_EVENTS_FORBIDDEN'],[409,'EMPLOYEE_RUN_EVENTS_CONFLICT'],[413,'EMPLOYEE_RUN_EVENTS_TOO_LARGE']]){
  const failed=createRunEventClient({fetch:async()=>new Response('private detail',{status,headers:{'Content-Type':'application/json'}}),origin:'http://broker.test',capability:'A'.repeat(43)});
  await assert.rejects(failed.send(events),error=>error.code===code&&!error.message.includes('private detail'));
 }
 const oversized=createRunEventClient({fetch:async()=>response({accepted:1,duplicates:0,latestSeq:1}),origin:'http://broker.test',capability:'A'.repeat(43)});
 await assert.rejects(oversized.send([{blob:'x'.repeat(600*1024)}]),error=>error.code==='EMPLOYEE_RUN_EVENTS_TOO_LARGE');
 const invalid=createRunEventClient({fetch:async()=>new Response('not-json',{status:200,headers:{'Content-Type':'application/json'}}),origin:'http://broker.test',capability:'A'.repeat(43)});
 await assert.rejects(invalid.send(events),error=>error.code==='EMPLOYEE_RUN_EVENTS_INVALID');
});
