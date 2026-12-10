import React,{useState} from 'react';
import type {OntologyModel} from '../../../../../contracts/ontology.ts';
import {records} from '../../../../../services/modeling-helpers.ts';
import {useWorkbenchUI} from '../../../../../ui/WorkbenchUI.tsx';
import {recordLabel,recordList} from '../record-templates.ts';
import type {CollectionPageProps} from './ActionsFlowsPage.tsx';

/**
 * 数据源绑定: the model only pins which registered source/entity/field feeds a property. Source
 * registration, connections and previews belong to the data center; the workbench never creates a
 * second facts surface here.
 */
export function BindingsPage({model,readonly,busy,onCreate,onEdit,onDelete,onObject}:CollectionPageProps){
 const {Button}=useWorkbenchUI(),[scope,setScope]=useState('');
 const sources=records(model.sources);
 const sourceName=(id:unknown)=>String(sources.find(source=>source.id===id)?.name||id||'未选择来源');
 const items=recordList(model,'bindings').filter(record=>!scope||record.objectId===scope);
 return <section className="moo-modeling-panel">
  <div className="moo-object-section-heading"><div><h2>数据源绑定</h2><p>这里只维护本体属性与已登记来源实体的对应关系；数据接入、解析与预览在数据中心完成。</p></div><div className="moo-object-actions"><label>对象范围<select value={scope} onChange={event=>setScope(event.target.value)}><option value="">全部对象</option>{model.working.objects.map(object=><option key={object.id} value={object.id}>{object.name}</option>)}</select></label><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreate('bindings')}>创建数据源绑定</Button></div></div>
  <p className="moo-object-notice" role="status">数据由数据中心提供：来源注册、连接凭据与实例明细不在本体中心维护；本体中心只保留绑定定义与数据摘要。</p>
  {items.length?<div className="moo-modeling-cards">{items.map(record=><article className="moo-modeling-card" key={String(record.id)}>
   <div className="moo-modeling-card-heading"><h3>{recordLabel(record)}</h3><span className="moo-object-tag">数据源绑定</span></div>
   <p>{String(record.description||'尚未填写业务说明')}</p>
   <div className="moo-modeling-metadata"><span>来源：{sourceName(record.sourceId)}</span><span>实体：{String(record.sourceEntity||'未填写')}</span><span>{Array.isArray(record.mappings)?record.mappings.length:0} 个字段映射</span></div>
   <div className="moo-object-actions">
    <Button variant="outline" size="sm" disabled={readonly||busy} onClick={()=>onEdit('bindings',record)}>编辑</Button>
    <Button size="sm" disabled={readonly||busy} onClick={()=>onDelete('bindings',String(record.id),recordLabel(record))}>删除</Button>
    <Button size="sm" onClick={()=>onObject(String(record.objectId||''))}>查看对象</Button>
   </div>
  </article>)}</div>:<p className="moo-object-muted">尚无数据源绑定。绑定前请先在数据中心登记来源。</p>}
 </section>;
}
