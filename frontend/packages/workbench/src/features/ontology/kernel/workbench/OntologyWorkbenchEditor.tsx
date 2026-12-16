import React,{useEffect,useRef,useState} from 'react';
import type {OntologyModel,OntologyObject,OntologyProperty} from '../../../../contracts/ontology.ts';
import type {ModelKey} from '../../../../contracts/ontology-kernel.ts';
import {objectDependencies,propertyDependencies} from '../../../../services/ontology-service.ts';
import {normalizeOntologyModel} from '../../../../services/modeling-helpers.ts';
import {useWorkbenchUI} from '../../../../ui/WorkbenchUI.tsx';
import {ObjectEditor} from '../../ObjectEditor';
import {PropertyEditor} from '../../PropertyEditor';
import {ObjectCreation} from '../../ObjectCreation';
import {ObjectDraftInbox} from '../../ObjectDraftInbox';
import {EditRecoveryDialog} from '../../EditRecoveryDialog';
import {previewEditRecovery} from '../../edit-recovery';
import type {OntologyEdit as Edit, EditRecovery} from '../../edit-recovery';
import {resolveObjectSelection} from '../../object-selection';
import {modelIssue} from '../model-messages.ts';
import {snapshotOf,type ModelWorkspaceSession} from '../workspace-state.ts';
import {TYPE_MODEL_DELETE_LOCKED,TYPE_MODEL_SINGLE_OBJECT,isTypeModel} from '../type-model.ts';
import {MemoryObjectDraftStore,blankObject} from './model-draft-store.ts';
import {ObjectDirectoryPage} from './ObjectDirectoryPage.tsx';
import {RecordEditorDialog,DeleteRecordDialog} from './workbench-dialogs.tsx';
import {DefinitionsPage} from './sections/DefinitionsPage.tsx';
import {SemanticsPage} from './sections/SemanticsPage.tsx';
import {ActionsFlowsPage} from './sections/ActionsFlowsPage.tsx';
import {BindingsPage} from './sections/BindingsPage.tsx';
import {ReleasesPage} from './sections/ReleasesPage.tsx';
import {
 businessPages,newRecord,recordDependencies,recordLabels,withObject,withProperty,withRecord,withoutObject,withoutProperty,withoutRecord,
 type BusinessPage,type ObjectTab,type RecordCollection,
} from './record-templates.ts';
import type {FormRecord} from '../../modeling-fields.ts';
import type {ObjectCreationDraft} from '../../../../contracts/object-drafts.ts';
import type {OntologyDataPreviewContent} from '../../../data/OntologyObjectDataPreview.tsx';
import type {ModelImpactRender} from '../../../../contracts/model-impact-injection.ts';

const clone=<T,>(value:T):T=>structuredClone(value);
const errorText=(error:unknown)=>error instanceof Error?error.message:'操作未完成，请重试。';
const bufferKeyOf=(identity:string)=>`metaontoos-kernel-edit-buffer-v1:${encodeURIComponent(identity)}`;
function restoreBuffer(key:string):Edit|null{
 try{
  const raw=window.sessionStorage.getItem(key);if(raw===null)return null;
  const value=JSON.parse(raw) as Edit;
  if(!['object','property'].includes(value.kind)||!value.value||typeof value.value.id!=='string'||typeof value.value.name!=='string'||typeof value.value.key!=='string'||typeof value.value.description!=='string'||typeof value.isNew!=='boolean'||!Number.isInteger(value.revision)||value.revision<0)return null;
  if(value.kind==='object'&&(!Array.isArray(value.value.lifecycle)||!Array.isArray(value.value.semanticRefs)||!Array.isArray(value.value.properties)))return null;
  if(value.kind==='property'&&(typeof value.ownerId!=='string'||typeof value.value.type!=='string'))return null;
  return value;
 }catch{return null;}
}

type RecordEditState={collection:RecordCollection;value:FormRecord;isNew:boolean};
type DeleteState={kind:'object';object:OntologyObject}|{kind:'property';property:OntologyProperty}|{kind:'record';collection:RecordCollection;id:string;name:string};
export interface OntologyWorkbenchEditorProps{
 session:ModelWorkspaceSession;
 identityKey?:string;
 initialPage?:BusinessPage;
 initialTab?:ObjectTab;
 initialObjectId?:string;
 onOpenArchive?:()=>void;
 onOpenDataCenter?:()=>void;
 onOpenRecognition?:()=>void;
 dataPreview?:OntologyDataPreviewContent;
 dataCenterImpact?:ModelImpactRender;
 /** False only when the current identity has no ontology write capability. */
 canWrite?:boolean;
 /** Published object type display names keyed by type id, used to resolve external relation endpoints. */
 typeNames?:Record<string,string>;
 /** Other registered object types selectable as relation endpoints without editing their models here. */
 relationTypes?:{id:string;name:string}[];
}

/**
 * The single object-centered ontology workbench, editing the kernel model in the browser.
 * Layout, copy and aria labels follow the existing workbench design (six business pages, eight
 * object tabs, object tree, four-step creation, draft inbox). An object type has no version of its
 * own, so the only publication gate is the ontology version published from this header; the data
 * authority is the kernel session: every save/check/publish goes through `ModelWorkspaceSession`.
 */
export function OntologyWorkbenchEditor({session,identityKey='workspace',initialPage='本体目录',initialTab='overview',initialObjectId='',onOpenArchive,onOpenDataCenter,onOpenRecognition,dataPreview,dataCenterImpact,canWrite,typeNames={},relationTypes=[]}:OntologyWorkbenchEditorProps){
 const {Button,Modal}=useWorkbenchUI();
 const bufferKey=bufferKeyOf(identityKey);
 const [,redraw]=useState(0);
 const [page,setPage]=useState<BusinessPage>(initialPage);
 const [tab,setTab]=useState<ObjectTab>(initialTab);
 const [selectedId,setSelectedId]=useState(initialObjectId);
 const [query,setQuery]=useState('');
 const [edit,setEdit]=useState<Edit|null>(()=>restoreBuffer(bufferKey));
 const [editOpen,setEditOpen]=useState(false),[recovery,setRecovery]=useState<EditRecovery|null>(null);
 const [recordEdit,setRecordEdit]=useState<RecordEditState|null>(null);
 const [deleting,setDeleting]=useState<DeleteState|null>(null);
 const [creation,setCreation]=useState<ObjectCreationDraft|null>(null),[inbox,setInbox]=useState(false),[draftCount,setDraftCount]=useState(0);
 const [formError,setFormError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false);
 const [history,setHistory]=useState(''),[copyVersion,setCopyVersion]=useState(''),[publishConfirm,setPublishConfirm]=useState(false),[newVersionOpen,setNewVersionOpen]=useState(false);
 const [linkNoticeDismissed,setLinkNoticeDismissed]=useState(false);
 const store=useRef<MemoryObjectDraftStore|null>(null);
 const background=useRef<HTMLDivElement>(null);
 if(!store.current)store.current=new MemoryObjectDraftStore(()=>({model:session.snapshot.editor?.model??normalizeOntologyModel({schemaVersion:2,working:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]}),revision:session.snapshot.editor?.saved?.revision??0,updatedAt:new Date().toISOString()}));
 useEffect(()=>session.subscribe(()=>redraw(value=>value+1)),[session]);
 useEffect(()=>{void store.current?.list().then(list=>setDraftCount(list.filter(item=>item.status==='draft').length),()=>{});},[]);
 const editor=session.snapshot.editor;
 if(!editor)return null;
 const model=editor.model,readonly=session.readonly||canWrite===false,historical=editor.historical,published=editor.saved?.status==='published';
 const relationTypeChoices=relationTypes.filter(type=>type.id&&type.id!==editor.key.modelId).map(type=>({value:type.id,label:type.name||type.id}));
 const savedRevision=editor.saved?.revision??0,modelKey=editor.key;
 const newVersionDisabledReason=session.snapshot.pending?'有提交待核对，请先核对原操作。':canWrite===false?'当前身份只读，不能创建新版本。':historical?'当前为历史修订，只读；请返回当前生效版本后再创建新版本。':undefined;
 const canCreateNewVersion=!newVersionDisabledReason;
 const newVersionLabel=published?'创建下一版本':'新建本体版本草稿';
 const objects=model.working.objects,effectiveSelectedId=resolveObjectSelection(objects,selectedId);
  // ADR 0024: a type model owns exactly one object type (itself). Creating another `object-*`
  // object inside it would turn the ontology back into a model library.
  const typeModel=isTypeModel(model,modelKey.modelId);
 // A chart/AI deep link names an object type from an older version; say so instead of silently
 // selecting the first object or pretending the model is empty.
 const missingInitialObject=Boolean(initialObjectId)&&!linkNoticeDismissed&&!objects.some(object=>object.id===initialObjectId);
 const persist=(next:Edit|null)=>{setEdit(next);try{if(next)window.sessionStorage.setItem(bufferKey,JSON.stringify(next));else window.sessionStorage.removeItem(bufferKey);}catch{setNotice('未提交输入暂时只保留在此页面。');}};
 const statusText=historical?'历史修订 · 只读':published?'已发布 · 只读':session.dirty?'草稿 · 未保存':'草稿 · 已保存';
 const canSave=!readonly&&!session.snapshot.pending&&!session.snapshot.busy;
 const refreshDrafts=()=>{void store.current?.list().then(list=>setDraftCount(list.filter(item=>item.status==='draft').length),()=>{});};

 function beginObject(value?:OntologyObject,parentId=''){
  if(readonly||busy)return;
  if(typeModel){setNotice(TYPE_MODEL_SINGLE_OBJECT);return;}
  if(edit){setNotice('已有对象或属性输入保留，请先继续编辑或明确放弃输入。');return;}
  setFormError('');
  persist({kind:'object',value:value?clone(value):blankObject(parentId),isNew:!value,revision:savedRevision});
  setEditOpen(true);
 }
 function beginProperty(value?:OntologyProperty){
  if(readonly||busy)return;
  if(edit){setNotice('已有对象或属性输入保留，请先继续编辑或明确放弃输入。');return;}
  const owner=objects.find(object=>object.id===effectiveSelectedId);if(!owner)return;
  setFormError('');
  persist({kind:'property',ownerId:owner.id,value:value?clone(value):{id:`property-${crypto.randomUUID()}`,name:'',key:'',type:'string',origin:'source',required:false,description:''},isNew:!value,revision:savedRevision});
  setEditOpen(true);
 }
 function cancelEdit(){if(session.snapshot.busy)return;setEditOpen(false);setRecovery(null);setFormError('');}
 function discardRetained(){if(window.confirm('明确放弃这份对象或属性的未提交输入？')){persist(null);setEditOpen(false);setRecovery(null);setFormError('');}}
 function beginRecord(collection:RecordCollection,value?:FormRecord){
  if(readonly||busy)return;
  setFormError('');
  setRecordEdit({collection,value:value?clone(value):newRecord(collection,effectiveSelectedId),isNew:!value});
 }
 async function saveNow():Promise<boolean>{const ok=await session.save();if(!ok)setFormError(session.snapshot.error||'保存未完成，输入已保留。');return ok;}
 async function commitEdit(){
  if(!edit||readonly||busy)return;
  setBusy(true);setFormError('');
  try{
   const revision=savedRevision;
   if(edit.revision!==revision)setNotice('编辑缓冲来自旧修订，已按当前修订重放本次输入。');
   if(edit.kind==='object')session.editModel(current=>withObject(current,edit.value));
   else session.editModel(current=>withProperty(current,edit.ownerId,edit.value));
   const ok=await saveNow();
   if(ok){persist(null);setEditOpen(false);setRecovery(null);setNotice(edit.kind==='object'?'对象类型草稿已保存到语义内核，尚未发布。':'属性草稿已保存到语义内核，尚未发布。');}
  }catch(error){setFormError(errorText(error));}
  finally{setBusy(false);}
 }
 function reviewLatest(){
  if(!edit)return;
  const latest=snapshotOf(session);if(!latest)return;
  setRecovery(previewEditRecovery(edit,latest));
 }
 function acceptRecovery(){
  if(!recovery)return;
  const next=recovery.edit;
  if(recovery.missing&&next.kind==='object'){void startCreation();setRecovery(null);return;}
  if(next.kind==='object')session.editModel(current=>withObject(current,next.value));
  else session.editModel(current=>withProperty(current,next.ownerId,next.value));
  persist(next);setRecovery(null);setFormError('');setNotice('已采用最新修订内容继续编辑，保存后写入语义内核。');
 }
 async function commitRecord(){
  if(!recordEdit||readonly||busy)return;
  if(recordEdit.collection!=='semantics'&&!String(recordEdit.value.name||'').trim()){setFormError('请填写定义名称。');return;}
  setBusy(true);setFormError('');
  try{
   const collection=recordEdit.collection,value=recordEdit.value;
   session.editModel(current=>withRecord(current,collection,value));
   const ok=await saveNow();
   if(ok){setRecordEdit(null);setNotice('定义草稿已保存到语义内核，尚未发布。');}
  }catch(error){setFormError(errorText(error));}
  finally{setBusy(false);}
 }
 function requestDeleteObject(object:OntologyObject){if(readonly||busy)return;if(typeModel){setNotice(TYPE_MODEL_DELETE_LOCKED);return;}setFormError('');setDeleting({kind:'object',object});}
 function requestDeleteProperty(property:OntologyProperty){if(readonly||busy)return;setFormError('');setDeleting({kind:'property',property});}
 function requestDeleteRecord(collection:RecordCollection,id:string,name:string){if(readonly||busy)return;setFormError('');setDeleting({kind:'record',collection,id,name});}
 async function commitDelete(){
  if(!deleting||readonly||busy)return;
  if(deleting.kind==='object'&&typeModel){setDeleting(null);setNotice(TYPE_MODEL_DELETE_LOCKED);return;}
  if(deleting.kind==='record'&&recordDependencies(model,deleting.collection,deleting.id).length)return;
  setBusy(true);setFormError('');
  try{
   if(deleting.kind==='object')session.editModel(current=>withoutObject(current,deleting.object.id));
   else if(deleting.kind==='property')session.editModel(current=>withoutProperty(current,effectiveSelectedId,deleting.property.id));
   else session.editModel(current=>withoutRecord(current,deleting.collection,deleting.id));
   const ok=await saveNow();
   if(ok){setDeleting(null);setNotice('已从当前编辑会话移除，正式历史继续保留；发布新版本后对外生效。');}
  }catch(error){setFormError(errorText(error));}
  finally{setBusy(false);}
 }
 async function startCreation(parentId=''){
  if(readonly||busy||!store.current)return;
  if(typeModel){setNotice(TYPE_MODEL_SINGLE_OBJECT);return;}
  setBusy(true);setNotice('');
  try{const draft=await store.current.create(parentId);setCreation(draft);setInbox(false);refreshDrafts();}
  catch(error){setNotice(errorText(error));}
  finally{setBusy(false);}
 }
 function completeCreation(result:{draft:ObjectCreationDraft;objectId:string}){
  session.editModel(current=>withObject(current,result.draft.data));
  setSelectedId(result.objectId);setTab('overview');setPage('本体目录');setCreation(null);setInbox(false);refreshDrafts();
   setNotice('本体已加入当前编辑会话；保存后写入语义内核，尚未发布。');
 }
 async function publish(){
  setPublishConfirm(false);
  const ok=await session.publish();
  if(ok)setNotice('本体版本已发布，成为该对象类型的当前生效版本。');
 }
 async function saveDraft(){const ok=await session.save();setNotice(ok?'本体草稿已保存，尚未发布。':session.snapshot.error||'保存未完成，输入已保留。');}
 function readHistory(){
  if(!session.snapshot.editor?.saved){setNotice('当前编辑内容尚未保存，读取历史修订前请先保存草稿。');return;}
  if(!/^(0|[1-9][0-9]*)$/.test(history)||!Number.isSafeInteger(Number(history))){setNotice('请输入有效的非负整数修订号。');return;}
  if(Number(history)===session.snapshot.editor.saved.revision){setNotice(session.snapshot.editor?.historical?'已经是当前打开的历史修订，无需重复读取。':'该编号是当前打开的修订，不是历史版本；无需切换为只读。');return;}
  setNotice('');
  void session.open({modelId:modelKey.modelId,version:modelKey.version},Number(history));
 }
 function copyToVersion(){
  setNotice('');
  if(!copyVersion){setNotice('请输入不同的有效新版本标识。');return;}
  session.copyVersion(copyVersion);
  setNewVersionOpen(false);
 }
 const selected=objects.find(object=>object.id===effectiveSelectedId);
 const deletionDependencies=deleting?.kind==='object'?objectDependencies(model,deleting.object.id):deleting?.kind==='property'?propertyDependencies(model,effectiveSelectedId,deleting.property.id):deleting?.kind==='record'?recordDependencies(model,deleting.collection,deleting.id).map(item=>({name:item.name,message:item.message})):[];
  const pageContent=()=>{
  if(page==='本体目录')return <ObjectDirectoryPage
   model={model} revision={editor.saved?.revision??0} selectedId={effectiveSelectedId} tab={tab} query={query}
   readonly={readonly} busy={busy||Boolean(session.snapshot.busy)}
    onSelect={id=>{setSelectedId(id);setLinkNoticeDismissed(true);setTab('overview');}} onTab={setTab} onQuery={setQuery}
    onCreate={()=>void startCreation()}
    typeLocked={typeModel}
    published={published} modelVersion={editor.key.version} historical={historical} onOpenVersionsPage={()=>setPage('本体版本')}
    onBeginObject={beginObject} onBeginProperty={beginProperty}
   onRequestDelete={request=>request.kind==='object'?requestDeleteObject(request.object):requestDeleteProperty(request.property)}
   onCreateRecord={collection=>beginRecord(collection)} onEditRecord={(collection,value)=>beginRecord(collection,value)}
   onDeleteRecord={requestDeleteRecord}
   onOpenDataCenter={onOpenDataCenter} dataPreview={dataPreview} modelKey={editor.key} typeNames={typeNames}
   />;
  if(page==='本体图谱')return <DefinitionsPage model={model} typeNames={typeNames} onObject={id=>{setSelectedId(id);setTab('overview');setPage('本体目录');}}/>;
  if(page==='语义与口径')return <SemanticsPage model={model} readonly={readonly} busy={busy}
   onCreate={()=>beginRecord('semantics')} onEdit={value=>beginRecord('semantics',value)}
   onDelete={(id,name)=>requestDeleteRecord('semantics',id,name)}
   onToggleDeprecated={(id,deprecated)=>{session.editModel(current=>{const next=clone(current);const item=next.semantics.items.find(entry=>entry.id===id);if(item)item.deprecated=deprecated;return next;});void saveNow();}}/>;
  if(page==='动作与编排')return <ActionsFlowsPage model={model} readonly={readonly} busy={busy}
   onCreate={collection=>beginRecord(collection)} onEdit={(collection,value)=>beginRecord(collection,value)}
   onDelete={requestDeleteRecord} onObject={id=>{setSelectedId(id);setTab('overview');setPage('本体目录');}}/>;
  if(page==='数据源绑定')return <BindingsPage model={model} readonly={readonly} busy={busy}
   onCreate={collection=>beginRecord(collection)} onEdit={(collection,value)=>beginRecord(collection,value)}
   onDelete={requestDeleteRecord} onObject={id=>{setSelectedId(id);setTab('overview');setPage('本体目录');}}/>;
  return <ReleasesPage session={session} directory={session.snapshot.directory} directoryBusy={session.snapshot.directoryBusy} directoryError={session.snapshot.directoryError}
   check={session.snapshot.check} busy={busy} identityLocked={Boolean(editor.saved)||Boolean(editor.key.modelId)}
   history={history} onHistory={setHistory} onReadHistory={readHistory}
   copyVersion={copyVersion} onCopyVersionChange={setCopyVersion} onCopyVersion={copyToVersion}
   onOpenDirectory={key=>{setNotice('');void session.open(key);}} onPageDirectory={pageIndex=>void session.loadDirectory(pageIndex)} onRefreshDirectory={()=>void session.loadDirectory(1,true)}
   dataCenterImpact={dataCenterImpact} onOpenArchive={onOpenArchive}/>;
 };
 const pending=session.snapshot.pending,check=session.snapshot.check;
 return <section className="moo-ontology moo-kernel-workbench" data-testid="ontology-kernel-workbench" data-page={page}>
  <div ref={background} className="moo-ontology-background">
  <header className="moo-object-topbar">
   <nav aria-label="面包屑"><span>本体中心</span><span aria-hidden="true">/</span><span>{page}</span>{selected&&page==='本体目录'&&<><span aria-hidden="true">/</span><strong>{selected.name}</strong></>}</nav>
    <div className="moo-object-actions"><Button variant="outline" size="sm" disabled={Boolean(pending)} onClick={()=>session.closeEditor()}>返回本体列表</Button><Button variant="outline" size="sm" disabled={busy||Boolean(session.snapshot.busy)} onClick={()=>void session.loadDirectory(1,true)}>刷新目录</Button></div>
  </header>
  <div className="moo-ontology-business-layout">
   <aside className="moo-ontology-business-nav"><p>业务模型与本体 <span>本体中心</span></p><nav aria-label="本体业务导航">{businessPages.map(name=><button key={name} type="button" className={page===name?'is-active':''} aria-current={page===name?'page':undefined} onClick={()=>setPage(name)}>{name}</button>)}</nav><div className="moo-ontology-nav-note"><span className="moo-object-tag">一体化建模</span><p>围绕同一业务对象维护含义、结构、动作、来源和版本。</p></div></aside>
   <main className="moo-object-content" data-page={page} data-metaontoos-scroll="ontology">
    <header className="moo-workbench-heading"><div><p className="moo-object-eyebrow">ONTOLOGY WORKBENCH</p><h1>本体工作台</h1><p>从业务对象出发，定义含义、结构、业务运转与数据对应。</p></div>
     <div className="moo-object-actions">
      {canWrite===false&&<span className="moo-object-tag" data-testid="ontology-readonly-identity">只读身份</span>}{canWrite!==false&&onOpenRecognition&&<Button variant="outline" size="sm" disabled={Boolean(pending)} onClick={onOpenRecognition}>上传文档识别</Button>}
      <Button variant={published?'primary':'outline'} size="sm" disabled={!canCreateNewVersion} title={newVersionDisabledReason} onClick={()=>{setNotice('');setCopyVersion('');setNewVersionOpen(true);}}>{newVersionLabel}</Button>
      <Button variant="outline" size="sm" disabled={busy} onClick={()=>setInbox(true)} title="只包含当前浏览器尚未保存的本体创建草稿；已保存到内核的版本草稿请到「本体版本」页查看。">查看草稿箱·未保存创建 {draftCount}</Button>
      <Button variant="outline" size="sm" disabled={!canSave} onClick={()=>void saveDraft()}>保存草稿</Button>
      <Button variant="outline" size="sm" disabled={!canSave||session.dirty||!editor.saved} onClick={()=>void session.check()}>发布校验</Button>
      <Button variant="outline" size="sm" disabled={readonly||!session.canPublish} onClick={()=>setPublishConfirm(true)}>发布本体版本</Button>
     </div>
    </header>
    <div className="model-editor-summary"><span className="moo-object-muted">本体版本 {editor.key.version||'新版本'} · {statusText}{editor.saved?' · 内核修订 '+editor.saved.revision:''}</span>{editor.saved&&<details><summary>定义摘要</summary><code>{editor.saved.digest}</code></details>}</div>
    {published&&!historical&&canWrite!==false&&<p className="moo-object-muted" role="status" data-testid="lifecycle-next-step">当前版本已发布并只读。如需修改，请点击「创建下一版本」；新草稿不会影响当前生效版本。</p>}
    {historical&&<p className="moo-object-muted" role="status" data-testid="historical-next-step">当前为历史修订，只读；请返回当前生效版本后再编辑或创建下一版本。</p>}
    {!editor.saved&&typeModel&&(editor.newTypeDraft
     ?<section className="moo-object-notice moo-type-draft-guide" role="status" aria-label="新建对象类型草稿引导" data-testid="new-type-guide">
      <strong>已创建对象类型草稿</strong>
      <p>请添加属性后保存并发布。对象类型「{objects[0].name||modelKey.modelId}」的标识就是本体标识 {modelKey.modelId}；发布后成为该类型的当前生效版本。</p>
     </section>
     :<section className="moo-object-notice moo-type-draft-guide" role="status" aria-label="新版本草稿引导" data-testid="new-version-guide">
      <strong>已创建新版本草稿</strong>
      <p>已把对象类型「{objects[0].name||modelKey.modelId}」的内容复制为版本 {modelKey.version}，原版本与当前生效版本保持不变。请按需修改，保存草稿并通过发布校验后再发布；发布后该版本成为当前生效版本。</p>
     </section>)}
    {notice&&<p className="moo-object-notice" role="status">{notice}</p>}
    {session.snapshot.error&&<p role="alert" className="moo-object-error">{session.snapshot.error}</p>}
    {missingInitialObject&&<p className="moo-object-notice" role="status" data-testid="deep-link-missing-object">深层链接对象「{initialObjectId}」不在当前本体版本（{editor.key.modelId} / {editor.key.version}）中，可能已归档或版本已切换；请从左下对象树选择当前对象。</p>}
    {pending&&<section className="model-pending" aria-label="操作核对"><strong>{pending.phase==='committed'?'提交已确认，读回待恢复':pending.phase==='unknown'?'提交结果尚未确认':'正在提交'}</strong><p>操作标识 <code>{pending.command.operationId}</code></p>{pending.receipt&&<p>已提交修订 {pending.receipt.revision}</p>}{pending.phase==='unknown'&&<Button disabled={!!session.snapshot.busy} onClick={()=>void session.reconcile()}>核对原操作</Button>}{pending.phase==='committed'&&<Button disabled={!!session.snapshot.busy} onClick={()=>void session.readCommitted()}>重新读取已提交修订</Button>}</section>}
    {session.snapshot.notice&&<p role="status" className="moo-object-notice">{session.snapshot.notice}</p>}
    {check&&<section className="model-check" aria-label="发布校验结果"><strong>{check.valid?'校验通过':'校验未通过'}</strong><p>绑定修订 {check.revision}，修改任一输入后须重新保存与校验。</p>{check.issues.length>0&&<ul>{check.issues.map((issue,index)=><li key={index}>{modelIssue(issue.code)}（{issue.code}）</li>)}</ul>}</section>}
    {edit&&!editOpen&&<div className="moo-modeling-retained"><p>“{edit.value.name||edit.value.key}”的未提交输入已保留。</p><Button disabled={readonly||busy} onClick={()=>setEditOpen(true)}>继续对象或属性编辑</Button><Button disabled={readonly||busy} onClick={discardRetained}>放弃保留输入</Button></div>}
    {pageContent()}
    {page==='本体版本'&&<footer className="moo-model-release-footer" data-testid="whole-model-publish-footer">
     <div><strong>本体版本</strong><p>本体版本是该对象类型的不可变发布快照；发布后只读。数据服务与应用动作保持显式 pin 的版本，不自动升级。</p></div>
     <Button variant="outline" size="sm" disabled={readonly||!session.canPublish} onClick={()=>setPublishConfirm(true)}>发布本体版本 v{editor.key.version||'…'}</Button>
    </footer>}
   </main>
  </div>
  </div>
  {!readonly&&editOpen&&!recovery&&edit?.kind==='object'&&<ObjectEditor key={`${edit.value.id}:${edit.revision}`} value={edit.value} model={model} isNew={edit.isNew} error={formError} busy={busy||Boolean(session.snapshot.busy)} onRecover={edit.revision!==(editor.saved?.revision??0)||Boolean(formError)?reviewLatest:undefined} onChange={value=>persist({...edit,value})} onSave={()=>void commitEdit()} onCancel={cancelEdit}/>}
  {!readonly&&editOpen&&!recovery&&edit?.kind==='property'&&<PropertyEditor key={`${edit.value.id}:${edit.revision}`} value={edit.value} model={model} isNew={edit.isNew} error={formError} busy={busy||Boolean(session.snapshot.busy)} onRecover={edit.revision!==(editor.saved?.revision??0)||Boolean(formError)?reviewLatest:undefined} onChange={value=>persist({...edit,value})} onSave={()=>void commitEdit()} onCancel={cancelEdit}/>}
  {recovery&&<EditRecoveryDialog recovery={recovery} onBack={()=>setRecovery(null)} onAccept={acceptRecovery} onCopy={recovery.missing&&recovery.edit.kind==='object'?acceptRecovery:undefined}/>}
  {!readonly&&recordEdit&&<RecordEditorDialog collection={recordEdit.collection} value={recordEdit.value} model={model} isNew={recordEdit.isNew} busy={busy||Boolean(session.snapshot.busy)} error={formError} readonly={readonly} onChange={value=>setRecordEdit({...recordEdit,value})} onSave={()=>void commitRecord()} onClose={()=>{setRecordEdit(null);setFormError('');}} relationTypeChoices={relationTypeChoices}/>}
  {deleting&&deleting.kind!=='record'?<Modal open title={deleting.kind==='object'?'删除对象':'删除属性'} closeLabel="关闭删除核对" className="moo-ontology-dialog" onClose={()=>{if(!busy)setDeleting(null);}}
    footer={<><Button disabled={busy} onClick={()=>setDeleting(null)}>取消</Button><Button variant="primary" disabled={busy||readonly||deletionDependencies.length>0} onClick={()=>void commitDelete()}>确认删除</Button></>}>
    <p>核对“{deleting.kind==='object'?deleting.object.name:deleting.property.name}”的当前草稿引用。</p>{deletionDependencies.length?<><p className="moo-object-error">存在以下依赖，请先处理后再删除。</p><ul className="moo-object-dependencies">{deletionDependencies.map((item,index)=><li key={index}>{typeof item==='string'?item:`${item.name} · ${item.message}`}</li>)}</ul></>:<p>当前草稿未发现阻止删除的引用。确认后从当前编辑会话移除，正式历史继续保留。</p>}{formError&&<p role="alert" className="moo-object-error">{formError}</p>}
   </Modal>:null}
  {deleting?.kind==='record'&&<DeleteRecordDialog title={`删除${recordLabels[deleting.collection]}`} name={deleting.name} dependencies={deletionDependencies as {name:string;message:string}[]} busy={busy} error={formError} onCancel={()=>setDeleting(null)} onConfirm={()=>void commitDelete()}/>}
   {publishConfirm&&<Modal open title="确认发布本体版本" closeLabel="取消发布" className="model-dialog" onClose={()=>setPublishConfirm(false)}
    footer={<><Button onClick={()=>setPublishConfirm(false)}>取消发布</Button><Button variant="primary" onClick={()=>void publish()}>确认发布</Button></>}>
    <h2>本体版本 {editor.key.modelId} / {editor.key.version}</h2>
    <p>发布后此版本只读，并成为该对象类型的当前生效版本；历史版本保持只读。</p>
    <section className="moo-release-impact" aria-label="数据中心消费者影响摘要"><h3>数据中心消费者影响摘要</h3>{dataCenterImpact?.({modelId:editor.key.modelId,version:editor.key.version,candidateDefinition:editor.definition})??<p className="moo-object-muted" role="status">数据中心影响分析接口尚未接入；发布前请到数据中心核对映射运行、应用动作与 AI 工具引用。本面板不显示 0 或伪造影响数字。</p>}</section>
   </Modal>}
   {newVersionOpen&&<Modal open title={published?'创建下一版本':'新建本体版本草稿'} closeLabel="取消新建版本" className="model-dialog" onClose={()=>setNewVersionOpen(false)}
    footer={<><Button onClick={()=>setNewVersionOpen(false)}>取消</Button><Button variant="primary" disabled={!copyVersion} onClick={()=>copyToVersion()}>创建版本</Button></>}>
    <h2>{published?'创建下一版本':'新建本体版本草稿'}</h2>
    <p>对象类型标识 <strong>{editor.key.modelId||'未命名对象类型'}</strong> 保持不变；将以当前版本 {editor.key.version||'—'} 的内容创建新的版本草稿，保存后可编辑、校验并发布。当前生效版本不会改变，发布新版本后才切换生效。</p>
    <label>新版本标识<input autoFocus className="moo-input" maxLength={128} placeholder={/^\d+\.\d+$/.test(editor.key.version)?`例如：${editor.key.version.split('.')[0]}.${Number(editor.key.version.split('.')[1])+1}`:'请输入新的版本标识'} value={copyVersion} onChange={event=>setCopyVersion(event.target.value)}/></label>
    {session.snapshot.error&&<p role="alert" className="moo-object-error">{session.snapshot.error}</p>}
  </Modal>}
  {session.snapshot.navigation&&<Modal open title="保留未保存输入" closeLabel="关闭保留输入核对" className="model-dialog" onClose={()=>void session.resolveNavigation('keep')}
    footer={<><Button autoFocus onClick={()=>void session.resolveNavigation('keep')}>保留输入，取消切换</Button><Button onClick={()=>void session.resolveNavigation('discard')}>放弃输入并切换</Button></>}>
    <h2>存在未保存输入</h2><p>保留输入将取消本次切换；放弃输入后读取所选版本。</p>
   </Modal>}
  {creation&&<ObjectCreation key={creation.id} background={background} returnFocus={null} draft={creation} service={store.current!} model={model} sessionId={identityKey} onClose={()=>{setCreation(null);setInbox(true);refreshDrafts();}} onComplete={completeCreation}/>}
  {inbox&&!creation&&<ObjectDraftInbox background={background} returnFocus={null} service={store.current!} readonly={readonly} onClose={()=>{setInbox(false);refreshDrafts();}} onCreate={()=>void startCreation()} onContinue={draft=>{setCreation(draft);setInbox(false);}} onChanged={refreshDrafts}/>}
 </section>;
}
