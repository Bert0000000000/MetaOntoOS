import React from 'react';
import type {LocalDataPreview} from '../../contracts/ontology-local-sources.ts';
import {ontologyPropertyTypeNames} from '../../contracts/ontology.ts';
import {LocalPreviewTable,type LoadLocalPreviewPage} from './LocalPreviewTable';

export function LocalDataRecords({data,message,revision,loadPage}:{data:LocalDataPreview;message:string;revision?:number;loadPage?:LoadLocalPreviewPage}){
  if(data.storage.status!=='available')return <p role="alert" className="moo-object-error">{message}</p>;
  return <div className="moo-local-data-preview"><p role="status">{message}</p><p className="moo-object-muted">预览统一读取数据库中的文件数据，保留原始字段和行号。</p>
    {data.omittedFiles>0&&<p className="moo-object-muted">展示最近 4 份关联文件，另有 {data.omittedFiles} 份来源未在本次展开。</p>}
    {!data.files.length&&<><h3>已保存的本体字段</h3>{data.storage.fields.length?<div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>字段名称</th><th>字段编码</th><th>数据类型</th><th>必填</th></tr></thead><tbody>{data.storage.fields.map(field=><tr key={field.id}><td>{field.name}</td><td>{field.key}</td><td>{ontologyPropertyTypeNames[field.type]??field.type}</td><td>{field.required?'是':'否'}</td></tr>)}</tbody></table></div>:<p>尚未定义本体字段。</p>}</>}
    {data.files.map(file=><article className="moo-modeling-card" key={JSON.stringify([file.taskId,file.fileId])}><div className="moo-modeling-card-heading"><h3>{file.name}</h3><span className="moo-object-tag">{file.retrieval==='database'?'数据库解析数据':file.retrieval==='adoption-snapshot'?'采纳时解析样本':file.retrieval==='original-attachment'?'原文件重新解析':'原文件不可用'}</span></div>
      {!file.available||file.previewStatus!=='saved'?<p role="alert" className="moo-object-error">{file.message}</p>:<><p className="moo-object-muted">{file.message}</p>{file.tables.map(table=><LocalPreviewTable key={table.sheet} initialTable={table} file={file} objectId={data.objectId} revision={revision} loadPage={loadPage}/>)}{file.excerpts.map((block,index)=><section key={index}><h4>{block.label}</h4><p className="moo-recognition-quote">{block.text}</p></section>)}</>}
    </article>)}
  </div>;
}
