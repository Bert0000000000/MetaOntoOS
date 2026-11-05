import React,{useEffect,useState} from 'react';
import type {DataAsset,DataColumnarQueryResult,DataColumnarSnapshot,DataColumnarVerification,DataService} from '../../contracts/data.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {NativeSelect} from '../../ui/NativeSelect';
import {dataDate,dataNumber} from './DataAssetViews';

const sourceKindNames:Record<DataColumnarSnapshot['sourceKind'],string>={asset:'资产',dataset:'数据集','mapping-result':'映射结果','compute-result':'计算结果'};
const verificationText=(value:DataColumnarVerification)=>value.match
  ?'校验通过：摘要与当前来源一致。'
  :'校验不匹配：来源已变化，或快照内容与当前来源不同。';

/** Parquet snapshots for one table asset: export, list, verify, delete the manifest, page and aggregate. */
export function DataColumnarPanel({service,asset,canEdit}:{service:DataService;asset:DataAsset;canEdit:boolean}){
 const {Button}=useWorkbenchUI();
 const [state,setState]=useState<{owner:DataService;assetId:string;items?:DataColumnarSnapshot[];error?:string}|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[epoch,setEpoch]=useState(0);
 const [selected,setSelected]=useState<DataColumnarSnapshot|null>(null),[query,setQuery]=useState<DataColumnarQueryResult|null>(null),[aggregateColumn,setAggregateColumn]=useState('');
 const [pendingDelete,setPendingDelete]=useState<string|null>(null),[deleting,setDeleting]=useState<string|null>(null),[verifying,setVerifying]=useState<string|null>(null);
 const [verifications,setVerifications]=useState<Record<string,DataColumnarVerification>>({});
 const verify=service.verifyColumnar?.bind(service),remove=service.deleteColumnar?.bind(service);
 useEffect(()=>{
  if(typeof service.columnar!=='function')return;const abort=new AbortController();
  void service.columnar(undefined,abort.signal).then(value=>{if(!abort.signal.aborted)setState({owner:service,assetId:asset.id,items:value.items.filter(item=>item.sourceId===asset.id)});},reason=>{if(!abort.signal.aborted)setState({owner:service,assetId:asset.id,error:reason instanceof Error?reason.message:'列式快照读取失败。'});});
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
 async function verifySnapshot(snapshot:DataColumnarSnapshot){
  if(!verify||verifying||!canEdit)return;setVerifying(snapshot.id);setError('');
  try{
   const value=await verify(snapshot.id);
   setVerifications(values=>({...values,[snapshot.id]:value}));
   setEpoch(epoch=>epoch+1);
  }catch(reason){setError(reason instanceof Error?reason.message:'列式快照校验失败。');}
  finally{setVerifying(null);}
 }
 async function deleteSnapshot(snapshot:DataColumnarSnapshot){
  if(!remove||deleting||!canEdit)return;setDeleting(snapshot.id);setError('');
  try{
   await remove(snapshot.id);
   if(selected?.id===snapshot.id){setSelected(null);setQuery(null);}
   setPendingDelete(null);setEpoch(epoch=>epoch+1);
  }catch(reason){setError(reason instanceof Error?reason.message:'列式快照删除失败。');}
  finally{setDeleting(null);}
 }
 return <section className="moo-dc-panel moo-data-columnar">
  <h3>列式快照</h3>
  <p className="moo-data-muted">把整表导出为 Parquet 存入对象存储；隐藏字段不会进入快照。快照不随原表变化，校验会从当前来源重算摘要，删除只移除清单并保留内容寻址的对象。</p>
  <div className="moo-dc-actions"><Button size="sm" disabled={!canEdit||busy} onClick={()=>void exportSnapshot()}>{busy?'导出中…':'导出列式快照'}</Button><Button size="sm" variant="ghost" onClick={()=>setEpoch(value=>value+1)}>刷新</Button></div>
  {error&&<p role="alert" className="moo-data-error">{error}</p>}
  {current?.error&&<p role="alert" className="moo-data-error">{current.error}</p>}
  {current?.items&&(current.items.length?<ul className="moo-dc-run-list">{current.items.map(snapshot=><li key={snapshot.id}>
    <span className="moo-dc-run-title">
      <strong>{sourceKindNames[snapshot.sourceKind]} · {snapshot.sourceName||dataNumber(snapshot.rowCount)+' 行'}</strong>
      <small>{dataNumber(snapshot.rowCount)} 行 · {dataNumber(snapshot.columns.length)} 列 · {snapshot.sha256.slice(0,12)}… · {dataDate(snapshot.createdAt)}</small>
      <small>{snapshot.verifiedAt?'已校验 '+dataDate(snapshot.verifiedAt):'未校验'}</small>
      {verifications[snapshot.id]&&<small>{verificationText(verifications[snapshot.id]!)}（{dataDate(verifications[snapshot.id]!.checkedAt)}）</small>}
    </span>
    <span className="moo-dc-actions">
      <Button size="sm" variant="outline" onClick={()=>void read(snapshot,{page:1,pageSize:20})}>查看前 20 行</Button>
      {verify&&<Button size="sm" variant="outline" disabled={!canEdit||verifying===snapshot.id} onClick={()=>void verifySnapshot(snapshot)}>{verifying===snapshot.id?'校验中…':'校验'}</Button>}
      {remove&&(pendingDelete===snapshot.id
        ?<><span className="moo-data-muted">删除清单？对象内容保留。</span><Button size="sm" variant="primary" disabled={!canEdit||deleting===snapshot.id} onClick={()=>void deleteSnapshot(snapshot)}>{deleting===snapshot.id?'删除中…':'确认删除'}</Button><Button size="sm" variant="ghost" onClick={()=>setPendingDelete(null)}>取消</Button></>
        :<Button size="sm" variant="ghost" disabled={!canEdit} onClick={()=>setPendingDelete(snapshot.id)}>删除</Button>)}
      <Button size="sm" variant="ghost" onClick={()=>setSelected(snapshot)}>选择</Button>
    </span>
  </li>)}</ul>:<p role="status">这份数据还没有列式快照。</p>)}
  {selected&&<div className="moo-data-columnar-query">
    <p className="moo-data-facts">快照 {selected.id.slice(0,8)}… · {sourceKindNames[selected.sourceKind]} · {selected.sourceName||'未命名来源'} · {dataNumber(selected.rowCount)} 行 · 内容摘要 {selected.sha256.slice(0,12)}…</p>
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
