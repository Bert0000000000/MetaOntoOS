import {sql} from 'drizzle-orm';
import {createHash} from 'node:crypto';
import {storedDataSet,assertStoredAssetEnabled} from '../data/file-store.ts';
import {DomainError} from '../ontology/domain.ts';
import type {OntologyTransaction} from '../ontology/repository.ts';
import type {RecognitionTask} from '../../../frontend/packages/workbench/src/contracts/recognition.ts';

export interface EngineSource {sheet:string;fileId:string;originalSheet:string}
export interface EngineInput {rows:{sheet:string;row:number;values:Record<string,string|number|boolean|null>}[];headers:Record<string,string[]>;context:string;questions:unknown[];existingTypes:unknown[]}
/** Opaque, stable provenance identity; duplicate display names cannot merge files. */
export const engineSheetId=(fileId:string,sheet:string)=>sheet.slice(0,45)+'__'+createHash('sha256').update(JSON.stringify([fileId,sheet])).digest('hex');
export function engineCell(value:string,column:{name:string;types:Record<string,number>}):string|number|null{
 if(value==='')return null;
 const kinds=Object.keys(column.types??{}).filter(k=>column.types[k]>0);
 // IDs remain textual even when this particular file happens to contain only digits.
 if(!/(?:\bid\b|code|编号|编码|标识|号码)/i.test(column.name)&&kinds.length===1&&kinds[0]==='number'&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value)){
  const numeric=Number(value);if(Number.isFinite(numeric)&&Math.abs(numeric)<=Number.MAX_SAFE_INTEGER&&String(numeric)===value)return numeric;
 }
 return value;
}
export async function loadEngineInput(tx:OntologyTransaction,workspace:string,task:RecognitionTask,instructions=''):Promise<{input:EngineInput;sources:EngineSource[]}>{
 if(typeof instructions!=='string'||instructions.length>4000)throw new DomainError('分析说明最多4000字，请缩短后重试。',422,'ENGINE_CONTEXT_LIMIT');
 const input:EngineInput={rows:[],headers:{},context:instructions,questions:[],existingTypes:[]},sources:EngineSource[]=[];
 for(const file of task.files){
  if(!file.tables.length)continue;
  if(!file.dataSetId)throw new DomainError('完整解析数据集缺失。',422,'ENGINE_DATA_UNAVAILABLE');
  const dataset=await storedDataSet(tx,workspace,file.dataSetId);
  if(!dataset||dataset.sha256!==file.sha256)throw new DomainError('解析数据集不属于当前文件。',422,'ENGINE_DATA_UNAVAILABLE');
  for(const preview of file.tables){
   const table=dataset.metadata.tables.find(t=>t.sheet===preview.sheet);
   if(!table||table.scope!=='original')throw new DomainError('完整工作表数据缺失。',422,'ENGINE_DATA_UNAVAILABLE');
   const sheet=engineSheetId(file.id,table.sheet),columns=table.columns.map(c=>c.name);
   if(columns.some(c=>c.length>120))throw new DomainError('工作表列名超过120字，请调整表头后重试。',422,'ENGINE_HEADERS');
   if(new Set(columns).size!==columns.length||columns.some(c=>!c))throw new DomainError('表头重复或为空，请先调整表头。',422,'ENGINE_HEADERS');
   input.headers[sheet]=columns;sources.push({sheet,fileId:file.id,originalSheet:table.sheet});
   await assertStoredAssetEnabled(tx,workspace,dataset.id,table.sheet);
   const rows=await tx.execute(sql`select original_row as row,values from metaontoos_ontology.recognition_data_rows where workspace_id=${workspace} and dataset_id=${dataset.id} and sheet=${table.sheet} order by row_index`) as unknown as {row:number;values:string[]}[];
   if(rows.length!==table.dataRowCount)throw new DomainError('完整数据行数量与入库记录不一致。',422,'ENGINE_DATA_INCOMPLETE');
   for(const row of rows){
    if(table.columns.some(c=>String(row.values[c.column-1]??'').length>32767))throw new DomainError('单元格内容超过32767字，请调整范围后重试。',422,'ENGINE_CELL_LIMIT');
    input.rows.push({sheet,row:row.row,values:Object.fromEntries(table.columns.map(c=>[c.name,engineCell(String(row.values[c.column-1]??''),c)]))});
   }
  }
 }
 return {input,sources};
}
