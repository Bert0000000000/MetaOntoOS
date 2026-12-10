import React,{useEffect,useRef,useState} from 'react';
import type {OntologyModel,OntologyObject,OntologyProperty} from '../../../../contracts/ontology.ts';
import type {ModelKey} from '../../../../contracts/ontology-kernel.ts';
import {objectDependencies,propertyDependencies} from '../../../../services/ontology-service.ts';
import {normalizeOntologyModel} from '../../../../services/modeling-helpers.ts';
import {formalObjectReleases} from '../../../../services/object-publication.ts';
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
/** Next minor object version from the last formal release; the server still owns the final check. */
function nextObjectVersion(model:OntologyModel,objectId:string):string{
 const latest=formalObjectReleases(model,objectId).at(-1),raw=typeof latest?.version==='string'?latest.version.replace(/^v/,''):'1.0';
 const parts=raw.split('.').map(value=>Number(value));
 if(parts.length<2||parts.slice(0,2).some(value=>!Number.isSafeInteger(value)||value<0))return '1.1';
 if(parts.length>=3&&(!Number.isSafeInteger(parts[2])||parts[2]<0))return `${parts[0]}.${parts[1]+1}`;
 return parts.length>=3?`${parts[0]}.${parts[1]}.${parts[2]+1}`:`${parts[0]}.${parts[1]+1}`;
}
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
}

/**
 * The single object-centered ontology workbench, editing the kernel model in the browser.
 * Layout, copy and aria labels follow the existing workbench design (six business pages, eight
 * object tabs, object tree, four-step creation, draft inbox). An object type has no version of its
 * own, so the only publication gate is the ontology version published from this header; the data
 * authority is the kernel session: every save/check/publish goes through `ModelWorkspaceSession`.
 */
export function OntologyWorkbenchEditor({session,identityKey='workspace',initialPage='本体目录',initialTab='overview',initialObjectId='',onOpenArchive,onOpenDataCenter,onOpenRecognition,dataPreview,dataCenterImpact,canWrite}:OntologyWorkbenchEditorProps){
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
 const [objectPublishOpen,setObjectPublishOpen]=useState(false),[objectVersion,setObjectVersion]=useState(''),[objectNote,setObjectNote]=useState('');
 const [linkNoticeDismissed,setLinkNoticeDismissed]=useState(false);
 const store=useRef<MemoryObjectDraftStore|null>(null);
 const background=useRef<HTMLDivElement>(null);
 if(!store.current)store.current=new MemoryObjectDraftStore(()=>({model:session.snapshot.editor?.model??normalizeOntologyModel({schemaVersion:2,working:{objects:[],relations:[],actions:[],flows:[],bindings:[],rules:[],identityRules:[],valueRules:[],measures:[]},semantics:{items:[]},releases:[]}),revision:session.snapshot.editor?.saved?.revision??0,updatedAt:new Date().toISOString()}));
 useEffect(()=>session.subscribe(()=>redraw(value=>value+1)),[session]);
 useEffect(()=>{void store.current?.list().then(list=>setDraftCount(list.filter(item=>item.status==='draft').length),()=>{});},[]);
 const editor=session.snapshot.editor;
 if(!editor)return null;
 const model=editor.model,readonly=session.readonly||canWrite===false,historical=editor.historical,published=editor.saved?.status==='published';
 const savedRevision=editor.saved?.revision??0,modelKey=editor.key;
 const objects=model.working.objects,effectiveSelectedId=resolveObjectSelection(objects,selectedId);
 // A chart/AI deep link names an object type from an older version; say so instead of silently
 // selecting the first object or pretending the model is empty.
 const missingInitialObject=Boolean(initialObjectId)&&!linkNoticeDismissed&&!objects.some(object=>object.id===initialObjectId);
 const persist=(next:Edit|null)=>{setEdit(next);try{if(next)window.sessionStorage.setItem(bufferKey,JSON.stringify(next));else window.sessionStorage.removeItem(bufferKey);}catch{setNotice('未提交输入暂时只保留在此页面。');}};
 const statusText=historical?'历史修订 · 只读':published?'已发布 · 只读':session.dirty?'草稿 · 未保存':'草稿 · 已保存';
 const canSave=!readonly&&!session.snapshot.pending&&!session.snapshot.busy;
 const canPublishObject=!readonly&&!session.dirty&&!session.snapshot.pending&&!!editor.saved&&editor.saved.status==='draft';
 const refreshDrafts=()=>{void store.current?.list().then(list=>setDraftCount(list.filter(item=>item.status==='draft').length),()=>{});};

 function beginObject(value?:OntologyObject,parentId=''){
  if(readonly||busy)return;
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
 function requestDeleteObject(object:OntologyObject){if(readonly||busy)return;setFormError('');setDeleting({kind:'object',object});}
 function requestDeleteProperty(property:OntologyProperty){if(readonly||busy)return;setFormError('');setDeleting({kind:'property',property});}
 function requestDeleteRecord(collection:RecordCollection,id:string,name:string){if(readonly||busy)return;setFormError('');setDeleting({kind:'record',collection,id,name});}
 async function commitDelete(){
  if(!deleting||readonly||busy)return;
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
  if(ok)setNotice('发布批次已发布为语义内核当前生效快照。');
 }
 async function publishObject(){
  const object=objects.find(item=>item.id===effectiveSelectedId);
  if(!object)return;
  setBusy(true);setFormError('');
  try{
   const ok=await session.publishObjectRelease(object.id,objectVersion.trim(),objectNote);
   if(ok){setObjectPublishOpen(false);setNotice(`本体「${object.name||object.id}」已发布版本 ${objectVersion.trim()}。`);}
   else setFormError(session.snapshot.error||'本体发布未完成。');
  }finally{setBusy(false);}
 }
 async function saveDraft(){const ok=await session.save();setNotice(ok?'本体草稿已保存，尚未发布。':session.snapshot.error||'保存未完成，输入已保留。');}
 function readHistory(){
  if(!session.snapshot.editor?.saved){setNotice('当前编辑内容尚未保存，读取历史修订前请先保存草稿。');return;}
  if(!/^(0|[1-9][0-9]*)$/.test(history)||!Number.isSafeInteger(Number(history))){setNotice('请输入有效的非负整数修订号。');return;}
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
   readonly={readonly} busy={busy||Boolean(session.snapshot.busy)} draftCount={draftCount}
   onSelect={id=>{setSelectedId(id);setLinkNoticeDismissed(true);setTab('overview');}} onTab={setTab} onQuery={setQuery}
   onCreate={()=>void startCreation()} onOpenInbox={()=>setInbox(true)}
   onBeginObject={beginObject} onBeginProperty={beginProperty}
   onRequestDelete={request=>request.kind==='object'?requestDeleteObject(request.object):requestDeleteProperty(request.property)}
   onCreateRecord={collection=>beginRecord(collection)} onEditRecord={(collection,value)=>beginRecord(collection,value)}
   onDeleteRecord={requestDeleteRecord}
   onOpenDataCenter={onOpenDataCenter} dataPreview={dataPreview} modelKey={editor.key}
   onPublishObject={objectId=>{const object=objects.find(item=>item.id===objectId);if(!object)return;setFormError('');setObjectVersion(nextObjectVersion(model,object.id));setObjectNote('');setObjectPublishOpen(true);}}/>;
  if(page==='本体图谱')return <DefinitionsPage model={model} onObject={id=>{setSelectedId(id);setTab('overview');setPage('本体目录');}}/>;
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
      {page==='本体目录'&&selected&&<Button variant="primary" size="sm" disabled={readonly||!canPublishObject} onClick={()=>{setFormError('');setObjectVersion(nextObjectVersion(model,selected.id));setObjectNote('');setObjectPublishOpen(true);}}>发布「{selected.name}」本体版本 v{nextObjectVersion(model,selected.id)}</Button>}
      <Button variant="outline" size="sm" disabled={readonly||Boolean(pending)} onClick={()=>{setNotice('');setCopyVersion('');setNewVersionOpen(true);}}>新建发布批次草稿</Button>
      <Button variant="outline" size="sm" disabled={!canSave} onClick={()=>void saveDraft()}>保存草稿</Button>
      <Button variant="outline" size="sm" disabled={!canSave||session.dirty||!editor.saved} onClick={()=>void session.check()}>发布校验</Button>
      <Button variant="outline" size="sm" disabled={readonly||!session.canPublish} onClick={()=>setPublishConfirm(true)}>发布批次</Button>
     </div>
    </header>
    <div className="model-editor-summary"><span className="moo-object-muted">发布批次 {editor.key.version||'新批次'} · {statusText}{editor.saved?' · 内核修订 '+editor.saved.revision:''}</span>{editor.saved&&<details><summary>定义摘要</summary><code>{editor.saved.digest}</code></details>}</div>
    {notice&&<p className="moo-object-notice" role="status">{notice}</p>}
    {session.snapshot.error&&<p role="alert" className="moo-object-error">{session.snapshot.error}</p>}
    {missingInitialObject&&<p className="moo-object-notice" role="status" data-testid="deep-link-missing-object">深层链接对象「{initialObjectId}」不在当前本体版本（{editor.key.modelId} / {editor.key.version}）中，可能已归档或版本已切换；请从左下对象树选择当前对象。</p>}
    {pending&&<section className="model-pending" aria-label="操作核对"><strong>{pending.phase==='committed'?'提交已确认，读回待恢复':pending.phase==='unknown'?'提交结果尚未确认':'正在提交'}</strong><p>操作标识 <code>{pending.command.operationId}</code></p>{pending.receipt&&<p>已提交修订 {pending.receipt.revision}</p>}{pending.phase==='unknown'&&<Button disabled={!!session.snapshot.busy} onClick={()=>void session.reconcile()}>核对原操作</Button>}{pending.phase==='committed'&&<Button disabled={!!session.snapshot.busy} onClick={()=>void session.readCommitted()}>重新读取已提交修订</Button>}</section>}
    {session.snapshot.notice&&<p role="status" className="moo-object-notice">{session.snapshot.notice}</p>}
    {check&&<section className="model-check" aria-label="发布校验结果"><strong>{check.valid?'校验通过':'校验未通过'}</strong><p>绑定修订 {check.revision}，修改任一输入后须重新保存与校验。</p>{check.issues.length>0&&<ul>{check.issues.map((issue,index)=><li key={index}>{modelIssue(issue.code)}（{issue.code}）</li>)}</ul>}</section>}
    {edit&&!editOpen&&<div className="moo-modeling-retained"><p>“{edit.value.name||edit.value.key}”的未提交输入已保留。</p><Button disabled={readonly||busy} onClick={()=>setEditOpen(true)}>继续对象或属性编辑</Button><Button disabled={readonly||busy} onClick={discardRetained}>放弃保留输入</Button></div>}
    {pageContent()}
    {page==='发布批次'&&<footer className="moo-model-release-footer" data-testid="whole-model-publish-footer">
     <div><strong>发布批次</strong><p>发布批次只把当前整库定义设为消费方生效快照，不生成各本体版本；本体版本请回到本体目录使用「发布本体版本」。数据服务保持显式 pin 的版本，不自动升级。</p></div>
     <Button variant="outline" size="sm" disabled={readonly||!session.canPublish} onClick={()=>setPublishConfirm(true)}>发布批次 v{editor.key.version||'…'} · {model.working.objects.length} 个本体</Button>
    </footer>}
   </main>
  </div>
  </div>
  {!readonly&&editOpen&&!recovery&&edit?.kind==='object'&&<ObjectEditor key={`${edit.value.id}:${edit.revision}`} value={edit.value} model={model} isNew={edit.isNew} error={formError} busy={busy||Boolean(session.snapshot.busy)} onRecover={edit.revision!==(editor.saved?.revision??0)||Boolean(formError)?reviewLatest:undefined} onChange={value=>persist({...edit,value})} onSave={()=>void commitEdit()} onCancel={cancelEdit}/>}
  {!readonly&&editOpen&&!recovery&&edit?.kind==='property'&&<PropertyEditor key={`${edit.value.id}:${edit.revision}`} value={edit.value} model={model} isNew={edit.isNew} error={formError} busy={busy||Boolean(session.snapshot.busy)} onRecover={edit.revision!==(editor.saved?.revision??0)||Boolean(formError)?reviewLatest:undefined} onChange={value=>persist({...edit,value})} onSave={()=>void commitEdit()} onCancel={cancelEdit}/>}
  {recovery&&<EditRecoveryDialog recovery={recovery} onBack={()=>setRecovery(null)} onAccept={acceptRecovery} onCopy={recovery.missing&&recovery.edit.kind==='object'?acceptRecovery:undefined}/>}
  {!readonly&&recordEdit&&<RecordEditorDialog collection={recordEdit.collection} value={recordEdit.value} model={model} isNew={recordEdit.isNew} busy={busy||Boolean(session.snapshot.busy)} error={formError} readonly={readonly} onChange={value=>setRecordEdit({...recordEdit,value})} onSave={()=>void commitRecord()} onClose={()=>{setRecordEdit(null);setFormError('');}}/>}
  {deleting&&deleting.kind!=='record'?<Modal open title={deleting.kind==='object'?'删除对象':'删除属性'} closeLabel="关闭删除核对" className="moo-ontology-dialog" onClose={()=>{if(!busy)setDeleting(null);}}
    footer={<><Button disabled={busy} onClick={()=>setDeleting(null)}>取消</Button><Button variant="primary" disabled={busy||readonly||deletionDependencies.length>0} onClick={()=>void commitDelete()}>确认删除</Button></>}>
    <p>核对“{deleting.kind==='object'?deleting.object.name:deleting.property.name}”的当前草稿引用。</p>{deletionDependencies.length?<><p className="moo-object-error">存在以下依赖，请先处理后再删除。</p><ul className="moo-object-dependencies">{deletionDependencies.map((item,index)=><li key={index}>{typeof item==='string'?item:`${item.name} · ${item.message}`}</li>)}</ul></>:<p>当前草稿未发现阻止删除的引用。确认后从当前编辑会话移除，正式历史继续保留。</p>}{formError&&<p role="alert" className="moo-object-error">{formError}</p>}
   </Modal>:null}
  {deleting?.kind==='record'&&<DeleteRecordDialog title={`删除${recordLabels[deleting.collection]}`} name={deleting.name} dependencies={deletionDependencies as {name:string;message:string}[]} busy={busy} error={formError} onCancel={()=>setDeleting(null)} onConfirm={()=>void commitDelete()}/>}
  {publishConfirm&&<Modal open title="确认发布发布批次" closeLabel="取消发布" className="model-dialog" onClose={()=>setPublishConfirm(false)}
    footer={<><Button onClick={()=>setPublishConfirm(false)}>取消发布</Button><Button variant="primary" onClick={()=>void publish()}>确认发布</Button></>}>
    <h2>发布批次 {editor.key.modelId} / {editor.key.version}</h2>
    <p>发布后此整库快照只读，并成为消费方当前生效的发布批次。它不是本体版本；各本体版本请在对象页「版本」页签发布。</p>
    <section className="moo-release-impact" aria-label="数据中心消费者影响摘要"><h3>数据中心消费者影响摘要</h3>{dataCenterImpact?.({modelId:editor.key.modelId,version:editor.key.version,candidateDefinition:editor.definition})??<p className="moo-object-muted" role="status">数据中心影响分析接口尚未接入；发布前请到数据中心核对映射运行、应用动作与 AI 工具引用。本面板不显示 0 或伪造影响数字。</p>}</section>
   </Modal>}
  {objectPublishOpen&&selected&&<Modal open title={`发布「${selected.name}」本体版本`} closeLabel="取消发布本体版本" className="model-dialog" onClose={()=>{if(!busy)setObjectPublishOpen(false);}}
    footer={<><Button disabled={busy} onClick={()=>setObjectPublishOpen(false)}>取消</Button><Button variant="primary" disabled={busy||!objectVersion.trim()} onClick={()=>void publishObject()}>发布并生成快照</Button></>}>
    <h2>{selected.name} · 本体版本 v{objectVersion||'…'}</h2>
    <p>本次只产生「{selected.name}」的本体版本；内核会把该本体版本合入一个新的发布批次（active 定义上下文），其他本体定义保持不变。</p>
    <ul className="moo-release-impact-facts"><li>数据面：{selected.name} 本体版本 → v{objectVersion||'…'}；其他本体继续读取各自最新正式版本。</li><li>发布批次：active 定义上下文前移，只用于类型与版本选择。</li><li>数据服务：保持原显式 pin 版本，不自动升级。</li></ul>
    <label>本体版本<input autoFocus className="moo-input" maxLength={32} value={objectVersion} onChange={event=>setObjectVersion(event.target.value)}/></label>
    <label>变更说明<input className="moo-input" maxLength={2000} value={objectNote} onChange={event=>setObjectNote(event.target.value)} placeholder="可选，例如：新增统一社会信用代码"/></label>
    <p className="moo-object-muted">发布后当前生效发布批次会更新；历史批次与旧本体版本保持只读。回退通过历史版本创建新版本完成，不修改历史。</p>
    {session.dirty&&<p className="moo-object-error" role="alert">当前有未保存输入，请先保存草稿；本体发布不能包含未保存内容。</p>}
    {formError&&<p className="moo-object-error" role="alert">{formError}</p>}
  </Modal>}
  {newVersionOpen&&<Modal open title="新建发布批次草稿" closeLabel="取消新建批次" className="model-dialog" onClose={()=>setNewVersionOpen(false)}
    footer={<><Button onClick={()=>setNewVersionOpen(false)}>取消</Button><Button variant="primary" disabled={!copyVersion} onClick={()=>copyToVersion()}>创建版本</Button></>}>
    <h2>新建发布批次草稿</h2>
    <p>本体库标识 <strong>{editor.key.modelId||'未命名本体库'}</strong> 保持不变；将复制当前内容创建新的发布批次草稿，保存后可继续编辑并发布各本体版本。</p>
    <label>新批次标识<input autoFocus className="moo-input" maxLength={128} value={copyVersion} onChange={event=>setCopyVersion(event.target.value)}/></label>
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
