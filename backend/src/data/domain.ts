import {DomainError} from '../ontology/domain.ts';
import {evaluateAccess,normalizeSharedState} from '../shared/domain.ts';
import {actorSessionAge,assertActorSession} from '../shared/actor-session.ts';
import type {RuntimeConfig} from '../config.ts';
import type {SharedState,SharedAction,AccessDecision} from '../../../frontend/packages/workbench/src/contracts/shared.ts';
import type {DataAssetKind,DataAssetUpdate,DataCatalogQuery,DataColumn,DataQueryOperator,DataRowsQuery} from '../../../frontend/packages/workbench/src/contracts/data.ts';

const invalid=(message:string):never=>{throw new DomainError(message,422,'INVALID_DATA_REQUEST');};
function record(value:unknown):Record<string,unknown>{if(!value||typeof value!=='object'||Array.isArray(value))invalid('数据请求格式无效。');return value as Record<string,unknown>;}
function keys(input:Record<string,unknown>,allowed:string[]){if(Object.keys(input).some(k=>!allowed.includes(k)))invalid('数据请求包含不支持的参数。');}
function integer(value:unknown,fallback:number,max:number){if(value===undefined)return fallback;if(typeof value==='string'&&!/^[1-9][0-9]*$/.test(value))invalid('页码和每页条数必须为正整数。');const n=Number(value);if(!Number.isSafeInteger(n)||n<1||n>max||!['number','string'].includes(typeof value))invalid('页码或每页条数超出允许范围。');return n;}
export function assetIdentity(datasetId:string,kind:DataAssetKind,sheet:string):string {
  if(!/^[a-f0-9]{64}$/.test(datasetId)||!['table','document'].includes(kind)||typeof sheet!=='string'||sheet.includes('\0')||sheet.length>200||kind==='table'&&!sheet||kind==='document'&&sheet!=='')invalid('数据资产标识无效。');
  return datasetId+(kind==='document'?'.d':'.t.'+Buffer.from(sheet,'utf8').toString('base64url'));
}
export function decodeAssetIdentity(id:unknown):{datasetId:string;kind:DataAssetKind;sheet:string}{
  if(typeof id!=='string'||id.length>1500)invalid('数据资产标识无效。');
  const match=/^([a-f0-9]{64})\.(d|t\.([A-Za-z0-9_-]+))$/.exec(id as string);
  if(!match)invalid('数据资产标识无效。');
  const kind=match![2]==='d'?'document':'table',sheet=kind==='document'?'':Buffer.from(match![3]!,'base64url').toString('utf8');
  if(assetIdentity(match![1]!,kind,sheet)!==id)invalid('数据资产编码无效。');
  return {datasetId:match![1]!,kind,sheet};
}
export function catalogQuery(value:unknown):Required<Pick<DataCatalogQuery,'page'|'pageSize'|'search'>>&Pick<DataCatalogQuery,'kind'|'status'|'category'|'favorite'|'history'|'recent'|'mine'>{
  const input=record(value);keys(input,['page','pageSize','search','kind','status','category','favorite','history','recent','mine']);
  if(input.search!==undefined&&(typeof input.search!=='string'||input.search.length>200||/[\u0000-\u001f]/.test(input.search)))invalid('搜索内容过长或格式无效。');
  if(input.kind!==undefined&&!['table','document'].includes(String(input.kind)))invalid('资产类型无效。');
  if(input.status!==undefined&&!['active','disabled'].includes(String(input.status)))invalid('资产状态无效。');
  if(input.category!==undefined&&(typeof input.category!=='string'||input.category.length>60||/[\u0000-\u001f]/.test(input.category)))invalid('资产分组无效。');
  if(input.favorite!==undefined&&typeof input.favorite!=='boolean'&&!['true','false'].includes(String(input.favorite)))invalid('收藏筛选无效。');
  if(input.history!==undefined&&!['current','all'].includes(String(input.history)))invalid('版本筛选无效。');
  for(const key of ['recent','mine'] as const)if(input[key]!==undefined&&typeof input[key]!=='boolean'&&!['true','false'].includes(String(input[key])))invalid('目录视图无效。');
  return {page:integer(input.page,1,1000000),pageSize:integer(input.pageSize,25,50),search:(input.search as string|undefined)?.trim()??'',kind:input.kind as DataCatalogQuery['kind'],status:input.status as DataCatalogQuery['status'],category:(input.category as string|undefined)?.trim()||undefined,favorite:input.favorite===undefined?undefined:input.favorite===true||input.favorite==='true',history:(input.history as 'current'|'all'|undefined)??'current',recent:input.recent===undefined?undefined:input.recent===true||input.recent==='true',mine:input.mine===undefined?undefined:input.mine===true||input.mine==='true'};
}
export function operationsQuery(value:unknown):{limit:number}{
  const input=value===undefined?{}:record(value);keys(input,['limit']);
  return {limit:integer(input.limit,20,50)};
}
export function serviceCallsQuery(value:unknown):{limit:number}{
  const input=value===undefined?{}:record(value);keys(input,['limit']);
  return {limit:integer(input.limit,50,100)};
}
export function governanceQuery(value:unknown):{staleAfterHours:number}{
  const input=value===undefined?{}:record(value);keys(input,['staleAfterHours']);
  return {staleAfterHours:integer(input.staleAfterHours,24,720)};
}
export function searchText(value:unknown):string{
  if(value===undefined)return '';
  if(typeof value!=='string')return invalid('搜索内容过长或格式无效。');
  if(value.length>200||/[\u0000-\u001f]/.test(value))return invalid('搜索内容过长或格式无效。');
  return value.trim();
}
/** LIKE treats these as wildcards; a search term must match itself literally. */
export function escapeLike(value:string):string{return value.replace(/[\\%_]/g,'\\$&');}
export function rowsQuery(value:unknown):{page:number;pageSize:number;search:string}{const input=record(value);keys(input,['page','pageSize','search']);return {page:integer(input.page,1,1000000),pageSize:integer(input.pageSize,20,100),search:searchText(input.search)};}
export interface ParsedDataQuery {filters:{columnId:string;op:DataQueryOperator;value?:string}[];sort?:{columnId:string;direction:'asc'|'desc'};aggregate?:{kind:'count'|'sum'|'avg'|'min'|'max';columnId?:string};page:number;pageSize:number}
const queryOperators:DataQueryOperator[]=['eq','contains','gt','gte','lt','lte','notEmpty'],numericLiteral=/^[+-]?(\d+(\.\d*)?|\.\d+)$/;
export function dataQuery(value:unknown):ParsedDataQuery{
  const input=record(value);keys(input,['filters','sort','aggregate','page','pageSize']);
  const filters:ParsedDataQuery['filters']=[];
  if(input.filters!==undefined){
    const list=input.filters;
    if(!Array.isArray(list)||list.length>20)return invalid('过滤条件无效。');
    for(const raw of list){
      const filter=record(raw);keys(filter,['columnId','op','value']);
      const columnId=filter.columnId,op=String(filter.op),filterValue=filter.value;
      if(typeof columnId!=='string'||!columnId||columnId.length>60||!queryOperators.includes(op as DataQueryOperator))return invalid('过滤条件无效。');
      if(op==='notEmpty'){if(filterValue!==undefined)return invalid('过滤条件无效。');filters.push({columnId,op:op as DataQueryOperator});continue;}
      if(typeof filterValue!=='string'||filterValue.length>200||/[\u0000-\u001f]/.test(filterValue))return invalid('过滤值无效。');
      if(['gt','gte','lt','lte'].includes(op)&&!numericLiteral.test(filterValue.trim()))return invalid('数值过滤值无效。');
      filters.push({columnId,op:op as DataQueryOperator,value:filterValue});
    }
  }
  let sort:ParsedDataQuery['sort'];
  if(input.sort!==undefined){
    const row=record(input.sort);keys(row,['columnId','direction']);const columnId=row.columnId,direction=row.direction;
    if(typeof columnId!=='string'||!columnId||columnId.length>60||!['asc','desc'].includes(String(direction)))return invalid('排序条件无效。');
    sort={columnId,direction:direction as 'asc'|'desc'};
  }
  let aggregate:ParsedDataQuery['aggregate'];
  if(input.aggregate!==undefined){
    const row=record(input.aggregate);keys(row,['kind','columnId']);const kind=String(row.kind),columnId=row.columnId;
    if(!['count','sum','avg','min','max'].includes(kind))return invalid('聚合方式无效。');
    if(kind!=='count'&&(typeof columnId!=='string'||!columnId||columnId.length>60))return invalid('聚合列无效。');
    aggregate={kind:kind as NonNullable<ParsedDataQuery['aggregate']>['kind'],...(typeof columnId==='string'?{columnId}:{})};
  }
  return {filters,sort,aggregate,page:integer(input.page,1,1000000),pageSize:integer(input.pageSize,20,100)};
}
export function assetUpdate(value:unknown):DataAssetUpdate{
  const input=record(value);keys(input,['revision','name','description','status','category']);
  if(!Number.isSafeInteger(input.revision)||Number(input.revision)<0||typeof input.name!=='string'||!input.name.trim()||input.name.trim().length>120||input.name.includes('\0')||typeof input.description!=='string'||input.description.length>2000||input.description.includes('\0')||!['active','disabled'].includes(String(input.status)))invalid('请填写有效的资产名称、说明、状态和修订。');
  const rawCategory=input.category;if(rawCategory!==undefined&&(typeof rawCategory!=='string'||rawCategory.length>60||/[\u0000-\u001f]/.test(rawCategory)))invalid('请填写有效的资产分组。');
  return {revision:Number(input.revision),name:(input.name as string).trim(),description:input.description as string,status:input.status as DataAssetUpdate['status'],category:typeof rawCategory==='string'?rawCategory.trim():''};
}
export function visibleColumns(table:{columns:{column:number;name:string;types?:Record<string,number>}[]},hiddenFields:string[]):DataColumn[]{
  return table.columns.filter(c=>Number.isSafeInteger(c.column)&&c.column>0&&!hiddenFields.includes(c.name)&&!hiddenFields.includes('column-'+c.column))
    .map(c=>({id:'column-'+c.column,column:c.column,name:c.name,types:Object.fromEntries(Object.entries(c.types??{}).filter(([,n])=>Number.isSafeInteger(n)&&n>=0))}));
}
export function projectRows(rows:{row:number;values:string[]}[],columns:DataColumn[]):{row:number;values:string[]}[]{return rows.map(row=>({row:row.row,values:columns.map(c=>row.values[c.column-1]??'')}));}
export function dataPermission(input:SharedState,config:Pick<RuntimeConfig,'operatorId'|'principalId'|'sessionCreatedAt'|'sessionAgeMinutes'>,action:SharedAction='read'):AccessDecision{
  const state=normalizeSharedState(input);
  assertActorSession(state,config as RuntimeConfig);
  if(!state.resources.some(r=>r.id==='data'&&r.centre==='DATA'&&r.kind==='configuration'))throw new DomainError('数据资产授权尚未初始化。',503,'AUTHORIZATION_UNAVAILABLE');
  const result=evaluateAccess(state,{subjectId:config.principalId??config.operatorId,resourceId:'data',action,sessionAgeMinutes:actorSessionAge(config as RuntimeConfig)},false);
  if(result.decision!=='allow'||result.scope!=='all'||action!=='read'&&result.hiddenFields.length)throw new DomainError('当前身份没有此数据资产操作的授权。',403,'FORBIDDEN');
  return result;
}
