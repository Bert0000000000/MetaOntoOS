import type {DataPreviewResult} from '../contracts/ontology-modeling.ts';
import type {LocalPreviewPageRequest} from '../contracts/ontology-local-sources.ts';

/** A successful page must describe this exact source/window, including its final partial page. */
export function validLocalPreviewPage(result:DataPreviewResult,request:LocalPreviewPageRequest):boolean{
  if(!['local','published'].includes(result.mode)||result.mode==='published'&&!result.modelVersion||!result.localData)return false;
  const files=result.localData.files,target=request.target;
  if(target&&(files.length!==1||files[0].taskId!==target.taskId||files[0].fileId!==target.fileId))return false;
  return files.every(file=>{
    if(file.previewStatus!=='saved')return file.tables.length===0;
    if(target&&(file.tables.length!==1||file.tables[0].sheet!==target.sheet))return false;
    return file.tables.every(table=>{
      const page=table.pagination;
      if(!page||!Number.isSafeInteger(page.page)||page.page<1||!Number.isSafeInteger(page.pageSize)||page.pageSize<1||page.pageSize>100||page.page!==request.page||page.pageSize!==request.pageSize||!Number.isSafeInteger(page.totalRows)||page.totalRows<0||page.totalRows>Math.max(0,table.rowCount-1)||page.totalPages!==Math.max(1,Math.ceil(page.totalRows/page.pageSize))||page.page>page.totalPages||!['original','saved-sample'].includes(page.scope)||page.scope==='original'&&page.totalRows!==table.dataRowCount)return false;
      const expected=Math.min(page.pageSize,Math.max(0,page.totalRows-(page.page-1)*page.pageSize));
      if(table.rows.length!==expected+1||table.sampledRows!==table.rows.length||table.sampleLimit!==page.pageSize+1||table.rows[0]?.row!==table.headerRow)return false;
      return table.rows.slice(1).every((row,index)=>row.row>(table.rows[index]?.row??0)&&row.values.slice(table.columnStart-1,table.columnStart-1+table.columnCount).some(value=>value.trim()!==''));
    });
  });
}
