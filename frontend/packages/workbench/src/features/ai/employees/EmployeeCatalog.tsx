import React from 'react';
import type {AiCatalog,AiEmployeeResource} from '../../../contracts/ai.ts';
import {useWorkbenchUI} from '../../../ui/WorkbenchUI';
export const employeeStatus=(r:AiEmployeeResource)=>r.status==='disabled'?'已停用':r.publishedVersion===null?'草稿':`已发布 v${r.publishedVersion}`;
export function EmployeeCatalog({catalog,search,onSearch,onSelect,onNew,onMore,selected,busy}:{catalog:AiCatalog;search:string;onSearch:(text:string)=>void;onSelect:(r:AiEmployeeResource)=>void;onNew:()=>void;onMore:()=>void;selected?:string;busy:boolean}){
 const {Button,Input}=useWorkbenchUI();
 return <aside className="moo-ai-catalog" aria-label="数字员工目录"><div className="moo-ai-toolbar"><h2>数字员工</h2><form onSubmit={e=>{e.preventDefault();onSearch(new FormData(e.currentTarget).get('search') as string);}}><Input aria-label="搜索数字员工" name="search" placeholder="搜索名称、标识、描述" defaultValue={search} maxLength={200}/><Button type="submit" disabled={busy}>搜索</Button></form><Button variant="primary" disabled={!catalog.canWrite||busy} onClick={onNew}>新建数字员工</Button></div><ul>{catalog.resources.map(resource=>resource.kind==='employee'&&<li key={resource.id}><Button aria-current={selected===resource.id} disabled={busy} onClick={()=>onSelect(resource)}><strong>{resource.name}</strong><small>{resource.key} · {employeeStatus(resource)}</small><small>{resource.draft.role||'角色待填写'}</small></Button></li>)}</ul>{!catalog.resources.length&&<p className="moo-ai-empty">暂无符合条件的数字员工。</p>}{catalog.nextCursor&&<Button disabled={busy} onClick={onMore}>加载更多员工</Button>}</aside>;
}
