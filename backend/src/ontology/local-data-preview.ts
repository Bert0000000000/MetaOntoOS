import {createHash} from 'node:crypto';
import type {DataPreviewRequest,DataPreviewResult} from '../../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
import type {LocalFileSource,LocalSourceResult,LocalDataPreview,LocalPreviewFile} from '../../../frontend/packages/workbench/src/contracts/ontology-local-sources.ts';
import type {RecognitionTable} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';
import {parseRecognitionFiles} from '../recognition/parser.ts';
import {DomainError} from './domain.ts';

export interface LocalPreviewOriginal {taskId:string;fileId:string;sha256:string;bytes:Buffer}
export function validateLocalPreviewRequest(value:DataPreviewRequest):void{
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['objectId','mode','limit'].includes(key))||value.mode!=='local'||typeof value.objectId!=='string'||!value.objectId.trim()||value.objectId.length>200)throw new DomainError('本地预览请求无效。');
  if(value.limit!==undefined&&(!Number.isInteger(value.limit)||value.limit<1||value.limit>100))throw new DomainError('预览数量需要在1到100之间。');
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
/** Reads only verified saved evidence/originals; never changes recognition state or creates facts. */
export async function previewLocalData(information:LocalSourceResult,originals:LocalPreviewOriginal[],limit=19):Promise<DataPreviewResult>{
  const object=information.objects[0];if(!object)throw new DomainError('本体不存在。',404,'NOT_FOUND');
  const selected=localPreviewFiles(object.files),localData:LocalDataPreview={...object,files:[],omittedFiles:Math.max(0,object.files.length-selected.length)};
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
    if(file.previewStatus==='saved'&&(tables.length||excerpts.length)&&!unsampledRecords){
      preview.retrieval='adoption-snapshot';preview.message='读取采纳时保存的解析样本。';
    }else{
      preview.retrieval='original-attachment';
      const tableSheets=file.tableSheets??file.tables.map(table=>table.sheet);
      if(!(tableSheets.length||file.textBlockIds?.length)){preview.message='采纳记录缺少可恢复的工作表或段落关联，无法定位原始数据。';continue;}
      try{
        const parsed=(await parseRecognitionFiles([{name:file.name,base64:original.bytes.toString('base64')}],{nonEmptyPreview:true})).files[0];
        if(parsed.status!=='parsed'){preview.message=parsed.error?.message??'原始附件解析失败，请检查文件。';continue;}
        tables=parsed.tables.filter(table=>tableSheets.includes(table.sheet));
        excerpts=parsed.blocks.filter(block=>file.textBlockIds?.includes(block.id)).map(block=>({label:block.label,text:block.text.slice(0,2000)}));
        preview.message='由系统保存的原附件重新解析生成，不作为采纳时的历史快照。';
      }catch(error){preview.message=error instanceof DomainError?error.message:'原始附件暂时无法解析，请稍后重新读取。';continue;}
    }
    if(!tables.length&&!excerpts.length){preview.message='原附件中没有找到此本体关联的工作表或段落。';continue;}
    tables=tables.map(table=>limitedRows(table,limit));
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
