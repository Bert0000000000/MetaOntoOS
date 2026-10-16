import React from 'react';
import type {LocalDataPreview} from '../../contracts/ontology-local-sources.ts';
import {ontologyPropertyTypeNames} from '../../contracts/ontology.ts';
import {previewRowValues} from './recognition/review-state';

export function LocalDataRecords({data,message}:{data:LocalDataPreview;message:string}){
  if(data.storage.status!=='available')return <p role="alert" className="moo-object-error">{message}</p>;
  return <div className="moo-local-data-preview"><p role="status">{message}</p><p className="moo-object-muted">文件解析数据仅供核对，未导入业务实例。字段与原始行号按关联文件展示。</p>
    {data.omittedFiles>0&&<p className="moo-object-muted">展示最近 4 份关联文件，另有 {data.omittedFiles} 份来源未在本次展开。</p>}
    {!data.files.length&&<><h3>已保存的本体字段</h3>{data.storage.fields.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>字段名称</th><th>字段编码</th><th>数据类型</th><th>必填</th></tr></thead><tbody>{data.storage.fields.map(field=><tr key={field.id}><td>{field.name}</td><td>{field.key}</td><td>{ontologyPropertyTypeNames[field.type]??field.type}</td><td>{field.required?'是':'否'}</td></tr>)}</tbody></table></div>:<p>尚未定义本体字段。</p>}</>}
    {data.files.map(file=><article className="moo-modeling-card" key={JSON.stringify([file.taskId,file.fileId])}><div className="moo-modeling-card-heading"><h3>{file.name}</h3><span className="moo-object-tag">{file.retrieval==='adoption-snapshot'?'采纳时解析样本':file.retrieval==='original-attachment'?'原文件重新解析':'原文件不可用'}</span></div>
      {!file.available||file.previewStatus!=='saved'?<p role="alert" className="moo-object-error">{file.message}</p>:<><p className="moo-object-muted">{file.message}</p>{file.tables.map(table=>{const rows=table.rows.filter(row=>row.row!==table.headerRow),total=table.dataRowCount??Math.max(0,table.rowCount-1);return <section key={table.sheet}><h4>{table.sheet} · {table.dataRowCount===undefined?'解析范围 ':''}{total} 行{table.dataRowCount===undefined?'':'数据'} · {table.columnCount} 列</h4><p className="moo-object-muted">当前显示 {rows.length} 行解析样本；表头为原文件第 {table.headerRow} 行。</p>{rows.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>原文件行号</th>{table.columns.map(column=><th key={column.column}>{column.name||`第 ${column.column} 列`}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.row}><td>{row.row}</td>{previewRowValues(table,row).map((value,index)=><td key={index}>{value}</td>)}</tr>)}</tbody></table></div>:<p role="status">{total===0?'该工作表没有数据行，仅含表头或预留空白行。':'原文件有数据，但当前保存的样本未包含数据行。'}</p>}</section>;})}{file.excerpts.map((block,index)=><section key={index}><h4>{block.label}</h4><p className="moo-recognition-quote">{block.text}</p></section>)}</>}
    </article>)}
  </div>;
}
