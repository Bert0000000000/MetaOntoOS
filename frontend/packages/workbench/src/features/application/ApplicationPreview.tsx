import React from 'react';
import type {ApplicationBuilder,ApplicationBuilderFormBlock,ApplicationBuilderNoticeBlock,ApplicationBuilderTableBlock,ApplicationForm} from '../../contracts/application.mjs';
import type {OntologyObject} from '../../contracts/ontology.ts';
import type {ActionDefinition} from '../../contracts/ontology-modeling.ts';
import {parameterNameForProperty,triggerLabel} from './application-builder';

export interface PreviewBindingContext {object?:OntologyObject;action?:ActionDefinition;label?:string}
/** Live authoring preview. Placeholder rows are explicitly labelled and never presented as real data. */
export function ApplicationPreview({builder,forms,object,action,name,description,pageId,onPage,resolveBinding}:{builder:ApplicationBuilder;forms:ApplicationForm[];object?:OntologyObject;action?:ActionDefinition;name:string;description:string;pageId:string;onPage?:(id:string)=>void;resolveBinding?:(bindingId?:string)=>PreviewBindingContext}){
 const page=builder.pages.find(item=>item.id===pageId)??builder.pages[0];if(!page)return null;
 const pageContext=resolveBinding?.(page.bindingId)??{object,action};
 const propName=(id:string)=>pageContext.object?.properties?.find(property=>property.id===id)?.name??id;
 function block(block:ApplicationBuilderNoticeBlock|ApplicationBuilderTableBlock|ApplicationBuilderFormBlock){
  if(block.type==='notice')return <div key={block.id} className="moo-preview-block moo-preview-notice"><span>说明</span><h4>{block.title}</h4><p>{block.body}</p></div>;
  if(block.type==='table')return <div key={block.id} className="moo-preview-block"><div className="moo-preview-block-head"><h4>{block.title}</h4><span>{block.pageSize} 条/页</span></div><div className="moo-preview-table-wrap"><table className="moo-preview-table"><thead><tr>{block.columns.map(column=><th key={column}>{propName(column)}</th>)}</tr></thead><tbody>{[0,1].map(row=><tr key={row}>{block.columns.map((column,index)=><td key={column}>{index===0?`示例记录 ${row+1}`:<span className="moo-preview-placeholder" aria-label="占位值">···</span>}</td>)}</tr>)}</tbody></table></div><p className="moo-preview-note">结构预览 · 示例占位，不是真实业务数据</p></div>;
  const form=forms.find(item=>item.id===block.formId);const formAction=resolveBinding?.(form?.bindingId)?.action??pageContext.action??action;
  const entries=builder.actions.filter(item=>item.formId===block.formId&&(form?.bindingId===undefined||page.bindingId===undefined||page.bindingId===form.bindingId));
  return <div key={block.id} className="moo-preview-block"><div className="moo-preview-block-head"><h4>{block.title}</h4><span>{entries.length} 个动作入口</span></div>{!form?<p className="moo-preview-warning">尚未选择有效表单</p>:<div className="moo-preview-form-grid">{form.fields.map(field=>{const parameter=parameterNameForProperty(field.propertyId,formAction);return <div key={field.propertyId} className="moo-preview-field"><span>{field.label}{field.required&&<b> *</b>}</span><div className={`moo-preview-input ${parameter?'':'moo-preview-input--bound'}`}>{parameter?`输入 ${parameter}`:'由动作绑定写入'}</div></div>;})}</div>}{!!entries.length&&<div className="moo-preview-buttons">{entries.map(entry=><span key={entry.id} className={`moo-preview-button ${entry.emphasis==='primary'?'moo-preview-button--primary':''}`}>{entry.label}</span>)}</div>}<p className="moo-preview-note">发布后在此提交会生成待确认提案，不直接写入。</p></div>;
 }
 return <div className="moo-preview" data-testid="application-builder-preview" data-theme={builder.theme}>
  <div className="moo-preview-label"><span className="moo-preview-live-dot"/>实时结构预览<span>非真实运行数据</span></div>
  <div className={`moo-preview-frame moo-preview-theme-${builder.theme}`}>
   <div className="moo-preview-app-head"><div><span>已发布应用 · 预览</span><h3>{name.trim()||'未命名应用'}</h3><p>{description.trim()||'尚未填写应用说明'}</p></div><span className="moo-preview-chip">{pageContext.label??pageContext.object?.name??pageContext.object?.id??pageContext.action?.name??'待绑定动作'}</span></div>
   <div className="moo-preview-shell">
    <nav className="moo-preview-nav" aria-label="预览页面">{builder.pages.map((item,index)=><button key={item.id} type="button" aria-current={page.id===item.id?'page':undefined} onClick={()=>onPage?.(item.id)}><i>{String(index+1).padStart(2,'0')}</i>{item.title}</button>)}</nav>
    <div className="moo-preview-main"><div className="moo-preview-main-title"><h4>{page.title}</h4><span>{page.blocks.length} 个内容块</span></div>{page.blocks.map(block)}<div className="moo-preview-events"><strong>事件编排</strong><div>{builder.events.length?builder.events.map(event=><span key={event.id}>{triggerLabel(event.trigger)} → {({['refresh-records']:'刷新数据','notice':'提示消息','open-proposal':'打开提案'} as Record<string,string>)[event.effect]}</span>):<em>暂无事件规则</em>}</div></div></div>
   </div>
  </div>
 </div>;
}
