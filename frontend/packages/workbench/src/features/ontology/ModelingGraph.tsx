import React,{useId,useState} from 'react';
import type { OntologyModel } from '../../contracts/ontology.ts';
import { records } from '../../services/modeling-helpers.ts';
import { useWorkbenchUI } from '../../ui/WorkbenchUI';
export function Topology({nodes,edges,label,onSelect}:{nodes:{id:string;name:string}[];edges:{from:string;to:string;label:string;hierarchy?:boolean;direction?:string}[];label:string;onSelect?:(id:string)=>void}){
  const arrowId=`moo-graph-arrow-${useId().replace(/:/g,'')}`;
  const ids=new Set(nodes.map(node=>node.id)),next=new Map(nodes.map(node=>[node.id,new Set<string>()])),incoming=new Map(nodes.map(node=>[node.id,0]));
  const visibleEdges=edges.filter(edge=>ids.has(edge.from)&&ids.has(edge.to)),pairs=visibleEdges.map(edge=>JSON.stringify([edge.from,edge.to].sort())),counts=new Map<string,number>(),used=new Map<string,number>();
  for(const pair of pairs)counts.set(pair,(counts.get(pair)||0)+1);
  const lanes=pairs.map(pair=>{const lane=used.get(pair)||0;used.set(pair,lane+1);return lane;}),maxParallel=Math.max(1,...counts.values());
  const layoutEdges=edges.some(edge=>edge.hierarchy&&ids.has(edge.from)&&ids.has(edge.to))?edges.filter(edge=>edge.hierarchy):edges;
  for(const edge of layoutEdges)if(edge.from!==edge.to&&ids.has(edge.from)&&ids.has(edge.to)&&!next.get(edge.from)!.has(edge.to)){next.get(edge.from)!.add(edge.to);incoming.set(edge.to,incoming.get(edge.to)!+1);}
  const queue=nodes.filter(node=>incoming.get(node.id)===0).map(node=>node.id),levels=new Map<string,number>();
  for(const id of queue)levels.set(id,0);
  for(let i=0;i<queue.length;i++)for(const to of next.get(queue[i])!){levels.set(to,Math.max(levels.get(to)||0,(levels.get(queue[i])||0)+1));incoming.set(to,incoming.get(to)!-1);if(incoming.get(to)===0)queue.push(to);}
  // Cyclic relationships still get a finite, non-overlapping layout.
  const rows=new Map<number,number>(),positions=new Map(nodes.map(node=>{const level=incoming.get(node.id)!>0?0:levels.get(node.id)||0,row=rows.get(level)||0;rows.set(level,row+1);return [node.id,{x:40+maxParallel*24+level*280,y:40+maxParallel*16+row*100}];}));
  const width=Math.max(620,...Array.from(positions.values(),p=>p.x+270+maxParallel*24)),height=Math.max(160,...Array.from(positions.values(),p=>p.y+100+maxParallel*16));
  const relations=visibleEdges.filter(edge=>!edge.hierarchy);
  return <><div className="moo-modeling-graph"><svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} style={{width,minWidth:width}}><defs><marker id={arrowId} markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto-start-reverse"><path d="M0 0L7 3L0 6" fill="currentColor"/></marker></defs>{visibleEdges.map((edge,i)=>{const a=positions.get(edge.from)!,b=positions.get(edge.to)!,direction=edge.direction||'forward',directionName=direction==='bidirectional'?'双向':direction==='forward'?'单向':direction==='undirected'?'无向':direction;
    const lane=lanes[i],self=edge.from===edge.to,forward=b.x>a.x,sameColumn=a.x===b.x,sx=a.x+(self||forward?210:0),sy=a.y+(self?12:25),ex=b.x+(self?210:forward||sameColumn?0:210),ey=b.y+(self?38:25),bend=self?a.x+270+lane*24:sameColumn?a.x-48-lane*24:(sx+ex)/2,offset=self||sameColumn?0:(lane-(counts.get(pairs[i])!-1)/2)*32;
    return <g key={i} aria-label={`${edge.label} · ${directionName}`}><title>{`${edge.label} · ${directionName}`}</title><path d={`M${sx},${sy} C${bend},${sy+offset} ${bend},${ey+offset} ${ex},${ey}`} fill="none" stroke="currentColor" strokeDasharray={edge.hierarchy?'5 4':undefined} markerStart={direction==='bidirectional'?`url(#${arrowId})`:undefined} markerEnd={direction==='forward'||direction==='bidirectional'?`url(#${arrowId})`:undefined}/>{!edge.hierarchy&&<text className="moo-graph-edge-number" x={(sx+ex+6*bend)/8} y={(sy+ey)/2+offset*.75-9+(sameColumn&&lane%2?10:0)} textAnchor="middle">{relations.indexOf(edge)+1}</text>}</g>;
  })}{nodes.map(node=>{const p=positions.get(node.id)!;return <g key={node.id} transform={`translate(${p.x},${p.y})`} role={onSelect?'button':undefined} tabIndex={onSelect?0:undefined} onClick={()=>onSelect?.(node.id)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();onSelect?.(node.id);}}} aria-label={node.name}><rect width="210" height="50" rx="8"/><text x="12" y="30">{node.name.length>17?node.name.slice(0,17)+'…':node.name}</text><title>{`${node.name} · ${node.id}`}</title></g>;})}</svg>{!nodes.length&&<p>尚无已保存的拓扑节点。</p>}</div>{nodes.length>0&&<div className="moo-graph-legend"><p>虚线：组织归属 · 实线：业务关系或后续步骤 · 箭头：关系方向</p>{relations.length>0&&<ol>{relations.map((edge,i)=><li key={i}><strong>{edge.label}</strong><span>{nodes.find(n=>n.id===edge.from)?.name} {edge.direction==='bidirectional'?'↔':edge.direction==='undirected'?'—':'→'} {nodes.find(n=>n.id===edge.to)?.name}</span></li>)}</ol>}</div>}</>;
}
export function ModelingGraph({model,onObject}:{model:OntologyModel;onObject:(id:string)=>void}){
  const {Input}=useWorkbenchUI(),[query,setQuery]=useState('');
  const nodes=model.working.objects.filter(o=>`${o.name} ${o.key}`.toLowerCase().includes(query.toLowerCase()));
  const edges=[...model.working.objects.filter(o=>o.parentId).map(o=>({from:o.parentId,to:o.id,label:'组织归属',hierarchy:true})),...model.working.relations.map(r=>({from:String(r.from),to:String(r.to),label:String(r.name),direction:String(r.direction||'forward')}))];
  return <section className="moo-modeling-panel"><div className="moo-object-section-heading"><div><h2>本体图谱</h2><p>按已保存的父子层级和关系定义绘制。点击节点定位对象。</p></div><span className="moo-modeling-count">{nodes.length} 个对象</span></div><div className="moo-modeling-toolbar"><Input aria-label="搜索图谱对象" placeholder="搜索对象名称或编码" value={query} onChange={e=>setQuery(e.target.value)}/></div><Topology nodes={nodes} edges={edges} label="已保存的本体对象关系图" onSelect={onObject}/><div className="moo-modeling-cards moo-graph-object-list">{nodes.map(o=><button type="button" key={o.id} onClick={()=>onObject(o.id)}>{o.name} <small>{o.key}</small></button>)}</div></section>;
}
export function FlowTopology({value}:{value:Record<string,unknown>}){
  const steps=records(value.steps);
  return <Topology nodes={steps.map(s=>({id:String(s.id),name:String(s.name||s.id)}))} edges={steps.flatMap(s=>(Array.isArray(s.nextIds)?s.nextIds:[]).map(to=>({from:String(s.id),to:String(to),label:String(s.kind)})))} label="语义编排后续步骤拓扑"/>;
}
