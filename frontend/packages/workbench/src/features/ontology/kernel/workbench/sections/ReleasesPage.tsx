import React from 'react';
import type {ModelKey} from '../../../../../contracts/ontology-kernel.ts';
import type {OntologyModel} from '../../../../../contracts/ontology.ts';
import {formalObjectReleases} from '../../../../../services/object-publication.ts';
import {useWorkbenchUI} from '../../../../../ui/WorkbenchUI.tsx';
import {ModelVersionDirectory,ownModelDirectory} from '../../ModelVersionDirectory';
import {ModelVersionCompare} from '../../ModelVersionCompare';
import type {ModelWorkspaceSession} from '../../workspace-state.ts';
import {LegacyReleaseArchive} from '../workbench-dialogs.tsx';
import type {ModelDirectory,ModelCheck} from '../../../../../contracts/ontology-kernel.ts';
import type {ModelImpactRender} from '../../../../../contracts/model-impact-injection.ts';
import {modelIssue} from '../../model-messages.ts';

/**
 * 版本与发布: model identity, kernel version directory, revision history, publication check and
 * the read-only archive of legacy object-level releases. The consumer impact summary is injected
 * by the data center contract (or shows an explicit not-connected state); the workbench never
 * fabricates instance counts or consumer numbers.
 */
export function ReleasesPage({session,model,directory,directoryBusy,directoryError,check,busy,identityLocked,history,onHistory,onReadHistory,copyVersion,onCopyVersion,onCopyVersionChange,onOpenDirectory,onPageDirectory,onRefreshDirectory,dataCenterImpact,onOpenArchive}:{
 session:ModelWorkspaceSession;model:OntologyModel;
 directory?:ModelDirectory;directoryBusy:boolean;directoryError?:string;
 check?:ModelCheck;busy:boolean;identityLocked:boolean;
 history:string;onHistory:(value:string)=>void;onReadHistory:()=>void;
 copyVersion:string;onCopyVersionChange:(value:string)=>void;onCopyVersion:()=>void;
 onOpenDirectory:(key:ModelKey)=>void;onPageDirectory:(page:number)=>void;onRefreshDirectory:()=>void;
 dataCenterImpact?:ModelImpactRender;onOpenArchive?:()=>void;
}){
 const {Button,Input}=useWorkbenchUI();
 const releases=formalObjectReleases(model);
 const modelId=session.snapshot.editor?.key.modelId??'',version=session.snapshot.editor?.key.version??'';
 // A版本 is a revision of *this* ontology, so the publishing page never lists other model
 // containers as a pickable level; it only shows the current ontology's own records.
 const ownDirectory=ownModelDirectory(directory,modelId);
 return <div className="moo-releases-layout">
  <section className="moo-modeling-panel moo-release-panel">
   <div className="moo-object-section-heading"><div><h2>版本与发布</h2><p>内核本体版本不可变；保存为草稿修订，校验后显式发布。回退按版本切换处理。</p></div></div>
   {/* An existing ontology keeps its identity: it is the page context, not a field to read or
       edit. Only a brand-new draft still asks for the two identifiers it has not fixed yet. */}
   {!identityLocked&&<div className="model-fields moo-model-identity"><label>本体标识<Input name="model-id" maxLength={128} value={modelId} disabled={busy} onChange={event=>session.setKey({modelId:event.target.value})} placeholder="例如：供应本体"/></label><label>版本标识<Input name="model-version" maxLength={128} value={version} disabled={busy} onChange={event=>session.setKey({version:event.target.value})} placeholder="例如：22"/></label></div>}
   {check&&<section className="model-check" aria-label="发布校验结果"><strong>{check.valid?'校验通过':'校验未通过'}</strong><p>绑定修订 {check.revision}；修改任一输入后须重新保存与校验。</p>{check.issues.length>0&&<ul>{check.issues.map((issue,index)=><li key={index}>{modelIssue(issue.code)}（{issue.code}）</li>)}</ul>}</section>}
   <section className="moo-release-impact" aria-label="数据中心消费者影响摘要">
    <h3>数据中心消费者影响摘要</h3>
    {(()=>{
     const editor=session.snapshot.editor;
     const impact=editor?dataCenterImpact?.({modelId:editor.key.modelId,version:editor.key.version,candidateDefinition:editor.definition}):undefined;
     return impact??<p className="moo-object-muted" role="status">数据中心影响分析接口尚未接入；发布前请到数据中心核对映射运行、应用动作与 AI 工具引用；本面板不伪造影响数字。</p>;
    })()}
   </section>
   <div className="model-history-tools">
    <div className="model-fields"><label>历史修订号<Input name="model-history-revision" type="number" min="0" step="1" value={history} disabled={busy} onChange={event=>onHistory(event.target.value)}/></label><Button type="button" disabled={busy} onClick={onReadHistory}>读取历史修订</Button></div>
    <div className="model-fields"><label>新版本标识<Input name="model-copy-version" maxLength={128} value={copyVersion} disabled={busy} onChange={event=>onCopyVersionChange(event.target.value)}/></label><Button type="button" disabled={busy} onClick={onCopyVersion}>复制到新版本</Button></div>   </div>
   {onOpenArchive&&<p className="moo-object-muted">旧建模只读归档：<Button type="button" onClick={onOpenArchive}>打开旧建模归档</Button>（旧数据只读保留，不再作为本体权威）。</p>}
  </section>
  <ModelVersionDirectory directory={ownDirectory} busy={directoryBusy} error={directoryError} onOpen={onOpenDirectory} onPage={onPageDirectory} onRefresh={onRefreshDirectory} disabled={busy} heading="本体的版本记录" showModelId={false}/>
  {/* A8: historical versions stay comparable without opening/editing them. Both sides are read
      from the kernel; the panel only computes and renders the difference. */}
  <ModelVersionCompare modelId={modelId} items={ownDirectory?.items??[]} directoryBusy={directoryBusy} directoryError={directoryError} disabled={busy} loadVersion={key=>session.readVersion(key)}/>
  <section className="moo-modeling-panel moo-release-archive" aria-label="对象级正式版本只读归档">
   <div className="moo-object-section-heading"><div><h3>对象级正式版本 · 只读归档</h3><p>旧对象级 release 不迁入内核，也不在此提供发布或恢复。</p></div></div>
   <LegacyReleaseArchive releases={releases.map(release=>({version:release.version,objectName:release.objectName,scope:release.scope,note:release.note,publishedAt:release.publishedAt,deleted:release.deleted}))}/>
  </section>
 </div>;
}
