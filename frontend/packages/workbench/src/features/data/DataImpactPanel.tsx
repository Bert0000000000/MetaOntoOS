import React,{useEffect,useId,useState} from 'react';
import type {DataService} from '../../contracts/data.ts';
import type {DataImpactAnalysis,DataImpactConsumerKind} from '../../contracts/data-impact.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';

const consumerKindText:Record<DataImpactConsumerKind,string>={
 'application-action':'应用动作','application-flow':'应用流程','semantic-query':'语义对象查询','data-service':'数据服务订阅','mapping':'其他映射运行',
};
const statusText=(value:string)=>({blocked:'检查未通过',ready:'待确认',committed:'已关联',rejected:'未提交',conflict:'有冲突',unknown:'结果未知',not_committed:'未提交'} as Record<string,string>)[value]??value;
const when=(value:string)=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('zh-CN'):'时间未知';
const message=(error:unknown)=>{
 const failure=error as {status?:number;code?:string};
 if(failure?.status===401)return '登录状态已失效，请重新登录后读取影响分析。';
 if(failure?.status===403)return '当前账号没有读取该资产影响分析的权限。';
 if(failure?.code==='IMPACT_ASSET_REQUIRED')return '该数据集包含多个工作表，请从具体数据资产进入影响分析。';
 return error instanceof Error?error.message:'影响分析暂不可用，请重试。';
};

/**
 * Asset-detail block. It only reads; a missing mapping/consumer list is a real result,
 * not an error and not a zero-impact claim.
 */
export function DataImpactPanel({service,assetId}:{service:DataService;assetId:string}){
 const {Button}=useWorkbenchUI(),headingId=useId();
 const [epoch,setEpoch]=useState(0);
 const [state,setState]=useState<{service:DataService;assetId:string;epoch:number;loading:boolean;value?:DataImpactAnalysis;error?:unknown}>({service,assetId,epoch,loading:true});
 useEffect(()=>{
  if(!service||typeof service.impact!=='function'){setState({service,assetId,epoch,loading:false,error:new Error('当前会话没有影响分析服务。')});return;}
  const abort=new AbortController();let active=true;
  setState({service,assetId,epoch,loading:true});
  void service.impact(assetId,{},abort.signal).then(value=>{
   if(active&&!abort.signal.aborted)setState({service,assetId,epoch,loading:false,value});
  },error=>{
   if(active&&!abort.signal.aborted)setState({service,assetId,epoch,loading:false,error});
  });
  return()=>{active=false;abort.abort();};
 },[service,assetId,epoch]);
 const current=state.service===service&&state.assetId===assetId&&state.epoch===epoch?state:null;
 const value=current?.value;
 return <section className="moo-dc-panel moo-impact-analysis" aria-labelledby={headingId}>
  <div className="moo-object-section-heading"><h2 id={headingId}>影响分析</h2>{value&&<span>{value.mappings.length} 次映射 · {value.consumers.length} 项消费者</span>}</div>
  <p className="moo-data-muted">只读遍历：数据资产 → 映射运行 → 对象/关系 → 消费者。范围仅限当前工作区、已发布本体与已有映射；AI 员工与外部消费方不在本轮范围。</p>
  {current?.loading&&<p role="status" className="moo-data-loading">正在读取影响分析…</p>}
  {current?.error!==undefined&&<div role="alert" className="moo-data-error"><p>{message(current.error)}</p><Button size="sm" variant="outline" onClick={()=>setEpoch(value=>value+1)}>重试读取</Button></div>}
  {value&&<>
   <dl className="moo-data-facts">
    <div><dt>映射运行</dt><dd>{value.mappings.length}</dd></div>
    <div><dt>受影响对象类型</dt><dd>{value.objects.length}</dd></div>
    <div><dt>受影响关系类型</dt><dd>{value.relations.length}</dd></div>
    <div><dt>消费者</dt><dd>{value.consumers.length}</dd></div>
   </dl>
   {!value.mappings.length&&!value.objects.length&&!value.consumers.length&&<div className="moo-dc-empty"><h3>没有下游映射/消费者</h3><p>这份资产还没有已确认的业务对象映射，也没有被应用动作、流程或数据服务引用。</p></div>}
   {value.mappings.length>0&&<section><h3>受影响映射</h3><ul className="moo-data-evidence">{value.mappings.map(mapping=><li key={mapping.runId}>
    <strong>{mapping.typeId}</strong>
    <p>{mapping.model.modelId}@{mapping.model.version} · {statusText(mapping.status)} · {when(mapping.completedAt)}</p>
    <small>运行 {mapping.runId}</small>
    {mapping.columns.length?<div className="moo-data-table-scroll" tabIndex={0} aria-label="映射列级定位，可横向滚动"><table className="moo-data-table">
     <caption>列级定位</caption><thead><tr><th scope="col">来源列</th><th scope="col">业务属性</th></tr></thead>
     <tbody>{mapping.columns.map(column=><tr key={column.columnId+':'+column.propertyId}><td>{column.columnName||'（列名不可回查）'}<small>{column.columnId}</small></td><td>{column.propertyName}<small>{column.propertyId}</small></td></tr>)}</tbody>
    </table></div>:<p className="moo-data-muted">这次映射没有可回查的列级对应关系。</p>}
   </li>)}</ul></section>}
   {value.objects.length>0&&<section><h3>受影响对象类型</h3><ul className="moo-data-evidence">{value.objects.map(object=><li key={object.typeId}><strong>{object.objectTypeName}</strong><p>{object.properties.map(property=>`${property.propertyName}（${property.kind}）`).join(' · ')||'没有受影响属性'}</p><small>{object.typeId}</small></li>)}</ul></section>}
   {value.relations.length>0&&<section><h3>受影响关系类型</h3><ul className="moo-data-evidence">{value.relations.map(relation=><li key={relation.typeId}><strong>{relation.name}</strong><p>{relation.roles.map(role=>`${role.roleId}: ${role.objectTypeIds.join('、')}`).join(' · ')||'没有角色定义'}</p><small>{relation.typeId} · {relation.source==='mapping'?'映射绑定':'模型引用'}</small></li>)}</ul></section>}
   {value.models.length>0&&<section><h3>本体版本</h3><ul className="moo-data-evidence">{value.models.map(model=><li key={model.modelId+'@'+model.version}><strong>{model.modelId}@{model.version}</strong><p>{model.published?'已发布':'未确认已发布'}</p></li>)}</ul></section>}
   {value.consumers.length>0&&<section><h3>消费者</h3><ul className="moo-data-evidence">{value.consumers.map(consumer=><li key={consumer.kind+':'+consumer.id}><strong>{consumer.name}</strong><p>{consumerKindText[consumer.kind]} · {consumer.evidence}</p><small>{consumer.id}</small></li>)}</ul></section>}
   {value.warnings.length>0&&<section><h3>读取提示</h3><ul className="moo-data-evidence">{value.warnings.map((warning,index)=><li key={index}><p>{warning}</p></li>)}</ul></section>}
   <p className="moo-data-muted">生成于 {when(value.generatedAt)}。此结果只用于核对影响范围，不表示已执行任何变更。</p>
  </>}
 </section>;
}
