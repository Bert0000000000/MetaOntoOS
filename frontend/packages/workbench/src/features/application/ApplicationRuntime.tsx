import React,{useEffect,useRef,useState} from 'react';
import type {ApplicationApp,ApplicationAuthoringService,ApplicationBuilder,ApplicationBuilderAction,ApplicationBuilderBinding,ApplicationBuilderFormBlock,ApplicationBuilderNoticeBlock,ApplicationBuilderPage,ApplicationBuilderTableBlock,ApplicationBuilderTrigger,ApplicationCapability,ApplicationProposal,ApplicationRun,ApplicationRunEffect,ApplicationRunEvent,ApplicationRunSummary,ApplicationRuntimeService,ApplicationService,ApplicationView,ProposalDecision} from '../../contracts/application.mjs';
import type {ObjectQueryResult,ObjectQueryRow} from '../../contracts/object-query.mjs';
import type {OntologyModel,OntologyObject} from '../../contracts/ontology.ts';
import type {ActionDefinition} from '../../contracts/ontology-modeling.ts';
import type {ObjectQueryService} from '../../services/http-object-query-service';
import {copyRuntimeDeepLink} from '../../contracts/application-link.mjs';
import {applicationAppBindings,applicationPageBinding} from '../../contracts/application.mjs';
import {PlatformValueInput} from '../ontology/RuntimeDefinitionEditor';
import {planRuntimeBootRead,effectLabel,filtersForRow,initialParameterValues,missingParameters,parameterNameForProperty,parametersForForm,triggerLabel,type ParameterValues} from './application-builder';
import {formalObjectReleases} from '../../services/object-publication';

const errorText=(e:unknown)=>e instanceof Error?e.message:'请求未完成，请核对状态后重试。';
const statusName:Record<ApplicationCapability['status'],string>={executable:'可承载正式动作',queryable:'只读查询可用', 'definition-only':'仅定义可用','unavailable':'当前不可用'};
const statusTone:Record<ApplicationCapability['status'],string>={executable:'ready',queryable:'attention','definition-only':'attention',unavailable:'blocked'};
const proposalStatusName:Record<ApplicationProposal['status'],string>={pending:'待人工确认',confirmed:'已确认，待显式执行',succeeded:'执行成功（已读取持久化回执）',failed:'执行失败（持久化回执）',compensated:'已补偿（已回退业务值）',unknown:'结果未知，须先重新读取'};
const printable=(v:unknown)=>{if(v===null||v===undefined||v==='')return '—';if(typeof v==='boolean')return v?'是（true）':'否（false）';const text=typeof v==='string'?v:JSON.stringify(v);return text.length>120?`${text.slice(0,117)}…`:text;};
const timeText=(value:string)=>{const date=new Date(value);return Number.isNaN(date.getTime())?'时间待核对':date.toLocaleTimeString('zh-CN',{hour12:false});};
const summaryOf=(run:ApplicationRun):ApplicationRunSummary=>({id:run.id,appId:run.appId,appName:run.appName,appRevision:run.appRevision,status:run.status,startedAt:run.startedAt,updatedAt:run.updatedAt,closedAt:run.closedAt,eventCount:run.eventCount,lastTrigger:run.lastTrigger});
const sortRuns=(items:ApplicationRunSummary[])=>[...items].sort((a,b)=>b.id.localeCompare(a.id)).slice(0,6);
const noticeKind=(trigger:ApplicationBuilderTrigger):'info'|'success'|'error'=>trigger==='request-failed'||trigger==='proposal-failed'?'error':trigger==='proposal-created'||trigger==='proposal-confirmed'||trigger==='proposal-succeeded'||trigger==='proposal-compensated'?'success':'info';
const runStatusName:Record<ApplicationRun['status'],string>={active:'进行中',closed:'已结束'};
type RuntimeBinding={id:string;key:string;objectId:string;objectVersion:string;actionId:string;flowId:string;object?:OntologyObject;action?:ActionDefinition;runtimeModel?:OntologyModel;preconditions:NonNullable<ActionDefinition['execution']>['preconditions']};
interface RuntimeEffectScope{bindingKey:string;canQuery:boolean;hasTable:boolean}
const runtimeBindingsOf=(app:ApplicationApp,builder:ApplicationBuilder):ApplicationBuilderBinding[]=>applicationAppBindings({...app,builder}) as ApplicationBuilderBinding[];
// Builder v1 pages intentionally have no bindingId: route every lookup through the shared contract so
// a single-action app resolves its synthetic primary binding as well as a v2 page resolves its own.
const runtimePageBinding=(app:ApplicationApp,builder:ApplicationBuilder,page:ApplicationBuilderPage|undefined):ApplicationBuilderBinding|null=>applicationPageBinding({...app,builder},page) as ApplicationBuilderBinding|null;
function resolveRuntimeBinding(model:OntologyModel|null,raw:ApplicationBuilderBinding):RuntimeBinding{
 const release=model?formalObjectReleases(model).find(item=>!item.deleted&&item.objectId===raw.objectId&&item.version===raw.objectVersion):undefined;
 const rt=release&&model?{...model,working:release.snapshot as unknown as OntologyModel['working']}:model;
 const obj=(release?.snapshot.objects as OntologyObject[]|undefined)?.find(item=>item.id===raw.objectId);
 const act=(release?.snapshot.actions as ActionDefinition[]|undefined)?.find(item=>item.id===raw.actionId&&item.objectId===raw.objectId);
 // The tuple is part of the key: republishing may reuse a binding id with another formal selection.
 return {id:raw.id,key:`${raw.id}:${raw.objectId}@${raw.objectVersion}:${raw.actionId}:${raw.flowId}`,objectId:raw.objectId,objectVersion:raw.objectVersion,actionId:raw.actionId,flowId:raw.flowId,object:obj,action:act,runtimeModel:rt??undefined,preconditions:act?.execution?.preconditions??[]};
}

/**
 * Published-app runtime. Pages, forms and event rules come from the frozen app definition;
 * business writes only use the formal proposal service. Decision and compensation happen in
 * this component, with a stable per-proposal idempotency key for safe read-after-unknown recovery.
 * Runtime events are persisted by the backend and are audit evidence, never execution authority.
 */
export function ApplicationRuntime({app:liveApp,builder:liveBuilder,model,service,query,onBack,backLabel='返回应用中心'}:{app:ApplicationApp;builder:ApplicationBuilder;model:OntologyModel|null;service:ApplicationService&ApplicationAuthoringService&ApplicationRuntimeService;query:ObjectQueryService;onBack?:()=>void;onOpenProposal?:(proposalId:string)=>void;backLabel?:string}){
 // A run stays on the immutable version it started with, even when the live app is later republished.
 const [pinned,setPinned]=useState<{appId:string;app:ApplicationApp}|null>(null);
 const pinnedSnapshot=pinned?.appId===liveApp.id?pinned.app:null;
 const app=pinnedSnapshot??liveApp;
 const builder=app.builder??liveBuilder;
 const [pageId,setPageId]=useState((app.builder??liveBuilder).pages[0]?.id??'');
 const [capability,setCapability]=useState<ApplicationCapability|null>(null),[capLoading,setCapLoading]=useState(false),[capError,setCapError]=useState('');
 const [result,setResult]=useState<ObjectQueryResult|null>(null),[querying,setQuerying]=useState(false),[queryError,setQueryError]=useState(''),[queryPage,setQueryPage]=useState(1);
 const [selectedRow,setSelectedRow]=useState<ObjectQueryRow|null>(null),[values,setValues]=useState<ParameterValues>({});
 const [submitting,setSubmitting]=useState(false),[formError,setFormError]=useState(''),[notice,setNotice]=useState<{kind:'info'|'success'|'error';text:string}|null>(null);
 const [proposal,setProposal]=useState<ApplicationView|null>(null),[proposalBusy,setProposalBusy]=useState<''|'read'|'confirm'|'execute'|'compensate'>(''),[proposalError,setProposalError]=useState(''),[proposalUnknown,setProposalUnknown]=useState(false),[proposalFocus,setProposalFocus]=useState(0);
  const [run,setRunState]=useState<ApplicationRun|null>(null),[runs,setRuns]=useState<ApplicationRunSummary[]>([]),[runLoading,setRunLoading]=useState(true),[runError,setRunError]=useState(''),[exiting,setExiting]=useState(false);
  const [linkNotice,setLinkNotice]=useState('');
 const [historyRun,setHistoryRun]=useState<ApplicationRun|null>(null),[historyBusy,setHistoryBusy]=useState('');
  const [proposalBindingKey,setProposalBindingKey]=useState('');
  const runRef=useRef<ApplicationRun|null>(null),proposalRef=useRef<HTMLDivElement|null>(null);
  const bindingKeyRef=useRef(''),proposalBindingKeyRef=useRef(''),currentBindingRef=useRef<RuntimeBinding|null>(null);
  const capSeq=useRef(0),querySeq=useRef(0),lifeSeq=useRef(0),createKey=useRef('');
  const pageSizeRef=useRef<ApplicationBuilderTableBlock['pageSize']>(10);
  async function copyRuntimeLink(){
   const fallback=(text:string)=>{const area=document.createElement('textarea');area.value=text;area.style.position='fixed';area.style.opacity='0';document.body.appendChild(area);area.select();try{return document.execCommand('copy');}finally{area.remove();}};
   try{await copyRuntimeDeepLink(window.location.href,app.id,typeof navigator==='undefined'?undefined:navigator.clipboard,fallback);setLinkNotice('已复制直达链接');}
   catch{setLinkNotice('复制未完成，请允许剪贴板访问后重试');}
  }
 useEffect(()=>{if(!builder.pages.some(page=>page.id===pageId))setPageId(builder.pages[0]?.id??'');},[builder.pages,pageId]);
 useEffect(()=>{if(!proposalFocus)return;const node=proposalRef.current;if(node&&typeof node.scrollIntoView==='function')node.scrollIntoView({block:'center',behavior:'smooth'});},[proposalFocus]);
  const page=builder.pages.find(item=>item.id===pageId)??builder.pages[0];
  // Each page is pinned to a formal object release/action/flow binding; never read from working state.
  const appBindings=runtimeBindingsOf(app,builder);
  const makeBinding=(raw:ApplicationBuilderBinding)=>resolveRuntimeBinding(model,raw);
  const bindingRaw=runtimePageBinding(app,builder,page);
  const binding=bindingRaw?makeBinding(bindingRaw):null;
  bindingKeyRef.current=binding?.key??'';
  currentBindingRef.current=binding;
  proposalBindingKeyRef.current=proposalBindingKey;
  const object=binding?.object,action=binding?.action,runtimeModel=binding?.runtimeModel;
  const property=(id:string)=>object?.properties?.find(item=>item.id===id);
  const formsForBinding=app.forms.filter(form=>builder.version!==2||form.bindingId===binding?.id);
  const pageFormBlocks=(page?.blocks.filter((block):block is ApplicationBuilderFormBlock=>block.type==='form')??[]);
  const primaryForm=pageFormBlocks.map(block=>formsForBinding.find(form=>form.id===block.formId)).find(Boolean)??formsForBinding.find(form=>builder.actions.some(entry=>entry.formId===form.id))??formsForBinding[0]??app.forms[0];
  const tableBlocks=page?.blocks.filter((block):block is ApplicationBuilderTableBlock=>block.type==='table')??[];
  const hasTable=tableBlocks.length>0;
  const pageSize=tableBlocks[0]?.pageSize??10;
  pageSizeRef.current=pageSize;
  const canExecute=capability?.status==='executable',canQueryNow=capability?.status==='executable'||capability?.status==='queryable',runActive=run?.status==='active'&&!runError;
  const requestFingerprint=JSON.stringify([binding?.key,selectedRow?.canonicalRowId,values,app.id]);
  useEffect(()=>{createKey.current='';},[requestFingerprint]);
  useEffect(()=>{if(selectedRow&&action)setValues(initialParameterValues(primaryForm,action,selectedRow));},[selectedRow?.canonicalRowId,action?.id,primaryForm?.id]);
  const hasTableOnPage=(targetPage:ApplicationBuilderPage|undefined)=>Boolean(targetPage?.blocks.some(block=>block.type==='table'));
  const bindingNameById=(id:string)=>{const raw=appBindings.find(item=>item.id===id);return raw?makeBinding(raw).action?.name??raw.actionId:'未绑定动作';};
  const bindingNameForPage=(targetPage:ApplicationBuilderPage|undefined)=>{const raw=runtimePageBinding(app,builder,targetPage);return raw?bindingNameById(raw.id):'未绑定动作';};
 function rememberRun(next:ApplicationRun){runRef.current=next;setRunState(next);setRuns(previous=>sortRuns([summaryOf(next),...previous.filter(item=>item.id!==next.id)]));}
 function setParam(name:string,value:string|boolean){setFormError('');setValues(previous=>({...previous,[name]:value}));}
 function applyEffects(event:ApplicationRunEvent,scope:RuntimeEffectScope){
  // A late response from another page/binding must never refresh, notify or focus the current view.
  if(scope.bindingKey!==bindingKeyRef.current)return;
  for(const rule of event.rules){
   if(rule.effect==='refresh-records'){
    // A refresh triggered by request-failed would retry the same failing request in a loop.
    if(event.trigger!=='request-failed'&&scope.canQuery&&scope.hasTable)void loadRecords(1,currentBindingRef.current);
   }else if(rule.effect==='notice'){
    setNotice({kind:noticeKind(event.trigger),text:rule.message});
   }else if(rule.effect==='open-proposal'){
    // Stay inside the running app: "open-proposal" focuses the embedded proposal review card,
    // never a separate tab that would discard the runtime session.
    setProposalFocus(value=>value+1);
   }
  }
 }
 async function recordTrigger(trigger:ApplicationBuilderTrigger,proposalId?:string,scope?:RuntimeEffectScope):Promise<ApplicationRun|null>{
  const current=runRef.current;if(!current||current.status!=='active')return null;
  const effectScope:RuntimeEffectScope=scope??{bindingKey:bindingKeyRef.current,canQuery:canQueryNow,hasTable};
  try{
   const {run:next}=await service.runEvent(current.id,{trigger,...(proposalId?{proposalId}:{})});
   if(runRef.current?.id===next.id&&next.revision>=runRef.current.revision)rememberRun(next);
   const event=next.events.at(-1);if(event)applyEffects(event,effectScope);
   return next;
  }catch(e){
   if(runRef.current?.id===current.id)setNotice({kind:'error',text:`事件轨迹未保存：${errorText(e)}`});
   return null;
  }
 }
  async function loadRecords(nextPage=1,target:RuntimeBinding|null=currentBindingRef.current){
   if(!target)return;
   const key=target.key;
  const seq=++querySeq.current;setQuerying(true);setQueryError('');
  try{
   const loaded=await query.query({objectId:target.objectId,mode:'published',version:target.objectVersion,filters:[],page:nextPage,pageSize:pageSizeRef.current,aggregates:[]});
   if(seq!==querySeq.current||bindingKeyRef.current!==key)return;
   setResult(loaded);setQueryPage(nextPage);
   setSelectedRow(previous=>previous?loaded.rows.find(row=>row.canonicalRowId===previous.canonicalRowId)??null:null);
  }catch(e){if(seq===querySeq.current&&bindingKeyRef.current===key){setQueryError(errorText(e));setQuerying(false);void recordTrigger('request-failed',undefined,{bindingKey:key,canQuery:false,hasTable});}}
  finally{if(seq===querySeq.current&&bindingKeyRef.current===key)setQuerying(false);}
 }
 async function loadCapability({appOpen=false,target=currentBindingRef.current,targetPage,afterSwitch=false}:{appOpen?:boolean;target?:RuntimeBinding|null;targetPage?:ApplicationBuilderPage;afterSwitch?:boolean}={}){
  if(!target){setCapLoading(false);setCapability(null);return;}
  const key=target.key;
  const seq=++capSeq.current;setCapLoading(true);setCapError('');
  try{
   const cap=await service.capability({objectId:target.objectId,version:target.objectVersion,actionId:target.actionId,flowId:target.flowId,appId:app.id});
   if(seq!==capSeq.current||bindingKeyRef.current!==key)return;
   setCapability(cap);
   const readable=cap.status==='executable'||cap.status==='queryable';
   if(!readable){querySeq.current++;setResult(null);setSelectedRow(null);setValues({});setQueryError('');setQuerying(false);}
   else if(afterSwitch){void loadRecords(1,target);}
   if(appOpen)await recordTrigger('app-open',undefined,{bindingKey:key,canQuery:readable,hasTable:targetPage?hasTableOnPage(targetPage):hasTable});
  }catch(e){if(seq!==capSeq.current||bindingKeyRef.current!==key)return;setCapError(errorText(e));void recordTrigger('request-failed',undefined,{bindingKey:key,canQuery:false,hasTable:targetPage?hasTableOnPage(targetPage):hasTable});}
  finally{if(seq===capSeq.current&&bindingKeyRef.current===key)setCapLoading(false);}
 }
 useEffect(()=>{
  const generation=++lifeSeq.current;let active=true;
  capSeq.current++;querySeq.current++;
  setPinned(null);
  runRef.current=null;setRunState(null);setRuns([]);setRunLoading(true);setRunError('');setExiting(false);
  setHistoryRun(null);setHistoryBusy('');
  const liveBindings=runtimeBindingsOf(liveApp,liveBuilder);
  const firstPage=liveBuilder.pages[0],firstRaw=runtimePageBinding(liveApp,liveBuilder,firstPage),initialBinding=firstRaw?resolveRuntimeBinding(model,firstRaw):null;
  bindingKeyRef.current=initialBinding?.key??'';currentBindingRef.current=initialBinding;proposalBindingKeyRef.current='';
  setPageId(firstPage?.id??'');setProposalBindingKey('');setCapability(null);setCapError('');setResult(null);setSelectedRow(null);setValues({});setQuerying(false);setQueryError('');setQueryPage(1);setFormError('');setNotice(null);setProposal(null);setProposalError('');setProposalUnknown(false);setProposalBusy('');
  async function boot(){
   try{
    const {run:started,appSnapshot}=await service.runStart({appId:liveApp.id});
    if(!active||generation!==lifeSeq.current)return;
    // The startup response is authoritative. Fall back to the live props only for legacy runs without a snapshot.
    const pinnedApp=appSnapshot??liveApp;
    const pinnedBuilder=pinnedApp.builder??liveBuilder;
    const pinnedBindings=runtimeBindingsOf(pinnedApp,pinnedBuilder);
    const pinnedFirstPage=pinnedBuilder.pages[0],pinnedFirstRaw=runtimePageBinding(pinnedApp,pinnedBuilder,pinnedFirstPage);
    const pinnedInitialBinding=pinnedFirstRaw?resolveRuntimeBinding(model,pinnedFirstRaw):null;
    if(appSnapshot)setPinned({appId:liveApp.id,app:appSnapshot});
    capSeq.current++;querySeq.current++;
    bindingKeyRef.current=pinnedInitialBinding?.key??'';currentBindingRef.current=pinnedInitialBinding;proposalBindingKeyRef.current='';
    setPageId(pinnedFirstPage?.id??'');setProposalBindingKey('');setCapability(null);setCapError('');setResult(null);setSelectedRow(null);setValues({});setQuerying(false);setQueryError('');setQueryPage(1);setFormError('');setNotice(null);setProposal(null);setProposalError('');setProposalUnknown(false);setProposalBusy('');setCapLoading(false);
    rememberRun(started);setRunLoading(false);
    try{const history=await service.runList({limit:5,appId:liveApp.id});if(active&&generation===lifeSeq.current)setRuns(sortRuns(history.items));}catch{/* history is supplementary evidence; the active run is already restored */}
    const latest=[...started.events].reverse().find(event=>event.proposalId);
    let activeBinding=pinnedInitialBinding,activePage=pinnedFirstPage;
    if(latest?.proposalId){
     try{
      const view=await service.read(latest.proposalId);
      if(active&&generation===lifeSeq.current){
       // Restore the proposal inside its own binding/page so all diffs and actions use the right formal tuple.
       const request=view.proposal.request;
       const matchedRaw=pinnedBindings.find(item=>item.objectId===request.objectId&&item.objectVersion===request.version&&item.actionId===request.actionId&&item.flowId===request.flowId);
        if(matchedRaw){
        const matchedBinding=resolveRuntimeBinding(model,matchedRaw),matchedPage=pinnedBuilder.pages.find(item=>runtimePageBinding(pinnedApp,pinnedBuilder,item)?.id===matchedRaw.id)??pinnedFirstPage;
        if(matchedPage?.id&&matchedPage.id!==pinnedFirstPage?.id){setPageId(matchedPage.id);setCapability(null);setResult(null);setSelectedRow(null);setValues({});setQuerying(false);}
        bindingKeyRef.current=matchedBinding.key;currentBindingRef.current=matchedBinding;proposalBindingKeyRef.current=matchedBinding.key;
         activeBinding=matchedBinding;activePage=matchedPage;setProposal(view);setProposalBindingKey(matchedBinding.key);
       }
      }
     }
     catch(e){if(active&&generation===lifeSeq.current)setProposalError(`上次提案未能恢复：${errorText(e)}`);}
    }
    if(!active||generation!==lifeSeq.current)return;
    const {appOpen,afterSwitch:readAfterSwitch}=planRuntimeBootRead(started.id,hasTableOnPage(activePage));
    pageSizeRef.current=activePage?.blocks.find((block):block is ApplicationBuilderTableBlock=>block.type==='table')?.pageSize??10;
    // A remount replays boot with the same run, but its duplicate app-open is suppressed.
    // planRuntimeBootRead still requests one explicit table read in that branch.
    await loadCapability({appOpen,target:activeBinding,targetPage:activePage,afterSwitch:readAfterSwitch});
   }catch(e){if(active&&generation===lifeSeq.current){setRunError(errorText(e));setRunLoading(false);}}
  }
   void boot();
   return()=>{active=false;lifeSeq.current++;};
  },[service,liveApp.id,liveApp.objectVersion,liveApp.actionId,liveApp.flowId]);
 async function refreshRunHistory(){try{const history=await service.runList({limit:5,appId:app.id});setRuns(sortRuns(history.items));}catch(e){setNotice({kind:'error',text:`运行记录读取未完成：${errorText(e)}`});}}
 async function exitToCenter(){
  if(exiting)return;setExiting(true);
  try{if(runRef.current?.status==='active'){const {run:closed}=await service.runClose(runRef.current.id);runRef.current=closed;setRunState(closed);}}
  catch{/* Leaving must never trap the user. A failed close leaves the active run recoverable on next open. */}
  finally{onBack?.();}
 }
 async function openHistory(id:string){
  if(historyBusy)return;setHistoryBusy(id);
  try{const {run:detail}=await service.runRead(id);setHistoryRun(detail);}
  catch(e){setNotice({kind:'error',text:`运行记录读取未完成：${errorText(e)}`});}
  finally{setHistoryBusy('');}
 }
 function switchPage(nextId:string){
  if(nextId===page?.id||submitting||proposalBusy)return;
  const nextPage=builder.pages.find(item=>item.id===nextId);if(!nextPage)return;
  const currentKey=bindingKeyRef.current,nextRaw=runtimePageBinding(app,builder,nextPage),nextBinding=nextRaw?makeBinding(nextRaw):null,nextKey=nextBinding?.key??'';
  setPageId(nextId);setNotice(null);setFormError('');
  if(nextKey===currentKey)return;
  // Switching to another formal action binding invalidates old reads, selection, form values and embedded proposal UI.
  capSeq.current++;querySeq.current++;createKey.current='';
  bindingKeyRef.current=nextKey;currentBindingRef.current=nextBinding;proposalBindingKeyRef.current='';
  setProposalBindingKey('');setCapability(null);setCapError('');setResult(null);setSelectedRow(null);setValues({});setQueryError('');setQuerying(false);setQueryPage(1);setProposal(null);setProposalError('');setProposalUnknown(false);setProposalBusy('');setCapLoading(false);
  if(nextBinding)void loadCapability({target:nextBinding,targetPage:nextPage,afterSwitch:true});
 }
 function selectRow(row:ObjectQueryRow){
  const target=currentBindingRef.current;
  setSelectedRow(row);setFormError('');setNotice(null);if(target?.action)setValues(initialParameterValues(primaryForm,target.action,row));void recordTrigger('record-selected',undefined,{bindingKey:target?.key??'',canQuery:canQueryNow,hasTable});
 }
 async function submit(entry:ApplicationBuilderAction){
  const target=currentBindingRef.current;
  if(!runRef.current||runRef.current.status!=='active'){setFormError('当前运行会话尚未就绪，不能提交。');return;}
  if(!canExecute){setFormError('当前应用动作尚不可执行，请先查看上方能力状态。');return;}
  if(!selectedRow||!result){setFormError('请先在「业务记录」表中选择一条目标记录。');return;}
  const form=app.forms.find(item=>item.id===entry.formId);if(!target?.action||!form||builder.version===2&&form.bindingId!==target.id){setFormError('当前页面绑定的动作或表单定义不可用，不能提交。');return;}
  const missing=missingParameters(form,target.action,values);if(missing.length){setFormError(`请填写必填入参：${missing.join('、')}。`);return;}
  const filters=filtersForRow(result.fields,selectedRow);if(!filters.length){setFormError('所选记录没有可用于定位的字段值，未创建提案。请刷新后重选目标记录。');return;}
  if(!createKey.current)createKey.current=crypto.randomUUID();
  const parameters=parametersForForm(form,target.action,values);
  const effectScope:RuntimeEffectScope={bindingKey:target.key,canQuery:canQueryNow,hasTable};
  setSubmitting(true);setFormError('');setNotice(null);
  try{
   const view=await service.create({objectId:target.objectId,version:target.objectVersion,actionId:target.actionId,flowId:target.flowId,appId:app.id,filters,parameters,idempotencyKey:createKey.current});
   createKey.current='';
   if(bindingKeyRef.current===target.key){proposalBindingKeyRef.current=target.key;setProposalBindingKey(target.key);setProposal(view);setProposalUnknown(false);setProposalError('');}
   await recordTrigger('proposal-created',view.proposal.id,effectScope);
  }catch(e){if(bindingKeyRef.current===target.key)setFormError(errorText(e));await recordTrigger('request-failed',undefined,{...effectScope,canQuery:false});}
  finally{setSubmitting(false);}
 }
 function decisionFor(kind:'confirm'|'execute'|'compensate'):ProposalDecision|null{
  const view=proposal,p=view?.proposal;
  const eligible=kind==='confirm'?view?.eligibility.canConfirm:kind==='execute'?view?.eligibility.canExecute:view?.eligibility.canCompensate===true;
  if(!p||proposalBindingKeyRef.current!==bindingKeyRef.current||proposalBusy||proposalUnknown||!eligible||kind!=='compensate'&&(Date.parse(p.expiresAt)<=Date.now()||Boolean(p.confirmation&&Date.parse(p.confirmation.expiresAt)<=Date.now())))return null;
  // Stable across reloads: the backend scopes keys by the real account and verifies the full decision.
  return {digest:p.digest,revision:p.revision,idempotencyKey:`${kind}-${p.id}-${p.revision}-${p.digest.slice(0,32)}`};
 }
 async function recordProposalTransition(view:ApplicationView,fallback?:ApplicationBuilderTrigger):Promise<ApplicationRun|null>{
  const id=view.proposal.id,status=view.proposal.status;
  const scopeKey=proposalBindingKeyRef.current;
  const effectScope:RuntimeEffectScope={bindingKey:scopeKey,canQuery:canQueryNow,hasTable};
  const transition=status==='succeeded'?'proposal-succeeded':status==='failed'?'proposal-failed':status==='compensated'?'proposal-compensated':null;
  if(!transition){if(fallback)return recordTrigger(fallback,undefined,effectScope);return null;}
  const already=runRef.current?.events.some(event=>event.proposalId===id&&event.proposalStatus===status);
  if(already)return runRef.current;
  const recorded=await recordTrigger(transition,id,effectScope);
  const rules=recorded?.events.at(-1)?.rules??[];
  if(bindingKeyRef.current===scopeKey&&!rules.some(rule=>rule.effect==='refresh-records')&&(status==='succeeded'||status==='compensated'))void loadRecords(1,currentBindingRef.current);
  return recorded;
 }
 async function refreshProposal(){
  if(!proposal||proposalBusy)return;
  const scopeKey=proposalBindingKeyRef.current;
  setProposalBusy('read');setProposalError('');
  try{
   const view=await service.read(proposal.proposal.id);if(bindingKeyRef.current===scopeKey)setProposal(view);if(bindingKeyRef.current===scopeKey)setProposalUnknown(false);
   await recordProposalTransition(view);
  }catch(e){setProposalError(errorText(e));}
  finally{setProposalBusy('');}
 }
 async function decide(kind:'confirm'|'execute'|'compensate'){
  if(!proposal||proposalBusy)return;const input=decisionFor(kind);
  if(!input){setProposalError('当前提案状态、资格或有效期限不允许此操作；请重新读取提案后核对。');return;}
  const id=proposal.proposal.id;
  const scopeKey=proposalBindingKeyRef.current;
  const effectScope:RuntimeEffectScope={bindingKey:scopeKey,canQuery:canQueryNow,hasTable};
  setProposalBusy(kind);setProposalError('');setProposalUnknown(false);setNotice(null);
  try{
   const view=kind==='confirm'?await service.confirm(id,input):kind==='execute'?await service.execute(id,input):await service.compensate(id,input);
   if(bindingKeyRef.current===scopeKey)setProposal(view);
   if(kind==='confirm')await recordTrigger('proposal-confirmed',id,effectScope);
    else if(kind==='execute'){
     const status=view.proposal.status;
     if(status==='unknown'){setProposalUnknown(true);setProposalError('执行结果未知，请先重新读取提案核对回执。');}
     else await recordProposalTransition(view);
    }else await recordProposalTransition(view);
  }catch(e){
   const code=(e as {code?:string}).code;
   if(code==='APPLICATION_COMMIT_UNKNOWN'||code==='APPLICATION_COMPENSATION_UNKNOWN'){
    setProposalUnknown(true);setProposalError(`${errorText(e)} 请先点击“重新读取提案”；如果仍待执行，可再次操作，本次会用同一提案幂等键核对。`);
   }else{
    setProposalError(errorText(e));
    try{
      const fresh=await service.read(id);setProposal(fresh);
      await recordProposalTransition(fresh,'request-failed');
    }catch{if(kind==='confirm')void recordTrigger('request-failed',undefined,{...effectScope,canQuery:false});}
   }
  }finally{setProposalBusy('');}
 }
 function renderNoticeBlock(block:ApplicationBuilderNoticeBlock){
  return <section key={block.id} className="moo-runtime-card moo-runtime-notice-card" data-testid={`application-runtime-block-${block.id}`}>
   <h3>{block.title}</h3><p>{block.body}</p>
  </section>;
 }
 function renderTableBlock(block:ApplicationBuilderTableBlock){
  const columns=block.columns.map(id=>({id,field:result?.fields.find(field=>field.id===id),property:property(id)}));
  const shown=result?.rows.slice(0,block.pageSize)??[];
  return <section key={block.id} className="moo-runtime-card" data-testid={`application-runtime-block-${block.id}`}>
   <div className="moo-runtime-card-head"><div><h3>{block.title}</h3><p className="moo-runtime-hint">{result?`正式读取 ${result.matchingCount} 条匹配记录（总记录 ${result.totalRows} 条）· 第 ${result.page} 页 · ${result.complete?'完整结果':'非完整结果'}`:'等待读取正式业务对象。'}</p></div><button type="button" onClick={()=>void loadRecords(queryPage)} disabled={!runActive||!canQueryNow||querying||capLoading}>{querying?'读取中…':'刷新数据'}</button></div>
   {queryError&&<p className="moo-runtime-error" role="alert">读取失败：{queryError}</p>}
   {!result&&!querying&&!queryError&&<div className="moo-runtime-empty"><p>尚未读取数据。可点击“刷新数据”，或配置「应用打开 → 刷新当前数据表」事件自动读取。</p>{!canQueryNow&&!capLoading&&<p>当前能力只读状态不可用，读取前请核对能力提示。</p>}</div>}
   {querying&&!result&&<p role="status" className="moo-runtime-hint">正在读取正式业务对象…</p>}
   {result&&!shown.length&&<div className="moo-runtime-empty"><p>当前页没有记录。请核对对象来源、筛选与发布状态。</p></div>}
   {!!shown.length&&<div className="moo-runtime-table-wrap"><table className="moo-runtime-table"><thead><tr><th>选择</th>{columns.map(column=><th key={column.id} title={column.id}>{column.field?.name??column.property?.name??column.id}</th>)}</tr></thead><tbody>{shown.map(row=>{
    const active=selectedRow?.canonicalRowId===row.canonicalRowId;
    return <tr key={row.canonicalRowId} data-testid="application-runtime-row" data-selected={active} aria-selected={active} tabIndex={0} onClick={()=>selectRow(row)} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();selectRow(row);}}}>
     <td><span className="moo-runtime-row-radio" aria-hidden="true">{active?'●':'○'}</span></td>
     {columns.map(column=>{const raw=row.values[column.id];return <td key={column.id} title={raw===null||raw===undefined?undefined:String(raw)}>{printable(raw)}</td>;})}
    </tr>;
   })}</tbody></table></div>}
   {result&&<div className="moo-runtime-pager"><span>第 {result.page} 页 · 每页 {result.pageSize} 条</span><button type="button" disabled={querying||result.page<=1} onClick={()=>void loadRecords(result.page-1)}>上一页</button><button type="button" disabled={querying||result.page*result.pageSize>=result.matchingCount} onClick={()=>void loadRecords(result.page+1)}>下一页</button></div>}
   {selectedRow&&<p className="moo-runtime-hint">已选记录 <code>{selectedRow.canonicalRowId.slice(0,12)}</code> · 动作提交时按可见字段生成等值筛选（最多 10 项），实际匹配目标数以提案核对卡为准。</p>}
  </section>;
 }
 function renderFormBlock(block:ApplicationBuilderFormBlock){
  const form=app.forms.find(item=>item.id===block.formId);if(!form||builder.version===2&&form.bindingId!==binding?.id)return <section key={block.id} className="moo-runtime-card" data-testid={`application-runtime-block-${block.id}`}><h3>{block.title}</h3><p className="moo-runtime-error">当前页面绑定的表单不存在或不属于该动作绑定。</p></section>;
  const entries=builder.actions.filter(item=>item.formId===form.id);
  const parameters=action?form.fields.filter(field=>parameterNameForProperty(field.propertyId,action)&&property(field.propertyId)):[];
  const bound=form.fields.filter(field=>!parameterNameForProperty(field.propertyId,action));
  return <section key={block.id} className="moo-runtime-card" data-testid={`application-runtime-block-${block.id}`}>
   <div className="moo-runtime-card-head"><div><h3>{block.title}</h3><p className="moo-runtime-hint">{entries.length?'填写动作入参，然后提交生成待确认提案；确认、执行与补偿均在本运行台完成。':'此表单尚未绑定动作入口，仅展示字段结构。'}</p></div>{selectedRow&&<span className="moo-runtime-chip">目标已选</span>}</div>
   {entries.length>0&&!selectedRow&&<p className="moo-runtime-hint moo-runtime-callout-tip">先在数据表中选择一条目标记录，动作入口才可用。</p>}
   {!action?<p className="moo-runtime-hint">正在读取绑定的正式动作定义；读取完成前不会提交任何参数。</p>:parameters.length?<div className="moo-runtime-form-grid">{parameters.map(field=>{
    const name=parameterNameForProperty(field.propertyId,action)!;const prop=property(field.propertyId)!;
    return <label key={field.propertyId} htmlFor={`rt-${block.id}-${name}`} className="moo-runtime-field"><span>{field.label} <small>{prop.type} · 必填参数 {name}</small></span>
     {runtimeModel?<PlatformValueInput label={field.label} property={prop} model={runtimeModel} value={values[name]??''} onChange={value=>setParam(name,value)} disabled={!canExecute||submitting||!runActive}/>:<input id={`rt-${block.id}-${name}`} aria-label={field.label} value={String(values[name]??'')} disabled={!canExecute||submitting||!runActive} onChange={event=>setParam(name,event.target.value)}/>}
    </label>;
   })}</div>:entries.length?<p className="moo-runtime-hint">这个动作没有必填入参；选择目标记录后直接提交即可。</p>:null}
    {!!bound.length&&<details className="moo-runtime-bound" data-testid="application-runtime-bound-fields"><summary>动作绑定字段（{bound.length}）· 不接受手工入参</summary><p>以下字段由正式动作的固定赋值或平台写入逻辑承载；表单中仅作业务字段提示，不会作为参数提交。</p><div className="moo-runtime-chips">{bound.map(field=><span key={field.propertyId}>{field.label}</span>)}</div></details>}
   {entries.length>0&&<details className="moo-runtime-bound" data-testid="application-runtime-workflow-boundary"><summary>执行范围：目标筛选 → 单一正式动作 → 人工确认 → 显式执行 / 人工补偿</summary>
    <p>这里呈现的是真实执行范围，不是可自由编排的流程图。当前绑定只提交这一条正式动作；对象筛选前置条件由后端在创建和执行时复评，资格码、对象版本与授权校验不可由界面绕过。</p>
    <div className="moo-runtime-chips" data-testid="application-runtime-preconditions">{binding?.preconditions?.length?binding.preconditions.map((item,index)=><span key={index}>{property(item.propertyId)?.name??item.propertyId} {{eq:'等于',gt:'大于',gte:'大于等于',lt:'小于',lte:'小于等于'}[item.op]} {printable(item.value)}</span>):<span>本绑定未配置对象筛选前置条件</span>}</div>
    <p>不支持多动作串联、条件分支 / 循环、自动确认 / 执行 / 重试，或将描述性规则当作可执行流程；每个提案只对应一个动作绑定，确认与执行是两个独立的人工步骤。</p>
   </details>}
   {entries.length>0&&<div className="moo-runtime-form-actions">{entries.map(entry=><button key={entry.id} type="button" className={entry.emphasis==='primary'?'moo-runtime-primary':''} data-testid={`application-runtime-action-${entry.id}`} onClick={()=>void submit(entry)} disabled={submitting||!canExecute||!selectedRow||!action||!binding||!runActive||runLoading}>{submitting?'提交中…':entry.label}</button>)}</div>}
   {entries.map(entry=><p key={`desc-${entry.id}`} className="moo-runtime-hint">{entry.description||'提交后生成待确认提案，在运行台内由确认人明确确认、显式执行，并可核对补偿。'}</p>)}
   <p className="moo-runtime-boundary">边界：提交只创建待确认提案。确认、执行与补偿均调用正式人工决策接口，并保留回执；运行事件不会直接改写业务数据。</p>
  </section>;
 }
 function renderProposal(){
  if(!proposal)return null;const p=proposal.proposal,e=proposal.eligibility,busy=!!proposalBusy;
  const proposalBinding=appBindings.map(makeBinding).find(item=>item.key===proposalBindingKey)??binding;
  const proposalRaw=appBindings.find(item=>item.id===proposalBinding?.id)??bindingRaw??appBindings[0];
  const proposalObject=proposalBinding?.object;
  const proposalProperty=(id:string)=>proposalObject?.properties?.find(item=>item.id===id);
  const expired=Date.parse(p.expiresAt)<=Date.now()||Boolean(p.confirmation&&Date.parse(p.confirmation.expiresAt)<=Date.now());
  const canConfirm=!busy&&!proposalUnknown&&!expired&&e.canConfirm,canExecuteNow=!busy&&!proposalUnknown&&!expired&&e.canExecute,canCompensateNow=!busy&&!proposalUnknown&&e.canCompensate===true;
  return <section ref={proposalRef} className={`moo-runtime-card moo-runtime-proposal moo-runtime-proposal--${p.status}`} data-testid="application-runtime-proposal" data-status={p.status} data-focused={proposalFocus>0?'true':undefined} aria-live="polite">
    <div className="moo-runtime-card-head"><div><p className="moo-runtime-eyebrow">运行台内的正式提案 · 修订 {p.revision} · 绑定 {proposalBinding?.action?.name??proposalRaw?.actionId??'未绑定动作'}</p><h3>{proposalStatusName[p.status]}</h3><p className="moo-runtime-hint">提案 <code>{p.id}</code> · 匹配目标 <strong>{p.targets.length}</strong> 条{p.amount&&p.amount!=='0'?` · 精确金额 ${p.amount}`:' · 不涉及金额'} · 到期 {timeText(p.expiresAt)}</p></div><span className="moo-runtime-chip" data-testid="application-runtime-proposal-status">{p.status}</span></div>
   {proposalUnknown&&<p className="moo-runtime-banner moo-runtime-banner--error" role="alert">执行/补偿结果未知或与界面不一致；请先“重新读取提案”，不要直接换新请求。</p>}
   {proposalError&&<p className="moo-runtime-error" role="alert" data-testid="application-runtime-proposal-error">{proposalError}</p>}
   {proposalError&&proposal.proposal.status==='succeeded'&&proposal.proposal.compensation?.reverted?.length?<p className="moo-runtime-hint">可按上方回执核对，或在权限允许时重新尝试补偿。</p>:null}
   <div className="moo-runtime-proposal-targets" data-testid="application-runtime-proposal-targets">
    {p.targets.slice(0,10).map(target=>{const changed=Object.keys(target.after);const reverted=p.compensation?.reverted?.find(item=>item.businessIdentityKey===target.businessIdentityKey);return <div key={target.businessIdentityKey} className="moo-runtime-proposal-target"><strong>目标 <code>{target.businessIdentityKey}</code></strong><div className="moo-runtime-diff">{changed.map(id=><span key={id}><small>{proposalProperty(id)?.name??id}</small><del>{printable(target.before[id])}</del><i aria-hidden="true">→</i><ins>{printable(target.after[id])}</ins>{reverted&&Object.hasOwn(reverted.values,id)?<em>补偿后 {printable(reverted.values[id])}</em>:null}</span>)}</div></div>;})}
    {p.targets.length>10&&<p className="moo-runtime-hint">仅展开前 10 条目标，其余 {p.targets.length-10} 条请核对提案列表或技术证据。</p>}
   </div>
   <div className="moo-runtime-proposal-actions">
    {p.status==='pending'&&<button type="button" className="moo-runtime-primary" data-testid="application-runtime-confirm" disabled={!canConfirm} onClick={()=>void decide('confirm')}>{proposalBusy==='confirm'?'确认中…':'人工确认当前提案'}</button>}
    {p.status==='confirmed'&&<button type="button" className="moo-runtime-primary" data-testid="application-runtime-execute" disabled={!canExecuteNow} onClick={()=>void decide('execute')}>{proposalBusy==='execute'?'执行并核对中…':'显式执行已确认提案'}</button>}
    {p.status==='succeeded'&&<button type="button" data-testid="application-runtime-compensate" disabled={!canCompensateNow} onClick={()=>void decide('compensate')}>{proposalBusy==='compensate'?'补偿中…':'显式补偿并回退业务值'}</button>}
    <button type="button" data-testid="application-runtime-reproposal-read" disabled={busy} onClick={()=>void refreshProposal()}>{proposalBusy==='read'?'读取中…':'重新读取提案'}</button>
   </div>
   <p className="moo-runtime-hint" data-testid="application-runtime-proposal-guidance">{proposalBusy?'正在读取持久化证据，请等待返回。':p.status==='pending'?'核对目标与前后值后，由有资格的确认人明确确认；确认不会自动执行。':p.status==='confirmed'?'提案已人工确认；执行前会重新核对授权、目标与过期时间。':'当前资格码：'+(e.code??'未知')+'。若按钮不可用，请以资格码和提案回执为准。'}</p>
   {p.result&&<p className="moo-runtime-hint">执行回执 <code>{p.result.executionId}</code> · {p.result.errorCode?`失败码 ${p.result.errorCode}`:'已写入'} · 完成于 {timeText(p.result.finishedAt)}{p.compensation?` · 补偿 ${p.compensation.reverted.length} 条于 ${timeText(p.compensation.finishedAt)}`:''}</p>}
   {p.status==='succeeded'&&!proposalUnknown&&<p className="moo-runtime-hint">回执显示已执行。若业务需要回退，可在有补偿资格时显式补偿；补偿前会检查目标仍为刚写入的值。</p>}
   <details className="moo-runtime-proposal-evidence"><summary>技术证据：目标原文、摘要、审计与资格</summary><pre>{JSON.stringify({proposal:p,eligibility:e,audit:proposal.audit},null,2)}</pre></details>
  </section>;
 }
 function renderBlock(block:ApplicationBuilderPage['blocks'][number]){if(block.type==='notice')return renderNoticeBlock(block);if(block.type==='table')return renderTableBlock(block);return renderFormBlock(block);}
 if(!page)return <section className="moo-runtime" data-testid="application-runtime"><p className="moo-runtime-error" role="alert">该应用没有可用页面，无法运行。</p>{onBack&&<button type="button" onClick={()=>void exitToCenter()}>{backLabel}</button>}</section>;
 const events=run?.events??[];
  return <section className={`moo-runtime moo-runtime-theme-${builder.theme}`} data-testid="application-runtime" data-app-status={app.status} data-run-status={run?.status??'loading'} data-app-version={run?.appVersion??undefined}>
   <header className="moo-runtime-top"><div><p className="moo-runtime-eyebrow">已发布应用 · 运行时{run?` · ${runStatusName[run.status]}`:''}{run?.appVersion?` · 固定版本 v${run.appVersion}`:''}</p><h2>{app.name}</h2><p className="moo-runtime-hint" data-testid="application-runtime-definition-version">{(pinnedSnapshot||run?.appVersion)?`本次运行固定使用启动时的发布版本${run?.appVersion?` v${run.appVersion}`:''}；后续发布不会改写本会话的对象、表单、事件与动作绑定。`:'旧运行没有版本快照；沿用当前应用定义作兼容展示。'}</p><p className="moo-runtime-hint" data-testid="application-runtime-binding">绑定 {binding?`${binding.objectId} v${binding.objectVersion} · ${binding.actionId} · ${binding.flowId}`:`${app.objectId} v${app.objectVersion} · ${app.actionId} · ${app.flowId}`}</p>{builder.version===2&&<p className="moo-runtime-hint">主绑定 {app.objectId} v{app.objectVersion} · {app.actionId} · {app.flowId} · 当前页动作「{bindingNameForPage(page)}」</p>}</div><div className="moo-runtime-top-actions">{onBack&&<button type="button" data-testid="application-runtime-back" onClick={()=>void exitToCenter()} disabled={exiting}>{exiting?'正在结束运行…':`← ${backLabel}`}</button>}<button type="button" onClick={()=>void loadRecords(1)} disabled={!runActive||!canQueryNow||querying||capLoading}>刷新数据</button><button type="button" data-testid="application-runtime-copy-link" onClick={()=>void copyRuntimeLink()}>复制直达链接</button><span role="status" className="moo-runtime-link-status" data-testid="application-runtime-copy-status">{linkNotice}</span></div></header>
  <div className="moo-runtime-grid">
   <aside className="moo-runtime-side">
    <div className="moo-runtime-side-card"><div className="moo-runtime-side-title"><span>运行会话</span><small>{runLoading?'读取中':run?runStatusName[run.status]:'未建立'}</small></div>
     {runLoading&&<p role="status" className="moo-runtime-hint">正在建立或恢复持久化运行会话…</p>}
     {run&&<><p className="moo-runtime-hint">运行号 <code>{run.id.slice(0,8)}</code> · 版本 {run.appVersion?`v${run.appVersion}`:'未记录（旧运行）'} · 共 <strong>{run.eventCount}</strong> 条事件 · 展示最近 {events.length} 条</p><p className="moo-runtime-hint">返回应用中心会结束本次运行；刷新或重新进入会恢复仍进行中的会话和最后一个提案。</p></>}
     {runError&&<p role="alert" className="moo-runtime-error">运行会话未能建立：{runError}</p>}
    </div>
    <div className="moo-runtime-side-card"><div className="moo-runtime-side-title"><span>动作能力</span><button type="button" className="moo-runtime-link" onClick={()=>void loadCapability({appOpen:false})} disabled={capLoading}>{capLoading?'核对中…':'重新核对'}</button></div>
     {capLoading&&<p role="status" className="moo-runtime-hint">读取正式能力与授权状态…</p>}
     {capability&&<div className={`moo-runtime-cap moo-runtime-cap--${statusTone[capability.status]}`} data-testid="application-runtime-capability"><strong>{statusName[capability.status]}</strong><p>{capability.status==='executable'?'可以创建待确认提案；写入前仍需人工确认并显式执行。':capability.status==='queryable'?'可读取正式对象，但未注册动作执行能力，不能提交提案。':'正式动作当前不可提交；请以能力码与共享配置核对。'}</p><code>{capability.status} · {capability.code}</code></div>}
     {capError&&<p role="alert" className="moo-runtime-error">能力读取未完成：{capError}</p>}
    </div>
    <div className="moo-runtime-side-card"><div className="moo-runtime-side-title"><span>页面</span><small>{builder.pages.length} 页</small></div><nav className="moo-runtime-pages" aria-label="应用页面">{builder.pages.map((item,index)=><button key={item.id} type="button" data-binding={item.bindingId} title={`绑定动作：${bindingNameForPage(item)}`} aria-current={page.id===item.id?'page':undefined} disabled={submitting||!!proposalBusy} onClick={()=>switchPage(item.id)}><span>{String(index+1).padStart(2,'0')}</span>{item.title}</button>)}</nav><p className="moo-runtime-hint" data-testid="application-runtime-page-binding">当前页动作：{bindingNameForPage(page)} · 绑定 {binding?.id??'不可用'}</p></div>
    <div className="moo-runtime-side-card moo-runtime-events" data-testid="application-runtime-events"><div className="moo-runtime-side-title"><span>事件轨迹</span><small>持久化 · {events.length} 条</small></div><p className="moo-runtime-hint">由正式运行会话记录触发器和已发布规则；刷新与提示不会改变业务数据。</p>{!events.length&&<p className="moo-runtime-empty-note">{runLoading?'正在恢复事件轨迹…':'尚无事件。打开应用、选择记录或提交动作后在此核对。'}</p>}{[...events].reverse().map(event=>event.rules.length?event.rules.map((rule,index)=><PersistedEvent key={`${event.id}-${rule.ruleId}-${index}`} event={event} rule={rule} ruleCount={event.rules.length} hasTable={hasTable} canQuery={canQueryNow}/>):<PersistedEvent key={event.id} event={event} rule={null} ruleCount={0} hasTable={hasTable} canQuery={canQueryNow}/>)}</div>
    <div className="moo-runtime-side-card" data-testid="application-runtime-history"><div className="moo-runtime-side-title"><span>运行记录</span><button type="button" className="moo-runtime-link" onClick={()=>void refreshRunHistory()}>刷新</button></div><p className="moo-runtime-hint">按账号隔离保存；仅记录最近 100 条事件，累计条数见运行会话。点击可只读查看冻结在历史会话中的轨迹。</p>{!runs.length&&<p className="moo-runtime-empty-note">暂无运行记录。</p>}{runs.map(item=><div key={item.id} className="moo-runtime-run" data-status={item.status}><div><strong>{runStatusName[item.status]}</strong><small>{item.id.slice(0,8)}</small></div><span>{item.startedAt?timeText(item.startedAt):''} · {item.eventCount} 条事件</span><button type="button" className="moo-runtime-link" data-testid="application-runtime-history-open" disabled={!!historyBusy} onClick={()=>void openHistory(item.id)}>{historyBusy===item.id?'读取中…':'查看轨迹'}</button></div>)}</div>
    {historyRun&&<div className="moo-runtime-side-card moo-runtime-history-detail" data-testid="application-runtime-history-detail" data-run-status={historyRun.status}><div className="moo-runtime-side-title"><span>历史运行 · {runStatusName[historyRun.status]}</span><button type="button" className="moo-runtime-link" aria-label="关闭历史运行详情" onClick={()=>setHistoryRun(null)}>关闭</button></div><p className="moo-runtime-hint"><code>{historyRun.id.slice(0,8)}</code> · {historyRun.appName} · 版本 {historyRun.appVersion?`v${historyRun.appVersion}`:'未记录（旧运行）'} · 累计 {historyRun.eventCount} 条{historyRun.status==='closed'?' · 会话已关闭':''}</p>{!historyRun.events.length&&<p className="moo-runtime-empty-note">该会话没有保留的事件。</p>}{[...historyRun.events].reverse().map(event=>event.rules.length?event.rules.map((rule,index)=><PersistedEvent key={`history-${event.id}-${rule.ruleId}-${index}`} event={event} rule={rule} ruleCount={event.rules.length} hasTable={false} canQuery={false} historical/>):<PersistedEvent key={`history-${event.id}`} event={event} rule={null} ruleCount={0} hasTable={false} canQuery={false} historical/>)}<p className="moo-runtime-hint">历史详情仅用于证据核对，不会在当前运行会话重放规则，也不会修改业务数据。</p></div>}
   </aside>
   <div className="moo-runtime-main">
    {runError&&<div className="moo-runtime-banner moo-runtime-banner--error" role="alert">{runError}</div>}
    {notice&&<div className={`moo-runtime-banner moo-runtime-banner--${notice.kind}`} role="status"><span>{notice.text}</span><button type="button" className="moo-runtime-link" onClick={()=>setNotice(null)} aria-label="关闭提示">×</button></div>}
    {capError&&<div className="moo-runtime-banner moo-runtime-banner--error" role="alert">能力读取失败：{capError}</div>}
    {!binding&&<div className="moo-runtime-banner moo-runtime-banner--error" role="alert">当前页面没有可用的正式动作绑定，无法读取或提交。</div>}
    {formError&&<div className="moo-runtime-banner moo-runtime-banner--error" role="alert">{formError}</div>}
    {proposalError&&!proposal&&<div className="moo-runtime-banner moo-runtime-banner--error" role="alert">{proposalError}</div>}
    {renderProposal()}
    {page.blocks.map(renderBlock)}
    <footer className="moo-runtime-footer"><span>运行时展示与事件编排由已发布应用定义</span><span>写入权威：本体绑定动作 · 人工确认门禁 · 持久化回执</span></footer>
   </div>
  </div>
 </section>;
}
function PersistedEvent({event,rule,ruleCount,hasTable,canQuery,historical=false}:{event:ApplicationRunEvent;rule:ApplicationRunEffect|null;ruleCount:number;hasTable:boolean;canQuery:boolean;historical?:boolean}){
 const detail=!rule?'该触发器当时没有配置处理规则。':rule.effect==='refresh-records'?(event.trigger==='request-failed'?'请求失败后不自动刷新，避免重复失败的请求。':historical?'该历史事件记录了刷新规则；详情只读核对，不重放读取。':hasTable&&canQuery?'已按规则读取当前正式数据表。':'当前没有可用数据表或读取能力，未发起刷新。'):rule.effect==='notice'?(historical?'该历史事件记录了提示规则；详情不重放提示。':'已在运行台显示提示消息。'):historical?'该历史事件记录了提案焦点规则；详情不重放。':'已在运行台定位到提案核对区。';
 return <div className="moo-runtime-event" data-testid="application-runtime-event" data-trigger={event.trigger} data-effect={rule?.effect??'none'}><div><span>{timeText(event.at)} · #{event.seq}</span><strong>{triggerLabel(event.trigger)}</strong><em>{rule?`规则 ${ruleCount} 项`:'已记录'}</em></div><p>{rule?`${effectLabel(rule.effect)}${rule.message?`：${rule.message}`:''}`:'仅记录触发器。'}</p><small>{detail}</small>{event.proposalId&&<small>提案 {event.proposalId.slice(0,8)} · {event.proposalStatus??'状态待核对'}</small>}</div>;
}
