import {keepPendingCheck,acceptCallUpdate,modelCallLabel,modelAttemptElapsedMs,CallSelectionGuard} from './model-check-state.ts';
import React,{useEffect,useRef,useState} from 'react';
import type {AiModelResource,AiService} from '../../contracts/ai.ts';
import type {ModelCall,ModelCheckInput,ModelSelection} from '../../contracts/model-calls.ts';
import {Field,useWorkbenchUI} from '../../ui/WorkbenchUI';
const active=(call:ModelCall|null)=>call?.status==='queued'||call?.status==='running';
const selectionLabel=(selection:ModelSelection)=>selection.kind==='draft'?`保存草稿修订 ${selection.revision}`:`发布版本 ${selection.version} · 调用时资源修订 ${selection.revision}`;
const timestamp=(at:string|null|undefined)=>at?new Date(at).toLocaleString('zh-CN',{hour12:false})+' · '+at:'未知';
const attemptState={queued:'等待',running:'调用中',succeeded:'成功',failed:'失败',cancelled:'已取消',unknown:'结果待核对'};
export function ModelCallRecord({call}:{call:ModelCall}){
 return <div className="moo-ai-call-record"><p>{modelCallLabel(call)} · {timestamp(call.createdAt)}</p>
  <p>调用 {call.id} · {call.kind==='check'?'可用性检查':'任务推理'} · 采用资源 {call.snapshot.resourceId}</p>
  <p>{selectionLabel(call.snapshot.selection)} · {call.snapshot.config.modelId} · {call.snapshot.config.protocol}</p>
  <p>调用记录结束：{timestamp(call.finishedAt)}</p>{call.errorCode&&<p>诊断：{call.errorCode} · 关联调用 {call.id}</p>}
  <p>实际尝试 {call.attempts.length} 次。耗时依据尝试起止时间，含网络、响应与完成记录；中断恢复的发现时间不作为实测结束。取消、超时或结果待核对不代表提供方没有执行。</p>
  {call.attempts.map(attempt=>{const elapsed=modelAttemptElapsedMs(attempt);return <article key={attempt.number} className="moo-ai-call-attempt" data-testid={'ai-model-attempt-'+attempt.number}>
   <h4>尝试 {attempt.number} · {attemptState[attempt.state]}</h4><p>资源 {attempt.snapshot.resourceId} · {selectionLabel(attempt.snapshot.selection)}</p>
   <p>模型 {attempt.snapshot.config.modelId} · 协议 {attempt.snapshot.config.protocol}</p>
   <p>凭据引用 {attempt.snapshot.config.credentialRef} · {attempt.credentialVersion==null?'凭据版本未知':`凭据版本 ${attempt.credentialVersion}`}</p>
   <p>开始：{timestamp(attempt.startedAt)}<br/>结束：{['WORKER_INTERRUPTED_UNKNOWN','PERSISTENCE_OR_WORKER_UNKNOWN','CANCELLATION_ACK_UNKNOWN'].includes(attempt.errorCode??'')?'未知（进程中断或取消未获确认）':timestamp(attempt.finishedAt)}<br/>{elapsed===null?'耗时未知':`尝试耗时 ${elapsed} ms`}</p>
   <p>{attempt.usage?`实际用量：输入 ${attempt.usage.inputTokens} token · 输出 ${attempt.usage.outputTokens} token`:'用量未知（提供方未返回完整有效用量）'}</p>
   <p>提供方 requestId：{attempt.requestId??'未知'}</p>{attempt.errorCode&&<p>诊断：{attempt.errorCode} · 关联 {call.id}/{attempt.number}</p>}
  </article>;})}
  {call.output&&<pre>{call.output}</pre>}
 </div>;
}
export function ModelCheckPanel({resource,service,canWrite,principalId}:{resource:AiModelResource;service:AiService;canWrite:boolean;principalId:string}){
 const {Button,Input}=useWorkbenchUI(),[selection,setSelection]=useState<'draft'|'version'>('draft'),[version,setVersion]=useState(resource.publishedVersion??1),[call,setCall]=useState<ModelCall|null>(null),[history,setHistory]=useState<ModelCall[]>([]),[cursor,setCursor]=useState<string|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[uncertain,setUncertain]=useState(false);
 const pending=useRef<ModelCheckInput|null>(null),generation=useRef(0),selectedCall=useRef<string|null>(null),selectionGuard=useRef(new CallSelectionGuard());
 useEffect(()=>{const current=++generation.current,abort=new AbortController();setCall(null);setHistory([]);setCursor(null);setError('');setBusy(false);setUncertain(false);pending.current=null;selectedCall.current=null;selectionGuard.current.select();
  void service.modelCalls(resource.id,abort.signal).then(page=>{if(generation.current!==current||abort.signal.aborted)return;setHistory(page.calls);setCursor(page.nextCursor);if(!pending.current&&!selectedCall.current){const latest=page.calls[0]??null;selectedCall.current=latest?.id??null;selectionGuard.current.select();setCall(latest);}}).catch(e=>{if(generation.current===current&&!abort.signal.aborted)setError(e instanceof Error?e.message:'检查记录读取失败。');});return()=>{abort.abort();generation.current++;};
 },[resource.id,principalId,service]);
 async function refresh(id=call?.id){if(!id)return;const current=generation.current;setError('');try{const value=await service.getModelCall(id);if(current===generation.current){setCall(old=>acceptCallUpdate(selectedCall.current,old,value)?value:old);setHistory(old=>old.some(r=>r.id===value.id)?old.map(r=>r.id===value.id&&r.stateVersion<=value.stateVersion?value:r):old);}}catch(e){if(current===generation.current)setError(e instanceof Error?e.message:'读取失败。');}}
 useEffect(()=>{if(!active(call)||error)return;const timer=setTimeout(()=>void refresh(call!.id),750);return()=>clearTimeout(timer);},[call,error]);
 async function start(){selectionGuard.current.select();const ticket=selectionGuard.current.capture(),current=generation.current;setBusy(true);setError('');selectedCall.current=null;pending.current??={idempotencyKey:crypto.randomUUID(),selection:selection==='draft'?{kind:'draft',revision:resource.revision}:{kind:'version',revision:resource.revision,version}};
  try{const result=await service.checkModel(resource.id,pending.current);if(current!==generation.current)return;if(selectionGuard.current.accepts(ticket)){selectedCall.current=result.id;setCall(result);}pending.current=null;setUncertain(false);}catch(e){if(current===generation.current){setError(e instanceof Error?e.message:'检查提交结果尚未确认。');const keep=keepPendingCheck(e);setUncertain(keep);if(!keep){pending.current=null;if(selectionGuard.current.accepts(ticket))selectedCall.current=call?.id??null;}}}finally{if(current===generation.current)setBusy(false);}}
 async function cancel(){if(!call)return;const current=generation.current,ticket=selectionGuard.current.capture();setBusy(true);try{const value=await service.cancelModelCall(call.id);if(current===generation.current&&selectionGuard.current.accepts(ticket))setCall(old=>acceptCallUpdate(selectedCall.current,old,value)?value:old);}catch(e){if(current===generation.current&&selectionGuard.current.accepts(ticket))setError(e instanceof Error?e.message:'取消失败，请刷新状态。');}finally{if(current===generation.current)setBusy(false);}}
 async function more(next?:string){const current=generation.current,ticket=selectionGuard.current.capture();setBusy(true);try{const page=await service.modelCalls(resource.id,undefined,next);if(current===generation.current&&selectionGuard.current.accepts(ticket)){setHistory(page.calls);setCursor(page.nextCursor);const latest=page.calls[0]??null;selectedCall.current=latest?.id??null;selectionGuard.current.select();setCall(latest);}}catch(e){if(current===generation.current&&selectionGuard.current.accepts(ticket))setError(e instanceof Error?e.message:'记录读取失败。');}finally{if(current===generation.current)setBusy(false);}}
 return <section className="moo-ai-model-check" data-testid="ai-model-check-panel"><h3>真实可用性检查</h3><p>发送最小文本请求并验证真实输出。选择已保存快照；检查不会发布模型。服务源须由运行环境管理员批准。</p>
 <Field label="检查快照"><select data-testid="ai-model-check-selection" disabled={busy||uncertain||active(call)||!canWrite} value={selection} onChange={e=>setSelection(e.target.value as 'draft'|'version')}><option value="draft">已保存草稿 · 修订 {resource.revision}</option><option value="version" disabled={!resource.publishedVersion}>指定发布版本</option></select></Field>
 {selection==='version'&&<Field label="检查发布版本"><Input disabled={busy||uncertain||active(call)||!canWrite} type="number" min={1} max={resource.publishedVersion??1} step={1} value={version} onChange={e=>setVersion(Number(e.target.value))}/></Field>}
 <div className="moo-ai-actions"><Button data-testid="ai-model-check-start" disabled={!canWrite||busy||active(call)||resource.status!=='active'} onClick={()=>void start()}>{busy?'正在提交…':uncertain?'重试确认此次检查':'发起真实检查'}</Button><Button data-testid="ai-model-check-refresh" disabled={busy||!call} onClick={()=>void refresh()}>刷新检查状态</Button>{active(call)&&call?.actorId===principalId&&<Button data-testid="ai-model-check-cancel" disabled={!canWrite||busy} onClick={()=>void cancel()}>取消检查</Button>}</div>
 {uncertain&&<p role="status">此次提交尚未确认。重试使用同一个幂等标识，不会重复发起。</p>}{error&&<p role="alert">{error}</p>}
 <div role="status" data-testid="ai-model-call-result">{call?<ModelCallRecord call={call}/>:<p>尚未检查</p>}</div>
 <details data-testid="ai-model-call-history"><summary>已保存检查记录（当前页 {history.length} 条）</summary><Button disabled={busy} onClick={()=>void more()}>刷新检查记录</Button>{history.map(item=><p key={item.id}><Button data-testid={'ai-model-history-call-'+item.id} onClick={()=>{selectionGuard.current.select();selectedCall.current=item.id;setCall(item);void refresh(item.id);}}>{new Date(item.createdAt).toLocaleString('zh-CN')} · {modelCallLabel(item)} · {item.snapshot.selection.kind==='draft'?`草稿 r${item.snapshot.selection.revision}`:`版本 v${item.snapshot.selection.version}`}</Button></p>)}{cursor&&<Button disabled={busy} onClick={()=>void more(cursor??undefined)}>下一页检查记录</Button>}</details>
 </section>;
}
