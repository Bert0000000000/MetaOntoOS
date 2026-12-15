import React,{useEffect,useState} from 'react';
import type {ModelKey} from '../../../../../contracts/ontology-kernel.ts';
import {useWorkbenchUI} from '../../../../../ui/WorkbenchUI.tsx';
import {ModelVersionDirectory,ownModelDirectory} from '../../ModelVersionDirectory';
import type {ModelWorkspaceSession} from '../../workspace-state.ts';
import type {ModelDirectory,ModelCheck} from '../../../../../contracts/ontology-kernel.ts';
import type {ModelImpactRender} from '../../../../../contracts/model-impact-injection.ts';
import {modelIssue} from '../../model-messages.ts';

/**
 * ADR 0024: each ontology (object type) publishes its own version here; there is no library-level
 * publication batch. The consumer impact summary is injected by the data center contract (or shows
 * an explicit not-connected state); the workbench never fabricates instance counts or numbers.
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
 const scopedReader=typeof session.loadModelVersions==='function';
 const [versionCursor,setVersionCursor]=useState({modelId:'',page:1});
 const versionPage=versionCursor.modelId===modelId?versionCursor.page:1;
 const [refreshKey,setRefreshKey]=useState(0);
 const [scoped,setScoped]=useState<{modelId:string;page:number;directory?:ModelDirectory;busy:boolean;error?:string}|null>(null);
 useEffect(()=>{
  if(!scopedReader||!modelId){setScoped(null);return;}
  const abort=new AbortController();let live=true;
  setScoped({modelId,page:versionPage,busy:true});
  void session.loadModelVersions(modelId,versionPage,abort.signal).then(value=>{
   if(!live||abort.signal.aborted)return;
   if(value.items.some(item=>item.modelId!==modelId))throw Error('本体版本目录返回了其他对象类型的版本，请刷新后重试。');
   setScoped({modelId,page:versionPage,busy:false,directory:value});
  }).catch(error=>{
   if(live&&!abort.signal.aborted)setScoped({modelId,page:versionPage,busy:false,error:error instanceof Error?error.message:'本体版本目录读取失败，请重试。'});
  });
  return ()=>{live=false;abort.abort();};
 },[session,modelId,versionPage,refreshKey,scopedReader]);
 // Legacy embedders without the scoped reader keep the passed directory, scoped to this type.
 const ownDirectory=scopedReader?scoped?.directory:ownModelDirectory(directory,modelId);
 const ownBusy=scopedReader?(modelId?Boolean(scoped?.busy)||scoped?.modelId!==modelId||scoped?.page!==versionPage:false):directoryBusy;
 const ownError=scopedReader?scoped?.error:directoryError;
  return <div className="moo-releases-layout">
   <section className="moo-modeling-panel moo-release-panel">
    <div className="moo-object-section-heading"><div><h2>本体版本</h2><p>每个对象类型独立版本。保存为草稿、校验后发布；发布后该版本只读，历史版本保留。</p></div></div>
    {/* An existing ontology keeps its identity: it is the page context, not a field to read or
        edit. Only a draft that still has no fixed identity asks for the two identifiers. */}
    {!identityLocked&&<div className="model-fields moo-model-identity"><label>本体标识（对象类型标识）<Input name="model-id" maxLength={128} value={modelId} disabled={busy} onChange={event=>session.setKey({modelId:event.target.value})} placeholder="例如：ot-mfg-0001"/></label><label>版本标识<Input name="model-version" maxLength={128} value={version} disabled={busy} onChange={event=>session.setKey({version:event.target.value})} placeholder="例如：1.0"/></label></div>}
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
     <div className="model-fields"><label>内核修订号<Input name="model-history-revision" type="number" min="0" step="1" value={history} disabled={busy} onChange={event=>onHistory(event.target.value)}/></label><Button type="button" disabled={busy} onClick={onReadHistory}>读取历史修订</Button></div>
     <div className="model-fields"><label>新版本标识<Input name="model-copy-version" maxLength={128} value={copyVersion} disabled={busy} onChange={event=>onCopyVersionChange(event.target.value)}/></label><Button type="button" disabled={busy} onClick={onCopyVersion}>复制到新版本</Button></div>   </div>
   {onOpenArchive&&<p className="moo-object-muted">旧建模只读归档：<Button type="button" onClick={onOpenArchive}>打开旧建模归档</Button>（旧数据只读保留，不再作为本体权威）。</p>}
  </section>
  <ModelVersionDirectory directory={ownDirectory} busy={ownBusy} error={ownError} onOpen={onOpenDirectory} onPage={pageIndex=>{if(scopedReader)setVersionCursor({modelId,page:Math.max(1,pageIndex)});else onPageDirectory(pageIndex);}} onRefresh={()=>{if(scopedReader)setRefreshKey(value=>value+1);else onRefreshDirectory();}} disabled={busy} heading="本体版本记录" showModelId={false}/>
 </div>;
}
