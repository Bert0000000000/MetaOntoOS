import React,{useState} from 'react';
import type {OntologyModel} from '../../../../../contracts/ontology.ts';
import type {FormRecord} from '../../../modeling-fields.ts';
import {collectionNames} from '../../../modeling-fields';
import {useWorkbenchUI} from '../../../../../ui/WorkbenchUI.tsx';
import {GlobalModelingView} from '../../../GlobalModelingView';
import type {GlobalModelingSubview} from '../../../GlobalModelingView';
import {FlowTopology} from '../../../ModelingGraph';
import {recordLabel,recordOwnerId,recordList,type RecordCollection} from '../record-templates.ts';

export interface CollectionPageProps{
 model:OntologyModel;readonly:boolean;busy:boolean;
 onCreate:(collection:RecordCollection)=>void;
 onEdit:(collection:RecordCollection,value:FormRecord)=>void;
 onDelete:(collection:RecordCollection,id:string,name:string)=>void;
 onObject:(id:string)=>void;
}
function ObjectScope({model,scope,onScope}:{model:OntologyModel;scope:string;onScope:(value:string)=>void}){
 return <label>对象范围<select value={scope} onChange={event=>onScope(event.target.value)}><option value="">全部对象</option>{model.working.objects.map(object=><option key={object.id} value={object.id}>{object.name}</option>)}</select></label>;
}
function DefinitionCards({model,collection,readonly,busy,onEdit,onDelete,onObject,scope,extra}:{
 model:OntologyModel;collection:RecordCollection;readonly:boolean;busy:boolean;
 onEdit:(value:FormRecord)=>void;onDelete:(id:string,name:string)=>void;onObject:(id:string)=>void;scope:string;
 extra?:(record:FormRecord)=>React.ReactNode;
}){
 const {Button}=useWorkbenchUI();
 const items=recordList(model,collection).filter(record=>!scope||recordOwnerId(record)===scope||(collection==='relations'&&(record.from===scope||record.to===scope)));
 return <div className="moo-modeling-cards">{items.map(record=><article className="moo-modeling-card" key={String(record.id)}>
  <div className="moo-modeling-card-heading"><h3>{recordLabel(record)}</h3><span className="moo-object-tag">{collection==='semantics'?'语义':collectionNames[collection]}</span></div>
  <p>{String(record.description||'尚未填写业务说明')}</p>
  <small>{collection==='relations'?`${model.working.objects.find(object=>object.id===record.from)?.name||String(record.from)} → ${model.working.objects.find(object=>object.id===record.to)?.name||String(record.to)}`:model.working.objects.find(object=>object.id===recordOwnerId(record))?.name||String(recordOwnerId(record)||'未选择所属对象')}{record.key?` · ${String(record.key)}`:''}</small>
  {collection==='flows'&&<details className="moo-flow-preview"><summary>查看步骤拓扑 · {Array.isArray(record.steps)?record.steps.length:0} 个步骤</summary><FlowTopology value={record}/></details>}
  {extra?.(record)}
  <div className="moo-object-actions">
   <Button variant="outline" size="sm" disabled={readonly||busy} onClick={()=>onEdit(record)}>编辑</Button>
   <Button size="sm" disabled={readonly||busy} onClick={()=>onDelete(String(record.id),recordLabel(record))}>删除</Button>
   {Boolean(recordOwnerId(record))&&<Button size="sm" onClick={()=>onObject(recordOwnerId(record))}>查看对象</Button>}
  </div>
 </article>)}</div>;
}

/** 动作与编排: actions/flows and rules/identity/value rules in the legacy two-tab global view. */
export function ActionsFlowsPage({model,readonly,busy,onCreate,onEdit,onDelete,onObject}:CollectionPageProps){
 const {Button}=useWorkbenchUI(),[view,setView]=useState<GlobalModelingSubview>('actions'),[scope,setScope]=useState('');
 return <GlobalModelingView view={view} onView={setView}>{active=>active==='actions'
  ?<section className="moo-modeling-panel">
    <div className="moo-object-section-heading"><div><h2>动作与编排</h2><p>定义动作契约、参数与步骤拓扑，供业务流程引用；此处保存后随整模型版本发布。</p></div><div className="moo-object-actions"><ObjectScope model={model} scope={scope} onScope={setScope}/><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreate('actions')}>创建动作</Button><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreate('flows')}>创建语义编排</Button></div></div>
    <h3>动作 <span className="moo-modeling-count">{model.working.actions.length}</span></h3>
    <DefinitionCards model={model} collection="actions" scope={scope} readonly={readonly} busy={busy} onEdit={value=>onEdit('actions',value)} onDelete={(id,name)=>onDelete('actions',id,name)} onObject={onObject}/>
    <h3>语义编排 <span className="moo-modeling-count">{model.working.flows.length}</span></h3>
    <DefinitionCards model={model} collection="flows" scope={scope} readonly={readonly} busy={busy} onEdit={value=>onEdit('flows',value)} onDelete={(id,name)=>onDelete('flows',id,name)} onObject={onObject}/>
   </section>
  :<section className="moo-modeling-panel">
    <div className="moo-object-section-heading"><div><h2>规则与取值</h2><p>业务规则、识别规则与取值规则共同定义取值口径；保存后随整模型版本发布。</p></div><div className="moo-object-actions"><ObjectScope model={model} scope={scope} onScope={setScope}/><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreate('rules')}>创建业务规则</Button><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreate('identityRules')}>创建识别规则</Button><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreate('valueRules')}>创建取值规则</Button></div></div>
    <h3>业务规则 <span className="moo-modeling-count">{model.working.rules.length}</span></h3>
    <DefinitionCards model={model} collection="rules" scope={scope} readonly={readonly} busy={busy} onEdit={value=>onEdit('rules',value)} onDelete={(id,name)=>onDelete('rules',id,name)} onObject={onObject}/>
    <h3>识别规则 <span className="moo-modeling-count">{model.working.identityRules.length}</span></h3>
    <DefinitionCards model={model} collection="identityRules" scope={scope} readonly={readonly} busy={busy} onEdit={value=>onEdit('identityRules',value)} onDelete={(id,name)=>onDelete('identityRules',id,name)} onObject={onObject}/>
    <h3>取值规则 <span className="moo-modeling-count">{model.working.valueRules.length}</span></h3>
    <DefinitionCards model={model} collection="valueRules" scope={scope} readonly={readonly} busy={busy} onEdit={value=>onEdit('valueRules',value)} onDelete={(id,name)=>onDelete('valueRules',id,name)} onObject={onObject}/>
   </section>}
 </GlobalModelingView>;
}
