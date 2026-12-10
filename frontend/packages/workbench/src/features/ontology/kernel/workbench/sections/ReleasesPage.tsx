import React from 'react';
import type {ModelKey} from '../../../../../contracts/ontology-kernel.ts';
import {useWorkbenchUI} from '../../../../../ui/WorkbenchUI.tsx';
import {ModelVersionDirectory,ownModelDirectory} from '../../ModelVersionDirectory';
import type {ModelWorkspaceSession} from '../../workspace-state.ts';
import type {ModelDirectory,ModelCheck} from '../../../../../contracts/ontology-kernel.ts';
import type {ModelImpactRender} from '../../../../../contracts/model-impact-injection.ts';
import {modelIssue} from '../../model-messages.ts';

/**
 * 发布批次: the whole-library consumer snapshot gate. It is not an ontology version; each ontology
 * (object type) publishes its own version from its 版本 tab. The consumer impact summary is injected
 * by the data center contract (or shows an explicit not-connected state); the workbench never
 * fabricates instance counts or consumer numbers.
 */
export function ReleasesPage({session,directory,directoryBusy,directoryError,check,busy,identityLocked,history,onHistory,onReadHistory,copyVersion,onCopyVersion,onCopyVersionChange,onOpenDirectory,onPageDirectory,onRefreshDirectory,dataCenterImpact,onOpenArchive}:{
 session:ModelWorkspaceSession;
 directory?:ModelDirectory;directoryBusy:boolean;directoryError?:string;
 check?:ModelCheck;busy:boolean;identityLocked:boolean;
 history:string;onHistory:(value:string)=>void;onReadHistory:()=>void;
 copyVersion:string;onCopyVersionChange:(value:string)=>void;onCopyVersion:()=>void;
 onOpenDirectory:(key:ModelKey)=>void;onPageDirectory:(page:number)=>void;onRefreshDirectory:()=>void;
 dataCenterImpact?:ModelImpactRender;onOpenArchive?:()=>void;
}){
 const {Button,Input}=useWorkbenchUI();
 const modelId=session.snapshot.editor?.key.modelId??'',version=session.snapshot.editor?.key.version??'';
 // A version is a revision of *this* ontology, so the publishing page never lists other model
 // containers as a pickable level; it only shows the current ontology's own records.
 const ownDirectory=ownModelDirectory(directory,modelId);
  return <div className="moo-releases-layout">
   <section className="moo-modeling-panel moo-release-panel">
    <div className="moo-object-section-heading"><div><h2>发布批次</h2><p>发布批次是整库消费快照，不是本体版本。保存为草稿修订，校验后发布；各本体自己的版本请在本体页「版本」页签发布。</p></div></div>
   {/* An existing ontology keeps its identity: it is the page context, not a field to read or
       edit. Only a brand-new draft still asks for the two identifiers it has not fixed yet. */}
    {!identityLocked&&<div className="model-fields moo-model-identity"><label>本体库标识<Input name="model-id" maxLength={128} value={modelId} disabled={busy} onChange={event=>session.setKey({modelId:event.target.value})} placeholder="例如：供应本体库"/></label><label>批次标识<Input name="model-version" maxLength={128} value={version} disabled={busy} onChange={event=>session.setKey({version:event.target.value})} placeholder="例如：2026.11.1"/></label></div>}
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
    <div className="model-fields"><label>批次修订号<Input name="model-history-revision" type="number" min="0" step="1" value={history} disabled={busy} onChange={event=>onHistory(event.target.value)}/></label><Button type="button" disabled={busy} onClick={onReadHistory}>读取历史修订</Button></div>
    <div className="model-fields"><label>新批次标识<Input name="model-copy-version" maxLength={128} value={copyVersion} disabled={busy} onChange={event=>onCopyVersionChange(event.target.value)}/></label><Button type="button" disabled={busy} onClick={onCopyVersion}>复制到新批次草稿</Button></div>   </div>
   {onOpenArchive&&<p className="moo-object-muted">旧建模只读归档：<Button type="button" onClick={onOpenArchive}>打开旧建模归档</Button>（旧数据只读保留，不再作为本体权威）。</p>}
  </section>
  <ModelVersionDirectory directory={ownDirectory} busy={directoryBusy} error={directoryError} onOpen={onOpenDirectory} onPage={onPageDirectory} onRefresh={onRefreshDirectory} disabled={busy} heading="发布批次记录" showModelId={false}/>
 </div>;
}
