import React,{useEffect,useMemo,useState} from 'react';
import type {ApplicationApp,ApplicationAppDraft,ApplicationAppSummary,ApplicationAuthoringService} from '../../contracts/application.mjs';
import type {OntologyModel,OntologyObject} from '../../contracts/ontology.ts';
import type {ActionDefinition,FlowDefinition} from '../../contracts/ontology-modeling.ts';
import {formalObjectReleases} from '../../services/object-publication';

const errorText=(e:unknown)=>e instanceof Error?e.message:'应用编排请求未完成，请重试。';
const statusText:Record<ApplicationApp['status'],string>={draft:'草稿',published:'已发布',retired:'已退役'};
const draftOf=(app:ApplicationApp):ApplicationAppDraft=>({name:app.name,description:app.description,modelId:app.modelId,modelVersion:app.modelVersion,objectId:app.objectId,objectVersion:app.objectVersion,actionId:app.actionId,flowId:app.flowId,forms:app.forms,tasks:app.tasks});

/**
 * Minimal authoring slice: a draft is editable, publishing freezes the exact
 * action/flow definition, and only a published app can be used by capabilities.
 * This panel never executes business writes.
 */
export function ApplicationAuthoringPanel({service,model,modelMeta}:{service:ApplicationAuthoringService;model:OntologyModel|null;modelMeta:{modelId:string;version:string}|null}){
 const [apps,setApps]=useState<ApplicationAppSummary[]>([]),[app,setApp]=useState<ApplicationApp|null>(null);
 const [name,setName]=useState(''),[description,setDescription]=useState(''),[optionKey,setOptionKey]=useState('');
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const options=useMemo(()=>model&&modelMeta?formalObjectReleases(model).filter(release=>!release.deleted).flatMap(release=>(release.snapshot.actions as ActionDefinition[]).flatMap(action=>(release.snapshot.flows as FlowDefinition[]).filter(flow=>flow.steps?.some(step=>step.actionId===action.id)).map(flow=>({
  key:JSON.stringify([release.objectId,release.version,action.id,flow.id]),
  draft:{modelId:modelMeta.modelId,modelVersion:modelMeta.version,objectId:release.objectId!,objectVersion:release.version,actionId:action.id,flowId:flow.id},
  label:`${release.objectName??release.objectId} v${release.version} · ${action.name} · ${flow.name}`,
  action,object:(release.snapshot.objects as OntologyObject[]).find(object=>object.id===release.objectId),
 })))):[],[model,modelMeta]);
 const selected=options.find(option=>option.key===optionKey);
 const reload=async()=>{
  setLoading(true);setError('');
  try{const page=await service.appsList({limit:20});setApps(page.items);}
  catch(e){setError(errorText(e));}
  finally{setLoading(false);}
 };
 useEffect(()=>{void reload();},[service]);
 const choose=(next:ApplicationApp)=>{setApp(next);setName(next.name);setDescription(next.description);setOptionKey(JSON.stringify([next.objectId,next.objectVersion,next.actionId,next.flowId]));setError('');};
 const reset=()=>{setApp(null);setName('');setDescription('');setOptionKey('');setError('');};
 const draft=():ApplicationAppDraft|null=>{
  if(!selected)return null;
  const assigned=(selected.action.execution?.assignments??[]).map(assignment=>assignment.propertyId);
  const platform=(selected.object?.properties??[]).filter(property=>property.origin==='platform'&&property.type!=='reference').map(property=>property.id);
  const propertyIds=[...new Set([...assigned,...platform])].slice(0,20);
  if(!propertyIds.length)return null;
  const formId='form-1';
  return {...selected.draft,name:name.trim(),description:description.trim(),
   forms:[{id:formId,name:'业务表单',fields:propertyIds.map(propertyId=>({propertyId,label:selected.object?.properties?.find(property=>property.id===propertyId)?.name??propertyId,required:true}))}],
   tasks:[{id:'task-1',name:'执行任务',formId}]};
 };
 const run=async(work:()=>Promise<ApplicationApp>)=>{
  setBusy(true);setError('');
  try{const next=await work();choose(next);await reload();}
  catch(e){setError(errorText(e));}
  finally{setBusy(false);}
 };
 const save=()=>{const value=draft();if(!value)return;const input=app?{id:app.id,revision:app.revision,app:value}:{app:value};void run(async()=>{const result=await service.appSave(input);return result.app;});};
 const publish=()=>{if(app)void run(async()=>{const result=await service.appPublish(app.id,{revision:app.revision});return result.app;});};
 const retire=()=>{if(app)void run(async()=>{const result=await service.appRetire(app.id,{revision:app.revision});return result.app;});};
 const editable=!app||app.status==='draft';
 return <section className="moo-app-authoring" data-testid="application-authoring">
  <h2>应用编排</h2>
  <p>先保存草稿，再发布。发布时会按当前内核版本校验对象、动作、线性流程与表单属性；只有已发布应用可被业务提案引用。</p>
  <div className="moo-app-authoring-layout">
   <aside>
    <h3>应用列表</h3>
    {loading&&<p role="status">读取应用列表…</p>}
    {!loading&&!apps.length&&<p>暂无应用。右侧可新建草稿。</p>}
    {apps.map(item=><button type="button" className="moo-app-list-item" key={item.id} data-testid="application-authoring-list-item" aria-pressed={app?.id===item.id} onClick={()=>void service.appGet(item.id).then(result=>choose(result.app)).catch(e=>setError(errorText(e)))}>
     <strong>{item.name}</strong><span>{statusText[item.status]} · 修订 {item.revision}</span><span>{item.objectId} v{item.objectVersion} · {item.actionId}</span><small>{item.id}</small>
    </button>)}
    <div className="moo-app-actions"><button type="button" onClick={reset}>新建应用草稿</button><button type="button" disabled={loading} onClick={()=>void reload()}>刷新应用列表</button></div>
   </aside>
   <div>
    <h3>{app?`编辑 ${app.name}`:'新建应用草稿'}</h3>
    {app&&<p data-testid="application-authoring-status">{statusText[app.status]} · 修订 {app.revision}{app.publishedAt&&` · 发布于 ${new Date(app.publishedAt).toLocaleString('zh-CN')}`}</p>}
    <label>应用名称<input data-testid="application-authoring-name" value={name} maxLength={120} disabled={!editable||busy} onChange={e=>setName(e.target.value)}/></label>
    <label>说明<textarea value={description} maxLength={1000} disabled={!editable||busy} onChange={e=>setDescription(e.target.value)}/></label>
    <label>正式对象版本 / 动作 / 流程<select aria-label="应用绑定的正式动作" data-testid="application-authoring-option" value={optionKey} disabled={!editable||busy} onChange={e=>setOptionKey(e.target.value)}>
     <option value="">选择已发布的线性动作与流程…</option>{options.map(option=><option key={option.key} value={option.key}>{option.label}</option>)}
    </select></label>
    {!options.length&&model&&<p>当前正式模型中没有可用于应用编排的线性动作。</p>}
    {app&&<dl><dt>正式版本</dt><dd>{app.objectId} v{app.objectVersion}</dd><dt>动作 / 流程</dt><dd>{app.actionId} / {app.flowId}</dd><dt>表单 / 任务</dt><dd>{app.forms.length} / {app.tasks.length}</dd><dt>发布指纹</dt><dd>{app.publishedDefinition??'尚未发布'}</dd></dl>}
    {error&&<p role="alert">{error}</p>}
    <div className="moo-app-actions">
     <button type="button" data-testid="application-authoring-save" disabled={busy||!editable||!name.trim()||!selected} onClick={save}>保存草稿</button>
     <button type="button" data-testid="application-authoring-publish" disabled={busy||!app||app.status!=='draft'} onClick={publish}>发布应用</button>
     <button type="button" data-testid="application-authoring-retire" disabled={busy||!app||app.status!=='published'} onClick={retire}>退役应用</button>
    </div>
   </div>
  </div>
 </section>;
}
