import React,{useEffect,useState} from 'react';
import type {RecognitionCandidate,RecognitionEvidence,RecognitionFile,RecognitionService,RecognitionTask} from '../../../../contracts/recognition.ts';
import type {AdoptRecognitionCandidatesPayload,ModelCommand,ModelCommandResult,ModelReceipt,OntologyKernelService} from '../../../../contracts/ontology-kernel.ts';
import {commandResult,prepareModelCommand} from '../../../../services/model-contract-validation.ts';
import {modelError} from '../model-messages.ts';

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
 return <article className="moo-recognition-file" key={file.id}>
  <h3>{file.name} <span className="moo-object-tag">{fileStatusNames[file.status]??file.status}</span></h3>
  <p className="moo-object-muted">{file.format} · {file.parser} · {Math.max(0,Math.round(file.size/1024))} KiB · {file.availableSheets.length} 个工作表 · {file.tables.length} 张解析表 · {file.blocks.length} 个文本块</p>
  {file.error&&<p className="moo-object-error" role="alert">{file.error.code}：{file.error.message}</p>}
  {file.warnings.length>0&&<details><summary>解析警告 {file.warnings.length} 条</summary><ul>{file.warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul></details>}
 </article>;
}
function candidateCard(candidate:RecognitionCandidate,selectable:boolean,checked:boolean,onToggle:(checked:boolean)=>void){
 const definition=candidate.definition as Record<string,unknown>,key=String(definition.key??'');
 return <article className="moo-object-card moo-recognition-candidate" data-candidate-kind={candidate.kind} data-candidate-id={candidate.id}>
  <div className="moo-recognition-candidate-toolbar"><div><h3>{candidateTitle(candidate)} <span className="moo-recognition-candidate-kind">{candidateKindNames[candidate.kind]??candidate.kind}</span></h3><p>{key?`${key} · `:''}{candidate.id}</p></div><span className="moo-recognition-evidence-count">证据 {candidate.evidence.length} 条</span></div>
  {selectable&&<label className="moo-recognition-adopt-choice"><input type="checkbox" checked={checked} onChange={event=>onToggle(event.target.checked)} /> 采纳此候选（未勾选的候选按跳过记录）</label>}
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
 * Recognition candidate review inside the single ontology workbench.
 *
 * The panel reads the recognition task/detail contract (files, evidence, candidates, status) and
 * offers an explicit, confirmed adoption that only uses the kernel `adoptRecognitionCandidates`
 * command. It never calls the legacy `RecognitionService.adopt` PostgreSQL draft write: adoption
 * is a model-change request (internal outbox → kernel `auto-*` draft), never a publication.
 */
export function RecognitionToolPanel({service,kernel,taskId,onClose}:{service?:RecognitionService;kernel?:OntologyKernelService;taskId?:string;onClose:()=>void}){
 const [tasks,setTasks]=useState<RecognitionTask[]>([]);
 const [task,setTask]=useState<RecognitionTask|null>(null);
 const [loading,setLoading]=useState(Boolean(service));
 const [error,setError]=useState(''),[attempt,setAttempt]=useState(0),[activeId,setActiveId]=useState(taskId??'');
 const [active,setActive]=useState<{modelId:string;revision:number}|null>(null),[activeError,setActiveError]=useState('');
 const [selected,setSelected]=useState<Set<string>>(()=>new Set());
 const [confirming,setConfirming]=useState(false);
 const [pending,setPending]=useState<{command:ModelCommand;phase:'sending'|'unknown';receipt?:ModelReceipt}|null>(null);
 const [writeError,setWriteError]=useState(''),[writeNotice,setWriteNotice]=useState(''),[forbidden,setForbidden]=useState(false);
 useEffect(()=>{setActiveId(taskId??'');},[taskId]);
 useEffect(()=>{
  if(!service){setLoading(false);setTask(null);setTasks([]);return;}
  const abort=new AbortController();setLoading(true);setError('');
  void service.list(abort.signal).then(value=>{if(!abort.signal.aborted)setTasks(value);},()=>{if(!abort.signal.aborted)setTasks([]);});
  if(!activeId){setTask(null);setLoading(false);return()=>abort.abort();}
  service.get(activeId,abort.signal).then(value=>{if(!abort.signal.aborted){setTask(value);setLoading(false);}},cause=>{if(!abort.signal.aborted){setTask(null);setLoading(false);setError(cause instanceof Error?cause.message:'识别任务读取失败，请重试。');}});
  return()=>abort.abort();
 },[service,activeId,attempt]);
 /** Adoption targets the current active published model revision; the server owns the actual write. */
 useEffect(()=>{
  if(!kernel){setActive(null);setActiveError('');return;}
  const abort=new AbortController();setActiveError('');
  // The directory contract caps pageSize at 50, so the active pointer is located through the same
  // bounded page walk the host adapters use instead of asking for one oversized page.
  void (async()=>{
   let found:{modelId:string;revision:number}|null=null,seen=0;
   for(let page=1;page<=10&&!found;page++){
    const directory=await kernel.models({page,pageSize:50},abort.signal);
    if(abort.signal.aborted)return;
    seen+=directory.items.length;
    const item=directory.items.find(entry=>entry.active);
    if(item)found={modelId:item.modelId,revision:item.revision};
    if(page>=directory.pagination.totalPages)break;
   }
   setActive(found);
   if(!found)setActiveError('未找到已发布生效的模型版本，暂不能采纳候选。');
  })().catch(cause=>{if(!abort.signal.aborted){setActive(null);setActiveError(modelError(cause));}});
  return()=>abort.abort();
 },[kernel]);
 useEffect(()=>{setSelected(new Set());setWriteError('');setWriteNotice('');setPending(null);setConfirming(false);setForbidden(false);},[task?.id]);
 const open=(id:string)=>{setActiveId(id);setLoading(true);setError('');};
 const adoptionAvailable=Boolean(service&&kernel&&active&&!forbidden&&!pending&&task);
 const adopted=task?task.candidates.filter(candidate=>selected.has(candidate.id)):[]; 
 const summarize=()=>adopted.map(candidate=>({id:candidate.id,title:candidateTitle(candidate),kind:candidate.kind}));
 const buildCommand=():ModelCommand|null=>{
  if(!task||!active||!adopted.length)return null;
  const payload:AdoptRecognitionCandidatesPayload={modelId:active.modelId,taskId:task.id,expectedModelRevision:active.revision,candidates:task.candidates.map(candidate=>({candidateId:candidate.id,decision:selected.has(candidate.id)?'adopt' as const:'skip' as const}))};
  return {operationId:crypto.randomUUID(),expectedRevision:active.revision,kind:'adoptRecognitionCandidates',payload};
 };
 function accept(result:ModelCommandResult,frozen:ModelCommand){
  setPending(null);
  if(result.state==='unknown'){setPending({command:frozen,phase:'unknown'});setWriteNotice('提交结果尚未确认。请核对原操作，核对前不会再次提交。');return;}
  if(result.state==='rejected'||result.state==='conflict'){
   const message=modelError({code:result.code});
   setWriteError(message);setWriteNotice('服务已明确拒绝此操作，候选选择已保留。');
   if(result.code==='FORBIDDEN'){setForbidden(true);setWriteError('当前账号没有模型写入权限，无法采纳识别候选。请联系管理员。');}
   return;
  }
  setWriteNotice('已写入内核 draft（内部修订 '+result.receipt.revision+'），需在对象目录保存/发布路径确认。');
  setWriteError('');setSelected(new Set());
 }
 async function submit(){
  if(!kernel||!task||!active)return;
  const command=buildCommand();if(!command)return;
  let frozen:ModelCommand;try{frozen=prepareModelCommand(command);}catch(cause){setWriteError(cause instanceof Error?cause.message:'采纳请求不完整，请核对选择。');return;}
  setConfirming(false);setWriteError('');setWriteNotice('正在提交采纳请求…');
  setPending({command:frozen,phase:'sending'});
  let result:ModelCommandResult;try{result=await kernel.command(structuredClone(frozen));}catch{result={state:'unknown',operationId:frozen.operationId,reconciliationRequired:true};}
  if(!commandResult(result,frozen.operationId,frozen)){accept({state:'unknown',operationId:frozen.operationId,reconciliationRequired:true},frozen);return;}
  accept(result,frozen);
 }
 async function reconcile(){
  if(!kernel||!pending||pending.phase!=='unknown')return;
  let marker:unknown;
  try{marker=await kernel.operation(pending.command.operationId);}catch{marker=null;}
  const operation=marker as {operationId?:string;result?:ModelCommandResult}|null;
  if(!operation||!operation.result||!commandResult(operation.result,pending.command.operationId,pending.command)){setWriteNotice('操作标记尚未确认。保留原操作，请稍后继续核对。');return;}
  if(operation.result.state!=='committed'){setWriteNotice('操作标记未确认提交成功，仍需核对原操作。');return;}
  accept(operation.result,pending.command);
 }
 const disabledReason=!service?'识别服务尚未接入。':!kernel?'缺少内核模型服务，不能采纳候选。':activeError||(!active?'未找到已发布生效的模型版本，暂不能采纳候选。':'')||(forbidden?'当前账号没有模型写入权限。':'');

 return <section role="dialog" aria-modal="true" aria-labelledby="recognition-tool-title" className="moo-object-fullscreen moo-recognition moo-recognition-readonly" data-testid="ontology-recognition">
  <header className="moo-flow-header"><div><p className="moo-object-eyebrow">本体中心 · 文件辅助建模</p><h1 id="recognition-tool-title">识别候选审核</h1><p>读取识别任务的文件、候选定义与来源证据；采纳只经内核模型变更命令写入内部 draft，不在此发布。</p></div><button type="button" aria-label="关闭识别审核" className="moo-recognition-close" onClick={onClose}>×</button></header>
  <div className="moo-flow-body moo-recognition-body">
   <aside className="moo-recognition-tasks"><h2>识别任务</h2><p className="moo-object-muted">任务与候选数据来自识别服务，模型写入走内核命令。</p>
    {!service&&<p className="moo-object-muted">识别服务尚未接入。</p>}
    {service&&tasks.length===0&&!loading&&<p className="moo-object-muted">暂无可审核的识别任务。</p>}
    {tasks.map(item=><button key={item.id} type="button" aria-pressed={activeId===item.id} onClick={()=>open(item.id)}><span>{taskTitle(item)}<small>{taskStatusNames[item.status]??item.status} · 修订 {item.revision}</small></span></button>)}
   </aside>
   <main className="moo-recognition-main">
    {!service&&<section className="moo-object-empty" role="status"><h2>识别服务尚未接入</h2><p>当前会话没有可用的识别服务，无法读取任务与候选；接入后此面板会读取识别任务、候选定义与证据，并可通过内核采纳命令写入 draft。</p></section>}
    {service&&loading&&<p role="status">正在读取识别任务…</p>}
    {service&&!loading&&error&&<div><p role="alert" className="moo-object-error">{error}</p><button type="button" onClick={()=>setAttempt(value=>value+1)}>重新读取识别任务</button></div>}
    {service&&!loading&&!error&&!task&&<section className="moo-object-empty" role="status"><h2>选择一个识别任务</h2><p>从左侧选择任务查看文件、候选定义与来源证据。也可以用 #ontology-recognition=&lt;taskId&gt; 直接打开。</p></section>}
    {service&&task&&<>
     <header className="moo-object-section-heading"><div><h2>{taskTitle(task)}</h2><p role="status"><span className="moo-object-tag">{taskStatusNames[task.status]??task.status}</span> 任务修订 {task.revision} · 目标模型修订 {task.targetModelRevision} · 更新于 {task.updatedAt}</p></div></header>
     <section className="moo-recognition-adoption" aria-label="采纳候选">
      <div><h3>模型变更摘要</h3><p className="moo-object-muted">{active?`目标模型：${active.modelId} · 当前已发布生效修订 ${active.revision}`:'尚未确定目标模型。'}</p><p className="moo-object-muted">确认后批量写入内核内部模型变更通道（auto-* draft），不会发布；候选未勾选按跳过记录。</p></div>
      {disabledReason&&<p className="moo-object-notice" role="status">{disabledReason}</p>}
      {pending?.phase==='unknown'&&<div className="moo-object-notice"><p role="alert">提交结果尚未确认，请核对原操作；核对前不会再次提交。</p><button type="button" onClick={()=>void reconcile()}>核对原操作</button></div>}
      {writeError&&<p role="alert" className="moo-object-error">{writeError}</p>}
      {writeNotice&&<p role="status" className="moo-object-notice">{writeNotice}</p>}
      <p className="moo-object-muted">已选择采纳 {adopted.length} / {task.candidates.length} 个候选。</p>
      <button type="button" disabled={!adoptionAvailable||!adopted.length||Boolean(pending)} title={disabledReason||undefined} onClick={()=>setConfirming(true)}>核对采纳变更（{adopted.length}）</button>
     </section>
     {task.error&&<p className="moo-object-error" role="alert">{task.error.code}：{task.error.message}</p>}
     <section aria-label="识别任务状态"><h2>任务状态</h2><div className="moo-recognition-summary"><span>文件 {task.files.length}</span><span>候选项 {task.candidates.length}</span><span>分析运行 {task.runs.length}</span><span>待确认问题 {task.questions.length}</span><span>{task.workflow?.status==='completed'?'已入库':'未完成'}</span></div></section>
     <section aria-label="识别文件"><h2>文件</h2>{task.files.length?task.files.map(file=>fileSummary(file)):<p className="moo-object-muted">该任务没有可读取的文件记录。</p>}</section>
     <section aria-label="识别候选"><h2>候选定义 <span className="moo-modeling-count">{task.candidates.length}</span></h2><p className="moo-object-muted">候选按对象、关系与语义口径分组呈现；采纳前须由业务人员核对定义与证据。</p>{task.candidates.length?<div className="moo-recognition-candidates">{task.candidates.map(candidate=>candidateCard(candidate,adoptionAvailable,selected.has(candidate.id),checked=>setSelected(current=>{const next=new Set(current);if(checked)next.add(candidate.id);else next.delete(candidate.id);return next;})))}</div>:<p className="moo-object-muted">该任务尚无候选定义。</p>}</section>
     {task.questions.length>0&&<section aria-label="待确认问题"><h2>待确认问题</h2><ul>{task.questions.map((question,index)=><li key={index}>{question}</li>)}</ul></section>}
    </>}
   </main>
  </div>
  <footer className="moo-flow-footer"><p className="moo-object-muted">采纳只经内核 adoptRecognitionCandidates 命令；不调用旧识别直写草稿接口。</p><button type="button" onClick={onClose}>关闭识别审核</button></footer>
  {confirming&&task&&active&&<div className="model-dialog-backdrop"><section role="dialog" aria-modal="true" aria-label="确认采纳识别候选" className="model-dialog">
   <h2>确认采纳 {adopted.length} 个识别候选</h2>
   <p>目标模型 <strong>{active.modelId}</strong> · 当前已发布生效修订 <strong>{active.revision}</strong>。</p>
   <p>将写入内核内部模型变更通道（auto-* draft），不会发布；完成后仍需在对象目录/版本与发布路径核对并显式发布。</p>
   <ul>{summarize().map(item=><li key={item.id}>{item.title} · {candidateKindNames[item.kind]??item.kind} · decision adopt</li>)}</ul>
   <p className="moo-object-muted">未勾选的 {task.candidates.length-adopted.length} 个候选按 skip 记录，不改变模型。</p>
   <div className="model-toolbar"><button type="button" autoFocus onClick={()=>setConfirming(false)}>取消采纳</button><button type="button" className="model-primary" onClick={()=>void submit()}>确认采纳并写入内核</button></div>
  </section></div>}
 </section>;
}
