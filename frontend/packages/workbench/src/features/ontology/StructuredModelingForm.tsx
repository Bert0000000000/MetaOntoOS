import { NativeSelect } from '../../ui/NativeSelect';
import React,{useState} from 'react';
import type { OntologyModel } from '../../contracts/ontology.ts';
import { Field,useWorkbenchUI } from '../../ui/WorkbenchUI';
import { records } from '../../services/modeling-helpers.ts';
import { semanticReferenceLabel } from '../../services/object-publication.ts';
import { semanticOptions } from './semantic-options';
import { definitionFields,getPath,rowFields,semanticFields,setPath,typeSettingFields } from './modeling-fields';
import type { Choice,FormRecord,ModelingField } from './modeling-fields';
import {RuntimeDefinitionEditor} from './RuntimeDefinitionEditor';

function ListInput({value,disabled,onChange,...accessibility}:{value:unknown;disabled:boolean;onChange:(value:string[])=>void;id?:string;'aria-describedby'?:string}){
  const {Input}=useWorkbenchUI(),[text,setText]=useState(Array.isArray(value)?value.map(String).join('、'):'');
  return <Input {...accessibility} value={text} disabled={disabled} placeholder="多个词用逗号或顿号分隔" onChange={e=>{setText(e.target.value);onChange(e.target.value.split(/[,，、]/).map(v=>v.trim()).filter(Boolean));}}/>;
}

export function ModelingFields({fields,value,onChange,disabled=false,model}:{fields:ModelingField[];value:FormRecord;onChange:(value:FormRecord)=>void;disabled?:boolean;model?:OntologyModel}){
  const {Input,Button}=useWorkbenchUI(),semanticChoices=model?semanticOptions(model):[];
  return <div className="moo-modeling-fields">{fields.map(field=>{
    const current=getPath(value,field.key),change=(next:unknown)=>onChange(setPath(value,field.key,next));
    const selected=Array.isArray(current)?current.map(String):[],options=field.choices||[];
    let control:React.ReactNode;
    if(field.type==='textarea')control=<textarea rows={3} value={String(current??'')} disabled={disabled} onChange={e=>change(e.target.value)} />;
    else if(field.type==='boolean')control=<input type="checkbox" checked={current===true} disabled={disabled} onChange={e=>change(e.target.checked)} />;
    else if(field.type==='select')control=<NativeSelect value={String(current??'')} required={field.required} disabled={disabled} onChange={e=>change(e.target.value)}><option value="">请选择</option>{current&&!options.some(o=>o.value===current)?<option value={String(current)}>{String(current)}（原引用）</option>:null}{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</NativeSelect>;
    else if(field.type==='multi'||field.type==='ordered')control=<div className="moo-modeling-choices">{field.type==='ordered'&&selected.map((id,i)=><div className="moo-modeling-order" key={id}><span>{i+1}. {options.find(o=>o.value===id)?.label||id}</span><Button type="button" size="sm" disabled={disabled||i===0} onClick={()=>{const next=[...selected];[next[i-1],next[i]]=[next[i]!,next[i-1]!];change(next);}}>上移</Button><Button type="button" size="sm" disabled={disabled||i===selected.length-1} onClick={()=>{const next=[...selected];[next[i+1],next[i]]=[next[i]!,next[i+1]!];change(next);}}>下移</Button></div>)}{[...options,...selected.filter(id=>!options.some(o=>o.value===id)).map(value=>({value,label:`${value}（原引用）`}))].map(o=><label key={o.value}><input type="checkbox" checked={selected.includes(o.value)} disabled={disabled} onChange={e=>change(e.target.checked?[...selected,o.value]:selected.filter(v=>v!==o.value))} />{o.label}</label>)}{!options.length&&<small>暂无符合条件的目录项。</small>}</div>;
    else if(field.type==='semanticRefs'){
      const pins=records(current);
      control=<div className="moo-modeling-choices">{pins.map((pin,index)=><div className="moo-modeling-order" key={`${String(pin.semanticId)}@${String(pin.version)}`}><span>{model?semanticReferenceLabel(model,String(pin.semanticId),String(pin.version)):`${String(pin.semanticId)} · ${String(pin.version)}`}</span><Button type="button" size="sm" disabled={disabled} onClick={()=>change(pins.filter((_,i)=>i!==index))}>解除</Button></div>)}{model&&<NativeSelect aria-label="添加语义引用" value="" disabled={disabled} onChange={e=>{const option=semanticChoices.find(o=>o.value===e.target.value);if(option&&!pins.some(p=>p.semanticId===option.id&&p.version===option.version))change([...pins,{semanticId:option.id,version:option.version}]);}}><option value="">添加语义引用…</option>{semanticChoices.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</NativeSelect>}{!pins.length&&<small>尚未关联语义；关联后随本体发布冻结副本。</small>}</div>;
    }
    else if(field.type==='list')control=<ListInput value={current} disabled={disabled} onChange={change}/>;
    else control=<Input type={field.type==='number'?'number':'text'} readOnly={field.key==='id'} min={field.type==='number'?0:undefined} step={field.type==='number'?1:undefined} required={field.required} value={String(current??'')} disabled={disabled} onChange={e=>change(field.type==='number'?(e.target.value===''?undefined:Number(e.target.value)):e.target.value)} />;
    return <Field key={field.key} label={field.label}>{control}</Field>;
  })}</div>;
}
export function StructuredModelingForm({collection,model,value,onChange,disabled=false,relationTypeChoices=[]}:{collection:string;model:OntologyModel;value:FormRecord;onChange:(value:FormRecord)=>void;disabled?:boolean;relationTypeChoices?:Choice[]}){
  const {Button}=useWorkbenchUI();
  const options=semanticOptions(model);
  return <>
    <ModelingFields fields={collection==='semantics'?semanticFields():definitionFields(collection,model,value,relationTypeChoices)} value={value} onChange={onChange} disabled={disabled} model={collection==='semantics'?undefined:model}/>
    <RuntimeDefinitionEditor collection={collection} model={model} value={value} onChange={onChange} disabled={disabled}/>
    {collection==='semantics'&&<><h3>类型专属口径</h3><ModelingFields fields={typeSettingFields(value.kind)} value={value} onChange={onChange} disabled={disabled}/>{['concept','term'].includes(String(value.kind))&&<p className="moo-object-muted">定义、依据与适用范围共同描述本项口径。</p>}
    {value.kind==='metric'&&<section><h4>输入概念</h4><p className="moo-object-muted">可关联语义草稿；随本体发布时冻结输入口径。</p><NativeSelect aria-label="添加输入概念" value="" disabled={disabled} onChange={e=>{const option=options.find(o=>o.value===e.target.value),pins=records(getPath(value,'settings.inputConcepts'));if(option&&!pins.some(p=>p.semanticId===option.id&&p.version===option.version))onChange(setPath(value,'settings.inputConcepts',[...pins,{semanticId:option.id,version:option.version}]));}}><option value="">添加草稿或历史输入概念…</option>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</NativeSelect>{records(getPath(value,'settings.inputConcepts')).map((pin,i)=><p key={`${pin.semanticId}@${pin.version}`}>{semanticReferenceLabel(model,String(pin.semanticId),String(pin.version))} <Button type="button" size="sm" disabled={disabled} onClick={()=>onChange(setPath(value,'settings.inputConcepts',records(getPath(value,'settings.inputConcepts')).filter((_,index)=>index!==i)))}>解除输入概念</Button></p>)}</section>}</>}
    {rowFields(collection,model,value).map(group=>{
      const rows=records(getPath(value,group.path));
      const update=(next:FormRecord[])=>onChange(setPath(value,group.path,next));
      return <section className="moo-modeling-rows" key={group.path}><div className="moo-object-section-heading"><h3>{group.label}</h3><Button type="button" size="sm" disabled={disabled} onClick={()=>update([...rows,group.empty()])}>添加{group.label}</Button></div>{rows.map((row,index)=><fieldset key={String(row.id||index)} disabled={disabled}><legend>{group.label} {index+1}</legend><ModelingFields fields={group.fields} value={row} disabled={disabled} onChange={next=>update(rows.map((r,i)=>i===index?next:r))}/><div className="moo-object-actions"><Button type="button" size="sm" disabled={disabled||index===0} onClick={()=>{const next=[...rows];[next[index-1],next[index]]=[next[index]!,next[index-1]!];update(next);}}>上移</Button><Button type="button" size="sm" disabled={disabled||index===rows.length-1} onClick={()=>{const next=[...rows];[next[index+1],next[index]]=[next[index]!,next[index+1]!];update(next);}}>下移</Button><Button type="button" size="sm" disabled={disabled} onClick={()=>update(rows.filter((_,i)=>i!==index))}>移除此项</Button></div></fieldset>)}</section>;
    })}
  </>;
}
