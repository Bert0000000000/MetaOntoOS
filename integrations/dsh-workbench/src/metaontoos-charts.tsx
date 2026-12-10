import React,{useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {Context} from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-ui-chat/client';
import type {} from '@deepseek-ai/dsh-client-ui-tool/client';
import type {PropsRuntime} from '@deepseek-ai/dsh-client-ui-slots';
import {chartsFromToolData,validChartObjectId,type AgentChart,type ChartPoint} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';import type {OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import {chartObjectDetail,chartObjectEntityDetail,chartObjectEntityError,chartObjectInstanceError,chartObjectInstanceSummary,chartObjectModelRef,type ChartObjectDetail,type ChartObjectEntityDetail,type ChartObjectInstanceSummary} from './chart-object-detail.mjs';
import {pathsFromToolData,type AgentPath} from '../../../frontend/packages/workbench/src/contracts/agent-path.mjs';

const colors=['var(--moo-color-accent,#dc2626)','#3b82f6','#16a34a','#d97706','#8b5cf6','#0891b2'];
const number=(value:number)=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:3,notation:Math.abs(value)>=1e7?'compact':'standard'}).format(value);
const propertyTypeNames:Record<string,string>={string:'文本',number:'数值',boolean:'布尔',date:'日期',enum:'枚举',reference:'对象引用'};
const propertyOriginNames:Record<string,string>={source:'来源映射',platform:'平台维护',derived:'计算推导'};
const timeText=(value:string)=>{const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'时间不可用';};
/** A chart target carries the type only for a type-first entity; ontology objects keep one id. */
type OpenChartObject=(id:string,typeId?:string)=>void;
type ChartProps={chart:AgentChart;canNavigate:boolean;onOpen:OpenChartObject};
function activation(point:ChartPoint,canNavigate:boolean,onOpen:OpenChartObject){
 const target=point.target,id=target?.objectId,typeId=target?.kind==='object-instance'?target.typeId:undefined,entity=target?.kind==='object-instance',enabled=canNavigate&&Boolean(id);
 const open=enabled?()=>onOpen(id!,typeId):undefined;
 return {'data-chart-object':id,role:enabled?'button':undefined,tabIndex:enabled?0:undefined,'aria-label':`${point.label}：${number(point.value)}${enabled?entity?'，在本页查看实体详情':'，在本页查看对象详情':''}`,onClick:open,onKeyDown:enabled?(event:React.KeyboardEvent<Element>)=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open!();}}:undefined};
}
function ChartPlot({chart,canNavigate,onOpen}:ChartProps){
 const {points}=chart,width=Math.max(360,points.length*54+64),height=232,left=46,right=18,top=24,bottom=52;
 if(chart.chart==='pie'){
  const total=points.reduce((sum,p)=>sum+p.value,0);if(total<=0)return <p className="moo-agent-chart-empty" role="status">暂无可展示的占比；数据值均为零。</p>;
  let angle=-Math.PI/2;const cx=180,cy=112,r=82;
  return <div className="moo-agent-chart-pie"><svg viewBox="0 0 360 224" role="img" aria-label={chart.title}>{points.map((point,index)=>{
   const start=angle,end=angle+point.value/total*2*Math.PI;angle=end;if(point.value===0)return null;
   const x1=cx+r*Math.cos(start),y1=cy+r*Math.sin(start),x2=cx+r*Math.cos(end),y2=cy+r*Math.sin(end);
   const shape=point.value===total?<circle cx={cx} cy={cy} r={r} fill={colors[index%colors.length]}/>:<path d={`M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${end-start>Math.PI?1:0} 1 ${x2} ${y2} Z`} fill={colors[index%colors.length]}/>;
   return <g key={index} {...activation(point,canNavigate,onOpen)}>{shape}<title>{`${point.label}：${number(point.value)}${chart.unit}（${number(point.value/total*100)}%）${canNavigate&&point.target?'；点击查看详情':''}`}</title></g>;
  })}</svg><ul className="moo-agent-chart-legend">{points.map((point,index)=><li key={index} className={canNavigate&&point.target?'is-interactive':undefined} {...activation(point,canNavigate,onOpen)}><i style={{background:colors[index%colors.length]}}/><span>{point.label}</span><strong>{number(point.value)}{chart.unit}</strong></li>)}</ul></div>;
 }
 const low=Math.min(0,...points.map(p=>p.value)),high=Math.max(1,...points.map(p=>p.value)),span=high-low;
 const y=(value:number)=>top+(high-value)/span*(height-top-bottom),zero=y(0),step=(width-left-right)/Math.max(1,points.length),x=(index:number)=>left+step*(index+.5);
 return <div className="moo-agent-chart-scroll"><svg viewBox={`0 0 ${width} ${height}`} style={{minWidth:width}} role="img" aria-label={chart.title} data-testid={`metaontoos-chart-${chart.chart}`}>
  {[0,.5,1].map((fraction,index)=>{const value=low+span*fraction,yy=y(value);return <g key={index} className="moo-agent-chart-grid"><line x1={left} x2={width-right} y1={yy} y2={yy}/><text x={left-7} y={yy+4} textAnchor="end">{number(value)}</text></g>;})}
  {chart.chart==='line'&&<polyline points={points.map((point,index)=>`${x(index)},${y(point.value)}`).join(' ')} fill="none" stroke={colors[0]} strokeWidth="2.5"/>}
  {points.map((point,index)=><g key={index} {...activation(point,canNavigate,onOpen)}>
   {chart.chart==='bar'?<rect x={x(index)-Math.min(18,step*.32)} y={Math.min(y(point.value),zero)} width={Math.min(36,step*.64)} height={Math.max(2,Math.abs(y(point.value)-zero))} rx="3" fill={colors[index%colors.length]}/>:<circle cx={x(index)} cy={y(point.value)} r="5" fill={colors[0]} stroke="var(--moo-color-surface,#fff)" strokeWidth="2"/>}
   <text x={x(index)} y={y(point.value)+(point.value<0?16:-8)} textAnchor="middle" className="moo-agent-chart-value">{number(point.value)}</text>
   <text x={x(index)} y={height-bottom+20} textAnchor="middle" className="moo-agent-chart-label">{point.label.length>7?point.label.slice(0,6)+'…':point.label}</text>
   <title>{`${point.label}：${number(point.value)}${chart.unit}${canNavigate&&point.target?'；点击查看详情':''}`}</title>
  </g>)}
 </svg></div>;
}
/** The same accessible chart renders for live tools and durable transcript replay. */
export function AgentChartView({chart,canNavigate,onOpen}:ChartProps){
  const source=chart.source;
  return <section className="moo-agent-chart" data-testid="metaontoos-chart" data-chart-kind={chart.chart}>
   <header><h4>{chart.title}</h4>{chart.unit&&<span>单位：{chart.unit}</span>}</header>
   {chart.points.length?<ChartPlot chart={chart} canNavigate={canNavigate} onOpen={onOpen}/>:<p className="moo-agent-chart-empty" role="status">暂无数据；当前范围没有可统计的对象。</p>}
   <footer>{source.kind==='object-type'?<>
    <span>{source.label}</span>
    <span>{`对象类型 ${source.typeId} · 类型版本 v${source.typeVersion} · 内核修订 v${source.revision}`}</span>
    <span className={source.complete?undefined:'moo-agent-chart-partial'}>{`已覆盖 ${source.scannedRows}/${source.totalRows} 条${source.complete?'':' · 样本，不完整，勿当作全量'}`}</span>
    <span>{`读取于 ${timeText(source.readAt)}`}</span>
   </>:source.kind==='ontology-model'?<><span>{source.label}</span><span>内核已发布模型 v{source.revision} · 读取于 {new Date(source.readAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</span></>:<><span>{source.label}</span><span className="moo-agent-chart-unverified">用户提供或 Agent 整理，未经平台取数核验</span></>}{chart.points.some(p=>p.target)&&<span>点击图形、图例或下表条目，在当前聊天上方打开详情抽屉，不离开对话。</span>}</footer>
   <details><summary>查看数据表（{chart.points.length}项）</summary><div className="moo-agent-chart-table"><table><thead><tr><th scope="col">实体/类别</th><th scope="col">数值{chart.unit?`（${chart.unit}）`:''}</th></tr></thead><tbody>{chart.points.map((point,index)=><tr key={index}><th scope="row">{point.target?<button type="button" disabled={!canNavigate} onClick={canNavigate?()=>onOpen(point.target!.objectId,point.target!.kind==='object-instance'?point.target!.typeId:undefined):undefined} aria-label={`在本页查看${point.target.kind==='object-instance'?'实体':'对象'}详情：${point.label}`}>{point.label}</button>:point.label}</th><td>{number(point.value)}</td></tr>)}</tbody></table></div></details>
  </section>;
}

/** Auditable ontology relation path; never presented as instance-level evidence. */
export function AgentPathView({path,canNavigate,onOpen}:{path:AgentPath;canNavigate:boolean;onOpen:(id:string)=>void}){
 const complete=path.status==='complete';
 return <section className="moo-agent-path" data-testid="metaontoos-path" data-path-status={path.status}>
  <header><div><p>图谱推理路径</p><h4>{path.title}</h4></div><span>{complete?'本体关系路径':'未找到路径'}</span></header>
  {complete?<div className="moo-agent-path-scroll"><ol aria-label="本体关系路径">{path.nodes.map((node,index)=><React.Fragment key={`${node.objectId}-${index}`}>
   <li className="moo-agent-path-node"><button type="button" disabled={!canNavigate} onClick={()=>onOpen(node.objectId)} aria-label={`查看对象：${node.label}`}><strong>{node.label}</strong><small>{node.key||node.objectId}</small></button></li>
   {path.edges[index]&&<li className="moo-agent-path-edge"><span>{path.edges[index].label}</span><i aria-hidden="true">{path.edges[index].traversal==='reverse'?'←':'→'}</i></li>}
  </React.Fragment>)}</ol></div>:<p className="moo-agent-path-empty" role="status">{path.message||'当前本体关系定义中没有可用路径。'}</p>}
  <footer><span>{path.source.label}</span><span>内核已发布模型 v{path.source.revision} · 读取于 {new Date(path.source.readAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</span><span className="moo-agent-path-boundary">这是本体关系定义路径，不代表已核验的业务实例证据；点击节点可查看对象与实际数据实例。</span></footer>
 </section>;
}

type ChartDrawerState={id:string;typeId?:string;request:number;owner:string};
export type DrawerResult={status:'loading'}|{status:'ready';variant?:'ontology';detail:ChartObjectDetail;loadedAt:string}|{status:'ready';variant:'instance';detail:ChartObjectEntityDetail;loadedAt:string}|{status:'missing'}|{status:'error';message:string};
type InstanceResult={status:'loading'}|{status:'error';message:string}|{status:'ready';summary:ChartObjectInstanceSummary;readAt:string};
export type ChartObjectDrawerLoaders={
 loadSnapshot?:(signal?:AbortSignal)=>Promise<unknown>;
 loadObjectDetail?:(input:{typeId:string;objectId:string},signal?:AbortSignal)=>Promise<unknown>;
 readObjectInstances?:(input:{objectTypeId:string;modelId:string;version:string},signal?:AbortSignal)=>Promise<unknown>;
};
export type ChartObjectDrawerTarget={id:string;typeId?:string};
let chartDrawer:ChartDrawerState|null=null;
const chartDrawerListeners=new Set<()=>void>();
const emitChartDrawer=()=>{for(const listener of chartDrawerListeners)listener();};
export function openChartObject(id:string,owner:string,typeId?:string){if(!owner||!validChartObjectId(id)||typeId!==undefined&&!validChartObjectId(typeId))return;chartDrawer={id,...(typeId===undefined?{}:{typeId}),request:(chartDrawer?.request??0)+1,owner};emitChartDrawer();}
export function closeChartObject(){if(!chartDrawer)return;chartDrawer=null;emitChartDrawer();}
export function chartDrawerSnapshot(){return chartDrawer;}
export function subscribeChartDrawer(listener:()=>void){chartDrawerListeners.add(listener);return()=>{chartDrawerListeners.delete(listener);};}

function EmptyGroup({children}:{children:string}){return <p className="moo-chart-drawer-empty">{children}</p>;}
function instanceCountText(summary:ChartObjectInstanceSummary){
 if(!summary.available)return '—';
 if(!summary.hasRows)return '共 0 条';
 return summary.pageSize<summary.total?'第 '+summary.page+' 页 '+summary.rows+' 条 / 共 '+summary.total+' 条':'共 '+summary.total+' 条';
}
function DataInstances({instances,onRetry}:{instances:InstanceResult;onRetry:()=>void}){
 const ready=instances.status==='ready'?instances:null,summary=ready?.summary,countText=summary?instanceCountText(summary):'—';
 return <section className="moo-chart-drawer-section moo-chart-drawer-instances">
  <div className="moo-chart-drawer-section-heading"><h3>数据实例（数据中心语义契约）</h3><span>{summary?summary.modeLabel+' · '+countText:instances.status==='loading'?'正在读取':'—'}</span></div>
  {instances.status==='loading'&&<div className="moo-chart-drawer-loading" role="status"><span aria-hidden="true"/><p>正在从数据中心只读查询该对象类型的语义实例摘要…</p></div>}
  {instances.status==='error'&&<div className="moo-chart-drawer-state" role="alert"><h3>数据实例暂时不可用</h3><p>{instances.message}</p><button type="button" onClick={onRetry}>重新查询</button></div>}
  {ready&&summary&&<>
   <p className="moo-chart-drawer-instance-note">{countText}。数据由数据中心语义对象契约提供（只读 GET /api/data/semantic/objects，按当前已发布本体版本与对象类型计数）；{summary.fileEvidenceNote}。</p>
   {summary.hasRows&&<dl className="moo-chart-drawer-facts"><div><dt>实例总数</dt><dd>{summary.total}</dd></div><div><dt>分页</dt><dd>第 {summary.page} 页 · 每页 {summary.pageSize} 条 · 共 {summary.totalPages} 页</dd></div>{summary.model&&<div><dt>语义模型</dt><dd>{summary.model.modelId} v{summary.model.version}</dd></div>}{summary.dataRevision&&<div><dt>数据修订</dt><dd>{summary.dataRevision}</dd></div>}</dl>}
   {!summary.hasRows&&<div className="moo-chart-drawer-state" role="status"><h3>数据中心暂无该对象类型的实例记录</h3><p>可能尚未配置数据映射/同步，或该对象类型在当前已发布模型中还没有可读实例。本抽屉不读取旧建模预览，也不显示文件行或伪造数字。</p></div>}
  </>}
 </section>;
}
/** Pure drawer body, kept separately so its complete data surface can be rendered in verification. */
export function ChartObjectDrawerContent({objectId,result,instances,onClose,onRetry,closeRef}:{objectId:string;result:DrawerResult;instances:InstanceResult;onClose:()=>void;onRetry:()=>void;closeRef?:React.RefObject<HTMLButtonElement>}){
 const ready=result.status==='ready'&&result.variant!=='instance'?result:null;
 return <div className="moo-chart-drawer-backdrop" data-testid="metaontoos-chart-object-drawer" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
   <aside className="moo-chart-drawer" role="dialog" aria-modal="true" aria-labelledby="moo-chart-drawer-title" data-chart-object-id={objectId}>
    <header className="moo-chart-drawer-header">
    <div><p>图表关联对象</p><h2 id="moo-chart-drawer-title">{ready?ready.detail.name:'对象详情'}</h2></div>
    <button ref={closeRef} type="button" className="moo-chart-drawer-close" onClick={onClose} aria-label="关闭对象详情抽屉">×</button>
   </header>
   <div className="moo-chart-drawer-body">
    {result.status==='loading'&&<div className="moo-chart-drawer-loading" role="status"><span aria-hidden="true"/><p>正在读取当前账号可见的内核已发布模型对象详情…</p></div>}
    {result.status==='missing'&&<div className="moo-chart-drawer-state" role="status"><h3>对象已移除或不在可查看范围</h3><p>图表可能来自较早的修订。当前抽屉不会跳转到其他页面，也不会展示未经授权的数据。</p><button type="button" onClick={onRetry}>重新读取</button></div>}
    {result.status==='error'&&<div className="moo-chart-drawer-state" role="alert"><h3>对象详情暂时不可用</h3><p>{result.message}</p><button type="button" onClick={onRetry}>重新读取</button></div>}
    {ready&&(()=>{const detail=ready.detail;return <>
     <div className="moo-chart-drawer-identity">
      <p>{detail.key||'未设置对象编码'}{detail.identifier&&<span> · 身份：{detail.identifier}</span>}</p>
      {detail.lifecycle.length>0&&<div className="moo-chart-drawer-tags">{detail.lifecycle.map(value=><span key={value}>{value}</span>)}</div>}
      <p className="moo-chart-drawer-description">{detail.description||'尚未填写业务说明。'}</p>
     </div>
     <div className="moo-chart-drawer-counts" aria-label="当前对象自身定义统计">
      {([['properties','属性'],['relations','关系'],['actions','动作'],['flows','编排'],['bindings','来源绑定']] as const).map(([key,label])=><div key={key}><strong>{detail.counts[key]}</strong><span>{label}</span></div>)}
     </div>
     <section className="moo-chart-drawer-section">
      <h3>本体基本信息 · 内核已发布模型</h3>
      <dl className="moo-chart-drawer-facts">
       <div><dt>组织路径</dt><dd>{detail.parentPath.join(' / ')||'根对象'}</dd></div>
       <div><dt>对象编码</dt><dd>{detail.key||'未设置'}</dd></div>
       <div><dt>业务标识</dt><dd>{detail.identifier||'未设置'}</dd></div>
       <div><dt>本体修订</dt><dd>v{detail.revision}</dd></div>
       {detail.example&&<div><dt>业务示例</dt><dd>{detail.example}</dd></div>}
      </dl>
     </section>
     <DataInstances instances={instances} onRetry={onRetry}/>
     <details className="moo-chart-drawer-structure">
      <summary>查看对象结构（属性、关系与业务定义）</summary>
     <section className="moo-chart-drawer-section">
      <div className="moo-chart-drawer-section-heading"><h3>自身属性</h3><span>{detail.properties.length} 项</span></div>
      {!detail.properties.length?<EmptyGroup>当前对象尚未定义自身属性。</EmptyGroup>:<div className="moo-chart-drawer-table-wrap"><table><thead><tr><th scope="col">属性</th><th scope="col">类型</th><th scope="col">来源</th><th scope="col">条件</th></tr></thead><tbody>{detail.properties.map(property=><tr key={property.id}><th scope="row"><strong>{property.name}</strong><small>{property.key}</small>{property.description&&<p>{property.description}</p>}{property.example&&<p>示例：{property.example}</p>}{property.semantics.length>0&&<p className="moo-chart-drawer-semantics">语义：{property.semantics.map(value=>value.label).join('、')}</p>}</th><td>{propertyTypeNames[property.type]||property.type||'未设置'}</td><td>{propertyOriginNames[property.origin]||property.origin||'未设置'}</td><td>{property.required?'必填':'可选'}</td></tr>)}</tbody></table></div>}
     </section>
     <section className="moo-chart-drawer-section">
      <div className="moo-chart-drawer-section-heading"><h3>关系</h3><span>{detail.relations.length} 条</span></div>
      {!detail.relations.length?<EmptyGroup>当前对象尚未关联关系。</EmptyGroup>:<ul className="moo-chart-drawer-relations">{detail.relations.map(relation=><li key={relation.id}><span className="moo-chart-drawer-direction" aria-hidden="true">{relation.direction==='incoming'?'←':relation.direction==='self'?'↺':'→'}</span><div><strong>{relation.name}</strong><p>{relation.direction==='incoming'?'来自':relation.direction==='self'?'自身':'指向'} {relation.otherName}{relation.cardinality?` · ${relation.cardinality}`:''}</p>{relation.description&&<p>{relation.description}</p>}</div></li>)}</ul>}
     </section>
     <section className="moo-chart-drawer-section">
      <h3>业务运转与数据对应</h3>
      {detail.definitionGroups.every(group=>!group.items.length)?<EmptyGroup>尚未定义动作、编排、规则或来源绑定。</EmptyGroup>:detail.definitionGroups.filter(group=>group.items.length).map(group=><div className="moo-chart-drawer-group" key={group.collection}><h4>{group.title}<span>{group.items.length}</span></h4><ul>{group.items.map(item=><li key={item.id}><strong>{item.name}</strong>{item.key&&<small>{item.key}</small>}{item.detail&&<p>{item.detail}</p>}</li>)}</ul></div>)}
     </section>
     <section className="moo-chart-drawer-section">
      <div className="moo-chart-drawer-section-heading"><h3>关联语义</h3><span>{detail.semanticRefs.length} 项</span></div>
      {!detail.semanticRefs.length?<EmptyGroup>当前对象没有对象级语义引用；属性仍可单独引用语义与口径。</EmptyGroup>:<ul className="moo-chart-drawer-tags is-list">{detail.semanticRefs.map(value=><li key={`${value.id}@${value.version}`}>{value.label}</li>)}</ul>}
     </section>
     </details>
     <footer className="moo-chart-drawer-source"><span>来源：当前账号可读的内核已发布模型 · 修订 v{detail.revision}</span><span>刷新读取于 {timeText(ready.loadedAt)}</span></footer>
    </>;})()}
   </div>
  </aside>
 </div>;
}

const entityValueText=(value:string|number|boolean|undefined)=>{
 if(value===undefined)return '未提供';
 if(typeof value==='boolean')return value?'是':'否';
 if(typeof value==='number')return number(value);
 return value===''?'（空字符串）':value;
};
const sourceKindNames:Record<string,string>={'file-asset':'文件资产','http-snapshot':'HTTP 快照'};
function EntitySource({source}:{source:ChartObjectEntityDetail['source']}){
 if(!source)return <EmptyGroup>该实体记录未提供来源信息；数据中心语义对象契约按当前权限返回可读字段。</EmptyGroup>;
 return <dl className="moo-chart-drawer-facts">
  <div><dt>来源类型</dt><dd>{sourceKindNames[source.kind]||source.kind||'未提供'}</dd></div>
  {source.assetId&&<div><dt>来源资产</dt><dd>{source.assetId}</dd></div>}
  {source.datasetId&&<div><dt>数据集</dt><dd>{source.datasetId}</dd></div>}
  {source.row!==null&&<div><dt>来源行号</dt><dd>{`第 ${source.row} 行`}</dd></div>}
  {source.mappingRunId&&<div><dt>映射运行</dt><dd>{source.mappingRunId}</dd></div>}
  {source.batchId&&<div><dt>批次</dt><dd>{source.batchId}</dd></div>}
 </dl>;
}
/**
 * Type-first entity drawer body. It renders only what the type's active published version and
 * the semantic entity read returned: no legacy workspace snapshot, no synthesized values.
 */
export function ChartEntityDrawerContent({objectId,result,onClose,onRetry,closeRef}:{objectId:string;result:DrawerResult;onClose:()=>void;onRetry:()=>void;closeRef?:React.RefObject<HTMLButtonElement>}){
 const entity=result.status==='ready'&&result.variant==='instance'?result:null,detail=entity?.detail;
 return <div className="moo-chart-drawer-backdrop" data-testid="metaontoos-chart-entity-drawer" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
  <aside className="moo-chart-drawer" role="dialog" aria-modal="true" aria-labelledby="moo-chart-drawer-title" data-chart-object-id={objectId} data-chart-target="object-instance">
   <header className="moo-chart-drawer-header">
    <div><p>图表关联实体</p><h2 id="moo-chart-drawer-title">{detail?detail.typeName:'实体详情'}</h2></div>
    <button ref={closeRef} type="button" className="moo-chart-drawer-close" onClick={onClose} aria-label="关闭实体详情抽屉">×</button>
   </header>
   <div className="moo-chart-drawer-body">
    {result.status==='loading'&&<div className="moo-chart-drawer-loading" role="status"><span aria-hidden="true"/><p>正在按对象类型读取已发布版本与实体详情…</p></div>}
    {result.status==='missing'&&<div className="moo-chart-drawer-state" role="status"><h3>实体已移除或不在可查看范围</h3><p>图表可能来自较早的数据版本。当前抽屉不会跳转到其他页面，也不会展示未经授权的数据。</p><button type="button" onClick={onRetry}>重新读取</button></div>}
    {result.status==='error'&&<div className="moo-chart-drawer-state" role="alert"><h3>实体详情暂时不可用</h3><p>{result.message}</p><button type="button" onClick={onRetry}>重新读取</button></div>}
    {detail&&entity&&<>
     <div className="moo-chart-drawer-identity">
      <p>{`实体 ${detail.entityId} · 对象类型 ${detail.typeId}`}</p>
      <div className="moo-chart-drawer-tags"><span>{detail.typeName}</span><span>{`v${detail.typeVersion}`}</span>{detail.entityModel&&<span>{`记录 ${detail.entityModel.modelId} v${detail.entityModel.version}`}</span>}</div>
     </div>
     <section className="moo-chart-drawer-section">
      <h3>对象类型与版本</h3>
      <dl className="moo-chart-drawer-facts">
       <div><dt>对象类型名称</dt><dd>{detail.typeName}</dd></div>
       <div><dt>对象类型 ID</dt><dd>{detail.typeId}</dd></div>
       <div><dt>类型版本</dt><dd>{`v${detail.typeVersion}`}</dd></div>
       <div><dt>类型修订</dt><dd>{`v${detail.typeRevision}`}</dd></div>
       <div><dt>实体标识</dt><dd>{detail.entityId}</dd></div>
       <div><dt>实体修订</dt><dd>{`v${detail.entityRevision}`}</dd></div>
       {detail.totalRows!==null&&<div><dt>该类型可读实例</dt><dd>{`${number(detail.totalRows)} 条`}</dd></div>}
       {detail.typeDigest&&<div><dt>类型摘要</dt><dd title={detail.typeDigest}>{`${detail.typeDigest.slice(0,12)}…`}</dd></div>}
       <div><dt>读取时间</dt><dd>{timeText(entity.loadedAt)}</dd></div>
      </dl>
     </section>
     <section className="moo-chart-drawer-section">
      <div className="moo-chart-drawer-section-heading"><h3>属性值</h3><span>{detail.properties.length} 项</span></div>
      {!detail.properties.length?<EmptyGroup>该对象类型尚未定义属性；实体记录也没有可读属性值。</EmptyGroup>:<div className="moo-chart-drawer-table-wrap moo-chart-drawer-values"><table><thead><tr><th scope="col">属性</th><th scope="col">类型</th><th scope="col">值</th></tr></thead><tbody>{detail.properties.map(property=><tr key={property.id}><th scope="row"><strong>{property.name}</strong>{property.key&&<small>{property.key}</small>}{!property.type&&!property.key&&<small>{property.id}</small>}</th><td>{propertyTypeNames[property.type]||property.type||'—'}</td><td>{entityValueText(property.value)}</td></tr>)}</tbody></table></div>}
     </section>
     <section className="moo-chart-drawer-section">
      <h3>数据来源</h3>
      <EntitySource source={detail.source}/>
     </section>
     <footer className="moo-chart-drawer-source"><span>{`来源：数据中心语义对象契约 · 按对象类型 ${detail.typeId} v${detail.typeVersion} 读取`}</span><span>{`读取时间 ${timeText(entity.loadedAt)}`}</span></footer>
    </>}
   </div>
  </aside>
 </div>;
}

type IdentityOptions={identityKey:()=>string|undefined;subscribe:(listener:()=>void)=>()=>void}&ChartObjectDrawerLoaders;
/** Load the drawer's read-only detail for one target; exported so both paths stay testable. */
export async function loadChartObjectDetail(target:ChartObjectDrawerTarget,loaders:ChartObjectDrawerLoaders,signal:AbortSignal):Promise<{detail:DrawerResult;instances:InstanceResult}>{
 const cancelled:{detail:DrawerResult;instances:InstanceResult}={detail:{status:'loading'},instances:{status:'loading'}};
 const failed=(message:string):{detail:DrawerResult;instances:InstanceResult}=>({detail:{status:'error',message},instances:{status:'error',message}});
 if(target.typeId){
  const {typeId,id:objectId}=target;
  if(!loaders.loadObjectDetail)return failed('实体详情服务尚未就绪，请稍后重试。');
  try{
   const value=await loaders.loadObjectDetail({typeId,objectId},signal);
   if(signal.aborted)return cancelled;
   const detail=chartObjectEntityDetail(value,typeId,objectId) as ChartObjectEntityDetail|null;
   if(!detail)return failed('对象类型或实体详情响应无效，无法显示可信数据。');
   return {detail:{status:'ready',variant:'instance',detail,loadedAt:new Date().toISOString()},instances:{status:'error',message:'实体详情按对象类型读取，不使用对象实例摘要。'}};
  }catch(error){if(signal.aborted)return cancelled;return failed(chartObjectEntityError(error));}
 }
 if(!loaders.loadSnapshot)return failed('对象详情服务尚未就绪，请稍后重试。');
 try{
  const snapshot=await loaders.loadSnapshot(signal);
  if(signal.aborted)return cancelled;
  const detail=chartObjectDetail(snapshot as OntologySnapshot,target.id);
  if(!detail)return {detail:{status:'missing'},instances:{status:'error',message:'对象已移除或不在当前可查看范围，无法查询数据实例。'}};
  const ready:DrawerResult={status:'ready',variant:'ontology',detail,loadedAt:new Date().toISOString()};
  const ref=chartObjectModelRef(snapshot);
  if(!ref)return {detail:ready,instances:{status:'error',message:'当前已发布模型的模型引用不可用，无法读取数据实例。'}};
  if(!loaders.readObjectInstances)return {detail:ready,instances:{status:'error',message:'数据实例服务尚未就绪，请稍后重试。'}};
  try{
   const page=await loaders.readObjectInstances({objectTypeId:target.id,modelId:ref.modelId,version:ref.version},signal);
   if(signal.aborted)return cancelled;
   return {detail:ready,instances:{status:'ready',summary:chartObjectInstanceSummary(page),readAt:new Date().toISOString()}};
  }catch(error){if(signal.aborted)return cancelled;return {detail:ready,instances:{status:'error',message:chartObjectInstanceError(error)}};}
 }catch(error){if(signal.aborted)return cancelled;return failed(error instanceof Error?error.message:'对象详情暂时不可用，请重试。');}
}
/** Frame-wide drawer host; chart clicks open here instead of changing the main panel. */
export function ChartDrawerHost({identityKey,subscribe,loadSnapshot,loadObjectDetail,readObjectInstances}:IdentityOptions){
 const state=useSyncExternalStore(subscribeChartDrawer,chartDrawerSnapshot,chartDrawerSnapshot),identity=useSyncExternalStore(subscribe,identityKey);
 const active=Boolean(state&&identity&&state.owner===identity),closeRef=useRef<HTMLButtonElement>(null),previousFocus=useRef<HTMLElement|SVGElement|null>(null),[attempt,setAttempt]=useState(0),[detailLoad,setDetailLoad]=useState<{key:string;result:DrawerResult}|null>(null),[instanceLoad,setInstanceLoad]=useState<{key:string;instances:InstanceResult}|null>(null);
 const requestKey=state?state.id+':'+state.request+':'+attempt:'',result=detailLoad?.key===requestKey?detailLoad.result:{status:'loading'} as DrawerResult,instances=instanceLoad?.key===requestKey?instanceLoad.instances:{status:'loading'} as InstanceResult;
 useEffect(()=>{if(state&&(!identity||state.owner!==identity))closeChartObject();},[state,identity]);
 useEffect(()=>{
  if(!active)return;
  const focused=document.activeElement as HTMLElement|SVGElement|null;
  previousFocus.current=focused&&typeof focused.focus==='function'?focused:null;
  const overflow=document.body.style.overflow;document.body.style.overflow='hidden';
  const frame=requestAnimationFrame(()=>closeRef.current?.focus());
  const keydown=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){event.preventDefault();closeChartObject();return;}
   if(event.key!=='Tab')return;
   const panel=closeRef.current?.closest('.moo-chart-drawer'),focusable=panel?[...panel.querySelectorAll<HTMLElement>('button:not(:disabled),a[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])')].filter(node=>node.offsetParent!==null):[];
   if(!focusable.length)return;
   const first=focusable[0],last=focusable.at(-1)!;
   if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
   else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
  };
  document.addEventListener('keydown',keydown);
  return()=>{cancelAnimationFrame(frame);document.removeEventListener('keydown',keydown);document.body.style.overflow=overflow;if(previousFocus.current?.isConnected)previousFocus.current.focus();};
 },[active]);
 useEffect(()=>{
  if(!active||!state)return;
  const key=requestKey,target:ChartObjectDrawerTarget={id:state.id,...(state.typeId===undefined?{}:{typeId:state.typeId})};
  const abort=new AbortController();
  loadChartObjectDetail(target,{loadSnapshot,loadObjectDetail,readObjectInstances},abort.signal).then(loaded=>{
   if(abort.signal.aborted)return;
   setDetailLoad({key,result:loaded.detail});setInstanceLoad({key,instances:loaded.instances});
  }).catch(error=>{if(!abort.signal.aborted)setDetailLoad({key,result:{status:'error',message:error instanceof Error?error.message:'对象详情暂时不可用，请重试。'}});});
  return()=>abort.abort();
 },[active,requestKey,loadSnapshot,loadObjectDetail,readObjectInstances]);
 if(!active||!state)return null;
 return result.status==='ready'&&result.variant==='instance'
  ?<ChartEntityDrawerContent objectId={state.id} result={result} onClose={closeChartObject} onRetry={()=>setAttempt(value=>value+1)} closeRef={closeRef}/>
  :<ChartObjectDrawerContent objectId={state.id} result={result} instances={instances} onClose={closeChartObject} onRetry={()=>setAttempt(value=>value+1)} closeRef={closeRef}/>;
}
/** Public extension slots only; no DOM scraping or parsing of assistant prose. */
export function registerMetaOntoOSChartViews(ctx:Context,options:IdentityOptions){
 function useOwner(){const current=useSyncExternalStore(options.subscribe,options.identityKey),owner=useRef(current);if(!owner.current&&current)owner.current=current;return {current,valid:()=>Boolean(owner.current)&&options.identityKey()===owner.current};}
 function open(id:string,owner:{current?:string;valid:()=>boolean},typeId?:string){if(!owner.valid()||!owner.current)return;openChartObject(id,owner.current,typeId);}
 function ToolView(props:PropsRuntime<'tool.call.toolview'>){
  const owner=useOwner();if(!owner.current||!owner.valid())return null;
  if(props.phase!=='result')return <p className="moo-agent-chart-status" role="status">正在准备分析图表…</p>;
  if(props.block.isError)return <p className="moo-agent-chart-status" role="alert">图表未生成，请核对数据或当前业务访问权限。</p>;
  const chart=chartsFromToolData([{root:props.block}])[0]?.chart;if(!chart)return <p className="moo-agent-chart-status">图表数据无法显示，请查看工具结果。</p>;
  return <AgentChartView chart={chart} canNavigate={owner.valid()} onOpen={(id,typeId)=>open(id,owner,typeId)}/>;
 }
 function TurnCharts(props:PropsRuntime<'conversation.chat.turnTail'>){
  const owner=useOwner(),nodes=props.useChat(snapshot=>snapshot.nodes),source=useMemo(()=>nodes.turnDataSource(props.turn.turn,'tool-call'),[nodes,props.turn.turn]);
  const data=useSyncExternalStore(source.subscribe,source.getSnapshot),charts=useMemo(()=>chartsFromToolData(data),[data]);
  if(!owner.current||!owner.valid()||!charts.length)return null;
  return <div className="moo-agent-chart-reply" data-testid="metaontoos-chart-reply">{charts.map(({callId,chart})=><AgentChartView key={callId} chart={chart} canNavigate={owner.valid()} onOpen={(id,typeId)=>open(id,owner,typeId)}/>)}</div>;
 }
 function PathToolView(props:PropsRuntime<'tool.call.toolview'>){
  const owner=useOwner();if(!owner.current||!owner.valid())return null;
  if(props.phase!=='result')return <p className="moo-agent-chart-status" role="status">正在计算图谱关系路径…</p>;
  if(props.block.isError)return <p className="moo-agent-chart-status" role="alert">图谱路径未生成，请核对对象或当前业务访问权限。</p>;
  const path=pathsFromToolData([{root:props.block}])[0]?.path;if(!path)return <p className="moo-agent-chart-status">图谱路径数据无法显示，请查看工具结果。</p>;
  return <AgentPathView path={path} canNavigate={owner.valid()} onOpen={id=>open(id,owner)}/>;
 }
 function TurnPaths(props:PropsRuntime<'conversation.chat.turnTail'>){
  const owner=useOwner(),nodes=props.useChat(snapshot=>snapshot.nodes),source=useMemo(()=>nodes.turnDataSource(props.turn.turn,'tool-call'),[nodes,props.turn.turn]);
  const data=useSyncExternalStore(source.subscribe,source.getSnapshot),paths=useMemo(()=>pathsFromToolData(data),[data]);
  if(!owner.current||!owner.valid()||!paths.length)return null;
  return <div className="moo-agent-chart-reply" data-testid="metaontoos-path-reply">{paths.map(({callId,path})=><AgentPathView key={callId} path={path} canNavigate={owner.valid()} onOpen={id=>open(id,owner)}/>)}</div>;
 }
 ctx.effect(()=>ctx.slots.inject('tool.call.toolview',()=>{const stops=[ctx.slots.register({name:'tool.call.toolview',key:'metaontoos_ontology_chart'},ToolView),ctx.slots.register({name:'tool.call.toolview',key:'metaontoos_show_chart'},ToolView),ctx.slots.register({name:'tool.call.toolview',key:'metaontoos_object_chart'},ToolView),ctx.slots.register({name:'tool.call.toolview',key:'metaontoos_ontology_path'},PathToolView)];return()=>stops.forEach(stop=>stop());}));
 ctx.effect(()=>ctx.slots.inject('conversation.chat.turnTail',()=>ctx.slots.register({name:'conversation.chat.turnTail',id:'metaontoos-analysis-charts',order:10},TurnCharts)));
 ctx.effect(()=>ctx.slots.inject('conversation.chat.turnTail',()=>ctx.slots.register({name:'conversation.chat.turnTail',id:'metaontoos-analysis-paths',order:11},TurnPaths)));
 ctx.effect(()=>ctx.slots.inject('shell.overlay',()=>ctx.slots.register({name:'shell.overlay',id:'metaontoos-chart-object-drawer',order:80},()=><ChartDrawerHost identityKey={options.identityKey} subscribe={options.subscribe} loadSnapshot={options.loadSnapshot} loadObjectDetail={options.loadObjectDetail} readObjectInstances={options.readObjectInstances}/>)));
}
