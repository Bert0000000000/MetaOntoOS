import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import postgres from 'postgres';
import {DomainError} from '../ontology/domain.ts';
import type {DataHttpField,DataPostgresConfig,DataPostgresTable} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {approvedDataAddress,canonicalDataAddress,publicDataAddress,type DataNetworkPolicy} from './http-network.ts';
import {buildPostgresReadQuery,comparablePostgresType,decodePostgresCursor,encodePostgresCursor,normalizePostgresRow,postgresPageBytes,validatePostgresConfig} from './postgres-domain.ts';
import {buildPostgresIncrementalQuery} from './postgres-incremental.ts';

const CONNECT_TIMEOUT_SECONDS=5,STATEMENT_TIMEOUT_MS=5000,LOCK_TIMEOUT_MS=1000,MAX_DISCOVERED_COLUMNS=2000,MAX_DISCOVERED_TABLES=200,MAX_PAGE_BYTES=2*1024*1024;
type Address={address:string;family:number};
export interface PostgresInspection {serverVersion:string;readOnly:boolean;canRead:boolean;tables:DataPostgresTable[]}
export interface PostgresPage {records:unknown[];nextCursor:string|null;done:boolean;bytes:number}

const failure=(code:string,message:string,status=502)=>new DomainError(message,status,code);
const cancelled=()=>failure('DATA_POSTGRES_CANCELLED','数据库读取已取消。',409);
const metadataHost=(host:string)=>/^(?:metadata|instance-data)$|(?:^|\.)(?:metadata\.google\.internal|metadata\.azure\.internal|instance-data\.ec2\.internal)$/i.test(host);

/** The runtime allowlist is the only authority for a PostgreSQL destination. */
export async function resolvePostgresDestination(config:DataPostgresConfig,policy?:DataNetworkPolicy,resolver:(host:string)=>Promise<Address[]>=host=>lookup(host,{all:true,verbatim:true})):Promise<Address>{
  const target=policy?.allowedPostgresTargets?.find(entry=>entry.port===config.port&&entry.host.toLowerCase()===config.host.toLowerCase());
  if(!target)throw failure('DATA_POSTGRES_TARGET_NOT_APPROVED','数据库目标尚未由运行环境管理员批准。',422);
  if(metadataHost(config.host))throw failure('DATA_POSTGRES_TARGET_BLOCKED','数据库目标不在获准地址范围。',422);
  let resolved:Address[];
  try{resolved=isIP(config.host)?[{address:config.host,family:isIP(config.host)}]:await resolver(config.host);}catch{throw failure('DATA_POSTGRES_TARGET_BLOCKED','数据库目标地址无法解析。',422);}
  const invalid=!Array.isArray(resolved)||!resolved.length||resolved.length>32||resolved.some(item=>{
    if(!item||!isIP(item.address)||isIP(item.address)!==item.family)return true;
    const address=canonicalDataAddress(item.address);
    return target.addresses?!(target.addresses.map(canonicalDataAddress).includes(address)&&approvedDataAddress(address)):!publicDataAddress(address);
  });
  if(invalid)throw failure('DATA_POSTGRES_TARGET_BLOCKED','数据库目标不在获准地址范围。',422);
  return {address:canonicalDataAddress(resolved[0]!.address),family:resolved[0]!.family};
}

function mapError(error:unknown,signal:AbortSignal):DomainError{
  if(signal.aborted)return cancelled();
  const code=(error as {code?:string})?.code;
  if(code==='57014')return failure('DATA_POSTGRES_TIMEOUT','数据库查询超过语句时限。',504);
  if(code==='55P03')return failure('DATA_POSTGRES_LOCK_TIMEOUT','数据库对象被锁定，读取未能取得锁。',409);
  if(code==='28P01'||code==='28000')return failure('DATA_POSTGRES_AUTH_REJECTED','数据库拒绝了当前凭据。',422);
  if(code==='42501')return failure('DATA_POSTGRES_PERMISSION_DENIED','数据库用户没有所需的读取权限。',403);
  if(code==='3D000')return failure('DATA_POSTGRES_DATABASE_NOT_FOUND','数据库不存在。',422);
  if(code==='25006')return failure('DATA_POSTGRES_READ_ONLY','数据库会话处于只读模式，操作未执行。',422);
  if(['ECONNREFUSED','ENOTFOUND','EAI_AGAIN','ETIMEDOUT','ECONNRESET','CONNECT_TIMEOUT','57P01','57P03','08006','08001'].includes(code??''))return failure('DATA_POSTGRES_UNAVAILABLE','数据库暂时不可用。');
  return failure('DATA_POSTGRES_FAILED','数据库操作失败。');
}

function credential(secret:unknown):string{
  if(typeof secret!=='string'||!secret||Buffer.byteLength(secret)>4096||/[\u0000-\u001f\u007f]/.test(secret))throw failure('DATA_POSTGRES_CREDENTIAL_UNAVAILABLE','数据库凭据不可用于此连接。',422);
  return secret;
}

function sslFor(config:DataPostgresConfig):false|{rejectUnauthorized:boolean;servername?:string}{
  if(config.tls.mode==='disable')return false;
  if(config.tls.mode==='require')return {rejectUnauthorized:false};
  return {rejectUnauthorized:true,servername:config.host};
}

async function withClient<T>(config:DataPostgresConfig,policy:DataNetworkPolicy|undefined,secret:string,signal:AbortSignal,work:(sql:postgres.Sql)=>Promise<T>):Promise<T>{
  if(signal.aborted)throw cancelled();
  const target=await resolvePostgresDestination(config,policy);
  if(signal.aborted)throw cancelled();
  const client=postgres({
    host:target.address,port:config.port,database:config.database,user:config.user,password:credential(secret),
    max:1,connect_timeout:CONNECT_TIMEOUT_SECONDS,idle_timeout:1,prepare:false,onnotice:()=>{},ssl:sslFor(config),
    connection:{application_name:'metaontoos-data-connector',default_transaction_read_only:true,statement_timeout:STATEMENT_TIMEOUT_MS,lock_timeout:LOCK_TIMEOUT_MS,idle_in_transaction_session_timeout:10000},
  });
  let aborted=false,stop:(()=>void)|undefined;
  const abort=new Promise<never>((_resolve,reject)=>{stop=()=>{aborted=true;reject(cancelled());};if(signal.aborted)stop();else signal.addEventListener('abort',stop,{once:true});});
  try{
    return await Promise.race([work(client),abort]);
  }catch(error){
    if(error instanceof DomainError)throw error;
    throw mapError(error,signal);
  }finally{
    if(stop)signal.removeEventListener('abort',stop);
    // postgres.js has no per-query AbortSignal; closing terminates an in-flight read.
    await client.end({timeout:aborted?0:1}).catch(()=>{});
  }
}

interface ColumnRow {schema:string;table:string;column:string;data_type:string;udt_name:string;nullable:string;ordinal:number}
interface KeyRow {table:string;column:string;ordinal:number}

async function discover(sql:postgres.Sql,schema:string):Promise<DataPostgresTable[]>{
  const columns=await sql<ColumnRow[]>`
    select c.table_schema as "schema",c.table_name as "table",c.column_name as "column",
      c.data_type as "data_type",c.udt_name as "udt_name",c.is_nullable as "nullable",c.ordinal_position::int as "ordinal"
    from information_schema.columns c
    join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name and t.table_type='BASE TABLE'
    where c.table_schema=${schema}
    order by c.table_name,c.ordinal_position
    limit ${MAX_DISCOVERED_COLUMNS+1}`;
  if(columns.length>MAX_DISCOVERED_COLUMNS)throw failure('DATA_POSTGRES_DISCOVERY_LIMIT','来源结构超过发现上限，请缩小模式范围。',422);
  // pg_catalog keeps primary keys visible to a least-privilege reader; information_schema hides
  // constraints from roles that only hold SELECT on the table.
  const keys=await sql<KeyRow[]>`
    select c.relname as "table",a.attname as "column",s.i as "ordinal"
    from pg_catalog.pg_index i
    join pg_catalog.pg_class c on c.oid=i.indrelid
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    cross join generate_subscripts(i.indkey,1) s(i)
    join pg_catalog.pg_attribute a on a.attrelid=c.oid and a.attnum=i.indkey[s.i]
    where i.indisprimary and n.nspname=${schema}
    order by c.relname,s.i`;
  const primary=new Map<string,string[]>();
  for(const key of keys){const list=primary.get(key.table)??[];list.push(key.column);primary.set(key.table,list);}
  const tables=new Map<string,DataPostgresTable>();
  for(const column of columns){
    let table=tables.get(column.table);
    if(!table){table={schema:column.schema,name:column.table,columns:[],primaryKey:primary.get(column.table)??[]};tables.set(column.table,table);}
    table.columns.push({name:column.column,dataType:column.data_type,udtName:column.udt_name,nullable:column.nullable==='YES',ordinal:Number(column.ordinal),primaryKey:(primary.get(column.table)??[]).includes(column.column),comparable:comparablePostgresType({udtName:column.udt_name})});
  }
  if(tables.size>MAX_DISCOVERED_TABLES)throw failure('DATA_POSTGRES_DISCOVERY_LIMIT','来源表数量超过发现上限，请缩小模式范围。',422);
  return [...tables.values()];
}

/** Connectivity, read-only session and privileges plus the bounded structural discovery. */
export async function inspectPostgres(config:DataPostgresConfig,policy:DataNetworkPolicy|undefined,secret:string,signal:AbortSignal):Promise<PostgresInspection>{
  const checked=validatePostgresConfig(config);
  return withClient(checked,policy,secret,signal,async sql=>{
    const [state]=await sql<{version:string;read_only:string;usage:boolean|null}[]>`
      select current_setting('server_version') as "version",current_setting('transaction_read_only') as "read_only",
        has_schema_privilege(current_user,${checked.schema},'USAGE') as "usage"`;
    if(state?.read_only!=='on')throw failure('DATA_POSTGRES_NOT_READ_ONLY','数据库会话不是只读模式，检查未通过。',422);
    if(state.usage!==true)throw failure('DATA_POSTGRES_PERMISSION_DENIED','数据库用户没有此模式的读取权限。',403);
    const tables=await discover(sql,checked.schema);
    const [catalog]=await sql<{n:number}[]>`select count(*)::int as "n" from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace where n.nspname=${checked.schema} and c.relkind in ('r','p')`;
    if(Number(catalog?.n)>0&&!tables.length)throw failure('DATA_POSTGRES_PERMISSION_DENIED','数据库用户没有此模式中任何表的读取权限。',403);
    if(tables.length){
      // Verify SELECT without reading business rows; a missing grant is reported explicitly.
      const table=tables[0]!;
      await sql.unsafe('SELECT 1 FROM '+quoteChecked(table.schema)+'.'+quoteChecked(table.name)+' LIMIT 0');
    }
    return {serverVersion:String(state.version),readOnly:true,canRead:tables.length>0,tables};
  });
}

function quoteChecked(value:string):string{
  if(!value||value.length>63||/[\u0000-\u001f\u007f]/.test(value))throw failure('DATA_POSTGRES_IDENTIFIER','数据库标识符无效。',422);
  return '"'+value.replaceAll('"','""')+'"';
}

export interface PostgresReadInput {
  config:DataPostgresConfig;policy?:DataNetworkPolicy;
  table:{schema:string;table:string};columns:string[];keyColumns:string[];pageSize:number;
  fields:DataHttpField[];position:{index:number;cursor:string|null};
  secret?:string;beforeSend?:()=>Promise<string|undefined>;signal:AbortSignal;
}
/** One bounded keyset page. Every SQL text is generated here; callers cannot supply SQL. */
export async function readPostgresPage(input:PostgresReadInput):Promise<PostgresPage>{
  if(input.signal.aborted)throw cancelled();
  const config=validatePostgresConfig(input.config);
  if(!Number.isSafeInteger(input.position.index)||input.position.index<0||input.position.cursor!==null&&(typeof input.position.cursor!=='string'||!input.position.cursor||input.position.cursor.length>2048))throw failure('INVALID_DATA_POSTGRES_POSITION','数据库读取位置无效。',422);
  if(!Number.isSafeInteger(input.pageSize)||input.pageSize<1||input.pageSize>500)throw failure('INVALID_DATA_POSTGRES_POSITION','数据库每页行数无效。',422);
  if(!Array.isArray(input.columns)||!input.columns.length||!Array.isArray(input.keyColumns)||!input.keyColumns.length||input.keyColumns.length>8)throw failure('INVALID_DATA_POSTGRES_POSITION','数据库读取列无效。',422);
  const query=buildPostgresReadQuery({schema:input.table.schema,table:input.table.table,columns:input.columns,keyColumns:input.keyColumns,cursor:input.position.cursor,limit:input.pageSize+1});
  const resolved=input.beforeSend?await input.beforeSend():input.secret;
  if(input.signal.aborted)throw cancelled();
  const secret=credential(resolved);
  return withClient(config,input.policy,secret,input.signal,async sql=>{
    const rows=await sql.unsafe(query.text,query.params as never[]);
    const done=rows.length<=input.pageSize;
    const records=rows.slice(0,input.pageSize).map(normalizePostgresRow);
    let nextCursor:string|null=null;
    if(!done&&records.length){
      const last=records.at(-1)!;
      const values=input.keyColumns.map(column=>{
        const value=last[column];
        if(value===null||value===undefined||!['string','number','boolean'].includes(typeof value))throw failure('DATA_SOURCE_KEY_MISSING','数据库行缺少有效的分页主键值。',422);
        return value;
      });
      nextCursor=encodePostgresCursor(values);
    }
    const bytes=postgresPageBytes(records);
    if(bytes>MAX_PAGE_BYTES)throw failure('DATA_POSTGRES_RESPONSE_TOO_LARGE','数据库单页结果超过两 MiB，请缩小每页行数。',422);
    return {records,nextCursor,done,bytes};
  });
}

export interface PostgresIncrementalReadInput {
  config:DataPostgresConfig;policy?:DataNetworkPolicy;
  table:{schema:string;table:string};columns:string[];pageSize:number;
  watermark:{name:string;udtName:string};orderKeys:{name:string;udtName:string}[];
  start:{lastValue:string|number;lastKey:(string|number|boolean)[]|null};
  position:{index:number;cursor:string|null};
  secret?:string;beforeSend?:()=>Promise<string|undefined>;signal:AbortSignal;
}
export interface PostgresIncrementalPage extends PostgresPage {
  /** Last included row's watermark tuple, always as PostgreSQL text so dates never cross the Node time zone. */
  incremental:{lastValue:string;lastKey:string[]}|null;
}

/**
 * One bounded watermark page: rows strictly after the committed checkpoint (or at/after the
 * configured initial value on the first run). Order is `watermark, remaining key columns`.
 */
export async function readPostgresIncrementalPage(input:PostgresIncrementalReadInput):Promise<PostgresIncrementalPage>{
  if(input.signal.aborted)throw cancelled();
  const config=validatePostgresConfig(input.config);
  if(!Number.isSafeInteger(input.position.index)||input.position.index<0||input.position.cursor!==null&&(typeof input.position.cursor!=='string'||!input.position.cursor||input.position.cursor.length>2048))throw failure('INVALID_DATA_POSTGRES_POSITION','数据库读取位置无效。',422);
  if(!Number.isSafeInteger(input.pageSize)||input.pageSize<1||input.pageSize>500)throw failure('INVALID_DATA_POSTGRES_POSITION','数据库每页行数无效。',422);
  if(!Array.isArray(input.columns)||!input.columns.length)throw failure('INVALID_DATA_POSTGRES_POSITION','数据库读取列无效。',422);
  if(!Array.isArray(input.orderKeys)||input.orderKeys.length>7)throw failure('INVALID_DATA_POSTGRES_POSITION','数据库增量排序键无效。',422);
  const width=1+input.orderKeys.length;
  const position=input.position.cursor!==null
    ?{mode:'after' as const,values:decodePostgresCursor(input.position.cursor,width)}
    :input.start.lastKey!==null&&input.start.lastKey!==undefined
      ?{mode:'after' as const,values:[input.start.lastValue,...input.start.lastKey]}
      :{mode:'start' as const,value:input.start.lastValue};
  const query=buildPostgresIncrementalQuery({schema:input.table.schema,table:input.table.table,columns:input.columns,watermark:input.watermark,orderKeys:input.orderKeys,position,limit:input.pageSize+1});
  const resolved=input.beforeSend?await input.beforeSend():input.secret;
  if(input.signal.aborted)throw cancelled();
  const secret=credential(resolved);
  return withClient(config,input.policy,secret,input.signal,async sql=>{
    const result=await sql.unsafe(query.text,query.params as never[]);
    const done=result.length<=input.pageSize;
    const normalized=result.slice(0,input.pageSize).map(normalizePostgresRow);
    const last=normalized.at(-1);
    let incremental:{lastValue:string;lastKey:string[]}|null=null;
    if(last){
      const lastValue=last[query.aliases.watermark],lastKey=query.aliases.keys.map(alias=>last[alias]);
      if(typeof lastValue!=='string'||!lastValue||lastKey.some(value=>typeof value!=='string'||!value))throw failure('DATA_INCREMENTAL_VALUE_MISSING','增量水位列或对照键返回了空值，无法保存检查点。',422);
      incremental={lastValue,lastKey:lastKey as string[]};
    }
    const aliases=new Set([query.aliases.watermark,...query.aliases.keys]);
    const records=normalized.map(record=>{for(const alias of aliases)delete record[alias];return record;});
    const nextCursor=!done&&incremental!==null?encodePostgresCursor([incremental.lastValue,...incremental.lastKey]):null;
    if(!done&&incremental===null)throw failure('DATA_INCREMENTAL_VALUE_MISSING','增量分页缺少可保存的水位值。',422);
    const bytes=postgresPageBytes(records);
    if(bytes>MAX_PAGE_BYTES)throw failure('DATA_POSTGRES_RESPONSE_TOO_LARGE','数据库单页结果超过两 MiB，请缩小每页行数。',422);
    return {records,nextCursor,done,bytes,incremental};
  });
}
