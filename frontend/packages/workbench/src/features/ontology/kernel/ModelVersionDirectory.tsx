import React from 'react';
import type {ModelDirectory,ModelKey} from '../../../contracts/ontology-kernel.ts';

export function ModelVersionDirectory({directory,workspaceModel,busy,error,onOpen,onPage,onRefresh,disabled=false}:{directory?:ModelDirectory;workspaceModel?:ModelKey;busy:boolean;error?:string;onOpen:(key:ModelKey)=>void;onPage:(page:number)=>void;onRefresh:()=>void;disabled?:boolean}){
 // The explicit backend marker wins; older responses fall back to the opened workspace model and
 // finally to the per-model active flag.
 const isWorkspaceActive=(item:ModelDirectory['items'][number])=>typeof item.workspaceActive==='boolean'?item.workspaceActive:workspaceModel?item.modelId===workspaceModel.modelId&&item.version===workspaceModel.version:item.active;
 return <aside className="model-directory" aria-label="本体版本目录" aria-busy={busy}>
  <div className="model-section-heading"><h2>本体版本</h2><button type="button" onClick={onRefresh} disabled={busy}>刷新目录</button></div>
  {error&&<div role="alert" className="model-error">{error}<button type="button" onClick={onRefresh}>重新读取目录</button></div>}
  {busy&&<p role="status">正在读取本体版本目录…</p>}
  {directory&&<>
   <p className="model-muted">共 {directory.pagination.total} 个版本 · 本页 {directory.items.length} 个</p>
   {directory.items.length===0&&<p>当前没有本体版本，可新建本体版本开始。</p>}
   <ul>{directory.items.map(item=><li key={JSON.stringify([item.modelId,item.version])}><button type="button" disabled={disabled} onClick={()=>onOpen({modelId:item.modelId,version:item.version})}><strong>{item.modelId}</strong><span>版本 {item.version} · 修订 {item.revision}</span><span>{item.status==='draft'?'草稿':'已发布'}{isWorkspaceActive(item)?' · 当前生效':''}</span></button></li>)}</ul>
   <nav className="model-pagination" aria-label="本体版本目录分页"><button type="button" disabled={busy||directory.pagination.page<=1} onClick={()=>onPage(directory.pagination.page-1)}>上一页</button><span>{directory.pagination.page} / {directory.pagination.totalPages}</span><button type="button" disabled={busy||directory.pagination.page>=directory.pagination.totalPages} onClick={()=>onPage(directory.pagination.page+1)}>下一页</button></nav>
  </>}
 </aside>;
}
