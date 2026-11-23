import React,{useEffect,useRef,useState} from 'react';
import type {OntologyKernelService,ModelKey} from '../../../contracts/ontology-kernel.ts';
import type {RecognitionService} from '../../../contracts/recognition.ts';
import {ModelWorkspaceSession,bindModelWorkspaceReloadProtection} from './workspace-state.ts';
import {ModelVersionDirectory} from './ModelVersionDirectory';
import {OntologyWorkbenchEditor} from './workbench/OntologyWorkbenchEditor.tsx';
import {RecognitionToolPanel} from './workbench/RecognitionToolPanel.tsx';
import type {BusinessPage,ObjectTab} from './workbench/record-templates.ts';
import type {OntologyDataPreviewContent} from '../../data/OntologyObjectDataPreview.tsx';
import type {ModelImpactRender} from '../../../contracts/model-impact-injection.ts';

export interface OntologyModelWorkspaceProps{
 service:OntologyKernelService;
 identityKey?:string;
 session?:ModelWorkspaceSession;
 initialPage?:BusinessPage;
 initialTab?:ObjectTab;
 initialObjectId?:string;
 onOpenArchive?:()=>void;
 onOpenDataCenter?:()=>void;
 onOpenRecognition?:()=>void;
 recognition?:RecognitionService;
 initialRecognitionTaskId?:string;
 initialRecognitionOpen?:boolean;
 dataPreview?:OntologyDataPreviewContent;
 dataCenterImpact?:ModelImpactRender;
}
const clearRecognitionHash=()=>{
 try{if(typeof window!=='undefined'&&/^#ontology-recognition(=|$)/.test(window.location.hash))window.history.replaceState(null,'',window.location.pathname+window.location.search);}catch{/* Hash clearing is optional. */}
};



/**
 * The only ontology model workspace: kernel model versions are opened/edited through one session.
 * With no version open it shows the ontology list (one row per ontology, current effective version);
 * with an open model it renders the existing object-centered workbench layout on top of the session.
 * A plain center visit never auto-opens a model; only explicit object/recognition deep links do.
 *
 * The read-only recognition tool panel is owned here, not by the editor, so a
 * `#ontology-recognition=<taskId>` deep link opens it even before a model version is selected.
 */
export function OntologyModelWorkspace({service,identityKey,initialPage,initialTab,initialObjectId,onOpenArchive,onOpenDataCenter,onOpenRecognition,recognition,initialRecognitionTaskId,initialRecognitionOpen,dataPreview,dataCenterImpact,session:providedSession}:OntologyModelWorkspaceProps){
 const owner=useRef({service,identityKey,providedSession,session:providedSession??new ModelWorkspaceSession(service)});
 if(owner.current.service!==service||owner.current.identityKey!==identityKey||owner.current.providedSession!==providedSession)owner.current={service,identityKey,providedSession,session:providedSession??new ModelWorkspaceSession(service)};
 const session=owner.current.session;const [,redraw]=useState(0);
 const [recognitionTaskId,setRecognitionTaskId]=useState(initialRecognitionTaskId);
 const [recognitionOpen,setRecognitionOpen]=useState(Boolean(initialRecognitionOpen||initialRecognitionTaskId));
 const [directoryOpen,setDirectoryOpen]=useState(false);
 const [workspaceModel,setWorkspaceModel]=useState<ModelKey|undefined>(undefined);
 const autoOpenedActive=useRef(false);
 useEffect(()=>{const stop=session.subscribe(()=>redraw(value=>value+1));void session.loadDirectory(1,true);return()=>{stop();if(!providedSession)session.dispose();};},[session,providedSession]);
 useEffect(()=>{if(providedSession||typeof window==='undefined')return;return bindModelWorkspaceReloadProtection(session,window);},[session,providedSession]);
 // Deep links (an explicit object) still open the workspace model; a plain center visit stays on
 // the ontology list, so opening the center never silently enters an editor.
 useEffect(()=>{
  if(autoOpenedActive.current||directoryOpen||session.snapshot.editor||!initialObjectId)return;
  const directory=session.snapshot.directory;
  if(!directory||session.snapshot.directoryBusy)return;
  let cancelled=false;
  const open=async()=>{
   let active:ModelKey|undefined;
   const items=directory.items;
   const declaredWorkspace=items.some(entry=>typeof entry.workspaceActive==='boolean');
   // The directory can list several per-`modelId` active entries. The explicit workspace marker is
   // the only safe first-screen choice when present; older backends omit it and keep the previous
   // single-active fallback (the workspace adapter is still preferred when it is available).
   const marked=items.find(entry=>entry.workspaceActive===true&&entry.active);
   if(marked)active={modelId:marked.modelId,version:marked.version};
   else if(service.activeModel){
    try{const record=await service.activeModel();if(record)active={modelId:record.definition.modelId,version:record.definition.version};}
    catch{if(cancelled)return;autoOpenedActive.current=true;return;}
   }else if(declaredWorkspace){
    // The workspace model may be on a later page. Walk the bounded directory so a fresh backend
    // still opens the right model even without the single-model adapter.
    for(let page=2;page<=10&&!active;page++){
     const next=await service.models({page,pageSize:20});
     if(cancelled)return;
     const item=next.items.find(entry=>entry.workspaceActive===true&&entry.active);
     if(item)active={modelId:item.modelId,version:item.version};
     if(page>=next.pagination.totalPages)break;
    }
   }else{
    const item=items.find(entry=>entry.active);
    if(item)active={modelId:item.modelId,version:item.version};
   }
   if(cancelled||autoOpenedActive.current)return;
   autoOpenedActive.current=true;
   if(!active)return;
   setWorkspaceModel(active);
   void session.open(active);
  };
  void open();
  return ()=>{cancelled=true;};
 },[initialObjectId,service,directoryOpen,session.snapshot.directory,session.snapshot.directoryBusy,session.snapshot.editor]);
 useEffect(()=>{
  if(initialRecognitionTaskId!==undefined){setRecognitionTaskId(initialRecognitionTaskId);setRecognitionOpen(true);}
  else if(initialRecognitionOpen){setRecognitionTaskId(undefined);setRecognitionOpen(true);}
 },[initialRecognitionTaskId,initialRecognitionOpen]);
 const openRecognition=recognition||onOpenRecognition?()=>{if(!recognition){onOpenRecognition?.();return;}setRecognitionTaskId(undefined);setRecognitionOpen(true);}:undefined;
 const openModel=(key:ModelKey)=>{setWorkspaceModel(key);setDirectoryOpen(false);void session.open(key);};
 const closeRecognition=()=>{setRecognitionOpen(false);setRecognitionTaskId(undefined);clearRecognitionHash();};
 const editor=session.snapshot.editor;
 const content=editor&&!directoryOpen
  ?<OntologyWorkbenchEditor session={session} identityKey={identityKey} initialPage={initialPage} initialTab={initialTab} initialObjectId={initialObjectId} onOpenArchive={onOpenArchive} onOpenDataCenter={onOpenDataCenter} onOpenRecognition={openRecognition} onOpenVersions={()=>setDirectoryOpen(true)} dataPreview={dataPreview} dataCenterImpact={dataCenterImpact}/>
  :<section className="ontology-model-landing" aria-label="本体列表">
   <header className="model-landing-hero">
    <div className="model-landing-hero-copy"><p className="model-eyebrow">NEO4J · 本体定义</p><h1>本体列表</h1><p className="model-landing-lead">选择一个本体进入对象建模，查看当前生效版本与历史修订。已发布版本只读；需要修改已发布内容时，进入工作台后复制出新版本再发布。</p></div>
    <div className="model-landing-hero-actions">{recognition?<button type="button" className="model-primary model-landing-cta" onClick={()=>openRecognition?.()}>上传文档识别</button>:<button type="button" className="model-primary model-landing-cta" disabled title="识别服务尚未接入，无法上传文件。">上传文档识别</button>}<button type="button" className="model-outline model-landing-cta" disabled={!!session.snapshot.pending} onClick={()=>session.create()}>新建本体</button><button type="button" className="model-outline model-landing-cta" onClick={()=>void session.loadDirectory(1,true)}>刷新目录</button></div>
   </header>
   <main className="model-landing-panel model-workspace-main" aria-label="本体列表" aria-busy={!!session.snapshot.busy||!!session.snapshot.directoryBusy}>
    <header className="model-landing-panel-head"><div><p>按本体分组列出内核版本，标注当前生效、最近发布或仅草稿；输入名称可筛选。打开本体后进入对象目录与建模页面。</p></div></header>
    {session.snapshot.error&&<p role="alert" className="model-error">{session.snapshot.error}</p>}
    {session.snapshot.notice&&<p role="status" className="model-notice">{session.snapshot.notice}</p>}
    {session.snapshot.pending&&<section className="model-pending" aria-label="操作核对"><strong>{session.snapshot.pending.phase==='committed'?'提交已确认，读回待恢复':session.snapshot.pending.phase==='unknown'?'提交结果尚未确认':'正在提交'}</strong><p>操作标识 <code>{session.snapshot.pending.command.operationId}</code></p>{session.snapshot.pending.phase==='unknown'&&<button type="button" disabled={!!session.snapshot.busy} onClick={()=>void session.reconcile()}>核对原操作</button>}{session.snapshot.pending.phase==='committed'&&<button type="button" disabled={!!session.snapshot.busy} onClick={()=>void session.readCommitted()}>重新读取已提交修订</button>}</section>}
    {session.snapshot.busy==='read'&&<p role="status" className="model-landing-loading">正在读取本体定义…</p>}
    <ModelVersionDirectory groupByOntology heading="本体列表" directory={session.snapshot.directory} workspaceModel={workspaceModel} busy={session.snapshot.directoryBusy} error={session.snapshot.directoryError} disabled={!!session.snapshot.pending} onOpen={openModel} onPage={page=>void session.loadDirectory(page)} onRefresh={()=>void session.loadDirectory(1,true)}/>
    <p className="model-landing-note">“打开本体”进入列表标注的版本（当前生效、最近发布或仅草稿）；点击某个版本卡片可切换到该版本（已发布版本只读）。需要修改已发布内容时，在工作台内“新建版本”复制后发布。</p>
   </main>
  </section>;
 return <>{content}{recognitionOpen&&<RecognitionToolPanel service={recognition} kernel={service} taskId={recognitionTaskId} onClose={closeRecognition}/>}</>;
}
