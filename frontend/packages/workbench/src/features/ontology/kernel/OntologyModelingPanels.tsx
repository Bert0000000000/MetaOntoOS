import React,{useEffect,useState} from 'react';
import type {OntologyObject} from '../../../contracts/ontology.ts';
import {ontologyPropertyTypeNames} from '../../../contracts/ontology.ts';
import {
 MODELING_PROPERTY_TYPES,ROLE_UNBOUNDED,
 actionPropertyCandidates,cardinalityBounds,defaultRolesFor,formatRoleMax,normalizeParameters,normalizeProperty,parameterFieldsOf,parseRoleBound,prepareParameter,prepareProperty,propertyFieldsOf,roleContractFor,roleContractRead,
 validateParameter,validateProperty,validateRoles,
 type ModelingParameter,type ModelingProperty,type ModelingRole,type ParameterFields,type PreparedParameter,type PreparedProperty,type PropertyFields,type RelationLike,
} from './modeling-contracts.ts';

export function propertyTypeLabel(type: string): string {
 return ontologyPropertyTypeNames[type] ?? type;
}

function objectName(id: string, objects: Pick<OntologyObject, 'id' | 'name'>[]): string {
 const object = objects.find(item => item.id === id);
 return object ? object.name || object.id : id ? `⚠ 本体外类型（${id}）` : '未指定';
}

let localUid = 0;
function nextRoleId(): string {
 localUid += 1;
 return `role-${Date.now().toString(36)}-${localUid.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

/* ------------------------------------------------------------------ dialog shell */

type PanelDialogProps = {
 title: string;
 subtitle?: string;
 onClose: () => void;
 children: React.ReactNode;
};

function PanelDialog({title, subtitle, onClose, children}: PanelDialogProps) {
 useEffect(() => {
  const onKey = (event: KeyboardEvent) => {
   if (event.key === 'Escape') onClose();
  };
  window.addEventListener('keydown', onKey);
  return () => window.removeEventListener('keydown', onKey);
 }, [onClose]);
 return (
  <div className="ols-dialog-backdrop" onMouseDown={event => {if (event.target === event.currentTarget) onClose();}}>
   <div className="ols-dialog ols-dialog--wide" role="dialog" aria-modal="true" aria-label={title}>
    <header className="ols-dialog-head">
     <div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>
     <button type="button" className="ols-icon-btn" aria-label="关闭对话框" onClick={onClose}>×</button>
    </header>
    {children}
   </div>
  </div>
 );
}

/* ------------------------------------------------------------------ property contract editor */

function PropertyFormFields({fields, setFields, editable, allowPrimaryKey, objects, error, idPrefix}: {
 fields: PropertyFields;
 setFields: React.Dispatch<React.SetStateAction<PropertyFields>>;
 editable: boolean;
 allowPrimaryKey: boolean;
 objects: Pick<OntologyObject, 'id' | 'name'>[];
 error: string;
 idPrefix: string;
}) {
 return (
  <div className="ols-dialog-form">
   {error && <p className="ols-form-error" role="alert">{error}</p>}
   <div className="ols-form-grid">
    <label htmlFor={`${idPrefix}-name`}>属性名称<span className="ols-required">*</span>
     <input id={`${idPrefix}-name`} value={fields.name} disabled={!editable} maxLength={120} placeholder="例如：工单编号" onChange={event => setFields(prev => ({...prev, name: event.target.value}))}/>
    </label>
    <label htmlFor={`${idPrefix}-key`}>字段 key<span className="ols-required">*</span>
     <input id={`${idPrefix}-key`} value={fields.key} disabled={!editable} maxLength={100} placeholder="例如：ticketNo" onChange={event => setFields(prev => ({...prev, key: event.target.value}))}/>
     <span className="ols-field-hint">字段标识字符串；与「是否主键」是两项独立契约。</span>
    </label>
    <label htmlFor={`${idPrefix}-type`}>属性类型<span className="ols-required">*</span>
     <select id={`${idPrefix}-type`} value={fields.type} disabled={!editable} onChange={event => setFields(prev => ({...prev, type: event.target.value}))}>
      {MODELING_PROPERTY_TYPES.map(type => <option key={type} value={type}>{propertyTypeLabel(type)}（{type}）</option>)}
     </select>
    </label>
    <div className="ols-checkbox-group">
     <label className="ols-check"><input type="checkbox" checked={fields.required} disabled={!editable} onChange={event => {const checked = event.target.checked; setFields(prev => ({...prev, required: checked, primaryKey: checked ? prev.primaryKey : false}));}}/>必填</label>
     {allowPrimaryKey && <label className="ols-check" title="业务主键必须同时必填"><input type="checkbox" checked={fields.primaryKey} disabled={!editable} onChange={event => {const checked = event.target.checked; setFields(prev => ({...prev, primaryKey: checked, required: checked ? true : prev.required}));}}/>主键（业务唯一标识）</label>}
    </div>
    {fields.type === 'enum' && (
     <label className="ols-span-2" htmlFor={`${idPrefix}-enum`}>枚举取值<span className="ols-required">*</span>
      <textarea id={`${idPrefix}-enum`} rows={2} value={fields.enumValues.join(', ')} disabled={!editable} placeholder="用逗号或换行分隔，例如：待处理, 处理中, 已完成" onChange={event => setFields(prev => ({...prev, enumValues: event.target.value.split(/[,，\n]/).map(value => value.trimStart())}))}/>
      <span className="ols-field-hint">保存时会去除空项与重复项；切换为其他类型后会清理枚举契约。</span>
     </label>
    )}
    {fields.type === 'reference' && (
     <label htmlFor={`${idPrefix}-target`}>引用目标对象类型<span className="ols-required">*</span>
      <select id={`${idPrefix}-target`} value={fields.targetObjectId} disabled={!editable} onChange={event => setFields(prev => ({...prev, targetObjectId: event.target.value}))}>
       <option value="">请选择对象类型</option>
       {objects.map(object => <option key={object.id} value={object.id}>{object.name || object.id}（{object.id}）</option>)}
       {fields.targetObjectId !== '' && !objects.some(object => object.id === fields.targetObjectId) && <option value={fields.targetObjectId}>⚠ 当前本体不存在（{fields.targetObjectId}）</option>}
      </select>
      <span className="ols-field-hint">目标必须是当前本体中已有的对象类型；切换为其他类型后会清理引用契约。</span>
     </label>
    )}
    <label className="ols-span-2" htmlFor={`${idPrefix}-description`}>属性说明
     <textarea id={`${idPrefix}-description`} rows={2} value={fields.description} disabled={!editable} placeholder="说明该属性的业务含义与取值口径" onChange={event => setFields(prev => ({...prev, description: event.target.value}))}/>
    </label>
   </div>
  </div>
 );
}

type PropertyModalState = {mode: 'add' | 'edit'; propertyId?: string; fields: PropertyFields};

export type PropertyPanelProps = {
 scopeLabel: string;
 properties: ModelingProperty[];
 objects: OntologyObject[];
 editable: boolean;
 allowPrimaryKey: boolean;
 addLabel: string;
 addData: string;
 onAdd: (fields: PreparedProperty) => string | undefined;
 onUpdate: (propertyId: string, fields: PreparedProperty) => string | undefined;
 onRemove: (propertyId: string) => void;
 beforeTable?: React.ReactNode;
 emptyText?: string;
};

export function PropertyContractPanel({scopeLabel, properties, objects, editable, allowPrimaryKey, addLabel, addData, onAdd, onUpdate, onRemove, beforeTable, emptyText}: PropertyPanelProps) {
 const [modal, setModal] = useState<PropertyModalState | null>(null);
 const [error, setError] = useState('');

 const openAdd = () => {
  setError('');
  setModal({mode: 'add', fields: {name: '', key: '', type: 'string', required: false, primaryKey: false, enumValues: [], targetObjectId: '', description: ''}});
 };
 const openEdit = (property: ModelingProperty) => {
  setError('');
  setModal({mode: 'edit', propertyId: property.id, fields: propertyFieldsOf(property)});
 };
 const close = () => {setModal(null); setError('');};
 const submit = (event: React.FormEvent) => {
  event.preventDefault();
  if (!modal) return;
  const prepared = prepareProperty(modal.fields, allowPrimaryKey);
  const siblings = properties;
  const validation = validateProperty(prepared, {siblings, objects, selfId: modal.propertyId, allowPrimaryKey});
  if (validation) {setError(validation); return;}
  const issue = modal.mode === 'add' ? onAdd(prepared) : onUpdate(modal.propertyId ?? '', prepared);
  if (issue) {setError(issue); return;}
  close();
 };

 return (
  <section className="ols-property-contract" aria-label={`${scopeLabel}属性契约`}>
   {beforeTable}
   <div className="ols-subsection-head">
    <div><h4>{scopeLabel}属性</h4><span className="ols-count">{properties.length} 项</span></div>
    {editable && <button type="button" className="ols-btn ols-btn--small" data-ols={addData} onClick={openAdd}>{addLabel}</button>}
   </div>
   {!editable && <p className="ols-readonly-hint">只读视图：发布版本与历史版本不可修改，可新建版本草稿后编辑。</p>}
   <div className="ols-table-scroll">
    <table className="ols-table ols-property-table">
     <thead><tr><th>名称</th><th>key</th><th>类型</th><th>必填</th><th>约束 / 目标</th><th>来源</th><th>说明</th>{editable && <th className="ols-row-actions-head">操作</th>}</tr></thead>
     <tbody>
      {properties.map(property => (
       <tr key={property.id} data-ols="property-row">
        <td><strong>{property.name || '—'}</strong>{property.primaryKey && <span className="ols-badge ols-badge--key">主键</span>}</td>
        <td><code>{property.key || '—'}</code></td>
        <td>{propertyTypeLabel(property.type)}<span className="ols-type-code">{property.type}</span></td>
        <td>{property.required ? '是' : '否'}</td>
        <td>
         {property.type === 'enum' && (property.enumValues?.length ? <span className="ols-contract-values">{property.enumValues.join(' / ')}</span> : <span className="ols-inline-warning">⚠ 未定义枚举取值</span>)}
         {property.type === 'reference' && (property.targetObjectId ? <span className={objects.some(item => item.id === property.targetObjectId) ? 'ols-contract-values' : 'ols-inline-warning'}>→ {objectName(property.targetObjectId, objects)}</span> : <span className="ols-inline-warning">⚠ 未指定引用目标</span>)}
         {property.type !== 'enum' && property.type !== 'reference' && <span className="ols-muted">—</span>}
        </td>
        <td>{property.origin === 'interface' || property.origin?.startsWith('interface:') ? <span className="ols-badge">接口约定</span> : <span className="ols-badge ols-badge--soft">{property.origin === 'source' || !property.origin ? '来源字段' : property.origin}</span>}</td>
        <td className="ols-description-cell">{property.description || '—'}</td>
        {editable && (
         <td className="ols-row-actions">
          <button type="button" className="ols-link-btn" data-ols="edit-property" onClick={() => openEdit(property)}>编辑</button>
          <button type="button" className="ols-link-btn ols-link-btn--danger" data-ols="remove-property" onClick={() => onRemove(property.id)}>移除</button>
         </td>
        )}
       </tr>
      ))}
      {properties.length === 0 && <tr><td colSpan={editable ? 8 : 7} className="ols-empty-cell">{emptyText ?? `尚未定义${scopeLabel}属性。`}</td></tr>}
     </tbody>
    </table>
   </div>
   {modal && (
    <PanelDialog title={`${modal.mode === 'add' ? '新增' : '编辑'}${scopeLabel}属性`} subtitle="字段类型决定可用的约束；保存后写入当前草稿，仅在保存版本后生效。" onClose={close}>
     <form data-ols={addData} onSubmit={submit} noValidate>
      <PropertyFormFields fields={modal.fields} setFields={(updater) => setModal(prev => prev ? {...prev, fields: typeof updater === 'function' ? updater(prev.fields) : updater} : prev)} editable allowPrimaryKey={allowPrimaryKey} objects={objects} error={error} idPrefix={`${addData}-${modal.propertyId ?? 'new'}`}/>
      <footer className="ols-dialog-actions">
       <button type="button" className="ols-btn" onClick={close}>取消</button>
       <button type="submit" className="ols-btn ols-btn--primary" data-ols="submit-property">{modal.mode === 'add' ? '添加属性' : '保存修改'}</button>
      </footer>
     </form>
    </PanelDialog>
   )}
  </section>
 );
}

type InterfaceLike = {id: string; name: string; description?: string; properties: unknown[]};

export type ObjectPropertiesProps = {
 object: OntologyObject;
 objects: OntologyObject[];
 writable: boolean;
 interfaces: InterfaceLike[];
 onAdd: (objectId: string, fields: PreparedProperty) => string | undefined;
 onUpdate: (objectId: string, propertyId: string, fields: PreparedProperty) => string | undefined;
 onRemove: (objectId: string, propertyId: string) => void;
 onToggleInterface: (objectId: string, interfaceId: string, enabled: boolean) => void;
};

/** Backwards-compatible name for the object property surface. */
export function ObjectProperties({object, objects, writable, interfaces, onAdd, onUpdate, onRemove, onToggleInterface}: ObjectPropertiesProps) {
 const properties = object.properties.map(normalizeProperty);
 const implemented = new Set(Array.isArray((object as unknown as {implements?: unknown}).implements) ? ((object as unknown as {implements: unknown[]}).implements).filter((id): id is string => typeof id === 'string') : []);
 return (
  <PropertyContractPanel
   scopeLabel="对象"
   properties={properties}
   objects={objects}
   editable={writable}
   allowPrimaryKey
   addLabel="＋ 添加属性"
   addData="add-property"
   onAdd={fields => onAdd(object.id, fields)}
   onUpdate={(propertyId, fields) => onUpdate(object.id, propertyId, fields)}
   onRemove={propertyId => onRemove(object.id, propertyId)}
   beforeTable={interfaces.length > 0 ? (
    <div className="ols-implements">
     <span className="ols-implements-label">实现接口契约</span>
     {interfaces.map(iface => (
      <label key={iface.id} className="ols-check" title={iface.description || iface.name}>
       <input type="checkbox" checked={implemented.has(iface.id)} disabled={!writable} onChange={event => onToggleInterface(object.id, iface.id, event.target.checked)}/>
       {iface.name || iface.id}
      </label>
     ))}
    </div>
   ) : undefined}
  />
 );
}

export type InterfacePropertiesProps = {
 iface: InterfaceLike;
 writable: boolean;
 objects: OntologyObject[];
 onAdd: (interfaceId: string, fields: PreparedProperty) => string | undefined;
 onUpdate: (interfaceId: string, propertyId: string, fields: PreparedProperty) => string | undefined;
 onRemove: (interfaceId: string, propertyId: string) => void;
};

export function InterfaceProperties({iface, writable, objects, onAdd, onUpdate, onRemove}: InterfacePropertiesProps) {
 const properties = iface.properties.map(normalizeProperty);
 return (
  <PropertyContractPanel
   scopeLabel="接口约定"
   properties={properties}
   objects={objects}
   editable={writable}
   allowPrimaryKey={false}
   addLabel="＋ 添加约定"
   addData="add-interface-property"
   emptyText="尚未定义接口约定属性。"
   onAdd={fields => onAdd(iface.id, fields)}
   onUpdate={(propertyId, fields) => onUpdate(iface.id, propertyId, fields)}
   onRemove={propertyId => onRemove(iface.id, propertyId)}
  />
 );
}

/* ------------------------------------------------------------------ relation role contract */

type EditableRole = {id: string; name: string; minText: string; maxText: string; objectTypeIds: string[]};

function toEditable(role: ModelingRole): EditableRole {
 return {id: role.id, name: role.name, minText: String(role.min), maxText: formatRoleMax(role.max), objectTypeIds: [...role.objectTypeIds]};
}

type RoleDialogProps = {
 relation: RelationLike & {id: string; name?: string; from: string; to: string; cardinality?: string};
 objects: OntologyObject[];
 initial: ModelingRole[];
 onClose: () => void;
 onSave: (roles: ModelingRole[]) => string | undefined;
};

function RoleContractDialog({relation, objects, initial, onClose, onSave}: RoleDialogProps) {
 const [roles, setRoles] = useState<EditableRole[]>(() => initial.map(toEditable));
 const [error, setError] = useState('');
 const update = (id: string, patch: Partial<EditableRole>) => setRoles(prev => prev.map(role => role.id === id ? {...role, ...patch} : role));
 const removeRole = (id: string) => setRoles(prev => prev.length <= 2 ? prev : prev.filter(role => role.id !== id));
 const addRole = () => setRoles(prev => prev.length >= 20 ? prev : [...prev, {id: nextRoleId(), name: '', minText: '0', maxText: 'n', objectTypeIds: []}]);
 const reset = () => {setError(''); setRoles(defaultRolesFor(relation).map(toEditable));};
 const submit = (event: React.FormEvent) => {
  event.preventDefault();
  const parsed: ModelingRole[] = [];
  for (let index = 0; index < roles.length; index += 1) {
   const role = roles[index];
   const label = role.name.trim() || `角色 ${index + 1}`;
   const min = parseRoleBound(role.minText, false);
   const max = parseRoleBound(role.maxText, true);
   if (min === null) {setError(`角色「${label}」的最小基数必须是大于等于 0 的整数。`); return;}
   if (max === null) {setError(`角色「${label}」的最大基数必须是大于等于 0 的整数，或 n（无上限）。`); return;}
   parsed.push({id: role.id, name: role.name.trim(), min, max, objectTypeIds: [...role.objectTypeIds]});
  }
  const validation = validateRoles(parsed, objects);
  if (validation) {setError(validation); return;}
  const issue = onSave(parsed.map(role => ({...role, min: role.min, max: role.max === ROLE_UNBOUNDED ? ROLE_UNBOUNDED : role.max})));
  if (issue) {setError(issue); return;}
  onClose();
 };
 return (
  <PanelDialog title="编辑角色契约" subtitle={`关系「${relation.name || relation.id}」· ${relation.from} → ${relation.to} · ${relation.cardinality ?? 'n:n'}`} onClose={onClose}>
   <form data-ols="role-contract-form" onSubmit={submit} noValidate>
    <div className="ols-dialog-form">
     <p className="ols-field-hint">每个角色声明语义角色名、基数区间与可指向的对象类型。角色契约必须与当前关系端点及基数一致；修改端点或基数前请先保存或重置本契约。</p>
     {error && <p className="ols-form-error" role="alert">{error}</p>}
     {roles.map((role, index) => (
      <fieldset key={role.id} className="ols-role-card" data-ols="role-card">
       <legend>角色 {index + 1}<code>{role.id}</code></legend>
       <div className="ols-role-grid">
        <label htmlFor={`role-name-${role.id}`}>角色名称<span className="ols-required">*</span>
         <input id={`role-name-${role.id}`} aria-label={`角色 ${index + 1} 名称`} value={role.name} placeholder="例如：报修人" maxLength={120} onChange={event => update(role.id, {name: event.target.value})}/>
        </label>
        <label htmlFor={`role-min-${role.id}`}>最小基数
         <input id={`role-min-${role.id}`} aria-label={`角色 ${index + 1} 最小基数`} type="number" min={0} step={1} value={role.minText} onChange={event => update(role.id, {minText: event.target.value})}/>
        </label>
        <label htmlFor={`role-max-${role.id}`}>最大基数
         <input id={`role-max-${role.id}`} aria-label={`角色 ${index + 1} 最大基数`} type="text" inputMode="numeric" value={role.maxText} placeholder="n 表示无上限" onChange={event => update(role.id, {maxText: event.target.value})}/>
        </label>
       </div>
       <div className="ols-role-targets" role="group" aria-label={`角色 ${index + 1} 目标对象类型`}>
        <span className="ols-field-label">目标对象类型<span className="ols-required">*</span></span>
        {objects.map(object => {
         const checked = role.objectTypeIds.includes(object.id);
         return (
          <label key={object.id} className="ols-check">
           <input type="checkbox" aria-label={`角色 ${index + 1} 目标 ${object.name || object.id}`} checked={checked} onChange={event => update(role.id, {objectTypeIds: event.target.checked ? [...role.objectTypeIds, object.id] : role.objectTypeIds.filter(id => id !== object.id)})}/>
           {object.name || object.id}
          </label>
         );
        })}
        {objects.length === 0 && <span className="ols-inline-warning">当前本体没有可选对象类型。</span>}
       </div>
       <button type="button" className="ols-link-btn ols-link-btn--danger" data-ols="remove-role" disabled={roles.length <= 2} onClick={() => removeRole(role.id)}>移除此角色</button>
      </fieldset>
     ))}
     <div className="ols-role-footer">
      <button type="button" className="ols-btn ols-btn--small" data-ols="add-role" disabled={roles.length >= 20} onClick={addRole}>＋ 添加角色</button>
      <button type="button" className="ols-btn ols-btn--small" data-ols="reset-roles" onClick={reset}>恢复默认角色</button>
      <span className="ols-field-hint">至少保留 2 个角色，最多 20 个。</span>
     </div>
    </div>
    <footer className="ols-dialog-actions">
     <button type="button" className="ols-btn" onClick={onClose}>取消</button>
     <button type="submit" className="ols-btn ols-btn--primary" data-ols="submit-role-contract">保存角色契约</button>
    </footer>
   </form>
  </PanelDialog>
 );
}

export type RelationsPanelProps = {
 relations: Array<RelationLike & {id: string; name?: string; from: string; to: string; cardinality?: string; description?: string}>;
 objects: OntologyObject[];
 writable: boolean;
 onUpdateRelation: (relationId: string, patch: Record<string, unknown>) => void;
 onDeleteRelation: (relationId: string) => void;
 onUpdateRoles: (relationId: string, roles: ModelingRole[]) => string | undefined;
 onAddProperty: (relationId: string, fields: PreparedProperty) => string | undefined;
 onUpdateProperty: (relationId: string, propertyId: string, fields: PreparedProperty) => string | undefined;
 onRemoveProperty: (relationId: string, propertyId: string) => void;
};

export function RelationsPanel({relations, objects, writable, onUpdateRelation, onDeleteRelation, onUpdateRoles, onAddProperty, onUpdateProperty, onRemoveProperty}: RelationsPanelProps) {
 const [roleDialog, setRoleDialog] = useState<{relationId: string; initial: ModelingRole[]} | null>(null);
 const activeRelation = roleDialog ? relations.find(relation => relation.id === roleDialog.relationId) : undefined;
 const bounds = (cardinality: string) => {const value = cardinalityBounds(cardinality); return {from: value.from === ROLE_UNBOUNDED ? 'n' : value.from, to: value.to === ROLE_UNBOUNDED ? 'n' : value.to};};
 return (
  <>
   <div className="ols-table-scroll">
    <table className="ols-table ols-relation-table">
     <thead><tr><th>关系名称</th><th>起点对象</th><th>终点对象</th><th>基数</th><th>说明</th><th>操作</th></tr></thead>
     <tbody>
      {relations.map(relation => {
       const read = roleContractRead(relation);
       const cardinality = relation.cardinality ?? 'n:n';
       const options = ['1:1', '1:n', 'n:1', 'n:n'];
       if (!options.includes(cardinality)) options.push(cardinality);
       const properties = (Array.isArray(relation.properties) ? relation.properties : []).map(normalizeProperty);
       const range = bounds(cardinality);
       const roleSummary = read.roles.map(role => `${role.name}(${role.min}..${formatRoleMax(role.max)}) → ${role.objectTypeIds.map(id => objectName(id, objects)).join('、') || '未指定'}`).join('；');
       return (
        <React.Fragment key={relation.id}>
         <tr className="ols-relation-row" data-ols="relation-row">
          <td>
           <input aria-label="关系名称" value={relation.name ?? ''} disabled={!writable} placeholder="关系名称" onChange={event => onUpdateRelation(relation.id, {name: event.target.value})}/>
           <div className="ols-row-meta"><code>{relation.id}</code><span className="ols-badge ols-badge--soft">默认 {range.from}..{range.to}</span></div>
          </td>
          <td>
           <select aria-label="关系起点" value={String(relation.from)} disabled={!writable} onChange={event => onUpdateRelation(relation.id, {from: event.target.value})}>
            {!objects.some(object => object.id === relation.from) && <option value={String(relation.from)}>{objectName(String(relation.from), objects)}</option>}
            {objects.map(object => <option key={object.id} value={object.id}>{object.name || object.id}</option>)}
           </select>
          </td>
          <td>
           <select aria-label="关系终点" value={String(relation.to)} disabled={!writable} onChange={event => onUpdateRelation(relation.id, {to: event.target.value})}>
            {!objects.some(object => object.id === relation.to) && <option value={String(relation.to)}>{objectName(String(relation.to), objects)}</option>}
            {objects.map(object => <option key={object.id} value={object.id}>{object.name || object.id}</option>)}
           </select>
          </td>
          <td>
           <select aria-label="关系基数" value={cardinality} disabled={!writable} onChange={event => onUpdateRelation(relation.id, {cardinality: event.target.value})}>
            {options.map(option => <option key={option} value={option}>{option}</option>)}
           </select>
          </td>
          <td><input aria-label="关系说明" value={relation.description ?? ''} disabled={!writable} placeholder="说明关系的业务含义" onChange={event => onUpdateRelation(relation.id, {description: event.target.value})}/></td>
          <td>{writable && <button type="button" className="ols-link-btn ols-link-btn--danger" data-ols="delete-relation" onClick={() => onDeleteRelation(relation.id)}>删除</button>}</td>
         </tr>
         <tr className="ols-relation-contract-row">
          <td colSpan={6}>
           <div className="ols-relation-contract">
            <div className="ols-role-summary" data-ols="role-summary">
             <div className="ols-subsection-head">
              <div><h4>角色契约</h4><span className={`ols-badge ${read.configured ? 'ols-badge--ok' : read.mismatch ? 'ols-badge--warn' : 'ols-badge--soft'}`}>{read.configured ? '已配置' : read.mismatch ? '需重新配置' : '默认推导'}</span></div>
              {writable && <button type="button" className="ols-btn ols-btn--small" data-ols="edit-role-contract" onClick={() => setRoleDialog({relationId: relation.id, initial: read.roles})}>编辑角色契约</button>}
             </div>
             {read.mismatch && <p className="ols-inline-warning" role="status">当前角色契约与关系端点或基数不一致；保存关系校验前请重新配置角色契约。</p>}
             {!read.configured && !read.mismatch && <p className="ols-field-hint">当前按起点/终点与基数 {cardinality} 推导默认角色。配置角色契约后可自定义角色名称、基数及目标对象类型。</p>}
             <div className="ols-role-chips">
              {read.roles.map(role => (
               <div key={role.id} className="ols-role-chip" data-ols="role-chip">
                <div><strong>{role.name}</strong><code>{role.id}</code><span>{role.min}..{formatRoleMax(role.max)}</span></div>
                <span className="ols-role-targets-text">目标：{role.objectTypeIds.map(id => objectName(id, objects)).join('、') || '未指定'}</span>
               </div>
              ))}
             </div>
             <p className="ols-field-hint ols-role-readable">{roleSummary}</p>
            </div>
            <PropertyContractPanel
             scopeLabel="关系"
             properties={properties}
             objects={objects}
             editable={writable}
             allowPrimaryKey={false}
             addLabel="＋ 添加属性"
             addData="add-relation-property"
             emptyText="尚未定义关系属性。"
             onAdd={fields => onAddProperty(relation.id, fields)}
             onUpdate={(propertyId, fields) => onUpdateProperty(relation.id, propertyId, fields)}
             onRemove={propertyId => onRemoveProperty(relation.id, propertyId)}
            />
           </div>
          </td>
         </tr>
        </React.Fragment>
       );
      })}
      {relations.length === 0 && <tr><td colSpan={6} className="ols-empty-cell">暂无关系类型。通过「＋ 添加关系类型」定义对象之间的语义连接，再补充角色契约与关系属性。</td></tr>}
     </tbody>
    </table>
   </div>
   {roleDialog && activeRelation && (
    <RoleContractDialog relation={activeRelation} objects={objects} initial={roleDialog.initial} onClose={() => setRoleDialog(null)} onSave={roles => onUpdateRoles(activeRelation.id, roles)}/>
   )}
  </>
 );
}

/* ------------------------------------------------------------------ action parameters */

type ParameterDialogState = {actionId: string; mode: 'add' | 'edit'; parameterId?: string; fields: ParameterFields};

export type ActionsPanelProps = {
 actions: Array<Record<string, unknown> & {id: string; name?: string; objectId: string; description?: string; parameters?: unknown[]}>;
 objects: OntologyObject[];
 writable: boolean;
 onUpdateAction: (actionId: string, patch: Record<string, unknown>) => void;
 onChangeActionObject: (actionId: string, objectId: string) => void;
 onDeleteAction: (actionId: string) => void;
 onAddParameter: (actionId: string, fields: PreparedParameter) => string | undefined;
 onUpdateParameter: (actionId: string, parameterId: string, fields: PreparedParameter) => string | undefined;
 onRemoveParameter: (actionId: string, parameterId: string) => void;
};

export function ActionsPanel({actions, objects, writable, onUpdateAction, onChangeActionObject, onDeleteAction, onAddParameter, onUpdateParameter, onRemoveParameter}: ActionsPanelProps) {
 const [dialog, setDialog] = useState<ParameterDialogState | null>(null);
 const [error, setError] = useState('');
 const activeAction = dialog ? actions.find(action => action.id === dialog.actionId) : undefined;
 const actionObject = activeAction ? objects.find(object => object.id === activeAction.objectId) : undefined;
 const candidates = activeAction ? actionPropertyCandidates(objects, activeAction.objectId) : [];
 const openAdd = (action: Record<string, unknown> & {id: string; objectId: string}) => {
  setError('');
  setDialog({actionId: action.id, mode: 'add', fields: {name: '', key: '', type: 'string', required: false, description: '', propertyId: ''}});
 };
 const openEdit = (actionId: string, parameter: ModelingParameter) => {
  setError('');
  setDialog({actionId, mode: 'edit', parameterId: parameter.id, fields: parameterFieldsOf(parameter)});
 };
 const close = () => {setDialog(null); setError('');};
 const submit = (event: React.FormEvent) => {
  event.preventDefault();
  if (!dialog || !activeAction) return;
  const prepared = prepareParameter(dialog.fields);
  const siblings = normalizeParameters(activeAction);
  const validation = validateParameter(prepared, {siblings, actionObject, selfId: dialog.parameterId});
  if (validation) {setError(validation); return;}
  const issue = dialog.mode === 'add' ? onAddParameter(dialog.actionId, prepared) : onUpdateParameter(dialog.actionId, dialog.parameterId ?? '', prepared);
  if (issue) {setError(issue); return;}
  close();
 };
 return (
  <>
   <div className="ols-action-grid">
    {actions.map(action => {
     const parameters = normalizeParameters(action);
     const actionCandidates = actionPropertyCandidates(objects, action.objectId);
     const boundProperty = (id: string) => actionCandidates.find(property => property.id === id);
     return (
      <article key={action.id} className="ols-action-card" data-ols="action-card">
       <header className="ols-action-head">
        <div><h3>{action.name || '未命名动作'}</h3><code>{action.id}</code></div>
        {writable && <button type="button" className="ols-link-btn ols-link-btn--danger" data-ols="delete-action" onClick={() => onDeleteAction(action.id)}>删除</button>}
       </header>
       <div className="ols-form-grid">
        <label>动作名称<span className="ols-required">*</span>
         <input aria-label="动作名称" value={action.name ?? ''} disabled={!writable} maxLength={120} placeholder="例如：报修" onChange={event => onUpdateAction(action.id, {name: event.target.value})}/>
        </label>
        <label>绑定对象类型<span className="ols-required">*</span>
         <select aria-label="动作绑定对象" value={String(action.objectId)} disabled={!writable} onChange={event => onChangeActionObject(action.id, event.target.value)}>
          {!objects.some(object => object.id === action.objectId) && <option value={String(action.objectId)}>{objectName(String(action.objectId), objects)}</option>}
          {objects.map(object => <option key={object.id} value={object.id}>{object.name || object.id}</option>)}
         </select>
        </label>
        <label>执行 / 实施提供方
         <input aria-label="动作提供方" value={typeof action.provider === 'string' ? action.provider : ''} disabled={!writable} maxLength={160} placeholder="例如：platform-property-update@1" onChange={event => onUpdateAction(action.id, {provider: event.target.value})}/>
         <span className="ols-field-hint">可选声明，标识由哪项实施能力承接该动作（不在此执行）；留空表示未声明。</span>
        </label>
        <label className="ols-span-2">动作说明
         <textarea aria-label="动作说明" rows={2} value={action.description ?? ''} disabled={!writable} maxLength={4000} placeholder="说明业务写动作的意图与影响" onChange={event => onUpdateAction(action.id, {description: event.target.value})}/>
        </label>
        <label className="ols-span-2">动作目标
         <textarea aria-label="动作目标" rows={2} value={typeof action.goal === 'string' ? action.goal : ''} disabled={!writable} maxLength={4000} placeholder="业务上希望达成的结果；仅作契约声明，不在本体中心执行" onChange={event => onUpdateAction(action.id, {goal: event.target.value})}/>
        </label>
        <label className="ols-span-2">前置条件
         <textarea aria-label="动作前置条件" rows={2} value={typeof action.precondition === 'string' ? action.precondition : ''} disabled={!writable} maxLength={4000} placeholder="执行前需要满足的条件与约束" onChange={event => onUpdateAction(action.id, {precondition: event.target.value})}/>
        </label>
        <label className="ols-span-2">期望结果
         <textarea aria-label="动作期望结果" rows={2} value={typeof action.expectedResult === 'string' ? action.expectedResult : ''} disabled={!writable} maxLength={4000} placeholder="执行完成后应核对的结果" onChange={event => onUpdateAction(action.id, {expectedResult: event.target.value})}/>
        </label>
        <label className="ols-span-2">失败含义
         <textarea aria-label="动作失败含义" rows={2} value={typeof action.failureMeaning === 'string' ? action.failureMeaning : ''} disabled={!writable} maxLength={4000} placeholder="失败回执对业务意味着什么、应如何处理" onChange={event => onUpdateAction(action.id, {failureMeaning: event.target.value})}/>
        </label>
        <label className="ols-span-2">确认要求
         <textarea aria-label="动作确认要求" rows={2} value={typeof action.confirmation === 'string' ? action.confirmation : ''} disabled={!writable} maxLength={4000} placeholder="哪些情况下必须由人工确认后才能执行" onChange={event => onUpdateAction(action.id, {confirmation: event.target.value})}/>
        </label>
        <label className="ols-span-2">补偿说明
         <textarea aria-label="动作补偿说明" rows={2} value={typeof action.compensation === 'string' ? action.compensation : ''} disabled={!writable} maxLength={4000} placeholder="部分成功或失败后可采取的业务补偿；不代表自动执行" onChange={event => onUpdateAction(action.id, {compensation: event.target.value})}/>
        </label>
       </div>
       <div className="ols-action-parameters">
        <div className="ols-subsection-head">
         <div><h4>参数定义</h4><span className="ols-count">{parameters.length} 项</span></div>
         {writable && <button type="button" className="ols-btn ols-btn--small" data-ols="add-action-parameter" onClick={() => openAdd(action)}>＋ 添加参数</button>}
        </div>
        <p className="ols-field-hint">参数使用正式工作字段（名称、key、类型、必填、说明与绑定属性）。绑定属性必须是动作当前对象上的属性；切换对象时会先确认并解除失效绑定。</p>
        {parameters.length === 0 ? <p className="ols-empty-inline">尚未定义动作参数。</p> : (
         <div className="ols-parameter-list">
          {parameters.map(parameter => {
           const property = parameter.propertyId ? boundProperty(parameter.propertyId) : undefined;
           return (
            <div key={parameter.id} className="ols-parameter-row" data-ols="action-parameter-row">
             <div className="ols-parameter-main">
              <strong>{parameter.name}</strong>
              {parameter.key && <code>{parameter.key}</code>}
              <span className="ols-badge ols-badge--soft">{propertyTypeLabel(parameter.type)}</span>
              <span className={`ols-badge ${parameter.required ? 'ols-badge--key' : 'ols-badge--soft'}`}>{parameter.required ? '必填' : '可选'}</span>
              {parameter.propertyId && <span className={property ? 'ols-param-binding' : 'ols-inline-warning'}>{property ? `绑定：${property.name}（${property.key}）` : `⚠ 未找到绑定属性（${parameter.propertyId}）`}</span>}
             </div>
             {parameter.description && <p className="ols-parameter-desc">{parameter.description}</p>}
             {writable && (
              <div className="ols-row-actions">
               <button type="button" className="ols-link-btn" data-ols="edit-parameter" onClick={() => openEdit(action.id, parameter)}>编辑</button>
               <button type="button" className="ols-link-btn ols-link-btn--danger" data-ols="delete-parameter" onClick={() => onRemoveParameter(action.id, parameter.id)}>删除</button>
              </div>
             )}
            </div>
           );
          })}
         </div>
        )}
       </div>
      </article>
     );
    })}
    {actions.length === 0 && <div className="ols-empty-state">尚未定义动作类型。通过「＋ 添加动作类型」声明业务写动作，再配置提供方与参数契约。</div>}
   </div>
   {dialog && activeAction && (
    <PanelDialog title={dialog.mode === 'add' ? '新增动作参数' : '编辑动作参数'} subtitle={`动作「${activeAction.name || activeAction.id}」· 绑定对象：${actionObject?.name || activeAction.objectId}`} onClose={close}>
     <form data-ols="parameter-form" onSubmit={submit} noValidate>
      <div className="ols-dialog-form">
       {error && <p className="ols-form-error" role="alert">{error}</p>}
       <div className="ols-form-grid">
        <label>参数名称<span className="ols-required">*</span>
         <input aria-label="参数名称" value={dialog.fields.name} maxLength={120} placeholder="例如：故障描述" onChange={event => setDialog(prev => prev ? {...prev, fields: {...prev.fields, name: event.target.value}} : prev)}/>
        </label>
        <label>参数 key
         <input aria-label="参数 key" value={dialog.fields.key} maxLength={100} placeholder="例如：faultDescription（可选）" onChange={event => setDialog(prev => prev ? {...prev, fields: {...prev.fields, key: event.target.value}} : prev)}/>
        </label>
        <label>参数类型<span className="ols-required">*</span>
         <select aria-label="参数类型" value={dialog.fields.type} onChange={event => setDialog(prev => prev ? {...prev, fields: {...prev.fields, type: event.target.value}} : prev)}>
          {MODELING_PROPERTY_TYPES.map(type => <option key={type} value={type}>{propertyTypeLabel(type)}（{type}）</option>)}
         </select>
        </label>
        <div className="ols-checkbox-group">
         <label className="ols-check"><input type="checkbox" aria-label="参数必填" checked={dialog.fields.required} onChange={event => setDialog(prev => prev ? {...prev, fields: {...prev.fields, required: event.target.checked}} : prev)}/>必填参数</label>
        </div>
        <label>绑定对象属性
         <select aria-label="绑定属性" value={dialog.fields.propertyId} onChange={event => setDialog(prev => prev ? {...prev, fields: {...prev.fields, propertyId: event.target.value}} : prev)}>
          <option value="">不绑定对象属性</option>
          {candidates.map(property => <option key={property.id} value={property.id}>{property.name}（{property.key}）</option>)}
          {dialog.fields.propertyId !== '' && !candidates.some(property => property.id === dialog.fields.propertyId) && <option value={dialog.fields.propertyId}>⚠ 当前对象无此属性（{dialog.fields.propertyId}）</option>}
         </select>
         <span className="ols-field-hint">仅列出动作当前绑定对象上的属性。</span>
        </label>
        <label className="ols-span-2">参数说明
         <textarea aria-label="参数说明" rows={2} value={dialog.fields.description} placeholder="说明参数来源、格式或校验口径" onChange={event => setDialog(prev => prev ? {...prev, fields: {...prev.fields, description: event.target.value}} : prev)}/>
        </label>
       </div>
      </div>
      <footer className="ols-dialog-actions">
       <button type="button" className="ols-btn" onClick={close}>取消</button>
       <button type="submit" className="ols-btn ols-btn--primary" data-ols="submit-parameter">{dialog.mode === 'add' ? '添加参数' : '保存参数'}</button>
      </footer>
     </form>
    </PanelDialog>
   )}
  </>
 );
}
