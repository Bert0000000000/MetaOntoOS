import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createEmployeeTeamAdapter} from '../host/employee-team/adapter.mjs';

let runtime;
try{
 const require=createRequire(new URL('../.local/package.json',import.meta.url));
 const load=name=>import(pathToFileURL(require.resolve('@deepseek-ai/'+name)).href);
 const names=['cordis','dsh-scope','dsh-agent','dsh-session','dsh-system-prompt','dsh-tools','dsh-llm','dsh-session-projection','dsh-agent-loop','dsh-subagent','dsh-tool-executor-native','dsh-working-directory','dsh-session-persistence-jsonl','dsh-agent-team','dsh-fs-local','dsh-skill'];
 const modules=await Promise.all(names.map(load)),byName=Object.fromEntries(names.map((name,index)=>[name,modules[index]]));
 runtime=Object.assign({},...modules,{JsonlSessionPersistence:byName['dsh-session-persistence-jsonl'].default??byName['dsh-session-persistence-jsonl'],LocalFs:byName['dsh-fs-local'].default,SkillRegistry:byName['dsh-skill'].SkillRegistry,NativeToolExecutorPlugin:byName['dsh-tool-executor-native']});
}catch(error){if(error.code!=='MODULE_NOT_FOUND')throw error;}

const employeeId='11111111-1111-4111-8111-111111111111';
const publishedAt='2026-10-17T00:00:00.000Z';
const config={description:'核对来源材料。',role:'资料分析员',responsibilities:['核对资料并标注出处'],instructions:'保留原文出处，区分事实与推断。',useCases:['来源核对'],boundaries:['不执行外部写入'],inputRequirements:'资料与问题',outputRequirements:'结论与来源',provider:{mode:'initiator-default'},skills:[{id:'source-review',name:'资料核对',description:'核对来源',content:'返回原文出处并区分推断。'}],allowedTools:['read']};
const version={employeeId,version:1,name:'资料分析员',config,publishedAt};
const json=value=>new Response(JSON.stringify(value),{status:200,headers:{'Content-Type':'application/json'}});

test('real dsh Team spawn applies employee profile, skills and tool scope',{skip:!runtime?'Requires the installed official runtime':false},async t=>{
 const directory=await mkdtemp(join(tmpdir(),'metaontoos-employee-team-')),ctx=new runtime.Context();
 t.after(async()=>{await ctx.fiber.dispose();await rm(directory,{recursive:true,force:true});});
 for(const plugin of [runtime.AgentRegistry,runtime.SessionStore,runtime.LlmRuntime,runtime.SystemPrompt,runtime.ToolRuntime,runtime.SessionProjectionRegistry,runtime.SkillRegistry,runtime.LocalFs,runtime.WorkingDirectoryService,runtime.SubagentRuntime,runtime.NativeToolExecutorPlugin])await ctx.plugin(plugin);
 ctx.llm.registerAdapter(['fixture'],new (class extends runtime.LlmAdapter{async *stream(){yield {type:'finish',reason:'stop'};}})());
 await ctx.plugin(runtime.JsonlSessionPersistence,{root:directory});
 await ctx.plugin(runtime.AgentLoop);
 await ctx.plugin(runtime.TeamService);
 for(const name of ['read','write','send_message'])await ctx.plugin({inject:['tools'],apply:scope=>scope.tools.register(runtime.defineTool({name,description:name,parameters:{},output:{schema:{type:'string'},render:(_args,value)=>[{type:'text',text:value}]},async execute(){return name;}}))});
 const adapter=createEmployeeTeamAdapter({
  fetch:async(url,init)=>{
   if(url.endsWith('/runs/events')){const body=JSON.parse(init.body);return json({accepted:body.events.length,duplicates:0,latestSeq:body.events.at(-1)?.seq??0});}
   return url.endsWith('/employees')?json({employees:[{id:employeeId,key:'analyst',name:version.name,role:config.role,description:config.description,publishedVersion:1,publishedAt}]}):json(version);
  },
  origin:'http://broker.test',capability:'A'.repeat(43),agentTeams:ctx.agentTeams,subagents:ctx.subagents,defineTool:runtime.defineTool,scopeParentOf:runtime.scopeParentOf,
 });
 let child,prompt,skills,skillBody,writeTool,readTool,sendTool;
 ctx.on('agent/created',async({agent})=>{
  await adapter.applyMember(agent);
  if(!adapter.bindings.has(agent.id))return;
  child=agent;prompt=await ctx.systemPrompt.assemble({scope:agent});skills=await ctx.skills.list({scope:agent});skillBody=await ctx.skills.get('source-review',{scope:agent});
  writeTool=ctx.tools.get('write',agent);readTool=ctx.tools.get('read',agent);sendTool=ctx.tools.get('send_message',agent);
 });
 const leadHandle=await ctx.agents.create({sessionId:'employee-team-lead',agentOptions:{provider:'fixture',model:'fixture'}}),lead=leadHandle.agent;
 adapter.installLead(lead);
 const batch=await ctx.tools.execute({calls:[{id:'employee-spawn-1',name:'metaontoos_spawn_employee',arguments:JSON.stringify({employeeId,version:1,name:'source-reviewer',description:'核对来源',task:'核对这两份材料'})}],agent:lead,signal:new AbortController().signal});
 const result=batch.results[0]?.result;
 assert.equal(result?.isError,false,JSON.stringify(result));
 assert.ok(child,'native Team must create the employee child Agent');
 assert.ok(prompt.sections.some(section=>section.name==='employee:profile'&&section.text.includes('保留原文出处')));
 assert.ok(skills.some(skill=>skill.name==='source-review'));
 assert.equal(skillBody?.content,'返回原文出处并区分推断。');
 assert.equal(writeTool,undefined);
 assert.ok(readTool);
 assert.ok(sendTool);
 adapter.dispose();
});
