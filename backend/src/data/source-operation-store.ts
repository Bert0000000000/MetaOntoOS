import {createHash} from 'node:crypto';
import {sql} from 'drizzle-orm';
import {DomainError} from '../ontology/domain.ts';
import type {DataSourceOperation,DataSourceOperationInvokeResult,DataSourceOperationReceipt,DataSourceOperationReceiptList,DataSourceOperationReconcileResult,DataHttpAuth} from '../../../frontend/packages/workbench/src/contracts/data-integration.ts';
import {IntegrationStore,type IntegrationConnection} from './integration-store.ts';
import {integrationConflict,integrationInvalid,integrationObject,integrationRecords as rows,integrationRevision,integrationUuid,type SourceRow} from './integration-records.ts';
import {sourceConnectorType} from './connector-capabilities.ts';
import {resolveDataDestination} from './http-network.ts';
import {boundReceipts,operationInput,operationInputDigest,sourceOperationLimits} from './source-operations.ts';
import {invokeSourceOperation,type OperationCallResult} from './source-operation-transport.ts';
import type {RuntimeConfig} from '../config.ts';
import type {PersistedCurrentSessionEvidence} from '../identity/current-session.ts';

const emptyDigest=createHash('sha256').update(Buffer.alloc(0)).digest('hex');
const operationIdPattern=/^op_[a-z0-9]{4,32}$/;
function notFound(message:string):never{throw new DomainError(message,404,'DATA_SOURCE_OPERATION_NOT_FOUND');}
function receiptNotFound():never{throw new DomainError('操作回执不存在。',404,'DATA_SOURCE_OPERATION_RECEIPT_NOT_FOUND');}
function requestConflict():never{throw new DomainError('同一 requestId 已用于不同的操作或输入，请使用新的 requestId。',409,'DATA_SOURCE_OPERATION_REQUEST_CONFLICT');}
function disabled():never{throw new DomainError('数据源已停用，不能调用操作。',409,'DATA_INTEGRATION_DISABLED');}
function operationId(value:string):string{
 if(typeof value!=='string'||!operationIdPattern.test(value))integrationInvalid('操作标识格式无效。');
 return value;
}
function receipt(source:SourceRow,operation:string,requestId:string):DataSourceOperationReceipt|undefined{
 return (source.payload.operationReceipts??[]).find(item=>item.operationId===operation&&item.requestId===requestId);
}
function receipts(source:SourceRow):DataSourceOperationReceipt[]{return source.payload.operationReceipts??[];}
function evicted(source:SourceRow):number{return Number(source.payload.operationReceiptsEvicted??0);}

export class SourceOperationStore extends IntegrationStore {
 constructor(config:RuntimeConfig,connection?:IntegrationConnection,session?:PersistedCurrentSessionEvidence){super(config,connection,session);}
 private operation(source:SourceRow,id:string):DataSourceOperation{
  const operation=(source.payload.operations??[]).find(item=>item.id===id);
  if(!operation)notFound('来源操作不存在或已被移除。');return operation;
 }
 /** Origin is the source origin; the declaration owns method and path. */
 private origin(source:SourceRow):string{
  try{return new URL(String((source.payload as {config?:{url?:unknown}}).config?.url??'')).origin;}
  catch{throw new DomainError('来源地址无效，无法调用操作。',422,'INVALID_DATA_SOURCE_OPERATION_INPUT');}
 }
 private pending(operation:DataSourceOperation,requestId:string,digest:string,revision:number):DataSourceOperationReceipt{
  const now=new Date().toISOString();
  return {operationId:operation.id,requestId,inputDigest:digest,status:'unknown',code:'OPERATION_IN_FLIGHT',message:'操作调用已登记，结果尚未确认。',statusCode:null,responseBytes:0,responseDigest:emptyDigest,responseTruncated:false,previewType:'empty',preview:'',idempotencyHeader:operation.idempotency==='requestId',startedAt:now,finishedAt:now,sourceRevision:revision};
 }
 private resultReceipt(operation:DataSourceOperation,requestId:string,digest:string,revision:number,result:OperationCallResult):DataSourceOperationReceipt{
  return {operationId:operation.id,requestId,inputDigest:digest,status:result.status,code:result.code,message:result.message.slice(0,500),statusCode:result.statusCode,responseBytes:result.responseBytes,responseDigest:result.responseDigest,responseTruncated:result.responseTruncated,previewType:result.previewType,preview:result.preview,idempotencyHeader:result.idempotencyHeader,startedAt:result.startedAt,finishedAt:result.finishedAt,sourceRevision:revision};
 }
 /** Replace the reserved receipt in place, or prepend when it was already evicted; oldest receipts fall off first. */
 private async saveReceipt(tx:Parameters<Parameters<IntegrationStore['transaction']>[1]>[0],source:SourceRow,item:DataSourceOperationReceipt):Promise<{row:SourceRow;evicted:boolean}>{
  const bounded=boundReceipts(receipts(source),item),payload={...source.payload,operationReceipts:bounded.items,...(bounded.evicted||evicted(source)?{operationReceiptsEvicted:evicted(source)+bounded.evicted}:{})};
  const [row]=rows<SourceRow>(await tx.execute(sql`update metaontoos_data.http_sources set payload=${JSON.stringify(payload)}::jsonb,revision=revision+1,updated_at=now() where workspace_id=${this.config.workspaceId} and id=${source.id}::uuid and revision=${source.revision} returning *`));
  if(!row)integrationConflict();
  return {row:row!,evicted:bounded.evicted>0};
 }
 async invoke(id:string,operationKey:string,value:unknown):Promise<DataSourceOperationInvokeResult>{
  integrationUuid(id);operationId(operationKey);
  const input=integrationObject(value,['revision','requestId','input']),revision=integrationRevision(input.revision),requestId=integrationUuid(input.requestId);
  // First read: replay an existing receipt before any destination or credential work.
  const preview=await this.transaction('read',async tx=>{
   const source=await this.source(tx,id);
   if(sourceConnectorType(source.payload)!=='http-json')throw new DomainError('此来源不是 HTTP 连接器，不能调用操作。',422,'DATA_CONNECTOR_MISMATCH');
   const operation=this.operation(source,operationKey),existing=receipt(source,operationKey,requestId);
   if(existing){
    if(input.input!==undefined&&existing.inputDigest!==operationInputDigest(operationInput(operation,input.input)))requestConflict();
    return {source,operation,replay:existing};
   }
   if(source.payload.status!=='active')disabled();
   if(Number(source.revision)!==revision)integrationConflict();
   const normalized=operationInput(operation,input.input);
   return {source,operation,normalized,digest:operationInputDigest(normalized)};
  });
  if('replay'in preview)return {receipt:preview.replay!,replayed:true,sourceRevision:Number(preview.source.revision),evicted:false};
  // The origin policy is checked before the reservation so a blocked destination never leaves a pending receipt.
  const origin=this.origin(preview.source);
  await resolveDataDestination(origin+preview.operation.path,this.config.dataNetwork);
  // Reserve before dispatch: a concurrent request with the same id sees an in-flight unknown receipt, not a second call.
  const reserved=await this.transaction('write',async(tx,state)=>{
   const source=await this.source(tx,id,true);
   if(sourceConnectorType(source.payload)!=='http-json')throw new DomainError('此来源不是 HTTP 连接器，不能调用操作。',422,'DATA_CONNECTOR_MISMATCH');
   const operation=this.operation(source,operationKey),existing=receipt(source,operationKey,requestId);
   if(existing){if(input.input!==undefined&&existing.inputDigest!==operationInputDigest(operationInput(operation,input.input)))requestConflict();return {source,operation,replay:existing};}
   if(source.payload.status!=='active')disabled();
   if(Number(source.revision)!==revision)integrationConflict();
   const normalized=operationInput(operation,input.input),digest=operationInputDigest(normalized);
   this.credentialVersion(state,source);
   const {row,evicted:dropped}=await this.saveReceipt(tx,source,this.pending(operation,requestId,digest,Number(source.revision)));
   return {source,row,operation,normalized,digest,evicted:dropped};
  },true);
  if('replay'in reserved)return {receipt:reserved.replay!,replayed:true,sourceRevision:Number(reserved.source.revision),evicted:false};

  const auth=(reserved.source.payload.config as {auth:DataHttpAuth}).auth;
  let result:OperationCallResult;
  try{
   result=await invokeSourceOperation({origin,operation:reserved.operation,input:reserved.normalized,requestId,auth,policy:this.config.dataNetwork,beforeSend:async()=>{const authorized=await this.authorizeSourceSend(id,Number(reserved.row.revision));return authorized.secret;}});
  }catch(error){
   const failure=error instanceof DomainError?error:new DomainError('源操作请求无法发出。',502,'DATA_OPERATION_NETWORK_ERROR');
   // The reservation is kept as evidence, but a pre-dispatch failure is recorded as failed, not unknown.
   try{await this.transaction('write',async tx=>{const source=await this.source(tx,id,true);await this.saveReceipt(tx,source,this.resultReceipt(reserved.operation,requestId,reserved.digest,Number(reserved.source.revision),{status:'failed',code:'DATA_OPERATION_PREFLIGHT_FAILED',message:failure.message.slice(0,500),statusCode:null,responseBytes:0,responseDigest:emptyDigest,responseTruncated:false,previewType:'empty',preview:'',idempotencyHeader:reserved.operation.idempotency==='requestId',startedAt:new Date().toISOString(),finishedAt:new Date().toISOString()}));},true);}catch{/* the pending receipt remains unknown */ }
   throw failure;
  }
  try{
   const saved=await this.transaction('write',async tx=>{const source=await this.source(tx,id,true);return this.saveReceipt(tx,source,this.resultReceipt(reserved.operation,requestId,reserved.digest,Number(reserved.source.revision),result));},true);
   return {receipt:receipt(saved.row,operationKey,requestId)!,replayed:false,sourceRevision:Number(saved.row.revision),evicted:saved.evicted};
  }catch(error){
   // The external call already happened; do not pretend it did not. The pending unknown receipt stays readable.
   if(error instanceof DomainError&&error.code==='REVISION_CONFLICT')throw new DomainError('操作已发出，但回执保存时来源已变化；结果未知，请按 requestId 读回。',503,'DATA_SOURCE_OPERATION_RECEIPT_UNAVAILABLE');
   throw new DomainError('操作已发出，但回执保存失败；结果未知，请按 requestId 读回。',503,'DATA_SOURCE_OPERATION_RECEIPT_UNAVAILABLE');
  }
 }
 async list(id:string,operationKey:string,query:{page?:number;pageSize?:number}):Promise<DataSourceOperationReceiptList>{
  integrationUuid(id);operationId(operationKey);
  const page=query.page??1,pageSize=query.pageSize??20;
  if(!Number.isSafeInteger(page)||page<1||page>1000000||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>sourceOperationLimits.receipts)integrationInvalid('回执分页参数无效。');
  return this.transaction('read',async tx=>{
   const source=await this.source(tx,id);
   const items=receipts(source).filter(item=>item.operationId===operationKey).slice().sort((a,b)=>Date.parse(b.finishedAt)-Date.parse(a.finishedAt)||a.requestId.localeCompare(b.requestId));
   return {operationId:operationKey,items:items.slice((page-1)*pageSize,page*pageSize),page,pageSize,total:items.length,evicted:evicted(source)};
  });
 }
 async read(id:string,operationKey:string,requestId:string):Promise<DataSourceOperationReceipt>{
  integrationUuid(id);operationId(operationKey);integrationUuid(requestId);
  return this.transaction('read',async tx=>{
   const source=await this.source(tx,id),found=receipt(source,operationKey,requestId);
   if(!found)receiptNotFound();return found;
  });
 }
 async reconcile(id:string,operationKey:string,value:unknown):Promise<DataSourceOperationReconcileResult>{
  integrationUuid(id);operationId(operationKey);
  const input=integrationObject(value,['requestId']),requestId=integrationUuid(input.requestId);
  return this.transaction('read',async tx=>{
   const source=await this.source(tx,id),found=receipt(source,operationKey,requestId);
   if(!found)receiptNotFound();
   if(found.status!=='unknown')return {receipt:found,reconciled:false,reason:'ALREADY_FINAL' as const,message:'回执已是最终状态，无需核对。'};
   // Payload-version operations have no declared upstream readback. Never re-send a write to "find out".
   return {receipt:found,reconciled:false,reason:'UPSTREAM_RECONCILE_UNAVAILABLE' as const,message:'当前操作没有可用的上游核对声明，未重试写操作；回执保持未知，请通过上游系统按 requestId 核对。'};
  });
 }
}
