import React,{useEffect,useState} from 'react';
import type {DataService} from '../../contracts/data.ts';
import type {ModelDefinition} from '../../contracts/ontology-kernel.ts';
import type {DataModelImpact} from '../../contracts/data-impact.ts';

type State={key:string;status:'loading'|'ready'|'error'|'unavailable';value?:DataModelImpact;error?:string};
/**
 * Read-only data center consumer impact summary for one candidate model version.
 *
 * The summary comes from `POST /api/data/impact/model`; nothing is persisted. When the data center
 * contract is not wired this component shows an explicit not-connected state instead of a number,
 * and an empty breaking list always keeps its analysis scope/consumer evidence visible.
 */
export function DataCenterModelImpact({service,modelId,version,candidateDefinition}:{service?:DataService;modelId:string;version:string;candidateDefinition?:ModelDefinition}){
 const key=JSON.stringify([modelId,version]);
 const [state,setState]=useState<State>({key,status:'loading'});
 useEffect(()=>{
  if(!service?.modelImpact||!candidateDefinition||!modelId||!version){setState({key,status:'unavailable'});return;}
  const abort=new AbortController();let active=true;
  setState({key,status:'loading'});
  void service.modelImpact({modelId,version,candidateDefinition},abort.signal).then(value=>{
   if(active)setState({key,status:'ready',value});
  },error=>{
   if(!active||(error as {name?:string})?.name==='AbortError')return;
   setState({key,status:'error',error:error instanceof Error?error.message:'影响摘要读取失败。'});
  });
  return()=>{active=false;abort.abort();};
 },[service,key,modelId,version,candidateDefinition]);
 if(!service?.modelImpact)return <p className="moo-object-muted" role="status">数据中心影响分析接口尚未接入；发布前请到数据中心核对映射运行、应用动作与 AI 工具引用。本面板不显示 0 或伪造影响数字。</p>;
 if(!candidateDefinition||!modelId||!version)return <p className="moo-object-muted" role="status">缺少当前模型草稿标识，无法生成模型级影响摘要；请先打开模型草稿。</p>;
 const current=state.key===key?state:null;
 if(!current||current.status==='loading')return <p role="status">正在读取数据中心消费者影响摘要…</p>;
 if(current.status==='error')return <p role="alert" className="moo-object-error">影响摘要读取失败：{current.error}。发布前请到数据中心核对映射运行与应用动作。</p>;
 const impact=current.value;
 if(!impact)return <p role="status">正在读取数据中心消费者影响摘要…</p>;
 const consumers=[...impact.consumers.applicationActions,...impact.consumers.applicationFlows,...impact.consumers.semanticQueries,...(impact.consumers.dataServices??[]),...impact.consumers.mappings];
 return <div className="moo-model-impact" data-testid="data-center-model-impact">
  <dl className="moo-mapping-facts">
   <div><dt>候选版本</dt><dd>{impact.model.version}</dd></div>
   <div><dt>分析范围</dt><dd>{impact.scope.assets} 个数据资产 · {impact.scope.runs} 个映射运行{impact.scope.truncated?' · 已截断（仅最近 200 次）':''}</dd></div>
   <div><dt>Breaking</dt><dd>{impact.breaking.length} 项</dd></div>
   <div><dt>新增定义</dt><dd>{impact.additive.length} 项</dd></div>
  </dl>
  <h4>Breaking 清单</h4>
  {impact.breaking.length===0?<p role="status">当前分析范围内没有已登记映射运行会被此候选定义破坏；这不代表不存在未登记消费者，请结合下方范围与提示核对。</p>:<ul className="moo-model-impact-breaking">{impact.breaking.map((item,index)=><li key={item.runId+':'+item.collection+':'+item.item+':'+index}><strong>{item.assetName}</strong> · {item.typeId} / {item.item}<p>{item.kind}：{item.reason}</p></li>)}</ul>}
  {impact.additive.length>0&&<details><summary>新增定义（{impact.additive.length} 项）</summary><ul>{impact.additive.map((item,index)=><li key={item.collection+':'+item.item+':'+index}>{item.kind} · {item.item}<p>{item.reason}</p></li>)}</ul></details>}
  <h4>消费者（{consumers.length} 项）</h4>
  {consumers.length===0?<p role="status">当前分析范围内没有可登记的消费者；这只表示没有已登记的映射运行、应用动作或数据服务引用，不代表不存在外部消费者。</p>:<ul className="moo-model-impact-consumers">{consumers.map((consumer,index)=><li key={consumer.kind+':'+consumer.id+':'+index}><strong>{consumer.kind}</strong> · {consumer.name}<p>{consumer.evidence}</p></li>)}</ul>}
  {impact.incomplete.warnings.length>0&&<section aria-label="影响摘要不完整提示"><h4>不完整/截断提示</h4><ul>{impact.incomplete.warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul></section>}
  <p className="moo-object-muted">只读分析，不写库；生成于 {new Date(impact.generatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}。</p>
 </div>;
}
