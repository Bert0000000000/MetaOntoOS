import { NativeSelect } from '../../ui/NativeSelect';
import React, { useId } from 'react';
import type { OntologyModel, OntologyProperty } from '../../contracts/ontology.ts';
import { ontologyPropertyTypeNames } from '../../contracts/ontology.ts';
import { Field, useWorkbenchUI } from '../../ui/WorkbenchUI';
import { semanticOptions } from './semantic-options';
import { semanticReferenceLabel } from '../../services/object-publication.ts';
import {PlatformValueInput} from './RuntimeDefinitionEditor';
import {changePropertyOrigin} from './runtime-editor';

export const propertyTypeNames = ontologyPropertyTypeNames;
export const propertyOriginNames: Record<string, string> = { source: '来源属性', platform: '平台维护', derived: '计算推导' };
export function PropertyEditor({ value, model, isNew, error, busy, onChange, onSave, onCancel, onRecover }: {
  value: OntologyProperty; model: OntologyModel; isNew: boolean; error: string; busy: boolean;
  onChange: (next: OntologyProperty) => void; onSave: () => void; onCancel: () => void;
  onRecover?: () => void;
}) {
  const { Button, Input, Modal } = useWorkbenchUI(), formId = useId();
  const change = (key: string, next: unknown) => onChange({ ...value, [key]: next });
  const semanticSelect = (label: string, key: 'semanticId' | 'unitSemanticId' | 'enumSemanticId', kind?: string) => {
    const versionKey = `${key}Version`, options = semanticOptions(model, kind);
    const pin=value[key]?`${value[key]}@${String(value[versionKey]||'')}`:'';
    return <Field label={label}><NativeSelect disabled={busy} value={value[key] ? `${value[key]}@${String(value[versionKey] || '')}` : ''} onChange={event => {
      const option = options.find(item => item.value === event.target.value);
      onChange({ ...value, [key]: option?.id || '', [versionKey]: option?.version || '' });
    }}><option value="">不关联</option>{pin&&!options.some(o=>o.value===pin)&&<option value={pin} disabled>{semanticReferenceLabel(model,String(value[key]),String(value[versionKey]))}（保留的历史引用）</option>}{options.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}</NativeSelect></Field>;
  };
  return <Modal open title={isNew ? '新增属性' : '编辑属性'} closeLabel="关闭属性编辑" onClose={busy ? () => {} : onCancel} className="moo-ontology-dialog" contentClassName="moo-object-modal-content"
    description="定义当前对象自身的属性。示例与推导说明不执行实际计算。"
    footer={<div className="moo-object-form-actions"><Button disabled={busy} onClick={onCancel}>关闭并保留输入</Button>{onRecover && <Button disabled={busy} onClick={onRecover}>核对最新修订</Button>}<Button variant="primary" disabled={busy} type="submit" form={formId}>{busy ? '正在保存…' : '保存本体草稿'}</Button></div>}>
    <form id={formId} className="moo-object-form" onSubmit={event => { event.preventDefault(); if (!busy) onSave(); }}>
      {error && <p className="moo-object-error" role="alert">{error}</p>}
      <div className="moo-object-fields">
        <Field label="属性名称"><Input data-modal-autofocus required value={value.name} disabled={busy} onChange={event => change('name', event.target.value)} /></Field>
        <Field label="属性编码"><Input required value={value.key} disabled={busy} onChange={event => change('key', event.target.value)} /></Field>
        <Field label="业务类型"><NativeSelect value={value.type} disabled={busy} onChange={event => change('type', event.target.value)}>{!Object.hasOwn(propertyTypeNames, value.type) && <option value={value.type}>{value.type}（原定义类型）</option>}{Object.entries(propertyTypeNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</NativeSelect></Field>
        <Field label="属性来源"><NativeSelect value={value.origin} disabled={busy} onChange={event => onChange(changePropertyOrigin(value,event.target.value))}>{Object.entries(propertyOriginNames).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</NativeSelect></Field>
        {semanticSelect('规范语义', 'semanticId')}{semanticSelect('数量单位', 'unitSemanticId', 'unit')}
        {value.type === 'enum' && semanticSelect('枚举口径', 'enumSemanticId', 'enum')}
      </div>
      <label className="moo-object-checkbox"><input type="checkbox" checked={value.required} disabled={busy} onChange={event => change('required', event.target.checked)} />必填</label>
      <Field label="属性说明"><textarea rows={3} value={value.description} disabled={busy} onChange={event => change('description', event.target.value)} /></Field>
      <Field label="取值示例"><Input value={String(value.example || '')} disabled={busy} onChange={event => change('example', event.target.value)} /></Field>
      {value.origin==='platform'&&<fieldset disabled={busy}><legend>平台状态显式默认值</legend><label><input type="checkbox" checked={!!value.defaultRule} disabled={value.type==='reference'} onChange={e=>change('defaultRule',e.target.checked?{kind:'literal',value:value.type==='boolean'?false:''}:null)}/>使用固定默认值</label>{value.defaultRule&&<PlatformValueInput label="平台默认值" property={value} model={model} value={value.defaultRule.value} disabled={busy} onChange={next=>change('defaultRule',{kind:'literal',value:next})}/>}<p>示例不作为默认值。取消显式提交 defaultRule:null；切换至非平台来源同时清除默认规则，已保存业务状态保留。</p></fieldset>}
      {value.origin === 'derived' && <Field label="推导含义" hint="维护业务含义，不运行公式或修改业务记录。"><textarea required rows={2} value={String(value.expression || value.formula || '')} disabled={busy} onChange={event => change('expression', event.target.value)} /></Field>}
    </form>
  </Modal>;
}
