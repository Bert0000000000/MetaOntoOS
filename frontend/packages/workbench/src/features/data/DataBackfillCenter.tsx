import React,{useEffect,useState} from 'react';
import type {DataBackfill,DataBackfillList,DataIntegrationService} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {integrationError} from './DataIntegrationViews';
import {dataDate,dataNumber} from './DataAssetViews';
import {DcTag} from './DataCenterUI';

const stateLabel=(value:string)=>({queued:'待执行',running:'执行中',succeeded:'已完成',failed:'有失败分区',cancelled:'已取消'} as Record<string,string>)[value]??value;
const partitionLabel=(value:string)=>({queued:'待执行',running:'更新中',succeeded:'已完成',failed:'失败',cancelled:'已取消'} as Record<string,string>)[value]??value;
const tone=(value:string):'good'|'warning'|'neutral'=>value==='succeeded'?'good':value==='failed'||value==='cancelled'?'warning':'neutral';

/** Cross-dataset backfill list in the run center; reuses the per-request cancel/retry contract. */
export function DataBackfillCenter({service,onOpenDataset,onOpenRun}:{service:DataIntegrationService;onOpenDataset?:(id:string)=>void;onOpenRun?:(id:string)=>void}){
  const {Button}=useWorkbenchUI(),supported=typeof service.allBackfills==='function';
  const [page,setPage]=useState(1),[epoch,setEpoch]=useState(0),[selected,setSelected]=useState<DataBackfill|null>(null);
  const [state,setState]=useState<{owner:DataIntegrationService;page:number;epoch:number;value?:DataBackfillList;error?:string}|null>(null);
  const [action,setAction]=useState<{owner:DataIntegrationService;busy?:string;error?:string;notice?:string}|null>(null);
  const current=state?.owner===service&&state.page===page&&state.epoch===epoch?state:null,currentAction=action?.owner===service?action:null;
  useEffect(()=>{
    if(!supported)return;const abort=new AbortController();setState({owner:service,page,epoch});
    void service.allBackfills!({page,pageSize:20},abort.signal).then(value=>{if(!abort.signal.aborted)setState({owner:service,page,epoch,value});},error=>{if(!abort.signal.aborted)setState({owner:service,page,epoch,error:integrationError(error)});});
    return()=>abort.abort();
  },[service,page,epoch,supported]);
  async function act(verb:'cancel'|'retry',backfill:DataBackfill){
    if(currentAction?.busy)return;setAction({owner:service,busy:verb+':'+backfill.id});
    try{
      const value=await(verb==='cancel'?service.cancelBackfill(backfill.id):service.retryBackfill(backfill.id));
      setSelected(value);setAction({owner:service,notice:verb==='cancel'?'已取消待执行分区；执行中的分区经既有运行取消语义中止。':'失败分区已重新排队，将串行重试。'});setEpoch(v=>v+1);
    }catch(error){setAction({owner:service,error:integrationError(error)});}
  }
  return <section className="moo-dc-panel" aria-label="跨数据集回填">
    <h2>回填请求</h2>
    <p className="moo-data-muted">跨数据集查看按日回填：每个分区独立成功/失败，失败分区可显式重试；回填只保存编排证据，不保存业务行。</p>
    {!supported&&<p role="status" className="moo-data-muted">当前数据服务未提供跨数据集回填列表。</p>}
    {supported&&<>
      <div className="moo-data-inline-actions"><Button size="sm" variant="outline" onClick={()=>setEpoch(v=>v+1)}>刷新回填</Button></div>
      {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}{currentAction?.error&&<p role="alert" className="moo-data-error">{currentAction.error}</p>}{currentAction?.notice&&<p role="status">{currentAction.notice}</p>}
      {!current&&<p role="status">正在读取回填请求…</p>}
      {current?.value&&(current.value.items.length?<ul className="moo-dc-run-list">{current.value.items.map(item=><li key={item.id}>
        <button type="button" className="moo-dc-run-title" onClick={()=>setSelected(item)}><strong>{item.startDate} → {item.endDate}</strong><small>{item.datasetId.slice(0,12)}… · {dataNumber(item.plan.length)} 个分区 · {item.id}</small></button>
        <DcTag tone={tone(item.state)}>{stateLabel(item.state)}</DcTag>
        <span className="moo-dc-run-meta">成功 {dataNumber(item.counts.succeeded)} · 失败 {dataNumber(item.counts.failed)} · 待执行 {dataNumber(item.counts.queued+item.counts.running)}{item.state==='cancelled'?` · 已取消 ${dataNumber(item.counts.cancelled)}`:''} · {dataDate(item.createdAt)}</span>
        {onOpenDataset&&<Button size="sm" variant="ghost" onClick={()=>onOpenDataset(item.datasetId)}>查看数据集</Button>}
        {(item.state==='queued'||item.state==='running')&&<Button size="sm" variant="outline" disabled={Boolean(currentAction?.busy)} onClick={()=>void act('cancel',item)}>取消</Button>}
        {item.state==='failed'&&<Button size="sm" variant="outline" disabled={Boolean(currentAction?.busy)} onClick={()=>void act('retry',item)}>重试失败分区</Button>}
      </li>)}</ul>:<p role="status">还没有回填请求。配置分区后在数据集详情中创建回填。</p>)}
      {current?.value&&current.value.total>current.value.pageSize&&<nav aria-label="回填分页"><Button size="sm" variant="outline" disabled={page<=1} onClick={()=>setPage(v=>v-1)}>上一页</Button><span>第 {dataNumber(page)} 页 · 共 {dataNumber(current.value.total)} 项</span><Button size="sm" variant="outline" disabled={page*current.value.pageSize>=current.value.total} onClick={()=>setPage(v=>v+1)}>下一页</Button></nav>}
    </>}
    {selected&&<div className="moo-data-contract" aria-label="回填详情"><h3>回填详情 · {stateLabel(selected.state)}</h3><dl className="moo-data-facts"><div><dt>范围</dt><dd>{selected.startDate} → {selected.endDate}（不包含）</dd></div><div><dt>请求</dt><dd>{selected.requestId}</dd></div><div><dt>数据集</dt><dd>{selected.datasetId}</dd></div></dl><ul className="moo-dc-run-list">{selected.summary.map(item=><li key={item.key}><span className="moo-dc-run-title"><strong>{item.key}</strong><small>第 {dataNumber(item.attempt+1)} 次尝试</small></span><DcTag tone={tone(item.status)}>{partitionLabel(item.status)}</DcTag><span className="moo-dc-run-meta">{item.rowCount!==null?`${dataNumber(item.rowCount)} 条`:''}{item.status==='succeeded'&&item.rowCount===0?'空分区（成功）':''}{item.errorCode?` · ${item.errorCode}`:''}</span>{item.runId&&onOpenRun&&<Button size="sm" variant="ghost" onClick={()=>onOpenRun(item.runId!)}>查看运行</Button>}</li>)}</ul><Button size="sm" variant="ghost" onClick={()=>setSelected(null)}>收起详情</Button></div>}
  </section>;
}
