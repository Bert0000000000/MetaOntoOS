import React, {useEffect, useId, useRef, useState} from 'react';
import type {AssetVersion, DataAsset, DataAssetDetail, DataAssetKind, DataAssetStatus, DataCatalog, DataCatalogQuery, DataRowPage, DataService} from '../../contracts/data.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {DataAssetEditor} from './DataAssetEditor';
import {DataRegistrationPanel} from './DataRegistrationPanel';
import type {RecognitionService} from '../../contracts/recognition.ts';
import type {DataMappingService,MappingCoverage,MappingRun} from '../../contracts/data-mapping.ts';
import type {DataDatasetDetail,DataIntegrationService} from '../../contracts/data-integration.ts';
import type {RegistrationContextService} from '../../contracts/registration-context.ts';
import {DataOverview, DataProvenanceView, DataRowsView, DataSchemaView, dataDate, dataKind, dataNumber, dataStatus} from './DataAssetViews';
import {DataImpactPanel} from './DataImpactPanel';
import {DataQueryPanel} from './DataQueryPanel';
import {DataColumnarPanel} from './DataColumnarPanel';
import {DcTag} from './DataCenterUI';

type Tab = 'data' | 'business' | 'issues' | 'history' | 'source';
type LoadState<T> = {owner: DataService; key: string; loading: boolean; value?: T; error?: unknown};
const runStatusText=(value:string)=>({pending:'等待中',running:'进行中',succeeded:'已完成',failed:'未完成',cancelled:'已取消',interrupted:'已中断'} as Record<string,string>)[value]??value;
const tabs: {id: Tab; name: string}[] = [{id:'data',name:'数据内容'}, {id:'business',name:'业务关联'}, {id:'issues',name:'检查问题'}, {id:'history',name:'更新记录'}, {id:'source',name:'来源与使用'}];
function errorMessage(reason: unknown): string {
  const failure = reason as {status?: number; code?: string};
  if (failure?.status === 401) return '登录状态已失效，请重新登录后读取。';
  if (failure?.status === 403) return '当前账号没有读取该数据的权限。';
  if (failure?.code === 'ASSET_DISABLED') return '该资产已停用，当前不能读取记录。请刷新配置后核对状态。';
  return reason instanceof Error ? reason.message : '数据服务暂不可用，请重试。';
}

export function DataPage({service,openAssetId,onOpenIntegration,onOpenMapping,onOpenIssues,onOpenObjects,onNewVersion,mapping,integration,recognition,registrationContext,recoveryKey,readOnly=false,view,onViewChange}: {service: DataService;openAssetId?:string;onOpenIntegration?:(datasetId:string)=>void;onOpenMapping?:(assetId?:string)=>void;onOpenIssues?:()=>void;onOpenObjects?:()=>void;onNewVersion?:(assetId:string)=>void;mapping?:DataMappingService;integration?:DataIntegrationService;recognition?:RecognitionService;registrationContext?:RegistrationContextService;recoveryKey?:string;readOnly?:boolean;view?:{query:DataCatalogQuery;search:string};onViewChange?:(view:{query:DataCatalogQuery;search:string})=>void}) {
  const {Button, Input, Modal} = useWorkbenchUI(), id = useId(), heading = useRef<HTMLHeadingElement>(null);
  const [query, setQuery] = useState<DataCatalogQuery>(view?.query ?? {page:1,pageSize:25}), [search, setSearch] = useState(view?.search ?? '');
  const [catalogEpoch, setCatalogEpoch] = useState(0), [detailEpoch, setDetailEpoch] = useState(0), [rowsEpoch, setRowsEpoch] = useState(0);
  const [catalogState, setCatalogState] = useState<LoadState<DataCatalog> | null>(null), [detailState, setDetailState] = useState<LoadState<DataAssetDetail> | null>(null), [rowsState, setRowsState] = useState<LoadState<DataRowPage> | null>(null);
  const [selection, setSelection] = useState<{owner: DataService; id: string} | null>(null), [tab, setTab] = useState<Tab>('data');
  const [rowPage, setRowPage] = useState(1), [rowSize, setRowSize] = useState(50), [editing, setEditing] = useState(false), [notice, setNotice] = useState('');
  const [rowSearch,setRowSearch]=useState(''),[rowSearchDraft,setRowSearchDraft]=useState('');
  const rowSearchTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  useEffect(()=>()=>{if(rowSearchTimer.current)clearTimeout(rowSearchTimer.current);},[]);
  function changeRowSearch(value:string){setRowSearchDraft(value);if(rowSearchTimer.current)clearTimeout(rowSearchTimer.current);rowSearchTimer.current=setTimeout(()=>{setRowSearch(value.trim());setRowPage(1);},300);}
  const [registrationOpen,setRegistrationOpen]=useState(false),[record,setRecord]=useState<{row:number;values:string[]}|null>(null);
  const [versions,setVersions]=useState<{owner:DataService;key:string;loading:boolean;items?:AssetVersion[];error?:string}|null>(null);
  const [history,setHistory]=useState<{owner:DataService;integration:DataIntegrationService;datasetId:string;loading:boolean;value?:DataDatasetDetail;error?:string}|null>(null);
  const [coverageState,setCoverageState]=useState<{owner:DataService;mapping:DataMappingService;key:string;status:'loading'|'ready'|'error';items?:MappingCoverage[];error?:unknown}|null>(null);
  const [coverageEpoch,setCoverageEpoch]=useState(0);
  const [runsEpoch,setRunsEpoch]=useState(0), [runsState,setRunsState]=useState<{owner:DataService;mapping:DataMappingService;key:string;loading:boolean;items?:MappingRun[];error?:string}|null>(null);
  const selectedId = selection?.owner === service ? selection.id : null;
  const catalogKey = JSON.stringify(query) + ':' + catalogEpoch, detailKey = selectedId + ':' + detailEpoch;
  const currentCatalog = catalogState?.owner === service && catalogState.key === catalogKey ? catalogState : null;
  const currentDetail = detailState?.owner === service && detailState.key === detailKey ? detailState : null;
  const catalog = currentCatalog?.value, detail = currentDetail?.value;
  const coverageKey = catalog?.items.map(asset => asset.id).join(',') ?? '';
  const currentCoverage = coverageState?.owner === service && coverageState.mapping === mapping && coverageState.key === coverageKey ? coverageState : null;
  const coverageItems = currentCoverage?.items ?? [];
  // A failed or in-flight coverage read must never look like "this asset has no
  // mapping": #92 D3 reported the 503 as a silent "—" in every row.
  const coverageStatus = !mapping || !catalog?.items.length ? 'unavailable' as const : currentCoverage?.status ?? 'loading' as const;
  const catalogLoading = !currentCatalog || currentCatalog.loading, detailLoading = Boolean(selectedId && (!currentDetail || currentDetail.loading));
  const integrationReady=!detail?.integration||(detail.integration.mode==='copy'?Boolean(detail.integration.currentRunId):Boolean(detail.integration.lastQueryRunId));
  const runsKey = selectedId + ':' + (detail?.integration?.datasetId ?? 'asset');
  const rowsAllowed = tab === 'data' && detail?.asset.status === 'active' && integrationReady;
  const rowsKey = selectedId + ':' + rowPage + ':' + rowSize + ':' + rowSearch + ':' + detail?.asset.revision + ':' + rowsEpoch;
  const currentRows = rowsState?.owner === service && rowsState.key === rowsKey ? rowsState : null;
  const rowsLoading = rowsAllowed && (!currentRows || currentRows.loading), rows = currentRows?.value;
  const currentRuns = runsState?.owner === service && runsState.mapping === mapping && runsState.key === runsKey ? runsState : null;
  const versionItems = versions?.owner === service && versions.key === selectedId ? versions.items ?? [] : [];
  const datasetDetail = history?.owner === service && history.integration === integration && history.datasetId === detail?.integration?.datasetId ? history : null;
  const sourceKind = datasetDetail?.value?.source?.connector?.type;
  const datasetRunHeading = sourceKind === 'postgresql' ? '数据库数据集运行' : 'HTTP 数据集运行';
  const mappingRuns = currentRuns?.items ?? [], latestCommit = mappingRuns.find(run => run.status === 'committed'), openIssues = mappingRuns.reduce((total, run) => total + run.summary.issueCount, 0);
  const reportView = useRef(onViewChange), focusedAsset = useRef<string | null>(null);
  reportView.current = onViewChange;
  useEffect(() => { reportView.current?.({query, search}); }, [query, search]);
  useEffect(() => {
    if (!selectedId) { focusedAsset.current = null; return; }
    if (!detail || focusedAsset.current === selectedId) return;
    focusedAsset.current = selectedId; const node = heading.current;
    if (node && typeof node.focus === 'function') node.focus();
  }, [selectedId, detail]);

  useEffect(() => { setEditing(false); setNotice(''); setTab('data'); setRowPage(1); }, [service]);
  useEffect(()=>{if(openAssetId){setSelection({owner:service,id:openAssetId});setTab('data');setRowPage(1);}},[service,openAssetId]);
  useEffect(() => {
    const abort = new AbortController(); let current = true;
    setCatalogState({owner:service,key:catalogKey,loading:true});
    void service.list(query, abort.signal).then(value => {
      if (current && !abort.signal.aborted) setCatalogState({owner:service,key:catalogKey,loading:false,value});
    }, error => { if (current && !abort.signal.aborted) setCatalogState({owner:service,key:catalogKey,loading:false,error}); });
    return () => { current = false; abort.abort(); };
  }, [service, catalogKey]);
  useEffect(() => {
    if (!mapping || typeof mapping.coverage !== 'function' || !catalog?.items.length) return;
    const ids = catalog.items.map(asset => asset.id), key = ids.join(','), abort = new AbortController();
    setCoverageState({owner:service,mapping,key,status:'loading'});
    void mapping.coverage(ids, abort.signal).then(value => {
      if (!abort.signal.aborted) setCoverageState({owner:service,mapping,key,status:'ready',items:value.items});
    }, error => {
      if (!abort.signal.aborted) setCoverageState({owner:service,mapping,key,status:'error',error});
    });
    return () => abort.abort();
  }, [mapping, service, catalog, coverageEpoch]);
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
    if (!mapping || !selectedId || !detail) return;
    const abort = new AbortController(), filter = detail.integration ? {datasetId: detail.integration.datasetId} : {assetId: detail.asset.id};
    setRunsState({owner:service,mapping,key:runsKey,loading:true});
    void mapping.runs({page:1,pageSize:20,...filter}, abort.signal).then(value => {
      if (!abort.signal.aborted) setRunsState({owner:service,mapping,key:runsKey,loading:false,items:value.items});
    }, error => { if (!abort.signal.aborted) setRunsState({owner:service,mapping,key:runsKey,loading:false,error:errorMessage(error)}); });
    return () => abort.abort();
  }, [mapping, service, selectedId, detail?.asset.revision, detail?.integration?.datasetId, runsKey, runsEpoch]);
  useEffect(() => {
    if (!selectedId || detail?.integration || typeof service.versions !== 'function') return;
    const abort = new AbortController(), key = selectedId;
    setVersions({owner:service,key,loading:true});
    void service.versions(selectedId, abort.signal).then(value => {
      if (!abort.signal.aborted) setVersions({owner:service,key,loading:false,items:value.items});
    }, error => { if (!abort.signal.aborted) setVersions({owner:service,key,loading:false,error:errorMessage(error)}); });
    return () => abort.abort();
  }, [service, selectedId, detail?.integration]);
  useEffect(() => {
    if (!integration || !detail?.integration) return;
    const datasetId = detail.integration.datasetId, abort = new AbortController();
    setHistory({owner:service,integration,datasetId,loading:true});
    void integration.getDataset(datasetId, abort.signal).then(value => {
      if (!abort.signal.aborted) setHistory({owner:service,integration,datasetId,loading:false,value});
    }, error => { if (!abort.signal.aborted) setHistory({owner:service,integration,datasetId,loading:false,error:errorMessage(error)}); });
    return () => abort.abort();
  }, [integration, service, detail?.integration?.datasetId]);
  useEffect(() => {
    if (!rowsAllowed || !selectedId) return;
    const abort = new AbortController(); let current = true;
    setRowsState({owner:service,key:rowsKey,loading:true});
    void service.rows(selectedId, {page:rowPage,pageSize:rowSize,...(rowSearch?{search:rowSearch}:{})}, abort.signal).then(value => {
      if (current && !abort.signal.aborted) setRowsState({owner:service,key:rowsKey,loading:false,value});
    }, error => { if (current && !abort.signal.aborted) setRowsState({owner:service,key:rowsKey,loading:false,error}); });
    return () => { current = false; abort.abort(); };
  }, [service, selectedId, rowsAllowed, rowsKey]);

  function select(assetId: string) { setRecord(null);setSelection({owner:service,id:assetId}); setTab('data'); setRowPage(1); setRowSearch(''); setRowSearchDraft(''); setEditing(false); setNotice(''); }
  function directory(next: DataCatalogQuery) { setRecord(null);setSelection(null); setEditing(false); setNotice(''); setQuery(next); }
  function saved(value: DataAssetDetail) {
    setDetailState({owner:service,key:detailKey,loading:false,value}); setEditing(false); setNotice('资产配置已保存，并已从服务端确认。');
    setCatalogEpoch(current => current + 1); setRowPage(1);
  }
  async function toggleFavorite(asset: DataAsset) {
    try { await service.favorite(asset.id, !asset.favorite); setNotice(asset.favorite ? `已取消收藏「${asset.name}」。` : `已收藏「${asset.name}」。`); setCatalogEpoch(value => value + 1); }
    catch (reason) { setNotice(errorMessage(reason)); }
  }
  function changeTab(next: Tab) { setTab(next); }
  function pager(pagination: {total:number;totalPages:number}|undefined, page: number, change: (page: number) => void, label: '目录' | '数据', loading: boolean) {
    if (!pagination) return null;
    return <nav className="moo-dc-pager" aria-label={label + '分页'}><span>第 {dataNumber(page)} / {dataNumber(pagination.totalPages)} 页 · 共 {dataNumber(pagination.total)} {label === '目录' ? '份' : '条'}</span><div>
      {label === '数据' && <Button size="sm" variant="ghost" aria-label="数据首页" disabled={loading || page <= 1} onClick={() => change(1)}>首页</Button>}
      <Button size="sm" variant="outline" aria-label={label + '上一页'} disabled={loading || page <= 1} onClick={() => change(page - 1)}>上一页</Button>
      <Button size="sm" variant="outline" aria-label={label + '下一页'} disabled={loading || page >= pagination.totalPages} onClick={() => change(page + 1)}>下一页</Button>
      {label === '数据' && <Button size="sm" variant="ghost" aria-label="数据末页" disabled={loading || page >= pagination.totalPages} onClick={() => change(pagination.totalPages)}>末页</Button>}
    </div></nav>;
  }
  const catalogPage = query.page ?? 1, catalogSize = query.pageSize ?? 25;
  return <section className="moo-data-root" data-testid="data-frontend"><div className="moo-data-page" data-metaontoos-scroll>
    {selectedId ? <header className="moo-dc-page-head"><div><Button className="moo-dc-back" size="sm" variant="ghost" onClick={() => { setSelection(null); setEditing(false); }}>返回数据目录</Button><p className="moo-dc-eyebrow">数据中心 / 数据目录</p><h1 ref={heading} tabIndex={-1}>{detail?.asset.name ?? '数据详情'}</h1>{detail?.asset.description && <p className="moo-dc-description">{detail.asset.description}</p>}</div><div className="moo-dc-page-actions">{detail&&!detail.integration&&onNewVersion&&<Button variant="outline" disabled={!detail.canEdit} onClick={()=>onNewVersion(detail.asset.id)}>保存新版本</Button>}{detail&&<Button variant="outline" disabled={!detail.canEdit} onClick={() => setEditing(true)}>编辑配置</Button>}{detail?.integration&&onOpenIntegration&&<Button variant="primary" onClick={()=>onOpenIntegration(detail.integration!.datasetId)}>获取与运行</Button>}</div></header>
      : <header className="moo-dc-page-head"><div><p className="moo-dc-eyebrow">数据中心 / 数据目录</p><h1>数据目录</h1><p className="moo-dc-description">找到业务需要的数据，了解内容、使用情况和接下来要做的事。</p></div><div className="moo-dc-page-actions">{!readOnly&&recognition&&registrationContext&&<Button onClick={()=>setRegistrationOpen(true)}>上传与登记</Button>}<Button disabled={catalogLoading} onClick={() => { setSelection(null); setEditing(false); setNotice(''); setCatalogEpoch(value => value + 1); }}>刷新目录</Button></div></header>}
    {registrationOpen&&recognition&&registrationContext&&<DataRegistrationPanel service={service} recognition={recognition} context={registrationContext} recoveryKey={recoveryKey} onClose={()=>setRegistrationOpen(false)} onSaved={()=>{setCatalogEpoch(value=>value+1);setDetailEpoch(value=>value+1);setNotice('来源登记已保存并读回确认。');}}/>}
    {notice && <p role="status" className="moo-data-notice">{notice}</p>}
    {!selectedId && <>
      {catalog && <div className="moo-dc-overview" aria-label="数据目录概览"><span><strong>{dataNumber(catalog.summary.assets)}</strong> 份可访问的数据</span><span><strong>{dataNumber(catalog.summary.datasets)}</strong> 个来源数据集</span><span><strong>{dataNumber(catalog.summary.storedRows)}</strong> 条已保存记录</span>{onOpenIssues&&<button className="moo-dc-overview-link" onClick={onOpenIssues}>查看待处理</button>}</div>}
      <section className="moo-dc-panel moo-dc-catalog">
        <div className="moo-dc-seg moo-dc-view-tabs" role="group" aria-label="数据目录视图">{[{id:'all',label:'全部数据',patch:{}},{id:'recent',label:'最近使用',patch:{recent:true}},{id:'mine',label:'我负责的',patch:{mine:true}},{id:'favorite',label:'已收藏',patch:{favorite:true}}].map(item=>{const active=item.id==='all'?!query.recent&&!query.mine&&!query.favorite:item.id==='recent'?Boolean(query.recent):item.id==='mine'?Boolean(query.mine):Boolean(query.favorite);return <Button key={item.id} size="sm" variant={active?'primary':'ghost'} aria-pressed={active} onClick={()=>directory({page:1,pageSize:catalogSize,search:query.search,kind:query.kind,status:query.status,category:query.category,history:query.history,...item.patch})}>{item.label}</Button>;})}</div>
        <div className="moo-dc-tools">
          <form className="moo-data-search" aria-label="搜索数据资产" onSubmit={event => { event.preventDefault(); directory({...query,page:1,search:search.trim()}); }}><Input name="asset-search" aria-label="搜索资产" placeholder="搜索名称、用途或来源" maxLength={200} value={search} onChange={event => setSearch(event.target.value)}/><Button type="submit" size="sm" variant="outline">搜索</Button></form>
          <div className="moo-dc-filters">
            <label>类型<NativeSelect name="asset-kind" value={query.kind ?? ''} onChange={event => directory({...query,page:1,kind:event.target.value ? event.target.value as DataAssetKind : undefined})}><option value="">全部类型</option><option value="table">表格数据</option><option value="document">文档资料</option></NativeSelect></label>
            <label>状态<NativeSelect name="asset-status" value={query.status ?? ''} onChange={event => directory({...query,page:1,status:event.target.value ? event.target.value as DataAssetStatus : undefined})}><option value="">全部状态</option><option value="active">启用</option><option value="disabled">停用</option></NativeSelect></label><label>分组<NativeSelect name="asset-category" value={query.category ?? ''} onChange={event => directory({...query,page:1,category:event.target.value || undefined})}><option value="">全部分组</option>{(catalog?.categories ?? []).map(value => <option key={value} value={value}>{value}</option>)}</NativeSelect></label><label>版本<NativeSelect name="asset-history" value={query.history ?? 'current'} onChange={event => directory({...query,page:1,history:event.target.value as 'current'|'all'})}><option value="current">仅当前版本</option><option value="all">含历史版本</option></NativeSelect></label>
          </div>
        </div>
        {catalogLoading && <p className="moo-data-loading" role="status">正在读取数据目录…</p>}
        {coverageStatus==='loading'&&<p className="moo-data-loading" role="status">正在读取各数据的业务关联状态…</p>}
        {coverageStatus==='error'&&<div className="moo-data-error" role="alert" data-testid="data-catalog-coverage-error"><p>业务关联状态读取失败：{errorMessage(currentCoverage?.error)}。「业务关联」列暂时显示为“状态未知”，不代表这些数据没有关联；可重试读取，或打开数据详情核对。</p><Button size="sm" onClick={()=>setCoverageEpoch(value=>value+1)}>重试读取业务关联</Button></div>}
        {Boolean(currentCatalog?.error) && <div className="moo-data-error" role="alert"><p>{errorMessage(currentCatalog?.error)}</p><Button size="sm" onClick={() => setCatalogEpoch(value => value + 1)}>重试读取</Button></div>}
        {catalog && !catalog.items.length && <div className="moo-dc-empty"><h3>{query.search || query.kind || query.status || query.category ? '没有符合条件的数据' : query.recent ? '还没有最近查看的数据' : query.mine ? '当前没有你负责的数据' : query.favorite ? '还没有收藏的数据' : '从第一份业务数据开始'}</h3><p>{query.search || query.kind || query.status || query.category ? '试试其他关键词，或清除筛选条件。' : query.recent ? '打开数据详情后，这里会保留最近使用的记录。' : query.mine ? '维护过的数据会显示在这里。' : query.favorite ? '在目录中为数据标星后，会显示在这里。' : '通过添加数据、本体上传或对话附件保存的数据会进入目录。'}</p>{query.search || query.kind || query.status || query.category || query.recent || query.mine || query.favorite ? <div className="moo-dc-empty-action"><Button onClick={() => directory({page:1,pageSize:catalogSize})}>清除筛选</Button></div> : null}</div>}
        {catalog && catalog.items.length > 0 && <p className="moo-data-muted moo-dc-catalog-legend">「业务关联」列显示这份数据是否已建立业务对象映射与检查问题。尚未建立映射是正常状态，不代表数据不可用；映射次数与消费者数量见数据详情「业务关联」页。</p>}
        {catalog && catalog.items.length > 0 && <div className="moo-data-table-scroll" tabIndex={0} aria-label="数据目录，可横向滚动"><table className="moo-data-table moo-dc-catalog-table">
          <caption className="moo-sr-only">数据目录</caption>
          <thead><tr><th scope="col">数据名称与用途</th><th scope="col">当前情况</th><th scope="col">业务关联</th><th scope="col">最后更新</th><th scope="col">来源</th><th scope="col">下一步</th></tr></thead>
          <tbody>{catalog.items.map(asset => <tr key={asset.id}>
            <td><div className="moo-dc-asset-cell"><button type="button" className="moo-dc-star" aria-label={(asset.favorite ? '取消收藏 ' : '收藏 ') + asset.name} aria-pressed={asset.favorite} onClick={() => void toggleFavorite(asset)}>{asset.favorite ? '★' : '☆'}</button><button type="button" className="moo-dc-name" aria-label={'查看资产：' + asset.name} onClick={() => select(asset.id)}><strong>{asset.name}{asset.category ? <em className="moo-dc-category">{asset.category}</em> : null}</strong><small>{asset.description || '尚未填写用途说明'}</small><span>{dataKind(asset.kind)}{asset.kind === 'table' ? ' · ' + (asset.sheet || '未命名工作表') : ''} · 已保存 {dataNumber(asset.rowCount)} {asset.kind === 'table' ? '行' : '段'}</span></button></div></td>
            <td><div className="moo-dc-status"><DcTag tone={asset.status === 'disabled' ? 'warning' : 'good'}>数据 · {asset.status === 'disabled' ? '已停用' : '可查看'}</DcTag>{asset.scope === 'saved-sample' && <DcTag>抽样内容</DcTag>}</div></td>
            <td>{(()=>{if(coverageStatus==='unavailable')return <span className="moo-data-muted">—</span>;if(coverageStatus==='error')return <div className="moo-dc-status"><DcTag tone="warning">状态未知</DcTag><small>读取失败</small></div>;if(coverageStatus==='loading')return <span className="moo-data-muted" aria-label="正在读取业务关联">…</span>;const coverage=coverageItems.find(item=>item.assetId===asset.id);if(!coverage)return <span className="moo-data-muted" title="尚未建立业务映射；这只影响关联状态，不代表数据不可用。">尚未建立业务映射</span>;return <div className="moo-dc-status"><DcTag tone={coverage.status==='committed'?'good':coverage.issueCount?'warning':'neutral'}>{coverage.status==='committed'?'已关联':coverage.issueCount?`${dataNumber(coverage.issueCount)} 项问题`:coverage.status==='blocked'?'检查未通过':'待确认'}</DcTag><small>{coverage.typeId}</small></div>;})()}</td>
            <td className="moo-dc-nowrap">{dataDate(asset.updatedAt ?? asset.createdAt)}</td>
            <td>{asset.sourceName}<small className="moo-dc-owner">维护人 {asset.owner}</small></td>
            <td><div className="moo-dc-row-actions"><Button size="sm" variant="ghost" onClick={() => select(asset.id)}>查看内容</Button>{!readOnly&&asset.kind === 'table' && onOpenMapping && asset.status === 'active' && <Button size="sm" variant="ghost" onClick={()=>onOpenMapping(asset.id)}>关联业务对象</Button>}</div></td>
          </tr>)}</tbody>
        </table></div>}
        {catalog && catalog.pagination.total > 0 && <>{pager(catalog.pagination, catalogPage, page => directory({...query,page}), '目录', catalogLoading)}<label className="moo-data-page-size">每页数据<NativeSelect name="catalog-page-size" value={catalogSize} onChange={event => directory({...query,page:1,pageSize:Number(event.target.value)})}>{[10,25,50].map(size => <option key={size} value={size}>{size} 份</option>)}</NativeSelect></label></>}
      </section>
    </>}
    {selectedId && <div className="moo-dc-detail" data-metaontoos-input-bounds aria-busy={detailLoading}>
      {detailLoading && <p className="moo-data-loading" role="status">正在读取数据信息…</p>}
      {Boolean(currentDetail?.error) && <div role="alert" className="moo-data-error"><p>{errorMessage(currentDetail?.error)}</p><Button onClick={() => setDetailEpoch(value => value + 1)}>重试读取</Button></div>}
      {detail && <article>
        <div className="moo-dc-meta"><span>{detail.integration ? detail.integration.sourceName : detail.asset.sourceName}</span>{detail.asset.kind === 'table' && detail.asset.sheet && <span>{detail.asset.sheet}</span>}<span>最后更新 {dataDate(detail.asset.updatedAt ?? detail.asset.createdAt)}</span><span>修订 {dataNumber(detail.asset.revision)}</span></div>
        <div className="moo-dc-readiness">
          <div><small>数据内容</small><strong>{detail.asset.kind === 'table' ? dataNumber(detail.asset.rowCount) + ' 条记录' : dataNumber(detail.asset.rowCount) + ' 个段落'}<DcTag tone={detail.asset.status === 'disabled' ? 'warning' : 'good'}>{detail.asset.status === 'disabled' ? '已停用' : '可查看'}</DcTag></strong></div>
          <div><small>内容检查</small><strong>{!mapping?'未接入':currentRuns?.loading?'正在读取…':currentRuns?.error?'读取失败':mappingRuns.length?`${dataNumber(openIssues)} 项待处理`:'尚未检查'}</strong></div>
          <div><small>本体引用</small><strong>{detail.consumers.length ? dataNumber(detail.consumers.length) + ' 项来源绑定' : '暂无本体引用'}</strong></div>
          <div><small>可见字段</small><strong>{dataNumber(detail.columns.length)}{detail.hiddenColumnCount > 0 && <small> · 另有 {dataNumber(detail.hiddenColumnCount)} 个隐藏</small>}</strong></div>
        </div>
        {!detail.canEdit && <p className="moo-data-muted moo-data-access-note">当前账号可浏览此数据，配置修改需要完整写入权限。</p>}
        <div className="moo-dc-tabs" role="tablist" aria-label="数据详情">{tabs.map(item => <Button type="button" variant="ghost" role="tab" key={item.id} id={id + '-tab-' + item.id} aria-selected={tab === item.id} aria-controls={id + '-panel'} tabIndex={tab === item.id ? 0 : -1} onClick={() => changeTab(item.id)} onKeyDown={event => {
          const offset = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
          if (!offset && event.key !== 'Home' && event.key !== 'End') return;
          event.preventDefault(); const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (tabs.findIndex(item => item.id === tab) + offset + tabs.length) % tabs.length;
          setTab(tabs[index].id); const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]'); buttons?.[index]?.focus();
        }}>{item.name}</Button>)}</div>
        <div id={id + '-panel'} role="tabpanel" aria-labelledby={id + '-tab-' + tab} className={'moo-dc-panel moo-data-panel-' + tab}>
          {tab === 'data' && (detail.asset.status === 'disabled' ? <div className="moo-dc-empty"><h3>数据已停用</h3><p>当前不能读取记录。有配置权限的成员可在“编辑配置”中重新启用。</p></div> : !integrationReady ? <div className="moo-dc-empty"><h3>{detail.integration?.mode==='live'?'尚未查询':'尚未同步'}</h3><p>从“获取与运行”显式读取来源后显示成功版本，浏览本页不会自动请求源系统。</p></div> : <div className="moo-data-rows-panel">
            <div className="moo-data-record-toolbar"><p>按页读取已保存的{detail.asset.kind === 'table' ? '数据行' : '段落'}。</p><label>搜索全部记录<Input aria-label="搜索数据记录" type="search" placeholder="输入关键字，匹配所有页" value={rowSearchDraft} onChange={event => changeRowSearch(event.target.value)} /></label><label>每页记录<NativeSelect name="rows-page-size" value={rowSize} onChange={event => { setRowSize(Number(event.target.value)); setRowPage(1); }}>{[1,5,10,20,50,100].map(size => <option key={size} value={size}>{size} 条</option>)}</NativeSelect></label></div>
            {detail.hiddenColumnCount > 0 && <p className="moo-data-muted">{dataNumber(detail.hiddenColumnCount)} 个字段按当前权限隐藏。</p>}
            {rowsLoading && <p role="status" className="moo-data-loading">正在读取第 {dataNumber(rowPage)} 页记录…</p>}
            {Boolean(currentRows?.error) && <div role="alert" className="moo-data-error"><p>{errorMessage(currentRows?.error)}</p><Button onClick={() => setRowsEpoch(value => value + 1)}>重试本页</Button></div>}
            {rows && <DataRowsView asset={detail.asset} page={rows} onRow={setRecord}/>}{pager(rows?.pagination, rowPage, setRowPage, '数据', Boolean(rowsLoading))}
            <DataQueryPanel service={service} asset={detail.asset} columns={detail.columns}/>
            {detail.asset.kind === 'table' && <DataColumnarPanel service={service} asset={detail.asset} canEdit={detail.canEdit}/>}
          </div>)}
          {tab === 'business' && <div className="moo-dc-association">
            <DataImpactPanel service={service} assetId={detail.asset.id}/>
            {latestCommit&&<div className="moo-dc-association-card"><div><DcTag tone="good">已关联业务对象</DcTag><strong>{latestCommit.plan.typeId}</strong><small>最近确认 {dataDate(latestCommit.updatedAt)} · 新增 {dataNumber(latestCommit.summary.createCount)} · 更新 {dataNumber(latestCommit.summary.updateCount)}</small></div><div className="moo-dc-actions">{onOpenObjects&&<Button variant="outline" onClick={onOpenObjects}>查看业务对象</Button>}{!readOnly&&onOpenMapping&&<Button variant="ghost" disabled={!detail.canEdit} onClick={()=>onOpenMapping(detail.asset.id)}>重新关联</Button>}</div></div>}
            {detail.consumers.length ? <><p className="moo-data-muted">以下已发布本体对象引用了这份数据。</p><ul className="moo-data-evidence">{detail.consumers.map((consumer, index) => <li key={consumer.objectId + ':' + consumer.version + ':' + index}><strong>{consumer.name || '未命名对象'}</strong><p>{consumer.version ? `已发布版本 ${consumer.version}` : '本体工作草稿'} · {dataNumber(consumer.bindingCount)} 个来源绑定</p></li>)}</ul></> : !latestCommit && <div className="moo-dc-empty"><h3>还没有可见的本体引用</h3><p>可以现在选择已发布的业务类型，核对字段和检查结果后明确确认；关联结果在业务对象与运行记录中查看。</p>{onOpenMapping && detail.asset.kind === 'table' && <div className="moo-dc-empty-action"><Button variant="primary" disabled={!detail.canEdit} onClick={()=>onOpenMapping(detail.asset.id)}>关联业务对象</Button></div>}</div>}
            {detail.consumersRestricted && <p className="moo-data-scope">当前账号没有完整的本体读取权限，消费者信息不可见。</p>}
          </div>}
          {tab === 'issues' && <div className="moo-dc-issues">
            {!mapping?<div className="moo-dc-empty"><h3>检查问题还没有接入</h3><p>当前会话没有对象映射服务；关联业务对象后可在这里查看预检问题。</p></div>
              :currentRuns?.loading?<p role="status">正在读取这份数据的检查记录…</p>
              :currentRuns?.error?<div role="alert" className="moo-data-error"><p>{currentRuns.error}</p><Button size="sm" onClick={()=>setRunsEpoch(v=>v+1)}>重试读取</Button></div>
              :mappingRuns.length?<ul className="moo-dc-issue-groups">{mappingRuns.slice(0,10).map(run=><li key={run.id}><header><strong>{run.plan.typeId} · {run.comparison?'复检':'预检'}</strong><DcTag tone={run.summary.issueCount?'warning':'good'}>{run.summary.issueCount?`${dataNumber(run.summary.issueCount)} 项问题`:'无阻断'}</DcTag><time>{dataDate(run.createdAt)}</time></header>{run.issues.length?<ul className="moo-mapping-issues">{run.issues.slice(0,20).map(issue=><li key={issue.row+':'+(issue.field??issue.code)}><strong>第 {dataNumber(issue.row)} 行{issue.field?' · '+issue.field:''}</strong><span>{issue.code}</span><p>{issue.message}</p></li>)}</ul>:<p className="moo-data-muted">这次预检没有阻断问题。</p>}</li>)}</ul>
              :<div className="moo-dc-empty"><h3>还没有这份数据的检查记录</h3><p>检查结果在对象映射预检中产生；没有执行检查不代表内容全部正常。</p><div className="moo-dc-actions">{!readOnly&&onOpenMapping&&detail.asset.kind === 'table'&&<Button variant="primary" disabled={!detail.canEdit} onClick={()=>onOpenMapping(detail.asset.id)}>关联业务对象并检查</Button>}</div></div>}
            {onOpenIssues&&mappingRuns.length>0&&<div className="moo-dc-actions"><Button variant="outline" onClick={onOpenIssues}>查看全部待处理</Button></div>}
          </div>}
          {tab === 'history' && <div className="moo-dc-history">
            <dl className="moo-data-facts"><div><dt>首次保存</dt><dd>{dataDate(detail.asset.createdAt)}</dd></div><div><dt>最近配置修改</dt><dd>{dataDate(detail.asset.updatedAt)}</dd></div><div><dt>配置修订</dt><dd>{dataNumber(detail.asset.revision)}</dd></div>{detail.integration&&<><div><dt>读取方式</dt><dd>{detail.integration.mode==='copy'?'同步副本':'按需读取'}</dd></div><div><dt>当前成功运行</dt><dd>{detail.integration.mode==='copy'?(detail.integration.currentRunId||'尚未同步'):(detail.integration.lastQueryRunId||'尚未查询')}</dd></div></>}</dl>
            {detail.sources.length>0&&<section><h3>上传与来源</h3><ul className="moo-data-evidence">{detail.sources.slice(0,10).map((source,index)=><li key={source.taskId+':'+source.fileId+':'+index}><strong>{source.name||detail.asset.sourceName}</strong><p>{source.entry==='data-import'?'数据中心导入':source.entry==='upload'?'本体上传创建':'对话附件'} · {dataDate(source.createdAt)}</p></li>)}</ul>{detail.omittedSources>0&&<p className="moo-data-muted">另有 {dataNumber(detail.omittedSources)} 条来源未展开。</p>}</section>}
            {mappingRuns.length>0&&<section><h3>业务关联与检查</h3><ul className="moo-dc-record-list">{mappingRuns.slice(0,5).map(run=><li key={run.id}><button type="button" className="moo-dc-run-title" onClick={()=>onOpenIssues?.()}><strong>{run.comparison?'复检':'预检'} · {run.plan.typeId}</strong><small>{run.id}</small></button><DcTag tone={run.summary.issueCount?'warning':'good'}>{run.summary.issueCount?`${dataNumber(run.summary.issueCount)} 项问题`:'无阻断'}</DcTag><time>{dataDate(run.createdAt)}</time></li>)}</ul>{onOpenIssues&&<Button size="sm" variant="ghost" onClick={onOpenIssues}>查看全部待处理</Button>}</section>}
            {detail.integration&&<section><h3>{datasetRunHeading}</h3>{datasetDetail?.loading?<p role="status">正在读取运行…</p>:datasetDetail?.error?<p role="alert" className="moo-data-error">{datasetDetail.error}</p>:datasetDetail?.value&&<ul className="moo-dc-record-list">{datasetDetail.value.runs.slice(0,10).map(run=><li key={run.id}><button type="button" className="moo-dc-run-title" onClick={()=>onOpenIntegration?.(detail.integration!.datasetId)}><strong>{run.kind==='sync'?'同步副本':'按需查询'}</strong><small>{run.id}</small></button><DcTag tone={run.status==='succeeded'?'good':run.status==='failed'?'warning':'neutral'}>{runStatusText(run.status)}</DcTag><span className="moo-dc-run-meta">{dataNumber(run.rowCount)} 条记录</span><time>{dataDate(run.startedAt)}</time></li>)}</ul>}{onOpenIntegration&&<Button size="sm" variant="ghost" onClick={()=>onOpenIntegration(detail.integration!.datasetId)}>查看数据集运行与版本</Button>}</section>}
            {!detail.integration&&<section><h3>内容版本</h3>{versions?.loading?<p role="status">正在读取版本…</p>:versions?.error?<p role="alert" className="moo-data-error">{versions.error}</p>:versionItems.length>1?<ul className="moo-dc-record-list">{versionItems.map((version,index)=><li key={version.assetId}><button type="button" className="moo-dc-run-title" onClick={()=>select(version.assetId)}><strong>版本 {index+1}{version.current?' · 当前':''}</strong><small>{version.assetId}</small></button>{version.current&&<DcTag tone="good">当前</DcTag>}<span className="moo-dc-run-meta">{dataNumber(version.rowCount)} 条记录</span><time>{version.createdAt?dataDate(version.createdAt):'时间未知'}</time></li>)}</ul>:<p className="moo-data-muted">尚无其他内容版本。通过“保存新版本”导入后，历史版本会保留在这里。</p>}</section>}
            <p className="moo-data-muted">历史版本是独立保存的来源数据，可随时查看；当前版本用于新的业务关联。</p>
          </div>}
          {tab === 'source' && <><DataOverview detail={detail} sourceKind={sourceKind}/><DataSchemaView detail={detail}/><DataProvenanceView detail={detail} sourceKind={sourceKind}/></>}
        </div>
      </article>}
    </div>}
    {record&&<Modal open title="记录详情" closeLabel="关闭记录详情" description={`第 ${record.row} 行 · ${detail?.asset.name??''}`} onClose={()=>setRecord(null)}><dl className="moo-data-facts">{(rows?.columns??detail?.columns??[]).map((column,index)=><div key={column.id}><dt>{column.name||('第 '+column.column+' 列')}</dt><dd>{record.values[index]??''}</dd></div>)}</dl><p className="moo-data-muted">来源内容只读；需要修正时请更新来源版本。</p></Modal>}
    {editing && detail && <DataAssetEditor key={detail.asset.id} service={service} detail={detail} onSaved={saved} onClose={() => setEditing(false)}/>}
  </div></section>;
}
