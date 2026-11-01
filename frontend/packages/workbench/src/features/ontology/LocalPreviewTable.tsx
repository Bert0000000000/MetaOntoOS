import React,{useEffect,useRef,useState} from 'react';
import type {RecognitionTable} from '../../contracts/recognition.ts';
import type {DataPreviewResult} from '../../contracts/ontology-modeling.ts';
import type {LocalPreviewFile,LocalPreviewPageRequest} from '../../contracts/ontology-local-sources.ts';
import {validLocalPreviewPage} from '../../services/local-preview-pagination.ts';
import {NativeSelect} from '../../ui/NativeSelect';
import {previewRowValues} from './recognition/review-state';

export type LoadLocalPreviewPage=(page:LocalPreviewPageRequest,signal:AbortSignal)=>Promise<DataPreviewResult>;
export function LocalPreviewTable({initialTable,file,objectId,revision,loadPage}:{initialTable:RecognitionTable;file:LocalPreviewFile;objectId:string;revision?:number;loadPage?:LoadLocalPreviewPage}){
  const [table,setTable]=useState(initialTable),[loading,setLoading]=useState(false),[error,setError]=useState('');
  const [searchDraft,setSearchDraft]=useState('');
  const abort=useRef<AbortController|null>(null),lastRequest=useRef<LocalPreviewPageRequest|null>(null),searchTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  useEffect(()=>{abort.current?.abort();setTable(initialTable);setLoading(false);setError('');setSearchDraft('');return()=>abort.current?.abort();},[initialTable]);
  useEffect(()=>()=>{if(searchTimer.current)clearTimeout(searchTimer.current);},[]);
  async function readPage(page:number,pageSize:number,search=''){
    if(!loadPage)return;
    abort.current?.abort();const controller=new AbortController();abort.current=controller;
    const request={page,pageSize,target:{taskId:file.taskId,fileId:file.fileId,sheet:initialTable.sheet},...(search?{search}:{})};
    lastRequest.current=request;setLoading(true);setError('');
    try{
      const result=await loadPage(request,controller.signal);
      if(controller.signal.aborted)return;
      if(result.objectId!==objectId||result.revision!==revision)throw new Error('本体定义已变化，请刷新本体定义后重新读取。');
      const returned=result.localData?.files.find(value=>value.taskId===file.taskId&&value.fileId===file.fileId);
      if(!returned||returned.sha256!==file.sha256)throw new Error('分页来源与当前文件不一致，请重新读取。');
      if(!returned.available||returned.previewStatus!=='saved')throw new Error(returned.message);
      if(!validLocalPreviewPage(result,request))throw new Error('业务服务返回的预览分页无效，请重新读取。');
      setTable(returned.tables[0]);
    }catch(cause){if(!controller.signal.aborted)setError(cause instanceof Error?cause.message:'分页读取失败，请重试。');}
    finally{if(!controller.signal.aborted)setLoading(false);}
  }
  const rows=table.rows.filter(row=>row.row!==table.headerRow),total=table.dataRowCount??Math.max(0,table.rowCount-1),page=table.pagination;
  const change=(next:number,size=page?.pageSize??20)=>void readPage(next,size,lastRequest.current?.search??'');
  function changeSearch(value:string){setSearchDraft(value);if(searchTimer.current)clearTimeout(searchTimer.current);searchTimer.current=setTimeout(()=>{void readPage(1,page?.pageSize??20,value.trim());},300);}
  return <section className="moo-local-preview-sheet" aria-label={`${table.sheet}解析数据`} aria-busy={loading}>
    <h4>{table.sheet} · {table.dataRowCount===undefined?'解析范围 ':''}{total} 行{table.dataRowCount===undefined?'':'数据'} · {table.columnCount} 列</h4>
    <p className="moo-object-muted">{page?`${page.scope==='saved-sample'?'已保存样本':'原文件数据'}：共 ${page.totalRows} 条，本页 ${rows.length} 条`:`当前显示 ${rows.length} 行解析样本`}；表头为原文件第 {table.headerRow} 行。</p>
    {page?.scope==='saved-sample'&&<p className="moo-object-muted">历史记录未保存完整选择范围，目前仅能分页查看已保存样本。</p>}
    {loadPage&&<div className="moo-preview-search"><label>搜索全部数据行<input type="search" aria-label={`${table.sheet}搜索数据`} placeholder="输入关键字，匹配所有页" value={searchDraft} onChange={event=>changeSearch(event.target.value)} disabled={loading}/></label></div>}
    {page&&<div role="group" aria-label={`${table.sheet}数据分页`} className="moo-preview-pagination">
      <label>每页条数<NativeSelect aria-label={`${table.sheet}每页条数`} value={String(page.pageSize)} disabled={loading||!loadPage} onChange={event=>change(1,Number(event.target.value))}>{[20,50,100].map(size=><option key={size} value={size}>{size} 条</option>)}</NativeSelect></label>
      <span role="status">第 {page.page} / {page.totalPages} 页</span>
      <div><button type="button" aria-label={`${table.sheet}首页`} disabled={loading||!loadPage||page.page<=1} onClick={()=>change(1)}>首页</button><button type="button" aria-label={`${table.sheet}上一页`} disabled={loading||!loadPage||page.page<=1} onClick={()=>change(page.page-1)}>上一页</button><button type="button" aria-label={`${table.sheet}下一页`} disabled={loading||!loadPage||page.page>=page.totalPages} onClick={()=>change(page.page+1)}>下一页</button><button type="button" aria-label={`${table.sheet}末页`} disabled={loading||!loadPage||page.page>=page.totalPages} onClick={()=>change(page.totalPages)}>末页</button></div>
    </div>}
    {loading?<p role="status">正在读取分页数据…</p>:error?<div role="alert" className="moo-object-error"><p>{error}</p><button type="button" onClick={()=>{const request=lastRequest.current;if(request)change(request.page,request.pageSize);}}>重试此页</button></div>:rows.length?<div className="moo-object-table-wrap moo-local-preview-table"><table className="moo-object-table"><thead><tr><th>原文件行号</th>{table.columns.map(column=><th key={column.column}>{column.name||`第 ${column.column} 列`}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.row}><td>{row.row}</td>{previewRowValues(table,row).map((value,index)=><td key={index}>{value}</td>)}</tr>)}</tbody></table></div>:<p role="status">{total===0?'该工作表没有数据行，仅含表头或预留空白行。':'原文件有数据，但当前保存的样本未包含数据行。'}</p>}
  </section>;
}
