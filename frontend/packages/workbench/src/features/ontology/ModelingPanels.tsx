import React,{useEffect,useRef,useState} from 'react';
import type { RefObject } from 'react';
import type { OntologyObject,OntologyService,OntologySnapshot } from '../../contracts/ontology.ts';
import type { DefinitionCollection,ModelingCommand,OntologyModelingService,PublicationCheck,PublicationTarget,SemanticDefinition,ModelingDiff } from '../../contracts/ontology-modeling.ts';
import { definitionDependencies,formalReleases,isRecord,modelDiff,records,semanticConsumers } from '../../services/modeling-helpers.ts';
import { Field,useWorkbenchUI } from '../../ui/WorkbenchUI';
import { collectionNames,prepareEditor,semanticKinds } from './modeling-fields';
import type { FormRecord } from './modeling-fields';
import { StructuredModelingForm } from './StructuredModelingForm';
import { FlowTopology,ModelingGraph } from './ModelingGraph';
import { ModelingPreview } from './ModelingPreview';
import { DefinitionDiff,ModelingReview } from './ModelingReview';
import { publicationRevisionMatches,rebaseModelingEdit } from './modeling-recovery';
import type { RecoveryConflict } from './modeling-recovery';
import { useBusinessModal } from './use-business-modal';
import { publicationCommand,removalCommand } from './modeling-intents';

type Collection=Exclude<DefinitionCollection,'objects'>|'semantics';
type Buffer={collection:Collection;id:string;value:FormRecord;base:FormRecord;revision:number;open:boolean;isNew:boolean};
type Review={target:PublicationTarget;version:string;scope:string;changeNote:string;ack:boolean;check:PublicationCheck|null;staleDiff:ModelingDiff[]};
const names:Record<string,string>={...collectionNames,semantics:'语义定义'};
const copy=<T,>(v:T):T=>structuredClone(v);
const message=(e:unknown)=>e instanceof Error?e.message:'操作未完成，请重试。';
function readBuffer(key:string):Buffer|null{try{const v=JSON.parse(sessionStorage.getItem(key)||'null');return v&&names[v.collection]&&typeof v.id==='string'&&isRecord(v.value)&&isRecord(v.base)&&Number.isInteger(v.revision)?v:null;}catch{return null;}}
function readReview(key:string):Review|null{try{const v=JSON.parse(sessionStorage.getItem(`${key}:publication`)||'null');return v&&['semantic','model','restore'].includes(v.target?.kind)&&typeof v.version==='string'&&typeof v.scope==='string'&&typeof v.changeNote==='string'?{...v,ack:false,check:null,staleDiff:[]}:null;}catch{return null;}}
function findDefinition(snapshot:OntologySnapshot,collection:Collection,id:string):FormRecord|undefined{
  if(collection==='semantics'){const item=snapshot.model.semantics.items.find(i=>i.id===id);return item?(isRecord(item.draft)?item.draft:item.versions.at(-1)?.snapshot):undefined;}
  return snapshot.model.working[collection].find(i=>i.id===id);
}
function newDefinition(collection:Collection,objectId:string):FormRecord{
  const common={id:`${collection}-${crypto.randomUUID()}`,name:'',key:'',description:''};
  if(collection==='semantics')return {...common,kind:'concept',definition:'',scope:'',synonyms:[],positiveExamples:'',negativeExamples:'',settings:{},changeNote:'',source:{title:'',version:'',location:'',excerpt:'',available:false},mappings:[]};
  if(collection==='relations')return {...common,from:objectId,to:'',direction:'forward',cardinality:'1:n',condition:''};
  if(collection==='actions')return {...common,objectId,parameters:[]};
  if(collection==='flows')return {...common,objectId,steps:[]};
  if(collection==='bindings')return {...common,objectId,sourceId:'',sourceEntity:'',sourceKey:'',mappings:[]};
  if(collection==='rules')return {...common,objectId,propertyIds:[],priority:0};
  if(collection==='identityRules')return {...common,objectId,keys:[]};
  return {...common,objectId,propertyId:'',authoritativeSourceId:'',prioritySources:[]};
}
function BusinessDialog({title,background,children,onClose}:{title:string;background:RefObject<HTMLElement>;children:React.ReactNode;onClose:()=>void}){
  const {Modal}=useWorkbenchUI(),dialog=useRef<HTMLDivElement>(null),launcher=useRef(document.activeElement instanceof HTMLElement?document.activeElement:null);
  useBusinessModal(dialog,background,launcher.current,onClose);
  return <Modal open title={title} closeLabel={`关闭${title}`} className="moo-ontology-dialog moo-modeling-dialog" onClose={onClose}><div ref={dialog} tabIndex={-1} data-metaontoos-editing="true" className="moo-modeling-dialog-body">{children}</div></Modal>;
}
export interface ModelingPanelsProps {view:string;snapshot:OntologySnapshot;object?:OntologyObject;modeling:OntologyModelingService;service:OntologyService;sessionId:string;readonly:boolean;background:RefObject<HTMLElement>;onSnapshot:(snapshot:OntologySnapshot)=>void;onObject:(id:string)=>void;onEditObject:()=>void;onEditing:(editing:boolean)=>void}
export function ModelingPanels({view,snapshot,object,modeling,service,sessionId,readonly,background,onSnapshot,onObject,onEditObject,onEditing}:ModelingPanelsProps){
  const {Button,Input}=useWorkbenchUI(),key=`metaontoos-modeling-input-v1:${encodeURIComponent(sessionId)}`;
  const [buffer,setBuffer]=useState<Buffer|null>(()=>readBuffer(key)),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[query,setQuery]=useState('');
  const [inspect,setInspect]=useState<{collection:Collection;id:string;value:FormRecord;version?:string}|null>(null);
  const [removal,setRemoval]=useState<{action:'delete'|'deprecate'|'activate';collection:Collection;id:string;name:string;revision:number;impacts:{name:string;message:string}[]}|null>(null);
  const [recovery,setRecovery]=useState<{latest:OntologySnapshot;value:FormRecord|null;base:FormRecord;conflicts:RecoveryConflict[];diff:ModelingDiff[]}|null>(null);
  const [review,setReview]=useState<Review|null>(()=>readReview(key)),[reviewOpen,setReviewOpen]=useState(false),[scope,setScope]=useState('');
  const active=useRef(true),request=useRef<AbortController|null>(null);
  const modalOpen=Boolean(buffer?.open||inspect||removal||reviewOpen);
  useEffect(()=>{onEditing(modalOpen);return ()=>onEditing(false);},[modalOpen,onEditing]);
  useEffect(()=>{active.current=true;return ()=>{active.current=false;request.current?.abort();};},[]);
  useEffect(()=>{try{if(review)sessionStorage.setItem(`${key}:publication`,JSON.stringify({...review,check:null,ack:false,staleDiff:[]}));else sessionStorage.removeItem(`${key}:publication`);}catch{/* The live input remains in this page. */}},[review,key]);
  function updateBuffer(next:Buffer|null){setBuffer(next);try{if(next)sessionStorage.setItem(key,JSON.stringify(next));else sessionStorage.removeItem(key);}catch{setNotice('未提交输入仅保留在本次页面中。');}}
  function closeEditor(){if(!busy&&buffer){updateBuffer({...buffer,open:false});setRecovery(null);setError('');}}
  function begin(collection:Collection,value?:FormRecord){
    if(readonly||busy)return;
    if(buffer){setNotice('已有保留输入，请先继续编辑并保存，或明确放弃该输入。');return;}
    const next=prepareEditor(value||newDefinition(collection,object?.id||scope||snapshot.model.working.objects[0]?.id||''));
    updateBuffer({collection,id:String(next.id||value?.id||`semantic-${crypto.randomUUID()}`),value:next,base:copy(next),revision:snapshot.revision,open:true,isNew:!value});setError('');setNotice('');
  }
  async function command(cmd:ModelingCommand,revision:number):Promise<boolean>{
    if(readonly||busy)return false;
    const abort=new AbortController();request.current=abort;setBusy(true);setError('');
    try{const saved=await modeling.command(cmd,revision,abort.signal);if(!active.current||abort.signal.aborted)return false;onSnapshot(saved);setNotice(cmd.type==='publish-semantic'?'语义已独立发布。':cmd.type==='publish-model'?'模型已正式发布。':cmd.type==='restore-release'?'历史版本已恢复为新的模型草稿。':cmd.type.startsWith('delete-')?'定义草稿已删除。':'定义草稿已保存。');document.dispatchEvent(new CustomEvent('metaontoos-ontology-frontend-changed'));return true;}
    catch(e){if(active.current&&!abort.signal.aborted)setError(message(e));return false;}
    finally{if(active.current)setBusy(false);request.current=null;}
  }
  async function save(){if(!buffer||readonly)return;const cmd=buffer.collection==='semantics'?{type:'save-semantic',id:buffer.id,draft:buffer.value as unknown as SemanticDefinition}:{type:'save-definition',collection:buffer.collection,definition:buffer.value};if(await command(cmd as ModelingCommand,buffer.revision)){updateBuffer(null);setRecovery(null);}}
  async function compareLatest(){
    if(!buffer||readonly||busy)return;const abort=new AbortController();request.current=abort;setBusy(true);setError('');
    try{const latest=await service.load(abort.signal);if(!active.current||abort.signal.aborted)return;const saved=findDefinition(latest,buffer.collection,buffer.id);
      if(!saved&&!buffer.isNew){setRecovery({latest,value:null,base:buffer.base,conflicts:[],diff:[]});return;}
      const result=rebaseModelingEdit(buffer.base,buffer.value,saved||buffer.base);setRecovery({latest,value:result.value,base:result.base,conflicts:result.conflicts,diff:modelDiff(saved||{},result.value)});
    }catch(e){if(active.current&&!abort.signal.aborted)setError(message(e));}finally{if(active.current)setBusy(false);request.current=null;}
  }
  function startReview(target:PublicationTarget){
    if(readonly||busy)return;
    const draft=target.kind==='semantic'?snapshot.model.semantics.items.find(s=>s.id===target.id)?.draft:null;
    if(target.kind==='semantic'&&!draft){setNotice('请先保存该语义的草稿，再核对和独立发布。');return;}
    if(review&&JSON.stringify(review.target)===JSON.stringify(target)){setReviewOpen(true);return;}
    if(review){setNotice('已有保留的发布输入，请先继续核对，或明确放弃后再核对其他发布目标。');return;}
    setReview({target,version:'',scope:target.kind==='semantic'?String(draft?.scope||''):'',changeNote:'',ack:false,check:null,staleDiff:[]});setReviewOpen(true);setError('');
  }
  async function runCheck(){
    if(!review||busy||readonly)return;const abort=new AbortController();request.current=abort;setBusy(true);setError('');setReview({...review,check:null,ack:false});
    try{const check=await modeling.check(review.target,abort.signal);if(!active.current||abort.signal.aborted)return;
      if(!publicationRevisionMatches(snapshot.revision,check)){
        const latest=await service.load(abort.signal);if(!active.current||abort.signal.aborted)return;setReview({...review,check:null,ack:false,staleDiff:modelDiff(snapshot.model,latest.model)});onSnapshot(latest);setError('数据库修订已更新。请先核对下方内容变化，再重新核对；本次不会发布未查看的更新。');return;
      }
      const draft=review.target.kind==='semantic'?snapshot.model.semantics.items.find(s=>s.id===(review.target as {id:string}).id)?.draft:null;
      setReview({...review,scope:review.target.kind==='semantic'?String(draft?.scope||''):review.scope,check,ack:false,staleDiff:[]});
    }catch(e){if(active.current&&!abort.signal.aborted)setError(message(e));}finally{if(active.current)setBusy(false);request.current=null;}
  }
  async function publish(){
    if(!review?.check)return;const cmd=publicationCommand(review,snapshot);if(!cmd)return;
    if(await command(cmd,review.check.revision)){setReview(null);setReviewOpen(false);}else setReview({...review,check:null,ack:false});
  }
  function deleteDefinition(collection:Collection,id:string,name:string){
    if(readonly||busy)return;
    setError('');setRemoval({action:'delete',collection,id,name,revision:snapshot.revision,impacts:collection==='semantics'?semanticConsumers(snapshot.model,id):definitionDependencies(snapshot.model,collection,id)});
  }
  const currentObject=object?.id||scope;
  const collections:Collection[]=view==='relations'?['relations']:view==='bindings'?['bindings']:view==='rules'?['rules','identityRules','valueRules']:['actions','flows'];
  const global=!object;
  const lists=collections.map(collection=>({collection,items:snapshot.model.working[collection as Exclude<Collection,'semantics'>].filter(item=>!currentObject||(collection==='relations'?(item.from===currentObject||item.to===currentObject):item.objectId===currentObject))}));
  const semantics=snapshot.model.semantics.items.filter(item=>{
    const definitions=[item.draft,...item.versions.map(v=>v.snapshot)].filter(isRecord);
    return definitions.some(d=>`${d.name||''} ${d.key||''} ${(Array.isArray(d.synonyms)?d.synonyms:[]).join(' ')} ${records(d.mappings).map(m=>m.sourceTerm||'').join(' ')}`.toLowerCase().includes(query.toLowerCase()));
  });
  return <div className="moo-modeling-workspace">
    {notice&&<p role="status" className="moo-object-notice">{notice}</p>}
    {buffer&&!buffer.open&&<div className="moo-modeling-retained"><p>保留了“{String(buffer.value.name)||names[buffer.collection]}”的未提交输入。</p><Button disabled={readonly||busy} onClick={()=>{updateBuffer({...buffer,open:true});setError('');}}>继续未提交编辑</Button><Button disabled={readonly||busy} onClick={()=>{if(window.confirm('明确放弃这份未提交输入？'))updateBuffer(null);}}>放弃保留输入</Button></div>}
    {review&&!reviewOpen&&<div className="moo-modeling-retained"><p>已保留发布版本、范围及变更说明；恢复后须重新核对。</p><Button disabled={readonly||busy} onClick={()=>setReviewOpen(true)}>继续发布核对</Button><Button disabled={readonly||busy} onClick={()=>{if(window.confirm('明确放弃这份发布输入？'))setReview(null);}}>放弃发布输入</Button></div>}
    {view==='graph'?<><ModelingGraph model={snapshot.model} onObject={onObject}/><section><h3>关系定义</h3><Button disabled={readonly||busy} onClick={()=>begin('relations')}>创建关系</Button>{snapshot.model.working.relations.map(r=><article key={String(r.id)} className="moo-modeling-card"><h4>{String(r.name)}</h4><p>{snapshot.model.working.objects.find(o=>o.id===r.from)?.name||String(r.from)} → {snapshot.model.working.objects.find(o=>o.id===r.to)?.name||String(r.to)} · {String(r.cardinality||'未定义数量约束')}</p><Button onClick={()=>setInspect({collection:'relations',id:String(r.id),value:copy(r)})}>详情</Button><Button disabled={readonly||busy} onClick={()=>begin('relations',r)}>编辑</Button><Button disabled={readonly||busy} onClick={()=>deleteDefinition('relations',String(r.id),String(r.name))}>删除</Button></article>)}</section></>:view==='data'&&object?<ModelingPreview snapshot={snapshot} object={object} service={modeling}/>:view==='versions'?<section className="moo-modeling-panel"><div className="moo-object-section-heading"><div><h2>{object?'对象版本':'版本与发布'}</h2><p>正式历史不可修改；恢复仅生成模型草稿，保留来源副本和历史。</p></div>{!object&&<Button variant="primary" disabled={readonly||busy} onClick={()=>startReview({kind:'model'})}>核对并发布模型</Button>}</div>{snapshot.model.releases.filter(r=>!object||records(r.snapshot.objects).some(o=>o.id===object.id)).slice().reverse().map(release=>{
      const formal=formalReleases(snapshot.model).some(r=>r===release),oldObject=object?records(release.snapshot.objects).find(o=>o.id===object.id):undefined;
      const pins=oldObject?[...records(oldObject.semanticRefs).map(pin=>({semanticId:pin.semanticId,version:pin.version,label:'对象'})),...records(oldObject.properties).flatMap(property=>['semanticId','unitSemanticId','enumSemanticId'].filter(field=>property[field]).map(field=>({semanticId:property[field],version:property[`${field}Version`],label:String(property.name||property.id)})))]:[];
      return <article className="moo-modeling-card" key={release.version}><h3>v{release.version} <span className="moo-object-tag">{formal?'正式发布':'历史迁入记录'}</span></h3><p>{release.publishedAt||'未记录发布时间'} · 生效范围：{release.scope||'未记录范围'}</p><p>{release.note||'未记录变更说明'}</p>{object&&<p>固定语义引用：{pins.map(p=>`${p.label}：${snapshot.model.semantics.items.find(s=>s.id===p.semanticId)?.versions.find(v=>v.version===p.version)?.snapshot.name||p.semanticId} @${p.version}`).join('、')||'无'}</p>}<details><summary>与当前草稿比较</summary><DefinitionDiff diff={modelDiff(oldObject||release.snapshot,object||snapshot.model.working)}/></details>{formal&&!object&&<Button disabled={readonly||busy} onClick={()=>startReview({kind:'restore',version:release.version})}>核对恢复为新草稿</Button>}{!formal&&<p className="moo-object-muted">迁入历史仅供查看，不作为正式查询或恢复来源。</p>}</article>;
    })}{!snapshot.model.releases.length&&<p>尚无发布历史。</p>}</section>:view==='semantics'?<section className="moo-modeling-panel"><div className="moo-object-section-heading"><div><h2>{object?'关联语义':'语义与口径'}</h2><p>语义独立发布；对象和属性固定版本，不随新版本自动升级。</p></div><Button disabled={readonly||busy} onClick={()=>begin('semantics')}>新建语义</Button></div>{object&&<><Button disabled={readonly||busy} onClick={onEditObject}>维护对象关联 / 升级 / 解除</Button>{object.semanticRefs.map(pin=>{const item=snapshot.model.semantics.items.find(i=>i.id===pin.semanticId),version=item?.versions.find(v=>v.version===pin.version);return <article className="moo-modeling-card" key={`${pin.semanticId}@${pin.version}`}><h3>{String(version?.snapshot.name||pin.semanticId)} · v{pin.version}{item?.deprecated&&<span className="moo-object-tag">已停用，保留引用</span>}</h3><p>{String(version?.snapshot.definition||'固定版本不可用')}</p>{version&&<Button onClick={()=>setInspect({collection:'semantics',id:pin.semanticId,value:copy(version.snapshot),version:pin.version})}>查看固定版本</Button>}</article>;})}</>}<Input value={query} aria-label="搜索语义、同义词或来源术语" placeholder="搜索名称、同义词、来源术语" onChange={e=>setQuery(e.target.value)}/><div className="moo-modeling-cards">{semantics.map(item=>{
      const draft=isRecord(item.draft)?item.draft:null,last=item.versions.at(-1),value=draft||last?.snapshot||{};
      return <article className="moo-modeling-card" key={item.id}><h3>{String(value.name||item.id)} <span className="moo-object-tag">{semanticKinds[String(value.kind)]||'语义'}{item.deprecated?' · 已停用':''}</span></h3><p>{String(value.definition||'尚未填写定义')}</p><p className="moo-object-muted">{String(value.key||'')} · {draft?'有已保存草稿':'无草稿'} · {item.versions.length} 个固定版本</p><div className="moo-object-actions"><Button onClick={()=>setInspect({collection:'semantics',id:item.id,value:copy(value)})}>详情与引用影响</Button><Button disabled={readonly||busy} onClick={()=>begin('semantics',{...value,id:item.id})}>{draft?'编辑语义草稿':'创建修订草稿'}</Button><Button disabled={readonly||busy||!draft} onClick={()=>startReview({kind:'semantic',id:item.id})}>核对并独立发布</Button><Button disabled={readonly||busy||!draft} onClick={()=>deleteDefinition('semantics',item.id,String(value.name||item.id))}>删除语义草稿</Button><Button disabled={readonly||busy} onClick={()=>{setError('');setRemoval({action:item.deprecated?'activate':'deprecate',collection:'semantics',id:item.id,name:String(value.name||item.id),revision:snapshot.revision,impacts:semanticConsumers(snapshot.model,item.id)});}}> {item.deprecated?'启用':'停用'}</Button></div>{item.versions.length>0&&<div className="moo-object-tags">{item.versions.map(v=><Button size="sm" key={v.version} onClick={()=>setInspect({collection:'semantics',id:item.id,value:copy(v.snapshot),version:v.version})}>固定版本 v{v.version}</Button>)}</div>}</article>;
    })}</div>{!semantics.length&&<p>没有匹配的语义定义。</p>}</section>:<section className="moo-modeling-panel">{global&&<Field label="对象范围"><select value={scope} onChange={e=>setScope(e.target.value)}><option value="">全部对象</option>{snapshot.model.working.objects.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>}{['actions','flows'].some(c=>collections.includes(c as Collection))&&<p className="moo-object-muted">维护动作契约与步骤拓扑；本轮不执行企业写入、模型调用或调度。</p>}{lists.map(({collection,items})=><section key={collection}><div className="moo-object-section-heading"><h2>{names[collection]}</h2><Button variant="primary" disabled={readonly||busy} onClick={()=>begin(collection)}>创建{names[collection]}</Button></div>{items.length?<div className="moo-modeling-cards">{items.map(item=><article className="moo-modeling-card" key={String(item.id)}><h3>{String(item.name)}</h3><p>{String(item.description||'尚未填写业务说明')}</p><small>{String(item.key||'')} · {snapshot.model.working.objects.find(o=>o.id===item.objectId)?.name|| (collection==='relations'?`${snapshot.model.working.objects.find(o=>o.id===item.from)?.name||item.from} → ${snapshot.model.working.objects.find(o=>o.id===item.to)?.name||item.to}`:'未选择所属对象')}</small>{collection==='flows'&&<FlowTopology value={item}/>}<div className="moo-object-actions"><Button onClick={()=>setInspect({collection,id:String(item.id),value:copy(item)})}>详情</Button><Button disabled={readonly||busy} onClick={()=>begin(collection,item)}>编辑</Button><Button disabled={readonly||busy} onClick={()=>deleteDefinition(collection,String(item.id),String(item.name))}>删除</Button></div></article>)}</div>:<p>尚未定义{names[collection]}。</p>}</section>)}</section>}
    {buffer?.open&&<BusinessDialog title={`编辑${names[buffer.collection]}草稿`} background={background} onClose={closeEditor}><form onSubmit={e=>{e.preventDefault();void save();}}><p className="moo-object-muted">仅保存定义；所有变更由服务端校验并持久化。关闭将保留未提交输入。</p>{error&&<p className="moo-object-error" role="alert">{error}</p>}{snapshot.revision!==buffer.revision&&<p className="moo-object-error">当前输入基于修订 {buffer.revision}，目录已到修订 {snapshot.revision}，请核对最新修订。</p>}{recovery?<><h3>最新内容与本次修改比较</h3>{!recovery.value?<p className="moo-object-error">该定义已被移除。输入仍保留，无法直接覆盖恢复；请返回并保留或复制所需内容。</p>:<><DefinitionDiff diff={recovery.diff}/>{recovery.conflicts.length>0&&<><h4>重叠修改（确认后采用本次修改字段）</h4><DefinitionDiff diff={recovery.conflicts.map(c=>({path:c.path,before:c.latest,after:c.mine}))}/></>}<Button type="button" disabled={busy||readonly} onClick={()=>{onSnapshot(recovery.latest);const next={...buffer,value:recovery.value!,base:copy(recovery.base),revision:recovery.latest.revision};updateBuffer(next);setRecovery(null);setError('');}}>确认仅重放我的修改</Button></>}<Button type="button" disabled={busy} onClick={()=>setRecovery(null)}>返回保留输入</Button></>:<><StructuredModelingForm collection={buffer.collection} model={snapshot.model} value={buffer.value} disabled={busy||readonly} onChange={value=>updateBuffer({...buffer,value})}/>{buffer.collection==='flows'&&<><h3>当前编辑拓扑预览（保存后生效）</h3><FlowTopology value={buffer.value}/></>}<div className="moo-object-form-actions"><Button type="button" disabled={busy} onClick={closeEditor}>关闭并保留输入</Button><Button type="button" disabled={busy||readonly} onClick={()=>void compareLatest()}>核对最新修订</Button><Button type="submit" variant="primary" disabled={busy||readonly||snapshot.revision!==buffer.revision}>保存定义草稿</Button></div></>}</form></BusinessDialog>}
    {inspect&&<BusinessDialog title={inspect.version?`固定语义版本 v${inspect.version}`:`${names[inspect.collection]}详情`} background={background} onClose={()=>setInspect(null)}><StructuredModelingForm collection={inspect.collection} model={snapshot.model} value={inspect.value} disabled onChange={()=>{}}/>{inspect.collection==='flows'&&<FlowTopology value={inspect.value}/>}<h3>引用影响</h3>{(inspect.collection==='semantics'?semanticConsumers(snapshot.model,inspect.id):definitionDependencies(snapshot.model,inspect.collection,inspect.id)).map((impact,i)=><p key={i}>{impact.name} · {impact.message}</p>)}{inspect.version&&<><p>发布时间：{snapshot.model.semantics.items.find(s=>s.id===inspect.id)?.versions.find(v=>v.version===inspect.version)?.publishedAt||'未记录发布时间'}</p><h3>与已保存草稿比较</h3><DefinitionDiff diff={modelDiff(inspect.value,snapshot.model.semantics.items.find(s=>s.id===inspect.id)?.draft||inspect.value)}/></>}<Button onClick={()=>setInspect(null)}>关闭详情</Button></BusinessDialog>}
    {removal&&<BusinessDialog title="删除 / 状态变更核对" background={background} onClose={()=>{if(!busy)setRemoval(null);}}><p>{removal.name}</p>{removal.action!=='delete'?<p>保留既有历史和固定引用；停用后禁止新增引用。</p>:removal.collection==='semantics'?<p>仅删除草稿，所有已发布版本和既有引用保留。</p>:<p>服务端按当前引用及历史发布检查删除依赖。</p>}{removal.impacts.map((i,n)=><p key={n}>{i.name} · {i.message}</p>)}{error&&<p role="alert" className="moo-object-error">{error}</p>}<Button disabled={busy} onClick={()=>setRemoval(null)}>取消</Button><Button disabled={readonly||busy||removal.collection!=='semantics'&&removal.impacts.length>0} onClick={async()=>{
      const cmd=removalCommand(removal);
      if(await command(cmd,removal.revision))setRemoval(null);
    }}>确认{removal.action==='deprecate'?'停用':removal.action==='activate'?'启用':'删除'}</Button></BusinessDialog>}
    {reviewOpen&&review&&<BusinessDialog title={review.target.kind==='restore'?'恢复版本为模型草稿':review.target.kind==='semantic'?'语义独立发布核对':'模型发布核对'} background={background} onClose={()=>{if(!busy)setReviewOpen(false);}}><p>{review.target.kind==='restore'?`来源正式版本：v${review.target.version}。恢复不修改历史、来源副本或企业数据。`:`提交基于当前保存内容，修订 ${snapshot.revision}。`}</p>{error&&<p role="alert" className="moo-object-error">{error}</p>}{review.staleDiff.length>0&&<><h3>数据库新增变化（须先审阅）</h3><DefinitionDiff diff={review.staleDiff}/></>}{review.target.kind!=='restore'&&<div className="moo-modeling-fields"><Field label="发布版本"><Input disabled={busy||readonly} value={review.version} onChange={e=>setReview({...review,version:e.target.value})}/></Field><Field label={review.target.kind==='semantic'?'已保存并核对的生效范围':'生效范围'}><Input disabled={busy||readonly||review.target.kind==='semantic'} value={review.scope} onChange={e=>setReview({...review,scope:e.target.value})}/></Field><Field label="发布变更说明"><textarea disabled={busy||readonly} value={review.changeNote} onChange={e=>setReview({...review,changeNote:e.target.value})}/></Field></div>}{review.target.kind==='semantic'&&<p className="moo-object-muted">更改生效范围须返回语义草稿修改并保存，再重新核对。</p>}<Button disabled={busy||readonly} onClick={()=>void runCheck()}>{review.staleDiff.length?'已审阅数据库变化，重新核对':'核对当前保存内容'}</Button>{review.check&&<><ModelingReview check={review.check}/>{review.check.breaking&&<label className="moo-modeling-confirm"><input type="checkbox" disabled={busy||readonly} checked={review.ack} onChange={e=>setReview({...review,ack:e.target.checked})}/>我已核对兼容性破坏及消费者影响，确认本次变更</label>}</>}<div className="moo-object-form-actions"><Button disabled={busy} onClick={()=>setReviewOpen(false)}>关闭并保留发布输入</Button><Button variant="primary" disabled={readonly||busy||!publicationCommand(review,snapshot)} onClick={()=>void publish()}>{review.target.kind==='restore'?'确认恢复为新草稿':'确认正式发布'}</Button></div></BusinessDialog>}
  </div>;
}
