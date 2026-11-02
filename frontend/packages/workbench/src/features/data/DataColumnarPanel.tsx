import React,{useEffect,useState} from 'react';
import type {DataAsset,DataColumnarQueryResult,DataColumnarSnapshot,DataService} from '../../contracts/data.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {dataDate,dataNumber} from './DataAssetViews';

/** Parquet snapshots for one table asset: export, list, page and numeric aggregation. */
export function DataColumnarPanel({service,asset,canEdit}:{service:DataService;asset:DataAsset;canEdit:boolean}){
 const {Button}=useWorkbenchUI();
 const [state,setState]=useState<{owner:DataService;assetId:string;items?:DataColumnarSnapshot[];error?:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[epoch,setEpoch]=useState(0);
 const [selected,setSelected]=useState<DataColumnarSnapshot|null>(null),[query,setQuery]=useState<DataColumnarQueryResult|null>(null),[aggregateColumn,setAggregateColumn]=useState('');
 useEffect(()=>{
  if(typeof service.columnar!=='function')return;const abort=new AbortController();
  void service.columnar(abort.signal).then(value=>{if(!abort.signal.aborted)setState({owner:service,assetId:asset.id,items:value.items.filter(item=>item.sourceId===asset.id)});},reason=>{if(!abort.signal.aborted)setState({owner:service,assetId:asset.id,error:reason instanceof Error?reason.message:'列式快照读取失败。'});});
  return()=>abort.abort();
 },[service,asset.id,epoch]);
 const current=state?.owner===service&&state.assetId===asset.id?state:null;
 async function exportSnapshot(){
  if(busy||!canEdit)return;setBusy(true);setError('');
  try{const snapshot=await service.exportColumnar(asset.id);setSelected(snapshot);setQuery(null);setEpoch(value=>value+1);}
  catch(reason){setError(reason instanceof Error?reason.message:'列式导出失败。');}
  finally{setBusy(false);}
 }
 async function read(snapshot:DataColumnarSnapshot,input:Parameters<DataService['queryColumnar']>[1]){
  setError('');setSelected(snapshot);
  try{setQuery(await service.queryColumnar(snapshot.id,input));}catch(reason){setError(reason instanceof Error?reason.message:'列式查询失败。');}
 }
 return <section className="moo-dc-panel moo-data-columnar">
  <h3>列式快照</h3>
  <p className="moo-data-muted">把整表导出为 Parquet 存入对象存储；隐藏字段不会进入快照。适合大批量不可变事实，快照不随原表变化。</p>
  <div className="moo-dc-actions"><Button size="sm" disabled={!canEdit||busy} onClick={()=>void exportSnapshot()}>{busy?'导出中…':'导出列式快照'}</Button><Button size="sm" variant="ghost" onClick={()=>setEpoch(value=>value+1)}>刷新</Button></div>
  {error&&<p role="alert" className="moo-data-error">{error}</p>}
  {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
  {current?.items&&(current.items.length?<ul className="moo-dc-run-list">{current.items.map(snapshot=><li key={snapshot.id}><span className="moo-dc-run-title"><strong>{dataNumber(snapshot.rowCount)} 行 · {dataNumber(snapshot.columns.length)} 列</strong><small>{snapshot.sha256.slice(0,12)}… · {dataDate(snapshot.createdAt)}</small></span><span className="moo-dc-actions"><Button size="sm" variant="outline" onClick={()=>void read(snapshot,{page:1,pageSize:20})}>查看前 20 行</Button><Button size="sm" variant="ghost" onClick={()=>setSelected(snapshot)}>选择</Button></span></li>)}</ul>:<p role="status">这份数据还没有列式快照。</p>)}
  {selected&&<div className="moo-data-columnar-query">
    <p className="moo-data-facts">快照 {selected.id.slice(0,8)}… · {dataNumber(selected.rowCount)} 行 · 内容摘要 {selected.sha256.slice(0,12)}…</p>
    <div className="moo-dc-actions">
      <Button size="sm" variant="outline" onClick={()=>void read(selected,{page:1,pageSize:20})}>读取前 20 行</Button>
      {selected.columns.some(column=>column.type==='number')&&<><NativeSelect aria-label="数值列" value={aggregateColumn} onChange={event=>setAggregateColumn(event.target.value)}><option value="">选择数值列</option>{selected.columns.filter(column=>column.type==='number').map(column=><option key={column.id} value={column.id}>{column.name}</option>)}</NativeSelect><Button size="sm" variant="outline" disabled={!aggregateColumn} onClick={()=>void read(selected,{aggregate:{kind:'sum',columnId:aggregateColumn},page:1,pageSize:20})}>求和</Button></>}
    </div>
    {query&&<div className="moo-data-columnar-result">
      {query.aggregate&&<p className="moo-data-muted">{query.aggregate.kind==='count'?'计数':query.aggregate.kind==='sum'?'求和':query.aggregate.kind==='avg'?'平均':query.aggregate.kind==='min'?'最小':'最大'}：<strong>{query.aggregate.value===null?'不可用':String(query.aggregate.value)}</strong>{query.aggregate.invalidRows>0?` · ${dataNumber(query.aggregate.invalidRows)} 个非数值单元格未计入`:''}</p>}
      <div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr>{query.columns.map(column=><th key={column.id}>{column.name}</th>)}</tr></thead><tbody>{query.rows.map(row=><tr key={row.row}>{row.values.map((value,index)=><td key={index}>{value}</td>)}</tr>)}</tbody></table></div>
      <p className="moo-data-muted">第 {dataNumber(query.pagination.page)} / {dataNumber(query.pagination.totalPages)} 页 · 共 {dataNumber(query.pagination.total)} 行</p>
    </div>}
  </div>}
 </section>;
}
