import React,{useEffect,useMemo,useState,useSyncExternalStore} from 'react';
import type {ObjectFilter,ObjectQueryResult} from '../../contracts/object-query.mjs';
import type {OntologyModel,OntologyObject} from '../../contracts/ontology.ts';
import type {ApplicationService,ApplicationAuthoringService,ApplicationRuntimeService,ApplicationCapability,ApplicationList,ApplicationSelection,ProposalInput} from '../../contracts/application.mjs';
import type {OntologyKernelService} from '../../contracts/ontology-kernel.ts';
import {activeKernelModelMessage,loadActiveKernelModel} from '../../services/ontology-kernel-active.ts';
import type {ActionDefinition,FlowDefinition} from '../../contracts/ontology-modeling.ts';
import type {ObjectQueryService} from '../../services/http-object-query-service';
import {formalObjectReleases} from '../../services/object-publication';
import {ApplicationWorkflow,type ApplicationWorkflowState} from './application-workflow';
import {PlatformValueInput} from '../ontology/RuntimeDefinitionEditor';
import {ApplicationListReader} from './application-list';
import {ApplicationCenter,APPLICATION_RUNTIME_RESUME_KEY} from './ApplicationCenter';
import {removeRuntimeDeepLink,runtimeAppIdFromSearch} from '../../contracts/application-link.mjs';
const statuses:Record<string,string>={pending:'待人工确认',confirmed:'已确认，待显式执行',succeeded:'执行成功（持久化回执）',failed:'执行失败（持久化回执）',compensated:'已补偿（已回退业务值，持久化回执）',unknown:'结果未知'};
const printable=(v:unknown)=>typeof v==='string'?v:JSON.stringify(v);
/** Column headers stay readable; the internal id is exposed as a tooltip, never as visible text. */
export function fieldHeaderName(field:{id:string;name?:string}){return field.name||field.id;}
/** Empty aggregates are hidden instead of printing a bare {}. */
export function sumsText(sums:Record<string,string|number>|undefined){const entries=Object.entries(sums??{});return entries.length?'精确合计：'+entries.map(([id,value])=>`${id}=${value}`).join('；'):'';}
const errorText=(e:unknown)=>e instanceof Error?e.message:'请求未完成，请重新读取。';
export type CapabilityLevel='ready'|'attention'|'blocked';
export interface CapabilityGuidance {level:CapabilityLevel;title:string;hint:string;code:string;center?:'SHARED'}
export type CapabilitySignal=Pick<ApplicationCapability,'status'|'code'>;
/** Turn a capability technical code into an actionable explanation; the raw code stays secondary. */
export function capabilityGuidance(capability:CapabilitySignal|undefined):CapabilityGuidance {
 if(!capability)return {level:'attention',title:'正在读取动作能力',hint:'读取完成后这里会说明当前动作可以做什么、还缺什么。',code:'CAPABILITY_PENDING'};
 if(capability.status==='executable')return {level:'ready',title:'可执行（须人工确认）',hint:'生成待确认提案后，由确认组成员核对目标与变更并明确确认，再显式执行。',code:capability.code};
 if(capability.status==='queryable')return {level:'attention',title:'可以查询，但尚不能生成提案',hint:'该动作只有定义，尚未注册执行能力；需执行方注册后才能生成待确认提案。',code:capability.code};
  if(capability.status==='definition-only')return {level:'attention',title:'尚未绑定可读取的数据',hint:'请先为本体绑定来源数据并确认映射，再生成待确认提案。',code:capability.code};
 if(capability.code==='APPLICATION_POLICY_UNAVAILABLE')return {level:'blocked',title:'执行策略未发布或未覆盖当前动作',hint:'请先到「共享配置 · 执行策略」发布覆盖当前动作的策略，再重新读取并重试。',code:capability.code,center:'SHARED'};
 if(capability.code==='APPLICATION_IDENTITY_UNAVAILABLE')return {level:'blocked',title:'来源对象身份不可用',hint:'请核对对象绑定与来源身份，处理后重新读取。',code:capability.code};
 return {level:'blocked',title:'当前动作暂不可用',hint:'请按技术码核对共享配置中的执行策略、授权和来源绑定，处理后重新读取。',code:capability.code};
}
/** Visible reason for the disabled proposal button; executable actions have none. */
export function proposeDisabledReason(capability:ApplicationCapability|null|undefined):string|undefined {
 if(!capability)return '正在读取动作能力；读取完成后才能判断能否生成待确认提案。';
 if(capability.status==='executable')return undefined;
 if(capability.status==='queryable')return '该动作只有定义，尚未注册执行能力；需执行方注册后才能生成待确认提案。';
 if(capability.status==='definition-only')return '该动作尚未绑定可读取的数据；需先绑定来源数据后才能生成待确认提案。';
 return '当前动作未开放执行；请先按上方说明处理执行策略或权限限制后重试。';
}
export const PROPOSE_REASON_ID='application-propose-reason';
/** A list read can fail before any selection exists; reuse the same actionable policy guidance. */
export function listErrorGuidance(error:Error):CapabilityGuidance {
 const code=(error as Error&{code?:string}).code||'APPLICATION_REQUEST_REJECTED';
 return capabilityGuidance({status:'unavailable',code});
}
export function CapabilityNotice({guidance,provider,detail,onOpenCenter,testId='application-capability',role,collapseCode=false}:{guidance:CapabilityGuidance;provider?:string;detail?:string;onOpenCenter?:(center:'SHARED')=>void;testId?:string;role?:'alert';collapseCode?:boolean}){
 return <section className={`moo-app-capability moo-app-capability--${guidance.level}`} data-testid={testId} data-level={guidance.level} data-code={guidance.code} aria-live="polite" role={role}>
  <p className="moo-app-capability-title">{guidance.title}</p>
  <p className="moo-app-capability-hint">{guidance.hint}</p>
  {detail&&<p className="moo-app-capability-detail">{detail}</p>}
  {collapseCode?<details className="moo-app-capability-code"><summary>技术详情</summary><p>技术码 <code title={guidance.code}>{guidance.code}</code>{provider&&<> · 执行能力 {provider}</>}</p></details>:<p className="moo-app-capability-code">技术码 <code title={guidance.code}>{guidance.code}</code>{provider&&<> · 执行能力 {provider}</>}</p>}
  {guidance.center==='SHARED'&&(onOpenCenter?<button type="button" className="moo-app-capability-link" onClick={()=>onOpenCenter('SHARED')}>前往共享配置 · 执行策略</button>:<p className="moo-app-capability-path">请从侧边栏进入「共享配置」，打开「执行策略」页签。</p>)}
 </section>;
}
export function CapabilityBadge({capability,onOpenCenter}:{capability?:ApplicationCapability|null;onOpenCenter?:(center:'SHARED')=>void}){
 const guidance=capabilityGuidance(capability??undefined);
 return <CapabilityNotice guidance={guidance} provider={capability?.provider} onOpenCenter={onOpenCenter}/>;
}
export function ActionBar({capability,busy,onQuery,onPropose}:{capability:ApplicationCapability|null;busy:boolean;onQuery:()=>void;onPropose:()=>void}){
 const reason=proposeDisabledReason(capability);
 return <div className="moo-app-actions">
  <button disabled={busy||!capability||!['queryable','executable'].includes(capability.status)} onClick={onQuery}>查询完整匹配结果</button>
  <button data-testid="application-propose" aria-describedby={reason?PROPOSE_REASON_ID:undefined} disabled={busy||capability?.status!=='executable'} onClick={onPropose}>生成待确认提案</button>
  {reason&&<p role="note" id={PROPOSE_REASON_ID} className="moo-app-action-reason">{reason}</p>}
 </div>;
}
const eligibilityReasons:Record<string,string>={APPLICATION_TERMINAL:'提案已完成，不能重复确认、执行或补偿。',HUMAN_CONFIRMATION_REQUIRED:'核对目标和变更后，由确认组成员明确确认。',EXPLICIT_EXECUTION_REQUIRED:'已收到人工确认；执行前仍会重新核验当前权限和目标状态。',EXPLICIT_COMPENSATION_REQUIRED:'执行成功；如业务需要回退，可显式补偿。补偿前会核对目标仍是被执行后的值。',APPLICATION_CONFIRM_GROUP_REQUIRED:'当前账号不在提案要求的人工确认组。',APPLICATION_CONFIRMING_ACCOUNT_REQUIRED:'须由实际确认此提案的账号执行或补偿。',APPLICATION_REFRESH_REQUIRED:'提案状态已有变化，请重新读取当前提案。',APPLICATION_HUMAN_REQUIRED:'此操作需要真实人工账号确认。',APPLICATION_PROPOSAL_EXPIRED:'提案已过期，请重新生成提案。',APPLICATION_CONFIRMATION_EXPIRED:'人工确认已过期，请重新核对并生成提案。',APPLICATION_NOT_COMPENSABLE:'只有执行成功的提案可以补偿；失败回执已保留且未写业务值。'};
interface ReviewDefinitions {fields:Record<string,string>;preconditions:ObjectFilter[]}
export function proposalDefinitions(model:OntologyModel|null,selection:ApplicationSelection|undefined):ReviewDefinitions|undefined {
 if(!model||!selection)return;const release=formalObjectReleases(model,selection.objectId).find(r=>r.version===selection.version),object=(release?.snapshot.objects as OntologyObject[]|undefined)?.find(o=>o.id===selection.objectId),action=(release?.snapshot.actions as ActionDefinition[]|undefined)?.find(a=>a.id===selection.actionId);
 if(!object||!action)return;return {fields:Object.fromEntries(object.properties.map(p=>[p.id,p.name])),preconditions:action.execution?.preconditions??[]};
}
function recordName(key:string,fields:Record<string,string>){try{const values=JSON.parse(key);if(Array.isArray(values)&&values.every(t=>Array.isArray(t)&&t.length===3&&fields[t[0]]))return values.map(t=>`${fields[t[0]]}：${String(t[2])}`).join(' / ');}catch{}return '业务身份（请展开技术证据核对）';}
/** Business label for a persisted business-identity tuple; never the raw JSON. */
export function identityValue(key:string|undefined):string|undefined{
 if(!key)return;
 try{const values=JSON.parse(key);if(Array.isArray(values)&&values.length&&values.every(t=>Array.isArray(t)&&t.length===3))return values.map(t=>String(t[2])).join(' / ');}catch{}
 return;
}
/** Absolute time at minute precision: seconds on a demo screen invite the wrong question. */
export function minuteText(value:string|number):string{
 const date=new Date(value);if(Number.isNaN(date.getTime()))return '时间待核对';
 return date.toLocaleString('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
}
/** Remaining time in business words; terminal proposals show when they started instead. */
export function remainingText(expiresAt:string,now=Date.now()):string|undefined{
 const left=Date.parse(expiresAt)-now;if(!Number.isFinite(left))return;
 if(left<=0)return '已到期';
 const minutes=Math.ceil(left/60000);
 if(minutes<60)return `剩余 ${minutes} 分钟`;
 const hours=Math.floor(minutes/60),rest=minutes%60;
 if(hours<24)return rest?`剩余 ${hours} 小时 ${rest} 分`:`剩余 ${hours} 小时`;
 return `剩余 ${Math.floor(hours/24)} 天`;
}
/** The demo identity directory is not exposed to this page yet; show the person, not the login id. */
const principalLabels:Record<string,string>={'demo-admin':'客户平台负责人','demo-operator':'工作台操作员','demo-planner':'计划员','demo-warehouse':'仓库主管','demo-buyer':'采购专员','demo-viewer':'客户访客'};
export function principalLabel(principalId:string):string{
 const key=principalId.split('@')[0]??principalId;
 return principalLabels[key]??key;
}
/** Display name of the business object/action behind a proposal selection. */
export function proposalSubject(model:OntologyModel|null,selection:{objectId:string;version:string;actionId:string}|undefined):{object:string;action:string}|undefined{
 if(!model||!selection)return;
 const release=formalObjectReleases(model,selection.objectId).find(r=>r.version===selection.version);
 const object=(release?.snapshot.objects as OntologyObject[]|undefined)?.find(o=>o.id===selection.objectId);
 const action=(release?.snapshot.actions as ActionDefinition[]|undefined)?.find(a=>a.id===selection.actionId);
 if(!object)return;
 return {object:object.name||object.id,action:action?.name||'业务动作'};
}
/** Missing before-values (older proposals or unreadable sources) must not print a bare `null`. */
export function beforeDisplay(before:Record<string,unknown>|undefined,id:string):{text:string;missing:boolean}{
 const raw=before?.[id];
 if(raw===undefined||raw===null)return {text:'—',missing:true};
 return {text:printable(raw),missing:false};
}
export function ProposalDetail({state,definitions,onConfirm,onExecute,onCompensate,onRefresh}:{state:ApplicationWorkflowState;definitions?:ReviewDefinitions;onConfirm:()=>void;onExecute:()=>void;onCompensate?:()=>void;onRefresh:()=>void}){
 const p=state.view?.proposal,e=state.view?.eligibility;
 const fields=definitions?.fields??{},condition=(filters:ObjectFilter[])=>filters.map(f=>`${fields[f.propertyId]??f.propertyId} ${({eq:'=',gt:'>',gte:'>=',lt:'<',lte:'<='})[f.op]} ${String(f.value)}`).join(' 且 ');
 const actionable=p&&['pending','confirmed'].includes(p.status);
 const expired=actionable&&!state.unknown&&!state.busy&&(Date.parse(p.expiresAt)<=Date.now()||p.confirmation&&Date.parse(p.confirmation.expiresAt)<=Date.now());
 return <section className="moo-app-detail" aria-busy={state.busy}>
  <h2>提案与执行证据</h2>{state.busy&&<p role="status">正在读取当前提案…</p>}
  {state.error&&<div role="alert"><p>{state.unknown?'执行结果未知；先重新读取，仍待执行时使用原幂等键恢复。':state.error.message}</p>{state.error.code&&<details className="moo-app-technical-inline"><summary>技术详情</summary><code>{state.error.code}</code></details>}</div>}
  <button type="button" disabled={!state.id||state.busy} onClick={onRefresh}>重新读取提案与回执</button>
  {!p?<p>请选择提案。新提案或切换账号后须重新读取。</p>:<>
   <p className="moo-app-status" data-testid="application-proposal-status">{actionable&&state.unknown?'执行结果未知，请先读取提案与回执':actionable&&state.busy?'当前操作处理中，请等待读取结果':expired?'已过期，需重新发起提案':statuses[p.status]}</p>
   <dl><dt>正式版本 / 提案修订</dt><dd>v{p.request.version} · 提案修订 {p.revision}</dd><dt>待核对目标</dt><dd>{p.targets.length} 条{p.amount==='0'?' · 不涉及金额':` · 精确金额 ${p.amount}`}</dd><dt>发起身份</dt><dd>{principalLabel(p.proposer.principalId)} · {p.proposer.invocation==='agent'?'Agent 发起':'人工发起'}</dd><dt>确认组</dt><dd>{e?.confirmGroupId}</dd><dt>提案到期</dt><dd className="moo-app-expiry">{minuteText(p.expiresAt)}{actionable&&!state.unknown&&!state.busy?` · ${remainingText(p.expiresAt)??'到期时间待核对'}`:''}</dd></dl>
   {!definitions&&<p role="alert">尚未读取提案固定正式版本的字段名称，暂不能人工审阅或决策。</p>}
   <h3>目标筛选条件（AND）</h3><p>{condition(p.request.filters)||'全部记录'}</p>{!!definitions?.preconditions.length&&<p>动作前置条件：{condition(definitions.preconditions)}</p>}
   <p className="moo-app-diff-fields">对比字段：{[...new Set(p.targets.flatMap(t=>Object.keys(t.after).map(id=>fields[id]??id)))].join('、')||'暂无变更字段'}</p>
   <div className="moo-app-scroll"><table><thead><tr><th>业务记录</th><th>变更前</th><th>变更后</th></tr></thead><tbody>{p.targets.map(t=>{const ids=Object.keys(t.after),multiple=ids.length>1;return <tr key={t.businessIdentityKey}><td>{recordName(t.businessIdentityKey,fields)}<small> · 提案基准修订 {t.revision}</small></td><td>{ids.map(id=>{const before=beforeDisplay(t.before,id);return <p key={id}>{multiple?`${fields[id]??id}：`:''}{before.missing?<span className="moo-app-missing" title="该值未在提案基准修订中读取">—<small>未读取</small></span>:before.text}</p>;})}</td><td>{ids.map(id=><p key={id}>{multiple?`${fields[id]??id}：`:''}<strong>{printable(t.after[id])}</strong></p>)}</td></tr>;})}</tbody></table></div>
   {p.confirmation&&<p>确认人：{principalLabel(p.confirmation.principalId)} · {minuteText(p.confirmation.at)}，确认到期 {minuteText(p.confirmation.expiresAt)}</p>}
   <p className="moo-app-eligibility">{eligibilityReasons[e?.code??'']??'当前操作暂不可用，请重新读取提案核对资格。'}</p><div className="moo-app-actions"><button type="button" data-testid="application-confirm" disabled={!definitions||state.busy||state.unknown||!!expired||!e?.canConfirm} onClick={onConfirm}>人工确认当前提案</button><button type="button" data-testid="application-execute" disabled={!definitions||state.busy||state.unknown||!!expired||!e?.canExecute} onClick={onExecute}>显式执行已确认提案</button>{p.status==='succeeded'&&<button type="button" data-testid="application-compensate" disabled={!definitions||state.busy||state.unknown||e?.canCompensate!==true} onClick={onCompensate}>显式补偿并回退业务值</button>}</div>
   <p>提案和确认只保存决策证据。业务状态以执行回执及重新查询为准。</p>
   {p.result&&<section data-testid="application-receipt"><h3>持久化执行回执</h3><p>{p.result.errorCode?'失败：'+p.result.errorCode:`实际更新 ${p.result.changes.length} 条`} · {new Date(p.result.finishedAt).toLocaleString('zh-CN')}</p><p>回执 ID：<code>{p.result.executionId}</code></p></section>}
    {p.compensation&&<section data-testid="application-compensation-receipt"><h3>持久化补偿回执</h3><p>已回退 {p.compensation.reverted.length} 条 · {new Date(p.compensation.finishedAt).toLocaleString('zh-CN')}</p><p>回执 ID：<code>{p.compensation.executionId}</code></p></section>}
   <h3>不可变审计</h3><ol>{state.view!.audit.map(a=><li key={a.id}>{({proposed:'生成提案',confirmed:'人工确认',succeeded:'执行成功',failed:'执行失败',compensated:'已补偿'})[a.event]??a.event} · {a.actorId} · {a.invocation==='agent'?'Agent':'人工'} · {new Date(a.at).toLocaleString('zh-CN')}{a.errorCode&&` · ${a.errorCode}`}</li>)}</ol>
   <details className="moo-app-technical"><summary>技术证据：原始条件、身份、摘要、版本与审计</summary><p>提案 ID：{p.id}</p><p>digest：{p.digest}</p><pre>{JSON.stringify({request:p.request,pins:p.pins,targets:p.targets,proposer:p.proposer,confirmation:p.confirmation,result:p.result,compensation:p.compensation,audit:state.view!.audit,eligibility:e},null,2)}</pre></details>
  </>}
 </section>;
}
interface ProposalCardSummary{identity?:string;change?:string;proposer?:string}
/**
 * One proposal card. The list contract only carries selection/counts, so the card
 * reads its own proposal once to show the business record and before→after
 * values. A failed enrichment falls back to the business object name and target
 * count; it never falls back to the technical object id.
 */
export function ProposalCard({service,item,model,now,selected,onSelect}:{service:ApplicationService;item:ApplicationList['items'][number];model:OntologyModel|null;now:number;selected:boolean;onSelect:()=>void}){
 const [loaded,setLoaded]=useState<{key:string;value:ProposalCardSummary|null}|null>(null);
 const key=`${item.id}@${item.revision}`;
 useEffect(()=>{
  const abort=new AbortController();let active=true;
  void service.read(item.id,abort.signal).then(view=>{
   if(!active)return;
   const p=view.proposal,fields=proposalDefinitions(model,p.request)?.fields??{},target=p.targets[0];
   const reverted=p.status==='compensated'?p.compensation?.reverted?.[0]?.values:undefined;
   const ids=Object.keys(target?.after??{}),changes=ids.slice(0,2).map(id=>{const before=beforeDisplay(target?.before,id);const back=reverted&&Object.hasOwn(reverted,id)?` → ${printable(reverted[id])}`:'';return `${fields[id]??id} ${before.missing?'—':before.text} → ${printable(target!.after[id])}${back}`;});
   setLoaded({key,value:{identity:identityValue(target?.businessIdentityKey),change:changes.join('；')||undefined,proposer:principalLabel(p.proposer.principalId)}});
  }).catch(()=>{if(active)setLoaded({key,value:null});});
  return()=>{active=false;abort.abort();};
 },[service,item.id,item.revision,key,model]);
 const summary=loaded?.key===key?loaded.value:null,subject=proposalSubject(model,item.selection),actionable=item.status==='pending'||item.status==='confirmed';
 return <button type="button" className="moo-app-list-item moo-app-list-card" data-status={item.status} data-testid={`application-proposal-${item.id}`} aria-pressed={selected} onClick={onSelect}>
  <strong>{statuses[item.status]}</strong>
  <span className="moo-app-list-title">{subject?subject.object:'业务提案'}</span>
  {subject&&<span className="moo-app-list-action">{subject.action}</span>}
  <span className="moo-app-list-meta">{summary?.identity?`记录 ${summary.identity}`:`目标 ${item.targetCount} 条记录`}{summary?.change?` · ${summary.change}`:''}</span>
  <span className="moo-app-list-meta">{summary?.proposer?`${summary.proposer}发起 · `:''}{actionable?`${remainingText(item.expiresAt,now)??'到期时间待核对'} · 到期 ${minuteText(item.expiresAt)}`:`发起于 ${minuteText(item.createdAt)}`}</span>
  <small>提案号 {item.id.slice(0,8)}</small>
 </button>;
}
export function AppPage({service,kernel,query,onOpenCenter}:{service:ApplicationService;kernel:OntologyKernelService;query:ObjectQueryService;onOpenCenter?:(center:'SHARED')=>void}){
 const workflow=useMemo(()=>new ApplicationWorkflow(service),[service]),state=useSyncExternalStore(workflow.subscribe,workflow.getSnapshot,workflow.getSnapshot);
  const [tab,setTab]=useState<'proposals'|'apps'>(()=>{
   if(typeof window!=='undefined'&&runtimeAppIdFromSearch(window.location.search))return 'apps';
   try{return typeof window!=='undefined'&&window.sessionStorage.getItem(APPLICATION_RUNTIME_RESUME_KEY)?'apps':'proposals';}catch{return 'proposals';}
  });
 const [model,setModel]=useState<OntologyModel|null>(null),[modelMeta,setModelMeta]=useState<{modelId:string;version:string}|null>(null),[error,setError]=useState(''),[selectionKey,setSelectionKey]=useState(''),[capability,setCapability]=useState<ApplicationCapability|null>(null);
 const listReader=useMemo(()=>new ApplicationListReader(service),[service]),listState=useSyncExternalStore(listReader.subscribe,listReader.getSnapshot,listReader.getSnapshot),list=listState.value,listBusy=listState.busy,listError=listState.error;
 const [refresh,setRefresh]=useState(0);
 const [filters,setFilters]=useState<ObjectFilter[]>([]),[parameters,setParameters]=useState<Record<string,string|boolean>>({}),[result,setResult]=useState<ObjectQueryResult|null>(null),[busy,setBusy]=useState(false),[createKey,setCreateKey]=useState(()=>crypto.randomUUID());
 const [clock,setClock]=useState(0);
 const options=useMemo(()=>model?formalObjectReleases(model).filter(r=>!r.deleted).flatMap(r=>(r.snapshot.actions as ActionDefinition[]).flatMap(a=>{
  const flows=(r.snapshot.flows as FlowDefinition[]).filter(f=>f.steps?.some(s=>s.actionId===a.id));return flows.map(f=>({key:JSON.stringify([r.objectId,r.version,a.id,f.id]),selection:{objectId:r.objectId!,version:r.version,actionId:a.id,flowId:f.id},label:`${r.objectName??r.objectId} v${r.version} · ${a.name} · ${f.name}`,object:(r.snapshot.objects as OntologyObject[]).find(o=>o.id===r.objectId),action:a}));})):[],[model]);
 const selected=options.find(o=>o.key===selectionKey),selection=selected?.selection;
 useEffect(()=>{const abort=new AbortController();setModel(null);setModelMeta(null);setError('');loadActiveKernelModel(kernel,abort.signal).then(active=>{if(!abort.signal.aborted){setModel(active.model);setModelMeta({modelId:active.modelId,version:active.version});}}).catch(e=>{if(!abort.signal.aborted)setError(activeKernelModelMessage(e));});return()=>abort.abort();},[kernel]);
 useEffect(()=>{const timer=setInterval(()=>setClock(v=>v+1),1000);return()=>clearInterval(timer);},[]);
 useEffect(()=>()=>workflow.dispose(),[workflow]);
 useEffect(()=>()=>listReader.dispose(),[listReader]);
 useEffect(()=>{const read=()=>{const hash=window.location.hash,match=/^#application-proposal=([a-f0-9-]{36})$/.exec(hash);if(match)void workflow.select(match[1]!);};window.addEventListener('hashchange',read);read();return()=>window.removeEventListener('hashchange',read);},[workflow]);
 useEffect(()=>{void listReader.refresh();},[listReader,refresh,state.view?.proposal.id,state.view?.proposal.revision,state.view?.proposal.status]);
 useEffect(()=>{const abort=new AbortController();setCapability(null);setResult(null);setError('');if(selection)service.capability(selection,abort.signal).then(v=>{if(!abort.signal.aborted)setCapability(v);}).catch(e=>{if(!abort.signal.aborted)setError(errorText(e));});return()=>abort.abort();},[service,selectionKey]);
 const requestKey=JSON.stringify([selectionKey,filters,parameters]);
 useEffect(()=>{setCreateKey(crypto.randomUUID());setResult(null);setError('');setBusy(false);},[requestKey]);
 useEffect(()=>{setFilters([]);setParameters({});},[selectionKey]);
 const [operation,setOperation]=useState<{key:string;kind:'query'|'create';nonce:number}|null>(null);
 useEffect(()=>{if(!operation||operation.key!==requestKey||!selection)return;const abort=new AbortController();setBusy(true);setError('');if(operation.kind==='query')setResult(null);
  const work=operation.kind==='query'?query.query({objectId:selection.objectId,mode:'published',version:selection.version,filters,page:1,pageSize:100,aggregates:selected?.action.execution?.amount.kind==='sum'?[{propertyId:selected.action.execution.amount.propertyId,op:'sum'}]:[]},abort.signal):service.create({...selection,filters,parameters,idempotencyKey:createKey},abort.signal);
  work.then(v=>{if(abort.signal.aborted)return;if('proposal' in v){void workflow.select(v.proposal.id);setRefresh(n=>n+1);}else setResult(v);}).catch(e=>{if(!abort.signal.aborted)setError(errorText(e));}).finally(()=>{if(!abort.signal.aborted)setBusy(false);});return()=>abort.abort();
 },[operation,requestKey,service,query,workflow]);
 const run=(kind:'query'|'create')=>setOperation({key:requestKey,kind,nonce:Date.now()});
 const nextPage=()=>listReader.more();
 return <main className="moo-application" data-testid="application-frontend" data-metaontoos-main="APP" data-clock={clock}>
  <div className="moo-application-content" data-metaontoos-scroll data-metaontoos-input-bounds>
   <header><p>应用中心 · {tab==='apps'?'自建应用':'正式业务操作'}</p><h1>{tab==='apps'?'搭建自己的业务应用':'提案、人工确认与执行'}</h1><p>{tab==='apps'?'从正式对象、动作与流程出发，编排页面、表单与事件；发布后进入运行台，写入仍由人工确认门禁承载。':'从完整查询定位目标，核对差异后明确确认，再执行并读取实际回执。'}</p></header>
   <nav className="moo-app-tabs" aria-label="应用中心视图"><button type="button" aria-pressed={tab==='proposals'} onClick={()=>{if(typeof window!=='undefined'&&runtimeAppIdFromSearch(window.location.search)){try{window.history.replaceState(window.history.state,'',removeRuntimeDeepLink(window.location.href));}catch{/* The visible tab still changes when history is unavailable. */}}setTab('proposals');}}>业务提案</button><button type="button" aria-pressed={tab==='apps'} data-testid="application-center-tab" onClick={()=>setTab('apps')}>我的应用</button></nav>
   {tab==='apps'?<ApplicationCenter service={service as ApplicationService&ApplicationAuthoringService&ApplicationRuntimeService} model={model} modelMeta={modelMeta} query={query} onOpenProposal={id=>{setTab('proposals');void workflow.select(id);}}/>:<>
  <section className="moo-app-compose"><h2>正式动作与查询</h2><label>正式对象版本 / 动作 / 流程<select aria-label="正式动作" value={selectionKey} onChange={e=>{workflow.clear();setSelectionKey(e.target.value);}}><option value="">选择正式动作…</option>{options.map(o=><option key={o.key} value={o.key}>{o.label}</option>)}</select></label>
   {!options.length&&model&&<p>暂无正式动作。请在本体中心定义、核对并发布。</p>}
   {selection&&<CapabilityBadge capability={capability} onOpenCenter={onOpenCenter}/>}
   {selection&&<><h3>结构化 AND 筛选</h3>{filters.map((f,i)=><div className="moo-app-filter" key={i}><select aria-label={`筛选属性 ${i+1}`} value={f.propertyId} onChange={e=>setFilters(old=>old.map((x,n)=>n===i?{...x,propertyId:e.target.value}:x))}><option value="">选择属性</option>{selected?.object?.properties.map(p=><option key={p.id} value={p.id}>{p.name} ({p.id})</option>)}</select><select aria-label={`比较操作 ${i+1}`} value={f.op} onChange={e=>setFilters(old=>old.map((x,n)=>n===i?{...x,op:e.target.value as ObjectFilter['op']}:x))}>{['eq','gt','gte','lt','lte'].map(op=><option key={op} value={op}>{({eq:'=',gt:'>',gte:'>=',lt:'<',lte:'<='})[op]}</option>)}</select><PlatformValueInput label={`筛选值 ${i+1}`} property={selected?.object?.properties.find(p=>p.id===f.propertyId)} model={model!} value={f.value} onChange={value=>setFilters(old=>old.map((x,n)=>n===i?{...x,value}:x))}/><button onClick={()=>setFilters(old=>old.filter((_,n)=>n!==i))}>移除</button></div>)}<button disabled={filters.length>=10} onClick={()=>setFilters(old=>[...old,{propertyId:'',op:'eq',value:''}])}>添加筛选</button>
   {selected?.action.parameters?.map(p=><label key={p.name}>{p.name} ({p.type}){p.type==='boolean'?<select aria-label={`参数 ${p.name}`} value={parameters[p.name]===undefined?'':String(parameters[p.name])} onChange={e=>setParameters(v=>({...v,[p.name]:e.target.value==='true'}))}><option value="">选择</option><option value="true">true</option><option value="false">false</option></select>:<input aria-label={`参数 ${p.name}`} value={String(parameters[p.name]??'')} onChange={e=>setParameters(v=>({...v,[p.name]:e.target.value}))}/>}</label>)}
   <ActionBar capability={capability} busy={busy} onQuery={()=>run('query')} onPropose={()=>run('create')}/></>}
   {busy&&<p role="status">正在请求业务服务…</p>}{error&&<p role="alert">{error}</p>}
   {result&&<section data-testid="application-query-result"><h3>完整查询结果</h3><p>全部 {result.totalRows} 条 · 匹配 {result.matchingCount} 条 · complete=true · 版本 {result.modelVersion}</p>{sumsText(result.sums)?<p>{sumsText(result.sums)}</p>:null}<div className="moo-app-scroll"><table><thead><tr>{result.fields.map(f=><th key={f.id} title={f.id}>{fieldHeaderName(f)}</th>)}</tr></thead><tbody>{result.rows.map(r=><tr key={r.canonicalRowId}>{result.fields.map(f=><td key={f.id}>{printable(r.values[f.id]??null)}</td>)}</tr>)}</tbody></table></div><p>读取于 {result.readAt}。执行后点击查询重新读取。</p></section>}
  </section>
  <div className="moo-app-workspace"><aside><h2>持久化提案</h2><button disabled={listBusy} onClick={()=>setRefresh(v=>v+1)}>刷新提案列表</button>{listBusy&&<p role="status">读取列表…</p>}{listError&&<CapabilityNotice guidance={listErrorGuidance(listError)} detail={listError.message} onOpenCenter={onOpenCenter} testId="application-list-error" role="alert" collapseCode={(listError as Error&{status?:number}).status===403}/>}<div className="moo-app-proposal-list" data-testid="application-proposal-list">{list?.items.map(p=><ProposalCard key={p.id} service={service} item={p} model={model} now={Date.now()} selected={state.id===p.id} onSelect={()=>{void workflow.select(p.id);}}/>)}</div>{list?.nextCursor&&<button disabled={listBusy} onClick={()=>void nextPage()}>读取下一页</button>}</aside><ProposalDetail definitions={proposalDefinitions(model,state.view?.proposal.request)} state={state} onConfirm={()=>void workflow.confirm()} onExecute={()=>void workflow.execute()} onCompensate={()=>void workflow.compensate()} onRefresh={()=>void workflow.recover()}/></div></>}
  </div>
 </main>;
}
