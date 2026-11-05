import React,{useEffect,useRef,useState} from 'react';
import type {SemanticDataService,SemanticObject,SemanticPage} from '../../contracts/semantic-data.ts';

export interface OntologyDataPreviewContext{modelId:string;version:string;objectId:string}
export type OntologyDataPreviewContent=React.ReactNode|((context:OntologyDataPreviewContext)=>React.ReactNode);

const errorText=(error:unknown)=>{
 const candidate=error as {message?:string;code?:string;status?:number};
 return [candidate.message??'数据中心对象数据读取失败。',candidate.status,candidate.code].filter(Boolean).join(' · ');
};
const aborted=(error:unknown)=>(error as {name?:string})?.name==='AbortError';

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
   if(page.model.modelId!==modelId||page.model.version!==version)throw Object.assign(Error('数据中心返回的对象数据与当前已发布模型版本不一致。'),{code:'MODEL_MISMATCH'});
   setState({owner,key,status:'ready',page});
  }).catch(error=>{if(active&&identity.current===owner&&!aborted(error))setState({owner,key,status:'error',error:errorText(error)});});
  return()=>{active=false;abort.abort();};
 },[owner,service,key,objectId,modelId,version]);
 const total=current?.status==='ready'?current.page.pagination.total:null;
 const records=current?.status==='ready'?current.page.items:[];
 return <section className="moo-object-data-preview" aria-label="对象数据预览" data-testid="ontology-object-data-preview">
  <header className="moo-object-section-heading"><div><h2>数据预览</h2><p>跨中心只读视图：定义在本体中心维护，实例、来源与版本由数据中心提供；本体中心不保存业务事实。</p></div>{onOpenDataCenter&&<button type="button" className="model-secondary" onClick={onOpenDataCenter}>打开数据中心 · 业务对象</button>}</header>
  <p className="moo-object-muted" role="status">数据来源：数据中心已发布模型 {modelId} · {version}；对象类型 {objectId}。{total!==null?`已读取 ${records.length} / 共 ${total} 条实例（有界只读）。`:''}</p>
  {!service&&<div className="moo-object-empty" role="status"><h3>数据中心语义服务尚未接入</h3><p>当前会话没有可用的数据中心语义数据服务；接入后此处只读显示该对象类型的业务实例摘要，不显示伪造数字。</p></div>}
  {service&&current?.status==='loading'&&<p role="status">正在读取数据中心对象实例…</p>}
  {service&&current?.status==='error'&&<div className="moo-object-empty" role="status"><h3>数据中心对象实例暂不可读</h3><p>{current.error}</p><p className="moo-object-muted">当前编辑版本可能尚未发布：数据中心只读预览仅覆盖已发布模型版本；请先发布或切换到已发布版本查看。</p></div>}
  {service&&current?.status==='ready'&&(records.length?<div className="moo-object-data-preview-records">{records.map(record=><article key={record.objectId} className="moo-object-card">
   <h3>{String(record.values.name??record.values.code??record.objectId)} <span className="moo-object-tag">修订 {record.revision}</span></h3>
   <p className="moo-object-muted">{record.objectId} · 类型 {record.typeId}</p>
   <dl className="moo-object-data-preview-values">{Object.entries(record.values).slice(0,3).map(([field,value])=><React.Fragment key={field}><dt>{field}</dt><dd>{value===null?'—':String(value)}</dd></React.Fragment>)}</dl>
  </article>)}</div>:<div className="moo-object-empty" role="status"><h3>当前已发布版本暂无该对象实例</h3><p>这不表示“无数据”的最终结论：可能尚未接入数据或绑定未完成；请到数据中心核对来源与映射运行。</p>{onOpenDataCenter&&<button type="button" className="model-secondary" onClick={onOpenDataCenter}>打开数据中心核对</button>}</div>)}
  <p className="moo-object-muted">只读预览不提供写入口；写操作请按数据中心/应用中心各自路径完成。</p>
 </section>;
}
