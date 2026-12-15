import React,{useEffect,useRef,useState} from 'react';
import type {SemanticDataService,SemanticObject,SemanticPage,SemanticProvenance} from '../../contracts/semantic-data.ts';
import {businessObjectHash} from '../../contracts/agent-chart.mjs';
import type {ObjectQueryResult} from '../../contracts/object-query.mjs';
import type {OntologyKernelService} from '../../contracts/ontology-kernel.ts';
import type {ObjectQueryService} from '../../services/http-object-query-service';
import {workbenchModelFromDefinition} from '../../services/ontology-workbench-projection';
import {formalObjectReleases} from '../../services/object-publication';
import {releaseObjectFailure} from './release-object-messages';

export interface OntologyDataPreviewContext{modelId:string;version:string;objectId:string}
export type OntologyDataPreviewContent=React.ReactNode|((context:OntologyDataPreviewContext)=>React.ReactNode);
export interface OntologyObjectDataPreviewProps{service?:SemanticDataService;kernel?:OntologyKernelService;query?:ObjectQueryService;modelId:string;version:string;objectId:string;identityKey?:string;onOpenDataCenter?:()=>void}

const errorText=(error:unknown)=>{
 const candidate=error as {message?:string;code?:string;status?:number};
 return [candidate.message??'数据中心对象数据读取失败。',candidate.status,candidate.code].filter(Boolean).join(' · ');
};
const aborted=(error:unknown)=>(error as {name?:string})?.name==='AbortError';
const uuidLike=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * Attribute labels are not in the semantic contract yet, so data-center tables
 * fall back to the technical field id. Strip the technical namespace and map the
 * common business suffixes; the full id stays in the cell tooltip and the
 * contract owner must still add a real `label` field.
 */
const fieldLabels:Record<string,string>={code:'编码',name:'名称',type:'类型',id:'编号',status:'状态',description:'说明',available:'可用量','safety-stock':'安全库存',quantity:'数量',amount:'金额',date:'日期',revision:'修订'};
export function fieldLabel(field:string):string{
 const key=Object.keys(fieldLabels).find(token=>field===token||field.endsWith(`-${token}`)||field.includes(`-${token}-`));
 return key?fieldLabels[key]!:field;
}
/**
 * Business headline for one instance row. The ontology data tab no longer
 * renders instances, so this is only used by the data-center explorer: prefer a
 * business code (`MAT-3004`), then a human name, and never use the instance UUID
 * as the headline. The technical id stays available in the record details.
 */
export function recordTitle(values:Record<string,unknown>,objectId:string):string{
 const entries=Object.entries(values).filter(([,value])=>String(value).trim()&&!uuidLike.test(String(value)));
 const code=entries.find(([key,value])=>/[-_]code$/i.test(key)||/^[A-Z][A-Z0-9]*[-_]\d/i.test(String(value)));
 const name=entries.find(([key])=>/[-_]name$/i.test(key));
 return String(code?.[1]??name?.[1]??entries[0]?.[1]??objectId);
}

/**
 * Provenance summary rows for the sampled instance. Only source identity is
 * rendered: the source kind, its dataset and the run/batch that produced it.
 * The row index, digests and instance values never leave the data center.
 */
const sourceKindLabel=(kind:SemanticProvenance['kind'])=>kind==='file-asset'?'file-asset（文件资产）':'http-snapshot（HTTP 快照）';
const sourceRows=(source:SemanticProvenance):Array<[string,string]>=>{
 const rows:Array<[string,string]>=[['来源类型',sourceKindLabel(source.kind)],['数据集',source.datasetId]];
 if(source.kind==='file-asset')rows.push(['资产',source.assetId]);
 else rows.push(['快照来源',source.sourceId],['快照运行',source.runId]);
 rows.push(['映射运行',source.mappingRunId]);
 if(source.batchId)rows.push(['数据批次',source.batchId]);
 return rows;
};

/**
 * Read-only **summary** of one object type inside the ontology workbench.
 *
 * Definitions (object types, properties, relations) stay in the ontology center;
 * facts, instances and batches belong to the data center. So this tab shows the
 * published ontology version, the instance total and the provenance of a single
 * sampled instance — never instance values, row details or a write entry.
 *
 * The page reads one instance (`pageSize:1`) on purpose: the contract has no
 * aggregate endpoint, so the smallest possible page is used to obtain the total
 * and one first-row provenance sample. That sample is labelled as a sample, not
 * as a type-level statistic or a "latest" claim: the kernel orders instances by
 * object-type position then id, not by time. A draft that has not been published
 * cannot have data-center facts yet, so that case is reported honestly instead of
 * showing `0` or fabricated rows.
 */
export function SemanticObjectDataPreview({service,modelId,version,objectId,identityKey,onOpenDataCenter}:OntologyObjectDataPreviewProps){
 const identity=useRef({service,identityKey,generation:0});
 if(identity.current.service!==service||identity.current.identityKey!==identityKey)identity.current={service,identityKey,generation:identity.current.generation+1};
 const owner=identity.current;
 const [state,setState]=useState<{owner:typeof owner;key:string;status:'loading'}|{owner:typeof owner;key:string;status:'ready';page:SemanticPage<SemanticObject>}|{owner:typeof owner;key:string;status:'error';error:string}|null>(null);
 const key=JSON.stringify([modelId,version,objectId,identityKey??'']);
 const current=state?.owner===owner&&state.key===key?state:null;
 useEffect(()=>{
  if(!service||!modelId||!version||!objectId){setState(null);return;}
  const abort=new AbortController();let active=true;
  setState({owner,key,status:'loading'});
  // pageSize 1: the summary needs the total and one provenance sample, not rows.
  void service.objects({modelId,version,typeId:objectId,page:1,pageSize:1},abort.signal).then(page=>{
   if(!active||identity.current!==owner)return;
   if(page.model.modelId!==modelId||page.model.version!==version)throw Object.assign(Error('数据中心返回的对象数据与当前已发布本体版本不一致。'),{code:'MODEL_MISMATCH'});
   setState({owner,key,status:'ready',page});
  }).catch(error=>{if(active&&identity.current===owner&&!aborted(error))setState({owner,key,status:'error',error:errorText(error)});});
  return()=>{active=false;abort.abort();};
 },[owner,service,key,objectId,modelId,version]);
 const total=current?.status==='ready'?current.page.pagination.total:null;
 const dataRevision=current?.status==='ready'?current.page.dataRevision:null;
 const sample=current?.status==='ready'?current.page.items[0]:undefined;
 const summaryRows:Array<[string,string]>=[
  ['本体版本',`v${version}（已发布）`],
  ['实例总数',total===null?'未读取':`${total} 条`],
  ['数据修订',dataRevision??'未读取'],
 ];
 /**
  * The data center reads `#data-object=` as an **instance** id (contracts/agent-chart.mjs), not an
  * object-type id. Link the sampled instance so the data center opens a real, readable record and
  * filters its list to the same type. With no sample there is nothing to open, so the plain jump is
  * used instead of a dead hash that would surface OBJECT_NOT_READABLE.
  */
 const openDataCenter=()=>{
  try{
   const target=sample?.objectId;
   if(target&&typeof window!=='undefined'&&window.location)window.location.hash=businessObjectHash(target);
  }catch{/* An unresolvable instance id still jumps to the data center without a dead hash. */}
  onOpenDataCenter?.();
 };
 return <section className="moo-object-data-preview" aria-label="对象数据摘要" data-testid="ontology-object-data-preview">
  <header className="moo-object-section-heading"><div><h2>数据摘要（数据中心只读）</h2><p>本体中心是定义面：定义与版本在这里维护，不展示消费面的行级事实。对象实例由内核对象图/数据中心消费面提供；本页只提供本体版本、实例总数、数据修订与样本来源。</p></div>{onOpenDataCenter&&<button type="button" className="model-secondary" onClick={openDataCenter}>打开数据中心 · 业务对象</button>}</header>
  {service&&<div className="moo-object-card"><dl className="moo-object-data-summary">{summaryRows.map(([label,value])=><React.Fragment key={label}><dt>{label}：</dt><dd>{value}</dd></React.Fragment>)}</dl>
   {sample&&(sample.source?<><h3>样本来源（仅首条，非统计口径）</h3><dl className="moo-object-data-summary">{sourceRows(sample.source).map(([label,value])=><React.Fragment key={label}><dt>{label}：</dt><dd>{value}</dd></React.Fragment>)}</dl></>:<p className="moo-object-muted">首条实例未附带来源字段：来源、映射运行与批次请到数据中心核对。</p>)}
   {current?.status==='ready'&&total!==null&&total>0&&!sample&&<p className="moo-object-muted">数据中心报告 {total} 条实例但本次未返回来源样本；请到数据中心核对来源与映射运行。</p>}
  </div>}
  <details className="moo-object-technical"><summary>技术标识</summary><p>模型 {modelId} · 本体 {objectId}</p></details>
  {!service&&<div className="moo-object-empty" role="status"><h3>数据中心语义服务尚未接入</h3><p>当前会话没有可用的数据中心语义数据服务；接入后这里只显示已发布本体版本、实例总数、数据修订与样本来源，不显示伪造数字。</p></div>}
  {service&&current?.status==='loading'&&<p role="status">正在读取数据中心对象数据摘要…</p>}
  {service&&current?.status==='error'&&<div className="moo-object-empty" role="status"><h3>数据中心对象数据摘要暂不可读</h3><p>{current.error}</p><p className="moo-object-muted">当前编辑版本可能尚未发布：数据摘要只覆盖已发布本体版本；请先发布或切换到已发布版本查看。</p></div>}
  {service&&current?.status==='ready'&&total===0&&<div className="moo-object-empty" role="status"><h3>当前已发布版本暂无该对象实例</h3><p>这不表示“无数据”的最终结论：可能尚未接入数据或绑定未完成；请到数据中心核对来源与映射运行。</p>{onOpenDataCenter&&<button type="button" className="model-secondary" onClick={openDataCenter}>打开数据中心核对</button>}</div>}
  <p className="moo-object-muted">只读摘要不提供写入口：定义与版本在本体中心维护；实例、来源与批次由数据中心消费面提供。</p>
 </section>;
}

/**
 * Prefer the object-release data plane when both kernel and query services are
 * supplied. The semantic instance surface remains the fallback for callers that
 * have not migrated yet (and for deep-link/debug paths).
 */
export function OntologyObjectDataPreview(props:OntologyObjectDataPreviewProps){
 // ADR 0024: the semantic type-scoped read (`service.objects({modelId,version,typeId})`) is the
 // live data plane for a published object type. The legacy object-release plane depended on a
 // workspace-wide active model and reported "no active version" for every type in the library;
 // only callers that still supply the release services without a semantic service use it.
 if(props.service)return <SemanticObjectDataPreview {...props}/>;
 return props.query&&props.kernel
  ?<ReleaseObjectDataPreview {...props} kernel={props.kernel} query={props.query}/>
  :<SemanticObjectDataPreview {...props}/>;
}

type ReleaseFailure=ReturnType<typeof releaseObjectFailure>;
type ReleaseState={owner:unknown;key:string;status:'loading'}|{owner:unknown;key:string;status:'ready';releaseVersion:string;activeModelVersion:string;typeName:string;result:ObjectQueryResult}|{owner:unknown;key:string;status:'error';failure:ReleaseFailure};
const releaseValue=(value:unknown)=>value===null||value===undefined?'—':typeof value==='boolean'?(value?'是':'否'):String(value);
const sortFormalReleases=(left:{version:string},right:{version:string})=>left.version.localeCompare(right.version,undefined,{numeric:true});

export function ReleaseObjectDataPreview({kernel,query,modelId,version,objectId,identityKey,onOpenDataCenter}:OntologyObjectDataPreviewProps&{kernel:OntologyKernelService;query:ObjectQueryService}){
 const identity=useRef({kernel,query,identityKey,generation:0});
 if(identity.current.kernel!==kernel||identity.current.query!==query||identity.current.identityKey!==identityKey)identity.current={kernel,query,identityKey,generation:identity.current.generation+1};
 const owner=identity.current;
 const key=JSON.stringify([modelId,version,objectId,identityKey??'']);
 const [state,setState]=useState<ReleaseState|null>(null);
 const current=state?.owner===owner&&state.key===key?state:null;
 useEffect(()=>{
  if(!objectId){setState(null);return;}
  const abort=new AbortController();let live=true;
  setState({owner,key,status:'loading'});
  void(async()=>{
   if(!kernel.activeModel)throw Object.assign(Error('当前服务不支持读取生效版本。'),{code:'MODEL_NOT_ACTIVE'});
   const record=await kernel.activeModel(abort.signal);
   if(!record)throw Object.assign(Error('当前工作区还没有生效本体版本。'),{code:'MODEL_NOT_ACTIVE'});
   const model=workbenchModelFromDefinition(record.definition);
   const release=formalObjectReleases(model,objectId).filter(candidate=>!candidate.deleted).sort(sortFormalReleases).at(-1);
   if(!release)throw Object.assign(Error('该对象暂无正式发布版本。'),{code:'RELEASE_NOT_FOUND'});
   const result=await query.query({objectId,mode:'published',version:release.version,page:1,pageSize:5},abort.signal);
   if(result.modelVersion!==release.version)throw Object.assign(Error('对象发布数据版本与发布记录不一致。'),{code:'RELEASE_VERSION_MISMATCH'});
   if(!live||identity.current!==owner)return;
   setState({owner,key,status:'ready',releaseVersion:release.version,activeModelVersion:record.definition.version,typeName:model.working.objects.find(object=>object.id===objectId)?.name||objectId,result});
  })().catch(error=>{if(live&&identity.current===owner&&!aborted(error))setState({owner,key,status:'error',failure:releaseObjectFailure(error)});});
  return()=>{live=false;abort.abort();};
 },[owner,kernel,query,key,objectId]);
 const ready=current?.status==='ready'?current:null,total=ready?.result.matchingCount??null,records=ready?.result.rows??[],fields=ready?.result.fields??[];
 return <section className="moo-object-data-preview" aria-label="对象数据预览" data-testid="ontology-object-data-preview" data-preview-plane="object-release">
  <header className="moo-object-section-heading"><div><h2>数据预览</h2><p>跨中心只读视图：定义在本体中心维护，记录来自对象发布数据面；本体中心不保存业务事实。</p></div>{onOpenDataCenter&&<button type="button" className="model-secondary" onClick={onOpenDataCenter}>打开数据中心 · 业务对象</button>}</header>
  {current?.status==='loading'&&<p role="status">正在读取对象发布数据…</p>}
  {current?.status==='error'&&<div className="moo-object-empty" role="status"><h3>对象发布数据暂不可读</h3><p>{current.failure.text}</p>{current.failure.code&&<details className="moo-object-technical"><summary>技术详情</summary><code>{current.failure.code}{current.failure.status?` · HTTP ${current.failure.status}`:''}</code></details>}<p className="moo-object-muted">对象发布数据面只读取该对象已正式发布的版本；若刚发布，请重新读取或核对发布记录。</p></div>}
  {ready&&<>
   <p className="moo-object-muted" role="status">数据来源：对象发布数据面 · {ready.typeName} 对象发布 v{ready.releaseVersion}（快照修订 {ready.result.revision}）。{total!==null?`已读取 ${records.length} / 共 ${total} 条记录（有界只读）。`:''}</p>
   <details className="moo-object-technical"><summary>技术标识</summary><p>模型 {modelId} · 对象类型 {objectId} · 定义上下文 {ready.activeModelVersion}</p></details>
   {records.length?<div className="moo-object-data-preview-records">{records.map(record=><article key={record.canonicalRowId} className="moo-object-card">
    <h3>{record.recordId} <span className="moo-object-tag">业务记录</span></h3>
    <details className="moo-object-technical"><summary>技术标识</summary><p>canonicalRowId {record.canonicalRowId}</p><p>身份状态 {record.identityStatus}</p></details>
    <dl className="moo-object-data-preview-values">{fields.slice(0,3).map(field=><React.Fragment key={field.id}><dt title={field.id}>{field.name||fieldLabel(field.id)}</dt><dd>{releaseValue(record.values[field.id])}</dd></React.Fragment>)}</dl>
   </article>)}</div>:<div className="moo-object-empty" role="status"><h3>{ready.result.totalRows>0?'对象发布数据没有匹配记录':'当前对象发布版本没有可读取记录'}</h3><p>{ready.result.totalRows>0?`已扫描 ${ready.result.totalRows} 行，当前条件下无匹配；这不是发布失败。`:'该发布版本没有数据行，或来源绑定暂不可读；请核对来源与发布记录。'}</p>{onOpenDataCenter&&<button type="button" className="model-secondary" onClick={onOpenDataCenter}>打开数据中心核对</button>}</div>}
  </>}
  <p className="moo-object-muted">只读预览不提供写入口；写操作请按数据中心/应用中心各自路径完成。</p>
 </section>;
}
