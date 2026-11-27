import React,{useEffect,useState} from 'react';
import type {DataIntegrationService,DataRunEvidence} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {integrationError} from './DataIntegrationViews';
import {dataDate,dataNumber} from './DataAssetViews';
import {DcTag} from './DataCenterUI';

const runStatusLabel=(value:string)=>({pending:'等待中',running:'进行中',succeeded:'已完成',failed:'未完成',cancelled:'已取消',interrupted:'已中断'} as Record<string,string>)[value]??value;
const resultLabel=({pass:'通过',fail:'未通过',unknown:'未知'} as Record<string,string>);
const eventLabel=(value:string)=>({START:'开始',RUNNING:'执行中',COMPLETE:'完成',FAIL:'失败',ABORT:'中止',DATASET:'数据集变更'} as Record<string,string>)[value]??value;

/**
 * Read-only run detail for the run center. Every number comes from evidence already stored with
 * the run/dataset; this panel never triggers a run, a quality check or an SLO evaluation.
 */
export function DataRunEvidencePanel({service,runId,onOpenDataset,onOpenBackfill,onClose}:{service:DataIntegrationService;runId:string;onOpenDataset?:(id:string)=>void;onOpenBackfill?:(id:string)=>void;onClose?:()=>void}){
  const {Button}=useWorkbenchUI(),supported=typeof service.runEvidence==='function';
  const [epoch,setEpoch]=useState(0);
  const [state,setState]=useState<{owner:DataIntegrationService;id:string;epoch:number;value?:DataRunEvidence;error?:string}|null>(null);
  const current=state?.owner===service&&state.id===runId&&state.epoch===epoch?state:null;
  useEffect(()=>{
    if(!supported)return;const abort=new AbortController();setState({owner:service,id:runId,epoch});
    void service.runEvidence!(runId,abort.signal).then(value=>{if(!abort.signal.aborted)setState({owner:service,id:runId,epoch,value});},error=>{if(!abort.signal.aborted)setState({owner:service,id:runId,epoch,error:integrationError(error)});});
    return()=>abort.abort();
  },[service,runId,epoch,supported]);
  const value=current?.value;
  return <section className="moo-dc-panel" aria-label="运行证据详情">
    <header className="moo-dc-page-head"><div><p className="moo-dc-eyebrow">运行中心 / 运行证据</p><h2>{value?.dataset.name??'运行详情'}</h2><p className="moo-dc-description">只读汇总运行检查点、数据集状态、质量/SLO 摘要与关联事件；不会重新执行或改写任何结果。</p></div><div className="moo-dc-page-actions"><Button size="sm" variant="outline" onClick={()=>setEpoch(v=>v+1)}>刷新证据</Button>{value&&onOpenDataset&&<Button size="sm" variant="ghost" onClick={()=>onOpenDataset(value.dataset.id)}>打开数据集</Button>}{onClose&&<Button size="sm" variant="ghost" onClick={onClose}>收起运行详情</Button>}</div></header>
    {!supported&&<p role="status" className="moo-data-muted">当前数据服务未提供运行证据接口。</p>}
    {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
    {!current&&supported&&<p role="status">正在读取运行证据…</p>}
    {value&&<>
      <dl className="moo-data-facts">
        <div><dt>运行</dt><dd>{value.run.id} · {value.run.kind==='sync'?'同步副本':'按需查询'} · {runStatusLabel(value.run.status)}</dd></div>
        <div><dt>数据</dt><dd>{value.dataset.name} · 修订 {dataNumber(value.dataset.revision)} · {value.dataset.status==='active'?'启用':'停用'} · {value.dataset.mode==='copy'?'副本':'按需'}</dd></div>
        <div><dt>批次</dt><dd>{value.run.batchId??'—'} · 耗时 {dataNumber(value.run.durationMs??0)} ms</dd></div>
        <div><dt>时间</dt><dd>开始 {dataDate(value.run.startedAt)} · 结束 {value.run.finishedAt?dataDate(value.run.finishedAt):'尚未结束'}</dd></div>
        <div><dt>数据量</dt><dd>{dataNumber(value.run.rowCount??0)} 条 · {dataNumber(value.run.pageCount??0)} 页 · 分区 {value.run.partitionKey??'无'} · {value.run.complete?'完整':'不完整（不替换可用版本）'}</dd></div>
        <div><dt>来源快照</dt><dd>{value.run.sourceSnapshot?<>{value.run.sourceSnapshot.sourceId} · 来源修订 {dataNumber(value.run.sourceSnapshot.sourceRevision??0)} · 数据集修订 {dataNumber(value.run.sourceSnapshot.datasetRevision??0)} · {value.run.sourceSnapshot.mode==='copy'?'副本':'按需'} · {dataNumber(value.run.sourceSnapshot.fieldCount??0)} 字段/{dataNumber(value.run.sourceSnapshot.columnCount??0)} 列 · 摘要 {(value.run.sourceSnapshot.digest??'').slice(0,12)}…</>:'旧记录无来源快照'}</dd></div>
        <div><dt>检查点</dt><dd>{value.checkpoint?<>第 {dataNumber(value.checkpoint.index??0)} 页{value.checkpoint.incrementalRows!=null?` · 增量 ${dataNumber(value.checkpoint.incrementalRows)} 条`:''}{value.checkpoint.contractResult?` · 契约 ${value.checkpoint.contractResult}`:''}{value.checkpoint.driftBlocking!=null?` · 结构漂移${value.checkpoint.driftBlocking?'阻断':'未阻断'}`:''}</>:'旧记录无检查点'}</dd></div>
        <div><dt>结果</dt><dd>{value.run.error?`${value.run.error.code} · ${value.run.error.message}`:runStatusLabel(value.run.status)}</dd></div>
        <div><dt>可用版本</dt><dd>当前运行 {value.dataset.currentRunId??'无'} · 最近查询 {value.dataset.lastQueryRunId??'无'} · {dataNumber(value.dataset.rowCount)} 条 · 更新 {dataDate(value.dataset.updatedAt)}</dd></div>
      </dl>
      <h3>质量与 SLO 摘要</h3>
      {value.quality?<p className="moo-dc-run-meta">质量 {value.quality.status==='passed'?'通过':'未通过'} · 问题 {dataNumber(value.quality.issueCount)}{value.quality.truncated?'（截断）':''} · 失败规则 {dataNumber(value.quality.failedRules)} / {dataNumber(value.quality.ruleCount)} · 评估 {dataDate(value.quality.evaluatedAt)}{value.quality.stale?' · 规则/结构已变化':''}</p>:<p role="status" className="moo-data-muted">此数据集尚未完成质量评估。</p>}
      {value.slo?<p className="moo-dc-run-meta">SLO {resultLabel[value.slo.overall]??value.slo.overall} · 评估 {dataDate(value.slo.evaluatedAt)}{value.slo.stale?' · 配置已变化':''}</p>:<p role="status" className="moo-data-muted">此数据集尚未配置或评估资产级 SLO。</p>}
      <h3>关联事件与回填</h3>
      <p className="moo-dc-run-meta">{value.backfillId?<>回填 <button type="button" className="moo-dc-run-title" onClick={()=>onOpenBackfill?.(value.backfillId!)}>{value.backfillId}</button></>:'此运行不属于任何回填请求。'}</p>
      {value.events.length?<ul className="moo-dc-run-list">{value.events.map(event=><li key={event.id}><span className="moo-dc-run-title"><strong>{eventLabel(event.eventType)}</strong><small>{event.id}</small></span><DcTag tone={event.status==='delivered'?'good':event.status==='failed'?'warning':'neutral'}>{event.status==='pending'?'待投递':event.status==='delivered'?'已投递':'投递失败'}</DcTag><time>{dataDate(event.occurredAt)}</time></li>)}</ul>:<p role="status" className="moo-data-muted">此运行还没有事件记录（事件 relay 未启用时事件仍会保存在 outbox）。</p>}
    </>}
  </section>;
}
