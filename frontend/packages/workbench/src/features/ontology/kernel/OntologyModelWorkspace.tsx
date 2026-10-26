import React,{useEffect,useRef,useState} from 'react';
import type {OntologyKernelService} from '../../../contracts/ontology-kernel.ts';
import {ModelWorkspaceSession,bindModelWorkspaceReloadProtection} from './workspace-state.ts';
import {ModelDefinitionEditor} from './ModelDefinitionEditor';
import {ModelVersionDirectory} from './ModelVersionDirectory';
import {modelIssue} from './model-messages.ts';

export function OntologyModelWorkspace({service,identityKey,session:providedSession}:{service:OntologyKernelService;identityKey?:string;session?:ModelWorkspaceSession}){
 const owner=useRef({service,identityKey,providedSession,session:providedSession??new ModelWorkspaceSession(service)});
 if(owner.current.service!==service||owner.current.identityKey!==identityKey||owner.current.providedSession!==providedSession)owner.current={service,identityKey,providedSession,session:providedSession??new ModelWorkspaceSession(service)};
 const session=owner.current.session;const [,redraw]=useState(0);
 const [local,setLocal]=useState<{session:ModelWorkspaceSession;history:string;newVersion:string;confirm:boolean;error?:string}>({session,history:'',newVersion:'',confirm:false});
 const form=local.session===session?local:{session,history:'',newVersion:'',confirm:false},update=(patch:Partial<typeof form>)=>setLocal({...form,...patch,session});
 const state=session.snapshot,editor=state.editor,pending=state.pending;
 useEffect(()=>{const stop=session.subscribe(()=>redraw(n=>n+1));void session.loadDirectory(1,true);return()=>{stop();if(!providedSession)session.dispose();};},[session,providedSession]);
 useEffect(()=>{if(providedSession||typeof window==='undefined')return;return bindModelWorkspaceReloadProtection(session,window);},[session,providedSession]);
 const readHistory=()=>{if(!editor)return;if(!/^(0|[1-9][0-9]*)$/.test(form.history)||!Number.isSafeInteger(Number(form.history))){update({error:'请输入有效的非负整数修订号。'});return;}update({error:undefined,confirm:false});void session.open(editor.definition,Number(form.history));};
 return <section className="ontology-model-workspace" aria-label="本体模型工作区">
  <header className="model-workspace-header"><div><p className="model-eyebrow">NEO4J · 模型定义</p><h1>本体模型</h1><p className="model-muted">定义对象类型、属性与关系角色。草稿通过校验后，显式发布供数据中心使用。</p></div><button type="button" className="model-primary" disabled={!!pending} onClick={()=>{update({confirm:false,error:undefined});session.create();}}>新建模型</button></header>
  <div className="model-workspace-layout">
   <ModelVersionDirectory directory={state.directory} busy={state.directoryBusy} error={state.directoryError} disabled={!!pending} onOpen={key=>{update({confirm:false,history:'',error:undefined});void session.open(key);}} onPage={page=>void session.loadDirectory(page)} onRefresh={()=>void session.loadDirectory(1,true)}/>
   <main className="model-workspace-main" aria-busy={!!state.busy}>
    {state.error&&<p role="alert" className="model-error">{state.error}</p>}{form.error&&<p role="alert" className="model-error">{form.error}</p>}
    {state.notice&&<p role="status" className="model-notice">{state.notice}</p>}
    {pending&&<section className="model-pending" aria-label="操作核对"><strong>{pending.phase==='committed'?'提交已确认，读回待恢复':pending.phase==='unknown'?'提交结果尚未确认':'正在提交'}</strong><p>操作标识 <code>{pending.command.operationId}</code></p>{pending.receipt&&<p>已提交修订 {pending.receipt.revision}</p>}{pending.phase==='unknown'&&<button type="button" disabled={!!state.busy} onClick={()=>void session.reconcile()}>核对原操作</button>}{pending.phase==='committed'&&<button type="button" disabled={!!state.busy} onClick={()=>void session.readCommitted()}>重新读取已提交修订</button>}</section>}
    {state.busy==='read'&&<p role="status">正在读取模型定义…</p>}
    {!editor&&!state.busy&&<div className="model-empty"><h2>从一个模型开始</h2><p>选择左侧版本，或新建模型。已发布版本与指定修订历史均只读。</p></div>}
    {editor&&<>
     <div className="model-editor-summary"><h2>{editor.definition.modelId||'新模型'} / {editor.definition.version||'新版本'}</h2><span>{editor.historical?'历史修订 · 只读':editor.saved?.status==='published'?'已发布 · 只读':session.dirty?'草稿 · 未保存':'草稿 · 已保存'}{editor.saved?' · 修订 '+editor.saved.revision:''}</span>{editor.saved&&<details><summary>定义摘要</summary><code>{editor.saved.digest}</code></details>}</div>
     <div className="model-toolbar" aria-label="模型版本操作"><button type="button" disabled={session.readonly||!!state.busy} onClick={()=>{update({confirm:false});void session.save();}}>保存草稿</button><button type="button" disabled={session.readonly||session.dirty||!!state.busy||!editor.saved} onClick={()=>{update({confirm:false});void session.check();}}>发布校验</button><button type="button" className="model-primary" disabled={!session.canPublish} onClick={()=>update({confirm:true})}>发布版本</button>{editor.saved&&<button type="button" disabled={!!pending} onClick={()=>{update({confirm:false,error:undefined,history:''});void session.open(editor.definition);}}>读取当前版本</button>}</div>
     {state.check&&<section className="model-check" aria-label="发布校验结果"><strong>{state.check.valid?'校验通过':'校验未通过'}</strong><p>绑定修订 {state.check.revision}，修改任一输入后须重新保存与校验。</p>{state.check.issues.length>0&&<ul>{state.check.issues.map((issue,i)=><li key={i}>{modelIssue(issue.code)}（{issue.code}）</li>)}</ul>}</section>}
     <ModelDefinitionEditor value={editor.definition} readonly={session.readonly} identityLocked={!!editor.saved} onChange={value=>{update({confirm:false});session.edit(value);}}/>
     {editor.saved&&<div className="model-history-tools"><div className="model-fields"><label>历史修订号<input name="model-history-revision" type="number" min="0" step="1" value={form.history} disabled={!!pending} onChange={e=>update({history:e.target.value,error:undefined})}/></label><button type="button" disabled={!!pending} onClick={readHistory}>读取历史修订</button></div><div className="model-fields"><label>新版本标识<input name="model-copy-version" maxLength={128} value={form.newVersion} disabled={!!pending} onChange={e=>update({newVersion:e.target.value,error:undefined})}/></label><button type="button" disabled={!!pending} onClick={()=>{update({confirm:false});session.copyVersion(form.newVersion);}}>复制到新版本</button></div></div>}
    </>}
   </main>
  </div>
  {state.navigation&&<div className="model-dialog-backdrop"><section role="dialog" aria-modal="true" aria-label="保留未保存输入" className="model-dialog"><h2>存在未保存输入</h2><p>保留输入将取消本次切换；放弃输入后读取所选版本。</p><div className="model-toolbar"><button type="button" autoFocus onClick={()=>void session.resolveNavigation('keep')}>保留输入，取消切换</button><button type="button" className="model-danger" onClick={()=>void session.resolveNavigation('discard')}>放弃输入并切换</button></div></section></div>}
  {form.confirm&&session.canPublish&&<div className="model-dialog-backdrop"><section role="dialog" aria-modal="true" aria-label="确认发布模型版本" className="model-dialog"><h2>发布 {editor?.definition.modelId} / {editor?.definition.version}</h2><p>发布后此版本只读，并成为当前生效版本。需要修改时，请复制新版本。</p><div className="model-toolbar"><button type="button" autoFocus onClick={()=>update({confirm:false})}>取消发布</button><button type="button" className="model-primary" onClick={()=>{update({confirm:false});void session.publish();}}>确认发布</button></div></section></div>}
 </section>;
}
