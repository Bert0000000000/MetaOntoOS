import React,{useEffect,useRef,useState} from 'react';
import {Field,useWorkbenchUI} from '../../ui/WorkbenchUI';
import type {AiCreateInput,AiSaveInput,AiMethodResource,AiService} from '../../contracts/ai.ts';
import {AiServiceError} from '../../services/http-ai-service.ts';
import {newMethodEdit,methodEditFromResource,methodEditInput,isMethodDirty,type MethodEdit} from './editor-model.ts';
import {methodEditStore,type RetainedMethodEdit} from './edit-session.ts';
export function MethodEditor({resource,service,retained,onSaved,onClose,onDirty,onEdit}:{resource:AiMethodResource|null;service:AiService;retained?:RetainedMethodEdit|null;onSaved:(value:AiMethodResource)=>void;onClose:()=>void;onDirty:(dirty:boolean)=>void;onEdit:(edit:MethodEdit,dirty:boolean,committed:AiMethodResource|null,conflicted:boolean)=>void}){
 const {Button,Input}=useWorkbenchUI(),[initial]=useState(()=>resource?methodEditFromResource(resource):newMethodEdit()),[edit,setEdit]=useState(()=>retained?.edit??initial),[error,setError]=useState(retained?.error??''),[busy,setBusy]=useState(Boolean(retained?.pending||retained?.committed)),[latest,setLatest]=useState<AiMethodResource|null>(null),[committed,setCommitted]=useState<AiMethodResource|null>(retained?.committed??null),[conflicted,setConflicted]=useState(retained?.conflicted??false);
 const active=useRef(true),first=useRef<HTMLDivElement>(null),dirty=isMethodDirty(edit,initial);
 useEffect(()=>{active.current=true;first.current?.querySelector('input')?.focus();return ()=>{active.current=false;};},[]);
 useEffect(()=>{onDirty(dirty);return ()=>onDirty(false);},[dirty,onDirty]);
 useEffect(()=>{onEdit(edit,dirty,committed,conflicted);},[edit,dirty,committed,conflicted,onEdit]);
 useEffect(()=>{const session=methodEditStore.get(service);if(session?.pending||session?.committed)void submit();},[]);
 useEffect(()=>{if(!dirty)return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return ()=>window.removeEventListener('beforeunload',warn);},[dirty]);
 const set=<K extends keyof MethodEdit>(key:K,value:MethodEdit[K])=>setEdit(old=>({...old,[key]:value}));
 async function submit(){setError('');setBusy(true);try{
  methodEditStore.set(service,{resource,edit,committed,conflicted});
  const saved=await methodEditStore.write(service,()=>{const input=methodEditInput(edit);return resource?service.save(resource.id,input as AiSaveInput):service.create(input as AiCreateInput);});
  if(!active.current)return;setCommitted(saved);
  const readback=await service.get(saved.id);if(active.current)onSaved(readback);
 }catch(e){if(active.current){setError(e instanceof Error?e.message:'保存失败，输入仍保留。');setConflicted(e instanceof AiServiceError&&e.status===409);}}finally{if(active.current)setBusy(false);}}
 async function compare(){setBusy(true);try{const value=await service.get(resource!.id);if(active.current)setLatest(value);}catch(e){if(active.current)setError(e instanceof Error?e.message:'读取失败。');}finally{if(active.current)setBusy(false);}}
 const entries=(key:'situations'|'assumptions',label:string)=><fieldset><legend>{label}（1–50条）</legend>{edit[key].map((value,index)=><div className="moo-ai-entry" key={index}><Field label={`${label} ${index+1}`}><textarea rows={2} maxLength={2000} required value={value} onChange={e=>set(key,edit[key].map((v,i)=>i===index?e.target.value:v))}/></Field><Button type="button" size="sm" disabled={edit[key].length<=1} onClick={()=>set(key,edit[key].filter((_,i)=>i!==index))} aria-label={`移除${label} ${index+1}`}>移除</Button></div>)}<Button type="button" size="sm" disabled={edit[key].length>=50} onClick={()=>set(key,[...edit[key],''])}>添加{label}</Button></fieldset>;
 return <div ref={first} className="moo-ai-editor"><h2>{resource?'编辑方法草稿':'新建方法'}</h2><p>保存草稿供后续继续完善。方法步骤、发布和试运行尚未开放。</p><form onSubmit={e=>{e.preventDefault();void submit();}}><fieldset disabled={busy||Boolean(committed)} className="moo-ai-fields"><Field label="方法标识" hint="创建后不可修改"><Input required maxLength={80} readOnly={Boolean(resource)} value={edit.key} onChange={e=>set('key',e.target.value)}/></Field><Field label="方法名称"><Input required maxLength={100} value={edit.name} onChange={e=>set('name',e.target.value)}/></Field><Field label="描述"><textarea rows={3} maxLength={4000} value={edit.description} onChange={e=>set('description',e.target.value)}/></Field><Field label="方法目标"><textarea rows={4} maxLength={2000} required value={edit.goal} onChange={e=>set('goal',e.target.value)}/></Field>{entries('situations','适用情形')}{entries('assumptions','假设')}</fieldset>
 {error&&<p role="alert" className="moo-ai-error">{error}</p>}{committed&&<p role="status">已提交草稿，正在核对服务端读回。读取失败时可重试，当前输入保留。</p>}
 {conflicted&&resource&&<div className="moo-ai-conflict"><p>当前输入仍保留。先读取最新内容进行比较，再决定是否使用当前输入保存。</p><Button type="button" disabled={busy} onClick={()=>void compare()}>读取最新方法用于比较</Button>{latest&&<><pre>{JSON.stringify({name:latest.name,...latest.draft},null,2)}</pre><Button type="button" disabled={busy} onClick={()=>{set('revision',latest.revision);setLatest(null);setConflicted(false);setError('已采用最新修订号，当前输入仍保留，请核对后保存。');}}>保留输入并采用最新修订号</Button></>}</div>}
 <div className="moo-ai-actions"><Button type="button" disabled={busy} onClick={onClose}>取消编辑</Button><Button type="submit" variant="primary" disabled={busy}>{busy?'正在保存并读回…':committed?'重试读取已保存草稿':'保存草稿'}</Button></div></form></div>;
}
