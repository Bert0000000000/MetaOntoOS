import React,{useId,useState} from 'react';
import type { OntologyModel } from '../../contracts/ontology.ts';
import { records } from '../../services/modeling-helpers.ts';
import { useWorkbenchUI } from '../../ui/WorkbenchUI';
export function Topology({nodes,edges,label,onSelect}:{nodes:{id:string;name:string}[];edges:{from:string;to:string;label:string;hierarchy?:boolean;direction?:string}[];label:string;onSelect?:(id:string)=>void}){
  const arrowId=`moo-graph-arrow-${useId().replace(/:/g,'')}`;
  const positions=new Map(nodes.map((node,i)=>[node.id,{x:40+(i%3)*240,y:40+Math.floor(i/3)*130}]));
  return <div className="moo-modeling-graph"><svg role="img" aria-label={label} viewBox={`0 0 760 ${Math.max(180,Math.ceil(nodes.length/3)*130+35)}`}><defs><marker id={arrowId} markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto-start-reverse"><path d="M0 0L7 3L0 6" fill="currentColor"/></marker></defs>{edges.map((edge,i)=>{const a=positions.get(edge.from),b=positions.get(edge.to),direction=edge.direction||'forward',directionName=direction==='bidirectional'?'双向':direction==='forward'?'单向':direction==='undirected'?'无向':direction;return a&&b?<g key={i} aria-label={`${edge.label} · ${directionName}`}><path d={`M${a.x+95},${a.y+42} Q${a.x+170},${(a.y+b.y)/2+75} ${b.x+95},${b.y}`} fill="none" stroke="currentColor" strokeDasharray={edge.hierarchy?'5 4':undefined} markerStart={direction==='bidirectional'?`url(#${arrowId})`:undefined} markerEnd={direction==='forward'||direction==='bidirectional'?`url(#${arrowId})`:undefined}/><text x={(a.x+b.x)/2+100} y={(a.y+b.y)/2+58}>{`${edge.label}${direction!=='forward'?`（${directionName}）`:''}`}</text></g>:null;})}{nodes.map(node=>{const p=positions.get(node.id)!;return <g key={node.id} transform={`translate(${p.x},${p.y})`} role={onSelect?'button':undefined} tabIndex={onSelect?0:undefined} onClick={()=>onSelect?.(node.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' ')onSelect?.(node.id);}} aria-label={node.name}><rect width="190" height="42" rx="6"/><text x="10" y="26">{node.name.length>17?node.name.slice(0,17)+'…':node.name}</text><title>{`${node.name} · ${node.id}`}</title></g>;})}</svg>{!nodes.length&&<p>尚无已保存的拓扑节点。</p>}</div>;
}
export function ModelingGraph({model,onObject}:{model:OntologyModel;onObject:(id:string)=>void}){
  const {Input}=useWorkbenchUI(),[query,setQuery]=useState('');
  const nodes=model.working.objects.filter(o=>`${o.name} ${o.key}`.toLowerCase().includes(query.toLowerCase()));
  const edges=[...model.working.objects.filter(o=>o.parentId).map(o=>({from:o.parentId,to:o.id,label:'组织归属',hierarchy:true})),...model.working.relations.map(r=>({from:String(r.from),to:String(r.to),label:String(r.name),direction:String(r.direction||'forward')}))];
  return <section className="moo-modeling-panel"><h2>本体图谱</h2><p>按已保存的父子层级和关系定义绘制。点击节点定位对象。</p><Input aria-label="搜索图谱对象" placeholder="搜索对象名称或编码" value={query} onChange={e=>setQuery(e.target.value)}/><Topology nodes={nodes} edges={edges} label="已保存的本体对象关系图" onSelect={onObject}/><div className="moo-modeling-cards">{nodes.map(o=><button type="button" key={o.id} onClick={()=>onObject(o.id)}>{o.name} <small>{o.key}</small></button>)}</div></section>;
}
export function FlowTopology({value}:{value:Record<string,unknown>}){
  const steps=records(value.steps);
  return <Topology nodes={steps.map(s=>({id:String(s.id),name:String(s.name||s.id)}))} edges={steps.flatMap(s=>(Array.isArray(s.nextIds)?s.nextIds:[]).map(to=>({from:String(s.id),to:String(to),label:String(s.kind)})))} label="语义编排后续步骤拓扑"/>;
}
