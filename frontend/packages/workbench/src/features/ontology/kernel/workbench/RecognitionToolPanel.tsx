import React,{useEffect,useState} from 'react';
import type {RecognitionCandidate,RecognitionEvidence,RecognitionFile,RecognitionService,RecognitionTask} from '../../../../contracts/recognition.ts';

const taskStatusNames:Record<string,string>={parsed:'已解析', 'parse-failed':'解析失败',running:'分析中',ready:'待审核',failed:'分析失败',cancelled:'已取消',interrupted:'已中断'};
const fileStatusNames:Record<string,string>={parsed:'已解析',unsupported:'格式不支持','parse-failed':'解析失败'};
const candidateKindNames:Record<string,string>={object:'业务对象',relation:'关系',semantic:'语义口径'};
const evidenceKindNames:Record<string,string>={direct:'直接证据',statistic:'统计证据',inference:'推断证据'};

export function candidateTitle(candidate:RecognitionCandidate):string{
 const definition=candidate.definition as Record<string,unknown>;
 return String(definition.name||definition.key||definition.id||candidate.id);
}
export function evidenceLocation(evidence:RecognitionEvidence):string{
 const location=evidence.location as unknown as Record<string,unknown>;
 if(!location)return '未记录位置';
 if(location.kind==='table')return `工作表 ${String(location.sheet)} · 第 ${String(location.rowStart)}–${String(location.rowEnd)} 行 · 第 ${String(location.columnStart)}–${String(location.columnEnd)} 列`;
 return `文本块 ${String(location.blockId)} · 字符 ${String(location.start)}–${String(location.end)}`;
}
export function taskTitle(task:RecognitionTask):string{
 const names=task.files.map(file=>file.name).filter(Boolean);
 return names.length?names.join('、'):'识别任务 '+task.id;
}
function fileSummary(file:RecognitionFile){
 return <article className="moo-recognition-file">
  <h3>{file.name} <span className="moo-object-tag">{fileStatusNames[file.status]??file.status}</span></h3>
  <p className="moo-object-muted">{file.format} · {file.parser} · {Math.max(0,Math.round(file.size/1024))} KiB · {file.availableSheets.length} 个工作表 · {file.tables.length} 张解析表 · {file.blocks.length} 个文本块</p>
  {file.error&&<p className="moo-object-error" role="alert">{file.error.code}：{file.error.message}</p>}
  {file.warnings.length>0&&<details><summary>解析警告 {file.warnings.length} 条</summary><ul>{file.warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul></details>}
 </article>;
}
function candidateCard(candidate:RecognitionCandidate){
 const definition=candidate.definition as Record<string,unknown>;
 const key=String(definition.key??'');
 return <article className="moo-object-card moo-recognition-candidate" data-candidate-kind={candidate.kind} data-candidate-id={candidate.id}>
  <div className="moo-recognition-candidate-toolbar"><div><h3>{candidateTitle(candidate)} <span className="moo-recognition-candidate-kind">{candidateKindNames[candidate.kind]??candidate.kind}</span></h3><p>{key?`${key} · `:''}{candidate.id}</p></div><span className="moo-recognition-evidence-count">证据 {candidate.evidence.length} 条</span></div>
  {definition.description?<p>{String(definition.description)}</p>:<p className="moo-object-muted">尚未填写业务说明。</p>}
  <p className="moo-recognition-rationale">{candidate.rationale||'未记录推断依据。'}</p>
  {candidate.questions.length>0&&<section><h4>待确认问题</h4><ul>{candidate.questions.map((question,index)=><li key={index}>{question}</li>)}</ul></section>}
  {candidate.evidence.length>0&&<section><h4>来源证据</h4>{candidate.evidence.map((evidence,index)=><blockquote key={index}>
   <div className="moo-recognition-quote">{evidence.quote}</div>
   <p className="moo-object-muted">{evidenceKindNames[evidence.kind]??evidence.kind} · {evidenceLocation(evidence)}{evidence.explanation?` · ${evidence.explanation}`:''}</p>
  </blockquote>)}</section>}
 </article>;
}

/**
 * Read-only recognition candidate review inside the single ontology workbench.
 *
 * It reads the recognition task/detail contract only: files, evidence, candidates and task
 * status. Adoption is a model-definition change and must not be routed through the legacy
 * PostgreSQL draft write path, so no write action is offered here until the kernel adoption-plan
 * command exists.
 */
export function RecognitionToolPanel({service,taskId,onClose}:{service?:RecognitionService;taskId?:string;onClose:()=>void}){
 const [tasks,setTasks]=useState<RecognitionTask[]>([]);
 const [task,setTask]=useState<RecognitionTask|null>(null);
 const [loading,setLoading]=useState(Boolean(service));
 const [error,setError]=useState(''),[attempt,setAttempt]=useState(0),[activeId,setActiveId]=useState(taskId??'');
 useEffect(()=>{setActiveId(taskId??'');},[taskId]);
 useEffect(()=>{
  if(!service){setLoading(false);setTask(null);setTasks([]);return;}
  const abort=new AbortController();setLoading(true);setError('');
  void service.list(abort.signal).then(value=>{if(!abort.signal.aborted)setTasks(value);},()=>{if(!abort.signal.aborted)setTasks([]);});
  if(!activeId){setTask(null);setLoading(false);return()=>abort.abort();}
  service.get(activeId,abort.signal).then(value=>{if(!abort.signal.aborted){setTask(value);setLoading(false);}},cause=>{if(!abort.signal.aborted){setTask(null);setLoading(false);setError(cause instanceof Error?cause.message:'识别任务读取失败，请重试。');}});
  return()=>abort.abort();
 },[service,activeId,attempt]);
 const open=(id:string)=>{setActiveId(id);setLoading(true);setError('');};
 const summary=tasks;
 return <section role="dialog" aria-modal="true" aria-labelledby="recognition-tool-title" className="moo-object-fullscreen moo-recognition moo-recognition-readonly" data-testid="ontology-recognition">
  <header className="moo-flow-header"><div><p className="moo-object-eyebrow">本体中心 · 文件辅助建模</p><h1 id="recognition-tool-title">识别候选审核</h1><p>只读查看识别任务的文件、候选定义与来源证据；采纳写路径待内核模型变更命令接入，本轮不提供写入。</p></div><button type="button" aria-label="关闭识别审核" className="moo-recognition-close" onClick={onClose}>×</button></header>
  <div className="moo-flow-body moo-recognition-body">
   <aside className="moo-recognition-tasks"><h2>识别任务</h2><p className="moo-object-muted">任务与候选数据来自识别服务，本工作台只读呈现。</p>
    {!service&&<p className="moo-object-muted">识别服务尚未接入。</p>}
    {service&&summary.length===0&&!loading&&<p className="moo-object-muted">暂无可审核的识别任务。</p>}
    {summary.map(item=><button key={item.id} type="button" aria-pressed={activeId===item.id} onClick={()=>open(item.id)}><span>{taskTitle(item)}<small>{taskStatusNames[item.status]??item.status} · 修订 {item.revision}</small></span></button>)}
   </aside>
   <main className="moo-recognition-main">
    {!service&&<section className="moo-object-empty" role="status"><h2>识别服务尚未接入</h2><p>当前会话没有可用的识别服务，无法读取任务与候选；接入后此面板会只读展示识别任务、候选定义与证据。</p></section>}
    {service&&loading&&<p role="status">正在读取识别任务…</p>}
    {service&&!loading&&error&&<div><p role="alert" className="moo-object-error">{error}</p><button type="button" onClick={()=>setAttempt(value=>value+1)}>重新读取识别任务</button></div>}
    {service&&!loading&&!error&&!task&&<section className="moo-object-empty" role="status"><h2>选择一个识别任务</h2><p>从左侧选择任务查看文件、候选定义与来源证据。也可以用 #ontology-recognition=&lt;taskId&gt; 直接打开。</p></section>}
    {service&&task&&<>
     <header className="moo-object-section-heading"><div><h2>{taskTitle(task)}</h2><p role="status"><span className="moo-object-tag">{taskStatusNames[task.status]??task.status}</span> 任务修订 {task.revision} · 目标模型修订 {task.targetModelRevision} · 更新于 {task.updatedAt}</p></div></header>
     <p className="moo-object-notice" role="status">只读候选审核：本面板不提供采纳/发布按钮。采纳属于模型定义变更，须经内核模型变更通道（adoption plan）执行。</p>
     {task.error&&<p className="moo-object-error" role="alert">{task.error.code}：{task.error.message}</p>}
     <section aria-label="识别任务状态"><h2>任务状态</h2><div className="moo-recognition-summary"><span>文件 {task.files.length}</span><span>候选项 {task.candidates.length}</span><span>分析运行 {task.runs.length}</span><span>待确认问题 {task.questions.length}</span><span>{task.workflow?.status==='completed'?'已入库':'未完成'}</span></div></section>
     <section aria-label="识别文件"><h2>文件</h2>{task.files.length?task.files.map(file=>React.createElement(React.Fragment,{key:file.id},fileSummary(file))):<p className="moo-object-muted">该任务没有可读取的文件记录。</p>}</section>
     <section aria-label="识别候选"><h2>候选定义 <span className="moo-modeling-count">{task.candidates.length}</span></h2><p className="moo-object-muted">候选按对象、关系与语义口径分组呈现；采纳前须由业务人员核对定义与证据。</p>{task.candidates.length?<div className="moo-recognition-candidates">{task.candidates.map(candidate=>React.createElement(React.Fragment,{key:candidate.id},candidateCard(candidate)))}</div>:<p className="moo-object-muted">该任务尚无候选定义。</p>}</section>
     {task.questions.length>0&&<section aria-label="待确认问题"><h2>待确认问题</h2><ul>{task.questions.map((question,index)=><li key={index}>{question}</li>)}</ul></section>}
    </>}
   </main>
  </div>
  <footer className="moo-flow-footer"><p className="moo-object-muted">写路径缺口：缺少内核 adoption-plan 命令；现有识别采纳直写旧建模草稿属过渡偏差，不从本工作台调用。</p><button type="button" onClick={onClose}>关闭识别审核</button></footer>
 </section>;
}
