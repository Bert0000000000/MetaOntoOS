import React,{useEffect,useRef,useState} from 'react';
import type {DataDataset,DataHttpSource,DataIntegrationService,DataSourceInspection,DataSourceList} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {DataSourceEditor} from './DataSourceEditor';
import {IntegrationRows,integrationError} from './DataIntegrationViews';
import {dataDate} from './DataAssetViews';

export function DataSourceManager({service,onOpenDataset}:{service:DataIntegrationService;onOpenDataset:(id:string)=>void}) {
  const {Button}=useWorkbenchUI();
  const [state,setState]=useState<{owner:DataIntegrationService;value?:DataSourceList;error?:string}|null>(null),[epoch,setEpoch]=useState(0);
  const [selected,setSelected]=useState<{owner:DataIntegrationService;id:string}|null>(null),[editor,setEditor]=useState<{owner:DataIntegrationService;source?:DataHttpSource}|null>(null);
  const [datasets,setDatasets]=useState<{owner:DataIntegrationService;items:DataDataset[];error?:string}|null>(null);
  const [inspection,setInspection]=useState<{owner:DataIntegrationService;sourceId:string;revision:number;value?:DataSourceInspection;error?:string;busy:boolean}|null>(null),request=useRef<AbortController|null>(null);
  const current=state?.owner===service?state:null,list=current?.value,source=selected?.owner===service?list?.items.find(s=>s.id===selected.id):undefined;
  const result=inspection?.owner===service&&inspection.sourceId===source?.id&&inspection.revision===source.revision?inspection:null;
  useEffect(()=>{
    const abort=new AbortController();setState({owner:service});
    void service.sources(abort.signal).then(value=>{if(!abort.signal.aborted)setState({owner:service,value});},reason=>{if(!abort.signal.aborted)setState({owner:service,error:integrationError(reason)});});
    void service.datasets(abort.signal).then(value=>{if(!abort.signal.aborted)setDatasets({owner:service,items:value.items});},reason=>{if(!abort.signal.aborted)setDatasets({owner:service,items:[],error:integrationError(reason)});});
    return()=>abort.abort();
  },[service,epoch]);
  useEffect(()=>()=>request.current?.abort(),[service,source?.id,source?.revision]);
  async function inspect() {
    if(!source||!list?.canManage||result?.busy)return;
    request.current?.abort();const abort=new AbortController();request.current=abort;setInspection({owner:service,sourceId:source.id,revision:source.revision,busy:true});
    try{const value=await service.inspectSource(source.id,{revision:source.revision},abort.signal);if(!abort.signal.aborted){setInspection({owner:service,sourceId:source.id,revision:source.revision,value,busy:false});setState({owner:service,value:{...list,items:list.items.map(s=>s.id===source.id?{...s,check:{revision:value.revision,credentialVersion:value.credentialVersion,checkedAt:value.checkedAt,fields:value.fields,sampleCount:value.sampleCount}}:s)}});}}
    catch(reason){if(!abort.signal.aborted)setInspection({owner:service,sourceId:source.id,revision:source.revision,error:integrationError(reason),busy:false});}
  }
  function saved(value:DataHttpSource){request.current?.abort();setEditor(null);setInspection(null);setSelected({owner:service,id:value.id});setEpoch(n=>n+1);}
  const related=datasets?.owner===service?datasets.items.filter(d=>d.sourceId===source?.id):[];
  return <section className="moo-data-workspace" data-metaontoos-scroll><header className="moo-data-heading"><div><h1>数据源</h1><p>登记只读 HTTP JSON 接口，核对连接与记录结构后建立数据集。</p></div><div className="moo-data-inline-actions"><Button variant="outline" onClick={()=>setEpoch(n=>n+1)}>刷新来源</Button><Button variant="primary" disabled={!list?.canManage} onClick={()=>setEditor({owner:service})}>新建 HTTP 来源</Button></div></header>
    {!current?.value&&!current?.error&&<p role="status">正在读取来源…</p>}{current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
    {list&&!list.canManage&&<p className="moo-data-scope">当前账号可以核对来源。新增、编辑和检查需要完整数据读写权限。</p>}
    {list?.canManage&&!list.allowedOrigins.length&&<p className="moo-data-scope">当前数据网络尚未批准任何 HTTP 目标。来源可以登记，外部检查与运行需先获准。</p>}
    {list&&<div className="moo-data-source-layout" data-detail-open={Boolean(source)}><aside className="moo-data-source-list"><h2>HTTP 来源</h2>{!list.items.length&&<p className="moo-data-muted">暂无已登记来源。</p>}<ul className="moo-data-evidence">{list.items.map(s=><li key={s.id}><Button variant="ghost" aria-current={source?.id===s.id?'true':undefined} onClick={()=>{request.current?.abort();setSelected({owner:service,id:s.id});setInspection(null);}}><strong>{s.name}</strong><small>{s.config.method} · {s.status==='active'?'启用':'已停用'} · 修订 {s.revision}</small><small>{s.check?'已检查':'待检查'}</small></Button></li>)}</ul></aside><article className="moo-data-source-detail">
      {!source?<div className="moo-data-empty"><h2>选择一个来源</h2><p>查看配置、检查结构与所属数据集。</p></div>:<><Button className="moo-data-source-back" variant="ghost" onClick={()=>setSelected(null)}>返回来源列表</Button><div className="moo-data-detail-heading"><div><h2>{source.name}</h2><p>{source.config.method} {source.config.url}</p></div><Button variant="outline" disabled={!list.canManage} onClick={()=>setEditor({owner:service,source})}>编辑来源</Button></div><p>{source.description||'尚未填写来源说明。'}</p><dl className="moo-data-facts"><div><dt>记录路径</dt><dd>{source.config.recordsPath||'响应根数组'}</dd></div><div><dt>源内记录键</dt><dd>{source.config.keyPath||'未指定'}</dd></div><div><dt>认证方式</dt><dd>{source.config.auth.kind==='none'?'无认证':source.config.auth.kind==='bearer'?'共享 Bearer 凭据':'共享 API Key 凭据'}</dd></div><div><dt>检查时间</dt><dd>{source.check?dataDate(source.check.checkedAt):'尚未检查'}</dd></div></dl><div className="moo-data-inline-actions"><Button variant="primary" disabled={!list.canManage||source.status!=='active'||result?.busy} onClick={()=>void inspect()}>{result?.busy?'正在检查…':'检查来源'}</Button></div><p className="moo-data-muted">检查仅返回有限样本和结构，不创建数据版本。配置或凭据变化后需重新检查。</p>
      {result?.error&&<p role="alert" className="moo-data-error">{result.error}</p>}{result?.value&&<><p role="status" className="moo-data-notice">检查成功 · 修订 {result.value.revision} · 样本 {result.value.sampleCount} 条</p><IntegrationRows columns={result.value.columns} rows={result.value.rows} caption="来源检查样本" empty="接口检查成功；配置请求范围内没有记录。可手动填写字段后建集。"/></>}
      <h3>所属数据集</h3>{datasets?.owner===service&&datasets.error?<div role="alert" className="moo-data-error"><p>所属数据集读取失败：{datasets.error}</p><Button size="sm" onClick={()=>setEpoch(n=>n+1)}>重试读取</Button></div>:related.length?<ul className="moo-data-evidence">{related.map(d=><li key={d.id}><Button variant="ghost" onClick={()=>onOpenDataset(d.id)}>{d.name} · {d.mode==='copy'?'同步副本':'按需读取'}</Button></li>)}</ul>:<p className="moo-data-muted">当前没有可见的所属数据集。</p>}</>}
    </article></div>}
    {editor?.owner===service&&list&&<DataSourceEditor key={editor.source?.id??'new'} service={service} source={editor.source} options={list} onSaved={saved} onClose={()=>setEditor(null)}/>}
  </section>;
}
