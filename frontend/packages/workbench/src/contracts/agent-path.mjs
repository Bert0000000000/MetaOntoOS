import {validChartObjectId} from './agent-chart.mjs';

const fail=()=>{throw new Error('图谱路径数据格式无效、超出限制或包含不支持的字段。');};
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const text=(value,max,empty=false)=>{if(typeof value!=='string'||value.length>max||(!empty&&!value.trim())||/[\x00-\x1f\x7f]/.test(value))fail();return value;};
function keys(value,required,optional=[]){if(!record(value)||Reflect.ownKeys(value).length!==Object.keys(value).length||required.some(key=>!Object.hasOwn(value,key))||Object.keys(value).some(key=>!required.includes(key)&&!optional.includes(key)))fail();}
const iso=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
export const pathToolNames=Object.freeze(['metaontoos_ontology_path']);

/** Validate both live output and persisted transcript replay. @returns {import('./agent-path.d.mts').AgentPath} */
export function validateAgentPath(value){
 keys(value,['schemaVersion','kind','mode','status','title','nodes','edges','source'],['message']);
 if(value.schemaVersion!==1||value.kind!=='metaontoos-path'||value.mode!=='ontology'||!['complete','no-path'].includes(value.status))fail();
 text(value.title,200);if(value.message!==undefined)text(value.message,500);
 if(!Array.isArray(value.nodes)||value.nodes.length>8||!Array.isArray(value.edges)||value.edges.length>7)fail();
 const ids=new Set();
 for(const node of value.nodes){keys(node,['objectId','label','key']);if(!validChartObjectId(node.objectId)||ids.has(node.objectId))fail();ids.add(node.objectId);text(node.label,120);text(node.key,100,true);}
 for(const edge of value.edges){
  keys(edge,['relationId','label','from','to','traversal','cardinality']);
  if(!validChartObjectId(edge.relationId)||!validChartObjectId(edge.from)||!validChartObjectId(edge.to)||!['forward','reverse'].includes(edge.traversal))fail();
  text(edge.label,120);text(edge.cardinality,80,true);
 }
 if(value.status==='complete'&&value.edges.length!==Math.max(0,value.nodes.length-1))fail();
 if(value.status==='no-path'&&value.edges.length!==0)fail();
 for(let index=0;index<value.edges.length;index++){
  const edge=value.edges[index],left=value.nodes[index]?.objectId,right=value.nodes[index+1]?.objectId;
  if(!left||!right||(edge.traversal==='forward'?edge.from!==left||edge.to!==right:edge.from!==right||edge.to!==left))fail();
 }
 const source=value.source;keys(source,['kind','label','revision','readAt']);
 if(source.kind!=='ontology-model'||!Number.isSafeInteger(source.revision)||source.revision<0||!iso(source.readAt))fail();
 text(source.label,500);
 if(new TextEncoder().encode(JSON.stringify(value)).byteLength>32*1024)fail();
 return JSON.parse(JSON.stringify(value));
}

/** Shortest undirected path over authorized ontology relation definitions. */
export function ontologyPath(snapshot,args,readAt=new Date().toISOString()){
 keys(args,['from','to'],['maxDepth']);
 text(args.from,160);text(args.to,160);
 const from=args.from.trim(),to=args.to.trim();if(!from||!to)fail();
 const maxDepth=args.maxDepth??5;
 if(!Number.isSafeInteger(maxDepth)||maxDepth<1||maxDepth>5)fail();
 if(!record(snapshot)||snapshot.source!=='database'||!Number.isSafeInteger(snapshot.revision)||snapshot.revision<0||!record(snapshot.model)||!record(snapshot.model.working))fail();
 const objects=Array.isArray(snapshot.model.working.objects)?snapshot.model.working.objects:[],relations=Array.isArray(snapshot.model.working.relations)?snapshot.model.working.relations:[];
 const object=(value)=>objects.filter(item=>item&&(item.id===value||item.key===value||item.name===value));
 const resolve=value=>{
  const matches=object(value);
  if(!matches.length)throw new Error('未找到对应的本体对象，请核对名称、编码或标识。');
  if(matches.length>1)throw new Error('本体对象名称不唯一，请使用对象编码或标识。');
  return matches[0];
 };
 const start=resolve(from),target=resolve(to);
 if(!validChartObjectId(start.id)||!validChartObjectId(target.id))fail();
 const node=item=>({objectId:item.id,label:text(item.name,120),key:typeof item.key==='string'?item.key:''});
 if(start.id===target.id)return validateAgentPath({schemaVersion:1,kind:'metaontoos-path',mode:'ontology',status:'complete',title:`${text(start.name,120)} 对象路径`,nodes:[node(start)],edges:[],source:{kind:'ontology-model',label:'本体关系路径 · 建模定义',revision:snapshot.revision,readAt}});
 const adjacency=new Map();
 const add=(from,entry)=>{const list=adjacency.get(from)||[];list.push(entry);adjacency.set(from,list);};
 for(const relation of relations){
  if(!record(relation)||!validChartObjectId(relation.id)||!validChartObjectId(relation.from)||!validChartObjectId(relation.to))continue;
  const edge={relationId:relation.id,label:text(relation.name||relation.key||relation.id,120),from:relation.from,to:relation.to,cardinality:typeof relation.cardinality==='string'?relation.cardinality:''};
  add(relation.from,{next:relation.to,edge:{...edge,traversal:'forward'}});
  if(relation.from!==relation.to)add(relation.to,{next:relation.from,edge:{...edge,traversal:'reverse'}});
 }
 const queue=[{id:start.id,nodes:[start],edges:[],seen:new Set([start.id])}],visited=new Set([start.id]);
 let found;
 for(let index=0;index<queue.length&&!found;index++){
  const current=queue[index];if(current.edges.length>=maxDepth)continue;
  const choices=(adjacency.get(current.id)||[]).slice().sort((a,b)=>a.edge.relationId.localeCompare(b.edge.relationId)||a.next.localeCompare(b.next));
  for(const choice of choices){
   if(current.seen.has(choice.next))continue;
   const nextObject=objects.find(item=>item.id===choice.next);if(!nextObject)continue;
   const next={id:choice.next,nodes:[...current.nodes,nextObject],edges:[...current.edges,choice.edge],seen:new Set([...current.seen,choice.next])};
   if(choice.next===target.id){found=next;break;}
   if(!visited.has(choice.next)){visited.add(choice.next);queue.push(next);}
  }
 }
 const source={kind:'ontology-model',label:'本体关系路径 · 建模定义',revision:snapshot.revision,readAt};
 if(!found)return validateAgentPath({schemaVersion:1,kind:'metaontoos-path',mode:'ontology',status:'no-path',title:`${text(start.name,120)} → ${text(target.name,120)}`,message:'当前本体关系定义中未找到指定深度的连通路径。',nodes:[node(start),node(target)],edges:[],source});
 return validateAgentPath({schemaVersion:1,kind:'metaontoos-path',mode:'ontology',status:'complete',title:`${text(start.name,120)} → ${text(target.name,120)}`,nodes:found.nodes.map(node),edges:found.edges,source});
}

/** Read only our completed path tool records, including nested PTC descendants. */
export function pathsFromToolData(data){
 const result=[],seen=new Set();let visited=0;
 function visit(block,depth){
  if(!record(block)||depth>12||++visited>2000)return;
  if(block.kind==='tool-result'&&block.isError===false&&pathToolNames.includes(block.name)&&typeof block.callId==='string'&&!seen.has(block.callId)){
   try{const path=validateAgentPath(block.meta?.metaontoosPath);seen.add(block.callId);result.push({callId:block.callId,path});}catch{/* Other or malformed tools keep the official fallback. */}
  }
  if(Array.isArray(block.subCalls))for(const child of block.subCalls)visit(child,depth+1);
 }
 if(Array.isArray(data))for(const item of data)visit(item?.root,0);
 return result;
}
