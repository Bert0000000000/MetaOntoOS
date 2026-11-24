import test from 'node:test';
import assert from 'node:assert/strict';
import {createEmployeeTeamAdapter,employeeMemberPrompt,employeeProfileText,TEAM_PROTOCOL_TOOLS} from '../host/employee-team/adapter.mjs';

const employeeId='11111111-1111-4111-8111-111111111111';
const publishedAt='2026-10-17T00:00:00.000Z';
const employeeConfig={description:'核对来源材料。',role:'资料分析员',responsibilities:['核对资料并标注出处'],instructions:'保留原文出处，区分事实与推断。',useCases:['来源核对'],boundaries:['不执行外部写入'],inputRequirements:'资料与问题',outputRequirements:'结论与来源',provider:{mode:'initiator-default'},skills:[{id:'source-review',name:'资料核对',description:'核对来源',content:'返回原文出处并区分推断。'}],allowedTools:['read']};
const employeeVersion={employeeId,version:1,name:'资料分析员',config:employeeConfig,publishedAt};
const employeeSummary={id:employeeId,key:'analyst',name:'资料分析员',role:'资料分析员',description:employeeConfig.description,publishedVersion:1,publishedAt};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});

function fixture({version=employeeVersion,spawn,resolveRoute,teamApi='agentTeams'}={}){
 const tools=[],providers=[],spawns=[],runEvents=[],activations=[];
 const child={id:'child-1',ctx:{
  systemPrompt:{getSectionOrder:()=>0,section:section=>{child.section=section;return()=>{};}},
  skills:{register:skill=>{child.skill=skill;return()=>{};}},
  tools:{schemas:()=>[{name:'read'},{name:'write'},{name:'send_message'}],restrict:filter=>{child.restrict=filter;return()=>{};},guard:handler=>{child.guard=handler;return()=>{};}},
  on:(name,listener)=>{child.listener=listener;return()=>{};},
  plugin:definition=>{definition.apply({skills:{register:skill=>{child.skill=skill;return()=>{};}}});return Object.assign(Promise.resolve(),{state:2,dispose:()=>{}});},
 }};
 const lead={id:'lead-1',ctx:{on:(name,listener)=>{lead.listeners??={};lead.listeners[name]=listener;return()=>{};},tools:{register:definition=>{tools.push(definition);return()=>{};},guard:handler=>{lead.guard=handler;return()=>{};}}}};
 const fetchImpl=async(url,init)=>{
  if(url.endsWith('/runs/events')){const body=JSON.parse(init.body);runEvents.push(...body.events);return json({accepted:body.events.length,duplicates:0,latestSeq:body.events.at(-1)?.seq??0});}
  return url.endsWith('/employees')?json({employees:[employeeSummary]}):json(version);
 };
 const agentTeams=teamApi==='agentTeams'?{spawnTeammate:async(agent,request)=>{spawns.push({agent,request});if(spawn)return spawn(agent,request);return {member:{id:'child-1',name:request.name,provider:request.provider}};}}:{};
 const subagents={registerProvider:provider=>{providers.push(provider);return()=>{provider.disposed=true;};},...(teamApi==='subagents'?{startActivation:async spec=>{activations.push(spec);return {childId:'child-1',name:spec.name};}}:{})};
 const adapter=createEmployeeTeamAdapter({fetch:fetchImpl,origin:'http://broker.test',capability:'A'.repeat(43),agentTeams,subagents,defineTool:definition=>definition,scopeParentOf:()=> 'parent',resolveRoute,now:()=> '2026-10-17T01:00:00.000Z'});
 adapter.installLead(lead);
 return {adapter,lead,child,tools,providers,spawns,activations,runEvents};
}

test('listed employee is spawned through a bound native provider with an immutable version',async()=>{
 const f=fixture();
 const listTool=f.tools.find(tool=>tool.name==='metaontoos_list_employees'),spawnTool=f.tools.find(tool=>tool.name==='metaontoos_spawn_employee');
 assert.ok(listTool&&spawnTool);
 assert.match(f.lead.guard({agent:f.lead,name:'spawn_teammate'}),/metaontoos_spawn_employee/);assert.equal(f.lead.guard({agent:f.lead,name:'metaontoos_spawn_employee'}),undefined);
 assert.equal(await listTool.execute({query:'分析'},{agent:f.lead,signal:new AbortController().signal}),JSON.stringify([employeeSummary]));
 const receipt=JSON.parse(await spawnTool.execute({employeeId,version:1,name:'source-reviewer',description:'核对来源',task:'核对这两份材料'},{agent:f.lead,signal:new AbortController().signal}));
 assert.equal(receipt.member.id,'child-1');assert.equal(receipt.employee.id,employeeId);assert.equal(receipt.employee.version,1);assert.equal(receipt.providerMode,'initiator-default');
 assert.match(receipt.runId,/^[0-9a-f-]{36}$/i);assert.equal(receipt.runRecorded,true);
 assert.deepEqual(f.runEvents.map(event=>event.kind),['run.started','member.spawned']);
 assert.equal(f.runEvents[1].seq,2);assert.equal(f.runEvents[1].snapshot.members[0].employeeVersion,1);assert.equal(f.runEvents[1].snapshot.members[0].employeeId,employeeId);
 assert.equal(f.spawns.length,1);assert.equal(f.spawns[0].request.context,'fresh');assert.match(f.spawns[0].request.provider,/^metaontoos-employee:/);assert.match(JSON.stringify(f.spawns[0].request.prompt),/核对这两份材料/);assert.match(JSON.stringify(f.spawns[0].request.prompt),/资料分析员/);
 assert.equal(f.providers.length,1);assert.equal(f.providers[0].capabilities.persona,false);
 await f.providers[0].prepareContinuable({sessionId:'child-1',signal:new AbortController().signal});
 assert.equal(f.adapter.bindings.get('child-1').employee.version,1);
 await f.adapter.applyMember(f.child);
 assert.match(f.child.section.text,/保留原文出处/);assert.equal(f.child.skill.name,'source-review');assert.equal(f.child.skill.source,'custom');
 assert.deepEqual(f.child.restrict.deny,['write']);
 assert.equal(f.child.guard({agent:f.child,name:'read'}),undefined);assert.equal(f.child.guard({agent:f.child,name:'send_message'}),undefined);
 assert.match(f.child.guard({agent:f.child,name:'write'}),/^EMPLOYEE_TOOL_DENIED: .*does not allow write/);assert.match(f.child.guard({agent:f.child,name:'spawn_teammate'}),/does not allow spawn_teammate/);
 assert.deepEqual([...TEAM_PROTOCOL_TOOLS,'read'].sort(),['list_agents','read','send_message','interrupt_agent','wait_agent','team_task_create','team_task_get','team_task_list','team_task_update'].sort());
});

test('member profile and prompt preserve the published employee contract',async()=>{
 const profile=employeeProfileText(employeeVersion),prompt=employeeMemberPrompt(employeeVersion,'完成核对');
 assert.match(profile,/角色：资料分析员/);assert.match(profile,/不执行外部写入/);assert.match(profile,/只使用当前工具目录/);
 assert.equal(prompt[1].text,'完成核对');assert.match(prompt[0].text,/11111111-1111-4111-8111-111111111111@v1/);
});

test('initiator-default keeps the route; named route fails closed without a resolver and is replaced when resolved',async()=>{
 const base={provider:'lead-provider',model:'lead-model',temperature:0.2};
 const defaultFixture=fixture();const spawnDefault=defaultFixture.tools.find(tool=>tool.name==='metaontoos_spawn_employee');
 await spawnDefault.execute({employeeId,version:1,name:'reviewer',description:'核对',task:'核对'},{agent:defaultFixture.lead,signal:new AbortController().signal});
 await defaultFixture.providers[0].prepareContinuable({sessionId:'child-1'});await defaultFixture.adapter.applyMember(defaultFixture.child);
 assert.deepEqual(await defaultFixture.child.listener({agent:defaultFixture.child,signal:new AbortController().signal},async()=>base),base);

 const namedVersion={...employeeVersion,config:{...employeeConfig,provider:{mode:'named',providerId:'p',modelId:'m'}}};
 const unresolved=fixture({version:namedVersion});const spawnUnresolved=unresolved.tools.find(tool=>tool.name==='metaontoos_spawn_employee');
 await spawnUnresolved.execute({employeeId,version:1,name:'reviewer',description:'核对',task:'核对'},{agent:unresolved.lead,signal:new AbortController().signal});
 await unresolved.providers[0].prepareContinuable({sessionId:'child-1'});await unresolved.adapter.applyMember(unresolved.child);
 await assert.rejects(unresolved.child.listener({agent:unresolved.child,signal:new AbortController().signal},async()=>base),error=>error.code==='EMPLOYEE_ROUTE_UNRESOLVED');

 const resolved=fixture({version:namedVersion,resolveRoute:async()=>({provider:'owner-a',model:'model-a'})});const spawnResolved=resolved.tools.find(tool=>tool.name==='metaontoos_spawn_employee');
 await spawnResolved.execute({employeeId,version:1,name:'reviewer',description:'核对',task:'核对'},{agent:resolved.lead,signal:new AbortController().signal});
 await resolved.providers[0].prepareContinuable({sessionId:'child-1'});await resolved.adapter.applyMember(resolved.child);
 assert.deepEqual(await resolved.child.listener({agent:resolved.child,signal:new AbortController().signal},async()=>base),{...base,provider:'owner-a',model:'model-a'});
});

test('dsh 0.2.3 spawns the member through the official subagent manager',async()=>{
 const f=fixture({teamApi:'subagents'}),spawnTool=f.tools.find(tool=>tool.name==='metaontoos_spawn_employee');
 const signal=new AbortController().signal;
 const receipt=JSON.parse(await spawnTool.execute({employeeId,version:1,name:'source-reviewer',description:'核对来源',task:'核对这两份材料'},{agent:f.lead,signal}));
 assert.equal(receipt.member.id,'child-1');assert.equal(receipt.member.name,'source-reviewer');
 assert.equal(f.spawns.length,0);assert.equal(f.activations.length,1);
 const spec=f.activations[0];
 assert.equal(spec.parent,f.lead);assert.equal(spec.delivery,'parent');assert.equal(spec.label,'核对来源');assert.equal(spec.name,'source-reviewer');
 assert.equal(spec.signal,signal);assert.match(spec.provider,/^metaontoos-employee:/);
 assert.match(JSON.stringify(spec.prompt),/核对这两份材料/);assert.match(JSON.stringify(spec.prompt),/资料分析员/);
 assert.equal(f.providers.length,1);assert.equal(f.providers[0].capabilities.persona,false);
 await f.providers[0].prepareContinuable({sessionId:'child-1',signal});
 assert.equal(f.adapter.bindings.get('child-1').employee.version,1);
});

test('failed spawn disposes the provider and invalid names fail before registration',async()=>{
 const failed=fixture({spawn:async()=>{throw Object.assign(new Error('native rejected'),{code:'NATIVE_REJECTED'});}});
 const spawnFailed=failed.tools.find(tool=>tool.name==='metaontoos_spawn_employee');
 await assert.rejects(spawnFailed.execute({employeeId,version:1,name:'reviewer',description:'核对',task:'核对'},{agent:failed.lead,signal:new AbortController().signal}),error=>error.code==='NATIVE_REJECTED');
 assert.equal(failed.providers[0].disposed,true);assert.equal(failed.adapter.bindings.size,0);assert.equal(failed.adapter.providers.size,0);
 const invalid=fixture(),spawnInvalid=invalid.tools.find(tool=>tool.name==='metaontoos_spawn_employee');
 for(const input of [
  {employeeId,version:1,name:'Bad Name',description:'核对',task:'核对'},
  {employeeId,version:0,name:'reviewer',description:'核对',task:'核对'},
  {employeeId:'not-a-uuid',version:1,name:'reviewer',description:'核对',task:'核对'},
 ])await assert.rejects(spawnInvalid.execute(input,{agent:invalid.lead,signal:new AbortController().signal}),error=>error.code==='EMPLOYEE_TEAM_INVALID');
 assert.equal(invalid.providers.length,0);assert.equal(invalid.spawns.length,0);
});

test('declared tools the member scope cannot provide fail closed without a partial profile',async()=>{
 const unknownVersion={...employeeVersion,config:{...employeeConfig,allowedTools:['read','ghost_tool']}};
 const f=fixture({version:unknownVersion}),spawnTool=f.tools.find(tool=>tool.name==='metaontoos_spawn_employee');
 await spawnTool.execute({employeeId,version:1,name:'reviewer',description:'核对',task:'核对'},{agent:f.lead,signal:new AbortController().signal});
 await f.providers[0].prepareContinuable({sessionId:'child-1'});
 await assert.rejects(f.adapter.applyMember(f.child),error=>error.code==='EMPLOYEE_TOOL_UNAVAILABLE'&&/ghost_tool/.test(error.message));
 assert.equal(f.child.section,undefined);assert.equal(f.child.skill,undefined);assert.equal(f.child.restrict,undefined);assert.equal(f.child.guard,undefined);assert.equal(f.child.listener,undefined);
});

test('skills-plugin capabilities are exempt from catalog validation',async()=>{
 const helperVersion={...employeeVersion,config:{...employeeConfig,allowedTools:['skill']}};
 const f=fixture({version:helperVersion}),spawnTool=f.tools.find(tool=>tool.name==='metaontoos_spawn_employee');
 await spawnTool.execute({employeeId,version:1,name:'reviewer',description:'核对',task:'核对'},{agent:f.lead,signal:new AbortController().signal});
 await f.providers[0].prepareContinuable({sessionId:'child-1'});
 await f.adapter.applyMember(f.child);
 assert.deepEqual(f.child.restrict.deny,['read','write']);
 assert.equal(f.child.guard({agent:f.child,name:'skill'}),undefined);
});
