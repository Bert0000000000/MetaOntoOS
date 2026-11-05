import {createHash} from 'node:crypto';
import {DomainError} from '../ontology/domain.ts';
import type {DataDatasetPartitioning,DataDatasetSchema,DataHttpField,DataPostgresTable} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';

/**
 * Calendar-day partitions. A partition key is a strict `YYYY-MM-DD` day and its window is
 * `[UTC 00:00 of that day, UTC 00:00 of the next day)`. Values are compared as instants parsed
 * from their stored string form: a date-only cell is midnight UTC, a timestamp with a zone keeps
 * its zone, and a timestamp without a zone is interpreted as UTC. DATE columns are therefore
 * exact; a local-midnight TIMESTAMP source can land on the neighbouring UTC day (documented
 * boundary, not silently rounded).
 */
export const PARTITION_UNIT='day' as const;
/** The hard bound for one backfill request, enforced by the API and by migration 0041. */
export const PARTITION_MAX_DAYS=31;
const DAY_MS=86_400_000,dateOnly=/^(\d{4})-(\d{2})-(\d{2})$/,keyPattern=/^\d{4}-\d{2}-\d{2}$/;

export interface PartitionWindow {key:string;start:string;endExclusive:string}

function utcDate(value:unknown,code:string,message:string):number{
  if(typeof value!=='string')throw new DomainError(message,422,code);
  const match=dateOnly.exec(value.trim());
  if(!match)throw new DomainError(message,422,code);
  const year=Number(match[1]),month=Number(match[2]),day=Number(match[3]),ms=Date.UTC(year,month-1,day),date=new Date(ms);
  if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day)throw new DomainError(message,422,code);
  return ms;
}
/** Strict calendar day; a syntactically valid but non-existent date (2026-02-30) is rejected. */
export function partitionKey(value:unknown):string{
  utcDate(value,'INVALID_PARTITION_KEY','分区键必须是有效的 YYYY-MM-DD 日期。');
  return String(value).trim();
}
export function partitionWindow(value:unknown):PartitionWindow{
  const key=partitionKey(value),start=utcDate(key,'INVALID_PARTITION_KEY','分区键必须是有效的 YYYY-MM-DD 日期。');
  return {key,start:new Date(start).toISOString(),endExclusive:new Date(start+DAY_MS).toISOString()};
}
/** Build the ordered day list for `[startDate, endDate)`; both bounds are date-only. */
export function partitionPlan(startDate:unknown,endDate:unknown):PartitionWindow[]{
  const start=utcDate(startDate,'INVALID_PARTITION_RANGE','回填起止日期必须是有效的 YYYY-MM-DD 日期。');
  const end=utcDate(endDate,'INVALID_PARTITION_RANGE','回填起止日期必须是有效的 YYYY-MM-DD 日期。');
  const days=(end-start)/DAY_MS;
  if(days<=0)throw new DomainError('回填结束日期必须晚于开始日期（结束日期不包含）。',422,'INVALID_PARTITION_RANGE');
  if(days>PARTITION_MAX_DAYS)throw new DomainError('单次回填最多覆盖 '+PARTITION_MAX_DAYS+' 天。',422,'PARTITION_RANGE_TOO_LARGE');
  return Array.from({length:days},(_item,index)=>{
    const key=new Date(start+index*DAY_MS).toISOString().slice(0,10);
    return partitionWindow(key);
  });
}
/** Deterministic UUID per (dataset, day, attempt): the same partition request is the same run. */
export function partitionRequestId(datasetId:string,key:string,attempt=0):string{
  if(typeof datasetId!=='string'||!/^[a-f0-9]{64}$/.test(datasetId))throw new DomainError('数据集标识格式无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
  if(!Number.isSafeInteger(attempt)||attempt<0||attempt>1000)throw new DomainError('分区重试次数无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
  const digest=createHash('sha256').update(JSON.stringify(['partition',datasetId,partitionKey(key),attempt])).digest('hex');
  return `${digest.slice(0,8)}-${digest.slice(8,12)}-4${digest.slice(13,16)}-8${digest.slice(17,20)}-${digest.slice(20,32)}`;
}
/** `column-N` ids are the projected column identity shared by runs, rows and the UI. */
export function partitionColumnOrdinal(columnId:unknown):number{
  if(typeof columnId!=='string'||!/^column-[1-9]\d{0,2}$/.test(columnId))throw new DomainError('分区列标识无效。',422,'PARTITION_COLUMN_UNKNOWN');
  return Number(columnId.slice('column-'.length));
}
function columnName(field:DataHttpField):string|null{
  const path=field.path;
  if(typeof path!=='string'||!path.startsWith('/')||path.slice(1).includes('/'))return null;
  return path.slice(1).replace(/~1/g,'/').replace(/~0/g,'~');
}
const temporalTypes=new Set(['date','timestamp','timestamptz']);

/**
 * The selected column must exist in the structure this save would publish and must have a
 * declared date/time type. HTTP JSON datasets declare no types (`unknown`), so partitioning them
 * is refused instead of assuming a format at read time.
 */
export function validatePartitioningStructure(partitioning:DataDatasetPartitioning,structure:{connector:'http-json'|'postgresql';fields:DataHttpField[];table?:DataPostgresTable|null;schema?:DataDatasetSchema|null}):void{
  const ordinal=partitionColumnOrdinal(partitioning.columnId),field=structure.fields[ordinal-1];
  if(!field)throw new DomainError('分区列不在当前字段投影中。',422,'PARTITION_COLUMN_UNKNOWN');
  if(structure.connector!=='postgresql')throw new DomainError('HTTP JSON 数据集没有可声明的列类型，不能启用分区；请使用日期类型的数据库列作为分区键。',422,'PARTITION_COLUMN_TYPE_UNSUPPORTED');
  const name=columnName(field);
  const columns=structure.table?.columns??structure.schema?.columns??[];
  const column=name===null?undefined:columns.find(item=>item.name===name);
  if(!column)throw new DomainError('分区列不在来源结构基线中，请重新保存数据集。',422,'PARTITION_COLUMN_UNKNOWN');
  if(!temporalTypes.has(column.udtName))throw new DomainError('分区列必须是 date、timestamp 或 timestamptz 类型。',422,'PARTITION_COLUMN_TYPE_UNSUPPORTED');
}
/** Null covers both an empty cell and an unparseable value; the caller reports them separately. */
export function partitionValueInstant(raw:string):number|null{
  const value=raw.trim();
  if(!value)return null;
  let iso:string;
  if(dateOnly.test(value))iso=value+'T00:00:00.000Z';
  else if(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value))iso=value.replace(' ','T')+'Z';
  else iso=value;
  const parsed=Date.parse(iso);
  return Number.isFinite(parsed)?parsed:null;
}
export interface PartitionFilterResult {rows:{row:number;values:string[]}[];indices:number[];kept:number;dropped:number}
/**
 * Keep only rows whose partition column falls inside the window. A configured partition must not
 * silently drop unreadable rows: the run fails with an explicit code instead of producing a
 * partial partition that looks complete.
 */
export function filterPartitionRows(rows:{row:number;values:string[]}[],ordinal:number,window:Pick<PartitionWindow,'start'|'endExclusive'>):PartitionFilterResult{
  const from=Date.parse(window.start),to=Date.parse(window.endExclusive);
  if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from)throw new DomainError('分区窗口无效。',422,'INVALID_PARTITION_KEY');
  const kept:{row:number;values:string[]}[]=[],indices:number[]=[];
  rows.forEach((row,index)=>{
    const raw=row.values[ordinal-1];
    const instant=typeof raw==='string'?partitionValueInstant(raw):null;
    if(instant===null)throw new DomainError('第 '+row.row+' 行的分区列值为空或无法解析为日期，已停止分区运行。',422,'DATA_PARTITION_VALUE_INVALID');
    if(instant>=from&&instant<to){kept.push(row);indices.push(index);}
  });
  return {rows:kept,indices,kept:kept.length,dropped:rows.length-kept.length};
}
