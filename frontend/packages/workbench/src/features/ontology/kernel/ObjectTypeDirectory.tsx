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
}

/**
 * The center's landing: one row per 本体对象, because an object type *is* the ontology — it carries
 * its own attributes, relations and rules. Readers never enter a model container to find objects,
 * and the landing deliberately has no version-record level: the rows come from the effective
 * (published, active) snapshot, so there is exactly one hierarchy in the center.
 */
export function ObjectTypeDirectory({record,busy,error,disabled=false,onOpen,onRefresh}:ObjectTypeDirectoryProps){
 const [filter,setFilter]=useState('');
 const query=filter.trim().toLocaleLowerCase();
 const objects=record?.definition.objectTypes??[];
 const relations=record?.definition.relationTypes??[];
 const ordered=useMemo(()=>[...objects].sort((left,right)=>nameOrder.compare(left.name||left.id,right.name||right.id)),[objects]);
 const matched=query?ordered.filter(object=>[object.name,object.id,object.key,object.description].some(text=>typeof text==='string'&&text.toLocaleLowerCase().includes(query))):ordered;
 const key=record?{modelId:record.definition.modelId,version:record.definition.version}:undefined;
 const message=error?error.replace(/（[A-Z0-9_]+）\s*$/,'').trim():'';
 const technicalCode=error?/（([A-Z0-9_]+)）\s*$/.exec(error)?.[1]:undefined;
 return <section className="model-object-directory" aria-label="本体对象列表" aria-busy={busy}>
  <header className="model-object-directory-head">
   <div>
    <p className="model-object-summary">{record?`生效版本 ${record.definition.version} · 修订 ${record.revision} · 共 ${objects.length} 个本体对象`:error?'当前生效版本暂时无法读取':'正在读取当前生效的本体版本'}</p>
    <label className="model-object-filter"><span>筛选本体</span><input type="search" name="object-filter" value={filter} placeholder="输入名称或标识" autoComplete="off" onChange={event=>setFilter(event.target.value)}/></label>
   </div>
   <div className="model-object-directory-actions">
    <button type="button" className="model-outline" disabled={busy} onClick={onRefresh}>刷新</button>
   </div>
  </header>
  {error&&<div className="model-object-empty" role="alert"><h3>本体定义暂时无法读取</h3><p>{message||'请稍后重新读取当前生效的本体版本。'}</p><p className="model-object-hint">读取失败不等于“没有对象”。先重新读取；仍失败时再核对发布状态或联系平台管理员。</p><button type="button" className="model-outline" disabled={busy} onClick={onRefresh}>重新读取</button>{technicalCode&&<details className="model-object-hint"><summary>技术详情</summary><p>错误码 {technicalCode}</p></details>}</div>}
  {busy&&!record&&!error&&<p role="status" className="model-landing-loading">正在读取生效版本…</p>}
  {!busy&&!error&&objects.length===0&&<div className="model-object-empty"><p>当前生效版本里还没有本体对象。</p><p className="model-object-hint">上传文档识别，或在本体工作台里定义第一个对象类型。</p></div>}
  {objects.length>0&&matched.length===0&&<div className="model-object-empty"><p>没有匹配“{filter.trim()}”的本体对象。</p><button type="button" className="model-outline" onClick={()=>setFilter('')}>清除筛选</button></div>}
  {matched.length>0&&<ul className="model-object-list">{matched.map(object=><li key={object.id}>
   <button type="button" className="model-object-row" disabled={disabled||!key} title={object.id} onClick={()=>key&&onOpen(key,object.id)}>
    <span className="model-object-name">{object.name||object.id}</span>
    <span className="model-object-meta"><span>{object.properties.length} 个属性 · {relationCount(relations,object.id)} 条关系</span></span>
   </button>
  </li>)}</ul>}
  {query&&objects.length>0&&<p className="model-object-count" role="status">匹配 {matched.length} / 共 {objects.length} 个本体对象</p>}
 </section>;
}
