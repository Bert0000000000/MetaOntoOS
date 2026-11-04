import {DomainError} from '../ontology/domain.ts';
import type {
  DataDatasetSchema, DataIncrementalConfig, DataIncrementalKind,
  DataPostgresTable, DataSchemaDriftReport, DataSchemaTypeChange,
} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {postgresComparableSqlType, quotePostgresIdentifier} from './postgres-domain.ts';

const MAX_IDENTIFIER=63, MAX_INITIAL_VALUE=1024;
const kinds:DataIncrementalKind[]=['number','date','string'];
const kindTypes:Record<DataIncrementalKind,ReadonlySet<string>>={
  number:new Set(['int2','int4','int8','numeric','float4','float8','oid']),
  date:new Set(['date','timestamp','timestamptz']),
  string:new Set(['text','varchar','bpchar','uuid','name']),
};
function fail(code:string,message:string):never{throw new DomainError(message,422,code);}

function object(value:unknown,code:string):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail(code,'增量配置格式无效。');
  return value as Record<string,unknown>;
}
function keys(input:Record<string,unknown>,required:string[],optional:string[],code:string):void{
  if(required.some(key=>!Object.hasOwn(input,key))||Reflect.ownKeys(input).some(key=>typeof key!=='string'||![...required,...optional].includes(key)))fail(code,'增量配置包含缺失或不支持的参数。');
}
function text(value:unknown,min:number,max:number):value is string{
  return typeof value==='string'&&value.length>=min&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
}
function identifier(value:unknown,what:string,code:string):string{
  if(!text(value,1,MAX_IDENTIFIER))fail(code,what+'名称无效。');
  return value as string;
}

/** Shape-only validation; the discovered table is required for column/type/key admission. */
export function validateIncrementalShape(value:unknown):DataIncrementalConfig{
  const code='INVALID_DATA_INCREMENTAL_CONFIG',input=object(value,code);
  keys(input,['column','kind','initialValue','tieBreaker'],[],code);
  const column=identifier(input.column,'增量列',code),tieBreaker=identifier(input.tieBreaker,'增量对照列',code);
  if(!kinds.includes(input.kind as DataIncrementalKind))fail(code,'增量类型须为 number、date 或 string。');
  const kind=input.kind as DataIncrementalKind;
  let initialValue:string|number;
  if(kind==='number'){
    if(typeof input.initialValue!=='number'||!Number.isFinite(input.initialValue))fail(code,'数值增量起始值必须是有限数字。');
    initialValue=input.initialValue as number;
  }else if(kind==='date'){
    if(!text(input.initialValue,1,MAX_INITIAL_VALUE)||!Number.isFinite(Date.parse(input.initialValue)))fail(code,'日期增量起始值必须是可解析的日期字符串。');
    initialValue=input.initialValue as string;
  }else{
    if(!text(input.initialValue,1,MAX_INITIAL_VALUE))fail(code,'字符串增量起始值必须是一至一零二四个字符。');
    initialValue=input.initialValue as string;
  }
  return {column,kind,initialValue,tieBreaker};
}

/**
 * A watermark is only safe when it is non-null, orderable and matches the declared kind.
 * `tieBreaker` must be one of the source primary-key columns so one page boundary is unambiguous.
 */
export function validateIncrementalConfig(value:unknown,table:DataPostgresTable):DataIncrementalConfig{
  const code='INVALID_DATA_INCREMENTAL_CONFIG',config=validateIncrementalShape(value);
  const column=table.columns.find(item=>item.name===config.column);
  if(!column)fail(code,'增量列不在来源检查发现的列范围内，请重新检查来源。');
  if(column!.nullable)fail(code,'增量列必须是非空列，否则空值行会被静默跳过。');
  if(!column!.comparable)fail(code,'增量列类型不支持有界排序。');
  if(!kindTypes[config.kind].has(column!.udtName))fail(code,'增量类型与来源列的数据库类型不匹配。');
  if(!table.primaryKey.includes(config.tieBreaker))fail(code,'增量对照列必须是来源表的主键列。');
  return {...config};
}

/** Watermark first, then every remaining key column; the watermark itself is never repeated. */
export function incrementalOrderKeys(config:DataIncrementalConfig,table:DataPostgresTable):string[]{
  return [config.tieBreaker,...table.primaryKey.filter(column=>column!==config.tieBreaker)].filter(column=>column!==config.column);
}

export interface IncrementalReadSpec {
  config:DataIncrementalConfig;
  watermark:{name:string;udtName:string};
  orderKeys:{name:string;udtName:string}[];
}

export function incrementalReadSpec(value:unknown,table:DataPostgresTable):IncrementalReadSpec{
  const config=validateIncrementalConfig(value,table);
  const watermark=table.columns.find(item=>item.name===config.column)!;
  const orderKeys=incrementalOrderKeys(config,table).map(name=>{
    const column=table.columns.find(item=>item.name===name)!;
    return {name,udtName:column.udtName};
  });
  return {config,watermark:{name:watermark.name,udtName:watermark.udtName},orderKeys};
}

/** Server-owned structure baseline pinned to the dataset revision. */
export function datasetSchemaSnapshot(table:DataPostgresTable,capturedAt:string=new Date().toISOString()):DataDatasetSchema{
  return {
    schema:table.schema,table:table.name,capturedAt,
    columns:table.columns.map(column=>({...column})),
    primaryKey:[...table.primaryKey],
  };
}

function sameList(left:string[],right:string[]):boolean{
  return left.length===right.length&&left.every((value,index)=>value===right[index]);
}

export interface DriftOptions {
  acknowledgeDrift?:boolean;
  selectedColumns?:string[];
  incrementalColumn?:string|null;
  checkedAt?:string;
}

/**
 * Compare the pinned baseline with a fresh discovery.
 *
 * Critical drift (row key, watermark column, selected column removal, table loss) can never be
 * acknowledged away because the configured read itself would be wrong or impossible. Other
 * removals, type changes and required additions continue only when the caller explicitly accepts
 * them; added nullable columns are always reported but never block.
 */
export function detectPostgresDrift(
  baseline:DataDatasetSchema,
  observed:DataDatasetSchema|null,
  options:DriftOptions={},
):DataSchemaDriftReport{
  const acknowledged=options.acknowledgeDrift===true,checkedAt=options.checkedAt??new Date().toISOString();
  if(!observed)return {
    added:[],removed:baseline.columns.map(column=>column.name),typeChanged:[],
    keyChanged:{from:[...baseline.primaryKey],to:[]},blocking:true,
    reasons:['critical:source-table-missing'],checkedAt,acknowledged,observed:null,deleteDetection:'none',
  };
  const before=new Map(baseline.columns.map(column=>[column.name,column])),after=new Map(observed.columns.map(column=>[column.name,column]));
  const added=observed.columns.filter(column=>!before.has(column.name)).map(column=>column.name);
  const removed=baseline.columns.filter(column=>!after.has(column.name)).map(column=>column.name);
  const typeChanged:DataSchemaTypeChange[]=baseline.columns
    .filter(column=>after.has(column.name)&&after.get(column.name)!.udtName!==column.udtName)
    .map(column=>({column:column.name,from:column.udtName,to:after.get(column.name)!.udtName}));
  const keyChanged=sameList(baseline.primaryKey,observed.primaryKey)?null:{from:[...baseline.primaryKey],to:[...observed.primaryKey]};
  const selected=new Set(options.selectedColumns??[]);
  const protectedColumns=new Set([...baseline.primaryKey,...(options.incrementalColumn?[options.incrementalColumn]:[])]);
  const reasons:string[]=[];
  let critical=false;
  if(keyChanged){critical=true;reasons.push('critical:row-key-changed');}
  for(const name of removed){
    reasons.push('removed-column:'+name);
    if(protectedColumns.has(name)){critical=true;reasons.push('critical:key-or-watermark-column-removed:'+name);}
    else if(selected.has(name)){critical=true;reasons.push('critical:selected-column-removed:'+name);}
  }
  for(const change of typeChanged){
    reasons.push('type-changed:'+change.column+':'+change.from+'>'+change.to);
    if(protectedColumns.has(change.column)){critical=true;reasons.push('critical:key-or-watermark-type-changed:'+change.column);}
  }
  const requiredAdded=added.filter(name=>after.get(name)?.nullable===false);
  for(const name of added)reasons.push('added-column:'+name+(after.get(name)?.nullable===false?':required':''));
  const needsAcknowledgement=removed.length>0||typeChanged.length>0||requiredAdded.length>0;
  if(needsAcknowledgement)reasons.push(acknowledged?'acknowledged-structure-change':'unacknowledged-structure-change');
  const blocking=critical||(needsAcknowledgement&&!acknowledged);
  return {added,removed,typeChanged,keyChanged,blocking,reasons,checkedAt,acknowledged,observed,deleteDetection:'none'};
}

function scalar(value:unknown,what:string):string{
  if(typeof value==='string'&&value.length<=MAX_INITIAL_VALUE&&!/[\u0000-\u001f\u007f]/.test(value))return value;
  if(typeof value==='number'&&Number.isFinite(value))return String(value);
  if(typeof value==='boolean')return value?'true':'false';
  fail('INVALID_DATA_POSTGRES_POSITION',what+'无效。');
}

export interface IncrementalPositionStart {mode:'start';value:unknown}
export interface IncrementalPositionAfter {mode:'after';values:unknown[]}
export interface PostgresIncrementalQuery {
  text:string;params:string[];
  aliases:{watermark:string;keys:string[]};
}

function uniqueAlias(used:Set<string>,base:string):string{
  let name=base;
  while(used.has(name))name+='_';
  used.add(name);
  return name;
}

/**
 * One internally generated incremental SELECT. All identifiers are quoted and all values stay
 * parameterised as text and are cast to the discovered column type, so a timestamp/date never
 * round-trips through the Node time zone.
 */
export function buildPostgresIncrementalQuery(input:{
  schema:string;table:string;columns:string[];
  watermark:{name:string;udtName:string};orderKeys:{name:string;udtName:string}[];
  position:IncrementalPositionStart|IncrementalPositionAfter;limit:number;
}):PostgresIncrementalQuery{
  if(!Array.isArray(input.columns)||!input.columns.length||!Number.isSafeInteger(input.limit)||input.limit<1||input.limit>501)fail('DATA_POSTGRES_QUERY','数据库增量读取查询参数无效。');
  if(input.position.mode==='after'&&(!Array.isArray(input.position.values)||!input.position.values.length))fail('DATA_POSTGRES_QUERY','数据库增量读取位置无效。');
  const schema=quotePostgresIdentifier(input.schema),table=quotePostgresIdentifier(input.table);
  const watermark=quotePostgresIdentifier(input.watermark.name),keys=input.orderKeys.map(key=>quotePostgresIdentifier(key.name));
  const used=new Set(input.columns),aliases={watermark:uniqueAlias(used,'__metaontoos_inc_wm'),keys:input.orderKeys.map((_key,index)=>uniqueAlias(used,'__metaontoos_inc_k'+(index+1)))};
  if(input.position.mode==='after'&&input.position.values.length!==1+keys.length)fail('DATA_POSTGRES_QUERY','数据库增量读取位置与排序键不匹配。');
  const params:string[]=input.position.mode==='start'?[scalar(input.position.value,'增量起始值')]:input.position.values.map(value=>scalar(value,'增量读取位置'));
  const selected=[...input.columns.map(quotePostgresIdentifier),watermark+'::text AS '+quotePostgresIdentifier(aliases.watermark),...input.orderKeys.map((key,index)=>keys[index]+'::text AS '+quotePostgresIdentifier(aliases.keys[index]!))];
  let where='';
  if(input.position.mode==='start')where=' WHERE '+watermark+' >= $1::text::'+postgresComparableSqlType(input.watermark.udtName);
  else if(keys.length===0)where=' WHERE '+watermark+' > $1::text::'+postgresComparableSqlType(input.watermark.udtName);
  else{
    const tuple=[watermark,...keys].join(', '),placeholders=['$1::text::'+postgresComparableSqlType(input.watermark.udtName),...input.orderKeys.map((key,index)=>'$'+(index+2)+'::text::'+postgresComparableSqlType(key.udtName))].join(', ');
    where=' WHERE ('+tuple+') > ('+placeholders+')';
  }
  const order=[watermark,...keys].join(', ');
  const text='SELECT '+selected.join(', ')+' FROM '+schema+'.'+table+where+' ORDER BY '+order+' LIMIT $'+(params.length+1)+'::int';
  if(!text.startsWith('SELECT ')||text.includes('\u0000'))fail('DATA_POSTGRES_QUERY','数据库增量读取查询无效。');
  params.push(String(input.limit));
  return {text,params,aliases};
}

/** Checkpoint helpers for the dataset payload and run evidence. */
export function incrementalCheckpointValues(values:unknown[],orderKeys:number):{lastValue:string;lastKey:string[]}{
  if(values.length!==1+orderKeys)fail('DATA_POSTGRES_CURSOR','增量游标与排序键不匹配。');
  return {lastValue:scalar(values[0],'增量水位值'),lastKey:values.slice(1).map(value=>scalar(value,'增量键值'))};
}
