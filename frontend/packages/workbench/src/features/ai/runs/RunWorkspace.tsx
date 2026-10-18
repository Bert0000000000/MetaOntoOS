import React,{useEffect,useRef,useState} from 'react';
import type {AiService} from '../../../contracts/ai.ts';
import type {AiRunDetail,AiRunSummary} from '../../../contracts/ai-runs.ts';
import {useWorkbenchUI} from '../../../ui/WorkbenchUI';

const statusLabel=(status:AiRunSummary['status'])=>({running:'进行中',waiting:'等待中',completed:'已完成',failed:'失败',cancelled:'已取消',unknown:'待核对'} as const)[status];

export function RunWorkspace({service}:{service:AiService}){
 const [runs,setRuns]=useState<AiRunSummary[]|null>(null),[detail,setDetail]=useState<AiRunDetail|null>(null),[selected,setSelected]=useState<string|null>(null),[loading,setLoading]=useState(true),[detailLoading,setDetailLoading]=useState(false),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 const mounted=useRef(false),sequence=useRef(0);
 useEffect(()=>{
  mounted.current=true;const abort=new AbortController(),seq=++sequence.current;setLoading(true);setError('');
  service.listRuns(abort.signal,{limit:30}).then(page=>{if(mounted.current&&!abort.signal.aborted&&sequence.current===seq)setRuns(page.runs);},reason=>{if(mounted.current&&!abort.signal.aborted&&sequence.current===seq)setError(reason instanceof Error?reason.message:'运行记录读取失败。');}).finally(()=>{if(mounted.current&&!abort.signal.aborted&&sequence.current===seq)setLoading(false);});
  return()=>{mounted.current=false;abort.abort();};
 },[service,retry]);
 async function select(run:AiRunSummary){
  const seq=++sequence.current;setSelected(run.id);setDetail(null);setDetailLoading(true);setError('');
  try{const value=await service.getRun(run.id);if(mounted.current&&sequence.current===seq)setDetail(value);}
  catch(reason){if(mounted.current&&sequence.current===seq)setError(reason instanceof Error?reason.message:'运行详情读取失败。');}
  finally{if(mounted.current&&sequence.current===seq)setDetailLoading(false);}
 }
 return <RunWorkspaceView runs={runs} selected={selected} detail={detail} loading={loading} detailLoading={detailLoading} error={error} onSelect={run=>void select(run)} onRefresh={()=>setRetry(value=>value+1)}/>;
}

export function RunWorkspaceView({runs,selected,detail,loading,detailLoading,error,onSelect,onRefresh}:{runs:AiRunSummary[]|null;selected:string|null;detail:AiRunDetail|null;loading:boolean;detailLoading:boolean;error:string;onSelect:(run:AiRunSummary)=>void;onRefresh:()=>void}){
 const {Button}=useWorkbenchUI();
 return <section className="moo-run-workspace" aria-label="任务与测评">
  <aside className="moo-ai-catalog moo-run-catalog" aria-label="运行记录目录">
   <div className="moo-ai-toolbar"><h2>任务与测评</h2><Button disabled={loading} onClick={onRefresh}>刷新运行记录</Button></div>
   {loading&&!runs&&<p role="status">正在读取真实运行记录…</p>}
   {runs&&!runs.length&&<p className="moo-ai-empty">暂无真实运行记录。完成一次 Team Lead 调度后，运行会出现在这里。</p>}
   <ul>{runs?.map(run=><li key={run.id}><Button aria-current={selected===run.id} onClick={()=>onSelect(run)}><strong>{run.objective||'未记录目标'}</strong><small><span className="moo-run-status" data-status={run.status}>{statusLabel(run.status)}</span> · {run.memberCount} 成员 · {run.taskCount} 任务</small><small>{new Date(run.updatedAt).toLocaleString('zh-CN')}</small></Button></li>)}</ul>
  </aside>
  <div className="moo-run-detail">
   {error&&<p role="alert" className="moo-ai-error">{error}</p>}
   {detailLoading&&<p role="status">正在读取运行详情…</p>}
   {!detailLoading&&!detail&&!error&&<div className="moo-ai-detail"><h2>运行详情</h2><p>选择一条运行记录查看成员、任务、交付物和事件。</p></div>}
   {detail&&<RunDetail detail={detail}/>}
  </div>
 </section>;
}

function RunDetail({detail}:{detail:AiRunDetail}){
 const run=detail.run;
 return <article className="moo-ai-detail moo-run-detail-card" aria-label="运行详情">
  <div className="moo-ai-detail-heading"><div><h2>{run.objective||'未记录目标'}</h2><small><span className="moo-run-status" data-status={run.status}>{statusLabel(run.status)}</span> · {run.hostId} · {run.sessionId}</small></div></div>
  <dl className="moo-run-meta"><dt>开始</dt><dd>{new Date(run.startedAt).toLocaleString('zh-CN')}</dd><dt>更新</dt><dd>{new Date(run.updatedAt).toLocaleString('zh-CN')}</dd><dt>结束</dt><dd>{run.endedAt?new Date(run.endedAt).toLocaleString('zh-CN'):'尚未结束'}</dd><dt>最新事件</dt><dd>#{run.latestEventSeq}</dd></dl>
  {run.error&&<p role="alert" className="moo-ai-error">{run.error}</p>}
  <section><h3>成员</h3>{!run.members.length?<p className="moo-ai-empty">尚未创建成员。</p>:<div className="moo-run-table-wrap"><table><thead><tr><th>成员</th><th>员工版本</th><th>角色</th><th>状态</th><th>技能</th><th>工具</th></tr></thead><tbody>{run.members.map(member=><tr key={member.memberId}><td><strong>{member.name}</strong><small>{member.memberId}</small></td><td>{member.employeeId}@{member.employeeVersion}</td><td>{member.role}</td><td><span className="moo-run-status" data-status={member.status}>{member.status}</span>{member.error&&<small>{member.error}</small>}</td><td>{member.skills.map(skill=>skill.name).join('、')||'无'}</td><td>{member.allowedTools.join('、')||'仅协议工具'}</td></tr>)}</tbody></table></div>}
  </section>
  <section><h3>共享任务</h3>{!run.tasks.length?<p className="moo-ai-empty">尚未创建共享任务。</p>:<div className="moo-run-table-wrap"><table><thead><tr><th>任务</th><th>状态</th><th>负责人</th><th>依赖</th><th>修订</th></tr></thead><tbody>{run.tasks.map(task=><tr key={task.taskId}><td><strong>{task.subject}</strong><small>{task.taskId}</small>{task.description&&<small>{task.description}</small>}</td><td>{task.status}</td><td>{task.owner||'未指派'}</td><td>{task.blockedBy.join('、')||'无'}</td><td>{task.revision}</td></tr>)}</tbody></table></div>}
  </section>
  <section><h3>交付物</h3>{!run.artifacts.length?<p className="moo-ai-empty">尚未记录交付物。</p>:run.artifacts.map(artifact=><details key={artifact.id}><summary>{artifact.name} · {artifact.kind} · {artifact.sha256.slice(0,12)}…</summary>{artifact.content?<pre>{artifact.content}</pre>:artifact.ref?<p>{artifact.ref}</p>:<p>仅记录内容摘要。</p>}</details>)}
  </section>
  <section><h3>事件时间线</h3>{!detail.events.length?<p className="moo-ai-empty">尚未记录事件。</p>:<ol className="moo-run-events">{detail.events.map(event=><li key={event.eventId}><strong>#{event.seq} · {event.kind}</strong><small>{new Date(event.at).toLocaleString('zh-CN')}</small><pre>{JSON.stringify(event.payload)}</pre></li>)}</ol>}
  </section>
 </article>;
}
