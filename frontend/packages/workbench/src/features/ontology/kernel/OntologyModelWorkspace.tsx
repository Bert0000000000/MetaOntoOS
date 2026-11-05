import React,{useEffect,useRef,useState} from 'react';
import type {OntologyKernelService} from '../../../contracts/ontology-kernel.ts';
import {ModelWorkspaceSession,bindModelWorkspaceReloadProtection} from './workspace-state.ts';
import {ModelVersionDirectory} from './ModelVersionDirectory';
import {OntologyWorkbenchEditor} from './workbench/OntologyWorkbenchEditor.tsx';
import type {BusinessPage,ObjectTab} from './workbench/record-templates.ts';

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
 dataPreview?:React.ReactNode;
 dataCenterImpact?:React.ReactNode;
}

/**
 * The only ontology model workspace: kernel model versions are opened/edited through one session.
 * With no version open it shows the kernel version directory; with an open model it renders the
 * existing object-centered workbench layout on top of the same session.
 */
export function OntologyModelWorkspace({service,identityKey,initialPage,initialTab,initialObjectId,onOpenArchive,onOpenDataCenter,onOpenRecognition,dataPreview,dataCenterImpact,session:providedSession}:OntologyModelWorkspaceProps){
 const owner=useRef({service,identityKey,providedSession,session:providedSession??new ModelWorkspaceSession(service)});
 if(owner.current.service!==service||owner.current.identityKey!==identityKey||owner.current.providedSession!==providedSession)owner.current={service,identityKey,providedSession,session:providedSession??new ModelWorkspaceSession(service)};
 const session=owner.current.session;const [,redraw]=useState(0);
 useEffect(()=>{const stop=session.subscribe(()=>redraw(value=>value+1));void session.loadDirectory(1,true);return()=>{stop();if(!providedSession)session.dispose();};},[session,providedSession]);
 useEffect(()=>{if(providedSession||typeof window==='undefined')return;return bindModelWorkspaceReloadProtection(session,window);},[session,providedSession]);
 const editor=session.snapshot.editor;
 if(editor)return <OntologyWorkbenchEditor session={session} identityKey={identityKey} initialPage={initialPage} initialTab={initialTab} initialObjectId={initialObjectId} onOpenArchive={onOpenArchive} onOpenDataCenter={onOpenDataCenter} onOpenRecognition={onOpenRecognition} dataPreview={dataPreview} dataCenterImpact={dataCenterImpact}/>;
 const directory=session.snapshot.directory,directoryError=session.snapshot.directoryError,directoryBusy=session.snapshot.directoryBusy;
 return <section className="ontology-model-landing" aria-label="本体模型工作区">
  <header className="model-workspace-header"><div><p className="model-eyebrow">NEO4J · 模型定义</p><h1>本体工作台</h1><p className="model-muted">打开内核模型版本，在对象主线工作台编辑对象、属性、关系、动作编排、来源绑定与语义；保存与发布只经语义内核命令。</p></div><button type="button" className="model-primary" disabled={!!session.snapshot.pending} onClick={()=>session.create()}>新建模型</button></header>
  <div className="model-workspace-layout">
   <ModelVersionDirectory directory={directory} busy={directoryBusy} error={directoryError} disabled={!!session.snapshot.pending} onOpen={key=>void session.open(key)} onPage={page=>void session.loadDirectory(page)} onRefresh={()=>void session.loadDirectory(1,true)}/>
   <main className="model-workspace-main" aria-busy={!!session.snapshot.busy}>
    {session.snapshot.error&&<p role="alert" className="model-error">{session.snapshot.error}</p>}
    {session.snapshot.notice&&<p role="status" className="model-notice">{session.snapshot.notice}</p>}
    {session.snapshot.pending&&<section className="model-pending" aria-label="操作核对"><strong>{session.snapshot.pending.phase==='committed'?'提交已确认，读回待恢复':session.snapshot.pending.phase==='unknown'?'提交结果尚未确认':'正在提交'}</strong><p>操作标识 <code>{session.snapshot.pending.command.operationId}</code></p>{session.snapshot.pending.phase==='unknown'&&<button type="button" disabled={!!session.snapshot.busy} onClick={()=>void session.reconcile()}>核对原操作</button>}{session.snapshot.pending.phase==='committed'&&<button type="button" disabled={!!session.snapshot.busy} onClick={()=>void session.readCommitted()}>重新读取已提交修订</button>}</section>}
    {session.snapshot.busy==='read'&&<p role="status">正在读取模型定义…</p>}
    <div className="model-empty"><h2>从一个模型开始</h2><p>选择左侧模型版本，或新建模型。已发布版本与指定修订历史均只读；编辑前请复制新版本。</p></div>
   </main>
  </div>
 </section>;
}
