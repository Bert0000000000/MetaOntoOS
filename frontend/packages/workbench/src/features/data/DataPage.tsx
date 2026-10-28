import React, {useEffect, useId, useRef, useState} from 'react';
import type {DataAssetDetail, DataAssetKind, DataAssetStatus, DataCatalog, DataCatalogQuery, DataPagination, DataRowPage, DataService} from '../../contracts/data.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {DataAssetEditor} from './DataAssetEditor';
import {DataRegistrationPanel} from './DataRegistrationPanel';
import type {RecognitionService} from '../../contracts/recognition.ts';
import type {OntologyService} from '../../contracts/ontology.ts';
import {DataOverview, DataProvenanceView, DataRowsView, DataSchemaView, dataKind, dataNumber, dataStatus} from './DataAssetViews';

type Tab = 'overview' | 'schema' | 'rows' | 'provenance';
type LoadState<T> = {owner: DataService; key: string; loading: boolean; value?: T; error?: unknown};
const tabs: {id: Tab; name: string}[] = [{id:'overview',name:'概览'}, {id:'schema',name:'结构'}, {id:'rows',name:'数据'}, {id:'provenance',name:'来源与消费者'}];
function errorMessage(reason: unknown): string {
  const failure = reason as {status?: number; code?: string};
  if (failure?.status === 401) return '登录状态已失效，请重新登录后读取。';
  if (failure?.status === 403) return '当前账号没有读取该数据的权限。';
  if (failure?.code === 'ASSET_DISABLED') return '该资产已停用，当前不能读取记录。请刷新配置后核对状态。';
  return reason instanceof Error ? reason.message : '数据服务暂不可用，请重试。';
}

export function DataPage({service,openAssetId,onOpenIntegration,recognition,ontology,recoveryKey,view,onViewChange}: {service: DataService;openAssetId?:string;onOpenIntegration?:(datasetId:string)=>void;recognition?:RecognitionService;ontology?:OntologyService;recoveryKey?:string;view?:{query:DataCatalogQuery;search:string};onViewChange?:(view:{query:DataCatalogQuery;search:string})=>void}) {
  const {Button, Input} = useWorkbenchUI(), id = useId(), heading = useRef<HTMLHeadingElement>(null);
  const [query, setQuery] = useState<DataCatalogQuery>(view?.query ?? {page:1,pageSize:25}), [search, setSearch] = useState(view?.search ?? '');
  const [catalogEpoch, setCatalogEpoch] = useState(0), [detailEpoch, setDetailEpoch] = useState(0), [rowsEpoch, setRowsEpoch] = useState(0);
  const [catalogState, setCatalogState] = useState<LoadState<DataCatalog> | null>(null), [detailState, setDetailState] = useState<LoadState<DataAssetDetail> | null>(null), [rowsState, setRowsState] = useState<LoadState<DataRowPage> | null>(null);
  const [selection, setSelection] = useState<{owner: DataService; id: string} | null>(null), [tab, setTab] = useState<Tab>('overview');
  const [rowPage, setRowPage] = useState(1), [rowSize, setRowSize] = useState(50), [editing, setEditing] = useState(false), [notice, setNotice] = useState('');
  const [registrationOpen,setRegistrationOpen]=useState(false);
  const selectedId = selection?.owner === service ? selection.id : null;
  const catalogKey = JSON.stringify(query) + ':' + catalogEpoch, detailKey = selectedId + ':' + detailEpoch;
  const currentCatalog = catalogState?.owner === service && catalogState.key === catalogKey ? catalogState : null;
  const currentDetail = detailState?.owner === service && detailState.key === detailKey ? detailState : null;
  const catalog = currentCatalog?.value, detail = currentDetail?.value;
  const catalogLoading = !currentCatalog || currentCatalog.loading, detailLoading = Boolean(selectedId && (!currentDetail || currentDetail.loading));
  const integrationReady=!detail?.integration||(detail.integration.mode==='copy'?Boolean(detail.integration.currentRunId):Boolean(detail.integration.lastQueryRunId));
  const rowsAllowed = tab === 'rows' && detail?.asset.status === 'active' && integrationReady;
  const rowsKey = selectedId + ':' + rowPage + ':' + rowSize + ':' + detail?.asset.revision + ':' + rowsEpoch;
  const currentRows = rowsState?.owner === service && rowsState.key === rowsKey ? rowsState : null;
  const rowsLoading = rowsAllowed && (!currentRows || currentRows.loading), rows = currentRows?.value;
  const reportView = useRef(onViewChange), focusedAsset = useRef<string | null>(null);
  reportView.current = onViewChange;
  useEffect(() => { reportView.current?.({query, search}); }, [query, search]);
  useEffect(() => {
    if (!selectedId) { focusedAsset.current = null; return; }
    if (!detail || focusedAsset.current === selectedId) return;
    focusedAsset.current = selectedId; const node = heading.current;
    if (node && typeof node.focus === 'function') node.focus();
  }, [selectedId, detail]);

  useEffect(() => { setEditing(false); setNotice(''); setTab('overview'); setRowPage(1); }, [service]);
  useEffect(()=>{if(openAssetId){setSelection({owner:service,id:openAssetId});setTab('overview');setRowPage(1);}},[service,openAssetId]);
  useEffect(() => {
    const abort = new AbortController(); let current = true;
    setCatalogState({owner:service,key:catalogKey,loading:true});
    void service.list(query, abort.signal).then(value => {
      if (current && !abort.signal.aborted) setCatalogState({owner:service,key:catalogKey,loading:false,value});
    }, error => { if (current && !abort.signal.aborted) setCatalogState({owner:service,key:catalogKey,loading:false,error}); });
    return () => { current = false; abort.abort(); };
  }, [service, catalogKey]);
  useEffect(() => {
    const pages = catalog?.pagination.totalPages;
    if (!pages || pages < 1 || (query.page ?? 1) <= pages) return;
    setQuery(current => ({...current,page:pages}));
  }, [catalog, query.page]);
  useEffect(() => {
    if (!selectedId) return;
    const abort = new AbortController(); let current = true;
    setDetailState({owner:service,key:detailKey,loading:true});
    void service.get(selectedId, abort.signal).then(value => {
      if (current && !abort.signal.aborted) setDetailState({owner:service,key:detailKey,loading:false,value});
    }, error => { if (current && !abort.signal.aborted) setDetailState({owner:service,key:detailKey,loading:false,error}); });
    return () => { current = false; abort.abort(); };
  }, [service, selectedId, detailKey]);
  useEffect(() => {
    if (!rowsAllowed || !selectedId) return;
    const abort = new AbortController(); let current = true;
    setRowsState({owner:service,key:rowsKey,loading:true});
    void service.rows(selectedId, {page:rowPage,pageSize:rowSize}, abort.signal).then(value => {
      if (current && !abort.signal.aborted) setRowsState({owner:service,key:rowsKey,loading:false,value});
    }, error => { if (current && !abort.signal.aborted) setRowsState({owner:service,key:rowsKey,loading:false,error}); });
    return () => { current = false; abort.abort(); };
  }, [service, selectedId, rowsAllowed, rowsKey]);

  function select(assetId: string) { setSelection({owner:service,id:assetId}); setTab('overview'); setRowPage(1); setEditing(false); setNotice(''); }
  function directory(next: DataCatalogQuery) { setSelection(null); setEditing(false); setNotice(''); setQuery(next); }
  function saved(value: DataAssetDetail) {
    setDetailState({owner:service,key:detailKey,loading:false,value}); setEditing(false); setNotice('资产配置已保存，并已从服务端确认。');
    setCatalogEpoch(current => current + 1); setRowPage(1);
  }
  function pager(pagination: DataPagination | undefined, page: number, change: (page: number) => void, label: '目录' | '数据', loading: boolean) {
    if (!pagination) return null;
    return <nav className="moo-data-pager" aria-label={label + '分页'}><span>第 {dataNumber(page)} / {dataNumber(pagination.totalPages)} 页 · {dataNumber(pagination.total)} {label === '目录' ? '项' : '条'}</span><div>
      {label === '数据' && <Button size="sm" variant="ghost" aria-label="数据首页" disabled={loading || page <= 1} onClick={() => change(1)}>首页</Button>}
      <Button size="sm" variant="outline" aria-label={label + '上一页'} disabled={loading || page <= 1} onClick={() => change(page - 1)}>上一页</Button>
      <Button size="sm" variant="outline" aria-label={label + '下一页'} disabled={loading || page >= pagination.totalPages} onClick={() => change(page + 1)}>下一页</Button>
      {label === '数据' && <Button size="sm" variant="ghost" aria-label="数据末页" disabled={loading || page >= pagination.totalPages} onClick={() => change(pagination.totalPages)}>末页</Button>}
    </div></nav>;
  }
  function changeTab(next: Tab) { setTab(next); }
  return <section className="moo-data-root" data-testid="data-frontend" data-metaontoos-main="DATA"><div className="moo-data-page" data-metaontoos-scroll>
    <header className="moo-data-heading"><div><p>数据中心 / 数据资产</p><h1>数据资产</h1><p>浏览文件与接口数据集的结构、记录和来源，维护资产的使用状态。</p></div><div>{recognition&&ontology&&<Button onClick={()=>setRegistrationOpen(true)}>上传与登记</Button>}<Button disabled={catalogLoading} onClick={() => { setSelection(null); setEditing(false); setNotice(''); setCatalogEpoch(value => value + 1); }}>刷新目录</Button></div></header>
    {registrationOpen&&recognition&&ontology&&<DataRegistrationPanel service={service} recognition={recognition} ontology={ontology} recoveryKey={recoveryKey} onClose={()=>setRegistrationOpen(false)} onSaved={()=>{setCatalogEpoch(value=>value+1);setDetailEpoch(value=>value+1);setNotice('来源登记已保存并读回确认。');}}/>}
    {catalog && <><dl className="moo-data-summary" aria-label="已保存数据摘要"><div><dt>来源数据集</dt><dd>{dataNumber(catalog.summary.datasets)}</dd></div><div><dt>数据资产</dt><dd>{dataNumber(catalog.summary.assets)}</dd></div><div><dt>已保存数据行</dt><dd>{dataNumber(catalog.summary.storedRows)}</dd></div></dl><p className="moo-data-muted">摘要统计表格中已保存的数据行；文本段落数量在资料资产内查看。</p></>}
    {notice && <p role="status" className="moo-data-notice">{notice}</p>}
    <div className="moo-data-layout" data-detail-open={Boolean(selectedId)}>
      <aside className="moo-data-catalog" aria-label="数据资产目录">
        <div className="moo-data-catalog-title"><h2>资产目录</h2><span>{catalog ? `${dataNumber(catalog.pagination.total)} 项` : '已保存资产'}</span></div>
        <form className="moo-data-search" aria-label="搜索数据资产" onSubmit={event => { event.preventDefault(); directory({...query,page:1,search:search.trim()}); }}><Input name="asset-search" aria-label="搜索资产" placeholder="搜索资产、来源文件或工作表" maxLength={200} value={search} onChange={event => setSearch(event.target.value)}/><Button type="submit" size="sm" variant="outline">搜索</Button></form>
        <div className="moo-data-filters"><label>类型<NativeSelect name="asset-kind" value={query.kind ?? ''} onChange={event => directory({...query,page:1,kind:event.target.value ? event.target.value as DataAssetKind : undefined})}><option value="">全部类型</option><option value="table">表格</option><option value="document">文本资料</option></NativeSelect></label><label>状态<NativeSelect name="asset-status" value={query.status ?? ''} onChange={event => directory({...query,page:1,status:event.target.value ? event.target.value as DataAssetStatus : undefined})}><option value="">全部状态</option><option value="active">启用</option><option value="disabled">停用</option></NativeSelect></label></div>
        {catalogLoading && <p className="moo-data-loading" role="status">正在读取资产目录…</p>}
        {Boolean(currentCatalog?.error) && <div className="moo-data-error" role="alert"><p>{errorMessage(currentCatalog?.error)}</p><Button size="sm" onClick={() => setCatalogEpoch(value => value + 1)}>重试目录</Button></div>}
        {catalog && !catalog.items.length && <div className="moo-data-empty"><h3>{query.search || query.kind || query.status ? '没有匹配的数据资产' : '暂无数据资产'}</h3><p>{query.search || query.kind || query.status ? '调整搜索或筛选条件后重新读取。' : '通过新建数据集、本体上传或对话附件保存的数据会进入目录。'}</p></div>}
        {catalog && <ul className="moo-data-assets">{catalog.items.map(asset => <li key={asset.id}><Button type="button" variant="ghost" aria-label={'查看资产：' + asset.name} aria-current={selectedId === asset.id ? 'true' : undefined} onClick={() => select(asset.id)}><div className="moo-data-asset-line"><strong>{asset.name}</strong><span className={'moo-data-badge' + (asset.status === 'disabled' ? ' is-disabled' : '')}>{dataStatus(asset.status)}</span></div><small>{asset.sourceName}</small><small>{dataKind(asset.kind)}{asset.kind === 'table' ? ' · ' + (asset.sheet || '未命名工作表') : ''} · 已保存 {dataNumber(asset.rowCount)} {asset.kind === 'table' ? '行' : '段'}</small>{asset.scope === 'saved-sample' && <span className="moo-data-sample-badge">抽样内容</span>}</Button></li>)}</ul>}
        {pager(catalog?.pagination, query.page ?? 1, page => directory({...query,page}), '目录', catalogLoading)}
        <label className="moo-data-page-size">每页资产<NativeSelect name="catalog-page-size" value={query.pageSize ?? 25} onChange={event => directory({...query,page:1,pageSize:Number(event.target.value)})}>{[10,25,50].map(size => <option key={size} value={size}>{size} 项</option>)}</NativeSelect></label>
      </aside>
      <main className="moo-data-detail" data-metaontoos-input-bounds aria-busy={detailLoading}>
        {selectedId && <Button className="moo-data-back" variant="ghost" size="sm" onClick={() => { setSelection(null); setEditing(false); }}>返回资产目录</Button>}
        {!selectedId && <div className="moo-data-empty moo-data-welcome"><h2>选择一个数据资产</h2><p>从目录查看工作表或文本资料，核对已保存记录与使用来源。</p></div>}
        {detailLoading && <p className="moo-data-loading" role="status">正在读取资产信息…</p>}
        {Boolean(currentDetail?.error) && <div role="alert" className="moo-data-error"><p>{errorMessage(currentDetail?.error)}</p><Button onClick={() => setDetailEpoch(value => value + 1)}>重试资产信息</Button></div>}
        {detail && <article className="moo-data-detail-content"><header className="moo-data-detail-heading"><div><div className="moo-data-eyebrow">{dataKind(detail.asset.kind)} · {dataStatus(detail.asset.status)}</div><h2 ref={heading} tabIndex={-1}>{detail.asset.name}</h2><p>{detail.asset.sourceName}{detail.asset.kind === 'table' && detail.asset.sheet ? ' / ' + detail.asset.sheet : ''}</p></div><Button variant="outline" disabled={!detail.canEdit} onClick={() => setEditing(true)}>编辑配置</Button></header>
          {!detail.canEdit && <p className="moo-data-muted moo-data-access-note">当前账号可浏览此资产，配置修改需要完整写入权限。</p>}
          {detail.integration&&<div className="moo-data-integration-entry"><p className="moo-data-muted">{detail.integration.mode==='copy'?'HTTP 同步副本':'HTTP 按需读取 · 查询快照'} · {detail.integration.sourceName}</p>{onOpenIntegration&&<Button variant="outline" size="sm" onClick={()=>onOpenIntegration(detail.integration!.datasetId)}>获取与运行</Button>}</div>}
          <div className="moo-data-tabs" role="tablist" aria-label="资产详情">{tabs.map(item => <Button type="button" variant="ghost" role="tab" key={item.id} id={id + '-tab-' + item.id} aria-selected={tab === item.id} aria-controls={id + '-panel'} tabIndex={tab === item.id ? 0 : -1} onClick={() => changeTab(item.id)} onKeyDown={event => {
            const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
            if (!offset && event.key !== 'Home' && event.key !== 'End') return;
            event.preventDefault(); const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (tabs.findIndex(item => item.id === tab) + offset + tabs.length) % tabs.length;
            setTab(tabs[index].id); const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]'); buttons?.[index]?.focus();
          }}>{item.name}</Button>)}</div>
          <div id={id + '-panel'} role="tabpanel" aria-labelledby={id + '-tab-' + tab} className={'moo-data-panel moo-data-panel-' + tab}>
            {tab === 'overview' && <DataOverview detail={detail}/>}{tab === 'schema' && <DataSchemaView detail={detail}/>}{tab === 'provenance' && <DataProvenanceView detail={detail}/>}
            {tab === 'rows' && (detail.asset.status === 'disabled' ? <div className="moo-data-empty"><h3>资产已停用</h3><p>当前不能读取记录。有配置权限的成员可在“编辑配置”中重新启用。</p></div> : !integrationReady ? <div className="moo-data-empty"><h3>{detail.integration?.mode==='live'?'尚未查询':'尚未同步'}</h3><p>从“获取与运行”显式读取来源后显示成功版本，浏览本页不会自动请求源系统。</p></div> : <div className="moo-data-rows-panel">
              <div className="moo-data-record-toolbar"><p>按页读取已保存的{detail.asset.kind === 'table' ? '数据行' : '段落'}。</p><label>每页记录<NativeSelect name="rows-page-size" value={rowSize} onChange={event => { setRowSize(Number(event.target.value)); setRowPage(1); }}>{[1,5,10,20,50,100].map(size => <option key={size} value={size}>{size} 条</option>)}</NativeSelect></label></div>
              {detail.hiddenColumnCount > 0 && <p className="moo-data-muted">{dataNumber(detail.hiddenColumnCount)} 个字段按当前权限隐藏。</p>}
              {rowsLoading && <p role="status" className="moo-data-loading">正在读取第 {dataNumber(rowPage)} 页记录…</p>}
              {Boolean(currentRows?.error) && <div role="alert" className="moo-data-error"><p>{errorMessage(currentRows?.error)}</p><Button onClick={() => setRowsEpoch(value => value + 1)}>重试本页</Button></div>}
              {rows && <DataRowsView asset={detail.asset} page={rows}/>}{pager(rows?.pagination, rowPage, setRowPage, '数据', Boolean(rowsLoading))}
            </div>)}
          </div>
        </article>}
      </main>
    </div>
    {editing && detail && <DataAssetEditor key={detail.asset.id} service={service} detail={detail} onSaved={saved} onClose={() => setEditing(false)}/>}
  </div></section>;
}
