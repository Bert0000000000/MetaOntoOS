import React,{useState} from 'react';
import type {ModelDirectory,ModelKey} from '../../../contracts/ontology-kernel.ts';
import {isInternalWorkingCopy,splitInternalVersions} from './model-directory.ts';

type DirectoryItem=ModelDirectory['items'][number];

/**
 * Kernel model-version directory. Two presentations share one data source:
 * - flat version list (default, used by the release page);
 * - ontology-grouped list (used by the ontology center landing page): one row per
 *   ontology with its current effective version, plus the versions of that ontology.
 *
 * The grouped presentation never claims a version is effective when the page only carries
 * drafts or historical revisions: it names what it actually resolved (workspace pointer,
 * kernel active pointer, newest published revision, or draft-only) and opens exactly the
 * version it names.
 *
 * `auto-*` containers are internal working copies, never user versions: both presentations
 * exclude them from the version list and expose them in one separate, explicitly non-version
 * region, so the page counts never double-count a hidden container.
 */
const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const revisionOf = (item: DirectoryItem): number => (typeof item.revision === 'number' ? item.revision : 0);
const statusText = (item: DirectoryItem): string => (item.status === 'draft' ? '草稿' : '已发布');
const byRevisionDesc = (left: DirectoryItem, right: DirectoryItem): number => revisionOf(right) - revisionOf(left);
const byModelId = (left: {modelId: string}, right: {modelId: string}): number => str(left.modelId).localeCompare(str(right.modelId), 'zh-Hans');

/** How the grouped list resolved the version it offers to open. */
type Effective={item:DirectoryItem;kind:'workspace'|'active'|'published'|'draft'};

/**
 * Resolve the version to open for one ontology, preferring what the backend explicitly marks:
 * the bound workspace model first, then the kernel's per-`modelId` active pointer, then the
 * newest published revision, and only then the newest revision of a draft-only ontology.
 */
function effectiveVersion(items:DirectoryItem[],isWorkspaceActive:(item:DirectoryItem)=>boolean):Effective|undefined{
 if(items.length===0)return undefined;
 const marked=items.find(item=>item.workspaceActive===true)??items.find(isWorkspaceActive);
 if(marked)return {item:marked,kind:items.some(item=>item.workspaceActive===true)?'workspace':'active'};
 const published=items.filter(item=>item.status==='published').sort(byRevisionDesc)[0];
 if(published)return {item:published,kind:'published'};
 return {item:[...items].sort(byRevisionDesc)[0],kind:'draft'};
}

function effectiveText(effective:Effective):string{
 const version=`批次 ${effective.item.version} · 内核修订 ${revisionOf(effective.item)}`;
 if(effective.kind==='draft')return `仅草稿 ${version}`;
 if(effective.kind==='published')return `最近发布 ${version}`;
 return `当前生效 ${version}`;
}

export {ownModelDirectory,isInternalWorkingCopy,splitInternalVersions} from './model-directory.ts';

export function ModelVersionDirectory({directory,workspaceModel,busy,error,onOpen,onPage,onRefresh,disabled=false,groupByOntology=false,heading='发布批次',showModelId=true}:{directory?:ModelDirectory;workspaceModel?:ModelKey;busy:boolean;error?:string;onOpen:(key:ModelKey)=>void;onPage:(page:number)=>void;onRefresh:()=>void;disabled?:boolean;groupByOntology?:boolean;heading?:string;showModelId?:boolean}){
 // The explicit backend marker wins; older responses fall back to the opened workspace model and
 // finally to the per-model active flag.
 const isWorkspaceActive=(item:DirectoryItem)=>typeof item.workspaceActive==='boolean'?item.workspaceActive:workspaceModel?item.modelId===workspaceModel.modelId&&item.version===workspaceModel.version:item.active;
 const directoryItems=directory?.items??[];
 // `auto-*` containers are internal working copies, not versions a user named. They never enter
 // the user version list; they stay reachable in the separate, explicitly non-version region.
 const {visible:visibleItems,internal:internalItems}=splitInternalVersions(directoryItems);
 const [filter,setFilter]=useState('');
 const query=filter.trim().toLocaleLowerCase();
 const groups:Array<{modelId:string;items:DirectoryItem[];effective?:Effective;workspace:boolean}>=[]; 
 if(groupByOntology){
  const byModel=new Map<string,DirectoryItem[]>();
  for(const item of visibleItems){
   const bucket=byModel.get(item.modelId);
   if(bucket)bucket.push(item);
   else byModel.set(item.modelId,[item]);
  }
  for(const [modelId,items] of byModel)groups.push({modelId,items,effective:effectiveVersion(items,isWorkspaceActive),workspace:items.some(item=>item.workspaceActive===true)});
  // The bound workspace ontology leads; the rest keep a stable name order so a refresh or a page
  // turn does not reshuffle what the user was reading.
  groups.sort((left,right)=>Number(right.workspace)-Number(left.workspace)||byModelId(left,right));
 }
 const visibleGroups=query?groups.filter(group=>group.modelId.toLocaleLowerCase().includes(query)):groups;
 const keyOf=(item:DirectoryItem)=>JSON.stringify([item.modelId,item.version]);
 return <aside className="model-directory" aria-label={groupByOntology?'本体资源目录':'发布批次目录'} aria-busy={busy}>
  <div className="model-section-heading"><h2>{heading}</h2><button type="button" onClick={onRefresh} disabled={busy}>刷新目录</button></div>
  {error&&<div role="alert" className="model-error">{error}<button type="button" onClick={onRefresh}>重新读取目录</button></div>}
  {busy&&<p role="status">正在读取本体版本目录…</p>}
  {directory&&<>
   {groupByOntology
    ?<div className="model-directory-toolbar">
     <label className="model-directory-search"><span>筛选本体</span><input type="search" name="ontology-filter" value={filter} placeholder="输入本体名称" disabled={busy} onChange={event=>setFilter(event.target.value)}/></label>
     <p className="model-muted" role="status">{query?`匹配 ${visibleGroups.length} / 共 ${groups.length} 个本体`:`共 ${groups.length} 个本体 · 本页 ${visibleItems.length} 个批次`}{!query&&internalItems.length>0?` · 隐藏 ${internalItems.length} 个内部工作副本`:''}{query&&<button type="button" className="model-directory-clear" onClick={()=>setFilter('')}>清除筛选</button>}</p>
    </div>
    :<p className="model-muted">共 {directory.pagination.total} 个批次 · 本页 {visibleItems.length} 个{internalItems.length>0?` · 隐藏 ${internalItems.length} 个内部工作副本`:''}</p>}
   {directory.items.length===0&&<p className="model-directory-empty">{groupByOntology?'当前还没有本体。上传文档识别，或用“新建本体”创建第一个本体。':'当前没有发布批次，可新建发布批次开始。'}</p>}
   {directory.items.length>0&&visibleItems.length===0&&<p className="model-directory-empty" role="status">本页 {internalItems.length} 个条目都是内部工作副本（auto-*），不是本体版本；可翻页查看本体版本，或在下方展开内部工作副本。</p>}
   {directory.items.length>0&&groupByOntology&&visibleGroups.length===0&&<p className="model-directory-empty" role="status">没有名称包含“{filter.trim()}”的本体。<button type="button" onClick={()=>setFilter('')}>清除筛选</button></p>}
   {groupByOntology
    ?<div className="model-ontology-list">{visibleGroups.map(group=>{const effective=group.effective;return <section key={group.modelId} className="model-ontology" aria-label={`本体 ${group.modelId}`}><header className="model-ontology-head"><div><strong>{group.modelId}</strong><p>{effective?effectiveText(effective):'暂无可用版本'}</p><p className="model-ontology-count">{group.items.length} 个批次{group.workspace?' · 当前工作区':''}</p></div>{effective&&<button type="button" disabled={disabled} onClick={()=>onOpen({modelId:effective.item.modelId,version:effective.item.version})}>打开本体</button>}</header><div className="model-ontology-versions">{[...group.items].sort(byRevisionDesc).map(item=><button type="button" key={keyOf(item)} disabled={disabled} aria-current={effective&&item===effective.item?'true':undefined} onClick={()=>onOpen({modelId:item.modelId,version:item.version})}><span>批次 {item.version} · 内核修订 {revisionOf(item)}</span><span>{statusText(item)}{isWorkspaceActive(item)?' · 当前生效':''}</span></button>)}</div></section>;})}</div>
    :<ul>{visibleItems.map(item=><li key={keyOf(item)}><button type="button" disabled={disabled} onClick={()=>onOpen({modelId:item.modelId,version:item.version})}>{showModelId&&<strong>{item.modelId}</strong>}<span>批次 {item.version} · 内核修订 {item.revision}</span><span>{statusText(item)}{isWorkspaceActive(item)?' · 当前生效':''}</span></button></li>)}</ul>}
   {internalItems.length>0&&<details className="model-directory-internal">
    <summary>内部工作副本（{internalItems.length}）· 非本体版本</summary>
    <p className="model-muted">识别采纳与自动登记写入的 auto-* 工作副本：不是用户命名的本体版本，不出现在上面的版本列表，也不作为发布或对比对象。</p>
    <ul>{internalItems.map(item=><li key={keyOf(item)}><button type="button" disabled={disabled} onClick={()=>onOpen({modelId:item.modelId,version:item.version})}>{showModelId&&<strong>{item.modelId}</strong>}<span>内部工作副本 {item.version} · 修订 {item.revision}</span><span>{statusText(item)}</span></button></li>)}</ul>
   </details>}
   <nav className="model-pagination" aria-label="本体版本目录分页"><button type="button" disabled={busy||directory.pagination.page<=1} onClick={()=>onPage(directory.pagination.page-1)}>上一页</button><span>{directory.pagination.page} / {directory.pagination.totalPages}</span><button type="button" disabled={busy||directory.pagination.page>=directory.pagination.totalPages} onClick={()=>onPage(directory.pagination.page+1)}>下一页</button></nav>
   {groupByOntology&&directory.pagination.totalPages>1&&<p className="model-pagination-note">分页按版本统计：本页只包含第 {directory.pagination.page} 页的版本，同一本体的其他版本可能在后续页。</p>}
  </>}
 </aside>;
}
