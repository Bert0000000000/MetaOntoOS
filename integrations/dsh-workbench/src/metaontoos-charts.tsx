import React,{useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {Context} from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-ui-chat/client';
import type {} from '@deepseek-ai/dsh-client-ui-tool/client';
import type {PropsRuntime} from '@deepseek-ai/dsh-client-ui-slots';
import {chartsFromToolData,validChartObjectId,type AgentChart,type ChartPoint} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';
import type {OntologyObject,OntologySnapshot} from '../../../frontend/packages/workbench/src/contracts/ontology.ts';
import type {DataPreviewRequest,DataPreviewResult} from '../../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
import type {LocalPreviewPageRequest} from '../../../frontend/packages/workbench/src/contracts/ontology-local-sources.ts';
import {PreviewRecords} from '../../../frontend/packages/workbench/src/features/ontology/ModelingPreview';
import {chartObjectDetail,chartObjectInstanceSummary,chartObjectPreviewModes,type ChartObjectDetail} from './chart-object-detail.mjs';
import {pathsFromToolData,type AgentPath} from '../../../frontend/packages/workbench/src/contracts/agent-path.mjs';

const colors=['var(--moo-color-accent,#dc2626)','#3b82f6','#16a34a','#d97706','#8b5cf6','#0891b2'];
const number=(value:number)=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:3,notation:Math.abs(value)>=1e7?'compact':'standard'}).format(value);
const propertyTypeNames:Record<string,string>={string:'文本',number:'数值',boolean:'布尔',date:'日期',enum:'枚举',reference:'对象引用'};
const propertyOriginNames:Record<string,string>={source:'来源映射',platform:'平台维护',derived:'计算推导'};
const timeText=(value:string)=>{const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}):'时间不可用';};
type ChartProps={chart:AgentChart;canNavigate:boolean;onOpen:(id:string)=>void};
function activation(point:ChartPoint,canNavigate:boolean,onOpen:(id:string)=>void){
 const id=point.target?.objectId,enabled=canNavigate&&Boolean(id);
 const open=enabled?()=>onOpen(id!):undefined;
 return {'data-chart-object':id,role:enabled?'button':undefined,tabIndex:enabled?0:undefined,'aria-label':`${point.label}：${number(point.value)}${enabled?'，在本页查看对象详情':''}`,onClick:open,onKeyDown:enabled?(event:React.KeyboardEvent<Element>)=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open!();}}:undefined};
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
  <footer><span>{source.label}</span>{source.kind==='ontology-model'?<span>内核已发布模型 v{source.revision} · 读取于 {new Date(source.readAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</span>:<span className="moo-agent-chart-unverified">用户提供或 Agent 整理，未经平台取数核验</span>}{chart.points.some(p=>p.target)&&<span>点击图形、图例或下表对象，在当前聊天上方打开详情抽屉，不离开对话。</span>}</footer>
  <details><summary>查看数据表（{chart.points.length}项）</summary><div className="moo-agent-chart-table"><table><thead><tr><th scope="col">对象 / 类别</th><th scope="col">数值{chart.unit?`（${chart.unit}）`:''}</th></tr></thead><tbody>{chart.points.map((point,index)=><tr key={index}><th scope="row">{point.target?<button type="button" disabled={!canNavigate} onClick={()=>onOpen(point.target!.objectId)} aria-label={`在本页查看对象详情：${point.label}`}>{point.label}</button>:point.label}</th><td>{number(point.value)}</td></tr>)}</tbody></table></div></details>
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

type ChartDrawerState={id:string;request:number;owner:string};
type DrawerResult={status:'loading'}|{status:'ready';detail:ChartObjectDetail;loadedAt:string}|{status:'missing'}|{status:'error';message:string};
type InstanceResult={status:'loading'}|{status:'error';message:string}|{status:'ready';snapshot:OntologySnapshot;object:OntologyObject;result:DataPreviewResult;summary:ReturnType<typeof chartObjectInstanceSummary>;loadLocalPage?:(pagination:LocalPreviewPageRequest,signal:AbortSignal)=>Promise<DataPreviewResult>};
let chartDrawer:ChartDrawerState|null=null;
const chartDrawerListeners=new Set<()=>void>();
const emitChartDrawer=()=>{for(const listener of chartDrawerListeners)listener();};
export function openChartObject(id:string,owner:string){if(!owner||!validChartObjectId(id))return;chartDrawer={id,request:(chartDrawer?.request??0)+1,owner};emitChartDrawer();}
export function closeChartObject(){if(!chartDrawer)return;chartDrawer=null;emitChartDrawer();}
export function chartDrawerSnapshot(){return chartDrawer;}
export function subscribeChartDrawer(listener:()=>void){chartDrawerListeners.add(listener);return()=>{chartDrawerListeners.delete(listener);};}

function EmptyGroup({children}:{children:string}){return <p className="moo-chart-drawer-empty">{children}</p>;}
function DataInstances({instances,onRetry}:{instances:InstanceResult;onRetry:()=>void}){
 const ready=instances.status==='ready'?instances:null,rows=ready?.summary.rows||0,total=ready?.summary.totalRows||0;
 const countText=!ready?'—':rows===0?'暂无数据行':ready.summary.sourceRows>=50?`当前显示 ${rows} 条（接口上限 50 条）`:total>rows?`当前页 ${rows} 条 / 共 ${total} 条`:`共 ${rows} 条`;
 return <section className="moo-chart-drawer-section moo-chart-drawer-instances">
  <div className="moo-chart-drawer-section-heading"><h3>数据实例（数据中心提供）</h3><span>{ready?`${ready.summary.modeLabel} · ${countText}`:instances.status==='loading'?'正在读取':'—'}</span></div>
  {instances.status==='loading'&&<div className="moo-chart-drawer-loading" role="status"><span aria-hidden="true"/><p>正在从数据中心只读查询该对象关联的实际数据实例…</p></div>}
  {instances.status==='error'&&<div className="moo-chart-drawer-state" role="alert"><h3>数据实例暂时不可用</h3><p>{instances.message}</p><button type="button" onClick={onRetry}>重新查询</button></div>}
  {ready&&<><p className="moo-chart-drawer-instance-note">{countText}。数据由数据中心提供：按当前账号可读的已发布本体版本与来源绑定只读读取；没有绑定数据时回退到已入库文件数据。对象定义来自内核已发布模型。</p><PreviewRecords snapshot={ready.snapshot} object={ready.object} result={ready.result} loadLocalPage={ready.loadLocalPage}/></>}
 </section>;
}
/** Pure drawer body, kept separately so its complete data surface can be rendered in verification. */
export function ChartObjectDrawerContent({objectId,result,instances,onClose,onRetry,closeRef}:{objectId:string;result:DrawerResult;instances:InstanceResult;onClose:()=>void;onRetry:()=>void;closeRef?:React.RefObject<HTMLButtonElement>}){
 return <div className="moo-chart-drawer-backdrop" data-testid="metaontoos-chart-object-drawer" onMouseDown={event=>{if(event.target===event.currentTarget)onClose();}}>
  <aside className="moo-chart-drawer" role="dialog" aria-modal="true" aria-labelledby="moo-chart-drawer-title" data-chart-object-id={objectId}>
   <header className="moo-chart-drawer-header">
    <div><p>图表关联对象</p><h2 id="moo-chart-drawer-title">{result.status==='ready'?result.detail.name:'对象详情'}</h2></div>
    <button ref={closeRef} type="button" className="moo-chart-drawer-close" onClick={onClose} aria-label="关闭对象详情抽屉">×</button>
   </header>
   <div className="moo-chart-drawer-body">
    {result.status==='loading'&&<div className="moo-chart-drawer-loading" role="status"><span aria-hidden="true"/><p>正在读取当前账号可见的内核已发布模型对象详情…</p></div>}
    {result.status==='missing'&&<div className="moo-chart-drawer-state" role="status"><h3>对象已移除或不在可查看范围</h3><p>图表可能来自较早的修订。当前抽屉不会跳转到其他页面，也不会展示未经授权的数据。</p><button type="button" onClick={onRetry}>重新读取</button></div>}
    {result.status==='error'&&<div className="moo-chart-drawer-state" role="alert"><h3>对象详情暂时不可用</h3><p>{result.message}</p><button type="button" onClick={onRetry}>重新读取</button></div>}
    {result.status==='ready'&&(()=>{const detail=result.detail;return <>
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
     <footer className="moo-chart-drawer-source"><span>来源：当前账号可读的内核已发布模型 · 修订 v{detail.revision}</span><span>刷新读取于 {timeText(result.loadedAt)}</span></footer>
    </>;})()}
   </div>
  </aside>
 </div>;
}

type IdentityOptions={identityKey:()=>string|undefined;subscribe:(listener:()=>void)=>()=>void;loadSnapshot?:(signal?:AbortSignal)=>Promise<unknown>;preview?:(request:DataPreviewRequest,signal?:AbortSignal)=>Promise<DataPreviewResult>};
/** Frame-wide drawer host; chart clicks open here instead of changing the main panel. */
export function ChartDrawerHost({identityKey,subscribe,loadSnapshot,preview}:IdentityOptions){
 const state=useSyncExternalStore(subscribeChartDrawer,chartDrawerSnapshot,chartDrawerSnapshot),identity=useSyncExternalStore(subscribe,identityKey);
 const active=Boolean(state&&identity&&state.owner===identity),closeRef=useRef<HTMLButtonElement>(null),previousFocus=useRef<HTMLElement|SVGElement|null>(null),[attempt,setAttempt]=useState(0),[detailLoad,setDetailLoad]=useState<{key:string;result:DrawerResult}|null>(null),[instanceLoad,setInstanceLoad]=useState<{key:string;instances:InstanceResult}|null>(null);
 const requestKey=state?`${state.id}:${state.request}:${attempt}`:'',result=detailLoad?.key===requestKey?detailLoad.result:{status:'loading'} as DrawerResult,instances=instanceLoad?.key===requestKey?instanceLoad.instances:{status:'loading'} as InstanceResult;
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
  const key=requestKey,objectId=state.id;
  if(!loadSnapshot){setDetailLoad({key,result:{status:'error',message:'对象详情服务尚未就绪，请稍后重试。'}});setInstanceLoad({key,instances:{status:'error',message:'数据实例服务尚未就绪，请稍后重试。'}});return;}
  const abort=new AbortController();
  async function read(){
   const snapshot=await loadSnapshot!(abort.signal) as OntologySnapshot;
   if(abort.signal.aborted)return;
   const detail=chartObjectDetail(snapshot,objectId);
   if(!detail){setDetailLoad({key,result:{status:'missing'}});setInstanceLoad({key,instances:{status:'error',message:'对象已移除或不在当前可查看范围，无法查询数据实例。'}});return;}
   setDetailLoad({key,result:{status:'ready',detail,loadedAt:new Date().toISOString()}});
   const object=snapshot.model.working.objects.find(item=>item.id===objectId);
   if(!object){setInstanceLoad({key,instances:{status:'error',message:'对象定义不可用，无法建立实例字段对应。'}});return;}
   if(!preview){setInstanceLoad({key,instances:{status:'error',message:'数据实例服务尚未就绪，请稍后重试。'}});return;}
   let selected:DataPreviewResult|undefined,lastError:unknown;
   for(const mode of chartObjectPreviewModes(snapshot,objectId)){
    try{
     const value=await preview({objectId,mode,...(mode==='local'?{pagination:{page:1,pageSize:20}}:{limit:50})},abort.signal);
     if(abort.signal.aborted)return;
     if(!selected)selected=value;
     if(chartObjectInstanceSummary(value).hasRows){selected=value;break;}
     if(mode==='local')selected=value;
    }catch(error){if(abort.signal.aborted)return;lastError=error;}
   }
   if(!selected)throw lastError instanceof Error?lastError:new Error('没有可读取的数据实例。');
   const chosen=selected;
   const loadLocalPage=chosen.localData?async(pagination:LocalPreviewPageRequest,signal:AbortSignal)=>preview!({objectId,mode:chosen.mode,pagination,...(chosen.mode==='published'&&chosen.modelVersion?{version:chosen.modelVersion}:{})},signal):undefined;
   setInstanceLoad({key,instances:{status:'ready',snapshot,object,result:chosen,summary:chartObjectInstanceSummary(chosen),loadLocalPage}});
  }
  read().catch(error=>{if(!abort.signal.aborted)setDetailLoad({key,result:{status:'error',message:error instanceof Error?error.message:'对象详情暂时不可用，请重试。'}});});
  return()=>abort.abort();
 },[active,requestKey,loadSnapshot,preview]);
 if(!active||!state)return null;
 return <ChartObjectDrawerContent objectId={state.id} result={result} instances={instances} onClose={closeChartObject} onRetry={()=>setAttempt(value=>value+1)} closeRef={closeRef}/>;
}
/** Public extension slots only; no DOM scraping or parsing of assistant prose. */
export function registerMetaOntoOSChartViews(ctx:Context,options:IdentityOptions){
 function useOwner(){const current=useSyncExternalStore(options.subscribe,options.identityKey),owner=useRef(current);if(!owner.current&&current)owner.current=current;return {current,valid:()=>Boolean(owner.current)&&options.identityKey()===owner.current};}
 function open(id:string,owner:{current?:string;valid:()=>boolean}){if(!owner.valid()||!owner.current)return;openChartObject(id,owner.current);}
 function ToolView(props:PropsRuntime<'tool.call.toolview'>){
  const owner=useOwner();if(!owner.current||!owner.valid())return null;
  if(props.phase!=='result')return <p className="moo-agent-chart-status" role="status">正在准备分析图表…</p>;
  if(props.block.isError)return <p className="moo-agent-chart-status" role="alert">图表未生成，请核对数据或当前业务访问权限。</p>;
  const chart=chartsFromToolData([{root:props.block}])[0]?.chart;if(!chart)return <p className="moo-agent-chart-status">图表数据无法显示，请查看工具结果。</p>;
  return <AgentChartView chart={chart} canNavigate={owner.valid()} onOpen={id=>open(id,owner)}/>;
 }
 function TurnCharts(props:PropsRuntime<'conversation.chat.turnTail'>){
  const owner=useOwner(),nodes=props.useChat(snapshot=>snapshot.nodes),source=useMemo(()=>nodes.turnDataSource(props.turn.turn,'tool-call'),[nodes,props.turn.turn]);
  const data=useSyncExternalStore(source.subscribe,source.getSnapshot),charts=useMemo(()=>chartsFromToolData(data),[data]);
  if(!owner.current||!owner.valid()||!charts.length)return null;
  return <div className="moo-agent-chart-reply" data-testid="metaontoos-chart-reply">{charts.map(({callId,chart})=><AgentChartView key={callId} chart={chart} canNavigate={owner.valid()} onOpen={id=>open(id,owner)}/>)}</div>;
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
 ctx.effect(()=>ctx.slots.inject('tool.call.toolview',()=>{const stops=[ctx.slots.register({name:'tool.call.toolview',key:'metaontoos_ontology_chart'},ToolView),ctx.slots.register({name:'tool.call.toolview',key:'metaontoos_show_chart'},ToolView),ctx.slots.register({name:'tool.call.toolview',key:'metaontoos_ontology_path'},PathToolView)];return()=>stops.forEach(stop=>stop());}));
 ctx.effect(()=>ctx.slots.inject('conversation.chat.turnTail',()=>ctx.slots.register({name:'conversation.chat.turnTail',id:'metaontoos-analysis-charts',order:10},TurnCharts)));
 ctx.effect(()=>ctx.slots.inject('conversation.chat.turnTail',()=>ctx.slots.register({name:'conversation.chat.turnTail',id:'metaontoos-analysis-paths',order:11},TurnPaths)));
 ctx.effect(()=>ctx.slots.inject('shell.overlay',()=>ctx.slots.register({name:'shell.overlay',id:'metaontoos-chart-object-drawer',order:80},()=><ChartDrawerHost identityKey={options.identityKey} subscribe={options.subscribe} loadSnapshot={options.loadSnapshot} preview={options.preview}/>)));
}
