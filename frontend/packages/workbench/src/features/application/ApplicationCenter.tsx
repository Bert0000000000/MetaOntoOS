import React,{useEffect,useMemo,useState} from 'react';
import type {ApplicationApp,ApplicationAppSummary,ApplicationAuthoringService,ApplicationBuilder,ApplicationRuntimeService,ApplicationService} from '../../contracts/application.mjs';
import type {OntologyModel} from '../../contracts/ontology.ts';
import type {ObjectQueryService} from '../../services/http-object-query-service';
import {copyRuntimeDeepLink,removeRuntimeDeepLink,runtimeAppIdFromSearch} from '../../contracts/application-link.mjs';
import {ApplicationAuthoringPanel} from './ApplicationAuthoringPanel';
import {ApplicationRuntime} from './ApplicationRuntime';

type CenterService=ApplicationService&ApplicationAuthoringService&ApplicationRuntimeService;
type CenterView={kind:'gallery'}|{kind:'studio';appId?:string;nonce:number}|{kind:'runtime';app:ApplicationApp;builder:ApplicationBuilder};
export const APPLICATION_RUNTIME_RESUME_KEY='moo:application-runtime-resume';
const statusName:Record<ApplicationAppSummary['status'],string>={draft:'草稿',published:'已发布',retired:'已退役'};
const errorText=(e:unknown)=>e instanceof Error?e.message:'读取我的应用失败，请重试。';
export function directLinkUnavailableMessage(status:ApplicationAppSummary['status']):string{
 if(status==='published')return '该直达链接对应的应用已发布，但尚未保存可运行的应用定义；请在应用工坊中打开该应用，生成并保存定义后再进入运行台。';
 if(status==='retired')return '该直达链接对应的应用已退役，无法进入运行台。';
 return '该直达链接对应的应用尚未发布，请先在应用工坊中发布。';
}
export function appendUniqueApps(current:ApplicationAppSummary[],incoming:ApplicationAppSummary[]):ApplicationAppSummary[]{
 const known=new Set(current.map(item=>item.id));return [...current,...incoming.filter(item=>!known.has(item.id))];
}
export async function resolveRuntimeResume(service:Pick<CenterService,'runStart'>,app:ApplicationApp):Promise<'runtime'|'unavailable'>{
 if(app.status==='published')return app.builder?'runtime':'unavailable';
 if(app.status==='retired'&&app.builder){
  try{await service.runStart({appId:app.id});return 'runtime';}
  catch(e){if((e as {code?:unknown}|null)?.code==='APPLICATION_APP_RETIRED')return 'unavailable';throw e;}
 }
 return 'unavailable';
}
const timeText=(value:string)=>{const date=new Date(value);return Number.isNaN(date.getTime())?'更新时间待核对':date.toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});};
function savedRun():{appId:string}|null{try{if(typeof window==='undefined')return null;const raw=window.sessionStorage.getItem(APPLICATION_RUNTIME_RESUME_KEY);if(!raw)return null;const parsed=JSON.parse(raw) as {appId?:unknown};return typeof parsed.appId==='string'&&parsed.appId?{appId:parsed.appId}:null;}catch{return null;}}
function rememberRun(appId:string){try{if(typeof window!=='undefined')window.sessionStorage.setItem(APPLICATION_RUNTIME_RESUME_KEY,JSON.stringify({appId}));}catch{/* Storage may be unavailable; explicit back still clears the in-memory view. */}}
function clearRememberedRun(){try{if(typeof window!=='undefined')window.sessionStorage.removeItem(APPLICATION_RUNTIME_RESUME_KEY);}catch{/* ignore unavailable sessionStorage */}}
function directRuntimeApp():string|null{return typeof window==='undefined'?null:runtimeAppIdFromSearch(window.location.search);}
function clearDirectRuntimeUrl(){try{if(typeof window!=='undefined')window.history.replaceState(window.history.state,'',removeRuntimeDeepLink(window.location.href));}catch{/* The remembered run is still cleared even if history is unavailable. */}}
async function copyRuntimeLink(appId:string){const fallback=(text:string)=>{const area=document.createElement('textarea');area.value=text;area.style.position='fixed';area.style.opacity='0';document.body.appendChild(area);area.select();try{return document.execCommand('copy');}finally{area.remove();}};return copyRuntimeDeepLink(window.location.href,appId,typeof navigator==='undefined'?undefined:navigator.clipboard,fallback);}

/**
 * 应用中心的自建应用入口：我的应用画廊、搭建工坊与已发布运行台。
 * 运行台通过正式应用服务创建提案，并在内嵌核对卡完成人工确认、显式执行、补偿与回执核对。
 * 当前运行应用 id 放入 sessionStorage，页面刷新后先恢复运行会话，再恢复最后一个提案与事件轨迹。
 * 复制链接使用只含应用 id 的工作台深链；后端在读取时重新校验归属与发布状态。
 */
export function ApplicationCenter({service,model,modelMeta,query,onOpenProposal}:{service:CenterService;model:OntologyModel|null;modelMeta:{modelId:string;version:string}|null;query:ObjectQueryService;onOpenProposal?:(proposalId:string)=>void}){
 const [view,setView]=useState<CenterView>({kind:'gallery'});
 const [apps,setApps]=useState<ApplicationAppSummary[]>([]),[loading,setLoading]=useState(false),[loadingMore,setLoadingMore]=useState(false),[nextCursor,setNextCursor]=useState<string|null>(null),[openingId,setOpeningId]=useState(''),[error,setError]=useState(''),[reloadKey,setReloadKey]=useState(0);
 const [resuming,setResuming]=useState(()=>directRuntimeApp()!==null||savedRun()!==null);
 const [copyNotice,setCopyNotice]=useState<{appId:string;kind:'success'|'error';text:string}|null>(null);
 const counts=useMemo(()=>({published:apps.filter(item=>item.status==='published').length,draft:apps.filter(item=>item.status==='draft').length,retired:apps.filter(item=>item.status==='retired').length}),[apps]);
 useEffect(()=>{
  if(view.kind!=='gallery')return;
  let active=true;setLoading(true);setError('');
  service.appsList({limit:50}).then(page=>{if(active){setApps(page.items);setNextCursor(page.nextCursor);}}).catch(e=>{if(active)setError(errorText(e));}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
  },[service,view.kind,reloadKey]);
 useEffect(()=>{
  if(!resuming)return;
  const direct=directRuntimeApp(),saved=savedRun(),targetId=direct??saved?.appId;
  if(!targetId){setResuming(false);return;}
  let active=true;setOpeningId(targetId);
  service.appGet(targetId).then(async({app})=>{
   if(!active)return;
   const outcome=await resolveRuntimeResume(service,app);
   if(!active)return;
   if(outcome==='runtime'&&app.builder)setView({kind:'runtime',app,builder:structuredClone(app.builder)});
   else if(direct)setError(directLinkUnavailableMessage(app.status));
   else clearRememberedRun();
  }).catch(e=>{if(!active)return;if(direct)setError(`直达链接的应用未能打开：${errorText(e)}`);else clearRememberedRun();}).finally(()=>{if(active){setResuming(false);setOpeningId('');}});
  return()=>{active=false;};
 },[service,resuming]);

 async function openApp(item:ApplicationAppSummary,action:'edit'|'run'){
  setOpeningId(item.id);setError('');
  try{
   const {app}=await service.appGet(item.id);
   if(directRuntimeApp())clearDirectRuntimeUrl();
   if(action==='run'){
    if(app.status==='published'&&app.builder){rememberRun(app.id);setView({kind:'runtime',app,builder:structuredClone(app.builder)});}
    else setView({kind:'studio',appId:item.id,nonce:Date.now()});
   }else setView({kind:'studio',appId:item.id,nonce:Date.now()});
  }catch(e){setError(errorText(e));}
  finally{setOpeningId('');}
 }
 function createApp(){if(directRuntimeApp())clearDirectRuntimeUrl();setView({kind:'studio',nonce:Date.now()});}
 const backToGallery=()=>{clearRememberedRun();clearDirectRuntimeUrl();setView({kind:'gallery'});setReloadKey(value=>value+1);};
 async function loadMore(){
  if(!nextCursor||loadingMore)return;
  setLoadingMore(true);setError('');
  try{
   const page=await service.appsList({limit:50,after:nextCursor});
    setApps(previous=>appendUniqueApps(previous,page.items));
   setNextCursor(page.nextCursor);
  }catch(e){setError(errorText(e));}
  finally{setLoadingMore(false);}
 }
 async function copyLink(appId:string){
  try{await copyRuntimeLink(appId);setCopyNotice({appId,kind:'success',text:'直达链接已复制；新会话打开后会回到该应用的运行台。'});}
  catch{setCopyNotice({appId,kind:'error',text:'复制未完成，请允许剪贴板访问后重试。'});}
 }

 if(view.kind==='studio')return <ApplicationAuthoringPanel service={service} model={model} modelMeta={modelMeta} query={query} initialAppId={view.appId} onBack={backToGallery} onOpenProposal={onOpenProposal} onOpenRuntime={(app,builder)=>{rememberRun(app.id);setView({kind:'runtime',app,builder});}}/>;
 if(view.kind==='runtime')return <ApplicationRuntime app={view.app} builder={view.builder} model={model} service={service} query={query} onBack={backToGallery} backLabel="返回应用中心"/>;
 if(resuming)return <section className="moo-apps-center" data-testid="application-center-resuming"><div className="moo-apps-loading" role="status">正在恢复上次运行的应用与事件轨迹…</div></section>;

 return <section className="moo-apps-center" data-testid="application-center">
  <div className="moo-apps-hero">
   <div><p className="moo-studio-eyebrow">应用中心 · 自建应用</p><h2>把正式业务动作，搭成自己的应用</h2><p>选择已发布的对象、动作与流程，编排页面、表单、动作入口和事件规则；发布后在运行台里使用。确认、显式执行、补偿与运行轨迹都留在应用内，写入仍然只走正式提案与人工门禁。</p></div>
    <button type="button" className="moo-apps-create" data-testid="application-center-create" onClick={createApp}><span>＋</span><strong>新建应用</strong><small>从正式动作开始搭建</small></button>
  </div>
  <div className="moo-apps-overview"><div><span>{nextCursor?'已加载应用':'全部应用'}</span><strong>{apps.length}{nextCursor?'+':''}</strong></div><div><span>已发布</span><strong>{counts.published}</strong></div><div><span>草稿</span><strong>{counts.draft}</strong></div><div className="moo-apps-guard"><span>业务写入边界</span><strong>提案 → 确认 → 执行</strong></div></div>
  <div className="moo-apps-list-head"><div><h3>我的应用</h3><p>草稿可继续搭建，已发布应用可直接进入运行台，退役应用保留定义供查看与复制。</p></div><button type="button" disabled={loading||!!openingId} onClick={()=>setReloadKey(value=>value+1)}>{loading?'读取中…':'刷新应用列表'}</button></div>
  {error&&<p className="moo-studio-alert" role="alert">{error}</p>}
  {loading&&!apps.length&&<div className="moo-apps-loading" role="status">正在读取我的应用…</div>}
  {!loading&&!error&&!apps.length&&<div className="moo-apps-empty" data-testid="application-center-empty"><span>◇</span><h3>还没有自建应用</h3><p>选一个正式的线性动作，给页面、表单和事件规则起个名字，再发布给使用者。</p><button type="button" onClick={createApp}>开始搭建第一个应用 →</button></div>}
  {!!apps.length&&<div className="moo-apps-grid">{apps.map(item=><article className={`moo-apps-card moo-apps-card--${item.status}`} key={item.id} data-testid="application-center-card" data-status={item.status}>
   <div className="moo-apps-card-top"><span className={`moo-apps-status moo-apps-status--${item.status}`}><i/>{statusName[item.status]}</span><small>修订 {item.revision}</small></div>
   <h3>{item.name}</h3><p className="moo-apps-card-action">正式动作 <strong>{item.actionId}</strong></p><p className="moo-apps-card-object">{item.objectId} <span>·</span> v{item.objectVersion} <span>·</span> 流程 {item.flowId}</p>
   <div className="moo-apps-card-meta"><span>更新于 {timeText(item.updatedAt)}</span><code title={item.id}>{item.id.slice(0,8)}</code></div>
   <div className="moo-apps-card-actions">
    {item.status==='published'&&<button type="button" className="moo-apps-btn-primary" data-testid="application-center-run" disabled={!!openingId} onClick={()=>void openApp(item,'run')}>{openingId===item.id?'打开中…':'打开运行台 →'}</button>}
    {item.status==='draft'&&<button type="button" className="moo-apps-btn-primary" data-testid="application-center-edit" disabled={!!openingId} onClick={()=>void openApp(item,'edit')}>{openingId===item.id?'打开中…':'继续搭建 →'}</button>}
    {item.status!=='draft'&&<button type="button" data-testid="application-center-edit" disabled={!!openingId} onClick={()=>void openApp(item,'edit')}>{item.status==='published'?'查看定义 / 复制':'查看定义'}</button>}
    {item.status==='published'&&<button type="button" data-testid="application-center-copy-link" disabled={!!openingId} onClick={()=>void copyLink(item.id)}>复制直达链接</button>}
   </div>
   {copyNotice?.appId===item.id&&<p role="status" className={`moo-apps-copy-status moo-apps-copy-status--${copyNotice.kind}`}>{copyNotice.text}</p>}
  </article>)}</div>}
  {!!apps.length&&nextCursor&&<div className="moo-apps-more"><button type="button" data-testid="application-center-load-more" disabled={loading||loadingMore} onClick={()=>void loadMore()}>{loadingMore?'加载中…':'加载更多应用'}</button></div>}
  <div className="moo-apps-note"><strong>应用是什么</strong><p>它是正式对象、动作、流程之上的界面与事件编排，不是新的数据库，也不是另一套写入通道。运行事件由后端持久化，刷新、提示与提案定位不会改变业务记录；确认、执行与补偿调用既有正式人工决策接口并保留回执。</p></div>
 </section>;
}
