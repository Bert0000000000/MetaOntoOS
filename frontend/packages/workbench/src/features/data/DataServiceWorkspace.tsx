import React,{useEffect,useState} from 'react';
import type {SemanticCatalog,SemanticDataService,SemanticStatus} from '../../contracts/semantic-data.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {DcPageHead} from './DataCenterUI';

const stateNames:Record<string,string>={ready:'可用',unavailable:'不可用',unconfigured:'未配置'};
const shortDigest=(digest:string)=>digest.length>12?digest.slice(0,12)+'…':digest;

/** Read-only service view: status, published models and the external contract boundaries. */
export function DataServiceWorkspace({service}:{service?:SemanticDataService}){
 const {Button}=useWorkbenchUI();
 const [state,setState]=useState<{service?:SemanticDataService;epoch:number;loading:boolean;status?:SemanticStatus;catalog?:SemanticCatalog;error?:string}>({service,epoch:0,loading:Boolean(service)});
 const epoch=state.epoch;
 useEffect(()=>{
  if(!service){setState({service,epoch,loading:false,error:'语义服务未接入当前工作区。'});return;}
  const abort=new AbortController();let active=true;setState({service,epoch,loading:true});
  void(async()=>{try{const status=await service.status(abort.signal);if(!active)return;if(status.state!=='ready'){setState({service,epoch,loading:false,status,error:status.state==='unconfigured'?'语义内核尚未配置，数据服务读取不可用。':'语义内核当前不可用，请检查连接。'});return;}const catalog=await service.catalog(abort.signal);if(active)setState({service,epoch,loading:false,status,catalog});}catch(error){if(active&&(error as {name?:string})?.name!=='AbortError')setState({service,epoch,loading:false,error:error instanceof Error?error.message:'数据服务读取失败。'});}})();
  return()=>{active=false;abort.abort();};
 },[service,epoch]);
 const current=state.service===service?state:null,status=current?.status,catalog=current?.catalog;
 return <section className="moo-data-workspace" data-metaontoos-scroll>
  <DcPageHead eyebrow="数据中心 / 数据服务" title="数据服务" description="查看语义服务的运行状态、已发布的模型版本与对外契约边界；本页只读。" actions={<Button variant="outline" onClick={()=>setState(value=>({...value,epoch:value.epoch+1}))}>刷新状态</Button>}/>
  {current?.loading&&<p role="status">正在读取语义服务状态…</p>}
  {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
  <div className="moo-dc-cards">
   <article className="moo-dc-card"><h3>引擎状态</h3><p>{status?`${status.engine} · ${stateNames[status.state]??status.state}`:'未读取'}</p><small>状态来自语义内核的只读健康检查。</small></article>
   <article className="moo-dc-card"><h3>契约版本 1</h3><p><code>X-MetaOntoOS-Api-Version: 1</code></p><small>外部一律经宿主转发；分页 ≤ 50，命令 ≤ 256 KB，每调用方 120 次/分钟；超限分别返回 413 / 429。</small></article>
  </div>
  {catalog&&<section className="moo-dc-service-models"><div className="moo-object-section-heading"><h2>已发布模型 <span>{catalog.models.length}</span></h2></div>
   {catalog.models.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>模型</th><th>版本</th><th>摘要</th><th>对象类型</th><th>关系类型</th><th>状态</th></tr></thead><tbody>{catalog.models.map(item=><tr key={`${item.model.modelId}@${item.model.version}`}><td>{item.model.modelId}</td><td>{item.model.version}</td><td><code>{shortDigest(item.model.digest)}</code></td><td>{item.objectTypes.length}</td><td>{item.relationTypes.length}</td><td>{item.active?'当前生效':'已发布'}</td></tr>)}</tbody></table></div>:<p className="moo-data-muted">语义内核还没有已发布的模型版本。请先在本体工作台发布模型。</p>}
   <p className="moo-data-muted">数据版本 {catalog.dataRevision} · 授权修订 {catalog.authorizationRevision}</p>
  </section>}
 </section>;
}
