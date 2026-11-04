// Untrusted document parsing is isolated from the HTTP event loop and time/memory bounded.
import {parentPort,workerData} from 'node:worker_threads';
import {posix} from 'node:path';
import yauzl from 'yauzl';
import {XMLParser,XMLValidator} from 'fast-xml-parser';
import {parse as parseCsv} from 'csv-parse/sync';
const {format,limits:L}=workerData,bytes=Buffer.from(workerData.bytes);
const fail=(message,code='PARSE_FAILED')=>{throw Object.assign(new Error(message),{code});};
const limit=(ok,message)=>{if(!ok)fail(message,'PARSE_LIMIT');};
const utf8=data=>{try{return new TextDecoder('utf-8',{fatal:true}).decode(data);}catch{fail('文件不是有效的 UTF-8 文本。');}};
const list=value=>value===undefined?[]:Array.isArray(value)?value:[value];
const availableSheets=[];
function xml(data,ordered=false){
  const text=utf8(data);if(/<!DOCTYPE|<!ENTITY/i.test(text))fail('文档包含不支持的 XML 实体。');
  if(XMLValidator.validate(text)!==true)fail('文档 XML 损坏。');
  return new XMLParser({ignoreAttributes:false,attributeNamePrefix:'@',removeNSPrefix:true,parseTagValue:false,parseAttributeValue:false,trimValues:false,preserveOrder:ordered,processEntities:true}).parse(text);
}
async function archive(){
  if(bytes.subarray(0,8).equals(Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1])))fail('不支持加密或旧版二进制 Office 文档，请另存为未加密的 XLSX 或 DOCX。','UNSUPPORTED_ENCRYPTION');
  if(bytes[0]!==0x50||bytes[1]!==0x4b)fail('文件不是有效的 Office 压缩文档，可能已加密或损坏。');
  return await new Promise((resolve,reject)=>yauzl.fromBuffer(bytes,{lazyEntries:true,validateEntrySizes:true,strictFileNames:true},(err,zip)=>{
    if(err)return reject(err);const parts=new Map();let expanded=0,entries=0,finished=false;
    const abort=error=>{if(finished)return;finished=true;zip.close();reject(error);};
    zip.on('error',abort);zip.on('end',()=>{if(!finished){finished=true;resolve(parts);}});
    zip.on('entry',entry=>{
      try{
        limit(++entries<=L.archiveEntries,'压缩包条目过多。');
        if(entry.generalPurposeBitFlag&1)fail('不支持加密文件。','UNSUPPORTED_ENCRYPTION');
        if(entry.fileName.startsWith('/')||entry.fileName.split('/').includes('..')||parts.has(entry.fileName))fail('压缩包路径或重复条目无效。');
        limit(entry.uncompressedSize<=L.expandedBytes&&expanded+entry.uncompressedSize<=L.expandedBytes,'压缩包解压后超过32 MiB。');
        if(entry.fileName.endsWith('/')){zip.readEntry();return;}
        zip.openReadStream(entry,(error,stream)=>{
          if(error)return abort(error);const chunks=[];let actual=0;
          stream.on('error',abort);stream.on('data',chunk=>{actual+=chunk.length;expanded+=chunk.length;if(expanded>L.expandedBytes){stream.destroy();abort(Object.assign(new Error('压缩包实际展开超过32 MiB。'),{code:'PARSE_LIMIT'}));}else chunks.push(chunk);});
          stream.on('end',()=>{if(finished)return;if(actual!==entry.uncompressedSize)return abort(new Error('解压大小不符。'));parts.set(entry.fileName,Buffer.concat(chunks));zip.readEntry();});
        });
      }catch(error){abort(error);}
    });zip.readEntry();
  }));
}
function table(sheet,rows){
  limit(rows.length<=L.rows,'表格行数超过10000。');const columns=Math.max(0,...rows.map(row=>row.values.length));
  limit(columns<=L.columns&&rows.length*columns<=L.cells,`表格超过${L.cells}个单元格或${L.columns}列。`);
  let textSize=0;for(const row of rows)for(const value of row.values){textSize+=value.length;limit(textSize<=L.tableText,`表格提取文本超过${L.tableText}字符。`);}
  if(!rows.length||!columns)fail('没有可读取的表格内容。','UNSUPPORTED_CONTENT');
  availableSheets.push({sheet,firstRow:rows[0].row,lastRow:rows.at(-1).row,columns});
  const selection=workerData.selections?.find(s=>s.sheet===sheet);
  if(workerData.selections?.length&&!selection)return null;
  const start=selection?.columnStart??1,end=selection?.columnEnd??columns;
  if(selection){
    if(![selection.headerRow,selection.rowStart,selection.rowEnd,start,end].every(Number.isSafeInteger)||selection.headerRow<1||selection.rowStart<=selection.headerRow||selection.rowEnd<selection.rowStart||selection.rowEnd>rows.at(-1).row||!rows.some(row=>row.row===selection.headerRow)||start<1||end<start||end>columns)fail('表头或有效范围不属于原始文件。');
    rows=rows.filter(row=>row.row===selection.headerRow||row.row>=selection.rowStart&&row.row<=selection.rowEnd).map(row=>({row:row.row,values:row.values.slice(0,end).map((value,i)=>i<start-1?'':value)}));
  }
  const header=rows[0],data=rows.slice(1),profiles=[];
  for(let c=start-1;c<end;c++){
    const values=data.map(row=>row.values[c]??'').filter(v=>v!==''),types={};
    for(const value of values){const type=/^(true|false)$/i.test(value)?'boolean':/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value)?'number':/^\d{4}-\d\d-\d\d(?:T|$)/.test(value)?'date':'string';types[type]=(types[type]??0)+1;}
    profiles.push({column:c+1,name:header.values[c]??'',nonEmpty:values.length,distinct:new Set(values).size,types});
  }
  const populated=data.filter(row=>row.values.slice(start-1,end).some(value=>value.trim()!=='')),samples=workerData.nonEmptyPreview?[header,...populated]:rows;
  if(workerData.persistRows)return {sheet,headerRow:header.row,columnStart:start,rowCount:rows.length,dataRowCount:populated.length,columnCount:end-start+1,sampledRows:rows.length,sampleLimit:rows.length,rows,columns:profiles};
  if(workerData.previewPage&&(!workerData.previewPage.sheet||workerData.previewPage.sheet===sheet)){
    const {page,pageSize}=workerData.previewPage,totalPages=Math.max(1,Math.ceil(populated.length/pageSize));
    if(page>totalPages)fail('页码超出此工作表的数据范围，请返回第一页。','PREVIEW_PAGE_RANGE');
    const pageRows=[header,...populated.slice((page-1)*pageSize,page*pageSize)];
    return {sheet,headerRow:header.row,columnStart:start,rowCount:rows.length,dataRowCount:populated.length,columnCount:end-start+1,sampledRows:pageRows.length,sampleLimit:pageSize+1,rows:pageRows,columns:profiles,pagination:{page,pageSize,totalRows:populated.length,totalPages,scope:'original'}};
  }
  return {sheet,headerRow:header.row,columnStart:start,rowCount:rows.length,dataRowCount:populated.length,columnCount:end-start+1,sampledRows:Math.min(samples.length,L.sampleRows),sampleLimit:L.sampleRows,rows:samples.slice(0,L.sampleRows),columns:profiles};
}
function columnIndex(reference){const letters=/^([A-Z]+)[1-9][0-9]*$/.exec(reference)?.[1];if(!letters)fail('单元格坐标无效。');let value=0;for(const char of letters)value=value*26+char.charCodeAt(0)-64;limit(value<=L.columns,'单元格列坐标超限。');return value-1;}
function texts(value){if(value===undefined)return '';if(typeof value==='string'||typeof value==='number')return String(value);if(Array.isArray(value))return value.map(texts).join('');return Object.entries(value).filter(([key])=>!key.startsWith('@')).map(([key,v])=>key==='t'||key==='#text'?texts(v):typeof v==='object'?texts(v):'').join('');}
/** Builtin Excel number formats that render a date or time. */
const BUILTIN_TIME_FORMATS=new Set([18,19,20,21,45,46,47]);
const BUILTIN_DATE_FORMATS=new Set([14,15,16,17,22,27,28,29,30,31,32,33,34,35,36,50,51,52,53,54,55,56,57,58]);
/** Date detection ignores literals/brackets so a quoted "m" or [Red] cannot fake a date. */
function dateFormatKind(code){const plain=String(code).replace(/"[^"]*"/g,'').replace(/\\./g,'').replace(/\[[^\]]*\]/g,'').replace(/general/gi,'');if(/[ymd]/i.test(plain))return 'date';if(/[hs]/i.test(plain))return 'time';return undefined;}
/** Excel serial to ISO text; the 1900 system keeps its leap-day offset, 1904 is a plain epoch. */
function excelSerial(value,date1904){const n=typeof value==='number'?value:Number(value);if(!Number.isFinite(n)||n<0||n>2958465.99999)return undefined;const epoch=date1904?Date.UTC(1904,0,1):n>=60?Date.UTC(1899,11,30):Date.UTC(1899,11,31);const moment=new Date(epoch+Math.round(n*86400000));if(Number.isNaN(moment.getTime()))return undefined;const iso=moment.toISOString();return iso.slice(11,19)==='00:00:00'?iso.slice(0,10):iso.slice(0,19);}
/** Time-only cells keep their time-of-day instead of becoming a 1899 date. */
function excelTime(value){const n=Number(value);if(!Number.isFinite(n)||n<0||n>1)return undefined;const seconds=Math.round((n%1)*86400)%86400,pad=part=>String(part).padStart(2,'0');return `${pad(Math.floor(seconds/3600))}:${pad(Math.floor(seconds%3600/60))}:${pad(seconds%60)}`;}
async function office(){
  const parts=await archive(),required=key=>{if(!parts.has(key))fail('Office 文档缺少必要内容。');return parts.get(key);};
  if(format==='docx'){
    const doc=xml(required('word/document.xml'),true),blocks=[];let size=0;
    const walk=nodes=>{for(const node of nodes){for(const [key,value]of Object.entries(node)){if(key===':@')continue;if(key==='p'){
      const extract=items=>items.map(item=>Object.entries(item).map(([tag,body])=>tag==='#text'?String(body):tag==='tab'?'\t':tag==='br'?'\n':Array.isArray(body)?extract(body):'').join('')).join('');
      const text=extract(value);size+=text.length;limit(size<=L.text&&blocks.length<10000,'文档文本或段落过多。');blocks.push({id:`paragraph-${blocks.length+1}`,label:`段落 ${blocks.length+1}`,text});
    }else if(Array.isArray(value))walk(value);}}};walk(doc);
    if(!blocks.some(block=>block.text.trim()))fail('文档无可提取的文本。','UNSUPPORTED_CONTENT');
    return {tables:[],blocks,availableSheets,warnings:['按正文段落顺序定位，包含表格内段落；不读取图片、批注或外部链接。']};
  }
  const book=xml(required('xl/workbook.xml')),relationships=xml(required('xl/_rels/workbook.xml.rels'));
  const sheets=list(book.workbook?.sheets?.sheet);limit(sheets.length>0&&sheets.length<=L.sheets,`工作表数量需要在1到${L.sheets}之间。`);
  const rels=list(relationships.Relationships?.Relationship),strings=parts.has('xl/sharedStrings.xml')?list(xml(parts.get('xl/sharedStrings.xml')).sst?.si).map(texts):[];
  const styles=parts.has('xl/styles.xml')?xml(parts.get('xl/styles.xml')):undefined;
  const date1904=['1','true'].includes(String(book.workbook?.workbookPr?.['@date1904']??'').toLowerCase());
  const customFormats=new Map(list(styles?.styleSheet?.numFmts?.numFmt).map(item=>[String(item['@numFmtId']??''),dateFormatKind(item['@formatCode']??'')]).filter(([,kind])=>kind));
  const dateStyles=list(styles?.styleSheet?.cellXfs?.xf).map(item=>{const id=Number(item['@numFmtId']??'0');return BUILTIN_TIME_FORMATS.has(id)?'time':BUILTIN_DATE_FORMATS.has(id)?'date':customFormats.get(String(id));});
  const tables=[];let totalCells=0,totalText=0;
  for(const sheet of sheets){
    const rel=rels.find(r=>r['@Id']===sheet['@id']);if(!rel||rel['@TargetMode']==='External')fail('工作表关系无效。');
    const target=String(rel['@Target']??''),path=target.startsWith('/')?target.slice(1):posix.normalize(posix.join('xl',target));if(!path.startsWith('xl/'))fail('工作表路径无效。');
    const doc=xml(required(path)),raw=list(doc.worksheet?.sheetData?.row),rows=[];let lastRow=0;
    for(const row of raw){const n=Number(row['@r']);limit(Number.isInteger(n)&&n>lastRow&&n<=L.rows,'行坐标超限或重复。');lastRow=n;const values=[];let previous=-1;
      for(const cell of list(row.c)){const reference=String(cell['@r']),c=columnIndex(reference);if(Number(reference.match(/[0-9]+$/)?.[0])!==n||c<=previous)fail('单元格坐标重复或不属于当前行。');previous=c;
        limit(++totalCells<=L.cells,`工作簿单元格数量超过${L.cells}。`);while(values.length<=c)values.push('');
        let value=cell['@t']==='s'?strings[Number(cell.v)]:cell['@t']==='inlineStr'?texts(cell.is):cell['@t']==='b'?(cell.v==='1'?'true':'false'):cell.v??'';
        if((cell['@t']===undefined||cell['@t']==='n')&&cell.v!==undefined){const kind=dateStyles[Number(cell['@s']??-1)];if(kind==='time'){const converted=excelTime(cell.v);if(converted!==undefined)value=converted;}else if(kind==='date'){const converted=excelSerial(cell.v,date1904);if(converted!==undefined)value=converted;}}
        if(value===undefined)fail('共享字符串引用无效。');values[c]=String(value);totalText+=values[c].length;limit(totalText<=L.tableText,`表格提取文本超过${L.tableText}字符。`);
      }rows.push({row:n,values});
    }
    if(rows.length){const result=table(String(sheet['@name']),rows);if(result)tables.push(result);}
  }
  if(!tables.length)fail('没有可读取的表格内容。','UNSUPPORTED_CONTENT');
  if(workerData.selections?.some(s=>!availableSheets.some(a=>a.sheet===s.sheet)))fail('所选工作表不存在。');
  return {tables,blocks:[],availableSheets,warnings:['统计覆盖全部已选择行；预览每表最多20行，首行为所选表头。公式只读取缓存值，不执行公式或外部链接。']};
}
async function run(){
  if(format==='csv'){
    const text=utf8(bytes);limit(text.length<=L.tableText,`CSV 文本超过${L.tableText}字符。`);
    const values=parseCsv(text,{bom:true,skip_empty_lines:false,relax_column_count:true,max_record_size:L.tableText});
    const result=table('CSV',values.map((values,index)=>({row:index+1,values})));if(!result)fail('所选 CSV 工作表不存在。');
    return {tables:[result],blocks:[],availableSheets,warnings:['统计覆盖全部已选择记录；预览最多20行，首行为所选表头。记录行号按 CSV 逻辑记录计数，字段内部换行保留。']};
  }
  if(format==='docx'||format==='xlsx')return office();
  if(bytes.subarray(0,5).toString()!=='%PDF-')fail('PDF 文件头无效。');
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loading=getDocument({data:new Uint8Array(bytes),isEvalSupported:false,useSystemFonts:false,disableFontFace:true,stopAtErrors:true,verbosity:0});
  let doc;try{
    doc=await loading.promise;limit(doc.numPages<=L.pages,'PDF 超过100页。');const blocks=[];let length=0;
    for(let page=1;page<=doc.numPages;page++){const p=await doc.getPage(page),content=await p.getTextContent();const text=content.items.filter(item=>'str'in item).map(item=>item.str+(item.hasEOL?'\n':' ')).join('').trim();length+=text.length;limit(length<=L.text,'PDF 提取文本超限。');blocks.push({id:`page-${page}`,label:`第 ${page} 页`,text});p.cleanup();}
    if(!blocks.some(b=>b.text.trim()))fail('PDF 无可提取的文本，扫描件暂不支持 OCR。','UNSUPPORTED_CONTENT');
    return {tables:[],blocks,availableSheets,warnings:['PDF 按页提取文本；阅读顺序取决于 PDF 文本层，不执行脚本或外部资源。']};
  }finally{await loading.destroy();}
}
try{parentPort.postMessage(await run());}catch(error){parentPort.postMessage({error:{code:error.name==='PasswordException'?'UNSUPPORTED_ENCRYPTION':['PARSE_LIMIT','UNSUPPORTED_CONTENT','UNSUPPORTED_ENCRYPTION','PREVIEW_PAGE_RANGE'].includes(error.code)?error.code:'PARSE_FAILED',message:error.code||error.name==='PasswordException'?error.message:'无法解析文件，文件可能已损坏或加密。'}});}
