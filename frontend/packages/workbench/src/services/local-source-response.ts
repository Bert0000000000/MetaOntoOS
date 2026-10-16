import type {LocalSourceResult} from '../contracts/ontology-local-sources.ts';
import {isRecord} from './modeling-helpers.ts';
const text=(v:unknown):v is string=>typeof v==='string';
const count=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
const date=(v:unknown)=>text(v)&&Number.isFinite(Date.parse(v));
export function validLocalSourceResult(value:unknown,objectId?:string):value is LocalSourceResult{
  if(!isRecord(value)||!count(value.revision)||value.objectId!==(objectId??null)||!Array.isArray(value.objects)||objectId&&value.objects.length!==1)return false;
  const ids=new Set();
  return value.objects.every(object=>{
    if(!isRecord(object)||!text(object.objectId)||!object.objectId||ids.has(object.objectId)||objectId&&object.objectId!==objectId||!text(object.objectName)||!count(object.propertyCount)||!['file','system','unknown'].includes(String(object.origin))||object.createdAt!==undefined&&!date(object.createdAt)||!Array.isArray(object.files))return false;
    ids.add(object.objectId);
    const storage=object.storage;
    if(!isRecord(storage)||!text(storage.table)||!text(storage.objectKey)||!['available','unavailable'].includes(String(storage.status))||!count(storage.definitionRecords)||storage.businessRecords!==null||!Array.isArray(storage.columns)||!storage.columns.every(column=>isRecord(column)&&text(column.name)&&text(column.type)&&typeof column.nullable==='boolean')||!Array.isArray(storage.fields)||storage.fields.length!==object.propertyCount||!storage.fields.every(field=>isRecord(field)&&['id','name','key','type'].every(key=>text(field[key]))))return false;
    return object.files.every(file=>isRecord(file)&&['taskId','fileId','name','format'].every(key=>text(file[key]))&&text(file.sha256)&&/^[a-f0-9]{64}$/.test(file.sha256)&&count(file.size)&&['upload','conversation'].includes(String(file.entry))&&['saved','unavailable'].includes(String(file.previewStatus))&&date(file.adoptedAt)&&typeof file.available==='boolean'&&[file.tableSheets,file.textBlockIds].every(list=>list===undefined||Array.isArray(list)&&list.every(text))&&Array.isArray(file.excerpts)&&file.excerpts.every(block=>isRecord(block)&&text(block.label)&&text(block.text))&&Array.isArray(file.tables)&&file.tables.every(table=>isRecord(table)&&text(table.sheet)&&count(table.headerRow)&&Number(table.headerRow)>0&&count(table.columnStart)&&Number(table.columnStart)>0&&count(table.rowCount)&&(table.dataRowCount===undefined||count(table.dataRowCount)&&Number(table.dataRowCount)<=Math.max(0,Number(table.rowCount)-1))&&count(table.columnCount)&&count(table.sampledRows)&&count(table.sampleLimit)&&Array.isArray(table.columns)&&table.columns.every(column=>isRecord(column)&&count(column.column)&&Number(column.column)>0&&text(column.name))&&Array.isArray(table.rows)&&table.rows.length<=Number(table.sampleLimit)&&table.rows.every(row=>isRecord(row)&&count(row.row)&&Number(row.row)>0&&Array.isArray(row.values)&&row.values.every(text))));
  });
}
