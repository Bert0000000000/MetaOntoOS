import React from 'react';
import type { OntologyObject,OntologySnapshot } from '../../contracts/ontology.ts';
import type { DefinitionCollection } from '../../contracts/ontology-modeling.ts';
import { Field,useWorkbenchUI } from '../../ui/WorkbenchUI';
import { collectionNames } from './modeling-fields';
import type { FormRecord } from './modeling-fields';
import { FlowTopology } from './ModelingGraph';
export type CatalogCollection=Exclude<DefinitionCollection,'objects'>;
export function DefinitionObjectScope({objects,scope,onScope}:{objects:OntologyObject[];scope:string;onScope:(value:string)=>void}){
  return <Field label="对象范围"><select value={scope} onChange={event=>onScope(event.target.value)}><option value="">全部对象</option>{objects.map(object=><option key={object.id} value={object.id}>{object.name}</option>)}</select></Field>;
}
export function DefinitionCatalog({view,snapshot,object,scope,onScope,readonly,busy,onCreate,onInspect,onEdit,onDelete}:{view:string;snapshot:OntologySnapshot;object?:OntologyObject;scope:string;onScope:(value:string)=>void;readonly:boolean;busy:boolean;onCreate:(collection:CatalogCollection)=>void;onInspect:(collection:CatalogCollection,value:FormRecord)=>void;onEdit:(collection:CatalogCollection,value:FormRecord)=>void;onDelete:(collection:CatalogCollection,id:string,name:string)=>void}){
  const {Button}=useWorkbenchUI(),currentObject=object?.id||scope;
  const collections:CatalogCollection[]=view==='relations'?['relations']:view==='bindings'?['bindings']:view==='rules'?['rules','identityRules','valueRules']:['actions','flows'];
  return <section className="moo-modeling-panel">{!object&&<DefinitionObjectScope objects={snapshot.model.working.objects} scope={scope} onScope={onScope}/>}{view==='actions'&&<p className="moo-object-muted">维护动作契约与步骤拓扑；本轮不执行企业写入、模型调用或调度。</p>}{collections.map(collection=>{
    const items=snapshot.model.working[collection].filter(item=>!currentObject||(collection==='relations'?(item.from===currentObject||item.to===currentObject):item.objectId===currentObject));
    return <section key={collection}><div className="moo-object-section-heading"><h2>{collectionNames[collection]}</h2><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreate(collection)}>创建{collectionNames[collection]}</Button></div>{items.length?<div className="moo-modeling-cards">{items.map(item=><article className="moo-modeling-card" key={String(item.id)}><h3>{String(item.name)}</h3><p>{String(item.description||'尚未填写业务说明')}</p><small>{String(item.key||'')} · {snapshot.model.working.objects.find(o=>o.id===item.objectId)?.name||(collection==='relations'?`${snapshot.model.working.objects.find(o=>o.id===item.from)?.name||item.from} → ${snapshot.model.working.objects.find(o=>o.id===item.to)?.name||item.to}`:'未选择所属对象')}</small>{collection==='flows'&&<FlowTopology value={item}/>}<div className="moo-object-actions"><Button onClick={()=>onInspect(collection,item)}>详情</Button><Button disabled={readonly||busy} onClick={()=>onEdit(collection,item)}>编辑</Button><Button disabled={readonly||busy} onClick={()=>onDelete(collection,String(item.id),String(item.name))}>删除</Button></div></article>)}</div>:<p>尚未定义{collectionNames[collection]}。</p>}</section>;
  })}</section>;
}
