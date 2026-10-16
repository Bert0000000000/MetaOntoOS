import React,{useEffect,useState} from 'react';
import type {NativeModelCatalog as Catalog,NativeModelCatalogService} from '../../contracts/native-model-catalog.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';

export function NativeModelCatalogView({catalog,loading,error,onRefresh}:{catalog:Catalog|null;loading:boolean;error:string;onRefresh:()=>void}){
 const {Button}=useWorkbenchUI();
 return <div className="moo-ai-detail" data-testid="native-model-catalog">
  <div className="moo-ai-detail-heading"><h2>当前账号的原生模型目录</h2><Button disabled={loading} onClick={onRefresh}>刷新目录</Button></div>
  <p>请打开 dsh 原生设置菜单 → Models，配置模型、Provider 与密钥，然后刷新此目录。</p>
  <p>目录来自当前账号的 dsh 配置；实际执行需要该账号的有效凭据。</p>
  <p>数字员工尚未开放，后续将使用此目录中的 Provider / 模型引用。</p>
  {loading&&<p role="status">正在读取原生模型目录…</p>}
  {error&&<p role="alert" className="moo-ai-error">{error}</p>}
  {!loading&&!error&&catalog&&!catalog.groups.length&&<p>暂无可路由模型，请在原生设置中检查配置后刷新。</p>}
  {!loading&&!error&&catalog?.groups.map(group=><article key={group.id}><h3>{group.name}</h3><p>Provider：{group.id}</p><dl>{group.models.map(model=><React.Fragment key={model.id}><dt>{model.name}{catalog.default?.provider===group.id&&catalog.default.model===model.id?' · 默认模型':''}</dt><dd>模型引用：{model.id}</dd></React.Fragment>)}</dl></article>)}
 </div>;
}

export function NativeModelCatalog({service}:{service:NativeModelCatalogService}){
 const [attempt,setAttempt]=useState(0),[state,setState]=useState<{owner:NativeModelCatalogService;catalog:Catalog|null;loading:boolean;error:string}>({owner:service,catalog:null,loading:true,error:''});
 useEffect(()=>{
  const abort=new AbortController();setState({owner:service,catalog:null,loading:true,error:''});
  void service.load(abort.signal).then(catalog=>{if(!abort.signal.aborted)setState({owner:service,catalog,loading:false,error:''});},()=>{if(!abort.signal.aborted)setState({owner:service,catalog:null,loading:false,error:'原生模型目录读取失败，请刷新重试。'});});
  return ()=>abort.abort();
 },[service,attempt]);
 const current=state.owner===service?state:{catalog:null,loading:true,error:''};
 return <NativeModelCatalogView {...current} onRefresh={()=>setAttempt(value=>value+1)}/>;
}
