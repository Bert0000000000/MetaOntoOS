import React,{useEffect,useState} from 'react';
import type {DataService} from '../../contracts/data.ts';
import type {ModelDefinition} from '../../contracts/ontology-kernel.ts';
import type {DataModelImpact} from '../../contracts/data-impact.ts';

type State={key:string;status:'loading'|'ready'|'error'|'unavailable';value?:DataModelImpact;error?:string};
/** Internal codes the host may leave in a failure body; they mean nothing to a publisher. */
const INTERNAL_CODES=/\b(PERSONAL_RUNTIME_UNAVAILABLE|NATIVE_METHOD_FORBIDDEN|NATIVE_STREAM_FORBIDDEN|DATA_API_UNAVAILABLE|EXPERIMENTAL_ROUTE_UNAVAILABLE|ACCOUNT_CHANGED)\b/g;
/**
 * One sentence, one full stop, no internal vocabulary (#92 D4). The gateway and the data service
 * each append their own punctuation, and a host-level rejection used to arrive as
 * "当前个人工作台请求无法完成，请重试。", so the panel rendered "…请重试。。".
 */
export function impactFailureText(raw:unknown):string{
 const text=typeof raw==='string'?raw.replace(INTERNAL_CODES,'').replace(/\s+/g,' ').trim():'';
 const trimmed=text.replace(/[。.；;，,\s]+$/,'');
 return trimmed||'未返回具体原因';
}
/**
 * Read-only data center consumer impact summary for one candidate model version.
 *
 * The summary comes from `POST /api/data/impact/model`; nothing is persisted. When the data center
 * contract is not wired this component shows an explicit not-connected state instead of a number,
 * and an empty breaking list always keeps its analysis scope/consumer evidence visible.
 */

const breakingKindLabels:Record<string,string>={ 'property-removed':'属性被移除','relation-removed':'关系被移除','object-removed':'对象被移除','object-type-removed':'对象类型被移除' };
const collectionLabels:Record<string,string>={ property:'属性',relation:'关系',object:'对象类型' };
const additiveKindLabels:Record<string,string>={ 'property-added':'新增属性','relation-added':'新增关系','object-added':'新增对象','object-type-added':'新增对象类型' };
const consumerKindLabels:Record<string,string>={ 'application-action':'应用动作','application-flow':'应用流程','semantic-query':'语义查询',mapping:'映射运行','data-service':'数据服务' };
const readable=(labels:Record<string,string>,kind:string)=>labels[kind]??kind;
const warningGuidance:Record<string,string>={
 NO_MAPPING_RUNS:'当前分析范围内没有引用该模型的映射运行；这不等于不存在其他已登记或外部消费者。',
 MAPPING_RUNS_TRUNCATED:'映射运行数量超过分析上限，只分析了最近的一部分运行。',
 APPLICATION_SCAN_UNAVAILABLE:'候选模型缺少编排来源信息，应用动作与流程未纳入本次分析。',
 APPLICATION_SCAN_TRUNCATED:'应用动作或流程数量超过分析上限，只纳入了一部分。',
 BASELINE_UNAVAILABLE:'当前模型没有已发布的生效版本，breaking 分析以候选定义自身为基线。',
 KERNEL_UNAVAILABLE:'语义内核读取失败，对象、关系与消费者清单可能不完整。',
 CONSUMERS_TRUNCATED:'消费者数量超过返回上限，仅列出前一部分。',
 WARNINGS_TRUNCATED:'提示条数超过返回上限，仅列出前一部分。',
};
/** Turn a raw warning like "CODE: detail" into a publisher-facing sentence; keep the raw code in the technical fold. */
export function impactWarningPresentation(raw:string):{title:string;raw:string;technical:boolean}{
 const code=raw.split(':',1)[0]?.trim()??'';
 const label=warningGuidance[code];
 return label?{title:label,raw,technical:true}:{title:raw,raw,technical:false};
}
const technicalDetail=(children:React.ReactNode)=><details className="moo-model-impact-technical"><summary>技术详情</summary>{children}</details>;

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
 if(current.status==='error')return <p role="alert" className="moo-object-error" data-testid="data-center-model-impact-error">影响摘要读取失败：{impactFailureText(current.error)}。可重新打开本面板重试；发布前请在数据中心「业务关联」核对映射运行与应用动作。</p>;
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
  {impact.breaking.length===0?<p role="status">当前分析范围内没有已登记映射运行会被此候选定义破坏；这不代表不存在未登记消费者，请结合下方范围与提示核对。</p>:<ul className="moo-model-impact-breaking">{impact.breaking.map((item,index)=><li key={item.runId+':'+item.collection+':'+item.item+':'+index}><strong>{item.assetName}</strong> · {item.typeId} / {item.item}<p>{readable(breakingKindLabels,item.kind)}{collectionLabels[item.collection]?` · 涉及${collectionLabels[item.collection]}`:''}</p>{technicalDetail(<><code>{item.kind}</code><p>{item.reason}</p></>)}</li>)}</ul>}
  {impact.additive.length>0&&<details><summary>新增定义（{impact.additive.length} 项）</summary><ul>{impact.additive.map((item,index)=><li key={item.collection+':'+item.item+':'+index}>{readable(additiveKindLabels,item.kind)} · {item.item}{technicalDetail(<><code>{item.kind}</code><p>{item.reason}</p></>)}</li>)}</ul></details>}
  <h4>消费者（{consumers.length} 项）</h4>
  {consumers.length===0?<p role="status">当前分析范围内没有可登记的消费者；这只表示没有已登记的映射运行、应用动作或数据服务引用，不代表不存在外部消费者。</p>:<ul className="moo-model-impact-consumers">{consumers.map((consumer,index)=><li key={consumer.kind+':'+consumer.id+':'+index}><strong>{readable(consumerKindLabels,consumer.kind)}</strong> · {consumer.name}<p>{consumer.evidence}</p>{technicalDetail(<code>{consumer.kind}</code>)}</li>)}</ul>}
  {impact.incomplete.warnings.length>0&&<section aria-label="影响摘要不完整提示"><h4>不完整/截断提示</h4><ul>{impact.incomplete.warnings.map((warning,index)=>{const note=impactWarningPresentation(warning);return <li key={index}><span>{note.title}</span>{note.technical&&technicalDetail(<code>{note.raw}</code>)}</li>;})}</ul></section>}
  <p className="moo-object-muted">只读分析，不写库；生成于 {new Date(impact.generatedAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}。</p>
 </div>;
}
