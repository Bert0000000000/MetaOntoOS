import { NativeSelect } from '../../ui/NativeSelect';
import React,{useState} from 'react';
import type { OntologyModel,OntologyObject } from '../../contracts/ontology.ts';
import type { PublicationTarget } from '../../contracts/ontology-modeling.ts';
import { modelDiff } from '../../services/modeling-helpers.ts';
import { formalObjectReleases,objectDraftSnapshot,objectPublicationState,semanticPinsOf,semanticReferenceLabel,publicationVersionLabel } from '../../services/object-publication.ts';
import { Field,useWorkbenchUI } from '../../ui/WorkbenchUI';
import { DefinitionDiff } from './ModelingReview';

/**
 * How one object type stands relative to the ontology version that contains it.
 *
 * An object type has no version of its own: it is a semantic unit inside an immutable ontology
 * version. Callers that know the containing version pass `context`; the object state is then
 * derived from that version instead of from the legacy object-level release log. A caller without
 * a version context (legacy object publication surfaces) still gets the old release-based label.
 */
export interface ObjectPublicationContext{published?:boolean;version?:string}
export function objectPublicationLabel(model:OntologyModel,objectId:string,context?:ObjectPublicationContext):string{
  if(context&&typeof context.published==='boolean'){
    if(!context.published)return '草稿 · 未随本体版本发布';
    const version=(context.version??'').trim();
    return version?`已随本体版本 ${version} 发布`:'已随本体版本发布';
  }
  const state=objectPublicationState(model,objectId);
  if(state.status==='draft')return '未发布草稿';
  if(state.status==='deleted')return `已发布删除 ${publicationVersionLabel(state.version!)}`;
  return `已发布 ${publicationVersionLabel(state.version!)}${state.status==='modified'?' · 有未发布变更':state.status==='pending-deletion'?' · 待发布删除':''}`;
}

/**
 * Legacy object-owned publication surface, kept only for older callers: the single workbench no
 * longer renders it, because an object type is not published on its own. The workbench derives the
 * object state from its ontology version instead (see `objectPublicationLabel` with a context).
 */
export function ObjectVersions({model,object,initialObjectId='',readonly,busy,onReview}:{model:OntologyModel;object?:OntologyObject;initialObjectId?:string;readonly:boolean;busy:boolean;onReview:(target:PublicationTarget)=>void}){
  const {Button}=useWorkbenchUI(),[selection,setSelection]=useState(initialObjectId);
  const owners=new Map(model.working.objects.map(item=>[item.id,{id:item.id,name:item.name}]));
  for(const release of formalObjectReleases(model))if(!owners.has(release.objectId!))owners.set(release.objectId!,{id:release.objectId!,name:release.objectName||release.objectId!});
  const selectedId=object?.id||selection,owner=owners.get(selectedId),state=selectedId?objectPublicationState(model,selectedId):null;
  const releases=selectedId?formalObjectReleases(model,selectedId).slice().reverse():[];
  const legacy=model.releases.filter(release=>!release.objectId);
  return <section className="moo-modeling-panel">
    <div className="moo-object-section-heading"><div><h2>{object?'本体版本':'版本与发布'}</h2><p>对象类型不单独发布；发布单位是整域本体。正式历史不可修改，恢复只生成新草稿。</p></div></div>
    {!object&&<Field label="发布对象"><NativeSelect value={selection} disabled={busy} onChange={event=>setSelection(event.target.value)}><option value="">请选择本体</option>{[...owners.values()].map(item=><option key={item.id} value={item.id}>{item.name} · {objectPublicationLabel(model,item.id)}</option>)}</NativeSelect></Field>}
    {owner?<>
      <div className="moo-object-section-heading"><div><h3>{owner.name}</h3><p role="status">{objectPublicationLabel(model,selectedId)}</p></div><Button variant="primary" disabled={readonly||busy||state?.status==='deleted'} onClick={()=>onReview({kind:'object',objectId:selectedId})}>{state?.status==='pending-deletion'?'核对并发布删除':'核对并发布本体'}</Button></div>
      {state?.status==='pending-deletion'&&<p className="moo-object-notice">目录草稿已移除，最后正式版本继续有效。发布删除后生成保留历史的删除版本。</p>}
      {state?.status==='deleted'&&<p className="moo-object-muted">本体已正式删除。可从此前非删除版本恢复为目录草稿。</p>}
      {!releases.length&&<p>该本体尚无正式版本。保存草稿后仍须在此核对并发布。</p>}
      {releases.map(release=><article className="moo-modeling-card" key={JSON.stringify([release.objectId,release.version])}>
        <h3>{release.objectName||owner.name} {publicationVersionLabel(release.version)} <span className="moo-object-tag">{release.deleted?'正式删除版本':'正式发布'}</span></h3>
        <p>{release.publishedAt||'未记录发布时间'} · 生效范围：{release.scope||'未记录范围'}</p><p>{release.note||'未记录变更说明'}</p>
        {!release.deleted&&<p>冻结语义引用：{semanticPinsOf(release.snapshot).map(pin=>semanticReferenceLabel(model,pin.semanticId,pin.version)).join('、')||'无'}</p>}
        <details><summary>与当前本体草稿比较</summary><DefinitionDiff model={model} diff={modelDiff(release.snapshot,objectDraftSnapshot(model,selectedId)||{objects:[],deleted:true})}/></details>
        {!release.deleted&&<Button disabled={readonly||busy} onClick={()=>onReview({kind:'restore-object',objectId:selectedId,version:release.version})}>核对恢复为本体草稿</Button>}
      </article>)}
    </>:<p>请先选择本体，再核对发布、比较历史或恢复草稿。</p>}
    {!object&&legacy.length>0&&<section className="moo-modeling-legacy"><h3>旧模型整体历史 · 只读归档</h3><p className="moo-object-muted">这些记录保留原始整体模型，不作为本体正式查询或恢复来源。</p>{legacy.slice().reverse().map((release,index)=><article className="moo-modeling-card" key={JSON.stringify(['legacy',release.version,index])}><h4>归档 v{release.version}</h4><p>{release.publishedAt||'未记录发布时间'} · {release.note||'未记录变更说明'}</p><details><summary>查看归档定义</summary><pre className="moo-modeling-archive">{JSON.stringify(release.snapshot,null,2)}</pre></details></article>)}</section>}
  </section>;
}
