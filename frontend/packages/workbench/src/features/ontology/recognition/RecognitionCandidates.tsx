import React,{useState} from 'react';
import {NativeSelect} from '../../../ui/NativeSelect';
import {useWorkbenchUI} from '../../../ui/WorkbenchUI';
import {ontologyPropertyTypeNames} from '../../../contracts/ontology.ts';
import type {OntologyModel} from '../../../contracts/ontology.ts';
import type {RecognitionTask,RecognitionCandidate} from '../../../contracts/recognition.ts';
import {reviewIssues,type ReviewState} from './review-state';
import {DiscoverySummary} from './DiscoverySummary';
import {RecognitionLinkFields,initialLinkSources} from './RecognitionLinkFields';

const kindName:Record<string,string>={object:'对象',relation:'关系',semantic:'语义'};
const semanticName:Record<string,string>={concept:'概念',term:'术语',unit:'单位',enum:'枚举',time:'时间',metric:'指标'};

export function RecognitionCandidates({task,review,model,onChange,onConfirm,confirmBlocked=false,disabled=false}:{
 task:RecognitionTask;review:ReviewState;model:OntologyModel;onChange:(v:ReviewState)=>void;onConfirm?:()=>void;confirmBlocked?:boolean;disabled?:boolean;
}){
 const {Input,Button}=useWorkbenchUI(),[expanded,setExpanded]=useState<Record<string,boolean>>({});
 const adopted=review.adopted,pending=task.candidates.filter(candidate=>!adopted.includes(candidate.id)),selected=pending.filter(candidate=>review.selected.includes(candidate.id));
 const objects=[...model.working.objects,...task.candidates.filter(candidate=>candidate.kind==='object').map(candidate=>review.edits[candidate.id]??candidate.definition)];
 const allOpen=task.candidates.length>0&&task.candidates.every(candidate=>expanded[candidate.id]);
 function edit(candidate:RecognitionCandidate,key:string,value:unknown){onChange({...review,pending:undefined,edits:{...review.edits,[candidate.id]:{...review.edits[candidate.id],[key]:value}}});}
 function field(label:string,value:unknown,change:(value:string)=>void,multiline=false){return <label className="moo-object-field"><span>{label}</span>{multiline?<textarea aria-label={label} value={String(value??'')} onChange={event=>change(event.target.value)} disabled={disabled} rows={3}/>:<Input aria-label={label} value={String(value??'')} onChange={event=>change(event.target.value)} disabled={disabled}/>}</label>;}
 function select(ids:string[]){onChange({...review,pending:undefined,selected:ids});}
 function toggle(candidate:RecognitionCandidate,checked:boolean){select(checked?[...new Set([...review.selected,candidate.id])]:review.selected.filter(id=>id!==candidate.id));}
 function summary(candidate:RecognitionCandidate,d:RecognitionCandidate['definition']){
  if(candidate.kind==='object'&&'properties'in d)return `${(d.properties as unknown[]).length} 个属性 · 标识 ${String(d.identifier??'—')}`;
  if(candidate.kind==='relation')return `${String(objects.find(object=>object.id===d.from)?.name??d.from)} → ${String(objects.find(object=>object.id===d.to)?.name??d.to)}${d.cardinality?` · ${String(d.cardinality)}`:''}`;
  if(candidate.kind==='semantic')return `${semanticName[String(d.kind)]??String(d.kind)} · ${String(d.scope??'')}`;
  return '';
 }
 function selectAll(){select(pending.map(candidate=>candidate.id));}
 function confirmAll(){
  const next={...review,pending:undefined,selected:pending.map(candidate=>candidate.id)};
  onChange(next);
  if(!reviewIssues(next,task,model).length)onConfirm?.();
 }
 return <section className="moo-recognition-candidate-list" aria-label="候选确认列表">
  <header className="moo-recognition-candidate-toolbar">
   <div><h3>候选确认列表</h3><p>共 {task.candidates.length} 项，待确认 {pending.length} 项，已选 {selected.length} 项。勾选后可直接确认，展开才显示编辑字段和来源依据。</p></div>
   <div className="moo-object-actions">
    <Button size="sm" disabled={disabled||!pending.length||pending.every(candidate=>review.selected.includes(candidate.id))} onClick={selectAll}>全选待确认</Button>
    <Button size="sm" disabled={disabled||!selected.length} onClick={()=>select([])}>清空选择</Button>
    <Button size="sm" disabled={disabled||!task.candidates.length} onClick={()=>setExpanded(allOpen?{}:Object.fromEntries(task.candidates.map(candidate=>[candidate.id,true])))}>{allOpen?'收起全部':'展开全部'}</Button>
    <Button size="sm" variant="primary" disabled={disabled||confirmBlocked||!pending.length} onClick={confirmAll}>一键确认全部 ({pending.length})</Button>
   </div>
  </header>
  <div className="moo-recognition-candidate-rows">
   {task.candidates.map(candidate=>{
    const done=adopted.includes(candidate.id),d=review.edits[candidate.id],open=Boolean(expanded[candidate.id]),decision=review.decisions?.[candidate.id];
    return <article key={candidate.id} className={`moo-recognition-candidate${done?' is-adopted':''}`} data-candidate-id={candidate.id}>
     <div className="moo-recognition-candidate-row">
      <input type="checkbox" aria-label={`采纳 ${String(d.name)}`} checked={review.selected.includes(candidate.id)} disabled={done||disabled} onChange={event=>toggle(candidate,event.target.checked)}/>
      <span className="moo-recognition-candidate-kind">{kindName[candidate.kind]}</span>
      <div className="moo-recognition-candidate-main"><strong>{String(d.name)}</strong><small>{String(d.key)} · {summary(candidate,d)}</small></div>
      <span className="moo-recognition-evidence-count">来源依据 {candidate.evidence.length}</span>
      {done&&<span className="moo-object-tag">已采纳</span>}
      <Button size="sm" aria-label={`${open?'收起':'编辑'}候选 ${String(d.name)}`} disabled={disabled} onClick={()=>setExpanded(old=>({...old,[candidate.id]:!open}))}>{open?'收起':'编辑'}</Button>
     </div>
     {open&&<div className="moo-recognition-candidate-editor">
      <fieldset disabled={disabled||done}>
       {candidate.kind==='object'&&<label className="moo-object-field">采纳方式<NativeSelect aria-label={`采纳方式 ${String(d.name)}`} value={decision?.mode??'create'} onChange={e=>onChange({...review,pending:undefined,decisions:{...review.decisions,[candidate.id]:e.target.value==='create'?{mode:'create'}:{mode:'link-existing',targetObjectId:'',sources:initialLinkSources(task,candidate)}}})}><option value="create">新建对象</option><option value="link-existing">关联已有对象</option></NativeSelect></label>}
       {candidate.kind==='object'&&decision?.mode==='link-existing'?<RecognitionLinkFields task={task} candidate={candidate} model={model} decision={decision} onChange={value=>onChange({...review,pending:undefined,decisions:{...review.decisions,[candidate.id]:value}})}/>:<>
       <div className="moo-object-fields">{field('候选名称',d.name,value=>edit(candidate,'name',value))}{field('业务编码',d.key,value=>edit(candidate,'key',value))}</div>
       {field('业务说明',d.description,value=>edit(candidate,'description',value),true)}
       {candidate.kind==='object'&&'properties'in d&&<>
        {field('对象标识说明',d.identifier,value=>edit(candidate,'identifier',value))}
        <h4>自身属性</h4>
        {(d.properties as typeof candidate.definition.properties).map((property,index)=><fieldset key={property.id}>
         <legend>属性 {index+1}</legend>
         <div className="moo-object-fields">{field('属性名称',property.name,value=>edit(candidate,'properties',(d.properties as typeof candidate.definition.properties).map((item,position)=>position===index?{...item,name:value}:item)))}{field('属性编码',property.key,value=>edit(candidate,'properties',(d.properties as typeof candidate.definition.properties).map((item,position)=>position===index?{...item,key:value}:item)))}</div>
         <label className="moo-object-field">属性类型<NativeSelect aria-label="属性类型" value={property.type} onChange={event=>edit(candidate,'properties',(d.properties as typeof candidate.definition.properties).map((item,position)=>position===index?{...item,type:event.target.value}:item))}>{Object.entries(ontologyPropertyTypeNames).map(([key,name])=><option value={key} key={key}>{name}</option>)}</NativeSelect></label>
         {field('属性说明',property.description,value=>edit(candidate,'properties',(d.properties as typeof candidate.definition.properties).map((item,position)=>position===index?{...item,description:value}:item)),true)}
         <label className="moo-object-checkbox"><input type="checkbox" checked={property.required} onChange={event=>edit(candidate,'properties',(d.properties as typeof candidate.definition.properties).map((item,position)=>position===index?{...item,required:event.target.checked}:item))}/>必填属性</label>
        </fieldset>)}
       </>}
       {candidate.kind==='relation'&&<>
        {(['from','to'] as const).map((key,index)=><label key={key} className="moo-object-field">{index?'目标对象':'来源对象'}<NativeSelect aria-label={index?'目标对象':'来源对象'} value={String(d[key])} onChange={event=>edit(candidate,key,event.target.value)}>{!objects.some(object=>object.id===d[key])&&<option value={String(d[key])}>未找到对象</option>}{objects.filter((object,position,all)=>all.findIndex(item=>item.id===object.id)===position).map(object=><option key={String(object.id)} value={String(object.id)}>{String(object.name)}</option>)}</NativeSelect></label>)}
        {field('关系基数',d.cardinality,value=>edit(candidate,'cardinality',value))}
        {field('关系条件',d.condition,value=>edit(candidate,'condition',value))}
       </>}
       {candidate.kind==='semantic'&&<>
        {field('定义',d.definition,value=>edit(candidate,'definition',value),true)}
        {field('适用范围',d.scope,value=>edit(candidate,'scope',value))}
        {field('变更说明',d.changeNote,value=>edit(candidate,'changeNote',value))}
        <p>语义类型：{semanticName[String(d.kind)]??String(d.kind)}；特殊规则将随草稿保留，请在语义与口径中进一步核对。</p>
       </>}
       </>}
      </fieldset>
      <p className="moo-recognition-rationale"><strong>建议理由：</strong>{candidate.rationale}</p>
      <DiscoverySummary definition={d} task={task} objects={objects}/>
      {candidate.existingMatchId&&<p className="moo-object-notice">已有相似定义：{String(model.working.objects.find(object=>object.id===candidate.existingMatchId)?.name??model.working.relations.find(relation=>relation.id===candidate.existingMatchId)?.name??model.semantics.items.find(item=>item.id===candidate.existingMatchId)?.draft?.name??candidate.existingMatchId)}。建议核对或取消勾选。</p>}
      {candidate.questions.map((question,index)=><p key={index}>待确认：{question}</p>)}
      <details><summary>来源依据 ({candidate.evidence.length})</summary>{candidate.evidence.map((evidence,index)=><blockquote key={index}><strong>{task.files.find(file=>file.id===evidence.fileId)?.name??'来源不可用'} · {evidence.location.kind==='table'?`${evidence.location.sheet}，${evidence.location.rowStart}–${evidence.location.rowEnd} 行，${evidence.location.columnStart}–${evidence.location.columnEnd} 列`:`${evidence.location.blockId}，文字 ${evidence.location.start}–${evidence.location.end}`}</strong><p className="moo-recognition-quote">{evidence.quote}</p><small>{({direct:'直接摘录',statistic:'统计依据',inference:'推断依据'} as Record<string,string>)[evidence.kind]} · {evidence.explanation}</small></blockquote>)}</details>
     </div>}
    </article>;
   })}
  </div>
 </section>;
}
