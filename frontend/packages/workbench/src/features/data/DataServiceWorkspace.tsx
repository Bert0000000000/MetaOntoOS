import React,{useEffect,useState} from 'react';
import type {SemanticCatalog,SemanticDataService,SemanticStatus} from '../../contracts/semantic-data.ts';
import type {DataService,DataServiceCallList} from '../../contracts/data.ts';
import type {DataIntegrationService} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {DcPageHead} from './DataCenterUI';
import {DataServiceCatalogPanel} from './DataServiceCatalogPanel';
import {declaresWorkspaceActive,isWorkspaceActive,workspaceActiveModel} from '../../services/semantic-model-selection.ts';

const stateNames:Record<string,string>={ready:'可用',unavailable:'不可用',unconfigured:'未配置'};
const shortDigest=(digest:string)=>digest.length>12?digest.slice(0,12)+'…':digest;

/** Data service catalogue plus the read-only semantic engine status, models and call evidence. */
export function DataServiceWorkspace({service,dataService,integration}:{service?:SemanticDataService;dataService?:DataService;integration?:DataIntegrationService}){
 const {Button}=useWorkbenchUI();
 const [state,setState]=useState<{service?:SemanticDataService;epoch:number;loading:boolean;status?:SemanticStatus;catalog?:SemanticCatalog;error?:string}>({service,epoch:0,loading:Boolean(service)});
 const [calls,setCalls]=useState<{dataService?:DataService;value?:DataServiceCallList;error?:string}|null>(null);
 const epoch=state.epoch;
 useEffect(()=>{
  if(!service){setState({service,epoch,loading:false,error:'语义服务未接入当前工作区。'});return;}
  const abort=new AbortController();let active=true;setState({service,epoch,loading:true});
  void(async()=>{try{const status=await service.status(abort.signal);if(!active)return;if(status.state!=='ready'){setState({service,epoch,loading:false,status,error:status.state==='unconfigured'?'语义内核尚未配置，数据服务读取不可用。':'语义内核当前不可用，请检查连接。'});return;}const catalog=await service.catalog(abort.signal);if(active)setState({service,epoch,loading:false,status,catalog});}catch(error){if(active&&(error as {name?:string})?.name!=='AbortError')setState({service,epoch,loading:false,error:error instanceof Error?error.message:'数据服务读取失败。'});}})();
  return()=>{active=false;abort.abort();};
 },[service,epoch]);
 useEffect(()=>{
  if(!dataService||typeof dataService.serviceCalls!=='function')return;const abort=new AbortController();
  void dataService.serviceCalls({limit:20},abort.signal).then(value=>{if(!abort.signal.aborted)setCalls({dataService,value});},error=>{if(!abort.signal.aborted)setCalls({dataService,error:error instanceof Error?error.message:'调用证据读取失败。'});});
  return()=>abort.abort();
 },[dataService,epoch]);
 const current=state.service===service?state:null,status=current?.status,catalog=current?.catalog;
 const markerDeclared=catalog?declaresWorkspaceActive(catalog.models):false,activeModel=catalog?workspaceActiveModel(catalog.models):undefined;
 return <section className="moo-data-workspace" data-metaontoos-scroll>
  <DcPageHead eyebrow="数据中心 / 数据服务" title="数据服务" description="发布只读数据服务契约、注册与批准消费方、按配额调用并保留调用证据；语义服务状态与对外契约边界仍在此只读展示。" actions={<Button variant="outline" onClick={()=>setState(value=>({...value,epoch:value.epoch+1}))}>刷新状态</Button>}/>
  {dataService&&typeof dataService.dataServices==='function'&&<DataServiceCatalogPanel service={dataService} integration={integration} semantic={service}/>}
  {current?.loading&&<p role="status">正在读取语义服务状态…</p>}
  {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
  <div className="moo-dc-cards">
   <article className="moo-dc-card"><h3>引擎状态</h3><p>{status?`${status.engine} · ${stateNames[status.state]??status.state}`:'未读取'}</p><small>状态来自语义内核的只读健康检查。</small></article>
   <article className="moo-dc-card"><h3>契约版本 1</h3><p><code>X-MetaOntoOS-Api-Version: 1</code></p><small>外部一律经宿主转发；分页 ≤ 50，命令 ≤ 256 KB，每调用方 120 次/分钟；超限分别返回 413 / 429。</small></article>
  </div>
  {dataService&&calls?.dataService===dataService&&<section className="moo-dc-panel"><div className="moo-object-section-heading"><h2>调用证据 <span>{calls.value?.items.length??0}</span></h2></div><p className="moo-data-muted">语义与内核调用的路由模板、状态与时延；不保存查询串、请求体或凭据。</p>{calls.error&&<p role="alert" className="moo-data-error">{calls.error}</p>}{calls.value&&(calls.value.items.length?<ul className="moo-dc-run-list">{calls.value.items.map(item=><li key={item.id}><span className="moo-dc-run-title"><strong>{item.surface==='semantic'?'语义服务':'本体内核'} · {item.method} {item.path}</strong><small>{item.principalId}{item.operationId?` · ${item.operationId}`:''}</small></span><span className="moo-dc-run-meta">{item.status} · {item.durationMs} ms</span><time>{new Date(item.at).toLocaleString('zh-CN')}</time></li>)}</ul>:<p role="status">还没有调用证据。</p>)}</section>}
  {catalog&&<section className="moo-dc-service-models"><div className="moo-object-section-heading"><h2>已发布本体版本 <span>{catalog.models.length}</span></h2></div>
   {activeModel?<p className="moo-data-muted" role="status">当前工作区生效本体版本：{activeModel.model.modelId} · {activeModel.model.version}</p>:catalog.models.length>0&&<p className="moo-data-muted" role="status">当前工作区尚无生效的已发布本体版本。</p>}
   {catalog.models.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>模型</th><th>版本</th><th>摘要</th><th>对象类型</th><th>关系类型</th><th>状态</th></tr></thead><tbody>{catalog.models.map(item=><tr key={`${item.model.modelId}@${item.model.version}`}><td>{item.model.modelId}</td><td>{item.model.version}</td><td><code>{shortDigest(item.model.digest)}</code></td><td>{item.objectTypes.length}</td><td>{item.relationTypes.length}</td><td>{isWorkspaceActive(item,markerDeclared)?'当前生效':'已发布'}</td></tr>)}</tbody></table></div>:<p className="moo-data-muted">语义内核还没有已发布的本体版本。请先在本体工作台发布模型。</p>}
   <p className="moo-data-muted">数据版本 {catalog.dataRevision} · 授权修订 {catalog.authorizationRevision}</p>
  </section>}
 </section>;
}
