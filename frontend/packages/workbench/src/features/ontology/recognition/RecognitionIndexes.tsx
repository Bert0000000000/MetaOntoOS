import React,{useState} from 'react';
import {NativeSelect} from '../../../ui/NativeSelect';
import {useWorkbenchUI} from '../../../ui/WorkbenchUI';
import type {OntologyModel} from '../../../contracts/ontology.ts';
import type {RecognitionIndexSuggestion,RecognitionService,RecognitionTask} from '../../../contracts/recognition.ts';

type Choice={fromBindingId:string;toBindingId:string;fromField:string;toField:string};
const statusName:Record<string,string>={ready:'已建立',partial:'部分匹配',failed:'未匹配'};

export function RecognitionIndexes({task,model,service,disabled=false,onTask}:{
 task:RecognitionTask;model:OntologyModel;service:Pick<RecognitionService,'buildIndex'|'suggestIndex'>;disabled?:boolean;onTask:(task:RecognitionTask)=>void;
}){
 const {Button}=useWorkbenchUI(),[choices,setChoices]=useState<Record<string,Choice>>({}),[suggestions,setSuggestions]=useState<Record<string,RecognitionIndexSuggestion[]>>({}),[busy,setBusy]=useState(''),[error,setError]=useState('');
 const adopted=new Set(task.workflow?.adoptedCandidateIds??[]);
 const bindings=((Array.isArray(model.working.bindings)?model.working.bindings:[]) as Record<string,any>[]).filter(binding=>typeof binding.assetRef?.dataSetId==='string');
 const relations=task.candidates.filter(candidate=>candidate.kind==='relation'&&adopted.has(candidate.id)).map(candidate=>model.working.relations.find((relation:any)=>relation.id===candidate.definition.id) as Record<string,any>|undefined).filter(Boolean) as Record<string,any>[];
 const fields=(binding:Record<string,any>|undefined)=>{
  if(!binding)return [];
  const file=task.files.find(file=>file.dataSetId===binding.assetRef?.dataSetId);
  const table=file?.tables.find(table=>table.sheet===binding.sourceEntity);
  const values=[...(table?.columns.map(column=>column.name)??[]),...(Array.isArray(binding.mappings)?binding.mappings.map((mapping:any)=>mapping.sourceField):[]),binding.sourceKey].filter((value,index,all)=>typeof value==='string'&&value&&all.indexOf(value)===index);
  return values as string[];
 };
 const defaults=(relation:Record<string,any>):Choice=>{
  const from=bindings.find(binding=>binding.objectId===relation.from),to=bindings.find(binding=>binding.objectId===relation.to);
  return {fromBindingId:from?.id??'',toBindingId:to?.id??'',fromField:from?.sourceKey??fields(from)[0]??'',toField:to?.sourceKey??fields(to)[0]??''};
 };
 const choice=(relation:Record<string,any>)=>choices[String(relation.id)]??defaults(relation);
 const change=(relation:Record<string,any>,patch:Partial<Choice>)=>setChoices(old=>({...old,[String(relation.id)]:{...choice(relation),...patch}}));
 const chooseBinding=(relation:Record<string,any>,side:'from'|'to',id:string)=>{
  const binding=bindings.find(binding=>binding.id===id),available=fields(binding);
  const field=binding?.sourceKey??available[0]??'';
  change(relation,side==='from'?{fromBindingId:id,fromField:field}:{toBindingId:id,toField:field});
 };
 async function build(relation:Record<string,any>){
  const value=choice(relation);if(!value.fromBindingId||!value.toBindingId||!value.fromField||!value.toField)return;
  setBusy(String(relation.id));setError('');
  try{onTask(await service.buildIndex(task.id,{revision:task.revision,relationId:String(relation.id),...value,normalize:'trim'}));}
  catch(cause){setError(cause instanceof Error?cause.message:'索引关联未建立，请重试。');}
  finally{setBusy('');}
 }
 async function suggest(relation:Record<string,any>){
  const value=choice(relation);if(!value.fromBindingId||!value.toBindingId)return;
  setBusy('suggest-'+String(relation.id));setError('');
  try{const result=await service.suggestIndex(task.id,{revision:task.revision,relationId:String(relation.id),fromBindingId:value.fromBindingId,toBindingId:value.toBindingId});setSuggestions(old=>({...old,[String(relation.id)]:result}));}
  catch(cause){setError(cause instanceof Error?cause.message:'连接字段识别未完成，请重试。');}
  finally{setBusy('');}
 }
 return <section className="moo-object-card" aria-label="实例索引关联">
  <h2>实例索引关联</h2>
  <p>关系采纳后，从两端平台文件绑定选择连接字段。建立后会生成对象实例索引和关系链接索引，供后续实例推理按实例键查询。</p>
  {error&&<p className="moo-object-error" role="alert">{error}</p>}
  {relations.length===0&&<p className="moo-object-muted">本次没有采纳关系候选；采纳关系并入库后，可在这里建立索引关联。</p>}
  {relations.map(relation=>{
   const fromObject=model.working.objects.find((object:any)=>object.id===relation.from),toObject=model.working.objects.find((object:any)=>object.id===relation.to);
   const fromBindings=bindings.filter(binding=>binding.objectId===relation.from),toBindings=bindings.filter(binding=>binding.objectId===relation.to),value=choice(relation);
   const fromFields=fields(bindings.find(binding=>binding.id===value.fromBindingId)),toFields=fields(bindings.find(binding=>binding.id===value.toBindingId));
   const latest=task.indexes?.filter(build=>build.relationId===relation.id&&build.binding.fromBindingId===value.fromBindingId&&build.binding.toBindingId===value.toBindingId).at(-1);
   return <article key={String(relation.id)} data-relation-id={String(relation.id)}>
    <h3>{String(relation.name??relation.key??relation.id)} · {String(fromObject?.name??relation.from)} → {String(toObject?.name??relation.to)}</h3>
    {!fromBindings.length||!toBindings.length?<p className="moo-object-error">关系端点缺少平台文件绑定，无法建立索引关联。请先确认对象已从文件入库。</p>:<>
     <div className="moo-object-fields">
      <label className="moo-object-field">来源绑定<NativeSelect aria-label="来源绑定" value={value.fromBindingId} disabled={disabled||Boolean(busy)} onChange={event=>chooseBinding(relation,'from',event.target.value)}>{fromBindings.map(binding=><option key={binding.id} value={binding.id}>{String(binding.name??binding.sourceEntity)}</option>)}</NativeSelect></label>
      <label className="moo-object-field">来源连接字段<NativeSelect aria-label="来源连接字段" value={value.fromField} disabled={disabled||Boolean(busy)} onChange={event=>change(relation,{fromField:event.target.value})}>{fromFields.map(field=><option key={field} value={field}>{field}</option>)}</NativeSelect></label>
      <label className="moo-object-field">目标绑定<NativeSelect aria-label="目标绑定" value={value.toBindingId} disabled={disabled||Boolean(busy)} onChange={event=>chooseBinding(relation,'to',event.target.value)}>{toBindings.map(binding=><option key={binding.id} value={binding.id}>{String(binding.name??binding.sourceEntity)}</option>)}</NativeSelect></label>
      <label className="moo-object-field">目标连接字段<NativeSelect aria-label="目标连接字段" value={value.toField} disabled={disabled||Boolean(busy)} onChange={event=>change(relation,{toField:event.target.value})}>{toFields.map(field=><option key={field} value={field}>{field}</option>)}</NativeSelect></label>
     </div>
     <div className="moo-object-actions"><Button disabled={disabled||Boolean(busy)||!fromFields.length||!toFields.length} onClick={()=>{void suggest(relation);}}>{busy==='suggest-'+String(relation.id)?'正在识别连接字段…':'识别连接字段'}</Button><Button disabled={disabled||Boolean(busy)||!fromFields.includes(value.fromField)||!toFields.includes(value.toField)} onClick={()=>{void build(relation);}}>{busy===String(relation.id)?'正在建立索引…':latest?.status==='ready'?'重新建立索引':'建立索引关联'}</Button></div>
     {(suggestions[String(relation.id)]?.length??0)>0&&<div className="moo-object-notice"><p>全量行计算的连接字段候选，点击采用：</p>{suggestions[String(relation.id)]!.map(suggestion=><Button key={suggestion.fromField+'\0'+suggestion.toField} disabled={disabled||Boolean(busy)} onClick={()=>change(relation,{fromField:suggestion.fromField,toField:suggestion.toField})}><span>{suggestion.fromField} → {suggestion.toField} · 匹配 {suggestion.matched} · 覆盖 {(suggestion.coverage*100).toFixed(1)}%{suggestion.duplicateToKeys?' · 目标重复 '+suggestion.duplicateToKeys:''}</span></Button>)}</div>}
     {latest&&<div className="moo-object-notice"><p>最近一次：{statusName[latest.status]??latest.status} · 第 {latest.generation} 代 · 匹配 {latest.counts.matched} 条 · 覆盖率 {(latest.counts.coverage*100).toFixed(1)}%</p><p>来源行 {latest.counts.fromRows} · 目标行 {latest.counts.toRows} · 孤儿 {latest.counts.orphansFrom+latest.counts.orphansTo} · 重复目标键 {latest.counts.duplicateToKeys} · 歧义 {latest.counts.ambiguous} · 空键 {latest.counts.nullKeys}</p>{latest.error&&<p className="moo-object-error">{latest.error.message}</p>}</div>}
    </>}
   </article>;
  })}
 </section>;
}
