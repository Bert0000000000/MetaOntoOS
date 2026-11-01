import { NativeSelect } from '../../ui/NativeSelect';
import React,{useEffect,useRef,useState} from 'react';
import type { RefObject } from 'react';
import type { OntologyObject,OntologyService,OntologySnapshot } from '../../contracts/ontology.ts';
import type { DefinitionCollection,ModelingCommand,OntologyModelingService,PublicationCheck,PublicationTarget,SemanticDefinition,ModelingDiff } from '../../contracts/ontology-modeling.ts';
import { definitionDependencies,isRecord,modelDiff,records,semanticConsumers } from '../../services/modeling-helpers.ts';
import { DRAFT_SEMANTIC_VERSION,formalObjectReleases,resolveSemanticDefinition,semanticReferenceLabel,validPublicationVersion,publicationVersionPattern,publicationVersionLabel } from '../../services/object-publication.ts';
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
import { DefinitionCatalog } from './DefinitionCatalog';
import { ObjectVersions } from './ObjectVersions';

type Collection=Exclude<DefinitionCollection,'objects'>|'semantics';
type Buffer={collection:Collection;id:string;value:FormRecord;base:FormRecord;revision:number;open:boolean;isNew:boolean;objectId?:string;ownerName?:string};
type Review={target:PublicationTarget;version:string;scope:string;changeNote:string;ack:boolean;check:PublicationCheck|null;staleDiff:ModelingDiff[]};
const names:Record<string,string>={...collectionNames,semantics:'语义定义'};
const copy=<T,>(v:T):T=>structuredClone(v);
const message=(e:unknown)=>e instanceof Error?e.message:'操作未完成，请重试。';
function readBuffer(key:string):Buffer|null{try{const v=JSON.parse(sessionStorage.getItem(key)||'null');return v&&names[v.collection]&&typeof v.id==='string'&&isRecord(v.value)&&isRecord(v.base)&&Number.isInteger(v.revision)?v:null;}catch{return null;}}
function readReview(key:string):Review|null{try{const v=JSON.parse(sessionStorage.getItem(`${key}:publication`)||'null');return v&&['object','restore-object'].includes(v.target?.kind)&&typeof v.target.objectId==='string'&&v.target.objectId.trim()&&(v.target.kind!=='restore-object'||typeof v.target.version==='string'&&v.target.version.trim())&&typeof v.version==='string'&&typeof v.scope==='string'&&typeof v.changeNote==='string'?{...v,ack:false,check:null,staleDiff:[]}:null;}catch{return null;}}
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
  if(collection==='rules')return {...common,objectId,propertyIds:[],priority:0,semanticRefs:[]};
  if(collection==='identityRules')return {...common,objectId,keys:[],semanticRefs:[]};
  return {...common,objectId,propertyId:'',authoritativeSourceId:'',prioritySources:[],semanticRefs:[]};
}
function BusinessDialog({title,background,children,onClose}:{title:string;background:RefObject<HTMLElement>;children:React.ReactNode;onClose:()=>void}){
  const {Modal}=useWorkbenchUI(),dialog=useRef<HTMLDivElement>(null),launcher=useRef(document.activeElement instanceof HTMLElement?document.activeElement:null);
  useBusinessModal(dialog,background,launcher.current,onClose);
  return <Modal open title={title} closeLabel={`关闭${title}`} className="moo-ontology-dialog moo-modeling-dialog" onClose={onClose}><div ref={dialog} tabIndex={-1} data-metaontoos-editing="true" className="moo-modeling-dialog-body">{children}</div></Modal>;
}
export interface ModelingPanelsProps {view:string;snapshot:OntologySnapshot;object?:OntologyObject;modeling:OntologyModelingService;service:OntologyService;sessionId:string;readonly:boolean;background:RefObject<HTMLElement>;onSnapshot:(snapshot:OntologySnapshot)=>void;onObject:(id:string)=>void;onEditObject:()=>void;onVersions?:(id?:string)=>void;onEditing:(editing:boolean)=>void}
export function ModelingPanels({view,snapshot,object,modeling,service,sessionId,readonly,background,onSnapshot,onObject,onEditObject,onVersions,onEditing}:ModelingPanelsProps){
  const {Button,Input}=useWorkbenchUI(),key=`metaontoos-modeling-input-v1:${encodeURIComponent(sessionId)}`;
  const [buffer,setBuffer]=useState<Buffer|null>(()=>readBuffer(key)),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[query,setQuery]=useState(''),[semanticKind,setSemanticKind]=useState('');
  const [inspect,setInspect]=useState<{collection:Collection;id:string;value:FormRecord;version?:string}|null>(null);
  const [removal,setRemoval]=useState<{action:'delete'|'deprecate'|'activate';collection:Collection;id:string;name:string;revision:number;impacts:{name:string;message:string}[]}|null>(null);
  const [recovery,setRecovery]=useState<{latest:OntologySnapshot;value:FormRecord|null;base:FormRecord;conflicts:RecoveryConflict[];diff:ModelingDiff[]}|null>(null);
  const [review,setReview]=useState<Review|null>(()=>readReview(key)),[reviewOpen,setReviewOpen]=useState(false),[scope,setScope]=useState('');
  const active=useRef(true),request=useRef<AbortController|null>(null);
  const modalOpen=Boolean(buffer?.open||inspect||removal||reviewOpen);
  useEffect(()=>{setQuery('');setSemanticKind('');},[view,object?.id]);
  useEffect(()=>{onEditing(modalOpen);return ()=>onEditing(false);},[modalOpen,onEditing]);
  useEffect(()=>{active.current=true;return ()=>{active.current=false;request.current?.abort();};},[]);
  useEffect(()=>{try{if(review)sessionStorage.setItem(`${key}:publication`,JSON.stringify({...review,check:null,ack:false,staleDiff:[]}));else sessionStorage.removeItem(`${key}:publication`);}catch{/* The live input remains in this page. */}},[review,key]);
  function updateBuffer(next:Buffer|null){setBuffer(next);try{if(next)sessionStorage.setItem(key,JSON.stringify(next));else sessionStorage.removeItem(key);}catch{setNotice('未提交输入仅保留在本次页面中。');}}
  function closeEditor(){if(!busy&&buffer){updateBuffer({...buffer,open:false});setRecovery(null);setError('');}}
  function begin(collection:Collection,value?:FormRecord){
    if(readonly||busy)return;
    if(buffer){setNotice('已有保留输入，请先继续编辑并保存，或明确放弃该输入。');return;}
    const next=prepareEditor(value||newDefinition(collection,object?.id||scope||snapshot.model.working.objects[0]?.id||''));
    updateBuffer({collection,id:String(next.id||value?.id||`semantic-${crypto.randomUUID()}`),value:next,base:copy(next),revision:snapshot.revision,open:true,isNew:!value,...(collection==='semantics'&&object?{objectId:object.id,ownerName:object.name}:{})});setError('');setNotice('');
  }
  async function command(cmd:ModelingCommand,revision:number):Promise<boolean>{
    if(readonly||busy)return false;
    const abort=new AbortController();request.current=abort;setBusy(true);setError('');
    try{const saved=await modeling.command(cmd,revision,abort.signal);if(!active.current||abort.signal.aborted)return false;onSnapshot(saved);setNotice(cmd.type==='publish-object'?'本体已正式发布。':cmd.type==='restore-object-release'?'历史版本已恢复为该本体的新草稿。':cmd.type.startsWith('delete-')?'定义草稿已删除。':'定义草稿已保存，尚未发布。');document.dispatchEvent(new CustomEvent('metaontoos-ontology-frontend-changed'));return true;}
    catch(e){if(active.current&&!abort.signal.aborted)setError(message(e));return false;}
    finally{if(active.current)setBusy(false);request.current=null;}
  }
  async function save(){if(!buffer||readonly)return;const cmd=buffer.collection==='semantics'?{type:'save-semantic',id:buffer.id,draft:buffer.value as unknown as SemanticDefinition,...(buffer.objectId?{objectId:buffer.objectId}:{})}:{type:'save-definition',collection:buffer.collection,definition:buffer.value};if(await command(cmd as ModelingCommand,buffer.revision)){updateBuffer(null);setRecovery(null);}}
  async function compareLatest(){
    if(!buffer||readonly||busy)return;const abort=new AbortController();request.current=abort;setBusy(true);setError('');
    try{const latest=await service.load(abort.signal);if(!active.current||abort.signal.aborted)return;const saved=findDefinition(latest,buffer.collection,buffer.id);
      if(!saved&&!buffer.isNew){setRecovery({latest,value:null,base:buffer.base,conflicts:[],diff:[]});return;}
      const result=rebaseModelingEdit(buffer.base,buffer.value,saved||buffer.base);setRecovery({latest,value:result.value,base:result.base,conflicts:result.conflicts,diff:modelDiff(saved||{},result.value)});
    }catch(e){if(active.current&&!abort.signal.aborted)setError(message(e));}finally{if(active.current)setBusy(false);request.current=null;}
  }
  function startReview(target:PublicationTarget){
    if(readonly||busy||(target.kind!=='object'&&target.kind!=='restore-object')||!target.objectId)return;
    if(review&&JSON.stringify(review.target)===JSON.stringify(target)){setReviewOpen(true);return;}
    if(review){setNotice('已有保留的发布输入，请先继续核对，或明确放弃后再核对其他发布目标。');return;}
    setReview({target,version:'',scope:'',changeNote:'',ack:false,check:null,staleDiff:[]});setReviewOpen(true);setError('');
  }
  async function runCheck(){
    if(!review||busy||readonly)return;const abort=new AbortController();request.current=abort;setBusy(true);setError('');setReview({...review,check:null,ack:false});
    try{const check=await modeling.check(review.target,abort.signal);if(!active.current||abort.signal.aborted)return;
      if(!publicationRevisionMatches(snapshot.revision,check)){
        const latest=await service.load(abort.signal);if(!active.current||abort.signal.aborted)return;setReview({...review,check:null,ack:false,staleDiff:modelDiff(snapshot.model,latest.model)});onSnapshot(latest);setError('数据库修订已更新。请先核对下方内容变化，再重新核对；本次不会发布未查看的更新。');return;
      }
      setReview({...review,check,ack:false,staleDiff:[]});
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
  const semantics=snapshot.model.semantics.items.filter(item=>{
    const definitions=[item.draft,...item.versions.map(v=>v.snapshot)].filter(isRecord);
    return definitions.some(d=>(!semanticKind||d.kind===semanticKind)&&`${d.name||''} ${d.key||''} ${(Array.isArray(d.synonyms)?d.synonyms:[]).join(' ')} ${records(d.mappings).map(m=>m.sourceTerm||'').join(' ')}`.toLowerCase().includes(query.toLowerCase()));
  });
  const reviewObjectId=review&&(review.target.kind==='object'||review.target.kind==='restore-object')?review.target.objectId:'';
  const reviewObjectName=snapshot.model.working.objects.find(item=>item.id===reviewObjectId)?.name||formalObjectReleases(snapshot.model,reviewObjectId).at(-1)?.objectName||reviewObjectId;
  const bufferOwnerName=buffer?.objectId?(snapshot.model.working.objects.find(item=>item.id===buffer.objectId)?.name||formalObjectReleases(snapshot.model,buffer.objectId).at(-1)?.objectName||buffer.ownerName||buffer.objectId):'';
  const bufferOwnership=`保存归属：${buffer?.objectId?bufferOwnerName:'语义库草稿'}`;
  return <div className="moo-modeling-workspace">
    {notice&&<p role="status" className="moo-object-notice">{notice}</p>}
    {buffer&&!buffer.open&&<div className="moo-modeling-retained"><p>保留了“{String(buffer.value.name)||names[buffer.collection]}”的未提交输入。</p>{buffer.collection==='semantics'&&<p className="moo-object-muted">{bufferOwnership}</p>}<Button disabled={readonly||busy} onClick={()=>{updateBuffer({...buffer,open:true});setError('');}}>继续未提交编辑</Button><Button disabled={readonly||busy} onClick={()=>{if(window.confirm('明确放弃这份未提交输入？'))updateBuffer(null);}}>放弃保留输入</Button></div>}
    {review&&!reviewOpen&&<div className="moo-modeling-retained"><p>{reviewObjectName} v{review.target.kind==='restore-object'?review.target.version:review.version||'待填写'} 的发布输入已保留，包括范围及变更说明；继续时须重新核对。</p><Button disabled={readonly||busy} onClick={()=>setReviewOpen(true)}>继续发布核对</Button><Button disabled={readonly||busy} onClick={()=>{if(window.confirm('明确放弃这份发布输入？'))setReview(null);}}>放弃发布输入</Button></div>}
    {view==='graph'?<div className="moo-modeling-graph-page"><ModelingGraph model={snapshot.model} onObject={onObject}/><section className="moo-modeling-panel moo-relation-panel"><div className="moo-object-section-heading"><h3>关系定义 <span className="moo-modeling-count">{snapshot.model.working.relations.length}</span></h3><Button variant="primary" disabled={readonly||busy} onClick={()=>begin('relations')}>创建关系</Button></div><p className="moo-object-muted">关系归起点本体维护和发布；传入关系属于另一对象。</p>{snapshot.model.working.relations.map(r=><article key={String(r.id)} className="moo-modeling-card"><h4>{String(r.name)}</h4><p>{snapshot.model.working.objects.find(o=>o.id===r.from)?.name||String(r.from)} → {snapshot.model.working.objects.find(o=>o.id===r.to)?.name||String(r.to)} · {String(r.cardinality||'未定义数量约束')}</p><p className="moo-object-muted">发布归属：{snapshot.model.working.objects.find(o=>o.id===r.from)?.name||String(r.from)}（起点）</p><div className="moo-object-actions"><Button variant="outline" size="sm" onClick={()=>setInspect({collection:'relations',id:String(r.id),value:copy(r)})}>详情</Button><Button variant="outline" size="sm" disabled={readonly||busy} onClick={()=>begin('relations',r)}>编辑</Button><Button size="sm" className="moo-modeling-danger" disabled={readonly||busy} onClick={()=>deleteDefinition('relations',String(r.id),String(r.name))}>删除</Button></div></article>)}</section></div>:view==='data'&&object?<ModelingPreview snapshot={snapshot} object={object} service={modeling} loadSnapshot={signal=>service.load(signal)} onSnapshot={onSnapshot}/>:view==='versions'?<ObjectVersions model={snapshot.model} object={object} readonly={readonly} busy={busy} onReview={startReview}/>:view==='semantics'?<section className="moo-modeling-panel"><div className="moo-object-section-heading"><div><h2>{object?'关联语义':'语义与口径'}</h2><p>语义保存为草稿，可先关联对象和属性；随本体发布时冻结副本。</p></div><div className="moo-object-actions"><Button variant="outline" onClick={()=>onVersions?.(object?.id)}>{object?'查看本体版本并发布':'选择本体并发布'}</Button><Button variant="primary" disabled={readonly||busy} onClick={()=>begin('semantics')}>新建语义</Button></div></div>{object&&<section className="moo-semantic-linked"><div className="moo-object-section-heading"><h3>对象已关联 <span className="moo-modeling-count">{object.semanticRefs.length}</span></h3><Button variant="outline" size="sm" disabled={readonly||busy} onClick={onEditObject}>维护对象关联 / 切换草稿 / 解除</Button></div>{!object.semanticRefs.length&&<p className="moo-object-muted">尚未关联语义，可选择草稿或历史冻结副本。</p>}{object.semanticRefs.map(pin=>{const item=snapshot.model.semantics.items.find(i=>i.id===pin.semanticId),definition=resolveSemanticDefinition(snapshot.model,pin.semanticId,pin.version);return <article className="moo-modeling-card" key={JSON.stringify([pin.semanticId,pin.version])}><h3>{semanticReferenceLabel(snapshot.model,pin.semanticId,pin.version)}{item?.deprecated&&<span className="moo-object-tag">已停用，保留引用</span>}</h3><p>{String(definition?.definition||'引用定义不可用')}</p>{definition&&<Button onClick={()=>setInspect({collection:'semantics',id:pin.semanticId,value:definition,...(pin.version===DRAFT_SEMANTIC_VERSION?{}:{version:pin.version})})}>{pin.version===DRAFT_SEMANTIC_VERSION?'查看关联草稿':'查看冻结副本'}</Button>}</article>;})}</section>}<div className="moo-modeling-toolbar moo-semantic-toolbar"><Field label={object?'可引用的语义定义':'搜索语义定义'}><Input value={query} aria-label="搜索语义、同义词或来源术语" placeholder="搜索名称、同义词、来源术语" onChange={e=>setQuery(e.target.value)}/></Field><Field label="语义类型"><NativeSelect value={semanticKind} onChange={e=>setSemanticKind(e.target.value)}><option value="">全部类型</option>{Object.entries(semanticKinds).map(([id,name])=><option key={id} value={id}>{name}</option>)}</NativeSelect></Field><span className="moo-modeling-count">{semantics.length} 项定义</span></div><div className="moo-modeling-cards moo-semantic-cards">{semantics.map(item=>{
      const draft=isRecord(item.draft)?item.draft:null,last=item.versions.at(-1),value=draft||last?.snapshot||{};
      return <article className="moo-modeling-card" key={item.id}><h3>{String(value.name||item.id)} <span className="moo-object-tag">{semanticKinds[String(value.kind)]||'语义'}{item.deprecated?' · 已停用':''}</span></h3><p>{String(value.definition||'尚未填写定义')}</p><p className="moo-object-muted">{String(value.key||'')} · {draft?'有已保存草稿':'无草稿'} · {item.versions.length} 个历史副本</p><div className="moo-object-actions"><Button variant="outline" size="sm" onClick={()=>setInspect({collection:'semantics',id:item.id,value:copy(value)})}>详情与引用影响</Button><Button variant="outline" size="sm" disabled={readonly||busy} onClick={()=>begin('semantics',{...value,id:item.id})}>{draft?'编辑语义草稿':'创建修订草稿'}</Button><Button size="sm" className="moo-modeling-danger" disabled={readonly||busy||!draft} onClick={()=>deleteDefinition('semantics',item.id,String(value.name||item.id))}>删除语义草稿</Button><Button disabled={readonly||busy} onClick={()=>{setError('');setRemoval({action:item.deprecated?'activate':'deprecate',collection:'semantics',id:item.id,name:String(value.name||item.id),revision:snapshot.revision,impacts:semanticConsumers(snapshot.model,item.id)});}}> {item.deprecated?'启用':'停用'}</Button></div>{item.versions.length>0&&<div className="moo-object-tags">{item.versions.map(v=><Button size="sm" key={v.version} onClick={()=>setInspect({collection:'semantics',id:item.id,value:copy(v.snapshot),version:v.version})}>{semanticReferenceLabel(snapshot.model,item.id,v.version)}</Button>)}</div>}</article>;
    })}</div>{!semantics.length&&<p>没有匹配的语义定义。</p>}</section>:<DefinitionCatalog modeling={modeling} view={view} snapshot={snapshot} object={object} scope={scope} onScope={setScope} readonly={readonly} busy={busy} onCreate={begin} onInspect={(collection,value)=>setInspect({collection,id:String(value.id),value:copy(value)})} onEdit={begin} onDelete={deleteDefinition} onObject={onObject}/>}
    {buffer?.open&&<BusinessDialog title={`编辑${names[buffer.collection]}草稿`} background={background} onClose={closeEditor}><form onSubmit={e=>{e.preventDefault();void save();}}><p className="moo-object-muted">保存为草稿，由服务端校验并持久化。关闭将保留未提交输入。{buffer.collection==='semantics'&&(buffer.objectId?`保存后关联本体“${bufferOwnerName}”的语义草稿，正式副本随该本体发布。`:'当前保存仅更新语义库草稿；关联本体后随本体发布。')}</p>{buffer.collection==='semantics'&&<p role="status" className="moo-object-muted">{bufferOwnership}</p>}{error&&<p className="moo-object-error" role="alert">{error}</p>}{snapshot.revision!==buffer.revision&&<p className="moo-object-error">当前输入基于修订 {buffer.revision}，目录已到修订 {snapshot.revision}，请核对最新修订。</p>}{recovery?<><h3>最新内容与本次修改比较</h3>{!recovery.value?<p className="moo-object-error">该定义已被移除。输入仍保留，无法直接覆盖恢复；请返回并保留或复制所需内容。</p>:<><DefinitionDiff model={snapshot.model} diff={recovery.diff}/>{recovery.conflicts.length>0&&<><h4>重叠修改（确认后采用本次修改字段）</h4><DefinitionDiff model={snapshot.model} diff={recovery.conflicts.map(c=>({path:c.path,before:c.latest,after:c.mine}))}/></>}<Button type="button" disabled={busy||readonly} onClick={()=>{onSnapshot(recovery.latest);const next={...buffer,value:recovery.value!,base:copy(recovery.base),revision:recovery.latest.revision};updateBuffer(next);setRecovery(null);setError('');}}>确认仅重放我的修改</Button></>}<Button type="button" disabled={busy} onClick={()=>setRecovery(null)}>返回保留输入</Button></>:<><StructuredModelingForm collection={buffer.collection} model={snapshot.model} value={buffer.value} disabled={busy||readonly} onChange={value=>updateBuffer({...buffer,value})}/>{buffer.collection==='flows'&&<><h3>当前编辑拓扑预览（保存后生效）</h3><FlowTopology value={buffer.value}/></>}<div className="moo-object-form-actions"><Button type="button" disabled={busy} onClick={closeEditor}>关闭并保留输入</Button><Button type="button" disabled={busy||readonly} onClick={()=>void compareLatest()}>核对最新修订</Button><Button type="submit" variant="primary" disabled={busy||readonly||snapshot.revision!==buffer.revision}>保存定义草稿</Button></div></>}</form></BusinessDialog>}
    {inspect&&<BusinessDialog title={inspect.version?semanticReferenceLabel(snapshot.model,inspect.id,inspect.version):`${names[inspect.collection]}详情`} background={background} onClose={()=>setInspect(null)}><StructuredModelingForm collection={inspect.collection} model={snapshot.model} value={inspect.value} disabled onChange={()=>{}}/>{inspect.collection==='flows'&&<FlowTopology value={inspect.value}/>}<h3>引用影响</h3>{(inspect.collection==='semantics'?semanticConsumers(snapshot.model,inspect.id):definitionDependencies(snapshot.model,inspect.collection,inspect.id)).map((impact,i)=><p key={i}>{impact.name} · {impact.message}</p>)}{inspect.version&&<><p>随本体冻结时间 / 历史时间：{snapshot.model.semantics.items.find(s=>s.id===inspect.id)?.versions.find(v=>v.version===inspect.version)?.publishedAt||'未记录时间'}</p><h3>与已保存草稿比较</h3><DefinitionDiff model={snapshot.model} diff={modelDiff(inspect.value,snapshot.model.semantics.items.find(s=>s.id===inspect.id)?.draft||inspect.value)}/></>}<Button onClick={()=>setInspect(null)}>关闭详情</Button></BusinessDialog>}
    {removal&&<BusinessDialog title="删除 / 状态变更核对" background={background} onClose={()=>{if(!busy)setRemoval(null);}}><p>{removal.name}</p>{removal.action!=='delete'?<p>保留既有历史和固定引用；停用后禁止新增引用。</p>:removal.collection==='semantics'?<p>仅删除草稿，所有冻结副本和既有固定引用保留。引用当前草稿的对象须先解除依赖。</p>:<p>服务端按当前草稿引用检查删除依赖，正式历史继续保留。</p>}{removal.impacts.map((i,n)=><p key={n}>{i.name} · {i.message}</p>)}{error&&<p role="alert" className="moo-object-error">{error}</p>}<Button disabled={busy} onClick={()=>setRemoval(null)}>取消</Button><Button disabled={readonly||busy||removal.collection!=='semantics'&&removal.impacts.length>0} onClick={async()=>{
      const cmd=removalCommand(removal);
      if(await command(cmd,removal.revision))setRemoval(null);
    }}>确认{removal.action==='deprecate'?'停用':removal.action==='activate'?'启用':'删除'}</Button></BusinessDialog>}
    {reviewOpen&&review&&<BusinessDialog title={review.target.kind==='restore-object'?'恢复本体版本为草稿':'本体发布核对'} background={background} onClose={()=>{if(!busy)setReviewOpen(false);}}><p><strong>本体：{reviewObjectName}</strong></p><p>{review.target.kind==='restore-object'?`来源正式版本：${publicationVersionLabel(review.target.version)}。仅恢复该本体的草稿，保留其他本体、历史和来源副本。`:`仅提交该本体当前已保存内容，修订 ${snapshot.revision}；关联语义草稿将在本次发布中冻结。`}</p>{error&&<p role="alert" className="moo-object-error">{error}</p>}{review.staleDiff.length>0&&<><h3>数据库新增变化（须先审阅）</h3><DefinitionDiff model={snapshot.model} diff={review.staleDiff}/></>}{review.target.kind==='object'&&<div className="moo-modeling-fields"><Field label="发布版本" hint="仅填写数字版本编码，例如 1.0 或 1.0.0；不含 v 前缀或其他文字。"><Input inputMode="decimal" maxLength={32} pattern={publicationVersionPattern} aria-invalid={Boolean(review.version&&!validPublicationVersion(review.version))} disabled={busy||readonly} value={review.version} onChange={e=>setReview({...review,version:e.target.value})}/></Field><Field label="生效范围"><Input disabled={busy||readonly} value={review.scope} onChange={e=>setReview({...review,scope:e.target.value})}/></Field><Field label="发布变更说明"><textarea disabled={busy||readonly} value={review.changeNote} onChange={e=>setReview({...review,changeNote:e.target.value})}/></Field></div>}<Button disabled={busy||readonly} onClick={()=>void runCheck()}>{review.staleDiff.length?'已审阅数据库变化，重新核对':'核对当前保存内容'}</Button>{review.check&&<><ModelingReview model={snapshot.model} check={review.check}/>{review.check.breaking&&<label className="moo-modeling-confirm"><input type="checkbox" disabled={busy||readonly} checked={review.ack} onChange={e=>setReview({...review,ack:e.target.checked})}/>我已核对兼容性破坏及消费者影响，确认本次变更</label>}</>}<div className="moo-object-form-actions"><Button disabled={busy} onClick={()=>setReviewOpen(false)}>关闭并保留发布输入</Button><Button variant="primary" disabled={readonly||busy||!publicationCommand(review,snapshot)} onClick={()=>void publish()}>{review.target.kind==='restore-object'?'确认恢复为新草稿':'确认正式发布'}</Button></div></BusinessDialog>}
  </div>;
}
