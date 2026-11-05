import React,{useEffect,useState} from 'react';
import type {DataEventDetail,DataEventList,DataEventListItem,DataIntegrationService} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {integrationError} from './DataIntegrationViews';
import {dataDate,dataNumber} from './DataAssetViews';
import {DcTag} from './DataCenterUI';

const typeLabel=(value:string)=>({START:'开始',RUNNING:'执行中',COMPLETE:'完成',FAIL:'失败',ABORT:'中止',DATASET:'数据集变更'} as Record<string,string>)[value]??value;
const statusLabel=(value:string)=>({pending:'待投递',delivered:'已投递',failed:'投递失败'} as Record<string,string>)[value]??value;
const aggregateLabel=(value:string)=>({run:'运行',dataset:'数据集',backfill:'回填'} as Record<string,string>)[value]??value;
const tone=(status:string):'good'|'warning'|'neutral'=>status==='delivered'?'good':status==='failed'?'warning':'neutral';
const replayable=(item:Pick<DataEventListItem,'status'|'replays'>)=>item.status!=='pending'&&item.replays<3;

/**
 * Event export surface in the run center. The list never carries payloads; the detail read is a
 * separate request. Replay is an explicit operator action bounded to three times per event.
 */
export function DataEventPanel({integration,onOpenRun,onOpenDataset}:{integration:DataIntegrationService;onOpenRun?:(id:string)=>void;onOpenDataset?:(id:string)=>void}){
  const {Button}=useWorkbenchUI();
  const [epoch,setEpoch]=useState(0);
  const [list,setList]=useState<{owner:DataIntegrationService;epoch:number;value?:DataEventList;error?:string}|null>(null);
  const [selected,setSelected]=useState<{owner:DataIntegrationService;id:string;value?:DataEventDetail;error?:string;busy?:boolean}|null>(null);
  const [action,setAction]=useState<{owner:DataIntegrationService;busy?:boolean;error?:string;notice?:string}|null>(null);
  const currentList=list?.owner===integration&&list.epoch===epoch?list:null;
  const currentSelected=selected?.owner===integration?selected:null,currentAction=action?.owner===integration?action:null;
  useEffect(()=>{
    const abort=new AbortController();setList({owner:integration,epoch});
    void integration.events({limit:20},abort.signal).then(value=>{if(!abort.signal.aborted)setList({owner:integration,epoch,value});},error=>{if(!abort.signal.aborted)setList({owner:integration,epoch,error:integrationError(error)});});
    return()=>abort.abort();
  },[integration,epoch]);
  useEffect(()=>{setSelected(null);setAction(null);},[integration]);
  async function open(item:DataEventListItem){
    setSelected({owner:integration,id:item.id,busy:true});
    try{const value=await integration.event(item.id);setSelected({owner:integration,id:item.id,value});}
    catch(error){setSelected({owner:integration,id:item.id,error:integrationError(error)});}
  }
  async function replay(item:DataEventListItem){
    if(currentAction?.busy)return;setAction({owner:integration,busy:true});
    try{
      const value=await integration.replayEvent(item.id);
      setSelected({owner:integration,id:item.id,value});
      setAction({owner:integration,notice:`事件已重新排队（第 ${dataNumber(value.replays)} / 3 次重放）。`});
      setEpoch(value=>value+1);
    }catch(error){setAction({owner:integration,error:integrationError(error)});}
  }
  const detailJson=currentSelected?.value?JSON.stringify(currentSelected.value.payload,null,2):'';
  return <section className="moo-dc-panel" aria-label="事件出口">
    <h2>事件出口</h2>
    <p className="moo-data-muted">数据运行、数据集保存与回填的 OpenLineage 兼容事件保存在数据中心的 outbox 中；列表不返回大 payload，详情与导出按需读取。</p>
    {currentList?.error&&<p role="alert" className="moo-data-error">{currentList.error}</p>}
    {currentList?.value&&<>
      {!currentList.value.relay.enabled&&<p role="status" className="moo-data-muted">事件 relay 未启用（events.relay.enabled=false）：事件已记录，但不会自动投递；可显式重放，或在运行配置中显式启用。</p>}
      {currentList.value.relay.enabled&&!currentList.value.relay.sinkConfigured&&<p role="status" className="moo-data-muted">relay 已启用但未配置 sink：仅作为内部事件总线标记为已投递，不对外发送 HTTP。</p>}
      {currentList.value.relay.enabled&&currentList.value.relay.sinkConfigured&&<p className="moo-dc-run-meta">relay 已启用 · 间隔 {dataNumber(currentList.value.relay.intervalMs)} ms · 每条最多 {dataNumber(currentList.value.relay.maxAttempts)} 次投递</p>}
      {currentAction?.error&&<p role="alert" className="moo-data-error">{currentAction.error}</p>}{currentAction?.notice&&<p role="status">{currentAction.notice}</p>}
      {currentList.value.items.length?<ul className="moo-dc-run-list">{currentList.value.items.map(item=><li key={item.id}>
        <button type="button" className="moo-dc-run-title" onClick={()=>void open(item)}><strong>{typeLabel(item.eventType)} · {aggregateLabel(item.aggregateKind)}</strong><small>{item.aggregateId} · {item.id}</small></button>
        <DcTag tone={tone(item.status)}>{statusLabel(item.status)}</DcTag>
        <span className="moo-dc-run-meta">尝试 {dataNumber(item.attempts)}{item.replays?` · 已重放 ${dataNumber(item.replays)} / 3`:''}</span>
        <time>{dataDate(item.occurredAt)}</time>
        {item.aggregateKind==='run'&&onOpenRun&&<Button size="sm" variant="ghost" onClick={()=>onOpenRun(item.aggregateId)}>查看运行</Button>}
        {item.aggregateKind==='dataset'&&onOpenDataset&&<Button size="sm" variant="ghost" onClick={()=>onOpenDataset(item.aggregateId)}>查看数据集</Button>}
        {replayable(item)&&<Button size="sm" variant="outline" disabled={Boolean(currentAction?.busy)} onClick={()=>void replay(item)}>重放事件</Button>}
      </li>)}</ul>:<p role="status">还没有事件记录。运行、保存数据集或创建回填后会在此出现。</p>}
      {currentList.value.nextCursor&&<p className="moo-data-muted">当前展示最近 20 条事件；更早的事件可通过导出接口按游标读取。</p>}
    </>}
    {!currentList&&<p role="status">正在读取事件…</p>}
    {currentSelected&&<div className="moo-data-contract" aria-label="事件详情">
      <h3>事件详情</h3>
      {currentSelected.busy&&<p role="status">正在读取完整事件…</p>}
      {currentSelected.error&&<p role="alert" className="moo-data-error">{currentSelected.error}</p>}
      {currentSelected.value&&<><dl className="moo-data-facts">
        <div><dt>事件</dt><dd>{typeLabel(currentSelected.value.eventType)} · {statusLabel(currentSelected.value.status)}</dd></div>
        <div><dt>聚合</dt><dd>{aggregateLabel(currentSelected.value.aggregateKind)} · {currentSelected.value.aggregateId}</dd></div>
        <div><dt>投递</dt><dd>{statusLabel(currentSelected.value.status)} · 尝试 {dataNumber(currentSelected.value.attempts)} · 重放 {dataNumber(currentSelected.value.replays)} / 3{currentSelected.value.lastError?` · ${currentSelected.value.lastError}`:''}</dd></div>
        <div><dt>时间</dt><dd>{dataDate(currentSelected.value.occurredAt)}{currentSelected.value.deliveredAt?` · 投递 ${dataDate(currentSelected.value.deliveredAt)}`:''}</dd></div>
      </dl>
      <details open={detailJson.length<=4000}><summary>OpenLineage JSON（只读）</summary><pre className="moo-data-event-payload">{detailJson}</pre></details>
      {replayable(currentSelected.value)&&<Button size="sm" variant="outline" disabled={Boolean(currentAction?.busy)} onClick={()=>void replay(currentSelected.value!)}>重放事件</Button>}
      </>}
    </div>}
  </section>;
}
