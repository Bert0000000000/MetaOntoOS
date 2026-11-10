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
function UploadIcon(){return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4m0 0 4 4m-4-4L8 8"/><path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/></svg>;}
function ReviewIcon(){return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h9l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M14 3v6h6"/><path d="m9 15 2 2 4-4"/></svg>;}
function NewModelIcon(){return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3 3 8l9 5 9-5-9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/></svg>;}

/**
 * The only ontology model workspace: kernel model versions are opened/edited through one session.
 * With no version open it shows a task-oriented landing page (model version cards + quick entries);
 * with an open model it renders the existing object-centered workbench layout on top of the session.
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
  const [newVersionOpen,setNewVersionOpen]=useState(false);
  const [newVersion,setNewVersion]=useState('');
 const autoOpenedActive=useRef(false);
 useEffect(()=>{const stop=session.subscribe(()=>redraw(value=>value+1));void session.loadDirectory(1,true);return()=>{stop();if(!providedSession)session.dispose();};},[session,providedSession]);
 useEffect(()=>{if(providedSession||typeof window==='undefined')return;return bindModelWorkspaceReloadProtection(session,window);},[session,providedSession]);
 // Object-first entry: when the directory is loaded and the center is not opened through a
 // version choice, land on the active model's object directory instead of a version picker.
 // The active model must be the workspace-bound model used by the platform home/semantic APIs;
 // a directory may contain several model ids with their own active pointers, so the first
 // `active` entry is not a safe choice. The version picker remains one click away (topbar
 // "本体版本") for switching/creating versions.
 useEffect(()=>{
  if(autoOpenedActive.current||directoryOpen||session.snapshot.editor)return;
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
 },[service,directoryOpen,session.snapshot.directory,session.snapshot.directoryBusy,session.snapshot.editor]);
 useEffect(()=>{
  if(initialRecognitionTaskId!==undefined){setRecognitionTaskId(initialRecognitionTaskId);setRecognitionOpen(true);}
  else if(initialRecognitionOpen){setRecognitionTaskId(undefined);setRecognitionOpen(true);}
 },[initialRecognitionTaskId,initialRecognitionOpen]);
 const openRecognition=recognition||onOpenRecognition?()=>{if(!recognition){onOpenRecognition?.();return;}setRecognitionTaskId(undefined);setRecognitionOpen(true);}:undefined;
 const openNewVersion=()=>{if(!workspaceModel){session.create();return;}setNewVersion(/^\d+$/.test(workspaceModel.version)?String(Number(workspaceModel.version)+1):'');setNewVersionOpen(true);};
 const confirmNewVersion=async(event:React.FormEvent)=>{event.preventDefault();if(!workspaceModel)return;if(await session.createVersion(workspaceModel,newVersion.trim())){setNewVersionOpen(false);setDirectoryOpen(false);}};
 const closeRecognition=()=>{setRecognitionOpen(false);setRecognitionTaskId(undefined);clearRecognitionHash();};
 const editor=session.snapshot.editor;
 const content=editor&&!directoryOpen
  ?<OntologyWorkbenchEditor session={session} identityKey={identityKey} initialPage={initialPage} initialTab={initialTab} initialObjectId={initialObjectId} onOpenArchive={onOpenArchive} onOpenDataCenter={onOpenDataCenter} onOpenRecognition={openRecognition} onOpenVersions={()=>setDirectoryOpen(true)} dataPreview={dataPreview} dataCenterImpact={dataCenterImpact}/>
  :<section className="ontology-model-landing" aria-label="本体模型工作区">
   <header className="model-landing-hero">
    <div className="model-landing-hero-copy"><p className="model-eyebrow">NEO4J · 本体定义</p><h1>本体工作台</h1><p className="model-landing-lead">从业务对象出发，维护含义、结构、业务运转与数据对应。选择下方任一本体版本继续建模，或从文件识别开始一个新的业务对象。</p></div>
    <div className="model-landing-hero-actions">{recognition?<button type="button" className="model-primary model-landing-cta" onClick={()=>openRecognition?.()}>上传文档识别</button>:<button type="button" className="model-primary model-landing-cta" disabled title="识别服务尚未接入，无法上传文件。">上传文档识别</button>}<button type="button" className="model-outline model-landing-cta" disabled={!!session.snapshot.pending} onClick={openNewVersion}>{workspaceModel?'新建版本':'新建本体'}</button><button type="button" className="model-outline model-landing-cta" onClick={()=>void session.loadDirectory(1,true)}>刷新目录</button></div>
   </header>
   {newVersionOpen&&workspaceModel&&<form className="model-version-create" onSubmit={confirmNewVersion} aria-label="新建本体版本">
     <h3>新建版本</h3><p>本体 <strong>{workspaceModel.modelId}</strong> 保持不变；内容复制当前版本 {workspaceModel.version}，保存后显式发布。</p>
     <label>新版本标识<input autoFocus name="new-version" maxLength={128} value={newVersion} onChange={event=>setNewVersion(event.target.value)} placeholder="例如：23"/></label>
     <div className="model-landing-hero-actions"><button type="submit" className="model-primary model-landing-cta" disabled={!newVersion.trim()||!!session.snapshot.busy}>创建版本</button><button type="button" className="model-outline model-landing-cta" onClick={()=>setNewVersionOpen(false)}>取消</button></div>
     {session.snapshot.error&&<p role="alert" className="model-error">{session.snapshot.error}</p>}
    </form>}
    <div className="model-landing-grid">
    <main className="model-landing-panel model-landing-versions model-workspace-main" aria-label="本体版本" aria-busy={!!session.snapshot.busy}>
     <header className="model-landing-panel-head"><div><h2>本体版本</h2><p>内核本体版本：已发布版本只读，草稿可继续编辑；新版本请复制后发布。</p></div></header>
     {session.snapshot.error&&<p role="alert" className="model-error">{session.snapshot.error}</p>}
     {session.snapshot.notice&&<p role="status" className="model-notice">{session.snapshot.notice}</p>}
     {session.snapshot.pending&&<section className="model-pending" aria-label="操作核对"><strong>{session.snapshot.pending.phase==='committed'?'提交已确认，读回待恢复':session.snapshot.pending.phase==='unknown'?'提交结果尚未确认':'正在提交'}</strong><p>操作标识 <code>{session.snapshot.pending.command.operationId}</code></p>{session.snapshot.pending.phase==='unknown'&&<button type="button" disabled={!!session.snapshot.busy} onClick={()=>void session.reconcile()}>核对原操作</button>}{session.snapshot.pending.phase==='committed'&&<button type="button" disabled={!!session.snapshot.busy} onClick={()=>void session.readCommitted()}>重新读取已提交修订</button>}</section>}
     {session.snapshot.busy==='read'&&<p role="status" className="model-landing-loading">正在读取本体定义…</p>}
     <ModelVersionDirectory directory={session.snapshot.directory} workspaceModel={workspaceModel} busy={session.snapshot.directoryBusy} error={session.snapshot.directoryError} disabled={!!session.snapshot.pending} onOpen={key=>{setDirectoryOpen(false);void session.open(key);}} onPage={page=>void session.loadDirectory(page)} onRefresh={()=>void session.loadDirectory(1,true)}/>
     <p className="model-landing-note">从一个模型开始：选择本体版本打开对象工作台；已发布版本与指定修订历史均只读，编辑前请复制新版本。</p>
    </main>
    <div className="model-landing-side" aria-label="快速开始">
     <section className="model-landing-card model-landing-card-upload">
      <span className="model-landing-card-icon" aria-hidden="true"><UploadIcon/></span>
      <h3>从文件识别开始</h3>
      <p>上传 Excel / CSV / Word / PDF 台账，识别业务对象、属性与来源证据，再逐条审核采纳。</p>
      {recognition?<button type="button" className="model-primary model-landing-card-action" onClick={()=>openRecognition?.()}>上传文档识别</button>:<button type="button" className="model-outline model-landing-card-action" disabled title="识别服务尚未接入，无法上传文件。">上传文档识别</button>}
      <small>{recognition?'支持 .xlsx/.csv/.docx/.pdf · 1–4 个文件 · 合计 ≤16 MiB':'识别服务尚未接入，当前无法上传文件。'}</small>
     </section>
     <section className="model-landing-card">
      <span className="model-landing-card-icon" aria-hidden="true"><ReviewIcon/></span>
      <h3>识别候选审核</h3>
      <p>查看识别任务的文件、候选定义与来源证据，确认后经内核命令写入本体版本变更 draft。</p>
      {recognition?<button type="button" className="model-outline model-landing-card-action" onClick={()=>openRecognition?.()}>识别候选审核</button>:<button type="button" className="model-outline model-landing-card-action" disabled title="识别服务尚未接入。">识别候选审核</button>}
     </section>
     <section className="model-landing-card">
      <span className="model-landing-card-icon" aria-hidden="true"><NewModelIcon/></span>
      <h3>{workspaceModel?'新建版本':'新建本体'}</h3>
      <p>{workspaceModel?'在同一个本体下复制当前内容，输入新版本标识，保存后显式发布。':'从空本体开始定义对象类型、属性与关系，保存后经发布校验成为当前生效版本。'}</p>
      <button type="button" className="model-outline model-landing-card-action" disabled={!!session.snapshot.pending} onClick={openNewVersion}>{workspaceModel?'新建版本':'新建本体'}</button>
     </section>
    </div>
   </div>
  </section>;
 return <>{content}{recognitionOpen&&<RecognitionToolPanel service={recognition} kernel={service} taskId={recognitionTaskId} onClose={closeRecognition}/>}</>;
}
