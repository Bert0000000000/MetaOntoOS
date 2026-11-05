import React,{useEffect,useRef,useState} from 'react';
import type {DataDatasetDetail,DataIntegrationService,DataSloEvaluationList} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {dataDate,dataNumber} from './DataAssetViews';
import {sloErrorMessage,sloMetricLabel,sloStatusLabel} from './DataIntegrationViews';

export function DataSloPanel({service,detail,onSaved}:{service:DataIntegrationService;detail:DataDatasetDetail;onSaved:(detail:DataDatasetDetail)=>void}){
  const {Button}=useWorkbenchUI(),dataset=detail.dataset,config=dataset.slo;
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [list,setList]=useState<{owner:DataIntegrationService;id:string;value?:DataSloEvaluationList;error?:string}|null>(null);
  const operation=useRef<AbortController|null>(null);
  const current=list?.owner===service&&list.id===dataset.id?list:null,latest=current?.value?.latest;
  useEffect(()=>()=>operation.current?.abort(),[service,dataset.id]);
  // The detail only carries the latest summary; the per-item evidence and history come from this read.
  useEffect(()=>{
    if(!config)return;
    const abort=new AbortController();
    void service.sloEvaluations(dataset.id,abort.signal).then(value=>{if(!abort.signal.aborted)setList({owner:service,id:dataset.id,value});},reason=>{if(!abort.signal.aborted)setList({owner:service,id:dataset.id,error:sloErrorMessage(reason)});});
    return()=>abort.abort();
  },[service,dataset.id,config,dataset.sloEvaluation?.evaluatedAt]);
  async function evaluate(){
    if(busy||!config)return;
    operation.current?.abort();const abort=new AbortController();operation.current=abort;setBusy(true);setError('');
    try{
      await service.runSloEvaluation(dataset.id,{revision:dataset.revision},abort.signal);
      if(abort.signal.aborted)return;
      const [next,history]=await Promise.all([service.getDataset(dataset.id,abort.signal),service.sloEvaluations(dataset.id,abort.signal)]);
      if(abort.signal.aborted)return;
      setList({owner:service,id:dataset.id,value:history});onSaved(next);
    }catch(reason){if(!abort.signal.aborted)setError(sloErrorMessage(reason));}
    finally{if(!abort.signal.aborted)setBusy(false);}
  }
  const configured=config?[config.freshness?1:0,config.volume?1:0,config.schema?1:0,config.quality?1:0].reduce<number>((total,value)=>total+value,0):0;
  return <section className="moo-data-slo" aria-label="资产级 SLO">
    <div className="moo-data-inline-actions"><h2>资产级 SLO</h2><span className="moo-data-muted">{config?'已配置 '+dataNumber(configured)+' 项':'未配置'}</span></div>
    {error&&<p role="alert" className="moo-data-error">{error}</p>}
    {!config?<p className="moo-data-muted">尚未配置资产级 SLO。可在“编辑数据集”中设置新鲜度、行数、结构与质量阈值；未配置的数据集完全跳过评估。</p>:<>
      <dl className="moo-data-facts">
        {config.freshness&&<div><dt>新鲜度上限</dt><dd>≤ {dataNumber(config.freshness.maxAgeMinutes)} 分钟</dd></div>}
        {config.volume&&<><div><dt>最小行数</dt><dd>≥ {dataNumber(config.volume.minRowsPerRun)} 行／次</dd></div><div><dt>允许下降</dt><dd>≤ {dataNumber(config.volume.maxDropPercent)}%</dd></div></>}
        {config.schema&&<div><dt>破坏性变更上限</dt><dd>≤ {dataNumber(config.schema.maxBreakingChanges)} 项</dd></div>}
        {config.quality&&<div><dt>质量问题上限</dt><dd>≤ {dataNumber(config.quality.maxIssueCount)} 个</dd></div>}
        <div><dt>最近评估</dt><dd>{dataset.sloEvaluation?sloStatusLabel(dataset.sloEvaluation.overall):'未评估'}</dd></div>
        <div><dt>评估时间</dt><dd>{dataset.sloEvaluation?dataDate(dataset.sloEvaluation.evaluatedAt):'尚未评估'}</dd></div>
        <div><dt>历史评估</dt><dd>{dataNumber(current?.value?.history.length??0)} 条</dd></div>
      </dl>
      {dataset.sloEvaluation?.stale&&<p role="alert" className="moo-data-error">SLO 阈值在最近一次评估后发生变化，该结果已过期（未评估不等于通过）。请重新评估。</p>}
      {!dataset.sloEvaluation&&<p className="moo-data-muted">尚未评估。未评估不等于通过；每个指标会给出 pass、fail 或 unknown 与依据。</p>}
      {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
      {latest&&<>
        <h3>逐项状态</h3>
        <ul className="moo-data-evidence">{latest.checks.map(item=><li key={item.kind}>
          <div className="moo-data-run-title"><strong>{sloMetricLabel(item.kind)}</strong><span>{sloStatusLabel(item.status)}</span></div>
          <p>{item.reason}</p>
          {item.runId&&<p className="moo-data-muted">来源运行 {item.runId}</p>}
        </li>)}</ul>
        {latest.comparison&&<p className="moo-data-muted">与上次比较：新增失败 {latest.comparison.newFailures.length?latest.comparison.newFailures.map(sloMetricLabel).join('、'):'无'} · 已解决 {latest.comparison.resolved.length?latest.comparison.resolved.map(sloMetricLabel).join('、'):'无'}</p>}
        <h3>最近评估历史</h3>
        {current?.value?.history.length?<ul className="moo-data-evidence">{current.value.history.slice(-5).reverse().map((item,index)=><li key={item.evaluatedAt+':'+index}>{dataDate(item.evaluatedAt)} · {sloStatusLabel(item.overall)}</li>)}</ul>:<p className="moo-data-muted">尚无评估历史。</p>}
      </>}
      <div className="moo-data-inline-actions"><Button variant="primary" disabled={busy||!detail.canManage} onClick={()=>void evaluate()}>{busy?'正在评估…':dataset.sloEvaluation?'重新评估':'运行 SLO 评估'}</Button>{!detail.canManage&&<span className="moo-data-muted">评估需要完整数据读写权限。</span>}</div>
      <p className="moo-data-scope">评估只读取当前可用运行、最近一次运行的契约/漂移证据与最近一次质量评估，不修改业务数据，也不阻断同步；阻断仍由质量策略与数据契约负责。结果保存在数据集配置中（最近一次 + 最多 20 条历史）。</p>
    </>}
  </section>;
}
