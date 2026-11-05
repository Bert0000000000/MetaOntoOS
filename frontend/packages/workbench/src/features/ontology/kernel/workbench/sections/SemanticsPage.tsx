import React,{useState} from 'react';
import type {OntologyModel} from '../../../../../contracts/ontology.ts';
import type {FormRecord} from '../../../modeling-fields.ts';
import {semanticKinds} from '../../../modeling-fields';
import {semanticReferenceLabel} from '../../../../../services/object-publication.ts';
import {useWorkbenchUI} from '../../../../../ui/WorkbenchUI.tsx';
import {currentSemanticValue} from '../record-templates.ts';

/** 语义与口径: global semantic library, rendered with the legacy semantic card layout. */
export function SemanticsPage({model,readonly,busy,onCreate,onEdit,onDelete,onToggleDeprecated}:{
 model:OntologyModel;readonly:boolean;busy:boolean;
 onCreate:()=>void;onEdit:(value:FormRecord)=>void;onDelete:(id:string,name:string)=>void;onToggleDeprecated:(id:string,deprecated:boolean)=>void;
}){
 const {Button,Input}=useWorkbenchUI(),[query,setQuery]=useState(''),[kind,setKind]=useState('');
 const items=model.semantics.items.filter(item=>{
  const value=currentSemanticValue(item)??{};
  const definitions=[value,...item.versions.map(version=>version.snapshot)].filter(entry=>entry&&typeof entry==='object') as FormRecord[];
  return definitions.some(definition=>(!kind||definition.kind===kind)&&`${String(definition.name??'')} ${String(definition.key??'')} ${(Array.isArray(definition.synonyms)?definition.synonyms:[]).join(' ')}`.toLowerCase().includes(query.trim().toLowerCase()));
 });
 return <section className="moo-modeling-panel">
  <div className="moo-object-section-heading"><div><h2>语义与口径</h2><p>语义保存为草稿，可先关联对象和属性；随本体发布时冻结副本。</p></div><div className="moo-object-actions"><select aria-label="筛选语义类型" value={kind} onChange={event=>setKind(event.target.value)}><option value="">全部类型</option>{Object.entries(semanticKinds).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select><Input aria-label="搜索语义定义" placeholder="搜索名称、编码或同义词" value={query} onChange={event=>setQuery(event.target.value)}/><Button variant="primary" disabled={readonly||busy} onClick={onCreate}>创建语义定义</Button></div></div>
  {items.length?<div className="moo-modeling-cards">{items.map(item=>{
   const value=currentSemanticValue(item)??{},draft=Boolean(item.draft);
   return <article className="moo-modeling-card" key={item.id}>
    <h3>{String(value.name||item.id)} <span className="moo-object-tag">{semanticKinds[String(value.kind)]||'语义'}{item.deprecated?' · 已停用':''}</span></h3>
    <p>{String(value.definition||'尚未填写定义')}</p>
    <p className="moo-object-muted">{String(value.key||'')} · {draft?'有已保存草稿':'无草稿'} · {item.versions.length} 个历史副本</p>
    <div className="moo-object-actions">
     <Button variant="outline" size="sm" disabled={readonly||busy} onClick={()=>onEdit({...value,id:item.id} as FormRecord)}>{draft?'编辑语义草稿':'创建修订草稿'}</Button>
     <Button size="sm" disabled={readonly||busy||!draft} onClick={()=>onDelete(item.id,String(value.name||item.id))}>删除语义草稿</Button>
     <Button disabled={readonly||busy} onClick={()=>onToggleDeprecated(item.id,item.deprecated!==true)}>{item.deprecated?'启用':'停用'}</Button>
    </div>
    {item.versions.length>0&&<div className="moo-object-tags">{item.versions.map(version=><span className="moo-object-tag" key={version.version}>{semanticReferenceLabel(model,item.id,version.version)}</span>)}</div>}
   </article>;
  })}</div>:<p>没有匹配的语义定义。</p>}
 </section>;
}
