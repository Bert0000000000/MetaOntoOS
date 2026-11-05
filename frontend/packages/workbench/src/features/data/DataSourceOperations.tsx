import React,{useEffect,useRef,useState} from 'react';
import type {DataSourceOperation,DataSourceOperationReceipt,DataSourceOperationReceiptList,DataSourceOperationValue,DataHttpSource,DataIntegrationService} from '../../contracts/data-integration.ts';
import {Field,useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {integrationError} from './DataIntegrationViews';

const statusLabel=(status:string)=>({succeeded:'成功',failed:'失败',unknown:'结果未知'} as Record<string,string>)[status]??status;
const statusTone=(status:string)=>status==='succeeded'?'is-good':status==='unknown'?'is-warning':status==='failed'?'is-alert':'is-info';
const shortId=(value:string)=>value.length>16?value.slice(0,8)+'…'+value.slice(-6):value;
function requestId(){return crypto.randomUUID();}
function defaultValues(operation:DataSourceOperation):Record<string,string>{
 const values:Record<string,string>={};
 for(const [key,field] of Object.entries(operation.input??{}))if(field.enum?.length===1)values[key]=String(field.enum[0]);
 return values;
}
function buildInput(operation:DataSourceOperation,values:Record<string,string>):Record<string,DataSourceOperationValue>{
 const input:Record<string,DataSourceOperationValue>={};
 for(const [key,field] of Object.entries(operation.input??{})){
  const raw=values[key];
  if(raw===undefined||raw===''){
   if(field.required!==false)throw new Error('请填写操作输入：'+key+'。');
   continue;
  }
  if(field.type==='string')input[key]=raw;
  else if(field.type==='number'){const value=Number(raw);if(!Number.isFinite(value))throw new Error('操作输入必须是数字：'+key+'。');input[key]=value;}
  else input[key]=raw==='true';
 }
 return input;
}
export function DataSourceOperations({service,source,canManage,onClose,onChanged}:{service:DataIntegrationService;source:DataHttpSource;canManage:boolean;onClose:()=>void;onChanged?:()=>void}){
 const {Button,Input,Modal}=useWorkbenchUI(),operations=source.operations??[];
 const [activeId,setActiveId]=useState(operations[0]?.id??null),[revision,setRevision]=useState(source.revision);
 const [values,setValues]=useState<Record<string,string>>(()=>operations[0]?defaultValues(operations[0]):{});
 const [requestIdValue,setRequestIdValue]=useState<string>(()=>requestId()),[receipt,setReceipt]=useState<DataSourceOperationReceipt|null>(null);
 const [receipts,setReceipts]=useState<DataSourceOperationReceiptList|null>(null),[page,setPage]=useState(1);
 const [readId,setReadId]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const controller=useRef<AbortController|null>(null);
 const active=operations.find(operation=>operation.id===activeId)??null;
 useEffect(()=>()=>controller.current?.abort(),[service,source.id]);
 async function loadReceipts(operationId=activeId,nextPage=page){
  if(!operationId)return;
  const abort=new AbortController();controller.current?.abort();controller.current=abort;
  try{const value=await service.sourceOperationReceipts(source.id,operationId,{page:nextPage,pageSize:10},abort.signal);if(!abort.signal.aborted)setReceipts(value);}
  catch(reason){if(!abort.signal.aborted)setError(integrationError(reason));}
 }
 useEffect(()=>{if(activeId)void loadReceipts(activeId,page);},[service,source.id,activeId,page]);
 function select(operation:DataSourceOperation){
  controller.current?.abort();setActiveId(operation.id);setValues(defaultValues(operation));setRequestIdValue(requestId());setReceipt(null);setReceipts(null);setPage(1);setReadId('');setError('');setNotice('');
 }
 function setValue(key:string,value:string){setValues(current=>({...current,[key]:value}));}
 async function invoke(){
  if(!active||busy)return;
  let input:Record<string,DataSourceOperationValue>;
  try{input=buildInput(active,values);}catch(reason){setError(reason instanceof Error?reason.message:'操作输入无效。');return;}
  controller.current?.abort();const abort=new AbortController();controller.current=abort;setBusy('invoke');setError('');setNotice('');
  try{
   const result=await service.invokeSourceOperation(source.id,active.id,{revision,requestId:requestIdValue,input},abort.signal);
   if(abort.signal.aborted)return;
   setReceipt(result.receipt);setRevision(result.sourceRevision);setReadId(result.receipt.requestId);
   if(result.replayed)setNotice('该 requestId 已有回执，未重复调用上游。');
   else if(result.receipt.status==='unknown')setNotice('调用结果未知：可能已产生副作用，不会自动重试。请按 requestId 读回，或在核对可用时核对。');
   else setNotice(result.receipt.status==='succeeded'?'操作已成功返回。':'上游拒绝了本次操作，已记录回执。');
   await loadReceipts(active.id,1);setPage(1);onChanged?.();
  }catch(reason){if(!abort.signal.aborted)setError(integrationError(reason));}
  finally{setBusy('');}
 }
 async function readBack(){
  if(!active||!readId.trim()||busy)return;
  const abort=new AbortController();controller.current?.abort();controller.current=abort;setBusy('read');setError('');setNotice('');
  try{const value=await service.sourceOperationReceipt(source.id,active.id,readId.trim(),abort.signal);if(!abort.signal.aborted){setReceipt(value);setNotice('已按 requestId 读取回执。');}}
  catch(reason){if(!abort.signal.aborted)setError(integrationError(reason));}
  finally{setBusy('');}
 }
 async function reconcile(){
  if(!active||!receipt||busy)return;
  const abort=new AbortController();controller.current?.abort();controller.current=abort;setBusy('reconcile');setError('');setNotice('');
  try{const value=await service.reconcileSourceOperation(source.id,active.id,{requestId:receipt.requestId},abort.signal);if(!abort.signal.aborted){setReceipt(value.receipt);setNotice(value.message);}}
  catch(reason){if(!abort.signal.aborted)setError(integrationError(reason));}
  finally{setBusy('');}
 }
 const close=()=>{controller.current?.abort();onClose();};
 const footer=<div className="moo-data-editor-actions"><Button disabled={busy==='read'} onClick={()=>void loadReceipts()}>刷新回执</Button><Button onClick={close}>关闭</Button></div>;
 return <Modal open title={'源操作 · '+source.name} closeLabel="关闭源操作" description="调用声明的固定操作；请求 id 用于回执核对，重复 id 不会再次调用上游。" className="moo-data-modal moo-data-integration-modal moo-data-operation-modal" contentClassName="moo-data-modal-content" onClose={close} footer={footer}>
  <div className="moo-data-operation-layout">
   <aside className="moo-data-operation-list" aria-label="源操作列表">
    <h3>操作</h3>
    {!operations.length&&<p className="moo-data-muted">此来源尚未声明操作。请在来源配置中添加。</p>}
    <ul>{operations.map(operation=><li key={operation.id}><Button size="sm" variant={operation.id===activeId?'primary':'ghost'} onClick={()=>select(operation)}>{operation.name}<small>{operation.method} {operation.path}</small></Button></li>)}</ul>
    {source.status!=='active'&&<p className="moo-data-error" role="alert">来源已停用，只能查看历史回执。</p>}
   </aside>
   <section className="moo-data-operation-detail">
    {!active&&<p className="moo-data-muted">选择一个操作以调用或查看回执。</p>}
    {active&&<>
     <header className="moo-data-operation-head"><div><h3>{active.name}</h3><p className="moo-data-muted">{active.method} {active.path} · {active.idempotency==='requestId'?'幂等头 Idempotency-Key':'请求 id 仅用于本地核对'} · 响应上限 {(active.maxResponseBytes??262144).toLocaleString()} 字节</p></div></header>
     {active.description&&<p className="moo-data-scope">{active.description}</p>}
     {!canManage&&<div className="moo-dc-notice is-info"><div className="moo-dc-notice-body">当前账号可以查看操作与历史回执；调用操作需要完整数据读写权限。</div></div>}
     {error&&<p role="alert" className="moo-data-error">{error}</p>}
     {notice&&<p role="status" className={'moo-dc-notice '+statusTone(receipt?.status??'')}><span className="moo-dc-notice-body">{notice}</span></p>}
     {(()=>{const fields=Object.entries(active.input??{});return !fields.length?<p className="moo-data-muted">此操作没有输入参数。</p>:<div className="moo-data-operation-inputs">{fields.map(([key,field])=><Field key={key} label={key} hint={field.description??(field.required===false?'可选':'必填')}>
       {field.type==='boolean'
        ? <NativeSelect name={'operation-input-'+key} value={values[key]??''} onChange={event=>setValue(key,event.target.value)}><option value="">{field.required===false?'未设置':'请选择'}</option><option value="true">是</option><option value="false">否</option></NativeSelect>
        : field.enum?.length
         ? <NativeSelect name={'operation-input-'+key} value={values[key]??''} onChange={event=>setValue(key,event.target.value)}><option value="">选择{field.required===false?'（可选）':''}</option>{field.enum.map(item=><option key={String(item)} value={String(item)}>{String(item)}</option>)}</NativeSelect>
         : <Input name={'operation-input-'+key} type={field.type==='number'?'number':undefined} value={values[key]??''} onChange={event=>setValue(key,event.target.value)}/>}
     </Field>)}</div>;})()}
     <div className="moo-data-form-grid"><Field label="请求 id（requestId）"><Input name="operation-request-id" value={requestIdValue} onChange={event=>setRequestIdValue(event.target.value)}/></Field><Field label="来源修订"><Input name="operation-source-revision" value={String(revision)} readOnly/></Field></div>
     <div className="moo-data-editor-actions"><Button variant="primary" disabled={Boolean(busy)||source.status!=='active'||!canManage} onClick={()=>void invoke()}>{busy==='invoke'?'正在调用…':'调用操作'}</Button><Button variant="outline" onClick={()=>{setRequestIdValue(requestId());setReceipt(null);setNotice('已生成新的 requestId；下一次调用会创建新回执。');}}>新请求</Button></div>
     <div className="moo-data-operation-readback"><Field label="按 requestId 读回"><Input name="operation-readback-id" value={readId} onChange={event=>setReadId(event.target.value)}/></Field><Button disabled={Boolean(busy)||!readId.trim()} onClick={()=>void readBack()}>{busy==='read'?'正在读取…':'读回回执'}</Button></div>
     {receipt&&<article className="moo-data-operation-receipt" aria-label="操作回执">
      <header><strong>{statusLabel(receipt.status)}</strong><span className={'moo-dc-tag '+(receipt.status==='succeeded'?'is-good':receipt.status==='unknown'?'is-warning':'is-alert')}>{receipt.code}</span></header>
      <dl><dt>requestId</dt><dd>{receipt.requestId}</dd><dt>上游状态</dt><dd>{receipt.statusCode===null?'未取得':receipt.statusCode}</dd><dt>响应字节</dt><dd>{receipt.responseBytes}（{receipt.responseTruncated?'已截断':'完整'}）</dd><dt>幂等头</dt><dd>{receipt.idempotencyHeader?'已发送 Idempotency-Key':'未发送'}</dd><dt>开始 / 结束</dt><dd>{receipt.startedAt} / {receipt.finishedAt}</dd><dt>摘要</dt><dd><code>{shortId(receipt.responseDigest)}</code></dd></dl>
      {receipt.status==='unknown'&&<div className="moo-dc-notice is-warning"><div className="moo-dc-notice-body">回执为未知：调用可能已产生副作用，平台不会自动重试写操作。核对不可用时保持未知，请在上游按 requestId 核对。</div></div>}
      <Button size="sm" variant="outline" disabled={Boolean(busy)||receipt.status!=='unknown'} onClick={()=>void reconcile()}>{busy==='reconcile'?'正在核对…':'核对结果'}</Button>
      <h4>响应预览</h4><pre className="moo-data-operation-preview">{receipt.preview||'无响应正文'}</pre>
     </article>}
     <section className="moo-data-operation-receipts"><header><h4>回执记录</h4><span className="moo-data-muted">最多保留 20 条；超过后淘汰最旧回执{receipts?.evicted?`（已淘汰 ${receipts.evicted} 条）`:''}</span></header>
      {!receipts&&<p className="moo-data-muted">正在读取回执…</p>}
      {receipts&&!receipts.items.length&&<p className="moo-data-muted">此操作尚无回执。</p>}
      {receipts&&!!receipts.items.length&&<div className="moo-data-table-scroll" tabIndex={0} aria-label="操作回执列表，可横向滚动"><table className="moo-data-table"><caption>操作回执（按结束时间倒序）</caption><thead><tr><th>requestId</th><th>状态</th><th>上游</th><th>结束时间</th><th>操作</th></tr></thead><tbody>{receipts.items.map(item=><tr key={item.requestId}><td><code>{shortId(item.requestId)}</code></td><td>{statusLabel(item.status)}</td><td>{item.statusCode??'—'}</td><td>{item.finishedAt}</td><td><Button size="sm" variant="ghost" onClick={()=>{setReceipt(item);setReadId(item.requestId);}}>查看</Button></td></tr>)}</tbody></table></div>}
      {receipts&&receipts.total>receipts.pageSize&&<div className="moo-data-editor-actions"><Button size="sm" disabled={page<=1} onClick={()=>setPage(value=>Math.max(1,value-1))}>上一页</Button><span className="moo-data-muted">第 {page} / {Math.ceil(receipts.total/receipts.pageSize)} 页</span><Button size="sm" disabled={page>=Math.ceil(receipts.total/receipts.pageSize)} onClick={()=>setPage(value=>value+1)}>下一页</Button></div>}
     </section>
    </>}
   </section>
  </div>
 </Modal>;
}
