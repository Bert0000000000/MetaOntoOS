import React,{useEffect,useRef,useState} from 'react';
import type {SemanticDataService,SemanticObject,SemanticPage} from '../../contracts/semantic-data.ts';

export interface OntologyDataPreviewContext{modelId:string;version:string;objectId:string}
export type OntologyDataPreviewContent=React.ReactNode|((context:OntologyDataPreviewContext)=>React.ReactNode);

const errorText=(error:unknown)=>{
 const candidate=error as {message?:string;code?:string;status?:number};
 return [candidate.message??'数据中心对象数据读取失败。',candidate.status,candidate.code].filter(Boolean).join(' · ');
};
const aborted=(error:unknown)=>(error as {name?:string})?.name==='AbortError';
const uuidLike=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/**
 * Attribute labels are not in the semantic contract yet, so the preview has to
 * fall back to the technical field id. Strip the technical namespace and map
 * the common business suffixes; the full id stays in the cell tooltip and the
 * contract owner must still add a real `label` field.
 */
const fieldLabels:Record<string,string>={code:'编码',name:'名称',type:'类型',id:'编号',status:'状态',description:'说明',available:'可用量','safety-stock':'安全库存',quantity:'数量',amount:'金额',date:'日期',revision:'修订'};
export function fieldLabel(field:string):string{
 const key=Object.keys(fieldLabels).find(token=>field===token||field.endsWith(`-${token}`)||field.includes(`-${token}-`));
 return key?fieldLabels[key]!:field;
}
/**
 * The preview has no business-name contract yet: values are keyed by attribute
 * id and an instance may only carry technical ids. Prefer a business code
 * (`MAT-3004`), then a human name, and never use the instance UUID as the
 * headline. The technical id stays available in the record details.
 */
export function recordTitle(values:Record<string,string|number|boolean>,objectId:string):string{
 const entries=Object.entries(values).filter(([,value])=>String(value).trim()&&!uuidLike.test(String(value)));
 const code=entries.find(([key,value])=>/[-_]code$/i.test(key)||/^[A-Z][A-Z0-9]*[-_]\d/i.test(String(value)));
 const name=entries.find(([key])=>/[-_]name$/i.test(key));
 return String(code?.[1]??name?.[1]??entries[0]?.[1]??objectId);
}

/**
 * Read-only object instance preview inside the ontology workbench.
 *
 * Definitions stay in the ontology center; instances come from the data center semantic contract
 * for the **published** model version. A draft that has not been published cannot have data-center
 * facts yet, so that case is reported honestly instead of showing `0` or fabricated rows.
 */
export function OntologyObjectDataPreview({service,modelId,version,objectId,identityKey,onOpenDataCenter}:{service?:SemanticDataService;modelId:string;version:string;objectId:string;identityKey?:string;onOpenDataCenter?:()=>void}){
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
  void service.objects({modelId,version,typeId:objectId,page:1,pageSize:5},abort.signal).then(page=>{
   if(!active||identity.current!==owner)return;
   if(page.model.modelId!==modelId||page.model.version!==version)throw Object.assign(Error('数据中心返回的对象数据与当前已发布本体版本不一致。'),{code:'MODEL_MISMATCH'});
   setState({owner,key,status:'ready',page});
  }).catch(error=>{if(active&&identity.current===owner&&!aborted(error))setState({owner,key,status:'error',error:errorText(error)});});
  return()=>{active=false;abort.abort();};
 },[owner,service,key,objectId,modelId,version]);
 const total=current?.status==='ready'?current.page.pagination.total:null;
 const records=current?.status==='ready'?current.page.items:[];
 return <section className="moo-object-data-preview" aria-label="对象数据预览" data-testid="ontology-object-data-preview">
  <header className="moo-object-section-heading"><div><h2>数据预览</h2><p>跨中心只读视图：定义在本体中心维护，实例、来源与版本由数据中心提供；本体中心不保存业务事实。</p></div>{onOpenDataCenter&&<button type="button" className="model-secondary" onClick={onOpenDataCenter}>打开数据中心 · 业务对象</button>}</header>
  <p className="moo-object-muted" role="status">数据来源：数据中心 · 已发布本体 v{version}。{total!==null?`已读取 ${records.length} / 共 ${total} 条实例（有界只读）。`:''}</p>
  <details className="moo-object-technical"><summary>技术标识</summary><p>模型 {modelId} · 对象类型 {objectId}</p></details>
  {!service&&<div className="moo-object-empty" role="status"><h3>数据中心语义服务尚未接入</h3><p>当前会话没有可用的数据中心语义数据服务；接入后此处只读显示该对象类型的业务实例摘要，不显示伪造数字。</p></div>}
  {service&&current?.status==='loading'&&<p role="status">正在读取数据中心对象实例…</p>}
  {service&&current?.status==='error'&&<div className="moo-object-empty" role="status"><h3>数据中心对象实例暂不可读</h3><p>{current.error}</p><p className="moo-object-muted">当前编辑版本可能尚未发布：数据中心只读预览仅覆盖已发布本体版本；请先发布或切换到已发布版本查看。</p></div>}
  {service&&current?.status==='ready'&&(records.length?<div className="moo-object-data-preview-records">{records.map(record=><article key={record.objectId} className="moo-object-card">
   <h3>{recordTitle(record.values,record.objectId)} <span className="moo-object-tag">修订 {record.revision}</span></h3>
   <details className="moo-object-technical"><summary>技术标识</summary><p>实例 {record.objectId}</p><p>类型 {record.typeId}</p></details>
   <dl className="moo-object-data-preview-values">{Object.entries(record.values).slice(0,3).map(([field,value])=><React.Fragment key={field}><dt title={field}>{fieldLabel(field)}</dt><dd>{value===null?'—':String(value)}</dd></React.Fragment>)}</dl>
  </article>)}</div>:<div className="moo-object-empty" role="status"><h3>当前已发布版本暂无该对象实例</h3><p>这不表示“无数据”的最终结论：可能尚未接入数据或绑定未完成；请到数据中心核对来源与映射运行。</p>{onOpenDataCenter&&<button type="button" className="model-secondary" onClick={onOpenDataCenter}>打开数据中心核对</button>}</div>)}
  <p className="moo-object-muted">只读预览不提供写入口；写操作请按数据中心/应用中心各自路径完成。</p>
 </section>;
}
