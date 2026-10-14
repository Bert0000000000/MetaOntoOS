(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.SharedDsh=api;})(globalThis,function(){
  'use strict';
  const clone=x=>JSON.parse(JSON.stringify(x));
  // Verified against the locally installed 0.2.1-alpha.2 packages.
  // Product switches are a proposed control surface, not new native config fields.
  const catalog=[
    {id:'plan',name:'规划模式',group:'规划与协作',description:'提供先规划、再评审的工作模式。',packages:['dsh-plan-mode'],entryIds:['plan-mode'],default:true,impact:'关闭后不再提供新的规划入口；已有计划内容保留。'},
    {id:'goal',name:'Goal 持续目标',group:'规划与协作',description:'允许在同一会话内按目标额度持续推进任务。',packages:['dsh-goal','dsh-goal-round-driver','dsh-tool-goal'],entryIds:['goal','goal-round-driver','tool-goal','command-goal'],default:true,impact:'关闭影响新的自动续行；已有目标与结果保留，需在任务页面核对。'},
    {id:'subagents',name:'直接子 Agent 委派',group:'规划与协作',description:'提供直接创建、跟进子 Agent 的委派入口。',packages:['dsh-subagent','dsh-tool-subagent','dsh-tool-subagent-control'],entryIds:['tool-subagent','tool-subagent-fork','tool-subagent-control','tool-subagent-list-agents'],default:true,impact:'与 AgentTeam 专用团队入口互斥；已有执行状态需在所属任务页面核对。'},
    {id:'agentTeams',name:'AgentTeam 团队协作',group:'规划与协作',description:'使用团队成员、消息和任务依赖组织协作。',packages:['dsh-experimental-agent-team-profile','dsh-experimental-agent-team','dsh-experimental-tool-agent-team'],entryIds:['agent-team','tool-agent-team','ui-agent-team'],default:false,experimental:true,impact:'启用团队模式时替换直接子 Agent 委派入口；底层成员提供者另行适配。'},
    {id:'mcp',name:'MCP 服务与工具',group:'工具与访问',description:'允许引用 AI 中心登记的 MCP 服务与工具。',packages:['dsh-mcp-client','dsh-mcp-resources'],entryIds:['mcp-resources'],default:false,prerequisite:'AI 中心配置服务、工具范围与凭据引用',impact:'开关不登记或连接服务器；现有工具调用和资源授权仍由实际提供者核对。'},
    {id:'webSearch',name:'联网搜索',group:'工具与访问',description:'向配置的搜索提供者发起检索。',packages:['dsh-web-search-deepseek','dsh-tool-web'],entryIds:['web-search-deepseek','tool-web'],default:true,prerequisite:'AI 中心配置搜索提供者与模型凭据',impact:'关闭后不再提供新的搜索调用；已有结果与引用保留。'},
    {id:'webFetch',name:'网页抓取',group:'工具与访问',description:'读取公开网页内容，保留宿主的目标地址检查。',packages:['dsh-web-fetch-http','dsh-tool-web'],entryIds:['web-fetch-http','tool-web'],default:true,impact:'关闭后不再提供新的网页读取；已有资料与引用保留。'},
    {id:'fileEditing',name:'工作区文件编辑',group:'工具与访问',description:'提供工作区文件 write / edit 工具，文件授权沿用已有策略。',packages:['dsh-tool-fs','dsh-fs-sandbox'],entryIds:['tool-fs'],default:true,impact:'影响文件编辑工具入口；命令执行与其他工具分别配置。'},
    {id:'shell',name:'命令执行',group:'工具与访问',description:'提供当前宿主的命令工具；Windows 使用对应 PowerShell 栈。',packages:['dsh-tool-bash','dsh-tool-pwsh'],entryIds:['tool-bash','tool-pwsh'],default:true,impact:'关闭影响新的命令调用；已有进程不会由此原型终止。'},
    {id:'backgroundJobs',name:'后台任务',group:'任务与记录',description:'提供原生后台任务的管理和调度入口。',packages:['dsh-jobs-local','dsh-tool-jobs'],entryIds:['jobs','tool-jobs'],default:true,impact:'影响新的后台任务请求；已有任务需要在原生任务页面核对处理。'},
    {id:'sessionLog',name:'官方模型会话日志上传',group:'任务与记录',description:'控制使用官方模型 API 时贡献会话日志的配置。',packages:['dsh-session-log-deepseek','dsh-client-ui-settings-session-log'],entryIds:['session-log-deepseek'],default:false,impact:'会话日志可能包含上下文；原型仅演示开关，不发起上传。此项与 OTel 配置分别管理。'}
  ].map(Object.freeze);
  const ids=catalog.map(f=>f.id),byId=id=>catalog.find(f=>f.id===id);
  function createConfig(){const flags=Object.fromEntries(catalog.map(f=>[f.id,f.default]));return {draft:clone(flags),effective:clone(flags),version:1,history:[],runtime:{status:'not-connected',appliedVersion:null}};}
  function validate(flags){
    if(!flags||typeof flags!=='object'||Object.keys(flags).length!==ids.length||Object.keys(flags).some(id=>!ids.includes(id))||ids.some(id=>typeof flags[id]!=='boolean'))return {ok:false,reason:'功能开关格式不完整或含未知配置'};
    if(flags.agentTeams&&flags.subagents)return {ok:false,reason:'团队协作与直接子 Agent 委派入口不能同时启用'};
    return {ok:true};
  }
  function propose(flags,id,enabled){
    const valid=validate(flags);if(!valid.ok)return valid;
    if(!byId(id)||typeof enabled!=='boolean')return {ok:false,reason:'未知功能或开关值无效'};
    const next=clone(flags);next[id]=enabled;
    if(enabled&&id==='agentTeams')next.subagents=false;
    if(enabled&&id==='subagents')next.agentTeams=false;
    const changes=catalog.filter(f=>flags[f.id]!==next[f.id]).map(f=>({id:f.id,name:f.name,before:flags[f.id],after:next[f.id],impact:f.impact}));
    return {ok:true,flags:next,changes};
  }
  function diff(config){return catalog.filter(f=>config.draft[f.id]!==config.effective[f.id]).map(f=>({id:f.id,name:f.name,before:config.effective[f.id],after:config.draft[f.id],impact:f.impact}));}
  function check(config,{id,authorized}){
    if(!byId(id)||!validate(config.effective).ok)return {allowed:false,reason:'功能或生效配置无效'};
    if(!config.effective[id])return {allowed:false,reason:'当前生效版本关闭此功能',version:config.version};
    if(authorized!==true)return {allowed:false,reason:'功能已开启，但当前授权条件未满足',version:config.version};
    return {allowed:true,reason:'模拟开关与授权条件均满足；宿主可用性仍待核对',version:config.version};
  }
  return Object.freeze({catalog:Object.freeze(catalog),version:'0.2.1-alpha.2',createConfig,validate,propose,diff,check,byId});
});
