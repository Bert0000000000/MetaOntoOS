import React,{useEffect,useState} from 'react';
import type {OntologySnapshot} from '../../contracts/ontology.ts';
import {ontologyPropertyTypeNames} from '../../contracts/ontology.ts';
import type {OntologyModelingService} from '../../contracts/ontology-modeling.ts';
import type {LocalSourceResult} from '../../contracts/ontology-local-sources.ts';
import {useWorkbenchUI} from '../../ui/WorkbenchUI';
import {previewRowValues} from './recognition/review-state';

export function LocalSourceInfo({snapshot,service,objectId,query}:{snapshot:OntologySnapshot;service:OntologyModelingService;objectId?:string;query:string}){
  const {Button}=useWorkbenchUI(),[result,setResult]=useState<LocalSourceResult|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const abort=new AbortController();setResult(null);setError('');setLoading(true);
    service.localSources(objectId,abort.signal).then(value=>{if(!abort.signal.aborted)setResult(value);}).catch(error=>{if(!abort.signal.aborted)setError(error instanceof Error?error.message:'读取本地本体库失败。');}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    return ()=>abort.abort();
  },[service,objectId,snapshot.revision,attempt]);
  return <section className="moo-local-source-section" aria-label="本地本体数据库"><div className="moo-object-section-heading"><div><h2>本地本体数据库</h2><p className="moo-object-muted">查看已入库的本体、字段及实际存储表信息。</p></div><Button variant="outline" size="sm" disabled={loading} onClick={()=>setAttempt(value=>value+1)}>刷新本地表信息</Button></div>{loading&&<p role="status">正在读取本地本体库…</p>}{error&&<p role="alert" className="moo-object-error">{error}</p>}{!loading&&result&&<LocalSourceCards snapshot={snapshot} result={result} objectId={objectId} query={query}/>}</section>;
}

export function LocalSourceCards({snapshot,result,objectId,query}:{snapshot:OntologySnapshot;result:LocalSourceResult;objectId?:string;query:string}){
  if(result.revision!==snapshot.revision||result.objectId!==(objectId??null)||result.objects.some(object=>!snapshot.model.working.objects.some(item=>item.id===object.objectId)||objectId&&object.objectId!==objectId))return <p role="alert" className="moo-object-error">本地表信息与当前本体不一致，请刷新本体定义后重试。</p>;
  const search=query.trim().toLowerCase(),objects=result.objects.filter(object=>`${object.objectName} ${object.storage.objectKey} ${object.storage.table} ${object.files.map(file=>file.name).join(' ')}`.toLowerCase().includes(search));
  return <div className="moo-local-source-list">{!objects.length&&<p className="moo-object-muted">{search?'没有匹配的本地本体表信息。':'当前范围暂无已入库的本体。'}</p>}{objects.map(object=><article className="moo-modeling-card moo-local-source-card" key={object.objectId}>
    <div className="moo-modeling-card-heading"><h3>{object.objectName}</h3><span className="moo-object-tag">{object.origin==='file'?'文件识别创建':object.origin==='system'?'系统创建':'本地保存'}</span></div>
    <div className="moo-modeling-metadata"><span>数据库：平台本地本体库</span><span>本体标识：{object.storage.objectKey}</span><span>存储表：<code>{object.storage.table}</code></span><span>本体定义：{object.storage.definitionRecords} 条</span><span>本体字段：{object.propertyCount} 个</span></div>
    {object.storage.status==='unavailable'?<p role="alert" className="moo-object-error">本体定义记录暂不可读取，请刷新后重试。</p>:<>
      <p className="moo-object-muted">本体定义保存在共享表的 definition 字段中。业务实例表尚未建立，尚未登记业务记录。</p>
      <details open={Boolean(objectId)}><summary>本体字段结构 · {object.storage.fields.length} 个字段</summary>{object.storage.fields.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>字段名称</th><th>字段编码</th><th>数据类型</th><th>必填</th><th>说明</th></tr></thead><tbody>{object.storage.fields.map(field=><tr key={field.id}><td>{field.name}</td><td>{field.key}</td><td>{ontologyPropertyTypeNames[field.type]??field.type}</td><td>{field.required?'是':'否'}</td><td>{field.description||'未填写'}</td></tr>)}</tbody></table></div>:<p className="moo-object-muted">该本体尚未定义属性字段。</p>}</details>
      <details><summary>查看存储表结构</summary><p className="moo-object-muted">以下为实际存储表的列；上方本体字段保存在 definition 中。</p><div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>存储列</th><th>数据库类型</th><th>允许空值</th></tr></thead><tbody>{object.storage.columns.map(column=><tr key={column.name}><td>{column.name}</td><td>{column.type}</td><td>{column.nullable?'是':'否'}</td></tr>)}</tbody></table></div></details>
    </>}
    {object.origin==='file'&&<details><summary>原始文件追溯 · {object.files.length} 份文件</summary><p className="moo-object-muted">本次识别保存本体定义，文件解析预览用于核对来源，未自动导入业务实例。</p>{!object.files.length&&<p>已记录文件创建，历史来源预览暂不可用。</p>}{object.files.map(file=><section className="moo-local-file-trace" key={JSON.stringify([file.taskId,file.fileId])}><h4>{file.name}</h4><p className="moo-object-muted">{file.entry==='conversation'?'对话上传':'文档上传'} · {(file.size/1024).toFixed(1)} KiB · {file.available?'原文件已保存':'原文件不可用'} · 入库时间 {new Date(file.adoptedAt).toLocaleString('zh-CN')}</p>{file.available&&file.previewStatus==='unavailable'&&<p className="moo-object-muted">未保存可恢复的历史解析预览，原文件仍保留。</p>}{file.available&&file.previewStatus==='saved'&&<>{file.tables.map(table=>{const rows=table.rows.filter(row=>row.row!==table.headerRow);return <details key={table.sheet}><summary>{table.sheet} · {table.dataRowCount??Math.max(0,table.rowCount-1)} 行数据 · {table.columnCount} 列</summary><p className="moo-object-muted">表头为第 {table.headerRow} 行。以下仅展示已保存的 {rows.length} 行解析样本。</p><div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>原文件行号</th>{table.columns.map(column=><th key={column.column}>{column.name||`第 ${column.column} 列`}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.row}><td>{row.row}</td>{previewRowValues(table,row).map((value,index)=><td key={index}>{value}</td>)}</tr>)}</tbody></table></div></details>;})}{file.excerpts.map((block,index)=><details key={index}><summary>{block.label}</summary><p className="moo-recognition-quote">{block.text}</p></details>)}</>}</section>)}</details>}
  </article>)}</div>;
}
