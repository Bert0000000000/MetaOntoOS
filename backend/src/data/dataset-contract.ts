import {DomainError} from '../ontology/domain.ts';
import type {
  DataContractChange, DataContractColumn, DataContractComparison, DataContractCompatPolicy,
  DataDatasetContract, DataDatasetSchema, DataHttpField, DataPostgresColumn, DataPostgresTable,
} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';

/** Old contract versions stay readable but bounded; the newest ten superseded versions are kept. */
export const CONTRACT_HISTORY_LIMIT=10;
/** A hard ceiling for one contract snapshot; source tables are already bounded elsewhere. */
export const CONTRACT_COLUMN_LIMIT=1000;

export interface DataContractSnapshot {columns:DataContractColumn[];primaryKey:string[]}

/** Never silently drop a column: a structure wider than the contract bound fails explicitly. */
function bounded<T>(columns:T[]):T[]{
  if(columns.length>CONTRACT_COLUMN_LIMIT)throw new DomainError('来源结构超过契约列数上限（'+CONTRACT_COLUMN_LIMIT+'），请缩小读取范围。',422,'DATA_CONTRACT_TOO_WIDE');
  return columns;
}

/**
 * PostgreSQL columns have no separate identity, so the column name is the id. A source rename
 * therefore appears as one removal plus one addition, which is breaking either way.
 */
export function postgresSnapshot(table:Pick<DataPostgresTable,'columns'|'primaryKey'>):DataContractSnapshot{
  return {columns:bounded(table.columns).map(column=>({id:column.name,name:column.name,type:column.udtName,nullable:column.nullable,unique:table.primaryKey.includes(column.name)})),primaryKey:[...table.primaryKey]};
}

/** The pinned R2c structure baseline is already a complete table snapshot. */
export function schemaSnapshot(schema:DataDatasetSchema):DataContractSnapshot{
  return postgresSnapshot({columns:schema.columns,primaryKey:schema.primaryKey});
}

/**
 * HTTP/JSON datasets declare no source types and no primary key. The JSON Pointer path is the
 * stable identity: a display-name change keeps the path and is a rename, while a path change is
 * a removal plus an addition. Types stay `unknown` until a typed source (PostgreSQL) declares them.
 */
export function fieldsSnapshot(fields:DataHttpField[]):DataContractSnapshot{
  return {columns:bounded(fields).map(field=>({id:field.path===''?'(root)':field.path,name:field.name,type:'unknown',nullable:true,unique:false})),primaryKey:[]};
}

/** The structure a dataset currently declares: a PostgreSQL baseline when present, else its fields. */
export function datasetStructureSnapshot(payload:{schema?:DataDatasetSchema;fields:DataHttpField[]}):DataContractSnapshot{
  return payload.schema?schemaSnapshot(payload.schema):fieldsSnapshot(payload.fields);
}

export function createContract(snapshot:DataContractSnapshot,policy:DataContractCompatPolicy,now:string):DataDatasetContract{
  return {version:1,createdAt:now,compatPolicy:policy,columns:snapshot.columns.map(column=>({...column})),primaryKey:[...snapshot.primaryKey]};
}

/** Produce the next immutable version. The previous version is moved to history by the caller. */
export function advanceContract(previous:DataDatasetContract,snapshot:DataContractSnapshot,policy:DataContractCompatPolicy,now:string,approval?:{reason:string}):DataDatasetContract{
  return {
    version:previous.version+1,createdAt:now,compatPolicy:policy,
    columns:snapshot.columns.map(column=>({...column})),primaryKey:[...snapshot.primaryKey],
    ...(approval?{approvedAt:now,approvalReason:approval.reason}:{}),
  };
}

/** Newest ten superseded versions, sorted by ascending version number. */
export function contractHistoryAfter(previous:DataDatasetContract,history:DataDatasetContract[]):DataDatasetContract[]{
  return [...history,previous].sort((left,right)=>left.version-right.version).slice(-CONTRACT_HISTORY_LIMIT);
}

function sameList(left:string[],right:string[]):boolean{
  return left.length===right.length&&left.every((value,index)=>value===right[index]);
}

function change(kind:DataContractChange['kind'],severity:DataContractChange['severity'],column:string|null,message:string,extra:{from?:string;to?:string;noted?:boolean}={}):DataContractChange{
  return {kind,severity,column,message,noted:extra.noted??false,...(extra.from!==undefined?{from:extra.from}:{}),...(extra.to!==undefined?{to:extra.to}:{})};
}

export interface CompareContractOptions {
  /** The policy in effect for this comparison; defaults to the contract's own policy. */
  policy?:DataContractCompatPolicy;
  checkedAt?:string;
  source?:DataContractComparison['source'];
}

/**
 * Compare an approved contract with an observed/declared structure.
 *
 * BREAKING: removed column, type change, nullable narrowing, primary-key change, rename (same id,
 * different name) and a required (non-null) addition.
 * COMPATIBLE: added nullable column, nullable widening, unique constraint added/removed (`noted`
 * records the reminder), and a policy change.
 *
 * Both policies accept an added nullable column without blocking. `strict` sets `noted` so the
 * addition is recorded as a reminder; `additive` treats it as auto-accepted by the policy.
 */
export function compareContract(contract:DataDatasetContract,snapshot:DataContractSnapshot,options:CompareContractOptions={}):DataContractComparison{
  const policy=options.policy??contract.compatPolicy,checkedAt=options.checkedAt??new Date().toISOString(),source=options.source??'save';
  const before=new Map(contract.columns.map(column=>[column.id,column])),after=new Map(snapshot.columns.map(column=>[column.id,column]));
  const changes:DataContractChange[]=[];
  for(const column of contract.columns)if(!after.has(column.id))changes.push(change('column-removed','BREAKING',column.name,'删除列 '+column.name));
  for(const column of snapshot.columns)if(!before.has(column.id))
    changes.push(column.nullable
      ?change('column-added','COMPATIBLE',column.name,'新增可空列 '+column.name+(policy==='strict'?'（strict 策略：记录提醒）':'（additive 策略：自动纳入）'),{noted:policy==='strict'})
      :change('column-added','BREAKING',column.name,'新增非空列 '+column.name+'（写入方需要提供值）'));
  for(const column of contract.columns){
    const next=after.get(column.id);if(!next)continue;
    if(next.name!==column.name)changes.push(change('column-renamed','BREAKING',next.name,'列改名 '+column.name+' → '+next.name,{from:column.name,to:next.name}));
    if(next.type!==column.type)changes.push(change('type-changed','BREAKING',next.name,'列 '+next.name+' 类型从 '+column.type+' 变更为 '+next.type,{from:column.type,to:next.type}));
    if(column.nullable&&!next.nullable)changes.push(change('nullable-narrowed','BREAKING',next.name,'列 '+next.name+' 由可空收窄为非空'));
    else if(!column.nullable&&next.nullable)changes.push(change('nullable-widened','COMPATIBLE',next.name,'列 '+next.name+' 由非空放宽为可空'));
    if(!column.unique&&next.unique)changes.push(change('unique-added','COMPATIBLE',next.name,'列 '+next.name+' 新增唯一约束（消费方需核对）',{noted:true}));
    else if(column.unique&&!next.unique)changes.push(change('unique-removed','COMPATIBLE',next.name,'列 '+next.name+' 移除唯一约束'));
  }
  if(!sameList(contract.primaryKey,snapshot.primaryKey))changes.push(change('primary-key-changed','BREAKING',null,'主键从 ['+contract.primaryKey.join(', ')+'] 变更为 ['+snapshot.primaryKey.join(', ')+']',{from:contract.primaryKey.join(', '),to:snapshot.primaryKey.join(', ')}));
  if(policy!==contract.compatPolicy)changes.push(change('policy-changed','COMPATIBLE',null,'兼容策略从 '+contract.compatPolicy+' 变更为 '+policy,{from:contract.compatPolicy,to:policy,noted:true}));
  const result=changes.some(item=>item.severity==='BREAKING')?'BREAKING':changes.length?'COMPATIBLE':'UNCHANGED';
  return {result,changes,checkedAt,contractVersion:contract.version,policy,source};
}

/** A single human-readable line appended to the breaking-change error returned to callers. */
export function describeContractChanges(comparison:DataContractComparison):string{
  return comparison.changes.map(item=>item.message).join('；');
}
