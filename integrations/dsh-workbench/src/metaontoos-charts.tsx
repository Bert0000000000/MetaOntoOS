import React,{useMemo,useRef,useSyncExternalStore} from 'react';
import type {Context} from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-ui-chat/client';
import type {} from '@deepseek-ai/dsh-client-ui-tool/client';
import type {PropsRuntime} from '@deepseek-ai/dsh-client-ui-slots';
import {chartsFromToolData,ontologyObjectHash,validateAgentChart,type AgentChart,type ChartPoint} from '../../../frontend/packages/workbench/src/contracts/agent-chart.mjs';

const colors=['var(--moo-color-accent,#dc2626)','#3b82f6','#16a34a','#d97706','#8b5cf6','#0891b2'];
const number=(value:number)=>new Intl.NumberFormat('zh-CN',{maximumFractionDigits:3,notation:Math.abs(value)>=1e7?'compact':'standard'}).format(value);
type ChartProps={chart:AgentChart;canNavigate:boolean;onOpen:(id:string)=>void};
function activation(point:ChartPoint,canNavigate:boolean,onOpen:(id:string)=>void){
 const id=point.target?.objectId,enabled=canNavigate&&Boolean(id);
 const open=enabled?()=>onOpen(id!):undefined;
 return {'data-chart-object':id,role:enabled?'button':undefined,tabIndex:enabled?0:undefined,'aria-label':`${point.label}：${number(point.value)}${enabled?'，打开对象详情':''}`,onClick:open,onKeyDown:enabled?(event:React.KeyboardEvent<SVGGElement>)=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();open!();}}:undefined};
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
   return <g key={index} {...activation(point,canNavigate,onOpen)}>{shape}<title>{`${point.label}：${number(point.value)}${chart.unit}（${number(point.value/total*100)}%）`}</title></g>;
  })}</svg><ul className="moo-agent-chart-legend">{points.map((point,index)=><li key={index}><i style={{background:colors[index%colors.length]}}/><span>{point.label}</span><strong>{number(point.value)}{chart.unit}</strong></li>)}</ul></div>;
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
   <title>{`${point.label}：${number(point.value)}${chart.unit}`}</title>
  </g>)}
 </svg></div>;
}
/** The same accessible chart renders for live tools and durable transcript replay. */
export function AgentChartView({chart,canNavigate,onOpen}:ChartProps){
 const source=chart.source;
 return <section className="moo-agent-chart" data-testid="metaontoos-chart" data-chart-kind={chart.chart}>
  <header><h4>{chart.title}</h4>{chart.unit&&<span>单位：{chart.unit}</span>}</header>
  {chart.points.length?<ChartPlot chart={chart} canNavigate={canNavigate} onOpen={onOpen}/>:<p className="moo-agent-chart-empty" role="status">暂无数据；当前范围没有可统计的对象。</p>}
  <footer><span>{source.label}</span>{source.kind==='ontology-model'?<span>本体草稿 v{source.revision} · 读取于 {new Date(source.readAt).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</span>:<span className="moo-agent-chart-unverified">用户提供或 Agent 整理，未经平台取数核验</span>}{chart.points.some(p=>p.target)&&<span>点击图形或下表对象，打开当前有权查看的详情。</span>}</footer>
  <details><summary>查看数据表（{chart.points.length}项）</summary><div className="moo-agent-chart-table"><table><thead><tr><th scope="col">对象 / 类别</th><th scope="col">数值{chart.unit?`（${chart.unit}）`:''}</th></tr></thead><tbody>{chart.points.map((point,index)=><tr key={index}><th scope="row">{point.target?<button type="button" disabled={!canNavigate} onClick={()=>onOpen(point.target!.objectId)} aria-label={`打开对象详情：${point.label}`}>{point.label}</button>:point.label}</th><td>{number(point.value)}</td></tr>)}</tbody></table></div></details>
 </section>;
}
type IdentityOptions={identityKey:()=>string|undefined;subscribe:(listener:()=>void)=>()=>void};
/** Public extension slots only; no DOM scraping or parsing of assistant prose. */
export function registerMetaOntoOSChartViews(ctx:Context,options:IdentityOptions){
 function useOwner(){const current=useSyncExternalStore(options.subscribe,options.identityKey),owner=useRef(current);if(!owner.current&&current)owner.current=current;return {current,valid:()=>Boolean(owner.current)&&options.identityKey()===owner.current};}
 function open(id:string,valid:()=>boolean){if(!valid())return;const hash=ontologyObjectHash(id);if(window.location.hash===hash)window.dispatchEvent(new Event('hashchange'));else window.location.hash=hash;}
 function ToolView(props:PropsRuntime<'tool.call.toolview'>){
  const owner=useOwner();if(!owner.current||!owner.valid())return null;
  if(props.phase!=='result')return <p className="moo-agent-chart-status" role="status">正在准备分析图表…</p>;
  if(props.block.isError)return <p className="moo-agent-chart-status" role="alert">图表未生成，请核对数据或当前业务访问权限。</p>;
  const chart=chartsFromToolData([{root:props.block}])[0]?.chart;if(!chart)return <p className="moo-agent-chart-status">图表数据无法显示，请查看工具结果。</p>;
  return <AgentChartView chart={chart} canNavigate={owner.valid()} onOpen={id=>open(id,owner.valid)}/>;
 }
 function TurnCharts(props:PropsRuntime<'conversation.chat.turnTail'>){
  const owner=useOwner(),nodes=props.useChat(snapshot=>snapshot.nodes),source=useMemo(()=>nodes.turnDataSource(props.turn.turn,'tool-call'),[nodes,props.turn.turn]);
  const data=useSyncExternalStore(source.subscribe,source.getSnapshot),charts=useMemo(()=>chartsFromToolData(data),[data]);
  if(!owner.current||!owner.valid()||!charts.length)return null;
  return <div className="moo-agent-chart-reply" data-testid="metaontoos-chart-reply">{charts.map(({callId,chart})=><AgentChartView key={callId} chart={chart} canNavigate={owner.valid()} onOpen={id=>open(id,owner.valid)}/>)}</div>;
 }
 ctx.effect(()=>ctx.slots.inject('tool.call.toolview',()=>{const stops=['metaontoos_ontology_chart','metaontoos_show_chart'].map(key=>ctx.slots.register({name:'tool.call.toolview',key},ToolView));return()=>stops.forEach(stop=>stop());}));
 ctx.effect(()=>ctx.slots.inject('conversation.chat.turnTail',()=>ctx.slots.register({name:'conversation.chat.turnTail',id:'metaontoos-analysis-charts',order:10},TurnCharts)));
}
