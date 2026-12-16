import React,{useEffect,useRef,useState} from 'react';
import type {OntologyKernelService,ModelKey,ModelRecord} from '../../../contracts/ontology-kernel.ts';
import type {RecognitionService} from '../../../contracts/recognition.ts';
import {ModelWorkspaceSession,bindModelWorkspaceReloadProtection} from './workspace-state.ts';
import {ObjectTypeDirectory} from './ObjectTypeDirectory.tsx';
import {modelError} from './model-messages.ts';
import {TYPE_DIRECTORY_PAGE_SIZE,loadTypeDirectory,type TypeDirectoryListing} from './model-directory.ts';
import {OntologyWorkbenchEditor} from './workbench/OntologyWorkbenchEditor.tsx';
import {RecognitionToolPanel} from './workbench/RecognitionToolPanel.tsx';
import {ontologyDisplayName,objectTypeDisplayName} from './ontology-display.ts';
import type {BusinessPage,ObjectTab} from './workbench/record-templates.ts';
import type {OntologyDataPreviewContent} from '../../data/OntologyObjectDataPreview.tsx';
import type {ModelImpactRender} from '../../../contracts/model-impact-injection.ts';
import {useWorkbenchUI} from '../../../ui/WorkbenchUI.tsx';
import {INVALID_TYPE_IDENTIFIER} from './type-model.ts';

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
 const {Button,Input,Modal}=useWorkbenchUI();
 const owner=useRef({service,identityKey,providedSession,session:providedSession??new ModelWorkspaceSession(service)});
 if(owner.current.service!==service||owner.current.identityKey!==identityKey||owner.current.providedSession!==providedSession)owner.current={service,identityKey,providedSession,session:providedSession??new ModelWorkspaceSession(service)};
 const session=owner.current.session;const [,redraw]=useState(0);
 const [recognitionTaskId,setRecognitionTaskId]=useState(initialRecognitionTaskId);
 const [recognitionOpen,setRecognitionOpen]=useState(Boolean(initialRecognitionOpen||initialRecognitionTaskId));
  // ADR 0024: a new ontology is created from this dialog as its object type, not by filling a
  // container id inside the workbench and then adding a second `object-*` object.
  const [createOpen,setCreateOpen]=useState(false),[createId,setCreateId]=useState(''),[createName,setCreateName]=useState(''),[createError,setCreateError]=useState('');
 const [pendingObjectId,setPendingObjectId]=useState<string|undefined>(undefined);
 const [typeListing,setTypeListing]=useState<{owner:typeof owner;listing?:TypeDirectoryListing;busy:boolean;error?:string}|null>(null);
 const [typePage,setTypePage]=useState(1);
 const [typeDirectoryEpoch,setTypeDirectoryEpoch]=useState(0);
 const [activeSnapshot,setActiveSnapshot]=useState<{record?:ModelRecord;busy:boolean;error?:string}>({busy:true});
 const activeGeneration=useRef(0);
 const loadActiveRef=useRef<()=>Promise<void>>(async()=>{});
 loadActiveRef.current=async()=>{
  const generation=++activeGeneration.current;
  if(!service.activeModel){setActiveSnapshot({busy:false,error:'当前服务不支持读取生效版本。'});return;}
  setActiveSnapshot(current=>({...current,busy:true,error:undefined}));
  try{const value=await service.activeModel();if(generation!==activeGeneration.current)return;setActiveSnapshot({busy:false,record:value??undefined});}
  catch(error){
   if(generation!==activeGeneration.current)return;
   // ADR 0024: a workspace-wide active model is optional. A missing one is the normal type-first
   // state, not an error; every other failure stays visible with its retry.
   if((error as {status?:number}).status===404){setActiveSnapshot({busy:false,record:undefined});return;}
   setActiveSnapshot(current=>({busy:false,record:current.record,error:modelError(error)}));
  }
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
   const items=directory.items;
   // ADR 0024: a deep link may name an object type directly; open that type's active version.
   const direct=items.find(entry=>entry.modelId===initialObjectId&&entry.active);
   let active:ModelKey|undefined=direct?{modelId:direct.modelId,version:direct.version}:undefined;
   const declaredWorkspace=items.some(entry=>typeof entry.workspaceActive==='boolean');
   if(!active){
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
  // The landing is the object-type directory of the current ontology. With a workspace-wide model
  // the hero action opens it; otherwise it creates a new ontology as its own object type through
  // the dialog below (ADR 0024), never by adding a generated `object-*` object in an empty draft.
  const openActiveWorkbench=()=>{const record=activeSnapshot.record;if(!record)return;void session.open({modelId:record.definition.modelId,version:record.definition.version});};
  const openCreateDialog=()=>{setCreateId('');setCreateName('');setCreateError('');setCreateOpen(true);};
  const closeCreateDialog=()=>{setCreateOpen(false);setCreateError('');};
  const confirmCreate=()=>{
   if(canWrite===false||session.snapshot.pending)return;
   if(!session.createType({modelId:createId,name:createName})){setCreateError(session.snapshot.error??INVALID_TYPE_IDENTIFIER);return;}
   setCreateOpen(false);setCreateId('');setCreateName('');setCreateError('');
  };
  const closeRecognition=()=>{setRecognitionOpen(false);setRecognitionTaskId(undefined);clearRecognitionHash();};
  // ADR 0024 fallback: without a workspace-wide model, the landing lists object types (one active
  // version per type) straight from the bounded kernel directory.
  const directory=session.snapshot.directory;
  const editor=session.snapshot.editor;
  const editorOpen=Boolean(editor);
  const directoryRevision=directory?.dataRevision;
  // The kernel directory pages by model VERSION (a type can span a page boundary). The landing is
  // object-type-first, so load the whole bounded directory at one pinned revision and page the
  // grouped type rows here. Never group individual raw pages: that duplicates types at boundaries.
  useEffect(()=>{
   if(!directoryRevision)return;
   const abort=new AbortController();let live=true;const generation=owner;
   setTypeListing(current=>current?.owner===generation?{...current,busy:true,error:undefined}:{owner:generation,busy:true});
   void (async()=>{
    try{
     const listing=await loadTypeDirectory(service,{signal:abort.signal});
     if(!live)return;
     setTypeListing({owner:generation,listing,busy:false});
     setTypePage(page=>Math.min(Math.max(1,page),listing.totalPages));
    }catch(error){
     if(live&&!abort.signal.aborted)setTypeListing({owner:generation,busy:false,error:modelError(error)});
    }
   })();
   return()=>{live=false;abort.abort();};
  },[editorOpen,service,directoryRevision,typeDirectoryEpoch]);
  const currentListing=typeListing?.owner===owner?typeListing:null;
  const typeRows=currentListing?.listing?.rows??[];
  const hiddenInternal=currentListing?.listing?.hiddenInternal??0;
  const totalTypes=currentListing?.listing?.rows.length??0;
  const activeTypeCount=typeRows.filter(row=>row.status==='published'&&row.active).length;
  const draftTypeCount=typeRows.filter(row=>row.status==='draft'||Boolean(row.draftVersion)).length;
  const typeTotalPages=currentListing?.listing?.totalPages??1;
  const clampedTypePage=Math.min(Math.max(1,typePage),typeTotalPages);
 const visibleTypeRows=typeRows.slice((clampedTypePage-1)*TYPE_DIRECTORY_PAGE_SIZE,clampedTypePage*TYPE_DIRECTORY_PAGE_SIZE);
 const typeNames=Object.fromEntries(typeRows.map(row=>[row.modelId,row.objectTypeName||row.modelId]));
  const reloadTypeListing=()=>{setTypeListing(current=>current?{...current,error:undefined,busy:true}:null);void session.loadDirectory(1,true);setTypeDirectoryEpoch(value=>value+1);};
 const content=editor
  ?<OntologyWorkbenchEditor session={session} identityKey={identityKey} initialPage={initialPage} initialTab={initialTab} initialObjectId={pendingObjectId??initialObjectId} onOpenArchive={onOpenArchive} onOpenDataCenter={onOpenDataCenter} onOpenRecognition={openRecognition} dataPreview={dataPreview} dataCenterImpact={dataCenterImpact} canWrite={canWrite} typeNames={typeNames} relationTypes={typeRows.filter(row=>row.status==='published'&&row.active).map(row=>({id:row.modelId,name:row.objectTypeName||row.modelId}))}/>
  :<section className="ontology-model-landing" aria-label="本体列表">
   <header className="model-landing-hero">
    <div className="model-landing-hero-copy"><p className="model-eyebrow">NEO4J · 本体库{activeSnapshot.record?` · ${ontologyDisplayName(activeSnapshot.record.definition.modelId)}`:''}</p><h1>本体列表</h1><p className="model-landing-lead">{activeSnapshot.record?'每个本体是一份独立的业务语义定义，包含自己的属性、语义、关系、动作与数据绑定。列表展示本体库中的对象类型；点开即可编辑，发布时生成本体自己的版本。':'每个对象类型是一份独立的本体，包含自己的属性、语义、关系、动作与数据绑定。列表按类型列出版本；点开即可编辑并发布该类型的新版本。'}</p></div>
    {canWrite===false?<div className="model-landing-hero-actions"><span className="moo-object-tag" data-testid="ontology-landing-readonly">只读身份 · 不能上传或修改本体</span></div>:<div className="model-landing-hero-actions">{recognition?<button type="button" className="model-primary model-landing-cta" onClick={()=>openRecognition?.()}>上传文档识别</button>:<button type="button" className="model-primary model-landing-cta" disabled title="识别服务尚未接入，无法上传文件。">上传文档识别</button>}<button type="button" className="model-outline model-landing-cta" disabled={!!session.snapshot.pending} onClick={activeSnapshot.record?openActiveWorkbench:openCreateDialog} title={activeSnapshot.record?'打开本体工作台；创建版本草稿后可编辑':'新建一个对象类型草稿'}>新建 / 编辑本体</button></div>}
   </header>
   <main className="model-landing-panel model-workspace-main" aria-label="本体列表" aria-busy={!!session.snapshot.busy||activeSnapshot.busy}>
    {session.snapshot.error&&<p role="alert" className="model-error">{session.snapshot.error}</p>}
    {session.snapshot.notice&&<p role="status" className="model-notice">{session.snapshot.notice}</p>}
    {session.snapshot.pending&&<section className="model-pending" aria-label="操作核对"><strong>{session.snapshot.pending.phase==='committed'?'提交已确认，读回待恢复':session.snapshot.pending.phase==='unknown'?'提交结果尚未确认':'正在提交'}</strong><p>操作标识 <code>{session.snapshot.pending.command.operationId}</code></p>{session.snapshot.pending.phase==='unknown'&&<button type="button" disabled={!!session.snapshot.busy} onClick={()=>void session.reconcile()}>核对原操作</button>}{session.snapshot.pending.phase==='committed'&&<button type="button" disabled={!!session.snapshot.busy} onClick={()=>void session.readCommitted()}>重新读取已提交修订</button>}</section>}
    {session.snapshot.busy==='read'&&<p role="status" className="model-landing-loading">正在读取本体定义…</p>}
    {activeSnapshot.record||activeSnapshot.busy||activeSnapshot.error
     ?<ObjectTypeDirectory record={activeSnapshot.record} busy={activeSnapshot.busy} error={activeSnapshot.error} disabled={!!session.snapshot.pending} onOpen={openObject} onRefresh={()=>void loadActiveRef.current()}/>
     :<section className="model-type-list" aria-label="对象类型列表">
      {activeSnapshot.error&&<p className="moo-object-muted" role="status">当前工作区按对象类型读取，不再有跨类型的统一生效版本。</p>}
      {currentListing?.error&&<p role="alert" className="model-error">{currentListing.error}<button type="button" onClick={reloadTypeListing}>重新读取</button></p>}
      {!currentListing?.error&&session.snapshot.directoryError&&<p role="alert" className="model-error">{session.snapshot.directoryError}<button type="button" onClick={reloadTypeListing}>重新读取</button></p>}
      {currentListing?.listing
       ?<>
        <p className="moo-object-muted" role="status">本页 {visibleTypeRows.length} 个对象类型 · 共 {totalTypes} 个{totalTypes>0?`（生效 ${activeTypeCount} 个${draftTypeCount>0?` · 含草稿 ${draftTypeCount} 个`:''}）`:''}{hiddenInternal>0?` · 已隐藏 ${hiddenInternal} 个内部工作副本`:''}</p>
        {visibleTypeRows.length?<ul className="model-object-list" aria-label="可管理的对象类型">{visibleTypeRows.map(row=>{
         const displayName=row.objectTypeName||objectTypeDisplayName(row.modelId),stateLabel=row.status==='published'?(row.active?'当前生效':'已发布'):'草稿';
         return <li key={row.modelId} className="model-object-item"><button type="button" className="model-object-row" title={`${displayName}（${row.modelId}）`} disabled={!!session.snapshot.pending} onClick={()=>void session.open({modelId:row.modelId,version:row.version})}>
          <span className="model-object-name">{displayName}</span>
          <span className="model-object-meta"><span>{stateLabel}</span><span>版本 {row.version} · 内核修订 {row.revision}</span>{displayName!==row.modelId&&<code title="对象类型标识">{row.modelId}</code>}</span>
         </button>{row.draftVersion&&<div className="model-object-draft-row"><span>已保存草稿 {row.draftVersion} · 修订 {row.draftRevision??0}</span><button type="button" className="model-object-draft-open" disabled={!!session.snapshot.pending} onClick={()=>void session.open({modelId:row.modelId,version:row.draftVersion as string})}>打开草稿 {row.draftVersion}</button></div>}</li>;
        })}</ul>:<p role="status">{hiddenInternal>0?'目录中只有内部工作副本，已隐藏；请刷新或检查内核目录。':'目录中没有对象类型。'}</p>}
        {typeTotalPages>1&&<div className="model-type-pager"><button type="button" disabled={currentListing.busy||clampedTypePage<=1} onClick={()=>setTypePage(Math.max(1,clampedTypePage-1))}>上一页</button><span>第 {clampedTypePage} / {typeTotalPages} 页</span><button type="button" disabled={currentListing.busy||clampedTypePage>=typeTotalPages} onClick={()=>setTypePage(Math.min(typeTotalPages,clampedTypePage+1))}>下一页</button></div>}
        </>
        :<p role="status">{currentListing?.busy?'正在汇总对象类型目录…':'正在读取对象类型…'}</p>}
     </section>}
   </main>
  </section>;
  return <>{content}
   {createOpen&&<Modal open title="新建本体" closeLabel="取消新建本体" className="model-dialog" onClose={closeCreateDialog}
    footer={<><Button onClick={closeCreateDialog}>取消</Button><Button variant="primary" disabled={!!session.snapshot.pending} onClick={confirmCreate}>确认创建</Button></>}>
    <h2>新建本体（对象类型）</h2>
    <p>一个本体就是一个对象类型。创建后进入工作台，添加属性后保存并发布该类型自己的版本。</p>
    <label className="moo-object-field">本体标识（对象类型标识）<Input name="type-model-id" autoFocus maxLength={128} value={createId} onChange={event=>setCreateId(event.target.value)} placeholder="例如：ot-accept-0001"/><small>1–128 个 ASCII 字符，不能包含空格、控制字符、% 或路径符号；创建后不可修改。</small></label>
    <label className="moo-object-field">本体名称<Input name="type-model-name" maxLength={120} value={createName} onChange={event=>setCreateName(event.target.value)} placeholder="例如：验收对象"/><small>面向业务的显示名，可使用中文。</small></label>
    {createError&&<p role="alert" className="moo-object-error" data-testid="create-type-error">{createError}</p>}
   </Modal>}
  {recognitionOpen&&<RecognitionToolPanel service={recognition} kernel={service} taskId={recognitionTaskId} onClose={closeRecognition} identityKey={identityKey}/>}
  </>;
 }
