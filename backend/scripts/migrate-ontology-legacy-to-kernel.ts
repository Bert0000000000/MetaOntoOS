/**
 * Dry-run-only migration reader for the ontology-center consolidation (Phase 2).
 *
 * Reads the frozen PostgreSQL snapshot and the kernel's model records, evaluates the plan's state
 * machine and writes a JSON + Markdown report. It never writes: PostgreSQL runs in a read-only
 * transaction and the Neo4j Query API transaction is rolled back. `--apply` is intentionally not
 * implemented — production apply needs a separately approved write path (plan §4).
 *
 * Usage:
 *   npx tsx backend/scripts/migrate-ontology-legacy-to-kernel.ts [--dry-run] [--report=<dir>] [--api-config=<file>]
 */
import {existsSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import postgres from 'postgres';
import {evaluateConsolidation,renderMigrationReport,type KernelRecordInput,type KernelViewInput,PgSourceInput} from '../src/ontology-kernel/legacy-migration.ts';

type RuntimeConfigLike={
 databaseUrl:string;workspaceId:string;operatorId:string;
 ontologyKernel?:{origin:string;username:string;password:string;namespace:string};
};

type Args={dryRun:boolean;apply:boolean;report?:string;apiConfig?:string;workspace?:string};

function parseArgs(argv:string[]):Args{
 const args:Args={dryRun:true,apply:false};
 for(const raw of argv){
  if(raw==='--dry-run')args.dryRun=true;
  else if(raw==='--apply')args.apply=true;
  else if(raw.startsWith('--report='))args.report=raw.slice('--report='.length);
  else if(raw.startsWith('--api-config='))args.apiConfig=raw.slice('--api-config='.length);
  else if(raw.startsWith('--workspace='))args.workspace=raw.slice('--workspace='.length);
  else if(raw==='--help'||raw==='-h'){printHelp();process.exit(0);}
  else throw new Error('未知参数：'+raw);
 }
 return args;
}

function printHelp():void{
 console.log('用法: npx tsx backend/scripts/migrate-ontology-legacy-to-kernel.ts [--dry-run] [--report=<dir>] [--api-config=<file>]');
 console.log('  --dry-run        默认；只读，不写任何存储');
 console.log('  --apply          本期未实现（需用户批准 dry-run 报告后另行开写路径）');
 console.log('  --report=<dir>   报告输出目录，默认 .local/migration-reports');
 console.log('  --api-config=<file> 运行配置路径；否则 METAONTOOS_API_CONFIG 或固定实例运行配置');
}

function defaultConfigPaths():string[]{
 return [
  process.env.METAONTOOS_API_CONFIG??'',
  'D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json',
  resolve(import.meta.dirname,'../.local/runtime-config.json'),
 ].filter(Boolean);
}

function loadConfig(explicit?:string):{path:string;config:RuntimeConfigLike}{
 const candidates=explicit?[explicit]:defaultConfigPaths();
 for(const path of candidates){
  if(!existsSync(path))continue;
  const config=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,'')) as RuntimeConfigLike;
  if(typeof config.databaseUrl!=='string'||typeof config.workspaceId!=='string'||typeof config.operatorId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(config.workspaceId))throw new Error('运行配置缺少 databaseUrl/workspaceId/operatorId 或格式无效。');
  return {path,config};
 }
 throw new Error('未找到运行配置（可用 --api-config 或 METAONTOOS_API_CONFIG 指定）。');
}

async function readPostgres(config:RuntimeConfigLike,workspaceId:string):Promise<{source:PgSourceInput;frozenSnapshotRevision:number|null}>{
 const sql=postgres(config.databaseUrl,{max:1,onnotice:()=>{},connection:{default_transaction_read_only:'on'}});
 try{
  const result=await sql.begin(async tx=>{
   await tx`select set_config('metaontoos.workspace_id',${workspaceId},true), set_config('metaontoos.operator_id',${config.operatorId},true)`;
   const workspaces=await tx`select revision, snapshot from metaontoos_ontology.workspaces where id=${workspaceId}`;
   if(!workspaces.length)throw new Error('工作区不存在或当前角色不可读：'+workspaceId);
   const row=workspaces[0] as {revision:string|number;snapshot:unknown};
   const intents=await tx`select revision, status, digest, (payload is not null) as payload_present from metaontoos_ontology.model_sync_intents where workspace_id=${workspaceId} order by revision`;
   const count=async(table:string)=>{
    try{const rows=await tx.unsafe('select count(*)::int as n from metaontoos_ontology.'+table+' where workspace_id=$1',[workspaceId]);return Number((rows[0] as {n:number}).n);}catch{return null;}
   };
   return {
    revision:Number(row.revision),
    snapshot:row.snapshot as PgSourceInput['snapshot'],
    pendingIntents:intents.map(intent=>({revision:Number((intent as {revision:string|number}).revision),status:String((intent as {status:string}).status),digest:(intent as {digest:string|null}).digest,payloadPresent:Boolean((intent as {payload_present:boolean}).payload_present)})),
    archived:{modelHistoryRevisions:await count('model_history'),drafts:await count('drafts'),recognitionTasks:await count('recognition_tasks')},
   };
  });
  const frozenSnapshotRevision=Number.isSafeInteger(result.snapshot?.revision)?result.snapshot.revision:null;
  return {source:{workspaceId,revision:result.revision,snapshot:result.snapshot,pendingIntents:result.pendingIntents,archived:result.archived},frozenSnapshotRevision};
 }finally{
  await sql.end({timeout:5});
 }
}

type KernelQuery=(statement:string,parameters:Record<string,unknown>)=>Promise<Record<string,unknown>[]>;

/** Read-only Neo4j Query API v2 transaction; the transaction is always rolled back. */
async function readKernel(kernel:NonNullable<RuntimeConfigLike['ontologyKernel']>,workspaceId:string):Promise<{view:KernelViewInput;definitionCache:Record<string,KernelRecordInput[]>}>{
 const base=new URL(kernel.origin).origin+'/db/neo4j/query/v2';
 const authorization='Basic '+Buffer.from(kernel.username+':'+kernel.password).toString('base64');
 const headers={Authorization:authorization,Accept:'application/json','Content-Type':'application/json'};
 const opened=await fetch(base+'/tx',{method:'POST',headers,body:'{}'});
 if(!opened.ok)throw new Error('内核读取失败：无法打开只读事务（HTTP '+opened.status+'）。');
 const body=await opened.json() as {transaction?:{id?:string}};
 const transactionId=body.transaction?.id;
 if(!transactionId)throw new Error('内核读取失败：事务标识缺失。');
 const query:KernelQuery=async(statement,parameters={})=>{
  const response=await fetch(base+'/tx/'+encodeURIComponent(transactionId),{method:'POST',headers,body:JSON.stringify({statement,parameters})});
  const result=await response.json() as {data?:{fields:string[];values:unknown[][]};errors?:unknown[]};
  if(!response.ok||result.errors?.length||!result.data)throw new Error('内核读取失败：查询被拒绝（HTTP '+response.status+'）。');
  return result.data.values.map(row=>Object.fromEntries(result.data!.fields.map((field,index)=>[field,row[index]])));
 };
 try{
  const scope={namespace:kernel.namespace,workspaceId};
  const workspaceRows=await query('MATCH (w:OntoKernelWorkspace {namespace:$namespace, workspaceId:$workspaceId}) RETURN toString(coalesce(w.lockVersion,0)) AS lockVersion',scope);
  const models=await query('MATCH (m:OntoKernelModel {namespace:$namespace, workspaceId:$workspaceId}) RETURN m.modelId AS modelId, m.version AS version, m.currentRevision AS currentRevision ORDER BY m.modelId, m.version',scope);
  const revisions=await query('MATCH (m:OntoKernelModel {namespace:$namespace, workspaceId:$workspaceId, modelId:$workspaceId})-[:HAS_REVISION]->(r:OntoKernelModelRevision {namespace:$namespace, workspaceId:$workspaceId}) RETURN r.version AS version, r.revision AS revision, r.status AS status, r.digest AS digest, r.definition AS definition ORDER BY r.version, r.revision',scope);
  const activeRows=await query('MATCH (a:OntoKernelActiveModel {namespace:$namespace, workspaceId:$workspaceId}) RETURN a.modelId AS modelId, a.version AS version, a.digest AS digest',scope);
  const records:Record<string,KernelRecordInput[]>={};
  for(const row of revisions){
   const modelId=workspaceId,version=String(row.version),key=modelId+'@'+version;
   const definitionText=typeof row.definition==='string'?row.definition:undefined;
   const definition=definitionText?JSON.parse(definitionText) as KernelRecordInput['definition']:undefined;
   const record:KernelRecordInput={revision:Number(row.revision),status:String(row.status)==='published'?'published':'draft',digest:String(row.digest),definition};
   (records[key]??=[]).push(record);
  }
  for(const key of Object.keys(records))records[key]!.sort((left,right)=>right.revision-left.revision);
  const active=activeRows.find(row=>String(row.modelId)===workspaceId);
  return {view:{namespace:kernel.namespace,workspaceId,dataRevision:String(workspaceRows[0]?.lockVersion??'0'),models:models.map(row=>({modelId:String(row.modelId),version:String(row.version),currentRevision:Number(row.currentRevision)})),active:active?{modelId:String(active.modelId),version:String(active.version),digest:String(active.digest)}:null,records},definitionCache:records};
 }finally{
  try{await fetch(base+'/tx/'+encodeURIComponent(transactionId),{method:'DELETE',headers});}catch{/* rollback is best effort; no commit was ever issued */}
 }
}

async function main():Promise<void>{
 const args=parseArgs(process.argv.slice(2));
 if(args.apply)throw Object.assign(new Error('本期未实现 --apply：迁移写路径需用户批准 dry-run 报告后另行开工（计划 §4）。'),{exitCode:2});
 const {path:configPath,config}=loadConfig(args.apiConfig);
 const workspaceId=args.workspace??config.workspaceId;
 if(workspaceId!==config.workspaceId)throw Object.assign(new Error('--workspace 与运行配置的 workspaceId 不一致；跨工作区读取不在本工具范围。'),{exitCode:2});
 if(!config.ontologyKernel)throw Object.assign(new Error('运行配置未连接语义内核，无法判定迁移状态。'),{exitCode:3});
 console.log('读取运行配置：'+configPath+'（workspace='+workspaceId+'，内核 origin 来自配置，不打印）');
 const {source}=await readPostgres(config,workspaceId);
 const {view}=await readKernel(config.ontologyKernel,workspaceId);
 const report=evaluateConsolidation(source,view);
 const generatedAt=report.generatedAt.replaceAll(':','-').replaceAll('.','-');
 const directory=resolve(args.report??'.local/migration-reports');
 mkdirSync(directory,{recursive:true});
 const base=join(directory,'ontology-consolidation-'+generatedAt);
 writeFileSync(base+'.json',JSON.stringify(report,null,2)+'\n');
 writeFileSync(base+'.md',renderMigrationReport(report));
 console.log('状态：'+report.state+' / result='+report.result+'（writesPerformed='+report.writesPerformed+'）');
 console.log('源 revision='+report.source.revision+' snapshotDigest='+(report.source.sourceDigest??'—').slice(0,16)+'…');
 console.log('计数：objectTypes='+report.mapping.counts.objectTypes?.source+' properties='+report.mapping.counts.properties?.source+' relationTypes='+report.mapping.counts.relationTypes?.source+' semantics='+report.mapping.counts.semanticsItems?.source);
 console.log('计划命令：'+(report.plannedCommands.length?report.plannedCommands.map(command=>command.kind+'('+command.operationId+')').join(', '):'无'));
 if(report.abortConditions.length)console.log('中止条件：'+report.abortConditions.map(condition=>condition.code).join(','));
 console.log('报告：'+base+'.json / .md');
 process.exitCode=report.result==='blocked'?2:report.result==='error'?3:0;
}

main().catch(error=>{
 console.error('迁移 dry-run 失败：'+(error instanceof Error?error.message:String(error)));
 process.exitCode=typeof (error as {exitCode?:unknown}).exitCode==='number'?(error as {exitCode:number}).exitCode:3;
});
