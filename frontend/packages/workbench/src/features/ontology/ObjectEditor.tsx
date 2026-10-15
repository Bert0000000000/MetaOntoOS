import React, { useId, useState } from 'react';
import type { OntologyModel, OntologyObject } from '../../contracts/ontology.ts';
import { Field, useWorkbenchUI } from '../../ui/WorkbenchUI';
import { semanticOptions } from './semantic-options';

export interface ObjectEditorProps {
  value: OntologyObject; model: OntologyModel; isNew: boolean; error: string; busy: boolean;
  onChange: (next: OntologyObject) => void; onSave: () => void; onCancel: () => void;
  onRecover?: () => void;
}
export function ObjectEditor({ value, model, isNew, error, busy, onChange, onSave, onCancel, onRecover }: ObjectEditorProps) {
  const { Button, Input, Modal } = useWorkbenchUI();
  const formId = useId(), [lifecycle, setLifecycle] = useState(value.lifecycle.join(', '));
  const change = <K extends keyof OntologyObject>(key: K, next: OntologyObject[K]) => onChange({ ...value, [key]: next });
  const options = semanticOptions(model);
  return <Modal open title={isNew ? '新建对象' : '编辑对象'} closeLabel="关闭对象编辑" onClose={busy ? () => {} : onCancel} className="moo-ontology-dialog" contentClassName="moo-object-modal-content"
    description="保存对象定义，父子层级只用于组织归属。"
    footer={<div className="moo-object-form-actions"><Button disabled={busy} onClick={onCancel}>关闭并保留输入</Button>{onRecover && <Button disabled={busy} onClick={onRecover}>核对最新修订</Button>}<Button variant="primary" disabled={busy} type="submit" form={formId}>{busy ? '正在保存…' : '保存模型草稿'}</Button></div>}>
    <form id={formId} className="moo-object-form" onSubmit={event => { event.preventDefault(); if (!busy) onSave(); }}>
      {error && <p className="moo-object-error" role="alert">{error}</p>}
      <div className="moo-object-fields">
        <Field label="对象名称"><Input data-modal-autofocus value={value.name} required maxLength={120} disabled={busy} onChange={event => change('name', event.target.value)} /></Field>
        <Field label="对象编码" hint="字母开头，可包含字母、数字和下划线。"><Input value={value.key} required maxLength={100} disabled={busy} onChange={event => change('key', event.target.value)} /></Field>
        <Field label="父对象" hint="调整组织层级不会复制父对象的属性或动作。"><select value={value.parentId} disabled={busy} onChange={event => change('parentId', event.target.value)}>
          <option value="">根对象</option>{value.parentId && !model.working.objects.some(item => item.id === value.parentId) && <option value={value.parentId}>上级已移除，请重新选择</option>}{model.working.objects.filter(item => item.id !== value.id).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></Field>
        <Field label="业务标识说明"><Input value={value.identifier} required disabled={busy} onChange={event => change('identifier', event.target.value)} /></Field>
      </div>
      <Field label="业务说明"><textarea value={value.description} rows={3} disabled={busy} onChange={event => change('description', event.target.value)} /></Field>
      <Field label="业务示例"><textarea value={String(value.example || '')} rows={2} disabled={busy} onChange={event => change('example', event.target.value)} /></Field>
      <Field label="生命周期状态" hint="以逗号分隔；这里只定义状态含义，不计算状态流转。"><Input value={lifecycle} disabled={busy} onChange={event => { setLifecycle(event.target.value); change('lifecycle', event.target.value.split(/[,，]/).map(item => item.trim()).filter(Boolean)); }} /></Field>
      <Field label="关联语义" hint="明确引用已发布的固定版本。"><select value="" disabled={busy} onChange={event => {
        const option = options.find(item => item.value === event.target.value);
        if (option && !value.semanticRefs.some(ref => ref.semanticId === option.id && ref.version === option.version)) change('semanticRefs', [...value.semanticRefs, { semanticId: option.id, version: option.version }]);
      }}><option value="">添加已发布语义…</option>{options.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</select></Field>
      <div className="moo-object-tags">{value.semanticRefs.map(ref => <span key={`${ref.semanticId}@${ref.version}`} className="moo-object-tag">
        {String(model.semantics.items.find(item=>item.id===ref.semanticId)?.versions.find(item=>item.version===ref.version)?.snapshot.name||ref.semanticId)}
        <select aria-label={`升级语义${ref.semanticId}固定版本`} value={ref.version} disabled={busy||model.semantics.items.find(item=>item.id===ref.semanticId)?.deprecated===true} onChange={event=>change('semanticRefs',value.semanticRefs.map(item=>item===ref?{semanticId:ref.semanticId,version:event.target.value}:item))}>
          {model.semantics.items.find(item=>item.id===ref.semanticId)?.versions.map(version=><option key={version.version} value={version.version}>v{version.version}</option>)}
        </select>
        <button type="button" disabled={busy} aria-label={`解除语义${ref.semanticId}`} onClick={() => change('semanticRefs', value.semanticRefs.filter(item => item !== ref))}>×</button>
      </span>)}</div>
    </form>
  </Modal>;
}
