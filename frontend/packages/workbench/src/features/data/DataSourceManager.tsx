import React,{useEffect,useRef,useState} from 'react';
import type {DataDataset,DataHttpSource,DataIntegrationService,DataSourceInspection,DataSourceList} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {DataSourceEditor} from './DataSourceEditor';
import {IntegrationRows,integrationError} from './DataIntegrationViews';
import {dataDate} from './DataAssetViews';
import {DcTag} from './DataCenterUI';

function origin(url:string){try{return new URL(url).origin;}catch{return url;}}

export function DataSourceManager({service,onOpenDataset,onAddData}:{service:DataIntegrationService;onOpenDataset:(id:string)=>void;onAddData?:(mode:'file'|'http',sourceId?:string)=>void}) {
  const {Button}=useWorkbenchUI();
  const [state,setState]=useState<{owner:DataIntegrationService;value?:DataSourceList;error?:string}|null>(null),[epoch,setEpoch]=useState(0);
  const [editor,setEditor]=useState<{owner:DataIntegrationService;source?:DataHttpSource}|null>(null);
  const [datasets,setDatasets]=useState<{owner:DataIntegrationService;items:DataDataset[];error?:string}|null>(null);
  const [inspection,setInspection]=useState<{owner:DataIntegrationService;sourceId:string;revision:number;value?:DataSourceInspection;error?:string;busy:boolean}|null>(null),request=useRef<AbortController|null>(null);
  const current=state?.owner===service?state:null,list=current?.value;
  const result=inspection?.owner===service?inspection:null;
  useEffect(()=>{
    const abort=new AbortController();setState({owner:service});
    void service.sources(abort.signal).then(value=>{if(!abort.signal.aborted)setState({owner:service,value});},reason=>{if(!abort.signal.aborted)setState({owner:service,error:integrationError(reason)});});
    void service.datasets(abort.signal).then(value=>{if(!abort.signal.aborted)setDatasets({owner:service,items:value.items});},reason=>{if(!abort.signal.aborted)setDatasets({owner:service,items:[],error:integrationError(reason)});});
    return()=>abort.abort();
  },[service,epoch]);
  useEffect(()=>()=>request.current?.abort(),[service]);
  async function inspect(source:DataHttpSource) {
    if(!list?.canManage||result?.busy)return;
    request.current?.abort();const abort=new AbortController();request.current=abort;setInspection({owner:service,sourceId:source.id,revision:source.revision,busy:true});
    try{const value=await service.inspectSource(source.id,{revision:source.revision},abort.signal);if(!abort.signal.aborted){setInspection({owner:service,sourceId:source.id,revision:source.revision,value,busy:false});setState({owner:service,value:{...list,items:list.items.map(s=>s.id===source.id?{...s,check:{revision:value.revision,credentialVersion:value.credentialVersion,checkedAt:value.checkedAt,fields:value.fields,sampleCount:value.sampleCount}}:s)}});}}
    catch(reason){if(!abort.signal.aborted)setInspection({owner:service,sourceId:source.id,revision:source.revision,error:integrationError(reason),busy:false});}
  }
  function saved(value:DataHttpSource){request.current?.abort();setEditor(null);setInspection(null);setEpoch(n=>n+1);}
  const related=(sourceId:string)=>datasets?.owner===service?datasets.items.filter(d=>d.sourceId===sourceId):[];
  return <section className="moo-data-workspace" data-metaontoos-scroll><header className="moo-dc-page-head"><div><p className="moo-dc-eyebrow">数据中心 / 数据接入</p><h1>数据接入</h1><p className="moo-dc-description">登记业务连接与读取范围；获取新版本在对应数据中进行，问题驱动的重新获取在待处理里。</p></div><div className="moo-dc-page-actions">{onAddData&&<Button disabled={!list?.canManage} onClick={()=>onAddData('file')}>上传文件</Button>}<Button variant="primary" disabled={!list?.canManage} onClick={()=>setEditor({owner:service})}>添加业务连接</Button><Button variant="outline" onClick={()=>setEpoch(n=>n+1)}>刷新</Button></div></header>
    {!current?.value&&!current?.error&&<p role="status">正在读取连接…</p>}{current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
    {list&&!list.canManage&&<div className="moo-dc-notice is-info"><div className="moo-dc-notice-body">当前账号可以查看连接；新增、编辑和检查需要完整数据读写权限。</div></div>}
    {list?.canManage&&!list.allowedOrigins.length&&<div className="moo-dc-notice is-info"><div className="moo-dc-notice-body">当前数据网络尚未批准任何 HTTP 目标。连接可以登记，外部检查与读取需先获准。</div></div>}
    {list&&<div className="moo-dc-connection-grid">
      <article className="moo-dc-connection">
        <div className="moo-dc-connection-top"><span className="moo-dc-connection-kind">文件</span><DcTag tone="good">可使用</DcTag></div>
        <h2>文件上传</h2><p>保存上传的表格与业务资料，导入后可按工作表形成可查看的数据。</p>
        <dl><dt>可读取范围</dt><dd>上传者可管理的数据</dd><dt>关联数据</dt><dd>在数据目录查看</dd></dl>
        <footer>{onAddData?<Button onClick={()=>onAddData('file')}>上传文件</Button>:<span className="moo-data-muted">当前页面未提供添加入口。</span>}</footer>
      </article>
      {list.items.map(source=>{const rows=related(source.id);return <article className="moo-dc-connection" key={source.id}>
        <div className="moo-dc-connection-top"><span className="moo-dc-connection-kind is-http">接口</span><DcTag tone={source.status==='active'?'good':'neutral'}>{source.status==='active'?'可使用':'已停用'}</DcTag></div>
        <h2>{source.name}</h2><p>{source.description||'尚未填写连接说明。'}</p>
        <dl><dt>读取范围</dt><dd>{origin(source.config.url)} · {source.config.method}</dd><dt>关联数据</dt><dd>{dataCountLabel(rows.length,datasets)}</dd><dt>最近检查</dt><dd>{source.check?dataDate(source.check.checkedAt):'尚未检查'}</dd></dl>
        {rows.length>0&&<ul className="moo-dc-connection-links">{rows.map(d=><li key={d.id}><Button size="sm" variant="ghost" onClick={()=>onOpenDataset(d.id)}>{d.name} · {d.mode==='copy'?'同步副本':'按需读取'}</Button></li>)}</ul>}
        {datasets?.owner===service&&datasets.error&&<p role="alert" className="moo-data-error">所属数据集读取失败：{datasets.error} <Button size="sm" onClick={()=>setEpoch(n=>n+1)}>重试读取</Button></p>}
        <footer><Button disabled={!list.canManage||source.status!=='active'} onClick={()=>onAddData?onAddData('http',source.id):undefined}>从此连接添加数据</Button><Button variant="outline" disabled={!list.canManage||source.status!=='active'||result?.sourceId===source.id&&result.busy} onClick={()=>void inspect(source)}>{result?.sourceId===source.id&&result.busy?'正在检查…':'检查连接'}</Button><Button variant="ghost" disabled={!list.canManage} onClick={()=>setEditor({owner:service,source})}>配置</Button></footer>
      </article>;})}
    </div>}
    {!list?.items.length&&list&&<p className="moo-data-muted">还没有登记 HTTP 连接；也可以直接上传文件。</p>}
    {result&&(result.error||result.value)&&<section className="moo-dc-panel moo-dc-inspection"><h2>连接检查结果</h2>
      {result.error&&<p role="alert" className="moo-data-error">{result.error}</p>}
      {result.value&&<><p role="status" className="moo-data-notice">检查成功 · 修订 {result.value.revision} · 样本 {result.value.sampleCount} 条</p><IntegrationRows columns={result.value.columns} rows={result.value.rows} caption="连接检查样本" empty="接口检查成功；配置请求范围内没有记录。"/><p className="moo-data-muted">检查仅返回有限样本和结构，不创建数据版本。配置或凭据变化后需重新检查。</p></>}
    </section>}
    {editor?.owner===service&&list&&<DataSourceEditor key={editor.source?.id??'new'} service={service} source={editor.source} options={list} onSaved={saved} onClose={()=>setEditor(null)}/>}
  </section>;
}

function dataCountLabel(count:number,datasets:{owner:DataIntegrationService;items:DataDataset[];error?:string}|null){
  if(!datasets)return '正在读取…';
  if(datasets.error)return '读取失败';
  return count?`${count} 份`:'暂无';
}
