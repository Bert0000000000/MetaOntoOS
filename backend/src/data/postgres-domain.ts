import {isIP} from 'node:net';
import {DomainError} from '../ontology/domain.ts';
import type {DataHttpField,DataPostgresColumn,DataPostgresConfig,DataPostgresSelection,DataPostgresSourceInput,DataPostgresTable} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';

const MAX_CONFIG_BYTES=16*1024, MAX_IDENTIFIER=63, PAGE_SIZE_DEFAULT=200, PAGE_SIZE_MAX=500, MAX_KEY_COLUMNS=8, MAX_CURSOR=2048;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fail=(code:string,message:string):never=>{throw new DomainError(message,422,code);};

function object(value:unknown,code:string):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail(code,'数据配置格式无效。');
  return value as Record<string,unknown>;
}
function keys(input:Record<string,unknown>,required:string[],optional:string[]=[],code='INVALID_DATA_POSTGRES_CONFIG'):void{
  if(required.some(key=>!Object.hasOwn(input,key))||Reflect.ownKeys(input).some(key=>typeof key!=='string'||![...required,...optional].includes(key)))fail(code,'数据配置包含缺失或不支持的参数。');
}
function text(value:unknown,min:number,max:number,trim=false):value is string{
  return typeof value==='string'&&value.length>=min&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value)&&(!trim||value===value.trim());
}
function metadata(input:Record<string,unknown>,code:string):void{
  if(input.requestId!==undefined&&(typeof input.requestId!=='string'||!uuid.test(input.requestId))||input.revision!==undefined&&(!Number.isSafeInteger(input.revision)||Number(input.revision)<0))fail(code,'请求标识或修订号无效。');
}
function label(input:Record<string,unknown>,code:string):{name:string;description:string;status:'active'|'disabled'}{
  if(typeof input.name!=='string'||!text(input.name.trim(),1,120)||typeof input.description!=='string'||input.description.length>2000||/[\u0000\u007f]/.test(input.description)||!['active','disabled'].includes(String(input.status)))fail(code,'请填写有效的名称、说明和状态。');
  return {name:(input.name as string).trim(),description:input.description as string,status:input.status as 'active'|'disabled'};
}

const canonicalAddress=(address:string):string=>isIP(address)===6?new URL('http://['+address+']/').hostname.slice(1,-1).toLowerCase():address;
function loopbackHost(host:string):boolean{
  const bare=isIP(host)===6?canonicalAddress(host):host;
  return isIP(bare)?bare==='127.0.0.1'||bare==='::1':bare.toLowerCase()==='localhost';
}
function validHost(host:string):boolean{
  if(isIP(host))return true;
  return /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(host);
}
function identifier(value:unknown,code:string,what:string):string{
  if(!text(value,1,MAX_IDENTIFIER,true)||value.includes('\u007f'))fail(code,what+'名称无效。');
  return value as string;
}

/** Config only accepts a host/port/database and a credential reference; it never accepts a DSN or inline password. */
export function validatePostgresConfig(value:unknown):DataPostgresConfig{
  const code='INVALID_DATA_POSTGRES_CONFIG',input=object(value,code);
  keys(input,['host','port','database','user','auth','tls'],['schema'],code);
  if(!text(input.host,1,253,true)||!validHost(input.host))fail(code,'数据库主机必须是有效的主机名或 IP 地址。');
  const host=input.host as string;
  if(!Number.isSafeInteger(input.port)||Number(input.port)<1||Number(input.port)>65535)fail(code,'数据库端口须为一至六五五三五。');
  const database=identifier(input.database,code,'数据库');
  const user=identifier(input.user,code,'用户');
  const schema=input.schema===undefined?'public':identifier(input.schema,code,'模式');
  if(/^pg_/i.test(schema)||schema.toLowerCase()==='information_schema')fail(code,'系统模式不能作为数据读取范围。');
  const auth=object(input.auth,code);keys(auth,['kind','credentialRef'],[],code);
  if(auth.kind!=='password'||!text(auth.credentialRef,1,100,true))fail(code,'请选择有效的数据库凭据引用。');
  const credentialRef=auth.credentialRef as string;
  const tls=object(input.tls,code);keys(tls,['mode'],[],code);
  if(!['disable','require','verify-full'].includes(String(tls.mode)))fail(code,'TLS 模式无效。');
  if(tls.mode==='disable'&&!loopbackHost(host))fail(code,'非本机数据库必须启用 TLS。');
  const result:DataPostgresConfig={host,port:Number(input.port),database,schema,user,auth:{kind:'password',credentialRef},tls:{mode:tls.mode as 'disable'|'require'|'verify-full'}};
  if(Buffer.byteLength(JSON.stringify(result))>MAX_CONFIG_BYTES)fail(code,'数据库来源配置超过允许大小。');
  return JSON.parse(JSON.stringify(result)) as DataPostgresConfig;
}

/** The connector type is server-assigned so a client cannot relabel an HTTP source as PostgreSQL. */
export function validatePostgresSourceInput(value:unknown):DataPostgresSourceInput{
  const code='INVALID_DATA_POSTGRES_SOURCE_INPUT',input=object(value,code);
  keys(input,['name','description','status','config'],['requestId','revision','connector'],code);metadata(input,code);
  const fields=label(input,code);
  if(input.connector!==undefined){
    const connector=object(input.connector,code);keys(connector,['type','version'],[],code);
    if(connector.type!=='postgresql'||connector.version!==1)fail(code,'数据库连接器版本无效。');
  }
  try{return {...fields,connector:{type:'postgresql',version:1},config:validatePostgresConfig(input.config)};}catch(error){if(error instanceof DomainError)fail(code,'数据库来源配置无效。');throw error;}
}

/** Structural dataset selection; table/column existence is checked against the source discovery. */
export function validatePostgresSelectionShape(value:unknown):DataPostgresSelection{
  const code='INVALID_DATA_POSTGRES_SELECTION',input=object(value,code);
  keys(input,['schema','table','keyColumns'],['pageSize'],code);
  const schema=identifier(input.schema,code,'模式'),table=identifier(input.table,code,'表');
  if(/^pg_/i.test(schema)||schema.toLowerCase()==='information_schema')fail(code,'系统模式不能作为数据读取范围。');
  if(!Array.isArray(input.keyColumns)||!input.keyColumns.length||input.keyColumns.length>MAX_KEY_COLUMNS)fail(code,'请选择一至八个主键列。');
  const keyColumns=(input.keyColumns as unknown[]).map(column=>identifier(column,code,'主键列'));
  if(new Set(keyColumns).size!==keyColumns.length)fail(code,'主键列不能重复。');
  const pageSize=input.pageSize===undefined?PAGE_SIZE_DEFAULT:input.pageSize;
  if(!Number.isSafeInteger(pageSize)||Number(pageSize)<1||Number(pageSize)>PAGE_SIZE_MAX)fail(code,'每页行数须为一至五百。');
  return {schema,table,keyColumns,pageSize:Number(pageSize)};
}

const comparableTypes=new Set(['int2','int4','int8','numeric','float4','float8','text','varchar','bpchar','uuid','date','timestamp','timestamptz','bool','name','oid']);
export function comparablePostgresType(column:Pick<DataPostgresColumn,'udtName'>):boolean{return comparableTypes.has(column.udtName);}
/** Allow-listed SQL type token used for an explicit text -> column-type parameter cast. */
export function postgresComparableSqlType(udtName:string):string{
  if(!comparableTypes.has(udtName))fail('INVALID_DATA_POSTGRES_IDENTIFIER','数据库列类型不支持有界排序。');
  return udtName;
}

/** Exact match against discovered columns; unselected table or column cannot be read. */
export function validatePostgresSelection(value:unknown,tables:DataPostgresTable[]):{selection:DataPostgresSelection;table:DataPostgresTable;columns:string[]}{
  const selection=validatePostgresSelectionShape(value),table=tables.find(item=>item.schema===selection.schema&&item.name===selection.table);
  if(!table)throw new DomainError('所选表不在来源检查发现的表范围内，请重新检查来源。',422,'INVALID_DATA_POSTGRES_SELECTION');
  if(!table.primaryKey.length)throw new DomainError('来源表没有主键，无法保证有界分页的完整性；请先在来源建立主键。',422,'DATA_POSTGRES_KEY_REQUIRED');
  for(const key of selection.keyColumns){
    const column=table.columns.find(item=>item.name===key);
    if(!column)throw new DomainError('所选主键列不存在，请重新检查来源。',422,'INVALID_DATA_POSTGRES_SELECTION');
    if(!column.comparable)throw new DomainError('所选主键列类型不支持有界分页排序。',422,'INVALID_DATA_POSTGRES_SELECTION');
  }
  if(table.primaryKey.length&&(table.primaryKey.length!==selection.keyColumns.length||table.primaryKey.some((key,index)=>selection.keyColumns[index]!==key)))throw new DomainError('所选主键列必须与来源表主键一致。',422,'INVALID_DATA_POSTGRES_SELECTION');
  return {selection,table,columns:table.columns.map(column=>column.name)};
}

function pointerColumn(path:string):string{
  if(typeof path!=='string'||!path.startsWith('/')||path.length<2||path.slice(1).includes('/'))fail('INVALID_DATA_POSTGRES_FIELDS','数据库字段路径必须是单个列名。');
  return path.slice(1).replace(/~1/g,'/').replace(/~0/g,'~');
}
/** Every selected field must read one discovered column exactly once. */
export function postgresFieldColumns(fields:DataHttpField[],table:DataPostgresTable):string[]{
  if(!Array.isArray(fields)||!fields.length||fields.length>50)fail('INVALID_DATA_POSTGRES_FIELDS','请选择一至五十个字段。');
  const selected:string[]=[];
  for(const field of fields){
    const name=pointerColumn(field.path);
    const column=table.columns.find(item=>item.name===name);
    if(!column)fail('INVALID_DATA_POSTGRES_FIELDS','所选字段不在来源检查发现的列范围内，请重新检查来源。');
    if(selected.includes(name))fail('INVALID_DATA_POSTGRES_FIELDS','同一来源列不能重复映射。');
    selected.push(name);
  }
  return selected;
}

/** Quote a PostgreSQL identifier. Names come from discovery or validated config and are always quoted. */
export function quotePostgresIdentifier(value:string):string{
  if(typeof value!=='string'||!value.length||value.length>MAX_IDENTIFIER||/[\u0000-\u001f\u007f]/.test(value))fail('INVALID_DATA_POSTGRES_IDENTIFIER','数据库标识符无效。');
  return '"'+value.replaceAll('"','""')+'"';
}

export function encodePostgresCursor(values:unknown[]):string{
  const cursor=Buffer.from(JSON.stringify(values),'utf8').toString('base64url');
  if(cursor.length>MAX_CURSOR)fail('DATA_POSTGRES_CURSOR','数据库分页游标超过允许大小。');
  return cursor;
}
export function decodePostgresCursor(cursor:string,keyCount:number):unknown[]{
  if(typeof cursor!=='string'||!cursor||cursor.length>MAX_CURSOR||!/^[A-Za-z0-9_-]+$/.test(cursor))fail('DATA_POSTGRES_CURSOR','数据库分页游标格式无效。');
  let value:unknown;try{value=JSON.parse(Buffer.from(cursor,'base64url').toString('utf8'));}catch{fail('DATA_POSTGRES_CURSOR','数据库分页游标格式无效。');}
  if(!Array.isArray(value)||value.length!==keyCount||value.some(item=>item===null||!['string','number','boolean'].includes(typeof item)||typeof item==='number'&&!Number.isFinite(item)))fail('DATA_POSTGRES_CURSOR','数据库分页游标与主键不匹配。');
  return value as unknown[];
}

/** Only an internally generated SELECT can be produced here; values stay parameterised. */
export function buildPostgresReadQuery(input:{schema:string;table:string;columns:string[];keyColumns:string[];cursor:string|null;limit:number}):{text:string;params:unknown[]}{
  if(!input.columns.length||!input.keyColumns.length||!Number.isSafeInteger(input.limit)||input.limit<1||input.limit>PAGE_SIZE_MAX+1)fail('DATA_POSTGRES_QUERY','数据库读取查询参数无效。');
  const columns=input.columns.map(quotePostgresIdentifier),keys=input.keyColumns.map(quotePostgresIdentifier);
  const params:unknown[]=input.cursor===null?[]:decodePostgresCursor(input.cursor,input.keyColumns.length);
  let text='SELECT '+columns.join(', ')+' FROM '+quotePostgresIdentifier(input.schema)+'.'+quotePostgresIdentifier(input.table);
  if(input.cursor!==null){
    if(input.keyColumns.length===1)text+=' WHERE '+keys[0]+' > $1';
    else{const placeholders=input.keyColumns.map((_column,index)=>'$'+(index+1));text+=' WHERE ('+keys.join(', ')+') > ('+placeholders.join(', ')+')';}
  }
  text+=' ORDER BY '+keys.join(', ')+' LIMIT $'+((input.cursor===null?0:input.keyColumns.length)+1)+'::int';
  params.push(input.limit);
  if(!text.startsWith('SELECT ')||text.includes('\u0000'))fail('DATA_POSTGRES_QUERY','数据库读取查询无效。');
  return {text,params};
}

/** JSON-safe raw values retain zero, false and explicit null; unsupported scalars keep a stable string form. */
export function normalizePostgresValue(value:unknown):unknown{
  if(value===null||typeof value==='string'||typeof value==='boolean')return value;
  if(typeof value==='number')return Number.isFinite(value)?value:String(value);
  if(typeof value==='bigint')return value.toString();
  if(value instanceof Date)return Number.isNaN(value.getTime())?'':value.toISOString();
  if(value instanceof Uint8Array)return Buffer.from(value).toString('base64');
  if(Array.isArray(value))return value.map(normalizePostgresValue);
  if(value&&typeof value==='object'){
    const result:Record<string,unknown>={};
    for(const [key,item] of Object.entries(value as Record<string,unknown>))result[key]=normalizePostgresValue(item);
    return result;
  }
  if(value===undefined)return null;
  return String(value);
}
export function normalizePostgresRow(value:unknown):Record<string,unknown>{
  if(!value||typeof value!=='object'||Array.isArray(value))fail('DATA_POSTGRES_ROW','数据库返回了非对象行。');
  return normalizePostgresValue(value) as Record<string,unknown>;
}
export function postgresPageBytes(records:unknown[]):number{return Buffer.byteLength(JSON.stringify(records),'utf8');}
