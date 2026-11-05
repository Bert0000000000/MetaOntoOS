import React,{useEffect,useState} from 'react';
import type {DataColumnarQueryResult,DataColumnarSnapshot,DataQueryInput,DataQueryOperator,DataService} from '../../contracts/data.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {DcPageHead} from './DataCenterUI';
import {dataDate,dataNumber} from './DataAssetViews';

const operators:[DataQueryOperator,string][]=[['eq','等于'],['contains','包含'],['gt','大于'],['gte','大于等于'],['lt','小于'],['lte','小于等于'],['notEmpty','非空']];
const aggregateNames:Record<string,string>={count:'计数',sum:'求和',avg:'平均',min:'最小',max:'最大'};
const SNAPSHOT_PAGE=10,QUERY_PAGE=20;
type Filter={columnId:string;op:DataQueryOperator;value:string};
type Load={owner:DataService;epoch:number;loading:boolean;items?:DataColumnarSnapshot[];names?:Record<string,string>;error?:string};

function failureMessage(reason:unknown):string{
  const failure=reason as {status?:number}|null;
  if(failure?.status===401)return '登录状态已失效，请重新登录后再读取列式快照。';
  if(failure?.status===403)return '当前账号没有读取列式快照的权限。';
  return reason instanceof Error?reason.message:'列式快照读取失败。';
}
const shortId=(id:string)=>id.length>8?id.slice(0,8)+'…':id;

/** Read-only workspace over immutable Parquet snapshots: list, filter by source and query. */
export function DataOperationsWorkspace({service,onOpenAsset}:{service:DataService;onOpenAsset?:(assetId:string)=>void}){
 const {Button,Input}=useWorkbenchUI();
 const [state,setState]=useState<Load>({owner:service,epoch:0,loading:true});
 const [source,setSource]=useState(''),[page,setPage]=useState(1);
 const [selected,setSelected]=useState<{owner:DataService;snapshot:DataColumnarSnapshot}|null>(null);
 const [filters,setFilters]=useState<Filter[]>([]);
 const [sortColumn,setSortColumn]=useState(''),[sortDirection,setSortDirection]=useState<'asc'|'desc'>('asc');
 const [kind,setKind]=useState(''),[aggregateColumn,setAggregateColumn]=useState('');
 const [result,setResult]=useState<{owner:DataService;snapshotId:string;input:DataQueryInput;value:DataColumnarQueryResult}|null>(null);
 const [busy,setBusy]=useState(false),[queryError,setQueryError]=useState('');
 const epoch=state.epoch;

 useEffect(()=>{
  if(typeof service.columnar!=='function'){setState({owner:service,epoch,loading:false,error:'数据运算服务未接入当前工作区。'});return;}
  const abort=new AbortController();let active=true;
  setState(value=>value.owner===service?{...value,epoch,loading:true,error:undefined}:{owner:service,epoch,loading:true});
  void(async()=>{
   try{
    const snapshots=await service.columnar(abort.signal);
    if(!active)return;
    setState(value=>value.owner===service&&value.epoch===epoch?{...value,loading:false,items:snapshots.items}:{owner:service,epoch,loading:false,items:snapshots.items});
    // Display names are a courtesy: a refused or partial catalog must not hide the snapshots themselves.
    try{
     if(typeof service.list==='function'){
      const catalog=await service.list({page:1,pageSize:50},abort.signal);
      if(!active||abort.signal.aborted)return;
      const names:Record<string,string>={};
      for(const item of catalog.items)names[item.id]=item.name||item.id;
      setState(value=>value.owner===service&&value.epoch===epoch&&value.items?{...value,names}:value);
     }
    }catch{}
   }catch(reason){
    if(!active||(reason as {name?:string})?.name==='AbortError')return;
    const status=(reason as {status?:number}|null)?.status,denied=status===401||status===403,message=failureMessage(reason);
    // A denied read clears the list; any other failure keeps the last read so a transient error is not shown as "no snapshots".
    setState(value=>!denied&&value.owner===service&&value.items?{...value,loading:false,error:message}:{owner:service,epoch,loading:false,error:message});
   }
  })();
  return()=>{active=false;abort.abort();};
 },[service,epoch]);

 const current=state.owner===service?state:null,items=current?.items??[];
 const sourceLabel=(id:string)=>current?.names?.[id]??shortId(id);
 const sources=Array.from(new Set(items.map(item=>item.sourceId))).sort((a,b)=>sourceLabel(a).localeCompare(sourceLabel(b),'zh-CN'));
 const filtered=source?items.filter(item=>item.sourceId===source):items;
 const pages=Math.max(1,Math.ceil(filtered.length/SNAPSHOT_PAGE)),currentPage=Math.min(Math.max(1,page),pages);
 const visible=filtered.slice((currentPage-1)*SNAPSHOT_PAGE,currentPage*SNAPSHOT_PAGE);
 const listedFrom=filtered.length?(currentPage-1)*SNAPSHOT_PAGE+1:0,listedTo=Math.min(currentPage*SNAPSHOT_PAGE,filtered.length);
 const snapshot=selected?.owner===service?selected.snapshot:null;
 const queryResult=result?.owner===service&&result.snapshotId===snapshot?.id?result:null;

 function choose(next:DataColumnarSnapshot){
  setSelected({owner:service,snapshot:next});setResult(null);setQueryError('');
  setFilters([]);setSortColumn('');setSortDirection('asc');setKind('');setAggregateColumn('');
 }
 function changeFilter(index:number,patch:Partial<Filter>){setFilters(values=>values.map((value,i)=>i===index?{...value,...patch}:value));}
 function build(pageNumber:number):DataQueryInput{
  const active=filters.filter(filter=>filter.columnId&&(filter.op==='notEmpty'||filter.value.trim()));
  return {
   ...(active.length?{filters:active.map(filter=>({columnId:filter.columnId,op:filter.op,...(filter.op==='notEmpty'?{}:{value:filter.value})}))}:{}),
   ...(sortColumn?{sort:{columnId:sortColumn,direction:sortDirection}}:{}),
   ...(kind?{aggregate:{kind:kind as 'count'|'sum'|'avg'|'min'|'max',...(kind!=='count'?{columnId:aggregateColumn}:{})}}:{}),
   page:pageNumber,pageSize:QUERY_PAGE,
  };
 }
 async function run(target:DataColumnarSnapshot,input:DataQueryInput){
  const owner=service;setBusy(true);setQueryError('');
  try{const value=await service.queryColumnar(target.id,input);setResult({owner,snapshotId:target.id,input,value});}
  catch(reason){if(owner===service)setQueryError(failureMessage(reason));}
  finally{setBusy(false);}
 }
 const aggregateIncomplete=Boolean(kind&&kind!=='count'&&!aggregateColumn);

 return <section className="moo-data-workspace moo-data-operations" data-metaontoos-scroll>
  <DcPageHead eyebrow="数据中心 / 数据运算" title="数据运算" description="对已导出的列式快照做筛选、排序与聚合。快照在导出时固定、不可变；本页只读，不修改快照或来源数据。" actions={<Button variant="outline" onClick={()=>setState(value=>({...value,epoch:value.epoch+1}))}>刷新快照</Button>}/>
  {current?.loading&&<p role="status">正在读取列式快照…</p>}
  {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
  {current?.items&&<section className="moo-dc-panel">
   <div className="moo-object-section-heading"><h2>列式快照 <span>{dataNumber(items.length)}</span></h2></div>
   <p className="moo-data-muted">服务端一次最多返回 100 条快照；本页按来源过滤后每页显示 {SNAPSHOT_PAGE} 条。此处不生成、不删除也不重建快照。</p>
   {items.length?<>
    <div className="moo-dc-filters">
     <label>来源资产<NativeSelect name="operations-source" aria-label="按来源资产过滤" value={source} onChange={event=>{setSource(event.target.value);setPage(1);}}><option value="">全部来源</option>{sources.map(id=><option key={id} value={id}>{sourceLabel(id)}</option>)}</NativeSelect></label>
    </div>
    {filtered.length?<><ul className="moo-dc-run-list" aria-label="列式快照列表">{visible.map(item=><li key={item.id}>
      <span className="moo-dc-run-title"><strong>{sourceLabel(item.sourceId)}</strong><small>{dataNumber(item.rowCount)} 行 · {dataNumber(item.columns.length)} 列 · 内容摘要 {item.sha256.slice(0,12)}…</small></span>
      <span className="moo-dc-run-meta">{item.columns.filter(column=>column.type==='number').length} 个数值列</span>
      <time>{dataDate(item.createdAt)}</time>
      <span className="moo-dc-actions">
       {onOpenAsset&&<Button size="sm" variant="ghost" aria-label={'打开来源资产 '+shortId(item.id)} onClick={()=>onOpenAsset(item.sourceId)}>打开来源资产</Button>}
       <Button size="sm" variant="outline" aria-label={'选择快照 '+shortId(item.id)} aria-pressed={snapshot?.id===item.id} onClick={()=>choose(item)}>选择</Button>
      </span>
    </li>)}</ul>
    {filtered.length>SNAPSHOT_PAGE&&<div className="moo-dc-pager"><span>显示 {listedFrom}–{listedTo} 条快照，共 {filtered.length} 条</span><div className="moo-dc-pager-controls"><Button size="sm" variant="outline" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>上一页</Button><span className="moo-dc-pager-page">{currentPage} / {pages}</span><Button size="sm" variant="outline" disabled={currentPage>=pages} onClick={()=>setPage(currentPage+1)}>下一页</Button></div></div>}
    </>:<p role="status">这个来源还没有可显示的列式快照。</p>}
   </>:<div className="moo-dc-empty"><h3>还没有列式快照</h3><p>在数据资产的“数据内容”页导出列式快照后，这里会按固定快照提供筛选与聚合；导出属于数据资产页的显式操作。</p></div>}
  </section>}
  {snapshot&&<section className="moo-dc-panel moo-data-operations-query" data-testid="data-operations-query">
   <div className="moo-object-section-heading"><h2>查询快照 <span>{sourceLabel(snapshot.sourceId)}</span></h2><span className="moo-dc-actions">{onOpenAsset&&<Button size="sm" variant="ghost" onClick={()=>onOpenAsset(snapshot.sourceId)}>打开来源资产</Button>}</span></div>
   <p className="moo-data-muted">快照 {shortId(snapshot.id)} · {dataNumber(snapshot.rowCount)} 行 · {dataNumber(snapshot.columns.length)} 列 · 创建于 {dataDate(snapshot.createdAt)} · 内容摘要 {snapshot.sha256.slice(0,12)}…（只读、快照不可变）</p>
   {queryError&&<p role="alert" className="moo-data-error">{queryError}</p>}
   <div className="moo-data-query-grid">
    <fieldset><legend>过滤</legend>
     {filters.map((filter,index)=><div className="moo-data-query-row" key={index}>
       <NativeSelect aria-label={`过滤列 ${index+1}`} name={`operations-filter-column-${index+1}`} value={filter.columnId} onChange={event=>changeFilter(index,{columnId:event.target.value})}><option value="">选择列</option>{snapshot.columns.map(column=><option key={column.id} value={column.id}>{column.name||shortId(column.id)}</option>)}</NativeSelect>
       <NativeSelect aria-label={`过滤方式 ${index+1}`} name={`operations-filter-op-${index+1}`} value={filter.op} onChange={event=>changeFilter(index,{op:event.target.value as DataQueryOperator})}>{operators.map(([value,label])=><option key={value} value={value}>{label}</option>)}</NativeSelect>
       {filter.op!=='notEmpty'&&<Input aria-label={`过滤值 ${index+1}`} name={`operations-filter-value-${index+1}`} value={filter.value} onChange={event=>changeFilter(index,{value:event.target.value})}/>}
       <Button size="sm" variant="ghost" onClick={()=>setFilters(values=>values.filter((_,i)=>i!==index))}>移除</Button>
     </div>)}
     {filters.length<5&&<Button size="sm" variant="outline" disabled={!snapshot.columns.length} onClick={()=>setFilters(values=>[...values,{columnId:'',op:'contains',value:''}])}>添加过滤</Button>}
    </fieldset>
    <fieldset><legend>排序</legend>
     <NativeSelect aria-label="排序列" name="operations-sort-column" value={sortColumn} onChange={event=>setSortColumn(event.target.value)}><option value="">不排序</option>{snapshot.columns.map(column=><option key={column.id} value={column.id}>{column.name||shortId(column.id)}</option>)}</NativeSelect>
     <NativeSelect aria-label="排序方向" name="operations-sort-direction" value={sortDirection} onChange={event=>setSortDirection(event.target.value as 'asc'|'desc')}><option value="asc">升序</option><option value="desc">降序</option></NativeSelect>
    </fieldset>
    <fieldset><legend>聚合</legend>
     <NativeSelect aria-label="聚合方式" name="operations-aggregate-kind" value={kind} onChange={event=>setKind(event.target.value)}><option value="">不聚合</option><option value="count">计数</option><option value="sum">求和</option><option value="avg">平均</option><option value="min">最小</option><option value="max">最大</option></NativeSelect>
     {kind&&kind!=='count'&&<NativeSelect aria-label="聚合列" name="operations-aggregate-column" value={aggregateColumn} onChange={event=>setAggregateColumn(event.target.value)}><option value="">选择数值列</option>{snapshot.columns.filter(column=>column.type==='number').map(column=><option key={column.id} value={column.id}>{column.name||shortId(column.id)}</option>)}</NativeSelect>}
     {aggregateIncomplete&&<p className="moo-data-muted">数值聚合需要选择数值列；只有全部值都是数字的列可参与。</p>}
    </fieldset>
   </div>
   <div className="moo-dc-actions">
    <Button variant="primary" disabled={busy||!snapshot.columns.length||aggregateIncomplete} onClick={()=>void run(snapshot,build(1))}>{busy?'正在执行查询…':'执行查询'}</Button>
    <Button variant="outline" disabled={busy} onClick={()=>void run(snapshot,{page:1,pageSize:QUERY_PAGE})}>读取前 20 行</Button>
   </div>
   {busy&&<p role="status">正在读取快照并计算结果…</p>}
   {queryResult&&<div className="moo-data-columnar-result">
    {queryResult.value.aggregate&&<p className="moo-data-muted">{aggregateNames[queryResult.value.aggregate.kind]??queryResult.value.aggregate.kind}：<strong>{queryResult.value.aggregate.value===null?'不可用':String(queryResult.value.aggregate.value)}</strong>{queryResult.value.aggregate.invalidRows>0?` · ${dataNumber(queryResult.value.aggregate.invalidRows)} 个非数值或空单元格未计入`:''}</p>}
    {queryResult.value.rows.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr>{queryResult.value.columns.map(column=><th key={column.id}>{column.name||shortId(column.id)}</th>)}</tr></thead><tbody>{queryResult.value.rows.map(row=><tr key={row.row}>{row.values.map((value,index)=><td key={index}>{value}</td>)}</tr>)}</tbody></table></div>:<p role="status">没有匹配的行。</p>}
    <p className="moo-data-muted">第 {dataNumber(queryResult.value.pagination.page)} / {dataNumber(queryResult.value.pagination.totalPages)} 页 · 共 {dataNumber(queryResult.value.pagination.total)} 行{queryResult.value.complete?'':' · 结果不完整'}</p>
    <div className="moo-dc-pager"><Button size="sm" variant="outline" disabled={busy||queryResult.value.pagination.page<=1} onClick={()=>void run(snapshot,{...queryResult.input,page:queryResult.value.pagination.page-1})}>上一页</Button><Button size="sm" variant="outline" disabled={busy||queryResult.value.pagination.page>=queryResult.value.pagination.totalPages} onClick={()=>void run(snapshot,{...queryResult.input,page:queryResult.value.pagination.page+1})}>下一页</Button></div>
   </div>}
  </section>}
  <section className="moo-dc-panel moo-data-operations-later">
   <h2>计算定义与指标语义层</h2>
   <p className="moo-data-muted">保存的查询/表达式/join、结果数据集与血缘，以及指标 measure/dimension 的版本化与服务端编译，属于后续版本（R4b）；本页不提供入口，也不展示替代数据。</p>
  </section>
 </section>;
}
