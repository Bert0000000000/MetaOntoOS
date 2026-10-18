import React from 'react';
import type {Dispatch,SetStateAction} from 'react';
import {useWorkbenchUI} from '../../../ui/WorkbenchUI';
import {ontologyPropertyTypeNames} from '../../../contracts/ontology.ts';
import type {RecognitionFile,RecognitionSelection,RecognitionTask} from '../../../contracts/recognition.ts';
import {recognitionRangeError,previewRowValues} from './review-state';

function defaultRange(file:RecognitionFile,sheet:RecognitionFile['availableSheets'][number]):RecognitionSelection{
 const table=file.tables.find(table=>table.sheet===sheet.sheet),headerRow=table?.headerRow??sheet.firstRow;
 return {fileId:file.id,sheet:sheet.sheet,headerRow,rowStart:headerRow+1,rowEnd:sheet.lastRow,columnStart:1,columnEnd:sheet.columns};
}

export function RecognitionParse({task,ranges,setRanges,onApply,onReparse,onRemove,selectionError='',disabled=false}:{
 task:RecognitionTask;ranges:RecognitionSelection[];setRanges:Dispatch<SetStateAction<RecognitionSelection[]>>;
 onApply:()=>void;onReparse:()=>void;onRemove?:(fileId:string)=>void;selectionError?:string;disabled?:boolean;
}){
 const {Button}=useWorkbenchUI(),rangeError=recognitionRangeError(ranges);
 const toggle=(file:RecognitionFile,sheet:RecognitionFile['availableSheets'][number],checked:boolean)=>{
  setRanges(old=>checked
   ? old.some(range=>range.fileId===file.id&&range.sheet===sheet.sheet)?old:[...old,defaultRange(file,sheet)]
   : old.filter(range=>range.fileId!==file.id||range.sheet!==sheet.sheet));
 };
 const update=(file:RecognitionFile,sheet:RecognitionFile['availableSheets'][number],key:keyof RecognitionSelection,value:number)=>{
  setRanges(old=>old.some(range=>range.fileId===file.id&&range.sheet===sheet.sheet)
   ? old.map(range=>range.fileId===file.id&&range.sheet===sheet.sheet?{...range,[key]:value}:range)
   : [...old,{...defaultRange(file,sheet),[key]:value}]);
 };
 return <section className="moo-object-card">
  <div className="moo-object-section-heading"><div><h2>解析预览与有效范围</h2><p>勾选要交给识别和后续绑定的工作表；未勾选的工作表不会进入模型输入。</p></div><span className="moo-object-tag">已选择 {ranges.length} 张工作表</span></div>
  {task.files.map(file=><article key={file.id} className="moo-recognition-file">
   <div className="moo-object-section-heading"><div><h3>{file.name}</h3><p>{file.status==='parsed'?'已解析':file.status==='unsupported'?'不支持的内容':'解析未完成'} · {(file.size/1024).toFixed(1)} KiB · {file.format.toUpperCase()}</p></div><div className="moo-object-actions">{file.status==='parse-failed'&&<Button disabled={disabled} onClick={onReparse}>重新解析原件</Button>}{onRemove&&<Button disabled={disabled||task.files.length<=1} title={task.files.length<=1?'至少保留一个文件；全部更换请新建识别':undefined} onClick={()=>onRemove(file.id)}>移除文件</Button>}</div></div>
   {file.error&&<p className="moo-object-error">{file.error.message}</p>}
   {file.warnings.map((warning,index)=><p className="moo-object-notice" key={index}>{warning}</p>)}
   {file.availableSheets.map(sheet=>{
    const range=ranges.find(range=>range.fileId===file.id&&range.sheet===sheet.sheet);
    return <fieldset key={sheet.sheet} disabled={disabled}>
     <legend><label className="moo-object-checkbox"><input type="checkbox" aria-label={`包含工作表 ${sheet.sheet}`} checked={Boolean(range)} onChange={event=>toggle(file,sheet,event.target.checked)}/> 包含工作表 {sheet.sheet}</label><span className="moo-object-muted"> 原始范围 {sheet.firstRow}–{sheet.lastRow} 行，{sheet.columns} 列</span></legend>
     {range&&<div className="moo-recognition-range">{(['headerRow','rowStart','rowEnd','columnStart','columnEnd'] as const).map((key,index)=><label key={key}>{['表头行','起始行','结束行','起始列','结束列'][index]}<input aria-label={`${file.name} ${sheet.sheet} ${['表头行','起始行','结束行','起始列','结束列'][index]}`} type="number" min="1" max={key==='headerRow'||key==='rowEnd'?sheet.lastRow:key==='columnStart'||key==='columnEnd'?sheet.columns:undefined} value={range[key]??1} onChange={event=>update(file,sheet,key,Number(event.target.value))}/></label>)}</div>}
    </fieldset>;
   })}
   {file.tables.map(table=><div key={table.sheet}>
    <p>{table.sheet} · 表头 {table.headerRow} 行 · 共 {table.rowCount} 行 / {table.columnCount} 列，展示 {table.sampledRows} 行</p>
    <div className="moo-object-table-wrap"><table className="moo-object-table"><thead><tr><th>源行</th>{table.columns.map(column=><th key={column.column}>{column.name}<small>非空 {column.nonEmpty} · 不同值 {column.distinct} · {Object.entries(column.types).map(([key,count])=>`${ontologyPropertyTypeNames[key]??key} ${count}`).join(' / ')}</small></th>)}</tr></thead><tbody>{table.rows.map(row=><tr key={row.row}><td>{row.row}</td>{previewRowValues(table,row).map((value,index)=><td key={index}>{value}</td>)}</tr>)}</tbody></table></div>
   </div>)}
   {file.availableSheets.length>0&&!file.tables.some(table=>ranges.some(range=>range.fileId===file.id&&range.sheet===table.sheet))&&ranges.some(range=>range.fileId===file.id)&&<p className="moo-object-notice">已选择的工作表还没有预览；请应用范围或重新解析原件。</p>}
   {file.blocks.map(block=><details key={block.id}><summary>{block.label}</summary><p className="moo-recognition-quote">{block.text}</p></details>)}
  </article>)}
  {(rangeError||selectionError)&&<p className="moo-object-error" role="status">{selectionError||rangeError}</p>}
  {ranges.length>0&&<Button disabled={disabled||Boolean(rangeError||selectionError)} onClick={onApply}>应用表头与范围</Button>}
  <p className="moo-object-muted">统计由已解析内容计算；模型建议需逐项核对来源，不代表正式定义。重新解析会清空未入库的候选和人工修改，已入库的本体定义保留。</p>
 </section>;
}
