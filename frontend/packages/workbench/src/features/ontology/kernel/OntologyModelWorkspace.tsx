import React,{useEffect,useRef,useState} from 'react';
import type {OntologyKernelService,ModelKey,ModelRecord} from '../../../contracts/ontology-kernel.ts';
import type {RecognitionService} from '../../../contracts/recognition.ts';
import {ModelWorkspaceSession,bindModelWorkspaceReloadProtection} from './workspace-state.ts';
import {ObjectTypeDirectory} from './ObjectTypeDirectory.tsx';
import {modelError} from './model-messages.ts';
import {OntologyWorkbenchEditor} from './workbench/OntologyWorkbenchEditor.tsx';
import {RecognitionToolPanel} from './workbench/RecognitionToolPanel.tsx';
import {ontologyDisplayName} from './ontology-display.ts';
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
 /** False only when the current identity has no ontology write capability. */
 canWrite?:boolean;
}
const clearRecognitionHash=()=>{
 try{if(typeof window!=='undefined'&&/^#ontology-recognition(=|$)/.test(window.location.hash))window.history.replaceState(null,'',window.location.pathname+window.location.search);}catch{/* Hash clearing is optional. */}
};



/**
 * The only ontology model workspace: kernel model versions are opened/edited through one session.
 * With no version open it lists 对象类型 (Ontology resources) from the effective snapshot. The
 * ontology itself is the whole artifact and is shown as page identity; object types are not
 * ontologies and own no version. The center has no version-record level at all.
 * With an open model it renders the existing object-centered workbench layout on top of the session.
 * A plain center visit never auto-opens a model; only an explicit row click or object/recognition
 * deep link does.
 *
 * The read-only recognition tool panel is owned here, not by the editor, so a
 * `#ontology-recognition=<taskId>` deep link opens it even before a model version is selected.
 */
export function OntologyModelWorkspace({service,identityKey,initialPage,initialTab,initialObjectId,onOpenArchive,onOpenDataCenter,onOpenRecognition,recognition,initialRecognitionTaskId,initialRecognitionOpen,dataPreview,dataCenterImpact,canWrite,session:providedSession}:OntologyModelWorkspaceProps){
 const owner=useRef({service,identityKey,providedSession,session:providedSession??new ModelWorkspaceSession(service)});
 if(owner.current.service!==service||owner.current.identityKey!==identityKey||owner.current.providedSession!==providedSession)owner.current={service,identityKey,providedSession,session:providedSession??new ModelWorkspaceSession(service)};
 const session=owner.current.session;const [,redraw]=useState(0);
 const [recognitionTaskId,setRecognitionTaskId]=useState(initialRecognitionTaskId);
 const [recognitionOpen,setRecognitionOpen]=useState(Boolean(initialRecognitionOpen||initialRecognitionTaskId));
 const [pendingObjectId,setPendingObjectId]=useState<string|undefined>(undefined);
 const [activeSnapshot,setActiveSnapshot]=useState<{record?:ModelRecord;busy:boolean;error?:string}>({busy:true});
 const activeGeneration=useRef(0);
 const loadActiveRef=useRef<()=>Promise<void>>(async()=>{});
 loadActiveRef.current=async()=>{
  const generation=++activeGeneration.current;
  if(!service.activeModel){setActiveSnapshot({busy:false,error:'当前服务不支持读取生效版本。'});return;}
  setActiveSnapshot(current=>({...current,busy:true,error:undefined}));
  try{const value=await service.activeModel();if(generation!==activeGeneration.current)return;setActiveSnapshot({busy:false,record:value??undefined});}
  catch(error){if(generation!==activeGeneration.current)return;setActiveSnapshot(current=>({busy:false,record:current.record,error:modelError(error)}));}
 };
 const autoOpenedActive=useRef(false);
 useEffect(()=>{const stop=session.subscribe(()=>redraw(value=>value+1));void session.loadDirectory(1,true);return()=>{stop();if(!providedSession)session.dispose();};},[session,providedSession]);
  // The landing lists 对象类型 from the effective snapshot; it is a read-only projection, so a plain
 // center visit never opens the workbench.
 useEffect(()=>{void loadActiveRef.current();return()=>{activeGeneration.current++;};},[service]);
 useEffect(()=>{if(providedSession||typeof window==='undefined')return;return bindModelWorkspaceReloadProtection(session,window);},[session,providedSession]);
 // Deep links (an explicit object) still open the workspace model; a plain center visit stays on
 // the ontology list, so opening the center never silently enters an editor.
 useEffect(()=>{
  if(autoOpenedActive.current||session.snapshot.editor||!initialObjectId)return;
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
   void session.open(active);
  };
  void open();
  return ()=>{cancelled=true;};
 },[initialObjectId,service,session.snapshot.directory,session.snapshot.directoryBusy,session.snapshot.editor]);
 useEffect(()=>{
  if(initialRecognitionTaskId!==undefined){setRecognitionTaskId(initialRecognitionTaskId);setRecognitionOpen(true);}
  else if(initialRecognitionOpen){setRecognitionTaskId(undefined);setRecognitionOpen(true);}
 },[initialRecognitionTaskId,initialRecognitionOpen]);
 const openRecognition=recognition||onOpenRecognition?()=>{if(!recognition){onOpenRecognition?.();return;}setRecognitionTaskId(undefined);setRecognitionOpen(true);}:undefined;
  const openObject=(key:ModelKey,objectId:string)=>{setPendingObjectId(objectId);void session.open(key);};
  // The landing is the object-type directory of the current ontology. Creating another ontology
  // is a multi-ontology action (P1); the honest action here is to open the ontology workbench,
  // where a draft version can be created and object types can be added.
  const openActiveWorkbench=()=>{const record=activeSnapshot.record;if(!record)return;void session.open({modelId:record.definition.modelId,version:record.definition.version});};
 const closeRecognition=()=>{setRecognitionOpen(false);setRecognitionTaskId(undefined);clearRecognitionHash();};
 const editor=session.snapshot.editor;
 const content=editor
  ?<OntologyWorkbenchEditor session={session} identityKey={identityKey} initialPage={initialPage} initialTab={initialTab} initialObjectId={pendingObjectId??initialObjectId} onOpenArchive={onOpenArchive} onOpenDataCenter={onOpenDataCenter} onOpenRecognition={openRecognition} dataPreview={dataPreview} dataCenterImpact={dataCenterImpact} canWrite={canWrite}/>
  :<section className="ontology-model-landing" aria-label="本体列表">
   <header className="model-landing-hero">
    <div className="model-landing-hero-copy"><p className="model-eyebrow">NEO4J · 本体库 · {ontologyDisplayName(activeSnapshot.record?.definition.modelId)}</p><h1>本体列表</h1><p className="model-landing-lead">每个本体是一份独立的业务语义定义，包含自己的属性、语义、关系、动作与数据绑定。列表展示当前发布批次中的 310 个本体；点开即可编辑，发布时生成本体自己的版本。整库 1.0/1.1 是发布批次，不是本体版本。</p></div>
    {canWrite===false?<div className="model-landing-hero-actions"><span className="moo-object-tag" data-testid="ontology-landing-readonly">只读身份 · 不能上传或修改本体</span></div>:<div className="model-landing-hero-actions">{recognition?<button type="button" className="model-primary model-landing-cta" onClick={()=>openRecognition?.()}>上传文档识别</button>:<button type="button" className="model-primary model-landing-cta" disabled title="识别服务尚未接入，无法上传文件。">上传文档识别</button>}<button type="button" className="model-outline model-landing-cta" disabled={!!session.snapshot.pending||!activeSnapshot.record} onClick={openActiveWorkbench} title="打开本体工作台；创建发布批次草稿后可新建本体">新建 / 编辑本体</button></div>}
   </header>
   <main className="model-landing-panel model-workspace-main" aria-label="本体列表" aria-busy={!!session.snapshot.busy||activeSnapshot.busy}>
    {session.snapshot.error&&<p role="alert" className="model-error">{session.snapshot.error}</p>}
    {session.snapshot.notice&&<p role="status" className="model-notice">{session.snapshot.notice}</p>}
    {session.snapshot.pending&&<section className="model-pending" aria-label="操作核对"><strong>{session.snapshot.pending.phase==='committed'?'提交已确认，读回待恢复':session.snapshot.pending.phase==='unknown'?'提交结果尚未确认':'正在提交'}</strong><p>操作标识 <code>{session.snapshot.pending.command.operationId}</code></p>{session.snapshot.pending.phase==='unknown'&&<button type="button" disabled={!!session.snapshot.busy} onClick={()=>void session.reconcile()}>核对原操作</button>}{session.snapshot.pending.phase==='committed'&&<button type="button" disabled={!!session.snapshot.busy} onClick={()=>void session.readCommitted()}>重新读取已提交修订</button>}</section>}
    {session.snapshot.busy==='read'&&<p role="status" className="model-landing-loading">正在读取本体定义…</p>}
    <ObjectTypeDirectory record={activeSnapshot.record} busy={activeSnapshot.busy} error={activeSnapshot.error} disabled={!!session.snapshot.pending} onOpen={openObject} onRefresh={()=>void loadActiveRef.current()}/>
   </main>
  </section>;
 return <>{content}{recognitionOpen&&<RecognitionToolPanel service={recognition} kernel={service} taskId={recognitionTaskId} onClose={closeRecognition}/>}</>;
}
