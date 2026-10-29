import React from 'react';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';

export function DcPageHead({eyebrow,title,description,actions,back,backLabel='返回数据目录'}: {eyebrow?:string;title:React.ReactNode;description?:string;actions?:React.ReactNode;back?:()=>void;backLabel?:string}) {
  const {Button}=useWorkbenchUI();
  return <header className="moo-dc-page-head"><div>
    {back&&<Button className="moo-dc-back" size="sm" variant="ghost" onClick={back}>{backLabel}</Button>}
    {eyebrow&&<p className="moo-dc-eyebrow">{eyebrow}</p>}
    <h1>{title}</h1>
    {description&&<p className="moo-dc-description">{description}</p>}
  </div>{actions&&<div className="moo-dc-page-actions">{actions}</div>}</header>;
}

export function DcTag({tone='neutral',children}: {tone?:'good'|'warning'|'neutral';children:React.ReactNode}) {
  return <span className={'moo-dc-tag is-'+tone}>{children}</span>;
}

export function DcNotice({tone='info',children,action}: {tone?:'info'|'good'|'warning';children:React.ReactNode;action?:React.ReactNode}) {
  return <div className={'moo-dc-notice is-'+tone} role={tone==='warning'?'alert':undefined}><div className="moo-dc-notice-body">{children}</div>{action&&<div className="moo-dc-notice-action">{action}</div>}</div>;
}

export function DcEmpty({title,description,action}: {title:string;description:string;action?:React.ReactNode}) {
  return <div className="moo-dc-empty"><h3>{title}</h3><p>{description}</p>{action&&<div className="moo-dc-empty-action">{action}</div>}</div>;
}

export function DcPager({page,total,pageSize,onPage,onSize,label='项',sizes=[10,20,50]}: {page:number;total:number;pageSize:number;onPage:(page:number)=>void;onSize?:(size:number)=>void;label?:string;sizes?:number[]}) {
  const {Button}=useWorkbenchUI();
  const pages=Math.max(1,Math.ceil(total/pageSize)),current=Math.min(Math.max(1,page),pages);
  const start=total?(current-1)*pageSize+1:0,end=Math.min(current*pageSize,total);
  return <div className="moo-dc-pager"><span>显示 {start}–{end} {label}，共 {total} {label}</span><div className="moo-dc-pager-controls">
    {onSize&&<label className="moo-dc-pager-size">每页<select aria-label="每页显示数量" value={pageSize} onChange={event=>onSize(Number(event.target.value))}>{sizes.map(size=><option key={size} value={size}>{size} {label}</option>)}</select></label>}
    <Button size="sm" variant="outline" disabled={current<=1} onClick={()=>onPage(current-1)}>上一页</Button>
    <span className="moo-dc-pager-page">{current} / {pages}</span>
    <Button size="sm" variant="outline" disabled={current>=pages} onClick={()=>onPage(current+1)}>下一页</Button>
  </div></div>;
}
