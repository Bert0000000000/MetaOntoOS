/**
 * Shared read-only helpers for the Phase 4 legacy archive export/verify scripts.
 * Both scripts only SELECT and roll back the Neo4j transaction; they never write.
 */
import {existsSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import postgres from 'postgres';
import type {OntologySnapshot} from '../../frontend/packages/workbench/src/contracts/ontology.ts';
import {ARCHIVE_TABLES,type ArchiveKernelCheck} from '../src/ontology-kernel/legacy-archive.ts';

export type RuntimeConfigLike={
 databaseUrl:string;workspaceId:string;operatorId:string;
 ontologyKernel?:{origin:string;username:string;password:string;namespace:string};
};

export function loadRuntimeConfig(explicit?:string):{path:string;config:RuntimeConfigLike}{
 const candidates=[explicit??'',process.env.METAONTOOS_API_CONFIG??'','D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json',resolve(import.meta.dirname,'../.local/runtime-config.json')].filter(Boolean);
 for(const path of candidates){
  if(!existsSync(path))continue;
  const config=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,'')) as RuntimeConfigLike;
  if(typeof config.databaseUrl!=='string'||typeof config.workspaceId!=='string'||typeof config.operatorId!=='string')throw new Error('运行配置缺少 databaseUrl/workspaceId/operatorId。');
  return {path,config};
 }
 throw new Error('未找到运行配置（可用 --api-config 或 METAONTOOS_API_CONFIG 指定）。');
}

export async function readArchiveRows(config:RuntimeConfigLike,workspaceId:string):Promise<{rowsByTable:Record<string,Record<string,unknown>[]>;snapshot:OntologySnapshot}>{
 const sql=postgres(config.databaseUrl,{max:1,onnotice:()=>{},connection:{default_transaction_read_only:'on'}});
 try{
  return await sql.begin(async tx=>{
   await tx`select set_config('metaontoos.workspace_id',${workspaceId},true), set_config('metaontoos.operator_id',${config.operatorId},true)`;
   const rowsByTable:Record<string,Record<string,unknown>[]>={};
   for(const spec of ARCHIVE_TABLES){
    const where=spec.name==='workspaces'?'id=$1':'workspace_id=$1';
    const rows=await tx.unsafe('select '+spec.columns.join(',')+' from metaontoos_ontology.'+spec.name+' where '+where+' order by '+spec.orderBy,[workspaceId]);
    rowsByTable[spec.name]=rows as unknown as Record<string,unknown>[];
   }
   const workspace=(rowsByTable.workspaces??[])[0] as {snapshot?:OntologySnapshot}|undefined;
   if(!workspace?.snapshot)throw new Error('工作区快照不可读：'+workspaceId);
   return {rowsByTable,snapshot:workspace.snapshot};
  });
 }finally{
  await sql.end({timeout:5});
 }
}

type KernelQuery=(statement:string,parameters:Record<string,unknown>)=>Promise<Record<string,unknown>[]>;

/** Read the kernel's active pointer for this workspace in a rolled-back transaction. */
export async function readKernelActive(kernel:NonNullable<RuntimeConfigLike['ontologyKernel']>,workspaceId:string):Promise<ArchiveKernelCheck>{
 const base=new URL(kernel.origin).origin+'/db/neo4j/query/v2';
 const authorization='Basic '+Buffer.from(kernel.username+':'+kernel.password).toString('base64');
 const headers={Authorization:authorization,Accept:'application/json','Content-Type':'application/json'};
 let transactionId:string|undefined;
 const query:KernelQuery=async(statement,parameters={})=>{
  const response=await fetch(base+'/tx/'+encodeURIComponent(transactionId!),{method:'POST',headers,body:JSON.stringify({statement,parameters})});
  const result=await response.json() as {data?:{fields:string[];values:unknown[][]};errors?:unknown[]};
  if(!response.ok||result.errors?.length||!result.data)throw new Error('内核读取失败（HTTP '+response.status+'）。');
  return result.data.values.map(row=>Object.fromEntries(result.data!.fields.map((field,index)=>[field,row[index]])));
 };
 try{
  const opened=await fetch(base+'/tx',{method:'POST',headers,body:'{}'});
  if(!opened.ok)throw new Error('内核只读事务打开失败（HTTP '+opened.status+'）。');
  transactionId=((await opened.json()) as {transaction?:{id?:string}}).transaction?.id;
  if(!transactionId)throw new Error('内核只读事务标识缺失。');
  const rows=await query('MATCH (a:OntoKernelActiveModel {namespace:$namespace, workspaceId:$workspaceId}) RETURN a.modelId AS modelId, a.version AS version, a.digest AS digest',{namespace:kernel.namespace,workspaceId});
  const row=rows.find(candidate=>String(candidate.modelId)===workspaceId);
  return {namespace:kernel.namespace,active:row?{modelId:String(row.modelId),version:String(row.version),digest:String(row.digest)}:null,result:row?'pass':'blocked',detail:row?'active '+String(row.version):'no active pointer for '+workspaceId};
 }catch(error){
  return {namespace:kernel.namespace,active:null,result:'blocked',detail:error instanceof Error?error.message:String(error)};
 }finally{
  if(transactionId)try{await fetch(base+'/tx/'+encodeURIComponent(transactionId),{method:'DELETE',headers});}catch{/* no commit was ever issued */}
 }
}
