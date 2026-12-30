import React,{useEffect,useMemo,useState} from 'react';
import type {ApplicationApp,ApplicationAppDraft,ApplicationAppSummary,ApplicationAuthoringService,ApplicationBuilder,ApplicationBuilderAction,ApplicationBuilderBinding,ApplicationBuilderBlock,ApplicationBuilderEvent,ApplicationBuilderFormBlock,ApplicationBuilderNoticeBlock,ApplicationBuilderPage,ApplicationBuilderTableBlock,ApplicationBuilderTheme,ApplicationBuilderTrigger,ApplicationForm,ApplicationRuntimeService,ApplicationService} from '../../contracts/application.mjs';
import type {OntologyModel,OntologyObject} from '../../contracts/ontology.ts';
import type {ActionDefinition,FlowDefinition} from '../../contracts/ontology-modeling.ts';
import type {ObjectQueryService} from '../../services/http-object-query-service';
import {formalObjectReleases} from '../../services/object-publication';
import {ApplicationPreview} from './ApplicationPreview';
import {ApplicationRuntime} from './ApplicationRuntime';
import {BUILDER_THEMES,BUILDER_TRIGGERS,allowedEffects,appendBindingToBuilder,bindingReadinessIssues,builderPropertyIds,defaultBuilder,effectLabel,formParameterWarnings,nextLocalId,parameterNameForProperty,platformProperties,triggerLabel,upgradeToMultiBuilder} from './application-builder';

type AuthoringService=ApplicationService&ApplicationAuthoringService&ApplicationRuntimeService;
type EditorTab='pages'|'actions'|'events';
const CONTRACT_CODES=['INVALID_APPLICATION_CONTRACT','INVALID_APPLICATION_APP_DRAFT','APPLICATION_APP_BUILDER_INVALID','APPLICATION_APP_FORM_INVALID'];
const codeOf=(e:Error)=>{const code=(e as unknown as {code?:unknown}).code;return typeof code==='string'?code:'';};
const friendlyContractMessage='应用定义未通过校验：请确认每个动作绑定至少有一个页面和一个动作入口，页面、说明块和按钮标题不为空，每个动作表单包含正式入参，数据表列与绑定表单一致。';
export const authoringErrorText=(e:unknown)=>{
 if(!(e instanceof Error))return '应用编排请求未完成，请重试。';
 const code=codeOf(e);
 if(code==='APPLICATION_APP_FORM_INVALID'||e.message==='APPLICATION_APP_FORM_INVALID')return '应用表单未通过校验：请检查每个动作绑定的表单字段、名称与必填映射。';
 if(CONTRACT_CODES.includes(code)||CONTRACT_CODES.includes(e.message))return friendlyContractMessage;
 return e.message;
};
const statusText:Record<ApplicationApp['status'],string>={draft:'草稿',published:'已发布',retired:'已退役'};
const draftOf=(app:ApplicationApp):ApplicationAppDraft=>({name:app.name,description:app.description,modelId:app.modelId,modelVersion:app.modelVersion,objectId:app.objectId,objectVersion:app.objectVersion,actionId:app.actionId,flowId:app.flowId,forms:app.forms,tasks:app.tasks,...(app.builder?{builder:app.builder}:{})});
const blockTypeLabel:Record<ApplicationBuilderBlock['type'],string>={notice:'说明',table:'数据表',form:'动作表单'};

/**
 * 应用工坊：自建应用草稿、发布、运行台与版本冻结。
 * 页面与事件只组织表现和导航；业务写入始终走应用服务提案、人工确认与执行回执。
 */
export function ApplicationAuthoringPanel({service,model,modelMeta,query,onOpenProposal,initialAppId,onBack,onOpenRuntime}:{service:AuthoringService;model:OntologyModel|null;modelMeta:{modelId:string;version:string}|null;query:ObjectQueryService;onOpenProposal?:(proposalId:string)=>void;initialAppId?:string|null;onBack?:()=>void;onOpenRuntime?:(app:ApplicationApp,builder:ApplicationBuilder)=>void}){
 const embedded=onBack!==undefined;
 const [apps,setApps]=useState<ApplicationAppSummary[]>([]),[app,setApp]=useState<ApplicationApp|null>(null);
 const [name,setName]=useState(''),[description,setDescription]=useState(''),[optionKey,setOptionKey]=useState('');
 const [bindingOptionKey,setBindingOptionKey]=useState('');
 const [forms,setForms]=useState<ApplicationForm[]>([]),[builder,setBuilder]=useState<ApplicationBuilder|null>(null);
 const [editorTab,setEditorTab]=useState<EditorTab>('pages'),[selectedPageId,setSelectedPageId]=useState('');
 const [busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const [running,setRunning]=useState<{app:ApplicationApp;builder:ApplicationBuilder}|null>(null);
 const options=useMemo(()=>model&&modelMeta?formalObjectReleases(model).filter(release=>!release.deleted).flatMap(release=>(release.snapshot.actions as ActionDefinition[]).flatMap(action=>(release.snapshot.flows as FlowDefinition[]).filter(flow=>flow.steps?.some(step=>step.actionId===action.id)).map(flow=>({
  key:JSON.stringify([release.objectId,release.version,action.id,flow.id]),
  draft:{modelId:modelMeta.modelId,modelVersion:modelMeta.version,objectId:release.objectId!,objectVersion:release.version,actionId:action.id,flowId:flow.id},
  label:`${release.objectName??release.objectId} v${release.version} · ${action.name} · ${flow.name}`,
  action,object:(release.snapshot.objects as OntologyObject[]).find(object=>object.id===release.objectId),
 })))):[],[model,modelMeta]);
 const selected=options.find(option=>option.key===optionKey);
 const action=selected?.action;
 const primaryBindingId=builder?.version===2?builder.bindings[0]?.id??'':'binding-1';
 const activePage=builder?.pages.find(page=>page.id===selectedPageId)??builder?.pages[0];
 const activePageId=activePage?.id??'';
 const activeBindingId=activePage?.bindingId??primaryBindingId;
 const bindings:ApplicationBuilderBinding[]=builder?.version===2?builder.bindings:selected?[{id:'binding-1',objectId:selected.draft.objectId,objectVersion:selected.draft.objectVersion,actionId:selected.draft.actionId,flowId:selected.draft.flowId}]:[];
 function optionForBinding(bindingId?:string){
  if(!bindingId||builder?.version!==2)return selected;
  const binding=builder.bindings.find(item=>item.id===bindingId);
  if(!binding)return undefined;
  return options.find(option=>option.draft.objectId===binding.objectId&&option.draft.objectVersion===binding.objectVersion&&option.draft.actionId===binding.actionId&&option.draft.flowId===binding.flowId);
 }
 const activeOption=optionForBinding(activeBindingId);
 const activeAction=activeOption?.action;
 const activeObject=activeOption?.object;
 const activeForms=forms.filter(form=>builder?.version!==2||form.bindingId===activeBindingId);
 const bindingLabel=(bindingId?:string)=>{const binding=bindingId?bindings.find(item=>item.id===bindingId):undefined;const option=binding?options.find(item=>item.draft.objectId===binding.objectId&&item.draft.objectVersion===binding.objectVersion&&item.draft.actionId===binding.actionId&&item.draft.flowId===binding.flowId):selected;return option?`${option.object?.name??binding?.objectId??option.draft.objectId} · ${option.action.name}`:binding?`${binding.objectId} · ${binding.actionId}`:'正式动作绑定';};
 const bindingUsed=(bindingId:string)=>forms.some(form=>form.bindingId===bindingId)||!!builder?.pages.some(page=>page.bindingId===bindingId)||!!builder?.actions.some(entry=>forms.find(form=>form.id===entry.formId)?.bindingId===bindingId);
 const editable=!app||app.status==='draft';
 const builderEditable=editable&&!!builder&&!!selected&&!busy;
 const activeTheme=builder?.theme??'graphite';
 const derivedTasks=useMemo(()=>builder?.actions.map((entry,index)=>({id:`task-${index+1}`,name:`执行任务 ${index+1}`,formId:entry.formId}))??[],[builder]);

 async function reload(){
  setLoading(true);setError('');
  try{const page=await service.appsList({limit:20});setApps(page.items);}
  catch(e){setError(authoringErrorText(e));}
  finally{setLoading(false);}
 }
 useEffect(()=>{
  if(embedded){if(initialAppId)void loadApp(initialAppId);else reset();}
  else void reload();
 },[service,embedded,initialAppId]);
 function adopt(next:ApplicationApp){
  const primary=next.builder?.version===2?next.builder.bindings[0]:undefined;
  const selection=primary?{objectId:primary.objectId,objectVersion:primary.objectVersion,actionId:primary.actionId,flowId:primary.flowId}:{objectId:next.objectId,objectVersion:next.objectVersion,actionId:next.actionId,flowId:next.flowId};
  const optionKeyFor=JSON.stringify([selection.objectId,selection.objectVersion,selection.actionId,selection.flowId]);
  setApp(next);setName(next.name);setDescription(next.description);setOptionKey(optionKeyFor);setError('');setRunning(null);setBindingOptionKey('');
  const option=options.find(item=>item.key===optionKeyFor);
  if(next.builder){setForms(next.forms);setBuilder(next.builder);setSelectedPageId(next.builder.pages[0]?.id??'');}
  else if(option){
   const generated=defaultBuilder(option.object,option.action,next.name,next.description);
   if(generated){setForms(generated.forms);setBuilder(generated.builder);setSelectedPageId(generated.builder.pages[0]?.id??'');}
   else{setForms(next.forms);setBuilder(null);}
  }else{setForms(next.forms);setBuilder(null);}
 }
 function choose(next:ApplicationApp){adopt(next);setEditorTab('pages');}
 // Legacy apps without a persisted builder receive a deterministic draft builder once the model is readable.
 useEffect(()=>{if(app&&!app.builder&&!builder&&selected){const generated=defaultBuilder(selected.object,selected.action,name,description);if(generated){setForms(generated.forms);setBuilder(generated.builder);setSelectedPageId(generated.builder.pages[0]?.id??'');}}},[app?.id,selected?.key]);
 function reset(){setApp(null);setName('');setDescription('');setOptionKey('');setBindingOptionKey('');setForms([]);setBuilder(null);setSelectedPageId('');setError('');setRunning(null);setEditorTab('pages');}
 function changeOption(key:string){
  setOptionKey(key);setError('');setBindingOptionKey('');
  const option=options.find(item=>item.key===key);
  if(option){if(!name.trim())setName(`${option.action.name}应用`.slice(0,120));const generated=defaultBuilder(option.object,option.action,name,description);if(generated){setForms(generated.forms);setBuilder(generated.builder);setSelectedPageId(generated.builder.pages[0]?.id??'');setEditorTab('pages');return;}}
  setForms([]);setBuilder(null);setSelectedPageId('');
 }
 async function loadApp(id:string){setBusy(true);setError('');try{const result=await service.appGet(id);choose(result.app);}catch(e){setError(authoringErrorText(e));}finally{setBusy(false);}}
 const draft=():ApplicationAppDraft|null=>{if(!builder||!selected)return null;return {...selected.draft,name:name.trim(),description:description.trim(),forms,tasks:derivedTasks,builder:structuredClone(builder)};};
 async function run(work:()=>Promise<ApplicationApp>){
  setBusy(true);setError('');
  try{const next=await work();choose(next);await reload();}
  catch(e){setError(authoringErrorText(e));}
  finally{setBusy(false);}
 }
 const save=()=>{const value=draft();if(!value)return;const input=app?{id:app.id,revision:app.revision,app:value}:{app:value};void run(async()=>{const result=await service.appSave(input);return result.app;});};
 const publish=()=>{
  if(!app||!builder||!selected)return;
  const gap=bindingReadinessIssues(builder,forms)[0];
  if(gap){setError(`发布前需补齐页面与动作入口：绑定「${bindingLabel(gap.bindingId==='primary'?undefined:gap.bindingId)}」至少需要${gap.missing==='pages'?'一个页面':'一个动作入口'}。`);setEditorTab(gap.missing==='pages'?'pages':'actions');return;}
  const issue=builder.actions.map(entry=>{const form=forms.find(item=>item.id===entry.formId);const bindingOption=optionForBinding(form?.bindingId);if(!bindingOption?.action)return `「${entry.label||'未命名入口'}」引用了当前正式模型不可用的动作绑定`;const warnings=formParameterWarnings(form,bindingOption.action);return warnings.length?`「${entry.label||'未命名入口'}」的${form?.name??'表单'}：${warnings.join('；')}`:'';}).find(Boolean);
  if(issue){setError(`发布前需补齐正式入参：${issue}。请到「动作与表单」检查必填映射。`);setEditorTab('actions');return;}
  void run(async()=>{const result=await service.appPublish(app.id,{revision:app.revision});return result.app;});
 };
 const retire=()=>{if(app)void run(async()=>{const result=await service.appRetire(app.id,{revision:app.revision});return result.app;});};
 const clone=()=>{const value=draft();if(!value||app?.status==='draft')return;value.name=`${name.trim().slice(0,114)} · 副本`.slice(0,120);void run(async()=>{const result=await service.appSave({app:value});return result.app;});};
 const openRuntime=()=>{if(app?.status==='published'&&builder){const snapshot={...app,forms,builder:structuredClone(builder)};if(onOpenRuntime)onOpenRuntime(snapshot,structuredClone(builder));else setRunning({app:snapshot,builder:structuredClone(builder)});}};

 if(running)return <ApplicationRuntime app={running.app} builder={running.builder} model={model} service={service} query={query} onBack={()=>setRunning(null)} onOpenProposal={onOpenProposal}/>;

 const patchBuilder=(change:(current:ApplicationBuilder)=>ApplicationBuilder)=>setBuilder(current=>current?change(current):current);
 const patchActivePage=(change:(current:ApplicationBuilderPage)=>ApplicationBuilderPage)=>patchBuilder(current=>({...current,pages:current.pages.map(page=>page.id===activePageId?change(page):page)}));
 const mapBlock=(id:string,change:(block:ApplicationBuilderBlock)=>ApplicationBuilderBlock)=>patchActivePage(page=>({...page,blocks:page.blocks.map(block=>block.id===id?change(block):block)}));
 function addPage(){if(!builder||builder.pages.length>=6)return;const id=nextLocalId('page',builder.pages.map(page=>page.id));const bindingId=builder.version===2?activeBindingId:undefined;const next:ApplicationBuilderPage={id,title:`新页面 ${builder.pages.length+1}`,...(bindingId?{bindingId}:{}),blocks:[{id:'block-1',type:'notice',title:'页面说明',body:'说明这个页面的用途与操作顺序。'}]};patchBuilder(current=>({...current,pages:[...current.pages,next]}));setSelectedPageId(id);}
 function removePage(){if(!builder||!activePage||builder.pages.length<=1)return;const pages=builder.pages.filter(page=>page.id!==activePage.id);patchBuilder(current=>({...current,pages}));setSelectedPageId(pages[0].id);}
 function moveBlock(index:number,delta:-1|1){if(!activePage)return;const target=index+delta;if(target<0||target>=activePage.blocks.length)return;patchActivePage(page=>{const blocks=[...page.blocks];[blocks[index],blocks[target]]=[blocks[target],blocks[index]];return {...page,blocks};});}
 function addBlock(type:ApplicationBuilderBlock['type']){if(!builder||!activePage||activePage.blocks.length>=12)return;const ids=activePage.blocks.map(block=>block.id),id=nextLocalId('block',ids);let block:ApplicationBuilderBlock|null=null;
  if(type==='notice')block={id,type:'notice',title:'新的说明',body:'在此填写面向使用者的说明。'};
  else if(type==='form'){const form=activeForms[0]??forms[0];if(!form)return;block={id,type:'form',title:'动作入口',formId:form.id};}
  else{const columns=builderPropertyIds(activeObject,activeAction);if(!columns.length)return;const currentSize=builder.pages.flatMap(page=>page.blocks).find(item=>item.type==='table')?.pageSize??10;block={id,type:'table',title:'业务明细',columns:columns.slice(0,3),pageSize:currentSize};}
  patchActivePage(page=>({...page,blocks:[...page.blocks,block]}));
 }
 const updateAction=(id:string,change:(action:ApplicationBuilderAction)=>ApplicationBuilderAction)=>patchBuilder(current=>({...current,actions:current.actions.map(action=>action.id===id?change(action):action)}));
 const addAction=()=>{if(!builder||builder.actions.length>=8)return;const complete=activeForms.find(form=>{const option=optionForBinding(form.bindingId);return !!option?.action&&formParameterWarnings(form,option.action).length===0;})??forms.find(form=>{const option=optionForBinding(form.bindingId);return !!option?.action&&formParameterWarnings(form,option.action).length===0;});if(!complete)return;patchBuilder(current=>({...current,actions:[...current.actions,{id:nextLocalId('action',current.actions.map(action=>action.id)),label:'新动作入口',description:'提交后形成待确认提案。',formId:complete.id,emphasis:'secondary'}]}));};
 const removeAction=(id:string)=>{if(!builder||builder.actions.length<=1)return;patchBuilder(current=>({...current,actions:current.actions.filter(action=>action.id!==id)}));};
 const updateForm=(id:string,change:(form:ApplicationForm)=>ApplicationForm)=>setForms(current=>current.map(form=>form.id===id?change(form):form));
 const addForm=()=>{if(!builder||forms.length>=10)return;const bindingId=builder.version===2?activeBindingId:undefined;const option=optionForBinding(bindingId);const platform=platformProperties(option?.object);if(!platform.length)return;const id=nextLocalId('form',forms.map(form=>form.id));const required=platform.filter(prop=>parameterNameForProperty(prop.id,option?.action)!==undefined);const initial=required.length?required:[platform[0]];setForms(current=>[...current,{id,...(bindingId?{bindingId}:{}),name:`新表单 ${current.length+1}`,fields:initial.map(prop=>({propertyId:prop.id,label:prop.name.slice(0,80),required:parameterNameForProperty(prop.id,option?.action)!==undefined}))}]);};
 const formInUse=(id:string)=>!!builder&&(builder.actions.some(action=>action.formId===id)||builder.pages.some(page=>page.blocks.some(block=>block.type==='form'&&block.formId===id)));
 const removeForm=(id:string)=>{if(forms.length<=1||formInUse(id))return;setForms(current=>current.filter(form=>form.id!==id));};
 function addBinding(){if(!builder||!selected||!bindingOptionKey||builder.pages.length>=6)return;const option=options.find(item=>item.key===bindingOptionKey);if(!option)return;const generated=defaultBuilder(option.object,option.action,`${option.action.name}应用`,description);if(!generated)return;const upgraded=upgradeToMultiBuilder(builder,forms,selected.draft);const next=appendBindingToBuilder(upgraded,option.draft,generated);setBuilder(next.builder);setForms(next.forms);setSelectedPageId(next.pageId);setBindingOptionKey('');setError('');}
 function removeBinding(bindingId:string){if(!builder||builder.version!==2||bindingId===primaryBindingId||bindingUsed(bindingId))return;setBuilder({...builder,bindings:builder.bindings.filter(binding=>binding.id!==bindingId)});}
 function changePageBinding(pageId:string,bindingId:string){const option=optionForBinding(bindingId);if(!option?.object||!option.action||!builder)return;const columns=builderPropertyIds(option.object,option.action);const form=forms.find(item=>item.bindingId===bindingId);patchBuilder(current=>({...current,pages:current.pages.map(page=>page.id!==pageId?page:{...page,bindingId,blocks:page.blocks.map(block=>block.type==='table'?{...block,columns:columns.slice(0,3)}:block.type==='form'&&form?{...block,formId:form.id}:block)})}));}
 const updateEvent=(id:string,change:(event:ApplicationBuilderEvent)=>ApplicationBuilderEvent)=>patchBuilder(current=>({...current,events:current.events.map(event=>event.id===id?change(event):event)}));
 const addEvent=()=>{if(!builder||builder.events.length>=24)return;patchBuilder(current=>({...current,events:[...current.events,{id:nextLocalId('event',current.events.map(event=>event.id)),trigger:'record-selected',effect:'notice',message:'已选中一条业务记录。'}]}));};
 const removeEvent=(id:string)=>patchBuilder(current=>({...current,events:current.events.filter(event=>event.id!==id)}));
 const publishSummary=app?.publishedDefinition?`${app.publishedDefinition.slice(0,20)}…${app.publishedDefinition.slice(-8)}`:'尚未发布';

 return <section className={`moo-app-authoring moo-studio${embedded?' moo-studio--embedded':''}`} data-testid="application-authoring">
  <div className="moo-studio-heading"><div>{embedded&&onBack&&<button type="button" className="moo-studio-back" data-testid="application-studio-back" onClick={onBack}>← 返回我的应用</button>}<p className="moo-studio-eyebrow">应用中心 · 应用工坊</p><h2>{embedded?(app?'搭建应用':'新建应用'):'我的应用'}</h2><p className="moo-studio-lead">从正式业务动作出发，自己搭建页面、表单与事件规则；发布后进入运行台，写入仍由本体动作和人工确认门禁承载。</p></div>{!embedded&&<div className="moo-studio-summary"><span><strong>{apps.length}</strong> 个应用</span><span><strong>{apps.filter(item=>item.status==='published').length}</strong> 个已发布</span><span className="moo-studio-guard">提案 → 确认 → 执行</span></div>}</div>
  {error&&<p className="moo-studio-alert" role="alert">{error}</p>}
  <div className="moo-studio-layout">
   {!embedded&&<aside className="moo-studio-list" aria-label="我的应用列表">
    <div className="moo-studio-list-head"><h3>应用列表</h3><button type="button" className="moo-studio-new" onClick={reset} disabled={busy}>＋ 新建应用</button></div>
    {loading&&<p role="status" className="moo-studio-hint">读取应用列表…</p>}
    {!loading&&!apps.length&&<div className="moo-studio-list-empty"><span>◌</span><p>还没有应用。</p><small>选一个正式动作，开始搭建第一个应用。</small></div>}
    <div className="moo-studio-list-items">{apps.map(item=><button type="button" className="moo-studio-app-item" key={item.id} data-testid="application-authoring-list-item" data-status={item.status} aria-pressed={app?.id===item.id} disabled={busy} onClick={()=>void loadApp(item.id)}>
     <div><span className={`moo-status-dot moo-status-${item.status}`}/><strong>{item.name}</strong><em>{statusText[item.status]}</em></div>
     <p>{item.objectId} <span>·</span> {item.actionId}</p>
     <small>v{item.objectVersion} · 修订 {item.revision} · {item.id.slice(0,8)}</small>
    </button>)}</div>
    <div className="moo-studio-list-foot"><button type="button" disabled={loading||busy} onClick={()=>void reload()}>{loading?'读取中…':'刷新应用列表'}</button></div>
   </aside>}
   <div className="moo-studio-main">
    <div className="moo-studio-toolbar"><div className="moo-studio-title-line"><h3>{app?app.name:'新建应用草稿'}</h3>{app&&<span data-testid="application-authoring-status" className={`moo-studio-status moo-studio-status--${app.status}`}>{statusText[app.status]} · 修订 {app.revision}{app.publishedAt&&` · 发布于 ${new Date(app.publishedAt).toLocaleString('zh-CN')}`}</span>}{!app&&<span className="moo-studio-status moo-studio-status--draft">未保存</span>}</div>
     <div className="moo-studio-actions">
      <button type="button" data-testid="application-authoring-save" className="moo-studio-btn-primary" disabled={busy||!builderEditable||!name.trim()||!selected} onClick={save}>{busy?'处理中…':'保存草稿'}</button>
      <button type="button" data-testid="application-authoring-publish" disabled={busy||!app||app.status!=='draft'||!builder||!selected} onClick={publish}>发布应用</button>
      <button type="button" data-testid="application-authoring-open-runtime" disabled={busy||!app||app.status!=='published'||!builder} onClick={openRuntime}>打开运行台 →</button>
      {app&&app.status!=='draft'&&<button type="button" data-testid="application-authoring-clone" disabled={busy||!selected||!builder||!modelMeta} onClick={clone}>复制为新草稿</button>}
      <button type="button" data-testid="application-authoring-retire" disabled={busy||!app||app.status!=='published'} onClick={retire}>退役应用</button>
     </div>
    </div>
    <div className="moo-studio-meta">
     <label>应用名称<input data-testid="application-authoring-name" value={name} maxLength={120} disabled={!editable||busy} placeholder="例如：采购申请审批工作台" onChange={event=>setName(event.target.value)}/></label>
     <label className="moo-studio-meta-desc">应用说明<textarea value={description} maxLength={1000} disabled={!editable||busy} placeholder="说明这个应用服务谁、解决哪件事，以及使用顺序。" onChange={event=>setDescription(event.target.value)}/></label>
     <label className="moo-studio-meta-bind">{builder?.version===2?'主绑定（首个正式动作，创建后固定）':'绑定的正式对象 / 动作 / 流程'}<select aria-label="应用绑定的正式动作" data-testid="application-authoring-option" value={optionKey} disabled={!editable||busy||builder?.version===2} onChange={event=>changeOption(event.target.value)}>
      <option value="">选择已发布的线性动作与流程…</option>{options.map(option=><option key={option.key} value={option.key}>{option.label}</option>)}
     </select><small>{builder?.version===2?'可在「动作与表单」继续添加正式动作绑定，并为每个绑定编排页面。':options.length?`当前正式模型提供 ${options.length} 个可编排动作`:'正在读取当前正式模型；若模型没有线性动作，请先到本体中心发布。'}</small></label>
    </div>
    {!builder||!selected?
     <div className="moo-studio-empty"><div className="moo-studio-empty-mark">01</div><h3>从一个正式业务动作开始</h3><p>选择上方已发布的对象版本、动作与线性流程。系统会根据动作绑定生成初始表单，你可以继续添加页面、数据表、说明块、动作入口和事件规则。</p><div className="moo-studio-empty-steps"><span>选择正式动作</span><b>→</b><span>搭建页面与表单</span><b>→</b><span>配置事件规则</span><b>→</b><span>保存并发布</span><b>→</b><span>在运行台使用</span></div><p className="moo-studio-hint">自建应用不是绕过业务的捷径：动作定义只能引用正式发布的对象、动作字段与流程。</p></div>
     :<>
      {!editable&&<div className="moo-studio-frozen"><span>已冻结</span><p>{app?.status==='retired'?'该应用已退役，运行台不再开放；可查看定义或复制为新草稿。':'发布后应用定义已冻结；可打开运行台，或复制为新草稿继续修改。'}</p></div>}
      <div className="moo-studio-facts"><span>绑定 <code>{app?.objectId??selected.draft.objectId} v{app?.objectVersion??selected.draft.objectVersion}</code></span><span>动作 / 流程 <code>{app?.actionId??selected.draft.actionId} / {app?.flowId??selected.draft.flowId}</code></span>{builder.version===2&&<span>正式动作绑定 <strong>{builder.bindings.length}</strong> 个</span>}<span>表单 <strong>{forms.length}</strong> · 页面 <strong>{builder.pages.length}</strong> · 事件 <strong>{builder.events.length}</strong></span><span title={app?.publishedDefinition??undefined}>发布指纹 <code>{publishSummary}</code></span></div>
      <div className="moo-studio-workspace">
       <div className="moo-studio-editor" data-readonly={!builderEditable}>
        <div className="moo-studio-tabs" role="tablist" aria-label="应用搭建步骤">
         <button type="button" role="tab" aria-selected={editorTab==='pages'} data-testid="builder-tab-pages" onClick={()=>setEditorTab('pages')}><span>01</span>页面与内容</button>
         <button type="button" role="tab" aria-selected={editorTab==='actions'} data-testid="builder-tab-actions" onClick={()=>setEditorTab('actions')}><span>02</span>动作与表单</button>
         <button type="button" role="tab" aria-selected={editorTab==='events'} data-testid="builder-tab-events" onClick={()=>setEditorTab('events')}><span>03</span>事件规则<b>{builder.events.length}</b></button>
        </div>
        <div className="moo-studio-editor-body">
         {editorTab==='pages'&&activePage&&<div data-testid="builder-pages-panel">
          <div className="moo-studio-section-head"><div><h4>页面</h4><p>每个页面选择一个正式动作绑定，把该绑定对象的数据、表单和使用说明组织成可直接操作的页面。</p></div><span>{builder.pages.length} / 6 页</span></div>
          <div className="moo-studio-pills">{builder.pages.map((page,index)=><button type="button" key={page.id} className="moo-studio-pill" aria-pressed={activePage.id===page.id} onClick={()=>setSelectedPageId(page.id)}><i>{String(index+1).padStart(2,'0')}</i>{page.title||'未命名页面'}</button>)}<button type="button" className="moo-studio-pill-add" disabled={!builderEditable||builder.pages.length>=6} onClick={addPage}>＋ 新增页面</button></div>
          <div className="moo-studio-page-panel">
           <div className="moo-studio-inline-head"><label>页面标题<input aria-label="页面标题" value={activePage.title} maxLength={80} disabled={!builderEditable} onChange={event=>patchActivePage(page=>({...page,title:event.target.value}))}/></label>{builder.version===2&&<label>页面所属正式动作<select aria-label="页面所属正式动作" data-testid="builder-page-binding" value={activePage.bindingId??''} disabled={!builderEditable} onChange={event=>changePageBinding(activePage.id,event.target.value)}>{builder.bindings.map(binding=><option key={binding.id} value={binding.id}>{bindingLabel(binding.id)}</option>)}</select></label>}<div className="moo-studio-row-actions"><button type="button" disabled={!builderEditable||builder.pages.length<=1} onClick={removePage}>删除页面</button></div></div>
           {activePage.blocks.map((block,index)=>blockEditor(block,index,activePage.blocks.length))}
           <div className="moo-studio-add-row"><span>添加内容块</span><button type="button" data-testid="builder-add-notice" disabled={!builderEditable||activePage.blocks.length>=12} onClick={()=>addBlock('notice')}>＋ 说明</button><button type="button" data-testid="builder-add-table" disabled={!builderEditable||activePage.blocks.length>=12} onClick={()=>addBlock('table')}>＋ 数据表</button><button type="button" data-testid="builder-add-form" disabled={!builderEditable||activePage.blocks.length>=12} onClick={()=>addBlock('form')}>＋ 动作表单</button></div>
          </div>
         </div>}
         {editorTab==='actions'&&<div data-testid="builder-actions-panel">
          <div className="moo-studio-section-head"><div><h4>正式动作绑定</h4><p>一个应用可绑定多个已发布的本体动作，每个绑定自动获得一张页面和一个初始表单；页面可在所属绑定之间切换。</p></div><span>{bindings.length} / 6 个绑定</span></div>
          <div className="moo-studio-binding-add"><label>添加正式动作绑定<select aria-label="添加正式动作绑定" data-testid="builder-binding-option" value={bindingOptionKey} disabled={!builderEditable||builder.pages.length>=6||!!(builder.version===2&&builder.bindings.length>=6)} onChange={event=>setBindingOptionKey(event.target.value)}><option value="">选择尚未绑定的正式对象动作…</option>{options.filter(option=>!bindings.some(binding=>binding.objectId===option.draft.objectId&&binding.objectVersion===option.draft.objectVersion&&binding.actionId===option.draft.actionId&&binding.flowId===option.draft.flowId)).map(option=><option key={option.key} value={option.key}>{option.label}</option>)}</select></label><button type="button" data-testid="builder-add-binding" disabled={!builderEditable||!bindingOptionKey||builder.pages.length>=6||!!(builder.version===2&&builder.bindings.length>=6)} onClick={addBinding}>＋ 添加动作绑定并生成页面</button></div>
          <div className="moo-studio-binding-list" data-testid="builder-binding-list">{bindings.map((binding,index)=><div className="moo-studio-binding-row" key={binding.id} data-binding-id={binding.id}><span>{String(index+1).padStart(2,'0')}</span><div><strong>{bindingLabel(binding.id)}</strong><small>{binding.objectId} v{binding.objectVersion} · {binding.actionId} / {binding.flowId}{index===0?' · 主绑定':''}</small></div><em>{builder.version===2?`${builder.pages.filter(page=>page.bindingId===binding.id).length} 页 · ${forms.filter(form=>form.bindingId===binding.id).length} 表单`:'单动作草稿'}</em><button type="button" className="moo-studio-delete" data-testid="builder-remove-binding" disabled={!builderEditable||index===0||bindingUsed(binding.id)} title={bindingUsed(binding.id)?'仍被页面、表单或动作入口引用；请先移除相关入口/页面/表单':undefined} onClick={()=>removeBinding(binding.id)}>移除绑定</button></div>)}</div>
          <div className="moo-studio-section-head moo-studio-section-gap"><div><h4>动作入口</h4><p>动作入口通过表单归属正式动作绑定；运行时按当前页面绑定筛选可用入口，提交只会生成待确认提案。</p></div><button type="button" disabled={!builderEditable||builder.actions.length>=8} onClick={addAction}>＋ 动作入口</button></div>
           <div className="moo-studio-cards">{builder.actions.map(action=>{const form=forms.find(item=>item.id===action.formId);const formOption=optionForBinding(form?.bindingId);const formAction=formOption?.action;const formWarnings=formOption?.action?formParameterWarnings(form,formAction):['绑定的正式动作当前不可用'];return <div className="moo-studio-item-card" key={action.id}><div className="moo-studio-item-head"><span className="moo-studio-item-index">动作</span><strong>{action.label||'未命名入口'}</strong><small className="moo-studio-binding-tag">{form?bindingLabel(form.bindingId):'未选择表单'}</small><button type="button" className="moo-studio-delete" disabled={!builderEditable||builder.actions.length<=1} onClick={()=>removeAction(action.id)}>移除</button></div>
            <div className="moo-studio-field-grid"><label>按钮文案<input value={action.label} maxLength={40} disabled={!builderEditable} onChange={event=>updateAction(action.id,item=>({...item,label:event.target.value}))}/></label><label>使用表单<select value={action.formId} disabled={!builderEditable} onChange={event=>updateAction(action.id,item=>({...item,formId:event.target.value}))}>{forms.map(item=>{const option=optionForBinding(item.bindingId);const warnings=option?.action?formParameterWarnings(item,option.action):['绑定不可用'];return <option key={item.id} value={item.id} disabled={warnings.length>0}>{item.name} · {option?.action?.name??'绑定不可用'}{warnings.length>0?'（缺正式入参）':''}</option>;})}</select></label><label>强调层级<select value={action.emphasis} disabled={!builderEditable} onChange={event=>updateAction(action.id,item=>({...item,emphasis:event.target.value as ApplicationBuilderAction['emphasis']}))}><option value="primary">主按钮</option><option value="secondary">次按钮</option></select></label><label className="moo-studio-span-2">入口说明<input value={action.description} maxLength={240} disabled={!builderEditable} onChange={event=>updateAction(action.id,item=>({...item,description:event.target.value}))}/></label></div>{formWarnings.length>0&&<p className="moo-studio-warning" data-testid="builder-action-form-warning">发布前需补齐此表单：{formWarnings.join('；')}。</p>}<p className="moo-studio-hint">呈现为 {form?.name??'未选择表单'} 的按钮（归属 {formOption?.action.name??'不可用绑定'}），运行时还要求当前页绑定能力可执行且已选择目标记录。</p></div>;})}</div>
          <div className="moo-studio-section-head moo-studio-section-gap"><div><h4>业务表单</h4><p>每个表单归属一个正式动作绑定（新增表单归属当前页面绑定：{bindingLabel(activeBindingId)}）；字段来自该绑定对象的平台属性，只有映射动作参数（入参）的字段才会提交。</p></div><button type="button" disabled={!builderEditable||forms.length>=10} data-testid="builder-add-form-def" onClick={addForm}>＋ 表单</button></div>
           <div className="moo-studio-cards">{forms.map(form=>{const inUse=formInUse(form.id);const formOption=optionForBinding(form.bindingId);const formAction=formOption?.action;const formObject=formOption?.object;const missing=platformProperties(formObject).filter(prop=>!form.fields.some(field=>field.propertyId===prop.id));const warnings=formAction?formParameterWarnings(form,formAction):['绑定的正式动作当前不可用'];return <div className="moo-studio-item-card" key={form.id} data-binding-id={form.bindingId??''}><div className="moo-studio-item-head"><span className="moo-studio-item-index">表单</span><small className="moo-studio-binding-tag">{form?bindingLabel(form.bindingId):''}</small><label className="moo-studio-inline-name"><input aria-label="表单名称" value={form.name} maxLength={80} disabled={!builderEditable} onChange={event=>updateForm(form.id,current=>({...current,name:event.target.value}))}/></label><button type="button" className="moo-studio-delete" disabled={!builderEditable||forms.length<=1||inUse} title={inUse?'仍被动作入口或页面引用':undefined} onClick={()=>removeForm(form.id)}>{inUse?'使用中':'移除'}</button></div>
            <div className="moo-studio-fields">{form.fields.map(field=>{const parameter=parameterNameForProperty(field.propertyId,formAction);const prop=formObject?.properties.find(item=>item.id===field.propertyId);return <div className="moo-studio-field-row" key={field.propertyId}><span className={`moo-studio-param ${parameter?'moo-studio-param--input':'moo-studio-param--bound'}`}>{parameter?`入参 ${parameter}`:'固定绑定'}</span><input aria-label="字段显示名" value={field.label} maxLength={80} disabled={!builderEditable} onChange={event=>updateForm(form.id,current=>({...current,fields:current.fields.map(item=>item.propertyId===field.propertyId?{...item,label:event.target.value}:item)}))}/><small title={field.propertyId}>{prop?.name??field.propertyId}</small><label className="moo-studio-check" title={parameter?'正式动作入参必须必填；可移除字段后重新添加以重置':undefined}><input type="checkbox" checked={field.required} disabled={!builderEditable||!!parameter}/>必填</label><button type="button" className="moo-studio-icon-btn" aria-label={`移除字段 ${field.label}`} disabled={!builderEditable||form.fields.length<=1} onClick={()=>updateForm(form.id,current=>({...current,fields:current.fields.filter(item=>item.propertyId!==field.propertyId)}))}>×</button></div>;})}</div>
            <div className="moo-studio-field-add"><span>{form.fields.length} / 20 个字段</span>{missing.length>0&&<select aria-label={`为 ${form.name} 添加字段`} value="" disabled={!builderEditable||form.fields.length>=20} onChange={event=>{const prop=missing.find(item=>item.id===event.target.value);if(!prop)return;updateForm(form.id,current=>({...current,fields:[...current.fields,{propertyId:prop.id,label:prop.name.slice(0,80),required:parameterNameForProperty(prop.id,formAction)!==undefined}]}));}}><option value="">＋ 添加对象字段…</option>{missing.map(prop=><option key={prop.id} value={prop.id}>{prop.name} · {parameterNameForProperty(prop.id,formAction)?`入参 ${parameterNameForProperty(prop.id,formAction)}`:'固定绑定'}</option>)}</select>}{missing.length===0&&<small>当前绑定对象的平台字段已全部加入</small>}</div>
            {warnings.length>0&&<p className="moo-studio-warning" data-testid="builder-form-missing-params">发布前需补齐：{warnings.join('；')}。可移除对应字段后重新添加。</p>}
          </div>;})}</div>
         </div>}
         {editorTab==='events'&&<div data-testid="builder-events-panel">
          <div className="moo-studio-section-head"><div><h4>事件规则</h4><p>用「当…就…」驱动页面刷新、提示与跳转。事件是已发布应用内的声明式编排，不提供任意脚本，也不会自动确认或执行写入。</p></div><button type="button" disabled={!builderEditable||builder.events.length>=24} data-testid="builder-add-event" onClick={addEvent}>＋ 事件规则</button></div>
          {!builder.events.length&&<div className="moo-studio-empty-small"><strong>还没有事件规则</strong><p>应用打开后不会自动读取，提交提案后也不会自动提示。可添加规则，例如「提案已生成 → 打开刚生成的提案」。</p></div>}
          <div className="moo-studio-events">{builder.events.map((event,index)=><div className={`moo-studio-event-card moo-studio-event-card--${event.effect}`} key={event.id}><div className="moo-studio-event-index">{String(index+1).padStart(2,'0')}</div><div className="moo-studio-event-rule"><label>当<select aria-label={`事件触发 ${index+1}`} value={event.trigger} disabled={!builderEditable} onChange={change=>{const trigger=change.target.value as ApplicationBuilderTrigger;const effects=allowedEffects(trigger);const effect=effects.includes(event.effect)?event.effect:effects[0];updateEvent(event.id,current=>({...current,trigger,effect,message:effect==='notice'?(current.message||'请填写提示消息。'):''}));}}>{BUILDER_TRIGGERS.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select>时</label><span className="moo-studio-event-arrow">→</span><label>就<select aria-label={`事件效果 ${index+1}`} value={event.effect} disabled={!builderEditable} onChange={change=>{const effect=change.target.value as ApplicationBuilderEvent['effect'];updateEvent(event.id,current=>({...current,effect,message:effect==='notice'?(current.message||'请填写提示消息。'):''}));}}>{allowedEffects(event.trigger).map(effect=><option key={effect} value={effect}>{effectLabel(effect)}</option>)}</select></label><button type="button" className="moo-studio-delete" disabled={!builderEditable} onClick={()=>removeEvent(event.id)}>移除</button></div><div className="moo-studio-event-detail">{event.effect==='notice'?<label>提示消息<input aria-label={`事件提示消息 ${index+1}`} value={event.message} maxLength={240} disabled={!builderEditable} onChange={change=>updateEvent(event.id,current=>({...current,message:change.target.value}))}/></label>:<p>{event.effect==='refresh-records'?'重新向正式对象读取当前页数据，不修改任何业务记录。':'定位并打开刚创建的待确认提案，不自动确认或执行。'}</p>}</div></div>)}</div>
          <div className="moo-studio-event-note"><strong>能力边界</strong><span>刷新只读取当前正式对象；提示只显示消息；打开提案只做导航。任何写入都必须由已确认提案的显式执行完成。</span></div>
         </div>}
        </div>
       </div>
        <ApplicationPreview builder={builder} forms={forms} object={selected?.object} action={selected?.action} name={name} description={description} pageId={activePageId} onPage={setSelectedPageId} resolveBinding={bindingId=>{if(builder.version!==2)return {object:selected?.object,action:selected?.action,label:selected?`${selected.object?.name??selected.draft.objectId} · ${selected.action.name}`:undefined};const option=optionForBinding(bindingId);return {object:option?.object,action:option?.action,label:option?`${option.object?.name??option.draft.objectId} · ${option.action.name}`:'绑定不可用'};}}/>
      </div>
     </>}
    <details className="moo-studio-publish-info"><summary>发布与溯源信息</summary><dl><dt>应用标识</dt><dd><code>{app?.id??'保存草稿后分配'}</code></dd><dt>完整发布指纹</dt><dd><code>{app?.publishedDefinition??'尚未发布'}</code></dd><dt>承载方式</dt><dd>页面、表单、动作入口与事件规则随应用持久化；发布时由内核校验正式对象绑定。业务写入只经应用服务提案、确认、执行与回执。</dd></dl></details>
   </div>
  </div>
 </section>;

 function blockEditor(block:ApplicationBuilderBlock,index:number,total:number){
  const common=<div className="moo-studio-block-head"><span className={`moo-studio-block-type moo-studio-block-type--${block.type}`}>{blockTypeLabel[block.type]}</span><input aria-label="内容块标题" className="moo-studio-block-title" value={block.title} maxLength={80} disabled={!builderEditable} onChange={event=>mapBlock(block.id,current=>({...current,title:event.target.value}))}/><div className="moo-studio-row-actions"><button type="button" aria-label="上移内容块" disabled={!builderEditable||index===0} onClick={()=>moveBlock(index,-1)}>↑</button><button type="button" aria-label="下移内容块" disabled={!builderEditable||index===total-1} onClick={()=>moveBlock(index,1)}>↓</button><button type="button" className="moo-studio-delete" disabled={!builderEditable||total<=1} onClick={()=>patchActivePage(page=>({...page,blocks:page.blocks.filter(item=>item.id!==block.id)}))}>移除</button></div></div>;
  if(block.type==='notice')return <div className="moo-studio-block" key={block.id} data-block-type="notice">{common}<label>说明正文<textarea value={block.body} maxLength={600} disabled={!builderEditable} onChange={event=>mapBlock(block.id,current=>current.type==='notice'?{...current,body:event.target.value}:current)}/><small>{block.body.length} / 600</small></label></div>;
  if(block.type==='table')return <div className="moo-studio-block" key={block.id} data-block-type="table">{common}<div className="moo-studio-table-config"><div><span className="moo-studio-label">展示列（选择当前正式对象的平台字段）</span><div className="moo-studio-columns">{platformProperties(selected?.object).map(prop=>{const checked=block.columns.includes(prop.id);const disabled=!builderEditable||(checked&&block.columns.length<=1)||(!checked&&block.columns.length>=12);return <label key={prop.id} className={`moo-studio-column ${checked?'moo-studio-column--on':''}`}><input type="checkbox" checked={checked} disabled={disabled} onChange={()=>mapBlock(block.id,current=>{if(current.type!=='table')return current;const columns=checked?current.columns.filter(id=>id!==prop.id):[...current.columns,prop.id];return {...current,columns};})}/><span>{prop.name}</span><small>{prop.type}</small></label>;})}</div><p className="moo-studio-hint">已选 {block.columns.length} / 12 列。运行台按选中记录这些可见列的值构造等值筛选（最多 10 项）。</p></div><label>每页行数<select value={block.pageSize} disabled={!builderEditable} onChange={event=>{const size=Number(event.target.value) as ApplicationBuilderTableBlock['pageSize'];patchBuilder(current=>({...current,pages:current.pages.map(page=>({...page,blocks:page.blocks.map(item=>item.type==='table'?{...item,pageSize:size}:item)}))}));}}>{[5,10,20,50].map(size=><option key={size} value={size}>{size} 条</option>)}</select></label></div><p className="moo-studio-hint">每页行数是应用级设置，所有数据表保持一致分页。</p></div>;
  return <div className="moo-studio-block" key={block.id} data-block-type="form">{common}<div className="moo-studio-field-grid"><label>使用的业务表单<select value={block.formId} disabled={!builderEditable} onChange={event=>mapBlock(block.id,current=>current.type==='form'?{...current,formId:event.target.value}:current)}>{forms.map(form=><option key={form.id} value={form.id}>{form.name}（{form.fields.length} 字段）</option>)}</select></label><p className="moo-studio-hint moo-studio-span-2">运行时按表单字段渲染入参。该表单关联的动作入口会一起出现在此内容块中。</p></div></div>;
 }
}
