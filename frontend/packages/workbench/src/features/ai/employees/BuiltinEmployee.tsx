import React,{useEffect,useRef,useState} from 'react';
import type {EmployeeBuiltinPreset,EmployeeRuntimeDirectory} from '../../../contracts/employee-runtime.ts';
import {parseEmployeeConfig} from '../../../contracts/employee-config.ts';
import definition from '../../../contracts/metaontoos-agent.json';
import {useWorkbenchUI} from '../../../ui/WorkbenchUI';

const unavailable=():EmployeeBuiltinPreset=>({id:definition.id,name:definition.name,description:definition.description,config:parseEmployeeConfig(definition.employee)!,available:false,message:'当前个人实例的原生预设不可用。'});

/** A platform definition linked to the current native roster, independent of employee CRUD. */
export function BuiltinEmployee({runtime}:{runtime:EmployeeRuntimeDirectory}){
 const {Button}=useWorkbenchUI();
 const [state,setState]=useState<{runtime:EmployeeRuntimeDirectory;preset:EmployeeBuiltinPreset;loading:boolean;starting:boolean;error:string}>(()=>({runtime,preset:unavailable(),loading:true,starting:false,error:''}));
 const sequence=useRef(0),busy=useRef(false),lifetime=useRef<AbortController|null>(null);
 const active=state.runtime===runtime,statePreset=active?state.preset:unavailable(),loading=!active||state.loading,starting=active&&state.starting;
 useEffect(()=>{const abort=new AbortController(),seq=++sequence.current;lifetime.current=abort;busy.current=false;setState({runtime,preset:unavailable(),loading:true,starting:false,error:''});
  (async()=>{try{const presets=await runtime.presets?.(abort.signal);if(abort.signal.aborted||seq!==sequence.current)return;const preset=presets?.find(p=>p.id===definition.id);setState({runtime,preset:preset??unavailable(),loading:false,starting:false,error:''});}catch{if(!abort.signal.aborted&&seq===sequence.current)setState({runtime,preset:unavailable(),loading:false,starting:false,error:''});}})();
  return()=>{abort.abort();sequence.current++;};
 },[runtime]);
 async function start(){if(busy.current||loading||!statePreset.available||!runtime.startPreset)return;const seq=sequence.current;busy.current=true;setState(old=>({...old,starting:true,error:''}));
  try{await runtime.startPreset(definition.id);}catch(error){if(seq===sequence.current){let preset=unavailable();try{preset=(await runtime.presets?.(lifetime.current?.signal))?.find(p=>p.id===definition.id)??preset;}catch{/* The roster failure remains unavailable. */}const workspaceRequired=typeof error==='object'&&error!==null&&'code' in error&&error.code==='METAONTOOS_WORKSPACE_REQUIRED';if(seq===sequence.current)setState(old=>({...old,preset,error:workspaceRequired?'请先在侧边栏打开一个工作区内的会话，再启动 MetaOntoOS。':'MetaOntoOS 对话启动失败，请重试或核对原生预设配置。'}));}}finally{if(seq===sequence.current){busy.current=false;setState(old=>({...old,starting:false}));}}
 }
 const config=statePreset.config;
 return <article className="moo-ai-detail moo-builtin-employee" data-testid="ai-builtin-metaontoos" data-metaontoos-input-bounds aria-label="MetaOntoOS 平台内置数字员工">
  <div className="moo-ai-detail-heading"><div><div className="moo-builtin-title"><h2>{definition.name}</h2><span className="moo-builtin-badge">平台内置</span></div><p>{definition.description}</p><small>{config.role} · 沿用发起人的个人模型配置</small></div><Button data-testid="ai-builtin-start" variant="primary" disabled={loading||starting||!statePreset.available||!runtime.startPreset} onClick={()=>void start()}>{starting?'正在打开对话…':'开始对话'}</Button></div>
  <p role="status" data-testid="ai-builtin-availability">{loading?'正在核对当前个人实例的原生预设…':statePreset.available?'原生预设可用':`不可用 · ${statePreset.message??'当前个人实例未提供可用的原生预设。'}`}</p>
  {active&&state.error&&<p role="alert" className="moo-ai-error">{state.error}</p>}
  <details data-testid="ai-builtin-details"><summary>查看职责与能力定义</summary><p>{config.description}</p>
   <section><h3>职责</h3><ul>{config.responsibilities.map((item,i)=><li key={i}>{item}</li>)}</ul></section>
   <details><summary>指令</summary><p className="moo-builtin-instructions">{config.instructions.replaceAll('\\n','\n')}</p></details>
   <section><h3>技能</h3>{config.skills.map(skill=><details key={skill.id}><summary>{skill.name}</summary><p>{skill.description}</p><p className="moo-builtin-instructions">{skill.content}</p></details>)}</section>
   <section><h3>适用场景</h3><ul>{config.useCases.map((item,i)=><li key={i}>{item}</li>)}</ul></section>
   <section><h3>边界</h3><ul>{config.boundaries.map((item,i)=><li key={i}>{item}</li>)}</ul></section>
   <section><h3>输入要求</h3><p>{config.inputRequirements}</p><h3>输出要求</h3><p>{config.outputRequirements}</p><h3>工具</h3><p>{config.allowedTools.join('、')}</p></section>
  </details>
 </article>;
}
