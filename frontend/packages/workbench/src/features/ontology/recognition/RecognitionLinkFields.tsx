import React from 'react';
import {NativeSelect} from '../../../ui/NativeSelect';
import type {OntologyModel} from '../../../contracts/ontology.ts';
import type {RecognitionTask,RecognitionCandidate,RecognitionDecision,RecognitionLinkSource} from '../../../contracts/recognition.ts';

type Link=Extract<RecognitionDecision,{mode:'link-existing'}>;
export function initialLinkSources(task:RecognitionTask,candidate:Extract<RecognitionCandidate,{kind:'object'}>):RecognitionLinkSource[]{
 const discovery=candidate.definition.discovery as any;
 const tables=task.files.flatMap(file=>file.tables.filter(table=>candidate.evidence.some(e=>e.fileId===file.id&&e.location.kind==='table'&&e.location.sheet===table.sheet)).map(table=>({file,table})));
 return tables.map(({file,table})=>({fileId:file.id,sheet:table.sheet,sourceKey:'',mappings:(discovery?.mappings?.filter((m:any)=>m.fileId===file.id&&m.sheet===table.sheet).flatMap((m:any)=>m.bindings)??candidate.definition.properties.map(p=>({propertyId:p.id,sourceField:''}))).map((m:any)=>({candidatePropertyId:m.propertyId,targetPropertyId:'',sourceField:m.sourceField}))}));
}
/** Every target property is selected by ID. Suggestions never select an existing target implicitly. */
export function RecognitionLinkFields({task,candidate,model,decision,onChange}:{task:RecognitionTask;candidate:Extract<RecognitionCandidate,{kind:'object'}>;model:OntologyModel;decision:Link;onChange:(value:Link)=>void}){
 const target=model.working.objects.find(o=>o.id===decision.targetObjectId),properties=target?.properties.filter(p=>p.origin==='source')??[],discovery=candidate.definition.discovery as any;
 const proposed=initialLinkSources(task,candidate);
 function changeSource(index:number,patch:Partial<RecognitionLinkSource>){onChange({...decision,sources:decision.sources.map((s,i)=>i===index?{...s,...patch}:s)});}
 return <section aria-label="关联已有对象映射">
  <label className="moo-object-field">目标对象<NativeSelect aria-label="关联目标对象" value={decision.targetObjectId} onChange={e=>onChange({...decision,targetObjectId:e.target.value,sources:decision.sources.map(s=>({...s,mappings:s.mappings.map(m=>({...m,targetPropertyId:''}))}))})}>
   <option value="">请选择已有对象</option>{model.working.objects.map(o=><option key={o.id} value={o.id}>{o.name} · {o.key}</option>)}
  </NativeSelect></label>
  <p>仅添加已登记文件的来源绑定。目标属性的编码、类型、必填、来源类别与顺序保持原值；新增绑定留在草稿。</p>
  {proposed.map(source=>{const index=decision.sources.findIndex(s=>s.fileId===source.fileId&&s.sheet===source.sheet);return <label className="moo-object-checkbox" key={source.fileId+source.sheet}><input type="checkbox" checked={index>=0} onChange={e=>onChange({...decision,sources:e.target.checked?[...decision.sources,source]:decision.sources.filter((_,i)=>i!==index)})}/>{task.files.find(f=>f.id===source.fileId)?.name} / {source.sheet}</label>;})}
  {decision.sources.map((source,index)=>{
   const table=task.files.find(f=>f.id===source.fileId)?.tables.find(t=>t.sheet===source.sheet);
   const registered=(model.sources as any[]??[]).some(s=>s.provenance?.some((p:any)=>p.taskId===task.id&&p.fileId===source.fileId)&&s.entities?.some((e:any)=>e.id===source.sheet));
   return <fieldset key={source.fileId+source.sheet}><legend>{source.sheet} 字段映射</legend>
    {!registered&&<p role="alert">请先到数据中心打开任务 <code>{task.id}</code>，点击“登记为本体来源”，再回此处“重新读取任务与模型”。</p>}
    <label className="moo-object-field">来源标识<NativeSelect aria-label={`${source.sheet} 来源标识`} value={source.sourceKey} onChange={e=>changeSource(index,{sourceKey:e.target.value})}><option value="">请选择真实唯一标识列</option>{table?.columns.map(c=><option key={c.column} value={c.name}>{c.name}</option>)}</NativeSelect></label>
    {candidate.definition.properties.map(property=>{
     const mapping=source.mappings.find(m=>m.candidatePropertyId===property.id);
     const original=proposed.find(s=>s.fileId===source.fileId&&s.sheet===source.sheet)?.mappings.find(m=>m.candidatePropertyId===property.id);
     if(!original)return null;
     const set=(patch:Partial<NonNullable<typeof mapping>>)=>changeSource(index,{mappings:source.mappings.map(m=>m.candidatePropertyId===property.id?{...m,...patch}:m)});
     const mapped=properties.find(p=>p.id===mapping?.targetPropertyId);
     return <div key={property.id} className="moo-object-card">
      <label><input aria-label={`应用映射 ${source.sheet} ${property.name}`} type="checkbox" checked={Boolean(mapping)} onChange={e=>changeSource(index,{mappings:e.target.checked?[...source.mappings,original]:source.mappings.filter(m=>m.candidatePropertyId!==property.id)})}/>{property.name} · {property.type}{property.required?' · 候选必填':''}</label>
      {mapping&&<div className="moo-object-fields">
       <label>源字段<NativeSelect aria-label={`${source.sheet} ${property.name} 源字段`} disabled={Boolean(discovery)} value={mapping.sourceField} onChange={e=>set({sourceField:e.target.value})}><option value="">请选择源字段</option>{table?.columns.map(c=><option key={c.column} value={c.name}>{c.name}</option>)}</NativeSelect></label>
       <label>目标来源属性<NativeSelect aria-label={`${source.sheet} ${property.name} 目标属性`} value={mapping.targetPropertyId} onChange={e=>set({targetPropertyId:e.target.value})}><option value="">请选择目标来源属性</option>{properties.map(p=><option key={p.id} value={p.id}>{p.name} · {p.key} · {p.type}{p.required?' · 必填':''}</option>)}</NativeSelect></label>
      </div>}
      {!mapped&&<p>未应用的模型差异：候选属性尚未关联现有属性。若需要新增属性，请先在本体编辑器保存，再重新读取。</p>}
      {mapped&&(mapped.type!==property.type||mapped.required!==property.required)&&<p>未应用的模型差异：候选类型 {property.type} / 必填 {String(property.required)}；目标类型 {mapped.type} / 必填 {String(mapped.required)}。保留目标定义，类型不同时须先在本体编辑器处理。</p>}
     </div>;
    })}
   </fieldset>;
  })}
  {target&&<p>保持平台维护和派生属性：{target.properties.filter(p=>p.origin!=='source').map(p=>p.name).join('、')||'无'}</p>}
 </section>;
}
