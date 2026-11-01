import {createHash} from 'node:crypto';
import type {DataPreviewRequest,DataPreviewResult} from '../../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
import type {LocalFileSource,LocalSourceResult,LocalDataPreview,LocalPreviewFile,LocalPreviewPageRequest} from '../../../frontend/packages/workbench/src/contracts/ontology-local-sources.ts';
import type {RecognitionTable} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import {parseRecognitionFiles} from '../recognition/parser.ts';
import {DomainError} from './domain.ts';

export interface LocalPreviewOriginal {taskId:string;fileId:string;sha256:string;bytes:Buffer}
function validatePagination(value:LocalPreviewPageRequest):void{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['page','pageSize','target','search'].includes(key))||!Number.isSafeInteger(value.page)||value.page<1||value.page>10000||!Number.isSafeInteger(value.pageSize)||value.pageSize<1||value.pageSize>100)throw new DomainError('分页页码或每页条数无效。');
  if(value.search!==undefined&&(typeof value.search!=='string'||value.search.length>200||/[\u0000-\u001f]/.test(value.search)))throw new DomainError('搜索内容过长或格式无效。',422,'INVALID_SEARCH');
  if(value.target!==undefined&&(!value.target||typeof value.target!=='object'||Array.isArray(value.target)||Object.keys(value.target).some(key=>!['taskId','fileId','sheet'].includes(key))||['taskId','fileId','sheet'].some(key=>typeof value.target![key as keyof typeof value.target]!=='string'||!value.target![key as keyof typeof value.target].trim()||value.target![key as keyof typeof value.target].length>240)))throw new DomainError('分页来源标识无效。');
}
export function validateLocalPreviewRequest(value:DataPreviewRequest):void{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['objectId','mode','limit','pagination'].includes(key))||value.mode!=='local'||typeof value.objectId!=='string'||!value.objectId.trim()||value.objectId.length>200)throw new DomainError('本地预览请求无效。');
  if(value.limit!==undefined&&(!Number.isInteger(value.limit)||value.limit<1||value.limit>100))throw new DomainError('预览数量需要在1到100之间。');
  if(value.pagination!==undefined){validatePagination(value.pagination);if(value.limit!==undefined)throw new DomainError('分页读取不能同时指定样本上限。');}
}
export function localPreviewFiles(files:LocalFileSource[]):LocalFileSource[]{
  return [...files].sort((a,b)=>b.adoptedAt.localeCompare(a.adoptedAt)||JSON.stringify([a.taskId,a.fileId]).localeCompare(JSON.stringify([b.taskId,b.fileId]))).slice(0,4);
}
function limitedRows(table:RecognitionTable,limit:number):RecognitionTable{
  const populated=table.rows.filter(row=>row.row!==table.headerRow&&row.values.slice(table.columnStart-1,table.columnStart-1+table.columnCount).some(value=>value.trim()!==''));
  const dataRowCount=table.dataRowCount??(table.rows.length===table.rowCount?populated.length:table.columns.every(column=>column.nonEmpty===0)?0:undefined);
  const rows=[...table.rows.filter(row=>row.row===table.headerRow),...populated.slice(0,limit)];
  return {...table,...(dataRowCount===undefined?{}:{dataRowCount}),rows,sampledRows:rows.length,sampleLimit:Math.min(table.sampleLimit,limit+1)};
}
function sameFullRange(saved:RecognitionTable,original:RecognitionTable):boolean{
  return saved.headerRow===original.headerRow&&saved.columnStart===original.columnStart&&saved.rowCount===original.rowCount&&saved.columnCount===original.columnCount&&JSON.stringify(saved.columns.map(column=>[column.column,column.name]))===JSON.stringify(original.columns.map(column=>[column.column,column.name]));
}
function savedSamplePage(table:RecognitionTable,{page,pageSize}:LocalPreviewPageRequest):RecognitionTable{
  const saved=limitedRows(table,table.sampleLimit),data=saved.rows.filter(row=>row.row!==saved.headerRow),totalPages=Math.max(1,Math.ceil(data.length/pageSize));
  if(page>totalPages)throw new DomainError('页码超出已保存样本的范围，请返回第一页。',422,'PREVIEW_PAGE_RANGE');
  const rows=[...saved.rows.filter(row=>row.row===saved.headerRow),...data.slice((page-1)*pageSize,page*pageSize)];
  return {...saved,rows,sampledRows:rows.length,sampleLimit:pageSize+1,pagination:{page,pageSize,totalRows:data.length,totalPages,scope:'saved-sample'}};
}
/** Reads only verified saved evidence/originals; never changes recognition state or creates facts. */
export async function previewLocalData(information:LocalSourceResult,originals:LocalPreviewOriginal[],limit=19,pagination?:LocalPreviewPageRequest):Promise<DataPreviewResult>{
  if(pagination)validatePagination(pagination);
  // This path reparses originals instead of reading stored rows, so there is nothing to filter yet.
  if(pagination?.search)throw new DomainError('搜索仅支持已入库的数据行。',422,'SEARCH_UNSUPPORTED');
  const object=information.objects[0];if(!object)throw new DomainError('本体不存在。',404,'NOT_FOUND');
  const recent=localPreviewFiles(object.files),target=pagination?.target;
  const selected=target?recent.filter(file=>file.taskId===target.taskId&&file.fileId===target.fileId&&(file.tableSheets??file.tables.map(table=>table.sheet)).includes(target.sheet)):recent;
  if(target&&!selected.length)throw new DomainError('此本体没有对应的文件工作表来源。',404,'SOURCE_NOT_FOUND');
  const localData:LocalDataPreview={...object,files:[],omittedFiles:Math.max(0,object.files.length-recent.length)};
  const result:DataPreviewResult={revision:information.revision,mode:'local',modelVersion:null,objectId:object.objectId,status:'empty',message:'该本体暂未登记业务记录，可查看已保存的字段结构。',sources:[],localData};
  if(object.storage.status!=='available')return {...result,status:'unavailable',message:'本地本体定义暂不可读取，请刷新后重试。'};
  let remaining=250000;
  for(const file of selected){
    const preview:LocalPreviewFile={...file,tables:[],excerpts:[],previewStatus:'unavailable',retrieval:'unavailable',message:'原始附件不可读取。'};
    localData.files.push(preview);
    const original=originals.find(row=>row.taskId===file.taskId&&row.fileId===file.fileId);
    if(!file.available||!original||original.sha256!==file.sha256||original.bytes.length!==file.size||createHash('sha256').update(original.bytes).digest('hex')!==file.sha256){preview.available=false;preview.message='原附件缺失或完整性校验未通过，无法展示数据。';continue;}
    let tables=file.tables,excerpts=file.excerpts;
    const unsampledRecords=tables.some(table=>table.columns.some(column=>column.nonEmpty>0)&&!limitedRows(table,limit).rows.some(row=>row.row!==table.headerRow));
    if(!pagination&&file.previewStatus==='saved'&&(tables.length||excerpts.length)&&!unsampledRecords){
      preview.retrieval='adoption-snapshot';preview.message='读取采纳时保存的解析样本。';
    }else{
      preview.retrieval='original-attachment';
      const tableSheets=target?[target.sheet]:file.tableSheets??file.tables.map(table=>table.sheet);
      if(!(tableSheets.length||file.textBlockIds?.length)){preview.message='采纳记录缺少可恢复的工作表或段落关联，无法定位原始数据。';continue;}
      try{
        const selections=file.tableSelections?.filter(selection=>tableSheets.includes(selection.sheet));
        const parsed=(await parseRecognitionFiles([{name:file.name,base64:original.bytes.toString('base64')}],{nonEmptyPreview:true,...(selections?.length?{selections}:{}),...(pagination?{previewPage:{page:pagination.page,pageSize:pagination.pageSize,...(target?{sheet:target.sheet}:{})}}:{})})).files[0];
        if(parsed.status!=='parsed'){if(parsed.error?.code==='PREVIEW_PAGE_RANGE')throw new DomainError(parsed.error.message,422,parsed.error.code);preview.message=parsed.error?.message??'原始附件解析失败，请检查文件。';continue;}
        tables=parsed.tables.filter(table=>tableSheets.includes(table.sheet));
        if(pagination&&file.tableSelections===undefined&&file.previewStatus==='saved')tables=tables.map(table=>{const saved=file.tables.find(value=>value.sheet===table.sheet);return saved&&!sameFullRange(saved,table)?savedSamplePage(saved,pagination):table;});
        excerpts=parsed.blocks.filter(block=>file.textBlockIds?.includes(block.id)).map(block=>({label:block.label,text:block.text.slice(0,2000)}));
        preview.message='由系统保存的原附件重新解析生成，不作为采纳时的历史快照。';
        if(pagination&&file.tableSelections===undefined&&!file.tables.length)preview.message+=' 历史记录仅保存工作表关联，本次按原文件关联工作表整表分页。';
        if(tables.some(table=>table.pagination?.scope==='saved-sample'))preview.message+=' 部分历史工作表未保存完整选择范围，仅展示采纳时保存的样本。';
      }catch(error){if(error instanceof DomainError&&error.code==='PREVIEW_PAGE_RANGE')throw error;preview.message=error instanceof DomainError?error.message:'原始附件暂时无法解析，请稍后重新读取。';continue;}
    }
    if(!tables.length&&!excerpts.length){preview.message='原附件中没有找到此本体关联的工作表或段落。';continue;}
    if(!pagination)tables=tables.map(table=>limitedRows(table,limit));
    const size=JSON.stringify({tables,excerpts}).length;
    if(size>remaining){preview.message='解析样本内容过大，本次无法展示此文件的数据。';continue;}
    remaining-=size;preview.tables=tables;preview.excerpts=excerpts;preview.previewStatus='saved';
  }
  if(selected.length){
    result.status=localData.files.some(file=>file.previewStatus==='unavailable')?'unavailable':localData.files.some(file=>file.tables.some(table=>table.rows.some(row=>row.row!==table.headerRow))||file.excerpts.some(block=>block.text.trim()))?'available':'empty';
    result.message=result.status==='unavailable'?'部分原文件数据暂不可读取，请查看文件反馈。':result.status==='empty'?'关联原文件可读取，但没有数据行。':'已读取关联原文件的解析数据，仅作只读预览。';
  }
  return result;
}
