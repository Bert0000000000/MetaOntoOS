import React from 'react';
import type {ModelDirectory,ModelKey} from '../../../contracts/ontology-kernel.ts';

/**
 * Kernel model-version directory. Two presentations share one data source:
 * - flat version list (default, used by the release page);
 * - ontology-grouped list (used by the ontology center landing page): one row per
 *   ontology with its current effective version, plus the versions of that ontology.
 */
export function ModelVersionDirectory({directory,workspaceModel,busy,error,onOpen,onPage,onRefresh,disabled=false,groupByOntology=false,heading='本体版本'}:{directory?:ModelDirectory;workspaceModel?:ModelKey;busy:boolean;error?:string;onOpen:(key:ModelKey)=>void;onPage:(page:number)=>void;onRefresh:()=>void;disabled?:boolean;groupByOntology?:boolean;heading?:string}){
 // The explicit backend marker wins; older responses fall back to the opened workspace model and
 // finally to the per-model active flag.
 const isWorkspaceActive=(item:ModelDirectory['items'][number])=>typeof item.workspaceActive==='boolean'?item.workspaceActive:workspaceModel?item.modelId===workspaceModel.modelId&&item.version===workspaceModel.version:item.active;
 const directoryItems=directory?.items??[];
 const groups:Array<{modelId:string;items:ModelDirectory['items']}>=[];
 if(groupByOntology){
  const byModel=new Map<string,ModelDirectory['items']>();
  for(const item of directoryItems){
   const bucket=byModel.get(item.modelId);
   if(bucket)bucket.push(item);
   else byModel.set(item.modelId,[item]);
  }
  for(const [modelId,items] of byModel)groups.push({modelId,items});
 }
 const keyOf=(item:ModelDirectory['items'][number])=>JSON.stringify([item.modelId,item.version]);
 return <aside className="model-directory" aria-label={groupByOntology?'本体列表':'本体版本目录'} aria-busy={busy}>
  <div className="model-section-heading"><h2>{heading}</h2><button type="button" onClick={onRefresh} disabled={busy}>刷新目录</button></div>
  {error&&<div role="alert" className="model-error">{error}<button type="button" onClick={onRefresh}>重新读取目录</button></div>}
  {busy&&<p role="status">正在读取本体版本目录…</p>}
  {directory&&<>
   <p className="model-muted">共 {directory.pagination.total} 个版本 · 本页 {directory.items.length} 个</p>
   {directory.items.length===0&&<p>当前没有本体版本，可新建本体版本开始。</p>}
   {groupByOntology
    ?<div className="model-ontology-list">{groups.map(group=>{const current=group.items.find(isWorkspaceActive)??group.items[0];return <section key={group.modelId} className="model-ontology"><header className="model-ontology-head"><div><strong>{group.modelId}</strong><p>当前生效 版本 {current.version} · 修订 {current.revision}</p></div><button type="button" disabled={disabled} onClick={()=>onOpen({modelId:current.modelId,version:current.version})}>打开本体</button></header><div className="model-ontology-versions">{group.items.map(item=><button type="button" key={keyOf(item)} disabled={disabled} onClick={()=>onOpen({modelId:item.modelId,version:item.version})}><span>版本 {item.version} · 修订 {item.revision}</span><span>{item.status==='draft'?'草稿':'已发布'}{isWorkspaceActive(item)?' · 当前生效':''}</span></button>)}</div></section>;})}</div>
    :<ul>{directory.items.map(item=><li key={keyOf(item)}><button type="button" disabled={disabled} onClick={()=>onOpen({modelId:item.modelId,version:item.version})}><strong>{item.modelId}</strong><span>版本 {item.version} · 修订 {item.revision}</span><span>{item.status==='draft'?'草稿':'已发布'}{isWorkspaceActive(item)?' · 当前生效':''}</span></button></li>)}</ul>}
   <nav className="model-pagination" aria-label="本体版本目录分页"><button type="button" disabled={busy||directory.pagination.page<=1} onClick={()=>onPage(directory.pagination.page-1)}>上一页</button><span>{directory.pagination.page} / {directory.pagination.totalPages}</span><button type="button" disabled={busy||directory.pagination.page>=directory.pagination.totalPages} onClick={()=>onPage(directory.pagination.page+1)}>下一页</button></nav>
  </>}
 </aside>;
}
