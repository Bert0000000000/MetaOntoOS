import React from 'react';
import type {ModelDefinition,PropertyDefinition} from '../../../contracts/ontology-kernel.ts';
import {RelationTypeEditor} from './RelationTypeEditor';

export function ModelDefinitionEditor({value,onChange,readonly,identityLocked}:{value:ModelDefinition;onChange:(v:ModelDefinition)=>void;readonly:boolean;identityLocked:boolean}){
 const change=(edit:(v:ModelDefinition)=>void)=>{if(readonly)return;const next=structuredClone(value);edit(next);onChange(next);};
 return <fieldset className="model-definition" disabled={readonly}>
  <legend>模型定义</legend>
  <div className="model-fields">
   <label>模型标识<input name="model-id" maxLength={128} value={value.modelId} disabled={identityLocked} onChange={e=>change(v=>{v.modelId=e.target.value;})} placeholder="例如：供应模型"/></label>
   <label>版本标识<input name="model-version" maxLength={128} value={value.version} disabled={identityLocked} onChange={e=>change(v=>{v.version=e.target.value;})} placeholder="例如：1"/></label>
  </div>
  <div className="model-section-heading"><h3>对象类型 <small>{value.objectTypes.length}</small></h3><button type="button" onClick={()=>change(v=>v.objectTypes.push({id:'',properties:[]}))}>添加对象类型</button></div>
  {value.objectTypes.length===0&&<p className="model-muted">添加对象类型，再定义其属性。</p>}
  {value.objectTypes.map((type,i)=><section className="model-type-card" key={i} aria-label={'对象类型 '+(i+1)}>
   <div className="model-fields"><label>对象类型 {i+1} 标识<input name={`object-${i}-id`} maxLength={128} value={type.id} onChange={e=>change(v=>{v.objectTypes[i].id=e.target.value;})}/></label><label>对象类型 {i+1} 显示名<input name={`object-${i}-name`} maxLength={120} value={type.name??''} onChange={e=>change(v=>{v.objectTypes[i].name=e.target.value;} )}/></label><label>对象类型 {i+1} 说明<input name={`object-${i}-description`} maxLength={240} value={type.description??''} onChange={e=>change(v=>{v.objectTypes[i].description=e.target.value;} )}/></label><button type="button" className="model-danger" onClick={()=>change(v=>{v.objectTypes.splice(i,1);})}>移除对象类型 {type.id||i+1}</button></div>
   {type.properties.map((property,p)=><div className="model-property-row" key={p}>
    <label>属性 {p+1} 标识<input name={`object-${i}-property-${p}-id`} maxLength={128} value={property.id} onChange={e=>change(v=>{v.objectTypes[i].properties[p].id=e.target.value;})}/></label>
    <label>属性 {p+1} 显示名<input name={`object-${i}-property-${p}-name`} maxLength={120} value={property.name??''} onChange={e=>change(v=>{v.objectTypes[i].properties[p].name=e.target.value;} )}/></label>
    <label>属性 {p+1} 数据类型<select name={`object-${i}-property-${p}-kind`} value={property.kind} onChange={e=>change(v=>{v.objectTypes[i].properties[p].kind=e.target.value as PropertyDefinition['kind'];})}><option value="string">文本</option><option value="number">数字</option><option value="boolean">布尔值</option><option value="date">日期</option><option value="enum">枚举</option><option value="reference">对象引用</option></select></label>
    <label>属性 {p+1} 说明<input name={`object-${i}-property-${p}-description`} maxLength={240} value={property.description??''} onChange={e=>change(v=>{v.objectTypes[i].properties[p].description=e.target.value;} )}/></label>
    <label className="model-checkbox"><input type="checkbox" name={`object-${i}-property-${p}-required`} checked={property.required} onChange={e=>change(v=>{v.objectTypes[i].properties[p].required=e.target.checked;})}/>是否必填</label>
    <button type="button" onClick={()=>change(v=>{v.objectTypes[i].properties.splice(p,1);})}>移除属性 {property.id||p+1}</button>
   </div>)}
   <button type="button" onClick={()=>change(v=>v.objectTypes[i].properties.push({id:'',kind:'string',required:false}))}>添加属性到{type.id||'对象类型 '+(i+1)}</button>
  </section>)}
  <div className="model-section-heading"><h3>关系类型 <small>{value.relationTypes.length}</small></h3><button type="button" onClick={()=>change(v=>v.relationTypes.push({id:'',roles:[]}))}>添加关系类型</button></div>
  {value.relationTypes.length===0&&<p className="model-muted">如需连接对象，添加关系类型及参与角色。</p>}
  {value.relationTypes.map((type,i)=><RelationTypeEditor key={i} value={type} objectTypes={value.objectTypes} readonly={readonly} index={i} onChange={next=>change(v=>{v.relationTypes[i]=next;})} onRemove={()=>change(v=>{v.relationTypes.splice(i,1);})}/>)}
 </fieldset>;
}
