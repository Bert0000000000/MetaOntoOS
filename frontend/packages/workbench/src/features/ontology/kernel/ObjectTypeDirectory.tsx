import React,{useMemo,useState} from 'react';
import type {ModelKey,ModelRecord,RelationType} from '../../../contracts/ontology-kernel.ts';

const nameOrder=new Intl.Collator('zh-Hans',{numeric:true,sensitivity:'base'});

/** How many relation types name this object in any of their roles. */
function relationCount(relations:RelationType[],objectId:string):number{
 let count=0;
 for(const relation of relations)if((relation.roles??[]).some(role=>(role.objectTypeIds??[]).includes(objectId)))count++;
 return count;
}

export interface ObjectTypeDirectoryProps{
 record?:ModelRecord;
 busy:boolean;
 error?:string;
 disabled?:boolean;
 onOpen:(key:ModelKey,objectId:string)=>void;
 onRefresh:()=>void;
 onOpenVersions:()=>void;
}

/**
 * The center's landing: one row per 本体对象, because an object type *is* the ontology — it carries
 * its own attributes, relations and rules. Readers never enter a model container to find objects.
 * The rows come from the effective (published, active) snapshot; version records stay behind the
 * explicit 本体版本 entry so the landing keeps a single level.
 */
export function ObjectTypeDirectory({record,busy,error,disabled=false,onOpen,onRefresh,onOpenVersions}:ObjectTypeDirectoryProps){
 const [filter,setFilter]=useState('');
 const query=filter.trim().toLocaleLowerCase();
 const objects=record?.definition.objectTypes??[];
 const relations=record?.definition.relationTypes??[];
 const ordered=useMemo(()=>[...objects].sort((left,right)=>nameOrder.compare(left.name||left.id,right.name||right.id)),[objects]);
 const matched=query?ordered.filter(object=>[object.name,object.id,object.key,object.description].some(text=>typeof text==='string'&&text.toLocaleLowerCase().includes(query))):ordered;
 const key=record?{modelId:record.definition.modelId,version:record.definition.version}:undefined;
 return <section className="model-object-directory" aria-label="本体对象列表" aria-busy={busy}>
  <header className="model-object-directory-head">
   <div>
    <p className="model-object-summary">{record?`生效版本 ${record.definition.version} · 修订 ${record.revision} · 共 ${objects.length} 个本体对象`:'正在读取当前生效的本体版本'}</p>
    <label className="model-object-filter"><span>筛选本体</span><input type="search" name="object-filter" value={filter} placeholder="输入名称或标识" autoComplete="off" onChange={event=>setFilter(event.target.value)}/></label>
   </div>
   <div className="model-object-directory-actions">
    <button type="button" className="model-outline" disabled={busy} onClick={onRefresh}>刷新</button>
    <button type="button" className="model-outline" onClick={onOpenVersions}>本体版本</button>
   </div>
  </header>
  {error&&<p role="alert" className="model-error">{error}</p>}
  {busy&&!record&&<p role="status" className="model-landing-loading">正在读取生效版本…</p>}
  {!busy&&objects.length===0&&<div className="model-object-empty"><p>当前生效版本里还没有本体对象。</p><p className="model-object-hint">从“本体版本”选择或新建一个本体，在其中定义第一个对象类型。</p></div>}
  {objects.length>0&&matched.length===0&&<div className="model-object-empty"><p>没有匹配“{filter.trim()}”的本体对象。</p><button type="button" className="model-outline" onClick={()=>setFilter('')}>清除筛选</button></div>}
  {matched.length>0&&<ul className="model-object-list">{matched.map(object=><li key={object.id}>
   <button type="button" className="model-object-row" disabled={disabled||!key} onClick={()=>key&&onOpen(key,object.id)}>
    <span className="model-object-name">{object.name||object.id}</span>
    <span className="model-object-meta"><code>{object.id}</code><span>{object.properties.length} 个属性 · {relationCount(relations,object.id)} 条关系</span></span>
   </button>
  </li>)}</ul>}
  {query&&objects.length>0&&<p className="model-object-count" role="status">匹配 {matched.length} / 共 {objects.length} 个本体对象</p>}
 </section>;
}
