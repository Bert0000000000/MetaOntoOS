import {createHash,randomUUID} from 'node:crypto';
import {createEmployeeConfigClient,createRunEventClient} from './config-client.mjs';
import {visibleToolNames} from '../tool-inventory.mjs';

/** Team coordination tools every employee member needs regardless of business tools. */
export const TEAM_PROTOCOL_TOOLS=Object.freeze(['list_agents','send_message','interrupt_agent','wait_agent','team_task_create','team_task_get','team_task_list','team_task_update']);
const MEMBER_NAME=/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
/** Capabilities an employee may declare that the skills plugin backs instead of the tool catalog. */
const HELPER_CAPABILITIES=Object.freeze(['skill']);
const providerText='metaontoos-employee';

const text=(value,max,min=1)=>typeof value==='string'&&value.trim().length>=min&&value.length<=max&&!value.includes('\0');
const fail=(message,code='EMPLOYEE_TEAM_INVALID')=>{throw Object.assign(new Error(message),{code});};

export function employeeProfileText(employee){
 const config=employee.config;
 return [
  `你是 HuntianOS 数字员工「${employee.name}」（${employee.employeeId}@v${employee.version}）。`,
  `角色：${config.role}`,
  `职责：\n${config.responsibilities.filter(Boolean).map(value=>`- ${value}`).join('\n')}`,
  config.instructions,
  config.boundaries.length?`能力边界：\n${config.boundaries.map(value=>`- ${value}`).join('\n')}`:'',
  `输入要求：${config.inputRequirements||'按任务给定输入执行。'}`,
  `输出要求：${config.outputRequirements||'给出结论、证据与未决问题。'}`,
  '必须遵守：只使用当前工具目录中实际可用的工具；未核实的结论标为推断或未知；完成后用 send_message 向 lead 汇报，并在共享任务板上更新实际状态。',
 ].filter(Boolean).join('\n\n');
}

export function employeeMemberPrompt(employee,task){
 return [
  {type:'text',text:`<system-reminder>\n你是 HuntianOS 数字员工「${employee.name}」，员工版本 ${employee.employeeId}@v${employee.version}。\nTeam Lead 是 "lead"。用 list_agents 查看成员，用 send_message({target:"lead",message:"..."}) 汇报；用 team_task_* 更新共享任务。\n你的角色、职责、技能和工具范围由该发布版本固定，不要声称使用了目录外能力。\n</system-reminder>\n`},
  {type:'text',text:task},
 ];
}

/**
 * Create one Team member. dsh 0.2.1 exposed `agentTeams.spawnTeammate`; dsh
 * 0.2.3 replaced it with the official subagent manager, whose
 * `startActivation` returns the child session id Team membership follows.
 */
function teammateSpawner(agentTeams,subagents){
 if(typeof agentTeams?.spawnTeammate==='function')return (lead,request)=>agentTeams.spawnTeammate(lead,request);
 if(typeof subagents?.startActivation!=='function')return null;
 return async(lead,request)=>{
  const activation=await subagents.startActivation({
   provider:request.provider,
   label:request.description,
   name:request.name,
   prompt:request.prompt,
   parent:lead,
   delivery:'parent',
   signal:request.signal,
  });
  const id=activation?.childId;
  if(typeof id!=='string'||!id)fail('原生 subagent 未返回成员身份。','EMPLOYEE_TEAM_MEMBER_UNCONFIRMED');
  return {member:{id,name:request.name}};
 };
}

/**
 * Adapter core for a Team Lead. The host owns the dsh runtime; this module only
 * translates published employee versions into native Team member behavior.
 */
export function createEmployeeTeamAdapter({fetch,origin,capability,agentTeams,subagents,defineTool,scopeParentOf,resolveRoute,now=()=>new Date().toISOString()}){
 const spawnTeammate=teammateSpawner(agentTeams,subagents);
 if(typeof fetch!=='function'||typeof origin!=='string'||typeof capability!=='string'||!spawnTeammate||typeof subagents?.registerProvider!=='function'||typeof defineTool!=='function'||typeof scopeParentOf!=='function')throw new TypeError('Employee Team adapter dependencies are invalid.');
 const client=createEmployeeConfigClient({fetch,origin,capability});
 let runClient=null,runClientError=null;
 try{runClient=createRunEventClient({fetch,origin,capability});}catch(error){runClientError=error;}
 const bindings=new Map(),providers=new Map(),leads=new Map();
 let disposed=false;
 const ensure=()=>{if(disposed)fail('数字员工团队适配器已停止。','EMPLOYEE_TEAM_DISPOSED');};
 const hostId=(process.env.HOSTNAME||'dsh-personal').slice(0,200);
 const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)?value:randomUUID();
 const sha256=value=>createHash('sha256').update(value).digest('hex');
 const contentText=content=>Array.isArray(content)?content.filter(block=>block?.type==='text'&&typeof block.text==='string').map(block=>block.text).join('\n'):typeof content==='string'?content:'';

 function ensureRun(state){
  if(!state)return Promise.resolve();
  if(state.runStarted)return state.runReady;
  if(!state.run.objective)state.run.objective='Team Lead 调度';
  state.runStarted=true;
  state.runReady=enqueue(state,'run.started',{objective:state.run.objective}).catch(error=>{state.runStarted=false;state.runSyncError=error instanceof Error?error.message:'运行台账同步失败。';throw error;});
  return state.runReady;
 }
 function enqueue(state,kind,payload){
  const task=state.runQueue.then(()=>emitRun(state,kind,payload));
  state.runQueue=task.catch(()=>{});
  return task;
 }
 function emitRun(state,kind,payload){
  if(!runClient)return Promise.reject(Object.assign(new Error('运行台账客户端未配置。'),{code:'EMPLOYEE_RUN_EVENTS_UNAVAILABLE'}));
  const seq=state.run.latestEventSeq+1,at=now();
  const snapshot={...structuredClone(state.run),latestEventSeq:seq,updatedAt:at};
  return runClient.send([{eventId:randomUUID(),runId:state.run.id,seq,kind,at,payload,snapshot}]).then(result=>{state.run.latestEventSeq=seq;state.run.updatedAt=at;return result;});
 }
 function upsertMember(run,member){const index=run.members.findIndex(item=>item.memberId===member.memberId);if(index>=0)run.members[index]=member;else if(run.members.length<20)run.members.push(member);}
 function upsertTask(run,task){const index=run.tasks.findIndex(item=>item.taskId===task.taskId);if(index>=0)run.tasks[index]=task;else if(run.tasks.length<200)run.tasks.push(task);}

 async function listEmployees(signal){ensure();return client.list(signal);}

 async function spawnEmployee(lead,input,signal){
  ensure();
  if(!lead||typeof lead.id!=='string')fail('只有 Team Lead 可以创建数字员工成员。');
  if(!input||typeof input!=='object'||Array.isArray(input))fail('数字员工成员参数无效。');
  const {employeeId,version,name,description,task}=input;
  if(typeof employeeId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(employeeId))fail('员工 ID 无效。');
  if(!Number.isSafeInteger(version)||version<1)fail('员工版本无效。');
  if(!text(name,64)||!MEMBER_NAME.test(name))fail('成员名称必须是 lower-kebab-case。');
  if(!text(description,200)||!text(task,64*1024))fail('成员描述或任务超出范围。');
  const state=leads.get(lead);let runReady=false,runSyncError;
  if(state){try{await ensureRun(state);runReady=true;}catch(error){runSyncError=error instanceof Error?error.message:'运行台账同步失败。';}}
  const employee=await client.version(employeeId,version,signal);ensure();
  const providerName=providerText+':'+randomUUID();
  let binding;
  const provider={
   name:providerName,
   capabilities:{agentOptions:false,outputSchema:false,depthLimit:false,toolFilter:false,persona:false},
   inheritsParentContext:false,
   async prepareContinuable({sessionId,signal:prepareSignal}){
    ensure();prepareSignal?.throwIfAborted?.();
    binding={sessionId,employee,leadId:lead.id,provider:providerName,disposers:[],applied:false};
    bindings.set(sessionId,binding);
    return {};
   },
  };
  const disposeProvider=subagents.registerProvider(provider);
  providers.set(providerName,{employee,dispose:disposeProvider});
  try{
   const result=await spawnTeammate(lead,{name,description,prompt:employeeMemberPrompt(employee,task),context:'fresh',provider:providerName,signal});
   const member=result?.member;
   if(!member||typeof member.id!=='string')fail('原生 Team 未返回成员身份。','EMPLOYEE_TEAM_MEMBER_UNCONFIRMED');
    if(!binding){binding={sessionId:member.id,employee,leadId:lead.id,provider:providerName,disposers:[],applied:false};bindings.set(member.id,binding);}
   if(state&&runReady){
    const memberRecord={memberId:member.id,name:member.name,employeeId:employee.employeeId,employeeVersion:employee.version,role:employee.config.role,status:'running',skills:employee.config.skills.map(skill=>({id:skill.id,name:skill.name})),allowedTools:employee.config.allowedTools,...(employee.config.provider.mode==='named'?{model:`${employee.config.provider.providerId}/${employee.config.provider.modelId}`}:{})};
    upsertMember(state.run,memberRecord);
    try{await enqueue(state,'member.spawned',{memberId:member.id,employeeId:employee.employeeId,employeeVersion:employee.version,name:member.name,role:employee.config.role});}
    catch(error){runSyncError=error instanceof Error?error.message:'运行台账同步失败。';}
   }
   return {member,employee,provider:providerName,...(state?{runId:state.run.id}:{}),runSyncError};
  }catch(error){
   if(binding)bindings.delete(binding.sessionId);
   providers.delete(providerName);disposeProvider();
   throw error;
  }
 }

 function installLead(lead){
  ensure();if(!lead||typeof lead.ctx?.tools?.register!=='function')fail('Team Lead 上下文不可用。');
  if(leads.has(lead))return leads.get(lead);
  const disposers=[
   lead.ctx.tools.register(defineTool({
    name:'metaontoos_list_employees',
    description:'List published HuntianOS digital employees. Use the returned id and version with metaontoos_spawn_employee.',
    parameters:{query:{type:'string'}},
    output:{schema:{type:'string'},render:(_args,value)=>[{type:'text',text:value}]},
    async execute(args,exec){
     const list=await listEmployees(exec.signal),query=typeof args.query==='string'?args.query.trim().toLowerCase():'';
     const rows=list.employees.filter(row=>!query||[row.id,row.key,row.name,row.role,row.description].some(value=>value.toLowerCase().includes(query)));
     return JSON.stringify(rows);
    },
   })),
   lead.ctx.tools.register(defineTool({
    name:'metaontoos_spawn_employee',
    description:'Create one native dsh Team member from an immutable published HuntianOS employee version.',
    parameters:{
     employeeId:{type:'string',required:true},
     version:{type:'number',required:true},
     name:{type:'string',required:true},
     description:{type:'string',required:true},
     task:{type:'string',required:true},
    },
    output:{schema:{type:'string'},render:(_args,value)=>[{type:'text',text:value}]},
    async execute(args,exec){
     const result=await spawnEmployee(exec.agent,args,exec.signal);
     return JSON.stringify({
      member:{id:result.member.id,name:result.member.name},
      employee:{id:result.employee.employeeId,version:result.employee.version,name:result.employee.name,role:result.employee.config.role},
      skills:result.employee.config.skills.map(skill=>({id:skill.id,name:skill.name})),
      allowedTools:result.employee.config.allowedTools,
      providerMode:result.employee.config.provider.mode,
      ...(result.runId?{runId:result.runId}:{}),
      runRecorded:!result.runSyncError,
      ...(result.runSyncError?{runSyncError:result.runSyncError}:{}),
      appliedAt:now(),
     });
    },
   })),
  ];
  disposers.push(lead.ctx.tools.guard(exec=>{
   if(exec.agent===lead&&exec.name==='spawn_teammate')return 'MetaOntoOS Team Lead must use metaontoos_spawn_employee to load a published employee version.';
  }));
  const run={id:uuid(lead.id),objective:'',status:'running',startedAt:now(),updatedAt:now(),hostId,sessionId:lead.id,teamId:lead.id,source:'dsh',members:[],tasks:[],artifacts:[],latestEventSeq:0};
  const state={disposers,run,runStarted:false,runReady:null,runQueue:Promise.resolve(),runSyncError:runClientError instanceof Error?runClientError.message:undefined};
  disposers.push(lead.ctx.on('session/event',(session,event)=>{
   if(String(session?.id)!==String(lead.id)||state.run.objective||event?.type!=='user/message')return;
   const objective=contentText(event.content).trim();
   if(!objective)return;
   state.run.objective=objective.slice(0,4000);
   void ensureRun(state).catch(error=>{state.runSyncError=error instanceof Error?error.message:'运行台账同步失败。';});
  }));
  disposers.push(lead.ctx.on('tools/post-execute',async(exec,result,next)=>{
   const decision=await next();
   try{
    if(exec.agent===lead&&!result?.isError&&(exec.name==='team_task_create'||exec.name==='team_task_update')){
     const task=normalizeTeamTask(parseTeamTaskResult(result),exec.arguments);
     if(task){upsertTask(state.run,task);await enqueue(state,'task.upsert',{task});}
    }
   }catch(error){state.runSyncError=error instanceof Error?error.message:'运行台账同步失败。';}
   return decision;
  }));
  leads.set(lead,state);return state;
 }

 function parseTeamTaskResult(result){
  const content=Array.isArray(result?.content)?result.content:[],value=content.filter(block=>block?.type==='text'&&typeof block.text==='string').map(block=>block.text).join('');
  if(!value)return null;
  try{const parsed=JSON.parse(value);return parsed&&typeof parsed==='object'?(parsed.task??parsed):null;}catch{return null;}
 }
 function normalizeTeamTask(value,fallback){
  if(!value||typeof value!=='object'||typeof value.id!=='string'||!value.id)return null;
  const status=['pending','in_progress','completed','deleted'].includes(value.status)?value.status:'pending';
  const blocked=Array.isArray(value.blockedBy)?value.blockedBy:Array.isArray(fallback?.blocked_by)?fallback.blocked_by:[];
  const writeScopes=Array.isArray(value.writeScopes)?value.writeScopes.filter(item=>typeof item==='string').slice(0,50):Array.isArray(fallback?.write_scopes)?fallback.write_scopes.filter(item=>typeof item==='string').slice(0,50):undefined;
  return {
   taskId:value.id,
   subject:typeof value.subject==='string'?value.subject.slice(0,200):String(fallback?.subject??'').slice(0,200),
   description:typeof value.description==='string'?value.description.slice(0,4000):String(fallback?.description??'').slice(0,4000),
   status,
   ...(typeof value.ownerName==='string'&&value.ownerName?{owner:value.ownerName.slice(0,200)}:typeof value.owner==='string'&&value.owner?{owner:value.owner.slice(0,200)}:{}),
   blockedBy:blocked.filter(item=>typeof item==='string').slice(0,50),
   revision:Number.isSafeInteger(value.revision)&&value.revision>=0?value.revision:0,
   ...(writeScopes?{writeScopes}:{}),
   updatedAt:now(),
  };
 }

 function observeSubagent(info){
  if(!info||typeof info.id!=='string')return;
  for(const state of leads.values()){
   const member=state.run.members.find(item=>item.memberId===info.id);if(!member)continue;
   const status=info.stopReason==='completed'?'completed':info.stopReason==='aborted'?'inactive':'failed';
   member.status=status;
   if(status==='failed')member.error=String(info.stopReason??'failed');
   else delete member.error;
   void enqueue(state,'member.status',{memberId:info.id,status,...(status==='failed'?{error:member.error}:{})}).catch(error=>{state.runSyncError=error instanceof Error?error.message:'运行台账同步失败。';});
   const text=contentText(info.lastAssistantMessage).trim();
   if(!text)continue;
   const artifact={id:randomUUID(),kind:'text',name:`${member.name} 输出`,sha256:sha256(text),content:text.slice(0,64*1024),at:now()};
   if(state.run.artifacts.some(item=>item.sha256===artifact.sha256))continue;
   if(state.run.artifacts.length<50)state.run.artifacts.push(artifact);
   void enqueue(state,'artifact.added',{artifactId:artifact.id,name:artifact.name,sha256:artifact.sha256,at:artifact.at}).catch(error=>{state.runSyncError=error instanceof Error?error.message:'运行台账同步失败。';});
  }
 }

 function finishLead(agent){
  const state=leads.get(agent);if(!state||!state.runStarted)return;
  const completed=state.run.members.length>0&&state.run.members.every(member=>member.status==='completed')&&state.run.tasks.length>0&&state.run.tasks.every(task=>task.status==='completed'||task.status==='deleted');
  state.run.status=completed?'completed':'unknown';
  state.run.endedAt=now();
  if(!completed)state.run.error='Lead 会话结束，未收到显式完成事件；请按任务板和成员状态核对。';
  void enqueue(state,'run.status',{status:state.run.status,...(state.run.error?{error:state.run.error}:{})}).catch(error=>{state.runSyncError=error instanceof Error?error.message:'运行台账同步失败。';});
 }

 async function applyMember(agent){
  const binding=bindings.get(agent?.id);if(!binding||binding.applied)return;
  binding.applied=true;
  try{
   const employee=binding.employee;
   const inherited=visibleToolNames(agent.ctx.tools,scopeParentOf(agent));
   const unknown=employee.config.allowedTools.filter(name=>!TEAM_PROTOCOL_TOOLS.includes(name)&&!HELPER_CAPABILITIES.includes(name)&&!inherited.includes(name));
   if(unknown.length)fail(`数字员工 ${employee.name} 声明的工具不可用：${unknown.join(', ')}`,'EMPLOYEE_TOOL_UNAVAILABLE');
   binding.disposers.push(agent.ctx.systemPrompt.section({name:'employee:profile',order:agent.ctx.systemPrompt.getSectionOrder('DEPLOYMENT_PERSONA_PREFIX'),text:employeeProfileText(employee)}));
   const skillFiber=agent.ctx.plugin({inject:['skills'],apply:scope=>{
    for(const skill of employee.config.skills)scope.skills.register({name:skill.id,description:skill.description,content:skill.content,source:'custom',provider:providerText,invocation:{modelInvocable:true,userInvocable:false}});
   }});
   await skillFiber;
   if(skillFiber.state!==2)fail('数字员工技能装载失败。','EMPLOYEE_SKILL_LOAD_FAILED');
   binding.disposers.push(()=>skillFiber.dispose());
   const allowed=new Set([...TEAM_PROTOCOL_TOOLS,...employee.config.allowedTools]);
   const deny=inherited.filter(name=>!allowed.has(name));
   if(deny.length)binding.disposers.push(agent.ctx.tools.restrict({deny}));
   binding.disposers.push(agent.ctx.tools.guard(exec=>{
    if(exec.agent!==agent||TEAM_PROTOCOL_TOOLS.includes(exec.name)||employee.config.allowedTools.includes(exec.name))return;
    return `EMPLOYEE_TOOL_DENIED: MetaOntoOS employee ${employee.name} does not allow ${exec.name}`;
   }));
   binding.disposers.push(agent.ctx.on('agent/request',async(payload,next)=>{
    const base=await next();return routeEmployee(employee,base,payload.signal);
   }));
  }catch(error){
   for(const dispose of binding.disposers.splice(0).reverse()){try{dispose();}catch{/* Preserve the original failure. */}}
   throw error;
  }
 }

 async function routeEmployee(employee,base,signal){
  if(employee.config.provider.mode==='initiator-default')return base;
  if(typeof resolveRoute!=='function')fail('数字员工指定的模型无法解析。','EMPLOYEE_ROUTE_UNRESOLVED');
  const route=await resolveRoute(employee.config.provider,signal);
  if(!route||typeof route.provider!=='string'||!route.provider||typeof route.model!=='string'||!route.model)fail('数字员工指定的模型不可用。','EMPLOYEE_ROUTE_UNAVAILABLE');
  return {...base,provider:route.provider,model:route.model};
 }

 function disposeMember(agent){
  const binding=bindings.get(agent?.id);if(!binding)return;
  bindings.delete(agent.id);
  for(const dispose of binding.disposers.splice(0).reverse()){try{dispose();}catch{/* Agent disposal continues. */}}
  const provider=providers.get(binding.provider);if(provider){providers.delete(binding.provider);try{provider.dispose();}catch{/* Provider disposal continues. */}}
 }

 function dispose(){
  if(disposed)return;disposed=true;
  for(const [agent,state] of leads)for(const dispose of state.disposers.splice(0).reverse()){try{dispose();}catch{/* Host shutdown continues. */}}
  leads.clear();
  for(const [sessionId] of bindings){const agent={id:sessionId};disposeMember(agent);}
  for(const provider of providers.values()){try{provider.dispose();}catch{/* Host shutdown continues. */}}
  providers.clear();bindings.clear();
 }

 return {listEmployees,spawnEmployee,installLead,applyMember,observeSubagent,finishLead,disposeMember,dispose,bindings,providers,leads};
}
