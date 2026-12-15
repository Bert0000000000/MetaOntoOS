import React from 'react';
import type {OntologyModel,OntologyObject,OntologyProperty} from '../../../../contracts/ontology.ts';
import {ontologyPropertyTypeNames} from '../../../../contracts/ontology.ts';
import {formalObjectReleases,semanticReferenceLabel} from '../../../../services/object-publication.ts';
import {objectPublicationLabel} from '../../ObjectVersions';
import {useWorkbenchUI} from '../../../../ui/WorkbenchUI.tsx';
import {ObjectTree} from '../../ObjectTree';
import {propertyOriginNames} from '../../PropertyEditor';
import {recordLabel,type RecordCollection} from './record-templates.ts';
import type {FormRecord} from '../../modeling-fields.ts';
import type {OntologyDataPreviewContent} from '../../../data/OntologyObjectDataPreview.tsx';
import {objectTabs} from './record-templates.ts';
import type {ObjectTab} from './record-templates.ts';
import {TYPE_MODEL_DELETE_LOCKED,TYPE_MODEL_SINGLE_OBJECT} from '../type-model.ts';

type DeleteRequest={kind:'object';object:OntologyObject}|{kind:'property';property:OntologyProperty};

export interface ObjectDirectoryPageProps{
 model:OntologyModel;revision:number;
 selectedId:string;tab:ObjectTab;query:string;readonly:boolean;busy:boolean;draftCount:number;
 onSelect:(id:string)=>void;onTab:(tab:ObjectTab)=>void;onQuery:(query:string)=>void;
 onCreate:()=>void;onOpenInbox:()=>void;
 onBeginObject:(value?:OntologyObject,parentId?:string)=>void;
 onBeginProperty:(value?:OntologyProperty)=>void;
 onRequestDelete:(request:DeleteRequest)=>void;
 onCreateRecord:(collection:RecordCollection)=>void;
 onEditRecord:(collection:RecordCollection,value:FormRecord)=>void;
 onDeleteRecord:(collection:RecordCollection,id:string,name:string)=>void;
 onOpenDataCenter?:()=>void;dataPreview?:OntologyDataPreviewContent;
 /** Publish this ontology's own version (object release). */
 modelKey?:{modelId:string;version:string};
  /** Status of the containing ontology version: object state is derived from it, never from an object-level release. */
  published?:boolean;modelVersion?:string;
  /** True when the workbench is viewing an explicit historical revision rather than the current head. */
  historical?:boolean;
  /** Jump to the ontology version page from the version tab when the host offers navigation. */
  onOpenVersionsPage?:()=>void;
  /** ADR 0024: the open draft is one object type, so it cannot author a second object. */
  typeLocked?:boolean;
 /** Published object type display names for external relation endpoints. */
 typeNames?:Record<string,string>;
}
const copy=<T,>(value:T):T=>structuredClone(value);

export function ObjectDirectoryPage(props:ObjectDirectoryPageProps){
 const {model,revision,selectedId,tab,query,readonly,busy,draftCount,onSelect,onTab,onQuery,onCreate,onOpenInbox,onBeginObject,onBeginProperty,onRequestDelete,onCreateRecord,onEditRecord,onDeleteRecord,onOpenDataCenter,dataPreview,modelKey,published,modelVersion,historical=false,onOpenVersionsPage,typeLocked,typeNames={}}=props;
 const {Button,Input}=useWorkbenchUI();
 const objects=model.working.objects;
 const objectLabel=(id:string)=>objects.find(object=>object.id===id)?.name||typeNames[id]||id||'未选择对象';
 const createLockTitle=typeLocked?TYPE_MODEL_SINGLE_OBJECT:undefined;
 const deleteLockTitle=typeLocked?TYPE_MODEL_DELETE_LOCKED:undefined;
 const selected=objects.find(object=>object.id===selectedId);
 // Within a type version every object shares the containing version's state. Only direct legacy
 // callers without that context fall back to the retired object-level release log.
 const versionContext=typeof published==='boolean'?{published,version:modelVersion}:undefined;
 const publicationLabel=(id:string)=>objectPublicationLabel(model,id,versionContext);
 const path:string[]=[];const seen=new Set<string>();
 let ancestor=selected;
 while(ancestor&&!seen.has(ancestor.id)){seen.add(ancestor.id);path.unshift(ancestor.name);ancestor=objects.find(item=>item.id===ancestor?.parentId);}
 const relationCount=selected?model.working.relations.filter(item=>item.from===selected.id||item.to===selected.id).length:0;
 const ownActions=selected?model.working.actions.filter(item=>item.objectId===selected.id):[];
 const ownFlows=selected?model.working.flows.filter(item=>item.objectId===selected.id):[];
 const ownBindings=selected?model.working.bindings.filter(item=>item.objectId===selected.id):[];
 const ownRelations=selected?model.working.relations.filter(item=>item.from===selected.id||item.to===selected.id):[];
 const ownRules=selected?model.working.rules.filter(item=>item.objectId===selected.id):[];
 const ownIdentityRules=selected?model.working.identityRules.filter(item=>item.objectId===selected.id):[];
 const ownValueRules=selected?model.working.valueRules.filter(item=>item.objectId===selected.id):[];
 const recordCard=(collection:RecordCollection,record:FormRecord)=><article className="moo-modeling-card" key={String(record.id)}>
  <h4>{recordLabel(record)}</h4>
  <p>{String(record.description||'尚未填写业务说明')}</p>
  {collection==='relations'&&<p className="moo-object-muted">{objectLabel(String(record.from??''))} → {objectLabel(String(record.to??''))} · {String(record.cardinality||'未定义数量约束')}</p>}
  <div className="moo-object-actions"><Button variant="outline" size="sm" disabled={readonly||busy} onClick={()=>onEditRecord(collection,record)}>编辑</Button><Button size="sm" disabled={readonly||busy} onClick={()=>onDeleteRecord(collection,String(record.id),recordLabel(record))}>删除</Button></div>
 </article>;

 const panel=(id:ObjectTab)=>{
  if(!selected)return null;
  if(id==='overview')return <section role="tabpanel" id="moo-object-overview" className="moo-object-overview" aria-label="对象概览">
   <div className="moo-object-summary-grid" aria-label="当前对象自身定义统计">{[['属性',selected.properties.length,'properties'],['关系',relationCount,'relations'],['动作',ownActions.length,'actions'],['来源绑定',ownBindings.length,'bindings']].map(([label,count,key])=><button key={String(label)} type="button" className="moo-object-summary-cell" onClick={()=>onTab(key as ObjectTab)}><strong>{count}</strong><span>{String(label)} →</span></button>)}</div>
   <div className="moo-object-overview-split">
    <section><h3>对象的业务含义</h3><p>{selected.description||'尚未填写业务说明'}</p><h4>关联语义</h4><div className="moo-object-semantic-cards">{selected.semanticRefs.length?selected.semanticRefs.map(ref=><article className="moo-object-semantic-reference" key={`${ref.semanticId}@${ref.version}`}><strong>{String((model.semantics.items.find(item=>item.id===ref.semanticId)?.versions.find(version=>version.version===ref.version)?.snapshot as Record<string,unknown>|undefined)?.name||ref.semanticId)}</strong><span className="moo-object-tag">{semanticReferenceLabel(model,ref.semanticId,ref.version)}</span></article>):<p className="moo-object-muted">暂无对象级语义关联。属性也可以单独引用语义与口径。</p>}</div><Button size="sm" variant="outline" disabled={readonly||busy} onClick={()=>onBeginObject(selected)}>维护关联语义</Button></section>
    <section><h3>业务运转与数据对应</h3><p>{ownActions.map(item=>String(item.name||item.key||'未命名动作')).join('、')||'尚未定义动作'}；{ownFlows.length} 个编排。</p><p className="moo-object-muted">来源绑定 {ownBindings.length} 项。数据由数据中心提供；本体中心只维护对象与来源的对应定义。</p><Button size="sm" variant="outline" disabled={readonly||busy} onClick={()=>onTab('bindings')}>查看数据源绑定</Button></section>
   </div>
  </section>;
  if(id==='properties')return <section role="tabpanel" id="moo-object-properties" aria-label="对象自身属性">
   <div className="moo-object-section-heading"><div><h2>自身属性</h2><p className="moo-object-muted">来源属性、平台维护属性和计算推导属性共同描述当前对象。</p></div><Button variant="primary" disabled={readonly||busy} onClick={()=>onBeginProperty()}>新增属性</Button></div>
   {selected.properties.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>属性</th><th>业务类型</th><th>来源</th><th>条件</th><th>操作</th></tr></thead><tbody>{selected.properties.map(property=><tr key={property.id}><td><strong>{property.name}</strong><small>{property.key}</small><p>{property.description}</p></td><td>{ontologyPropertyTypeNames[property.type]||property.type}</td><td>{propertyOriginNames[property.origin]||property.origin}</td><td>{property.required?'必填':'可选'}</td><td><Button size="sm" disabled={readonly||busy} onClick={()=>onBeginProperty(property)}>编辑</Button><Button size="sm" disabled={readonly||busy} onClick={()=>onRequestDelete({kind:'property',property})}>删除</Button></td></tr>)}</tbody></table></div>:<div className="moo-object-empty"><h3>尚无自身属性</h3><p>新子对象不复制父对象属性，可按业务含义添加。</p></div>}
  </section>;
  if(id==='semantics')return <section role="tabpanel" id="moo-object-semantics" aria-label="对象关联语义" className="moo-modeling-panel">
   <div className="moo-object-section-heading"><div><h2>关联语义</h2><p>对象可关联语义草稿或历史副本；随本体版本发布冻结副本。</p></div></div>
   <div className="moo-modeling-toolbar">{selected.semanticRefs.map(ref=><span className="moo-object-tag" key={`${ref.semanticId}@${ref.version}`}>{semanticReferenceLabel(model,ref.semanticId,ref.version)}<button type="button" aria-label={`解除语义${ref.semanticId}`} disabled={readonly||busy} onClick={()=>onBeginObject({...copy(selected),semanticRefs:selected.semanticRefs.filter(item=>item!==ref)})}>×</button></span>)}</div>
   <p className="moo-object-muted">在“维护对象”→关联语义中编辑固定引用版本。</p>
   <Button variant="primary" disabled={readonly||busy} onClick={()=>onBeginObject(selected)}>维护关联语义</Button>
   <h3>语义库</h3>
   <p className="moo-object-muted">语义定义在“语义与口径”页统一维护；对象页签只保存固定引用。</p>
  </section>;
  if(id==='relations')return <section role="tabpanel" id="moo-object-relations" className="moo-modeling-panel" aria-label="对象关系">
   <div className="moo-object-section-heading"><div><h2>关系</h2><p>关系归起点本体维护和发布；传入关系属于另一对象。</p></div><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreateRecord('relations')}>创建关系</Button></div>
   {ownRelations.length?<div className="moo-modeling-cards">{ownRelations.map(record=>recordCard('relations',record))}</div>:<p className="moo-object-muted">尚无关系定义。</p>}
  </section>;
  if(id==='actions')return <section role="tabpanel" id="moo-object-actions" className="moo-modeling-panel" aria-label="对象动作与编排">
   <div className="moo-object-section-heading"><div><h2>动作与编排</h2><p>定义动作契约、参数与步骤拓扑；保存后随本体版本发布。</p></div><div className="moo-object-actions"><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreateRecord('actions')}>创建动作</Button><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreateRecord('flows')}>创建语义编排</Button></div></div>
   <h3>动作 <span className="moo-modeling-count">{ownActions.length}</span></h3>
   {ownActions.length?<div className="moo-modeling-cards">{ownActions.map(record=>recordCard('actions',record))}</div>:<p className="moo-object-muted">尚未定义动作。</p>}
   <h3>语义编排 <span className="moo-modeling-count">{ownFlows.length}</span></h3>
   {ownFlows.length?<div className="moo-modeling-cards">{ownFlows.map(record=>recordCard('flows',record))}</div>:<p className="moo-object-muted">尚未定义编排。</p>}
  </section>;
  if(id==='bindings')return <section role="tabpanel" id="moo-object-bindings" className="moo-modeling-panel" aria-label="对象数据源绑定">
   <div className="moo-object-section-heading"><div><h2>数据源绑定</h2><p>只维护属性与已登记来源实体的对应；数据接入与预览在数据中心完成。</p></div><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreateRecord('bindings')}>创建数据源绑定</Button></div>
    <p className="moo-object-notice" role="status">数据由数据中心提供：来源注册、连接凭据与实例明细不在本体中心维护；本体中心只保留绑定定义与数据摘要。</p>
   {ownBindings.length?<div className="moo-modeling-cards">{ownBindings.map(record=>recordCard('bindings',record))}</div>:<p className="moo-object-muted">尚无数据源绑定。绑定前请先在数据中心登记来源。</p>}
  </section>;
  if(id==='rules')return <section role="tabpanel" id="moo-object-rules" className="moo-modeling-panel" aria-label="对象规则与取值">
   <div className="moo-object-section-heading"><div><h2>规则与取值</h2><p>业务规则、识别规则与取值规则共同定义取值口径；保存后随本体版本发布。</p></div><div className="moo-object-actions"><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreateRecord('rules')}>创建业务规则</Button><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreateRecord('identityRules')}>创建识别规则</Button><Button variant="primary" disabled={readonly||busy} onClick={()=>onCreateRecord('valueRules')}>创建取值规则</Button></div></div>
   {[...ownRules,...ownIdentityRules,...ownValueRules].length?<div className="moo-modeling-cards">{ownRules.map(record=>recordCard('rules',record))}{ownIdentityRules.map(record=>recordCard('identityRules',record))}{ownValueRules.map(record=>recordCard('valueRules',record))}</div>:<p className="moo-object-muted">尚未定义规则与取值。</p>}
  </section>;
  const dataPreviewContent=typeof dataPreview==='function'?(selected&&modelKey?dataPreview({...modelKey,objectId:selected.id}):undefined):dataPreview;
  if(id==='versions'){
   if(typeof published==='boolean'){
    const version=modelVersion?.trim();
    return <section role="tabpanel" id="moo-object-versions" className="moo-modeling-panel" aria-label="本体版本">
     <div className="moo-object-section-heading"><div><h2>本体版本</h2><p role="status">{publicationLabel(selected.id)}</p><p>对象类型随所属本体版本统一发布；已发布版本是只读快照。</p></div></div>
     <div className="moo-object-empty" data-testid="object-version-summary">
      <h3>{historical?(version?`仅查看历史修订 · 版本 ${version}`:'仅查看历史修订'):published?(version?`已随本体版本 ${version} 发布`:'已随本体版本发布'):(version?`版本 ${version} 为草稿，尚未发布`:'当前草稿尚未发布')}</h3>
      <p>{historical?'当前仅查看历史修订，只读。请返回当前生效版本后再编辑或创建下一版本。':published?'当前版本只读。如需修改，请返回工作台创建下一版本，并在「本体版本」页校验、发布。':'请在「本体版本」页保存草稿、完成发布校验并发布；发布后本对象随该版本生效。'}</p>
      {!historical&&published&&onOpenVersionsPage&&<Button size="sm" variant="outline" onClick={onOpenVersionsPage}>前往「本体版本」页创建下一版本</Button>}
      {!historical&&!published&&onOpenVersionsPage&&<Button size="sm" variant="outline" onClick={onOpenVersionsPage}>前往「本体版本」页</Button>}
     </div>
    </section>;
   }
   const releases=formalObjectReleases(model,selected.id).slice().reverse();
   return <section role="tabpanel" id="moo-object-versions" className="moo-modeling-panel" aria-label="本体版本">
    <div className="moo-object-section-heading"><div><h2>本体版本</h2><p role="status">{publicationLabel(selected.id)}</p><p>该对象类型的正式版本；新版本请到「本体版本」页创建并发布。</p></div></div>
    {releases.length?<div className="moo-modeling-cards">{releases.map(release=><article className="moo-modeling-card" key={`${release.objectId}:${release.version}`}>
     <h3>{release.objectName||selected.name} · 版本 {release.version.replace(/^v/i,'')} <span className="moo-object-tag">{release.deleted?'正式删除版本':'正式发布'}</span></h3>
     <p>{release.publishedAt||'未记录发布时间'}{release.scope?` · 生效范围：${release.scope}`:''}</p>
     <p>{release.note||'未记录变更说明'}</p>
    </article>)}</div>:<p className="moo-object-muted">该对象类型尚无正式版本。请到「本体版本」页创建并发布新版本。</p>}
   </section>;
  }
  if(id==='data')return <section role="tabpanel" id="moo-object-data" className="moo-modeling-panel" aria-label="数据摘要">
    {/* The preview component owns its own heading, description and data-center
       action; rendering a second heading here duplicated both. Keep the heading
       only on the not-connected placeholder. */}
    {dataPreviewContent??<><div className="moo-object-section-heading"><div><h2>数据摘要（数据中心只读）</h2><p>跨中心只读视图：数据由数据中心提供，本体中心只保留绑定定义与摘要，不保存业务事实。</p></div></div><div className="moo-object-empty" role="status"><h3>数据中心数据尚未接入</h3><p>本页签是跨中心只读摘要占位：本体版本、实例总数、来源与最近映射运行/批次由数据中心语义数据与平台记录契约提供。实例明细在数据中心查看；未接入时不显示 0 或伪造数字。</p>{onOpenDataCenter&&<Button variant="primary" onClick={onOpenDataCenter}>打开数据中心 · 业务对象/数据目录</Button>}</div></>}
   </section>;
  return null;
 };

 const tabName=(id:ObjectTab)=>objectTabs.find(([key])=>key===id)?.[1]??id;
 return <div className="moo-object-workspace" data-single-object={objects.length===1?'true':'false'}>
  <aside className="moo-object-sidebar">
   <div className="moo-object-sidebar-heading"><h2>本体 <span>{objects.length}</span></h2><Button size="sm" variant="primary" onClick={onCreate} disabled={readonly||busy||typeLocked} title={createLockTitle}>+ 创建</Button></div>
   <div className="moo-object-sidebar-actions" aria-label="本体目录操作">
    <Button size="sm" variant="outline" onClick={onOpenInbox} disabled={busy} title="只包含当前浏览器尚未保存的本体创建草稿；已保存到内核的版本草稿请到「本体版本」页查看。"><span className="moo-object-action-icon" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h16v12H4z"/><path d="M4 8l8 5 8-5"/></svg></span>查看草稿箱·未保存创建 <span className="moo-object-action-count">{draftCount}</span></Button>
   </div>
    <div className="moo-object-list-body"><Input placeholder="搜索本体" aria-label="搜索本体" value={query} onChange={event=>onQuery(event.target.value)} /><p className="moo-object-muted">父子组织层级</p><ObjectTree objects={objects} model={model} selectedId={selectedId} query={query} onSelect={onSelect} context={versionContext}/></div>
   <p className="moo-object-sidebar-note">父子归属不继承属性与动作。</p>
  </aside>
  <div className="moo-object-definition" data-metaontoos-input-bounds>
  {!selected?<div className="moo-object-empty"><h1>创建第一个业务对象</h1><p>从对象的业务含义、标识与自身属性开始建立本体。</p><Button variant="primary" disabled={readonly||typeLocked} title={createLockTitle} onClick={onCreate}>创建对象</Button></div>:<>
    <div className="moo-object-title"><div><p className="moo-object-eyebrow">OBJECT DEFINITION</p><h1>{selected.name}</h1><p role="status" className="moo-object-tag">{publicationLabel(selected.id)}</p><p>{selected.description||'尚未填写业务说明'}</p><details className="moo-object-technical"><summary>技术标识</summary><p>{selected.key}<span className="moo-object-draft">身份：{selected.identifier||'尚未填写'}</span></p></details><div className="moo-object-tags">{selected.lifecycle.map(value=><span className="moo-object-tag" key={value}>{value}</span>)}</div><p className="moo-object-muted">组织路径：{path.join(' / ')}</p></div>
    <div className="moo-object-actions"><Button variant="outline" onClick={()=>onBeginObject(undefined,selected.id)} disabled={readonly||busy||typeLocked} title={createLockTitle}>创建子对象</Button><Button variant="outline" onClick={()=>onBeginObject(selected)} disabled={readonly||busy}>修改对象</Button><Button onClick={()=>onRequestDelete({kind:'object',object:selected})} disabled={readonly||busy||typeLocked} title={deleteLockTitle}>删除对象</Button></div>
   </div>
   <div className="moo-entity-reference"><div><strong>来源数据</strong><p>查看数据中心提供的对象数据与来源映射（只读）。</p></div><Button onClick={()=>onTab('data')}>查看数据摘要</Button></div>
   <div role="tablist" aria-label="对象定义" className="moo-object-tabs">{objectTabs.map(([id,name])=><button role="tab" type="button" key={id} aria-selected={tab===id} aria-controls={`moo-object-${id}`} onClick={()=>onTab(id)}>{name}</button>)}</div>
   {tab==='overview'||tab==='properties'?panel(tab):<section role="tabpanel" id={`moo-object-${tab}`} key={tab} aria-label={tabName(tab)}>{panel(tab)}</section>}
  </>}
  </div>
 </div>;
}
