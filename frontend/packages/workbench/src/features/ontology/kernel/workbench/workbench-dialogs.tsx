import React from 'react';
import type {OntologyModel} from '../../../../contracts/ontology.ts';
import {useWorkbenchUI} from '../../../../ui/WorkbenchUI.tsx';
import {StructuredModelingForm} from '../../StructuredModelingForm';
import {recordLabels,type RecordCollection} from './record-templates.ts';
import type {Choice,FormRecord} from '../../modeling-fields.ts';

/**
 * One controlled dialog for every named definition collection (relations, actions, flows,
 * bindings, rules, identity/value rules, measures, semantics). It renders the existing
 * `StructuredModelingForm` so the fields, hints and labels stay those of the legacy workbench;
 * nothing here writes to a service — the shell applies the result to the session model and saves
 * through the kernel command.
 */
export function RecordEditorDialog({collection,value,model,isNew,busy,error,readonly,onChange,onSave,onClose,relationTypeChoices=[]}:{
 collection:RecordCollection;value:FormRecord;model:OntologyModel;isNew:boolean;busy:boolean;error:string;readonly:boolean;
 relationTypeChoices?:Choice[];
 onChange:(value:FormRecord)=>void;onSave:()=>void;onClose:()=>void;
}){
 const {Button,Modal}=useWorkbenchUI(),label=recordLabels[collection];
 return <Modal open title={(isNew?'新建':'编辑')+label} closeLabel={`关闭${label}编辑`} className="moo-ontology-dialog moo-modeling-dialog" contentClassName="moo-object-modal-content"
  description="保存后写入当前编辑会话；运行正式版本仍须在工作台发布。"
  onClose={busy?()=>{}:onClose}
  footer={<div className="moo-object-form-actions"><Button disabled={busy} onClick={onClose}>关闭并保留输入</Button><Button variant="primary" disabled={busy||readonly} onClick={onSave}>{busy?'正在保存…':'保存定义草稿'}</Button></div>}>
  {error&&<p className="moo-object-error" role="alert">{error}</p>}
  <StructuredModelingForm collection={collection} model={model} value={value} disabled={busy||readonly} onChange={onChange} relationTypeChoices={relationTypeChoices}/>
 </Modal>;
}

export function DeleteRecordDialog({title,name,dependencies,busy,error,onCancel,onConfirm}:{
 title:string;name:string;dependencies:{name:string;message:string}[];busy:boolean;error:string;onCancel:()=>void;onConfirm:()=>void;
}){
 const {Button,Modal}=useWorkbenchUI();
 return <Modal open title={title} closeLabel="关闭删除核对" className="moo-ontology-dialog" onClose={busy?()=>{}:onCancel}
  footer={<><Button disabled={busy} onClick={onCancel}>取消</Button><Button variant="primary" disabled={busy||dependencies.length>0} onClick={onConfirm}>确认删除</Button></>}>
  <p>核对“{name}”的当前草稿引用。</p>
  {dependencies.length?<><p className="moo-object-error">存在以下依赖，请先处理后再删除。</p><ul className="moo-object-dependencies">{dependencies.map((item,index)=><li key={index}>{item.name} · {item.message}</li>)}</ul></>:<p>当前草稿未发现阻止删除的引用。确认后从当前编辑会话移除，正式历史继续保留。</p>}
  {error&&<p role="alert" className="moo-object-error">{error}</p>}
 </Modal>;
}

/** Read-only archive card list for legacy object-level releases. Never offers publish/restore. */
export function LegacyReleaseArchive({releases}:{releases:{version:string;objectName?:string;publishedAt?:string;scope?:string;note?:string;deleted?:boolean}[]}){
 if(!releases.length)return <p className="moo-object-muted">暂无归档的对象级正式版本。</p>;
 return <div className="moo-modeling-cards">{releases.slice().reverse().map((release,index)=><article className="moo-modeling-card" key={`${release.version}:${release.objectName??index}`}>
  <h3>{release.objectName||'对象'} v{release.version.replace(/^v/i,'')} <span className="moo-object-tag">{release.deleted?'归档删除版本':'归档只读'}</span></h3>
  <p>{release.publishedAt||'未记录发布时间'} · 生效范围：{release.scope||'未记录范围'}</p>
  <p>{release.note||'未记录变更说明'}</p>
  <p className="moo-object-muted">对象级版本只读归档，不作为内核本体版本，也不提供发布或恢复操作。</p>
 </article>)}</div>;
}
