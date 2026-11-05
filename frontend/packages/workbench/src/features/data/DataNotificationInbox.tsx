import React,{useEffect,useState} from 'react';
import type {DataNotification,DataNotificationList,DataService} from '../../contracts/data.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {dataDate,dataNumber} from './DataAssetViews';
import {DcTag} from './DataCenterUI';
import {integrationError} from './DataIntegrationViews';

const kindLabel=(value:string)=>({'run-failed':'运行失败','dataset-stale':'数据过期','quality-failed':'质量失败'} as Record<string,string>)[value]??value;
const statusLabel=(value:string)=>({unread:'未读',read:'已读',dismissed:'已忽略'} as Record<string,string>)[value]??value;

function detailSummary(item:DataNotification):string{
  const detail=item.detail;
  if(item.kind==='run-failed')return [
    String(detail.runKind??''),String(detail.code??''),
    detail.partitionKey?`分区 ${String(detail.partitionKey)}`:'',
    Number(detail.failures)>1?`累计 ${dataNumber(Number(detail.failures))} 次`:'',
    detail.lastFailedAt?`最近 ${dataDate(String(detail.lastFailedAt))}`:'',
  ].filter(Boolean).join(' · ');
  if(item.kind==='quality-failed')return [
    `问题 ${dataNumber(Number(detail.issueCount??0))}${detail.truncated?'（已截断）':''}`,
    `规则 ${String(detail.ruleVersion??'').slice(0,12)}`,
    detail.structureVersion!==undefined?`结构 v${dataNumber(Number(detail.structureVersion))}`:'',
  ].filter(Boolean).join(' · ');
  return [
    detail.lastSuccessAt?`最近成功 ${dataDate(String(detail.lastSuccessAt))}`:'尚无成功运行',
    `已 ${dataNumber(Number(detail.ageMinutes??0))} 分钟`,
    `阈值 ${dataNumber(Number(detail.thresholdMinutes??0))} 分钟`,
    detail.thresholdSource==='slo-freshness'?'来自 SLO':'来自调度间隔',
  ].join(' · ');
}

/** In-app notification inbox embedded in the run center; `none` settings mean the server has no rows. */
export function DataNotificationInbox({service,onOpenRun,onOpenDataset}:{service:DataService;onOpenRun?:(id:string)=>void;onOpenDataset?:(id:string)=>void}){
  const {Button}=useWorkbenchUI();
  const supported=typeof service.notifications==='function';
  const [epoch,setEpoch]=useState(0),[filter,setFilter]=useState<'unread'|'all'>('unread');
  const [state,setState]=useState<{owner:DataService;epoch:number;value?:DataNotificationList;error?:string}|null>(null);
  const [action,setAction]=useState<{owner:DataService;busy?:string;error?:string;notice?:string}|null>(null);
  const current=state?.owner===service&&state.epoch===epoch?state:null,currentAction=action?.owner===service?action:null;
  useEffect(()=>{
    if(!supported)return;const abort=new AbortController();setState({owner:service,epoch});
    void service.notifications!({limit:50,...(filter==='unread'?{status:'unread' as const}:{})},abort.signal).then(value=>{if(!abort.signal.aborted)setState({owner:service,epoch,value});},error=>{if(!abort.signal.aborted)setState({owner:service,epoch,error:integrationError(error)});});
    return()=>abort.abort();
  },[service,epoch,filter,supported]);
  async function read(item:DataNotification){
    if(!supported||!service.readNotification||currentAction?.busy)return;setAction({owner:service,busy:'read:'+item.id});
    try{await service.readNotification(item.id);setAction({owner:service,notice:'已标记为已读。'});setEpoch(value=>value+1);}catch(error){setAction({owner:service,error:integrationError(error)});}
  }
  async function readAll(){
    if(!supported||!service.readAllNotifications||currentAction?.busy)return;setAction({owner:service,busy:'read-all'});
    try{const result=await service.readAllNotifications();setAction({owner:service,notice:`已将 ${dataNumber(result.read)} 条通知标记为已读。`});setEpoch(value=>value+1);}catch(error){setAction({owner:service,error:integrationError(error)});}
  }
  async function dismiss(item:DataNotification){
    if(!supported||!service.dismissNotification||currentAction?.busy)return;setAction({owner:service,busy:'dismiss:'+item.id});
    try{await service.dismissNotification(item.id);setAction({owner:service,notice:'已忽略该通知；记录仍保留在事件证据中。'});setEpoch(value=>value+1);}catch(error){setAction({owner:service,error:integrationError(error)});}
  }
  const unread=current?.value?.unreadCount??0;
  return <section className="moo-dc-panel" aria-label="通知收件箱">
    <h2>通知收件箱 {unread>0&&<DcTag tone="warning">未读 {dataNumber(unread)}</DcTag>}</h2>
    <p className="moo-data-muted">运行失败、质量评估未通过与数据过期只写入应用内通知；通知只含标识、计数与错误摘要，不含源数据或凭据。</p>
    {!supported&&<p role="status" className="moo-data-muted">当前数据服务未提供通知收件箱接口。</p>}
    {supported&&<>
      <div className="moo-data-inline-actions">
        <Button size="sm" variant={filter==='unread'?'primary':'ghost'} aria-pressed={filter==='unread'} onClick={()=>setFilter('unread')}>未读</Button>
        <Button size="sm" variant={filter==='all'?'primary':'ghost'} aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>全部</Button>
        <Button size="sm" variant="outline" onClick={()=>setEpoch(value=>value+1)}>刷新</Button>
        <Button size="sm" variant="outline" disabled={Boolean(currentAction?.busy)||unread===0} onClick={()=>void readAll()}>全部标记已读</Button>
      </div>
      {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}{currentAction?.error&&<p role="alert" className="moo-data-error">{currentAction.error}</p>}{currentAction?.notice&&<p role="status">{currentAction.notice}</p>}
      {current?.value&&current.value.staleCheck.enabled===false&&<p role="status" className="moo-data-muted">数据过期扫描 worker 未启用（notifications.staleCheck.enabled=false）：不会自动产生“数据过期”通知。</p>}
      {!current&&<p role="status">正在读取通知…</p>}
      {current?.value&&(current.value.items.length?<ul className="moo-dc-run-list">{current.value.items.map(item=><li key={item.id}>
        <span className="moo-dc-run-title"><strong>{item.title}</strong><small>{kindLabel(item.kind)} · {statusLabel(item.status)} · {dataDate(item.createdAt)}</small></span>
        <DcTag tone={item.severity==='critical'?'warning':'neutral'}>{item.severity==='critical'?'严重':'提醒'}</DcTag>
        <span className="moo-dc-run-meta">{detailSummary(item)}</span>
        {item.datasetId&&onOpenDataset&&<Button size="sm" variant="ghost" onClick={()=>onOpenDataset(item.datasetId!)}>查看数据集</Button>}
        {item.runId&&onOpenRun&&<Button size="sm" variant="ghost" onClick={()=>onOpenRun(item.runId!)}>查看运行</Button>}
        {item.status==='unread'&&<Button size="sm" variant="outline" disabled={Boolean(currentAction?.busy)} onClick={()=>void read(item)}>标记已读</Button>}
        {item.status!=='dismissed'&&<Button size="sm" variant="ghost" disabled={Boolean(currentAction?.busy)} onClick={()=>void dismiss(item)}>忽略</Button>}
      </li>)}</ul>:<p role="status">{filter==='unread'?'没有未读通知。':'还没有通知记录。'}{unread===0&&filter==='all'?' 共享配置 notification=none 时不会写入通知。':''}</p>)}
    </>}
  </section>;
}
