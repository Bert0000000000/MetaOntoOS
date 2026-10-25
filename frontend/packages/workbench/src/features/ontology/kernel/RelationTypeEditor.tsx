import React from 'react';
import type {RelationType,ObjectType} from '../../../contracts/ontology-kernel.ts';

export function RelationTypeEditor({value,objectTypes,readonly,onChange,onRemove,index=0}:{value:RelationType;objectTypes:ObjectType[];readonly:boolean;onChange:(v:RelationType)=>void;onRemove:()=>void;index?:number}){
 const change=(edit:(v:RelationType)=>void)=>{if(readonly)return;const next=structuredClone(value);edit(next);onChange(next);};
 return <fieldset className="model-type-card" disabled={readonly}>
  <legend>关系类型 {index+1}</legend>
  <div className="model-fields"><label>关系类型 {index+1} 标识<input name={`relation-${index}-id`} maxLength={128} value={value.id} onChange={e=>change(v=>{v.id=e.target.value;})}/></label><button type="button" className="model-danger" onClick={onRemove}>移除关系类型 {value.id||index+1}</button></div>
  {value.roles.map((role,r)=>{
   const types=[...new Set([...objectTypes.map(t=>t.id).filter(Boolean),...role.objectTypeIds])];
   return <fieldset key={r} className="model-role"><legend>参与角色 {r+1}</legend>
    <label>角色 {r+1} 标识<input name={`role-${r}-id`} maxLength={128} value={role.id} onChange={e=>change(v=>{v.roles[r].id=e.target.value;})}/></label>
    <fieldset className="model-type-picker"><legend>角色 {r+1} 允许对象类型</legend>
     {types.length===0&&<p className="model-muted">请先添加对象类型。</p>}
     {types.map((id,t)=><label className="model-checkbox" key={id}><input name={`role-${r}-type-${t}`} type="checkbox" checked={role.objectTypeIds.includes(id)} onChange={e=>change(v=>{v.roles[r].objectTypeIds=e.target.checked?[...v.roles[r].objectTypeIds,id]:v.roles[r].objectTypeIds.filter(existing=>existing!==id);})}/>{id}{!objectTypes.some(type=>type.id===id)&&<strong className="model-warning">（已移除，请修正引用）</strong>}</label>)}
    </fieldset>
    <div className="model-fields model-role-numbers">
     <label>角色 {r+1} 最小参与数量<input name={`role-${r}-min`} type="number" min="0" step="1" value={Number.isNaN(role.min)?'':role.min} onChange={e=>change(v=>{v.roles[r].min=e.target.value===''?NaN:Number(e.target.value);})}/></label>
     <label>角色 {r+1} 最大参与数量<input name={`role-${r}-max`} type="number" min="0" step="1" value={Number.isNaN(role.max)?'':role.max} onChange={e=>change(v=>{v.roles[r].max=e.target.value===''?NaN:Number(e.target.value);})}/></label>
     <label>角色 {r+1} 每对象关系上限（可选）<input name={`role-${r}-limit`} type="number" min="1" step="1" placeholder="不限制" value={role.maxRelationsPerObject??''} onChange={e=>change(v=>{if(e.target.value==='')delete v.roles[r].maxRelationsPerObject;else v.roles[r].maxRelationsPerObject=Number(e.target.value);})}/></label>
    </div>
    <button type="button" onClick={()=>change(v=>{v.roles.splice(r,1);})}>移除角色 {role.id||r+1}</button>
   </fieldset>;
  })}
  <button type="button" onClick={()=>change(v=>v.roles.push({id:'',objectTypeIds:[],min:1,max:1}))}>添加参与角色</button>
 </fieldset>;
}
