/** Only the published capability policy crosses the trusted service boundary. */
export const featureIds=Object.freeze(['plan','goal','subagents','agentTeams','mcp','webSearch','webFetch','fileEditing','shell','backgroundJobs','sessionLog']);
export const policyId='metaontoos-dsh-feature-policy';
const pkg=name=>'@deepseek-ai/dsh-'+name;
const direct=new Set(['tool-subagent','tool-subagent-control','tool-subagent-control/list-agents','workflow-ptc','tool-workflow'].map(pkg));
const shells=new Set(['tool-bash','tool-pwsh','tool-bash-persistent','tool-pwsh-persistent','tool-terminal'].map(pkg));
const backgroundShells=new Set(['tool-bash','tool-pwsh','tool-terminal'].map(pkg));
export function validatePublishedConfig(value) {
  if(!value||!Number.isSafeInteger(value.version)||value.version<1||!value.flags||typeof value.flags!=='object'||Array.isArray(value.flags)||Object.keys(value.flags).length!==featureIds.length||featureIds.some(id=>typeof value.flags[id]!=='boolean')||value.flags.subagents&&value.flags.agentTeams)throw new Error('Invalid published dsh policy.');
  return {version:value.version,flags:Object.fromEntries(featureIds.map(id=>[id,value.flags[id]]))};
}
export function flattenRows(rows) {return rows.flatMap(row=>[row,...row.group&&Array.isArray(row.config)?flattenRows(row.config):[]]);}
function capture(object,key) {return Object.hasOwn(object,key)?{present:true,value:structuredClone(object[key])}:{present:false};}
function restore(object,key,original) {if(original.present)object[key]=structuredClone(original.value);else delete object[key];}
/** Preserve native fields (including !!js OS selectors) across disable/enable and restart. */
export function transformPreset(current,published,policyModule) {
  const {version,flags}=validatePublishedConfig(published);
  if(!current||!Array.isArray(current.plugins))throw new Error('Preset has no addressable composition.');
  const next=structuredClone(current),old=next.plugins.find(row=>row.id===policyId);
  if(old&&old.name!==policyModule)throw new Error('Managed policy id conflicts with a native plugin.');
  const baseline=structuredClone(old?.config?.baseline??{});
  const rows=next.plugins.filter(row=>row.id!==policyId);
  const teamEligible=flattenRows(rows).some(row=>direct.has(row.name));
  function walk(items,path=[]) {
    return items.map((row,index)=>{
      const key=JSON.stringify([...path,row.id??index]);
      let disabledBy;
      if(row.name===pkg('plan-mode'))disabledBy='plan';
      else if([pkg('command-goal'),pkg('tool-goal')].includes(row.name))disabledBy='goal';
      else if(direct.has(row.name))disabledBy='subagents';
      else if(shells.has(row.name))disabledBy='shell';
      else if(row.name===pkg('tool-jobs')||row.name===pkg('tool-schedule'))disabledBy='backgroundJobs';
      if(disabledBy) {
        const saved=baseline[key]??={};saved.disabled??=capture(row,'disabled');
        if(flags[disabledBy])restore(row,'disabled',saved.disabled);else row.disabled=true;
      }
      const settings=[];
      if(row.name===pkg('tool-web'))settings.push(['search','webSearch'],['fetch','webFetch']);
      if(backgroundShells.has(row.name))settings.push(['enableRunInBackground','backgroundJobs']);
      if([pkg('tool-bash'),pkg('tool-pwsh')].includes(row.name))settings.push(['promoteOnTimeout','backgroundJobs']);
      if(settings.length) {
        const saved=baseline[key]??={};
        saved.hadConfig??=Object.hasOwn(row,'config');
        const config=row.config??={};
        for(const [field,flag] of settings) {
          saved[field]??=capture(config,field);
          if(flags[flag])restore(config,field,saved[field]);else config[field]=false;
        }
        if(!saved.hadConfig&&!Object.keys(config).length)delete row.config;
      }
      if(row.group&&Array.isArray(row.config))row.config=walk(row.config,[...path,row.id??index]);
      return row;
    });
  }
  // A persisted Team preset may load before the Host recreates its Team service.
  // Declare the conditional Loader dependency so it waits, rather than failing once.
  const inject=['loader','agents','tools','systemPrompt',...flags.agentTeams&&teamEligible?['agentTeams']:[]];
  next.plugins=[...walk(rows),{id:policyId,name:policyModule,inject,config:{version,flags,teamEligible,baseline}}];
  return next;
}
export function featureScopes(presets,{mcpConfigured=false}={}) {
  const has=(names)=>presets.filter(p=>flattenRows(p.plugins).some(row=>names.includes(row.name))).map(p=>p.id);
  const all=presets.map(p=>p.id);
  return [
    {id:'plan',availableIn:has([pkg('plan-mode')]),detail:'新会话的规划模式。'},
    {id:'goal',availableIn:has([pkg('tool-goal')]),detail:'新会话的目标工具；保留已有目标。'},
    {id:'subagents',availableIn:has([...direct]),detail:'新会话的直接委派，与团队工具互斥。'},
    {id:'agentTeams',availableIn:has([...direct]),detail:'新会话的官方 AgentTeam 工具；保留已有团队。'},
    {id:'mcp',availableIn:all,detail:mcpConfigured?'控制新会话 MCP 工具与资源准入；连接状态由各服务器决定。':'允许不代表已连接；当前实例未配置 MCP 服务器。'},
    {id:'webSearch',availableIn:has([pkg('tool-web')]),detail:'新会话的搜索能力；仍受预设与模型配置约束。'},
    {id:'webFetch',availableIn:has([pkg('tool-web')]),detail:'新会话的网页抓取能力。'},
    {id:'fileEditing',availableIn:has([pkg('tool-fs'),pkg('tool-str-replace-editor')]),detail:'禁用写入与编辑，保留文件读取；Shell 有独立开关。'},
    {id:'shell',availableIn:has([...shells]),detail:'新会话的命令工具，保留原操作系统选择。'},
    {id:'backgroundJobs',availableIn:has([pkg('tool-jobs'),...backgroundShells]),detail:'新会话的后台模式与任务工具；保留正在运行的任务。'},
    {id:'sessionLog',availableIn:all,detail:'官方模型后续请求的会话日志上传设置。'},
  ];
}
