import React,{useEffect,useRef,useState} from 'react';
import type {DataConnectorCapability,DataDataset,DataHttpSource,DataIntegrationService,DataPostgresCheck,DataPostgresSource,DataPostgresSourceList,DataPostgresTable,DataSourceInspection,DataSourceList} from '../../contracts/data-integration.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {DataSourceEditor} from './DataSourceEditor';
import {DataSourceOperations} from './DataSourceOperations';
import {DataPostgresSourceEditor} from './DataPostgresSourceEditor';
import {DataPostgresDatasetCreator} from './DataPostgresDatasetCreator';
import {DataConnectorCapabilities} from './DataConnectorCapabilities';
import {IntegrationRows,integrationError} from './DataIntegrationViews';
import {dataDate} from './DataAssetViews';
import {DcTag} from './DataCenterUI';

function origin(url:string){try{return new URL(url).origin;}catch{return url;}}
type PostgresResult={revision:number;credentialVersion:number|null;checkedAt:string;serverVersion:string;readOnly:boolean;canRead:boolean;tables:DataPostgresTable[];capabilities:DataConnectorCapability};
function checkFrom(value:PostgresResult):DataPostgresCheck {
  return {revision:value.revision,credentialVersion:value.credentialVersion,checkedAt:value.checkedAt,fields:[],sampleCount:0,connector:'postgresql',serverVersion:value.serverVersion,readOnly:value.readOnly,canRead:value.canRead,tables:value.tables,capabilities:value.capabilities};
}

export function DataSourceManager({service,onOpenDataset,onAddData}:{service:DataIntegrationService;onOpenDataset:(id:string)=>void;onAddData?:(mode:'file'|'http',sourceId?:string)=>void}) {
  const {Button,Modal}=useWorkbenchUI();
  const [state,setState]=useState<{owner:DataIntegrationService;value?:DataSourceList;error?:string}|null>(null),[epoch,setEpoch]=useState(0);
  const [pgState,setPgState]=useState<{owner:DataIntegrationService;value?:DataPostgresSourceList;error?:string}|null>(null);
  const [editor,setEditor]=useState<{owner:DataIntegrationService;kind:'http';source?:DataHttpSource}|{owner:DataIntegrationService;kind:'postgresql';source?:DataPostgresSource}|null>(null);
  const [chooser,setChooser]=useState(false);
  const [datasets,setDatasets]=useState<{owner:DataIntegrationService;items:DataDataset[];error?:string}|null>(null);
  const [inspection,setInspection]=useState<{owner:DataIntegrationService;sourceId:string;revision:number;value?:DataSourceInspection;error?:string;busy:boolean}|null>(null),request=useRef<AbortController|null>(null);
  const [pgAction,setPgAction]=useState<{owner:DataIntegrationService;sourceId:string;mode:'check'|'discover';value?:PostgresResult;error?:string;busy:boolean}|null>(null);
  const [pgDataset,setPgDataset]=useState<{owner:DataIntegrationService;source:DataPostgresSource}|null>(null);
  const [operationSource,setOperationSource]=useState<{owner:DataIntegrationService;source:DataHttpSource}|null>(null);
  const pgAvailable=typeof service.postgresSources==='function';
  const current=state?.owner===service?state:null,list=current?.value;
  const pgCurrent=pgState?.owner===service?pgState:null,pgList=pgCurrent?.value;
  const result=inspection?.owner===service?inspection:null;
  const action=pgAction?.owner===service?pgAction:null;
  const manageable=Boolean(list?.canManage||pgList?.canManage);
  useEffect(()=>{
    const abort=new AbortController();setState({owner:service});
    void service.sources(abort.signal).then(value=>{if(!abort.signal.aborted)setState({owner:service,value});},reason=>{if(!abort.signal.aborted)setState({owner:service,error:integrationError(reason)});});
    void service.datasets(abort.signal).then(value=>{if(!abort.signal.aborted)setDatasets({owner:service,items:value.items});},reason=>{if(!abort.signal.aborted)setDatasets({owner:service,items:[],error:integrationError(reason)});});
    if(typeof service.postgresSources==='function'){setPgState({owner:service});void service.postgresSources(abort.signal).then(value=>{if(!abort.signal.aborted)setPgState({owner:service,value});},reason=>{if(!abort.signal.aborted)setPgState({owner:service,error:integrationError(reason)});});}else setPgState({owner:service});
    return()=>abort.abort();
  },[service,epoch]);
  useEffect(()=>()=>request.current?.abort(),[service]);
  async function inspect(source:DataHttpSource) {
    if(!list?.canManage||result?.busy)return;
    request.current?.abort();const abort=new AbortController();request.current=abort;setInspection({owner:service,sourceId:source.id,revision:source.revision,busy:true});
    try{const value=await service.inspectSource(source.id,{revision:source.revision},abort.signal);if(!abort.signal.aborted){setInspection({owner:service,sourceId:source.id,revision:source.revision,value,busy:false});setState({owner:service,value:{...list,items:list.items.map(s=>s.id===source.id?{...s,check:{revision:value.revision,credentialVersion:value.credentialVersion,checkedAt:value.checkedAt,fields:value.fields,sampleCount:value.sampleCount}}:s)}});}}
    catch(reason){if(!abort.signal.aborted)setInspection({owner:service,sourceId:source.id,revision:source.revision,error:integrationError(reason),busy:false});}
  }
  async function inspectPostgres(source:DataPostgresSource,mode:'check'|'discover') {
    if(!pgList?.canManage||action?.busy)return;
    if(mode==='check'&&typeof service.checkPostgresSource!=='function'||mode==='discover'&&typeof service.discoverPostgresSource!=='function'){setPgAction({owner:service,sourceId:source.id,mode,busy:false,error:'当前工作台未接入数据库连接器。'});return;}
    request.current?.abort();const abort=new AbortController();request.current=abort;setPgAction({owner:service,sourceId:source.id,mode,busy:true});
    try{
      const value=mode==='check'?await service.checkPostgresSource!(source.id,{revision:source.revision},abort.signal):await service.discoverPostgresSource!(source.id,{revision:source.revision},abort.signal);
      if(abort.signal.aborted)return;
      const confirmed:PostgresResult={revision:value.revision,credentialVersion:value.credentialVersion,checkedAt:value.checkedAt,serverVersion:value.serverVersion??'',readOnly:value.readOnly??false,canRead:value.canRead??false,tables:value.tables??[],capabilities:value.capabilities??source.capabilities};
      const check=checkFrom(confirmed);setPgAction({owner:service,sourceId:source.id,mode,value:confirmed,busy:false});setPgState(v=>v?.owner===service&&v.value?{...v,value:{...v.value,items:v.value.items.map(item=>item.id===source.id?{...item,check}:item)}}:v);
    }
    catch(reason){if(!abort.signal.aborted)setPgAction({owner:service,sourceId:source.id,mode,busy:false,error:integrationError(reason)});}
  }
  function saved(value:DataHttpSource|DataPostgresSource){request.current?.abort();setEditor(null);setOperationSource(null);setInspection(null);setEpoch(n=>n+1);}
  const related=(sourceId:string)=>datasets?.owner===service?datasets.items.filter(d=>d.sourceId===sourceId):[];
  const sourceResult=action?.value;
  return <section className="moo-data-workspace" data-metaontoos-scroll><header className="moo-dc-page-head"><div><p className="moo-dc-eyebrow">数据中心 / 数据接入</p><h1>数据接入</h1><p className="moo-dc-description">登记业务连接与读取范围；获取新版本在对应数据中进行，问题驱动的重新获取在待处理里。</p></div><div className="moo-dc-page-actions">{onAddData&&<Button disabled={!list?.canManage} onClick={()=>onAddData('file')}>上传文件</Button>}<Button variant="primary" disabled={!manageable} onClick={()=>setChooser(true)}>添加业务连接</Button><Button variant="outline" onClick={()=>setEpoch(n=>n+1)}>刷新</Button></div></header>
    {!current?.value&&!current?.error&&<p role="status">正在读取连接…</p>}{current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
    {pgAvailable&&!pgCurrent?.value&&!pgCurrent?.error&&<p role="status">正在读取数据库连接…</p>}{pgCurrent?.error&&<p role="alert" className="moo-data-error">数据库来源读取失败：{pgCurrent.error} <Button size="sm" onClick={()=>setEpoch(n=>n+1)}>重试读取</Button></p>}
    {(list||pgList)&&!manageable&&<div className="moo-dc-notice is-info"><div className="moo-dc-notice-body">当前账号可以查看连接；新增、编辑和检查需要完整数据读写权限。</div></div>}
    {list?.canManage&&!list.allowedOrigins.length&&<div className="moo-dc-notice is-info"><div className="moo-dc-notice-body">当前数据网络尚未批准任何 HTTP 目标。连接可以登记，外部检查与读取需先获准。</div></div>}
    {pgList?.canManage&&!pgList.allowedTargets.length&&<div className="moo-dc-notice is-info"><div className="moo-dc-notice-body">当前数据网络尚未批准任何数据库目标。连接可以登记，连接检查与读取需先获准。</div></div>}
    {pgList?.canManage&&!!pgList.allowedTargets.length&&<p className="moo-data-muted">已批准的数据库目标：{pgList.allowedTargets.map(target=>`${target.host}:${target.port}`).join('、')}</p>}
    {(list||pgList)&&<div className="moo-dc-connection-grid">
      <article className="moo-dc-connection">
        <div className="moo-dc-connection-top"><span className="moo-dc-connection-kind">文件</span><DcTag tone="good">可使用</DcTag></div>
        <h2>文件上传</h2><p>保存上传的表格与业务资料，导入后可按工作表形成可查看的数据。</p>
        <dl><dt>可读取范围</dt><dd>上传者可管理的数据</dd><dt>关联数据</dt><dd>在数据目录查看</dd></dl>
        <footer>{onAddData?<Button onClick={()=>onAddData('file')}>上传文件</Button>:<span className="moo-data-muted">当前页面未提供添加入口。</span>}</footer>
      </article>
      {list?.items.map(source=>{const rows=related(source.id);return <article className="moo-dc-connection" key={source.id}>
        <div className="moo-dc-connection-top"><span className="moo-dc-connection-kind is-http">接口</span><DcTag tone={source.status==='active'?'good':'neutral'}>{source.status==='active'?'可使用':'已停用'}</DcTag></div>
        <h2>{source.name}</h2><p>{source.description||'尚未填写连接说明。'}</p>
        <dl><dt>读取范围</dt><dd>{origin(source.config.url)} · {source.config.method}</dd><dt>关联数据</dt><dd>{dataCountLabel(rows.length,datasets)}</dd><dt>最近检查</dt><dd>{source.check?dataDate(source.check.checkedAt):'尚未检查'}</dd></dl>
        {rows.length>0&&<ul className="moo-dc-connection-links">{rows.map(d=><li key={d.id}><Button size="sm" variant="ghost" onClick={()=>onOpenDataset(d.id)}>{d.name} · {d.mode==='copy'?'同步副本':'按需读取'}</Button></li>)}</ul>}
        {datasets?.owner===service&&datasets.error&&<p role="alert" className="moo-data-error">所属数据集读取失败：{datasets.error} <Button size="sm" onClick={()=>setEpoch(n=>n+1)}>重试读取</Button></p>}
        <footer><Button disabled={!list.canManage||source.status!=='active'} onClick={()=>onAddData?onAddData('http',source.id):undefined}>从此连接添加数据</Button><Button variant="outline" disabled={!list.canManage||source.status!=='active'||result?.sourceId===source.id&&result.busy} onClick={()=>void inspect(source)}>{result?.sourceId===source.id&&result.busy?'正在检查…':'检查连接'}</Button><Button variant="ghost" onClick={()=>setOperationSource({owner:service,source})}>源操作{source.operationSummary?.operations?`（${source.operationSummary.operations}）`:''}</Button><Button variant="ghost" disabled={!list.canManage} onClick={()=>setEditor({owner:service,kind:'http',source})}>配置</Button></footer>
      </article>;})}
      {pgList?.items.map(source=>{const tables=source.check?.tables??[],firstKeyed=tables.findIndex(table=>table.primaryKey.length>0),busyHere=action?.sourceId===source.id&&action.busy;return <article className="moo-dc-connection" key={source.id}>
        <div className="moo-dc-connection-top"><span className="moo-dc-connection-kind">数据库</span><DcTag tone={source.status==='active'?'good':'neutral'}>{source.status==='active'?'可使用':'已停用'}</DcTag></div>
        <h2>{source.name}</h2><p>{source.description||'尚未填写连接说明。'}</p>
        <dl><dt>读取范围</dt><dd>{source.config.host}:{source.config.port} · {source.config.database}/{source.config.schema}</dd><dt>关联数据</dt><dd>在数据目录查看</dd><dt>最近检查</dt><dd>{source.check?dataDate(source.check.checkedAt):'尚未检查'}</dd></dl>
        <DataConnectorCapabilities capability={source.capabilities} title="数据库能力"/>
        {source.check&&<div className="moo-dc-pg-tables"><h3>已发现结构（{tables.length} 张表）</h3>
          {source.check.readOnly&&source.check.canRead?<p role="status" className="moo-data-notice">检查成功 · {source.check.serverVersion} · 只读会话 · 可读取</p>:<p role="alert" className="moo-data-error">检查结果未满足只读读取条件：{source.check.readOnly?'':'会话不是只读；'}{source.check.canRead?'':'用户没有读取权限。'}</p>}
          <ul>{tables.map(table=><li key={table.schema+'.'+table.name}><div><strong>{table.schema}.{table.name}</strong><small>{table.columns.length} 列 · 主键 {table.primaryKey.join(', ')||'无'}</small></div>{table.primaryKey.length?<Button size="sm" variant="ghost" disabled={!pgList.canManage||source.status!=='active'} onClick={()=>setPgDataset({owner:service,source})}>创建数据集</Button>:<DcTag tone="warning">无主键，不能建集</DcTag>}</li>)}</ul>
        </div>}
        {action?.sourceId===source.id&&action.error&&<p role="alert" className="moo-data-error">{action.error}</p>}
        <footer><Button disabled={!pgList.canManage||source.status!=='active'||firstKeyed<0} onClick={()=>setPgDataset({owner:service,source})}>创建数据集</Button><Button variant="outline" disabled={!pgList.canManage||source.status!=='active'||busyHere} onClick={()=>void inspectPostgres(source,'check')}>{busyHere&&action.mode==='check'?'正在检查…':'检查连接'}</Button><Button variant="outline" disabled={!pgList.canManage||source.status!=='active'||busyHere} onClick={()=>void inspectPostgres(source,'discover')}>{busyHere&&action.mode==='discover'?'正在发现…':'发现结构'}</Button><Button variant="ghost" disabled={!pgList.canManage} onClick={()=>setEditor({owner:service,kind:'postgresql',source})}>配置</Button></footer>
      </article>;})}
    </div>}
    {!list?.items.length&&!pgList?.items.length&&(list||pgList)&&<p className="moo-data-muted">还没有登记业务连接；也可以直接上传文件。</p>}
    {result&&(result.error||result.value)&&<section className="moo-dc-panel moo-dc-inspection"><h2>连接检查结果</h2>
      {result.error&&<p role="alert" className="moo-data-error">{result.error}</p>}
      {result.value&&<><p role="status" className="moo-data-notice">检查成功 · 修订 {result.value.revision} · 样本 {result.value.sampleCount} 条</p><IntegrationRows columns={result.value.columns} rows={result.value.rows} caption="连接检查样本" empty="接口检查成功；配置请求范围内没有记录。"/><p className="moo-data-muted">检查仅返回有限样本和结构，不创建数据版本。配置或凭据变化后需重新检查。</p></>}
    </section>}
    {action&&(action.error||sourceResult)&&<section className="moo-dc-panel moo-dc-inspection"><h2>{action.mode==='check'?'数据库连接检查结果':'数据库结构发现结果'}</h2>
      {action.error&&<p role="alert" className="moo-data-error">{action.error}</p>}
      {sourceResult&&<><p role="status" className="moo-data-notice">{action.mode==='check'?'检查成功':'结构发现成功'} · 修订 {sourceResult.revision} · {sourceResult.serverVersion} · 只读 {sourceResult.readOnly?'是':'否'} · 可读 {sourceResult.canRead?'是':'否'} · {sourceResult.tables.length} 张表</p>
        <DataConnectorCapabilities capability={sourceResult.capabilities} title="服务端声明的数据库能力"/>
        {sourceResult.tables.length?<div className="moo-data-table-scroll" tabIndex={0} aria-label="数据库结构，可横向滚动"><table className="moo-data-table"><caption>已发现的表、列、类型与主键</caption><thead><tr><th>表</th><th>列与类型</th><th>主键</th></tr></thead><tbody>{sourceResult.tables.map(table=><tr key={table.schema+'.'+table.name}><td><strong>{table.schema}.{table.name}</strong></td><td>{table.columns.map(column=>`${column.name} ${column.dataType}${column.nullable?'?':''}`).join('、')}</td><td>{table.primaryKey.length?table.primaryKey.join(', '):'无主键（不能建集）'}</td></tr>)}</tbody></table></div>:<p className="moo-data-muted">此模式内没有可读取的表。请核对数据库用户权限与模式范围。</p>}
        <p className="moo-data-muted">结构发现只读取元数据与有限验证查询，不读取业务记录；配置或凭据变化后需重新检查。</p></>}
    </section>}
    {chooser&&<Modal open title="添加业务连接" closeLabel="关闭来源类型选择" description="选择要登记的业务连接类型；能力由服务端的连接器声明决定。" onClose={()=>setChooser(false)}>
      <div className="moo-dc-source-choice">
        <Button variant="outline" onClick={()=>{setChooser(false);setEditor({owner:service,kind:'http'});}}><span><strong>HTTP JSON 接口</strong><small>只读 JSON 接口，认证引用共享凭据</small></span></Button>
        {pgAvailable&&<Button variant="outline" onClick={()=>{setChooser(false);setEditor({owner:service,kind:'postgresql'});}}><span><strong>PostgreSQL 数据库</strong><small>只读表结构发现与有界分页读取</small></span></Button>}
      </div>
      {!pgAvailable&&<p className="moo-data-muted">当前工作台未接入数据库连接器；只能登记 HTTP JSON 接口。</p>}
    </Modal>}
    {editor?.owner===service&&editor.kind==='http'&&list&&<DataSourceEditor key={editor.source?.id??'new'} service={service} source={editor.source} options={list} onSaved={saved} onClose={()=>setEditor(null)}/>}
    {editor?.owner===service&&editor.kind==='postgresql'&&pgList&&<DataPostgresSourceEditor key={editor.source?.id??'new-pg'} service={service} source={editor.source} options={pgList} onSaved={saved} onClose={()=>setEditor(null)}/>}
    {pgDataset?.owner===service&&<DataPostgresDatasetCreator service={service} source={pgDataset.source} canManage={Boolean(pgList?.canManage)} onCreated={value=>{setPgDataset(null);onOpenDataset(value.dataset.id);}} onClose={()=>setPgDataset(null)}/>}
    {operationSource?.owner===service&&<DataSourceOperations service={service} source={operationSource.source} canManage={Boolean(list?.canManage)} onClose={()=>setOperationSource(null)} onChanged={()=>setEpoch(n=>n+1)}/>}
  </section>;
}

function dataCountLabel(count:number,datasets:{owner:DataIntegrationService;items:DataDataset[];error?:string}|null){
  if(!datasets)return '正在读取…';
  if(datasets.error)return '读取失败';
  return count?`${count} 份`:'暂无';
}
