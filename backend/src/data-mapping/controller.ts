import {Body,Controller,Get,HttpCode,Param,Post,Req} from '@nestjs/common';
import type {VerifiedIdentity} from '../identity/service.ts';
import {semanticRequest} from '../ontology-kernel/controller.ts';
import {KernelError} from '../ontology-kernel/contracts.ts';
import {DomainError} from '../ontology/domain.ts';
import {shape} from '../ontology-kernel/validation.ts';
import {integrationUuid,integrationRevision} from '../data/integration-records.ts';
import {validateMappingPlan} from './validation.ts';
import type {DataMappingService} from './service.ts';
interface Request {url:string;headers:Record<string,string|undefined>;identity?:VerifiedIdentity}
export function mappingBody(input:unknown,kind:'check'|'action'){
 shape(input,kind==='check'?['requestId','plan','previousRunId']:['revision']);if(Buffer.byteLength(JSON.stringify(input))>65536)throw new DomainError('请求过大。',422,'INVALID_REQUEST');
 if(kind==='action')return {revision:integrationRevision(input.revision)};
 const requestId=integrationUuid(input.requestId),plan=validateMappingPlan(input.plan);return {requestId,plan,...(input.previousRunId===undefined?{}:{previousRunId:integrationUuid(input.previousRunId)})};
}
export function mappingCoverage(request:Request){
 const url=new URL(request.url,'http://localhost'),params=url.searchParams;semanticRequest({headers:request.headers,url:url.pathname},'none');
 for(const key of params.keys())if(key!=='assetIds'||params.getAll(key).length!==1)throw new DomainError('数据范围无效。',422,'INVALID_REQUEST');
 const raw=params.get('assetIds');if(!raw)throw new DomainError('数据范围无效。',422,'INVALID_REQUEST');
 const ids=raw.split(',');if(ids.length<1||ids.length>50||new Set(ids).size!==ids.length)throw new DomainError('数据范围无效。',422,'INVALID_REQUEST');
 for(const id of ids)if(!/^[a-f0-9]{64}\.(?:d|t\.[A-Za-z0-9_-]+)$/.test(id))throw new DomainError('数据范围无效。',422,'INVALID_REQUEST');
 return ids;
}
export function mappingPage(request:Request){const url=new URL(request.url,'http://localhost'),params=url.searchParams;semanticRequest({headers:request.headers,url:url.pathname},'none');for(const key of params.keys())if(!['page','pageSize','datasetId','assetId','status'].includes(key)||params.getAll(key).length!==1)throw new DomainError('分页参数无效。',422,'INVALID_REQUEST');const n=(key:string,fallback:number,max:number)=>{const value=params.get(key);if(value===null)return fallback;if(!/^[1-9]\d*$/.test(value)||Number(value)>max)throw new DomainError('分页参数无效。',422,'INVALID_REQUEST');return Number(value);};const datasetId=params.get('datasetId')??undefined;if(datasetId!==undefined&&!/^[a-f0-9]{64}$/.test(datasetId))throw new DomainError('数据范围无效。',422,'INVALID_REQUEST');const assetId=params.get('assetId')??undefined;if(assetId!==undefined&&!/^[a-f0-9]{64}\.(?:d|t\.[A-Za-z0-9_-]+)$/.test(assetId))throw new DomainError('数据范围无效。',422,'INVALID_REQUEST');const status=params.get('status')??undefined;if(status!==undefined&&!['blocked','ready','committed','rejected','conflict','unknown','not_committed'].includes(status))throw new DomainError('运行状态无效。',422,'INVALID_REQUEST');return {page:n('page',1,1000000),pageSize:n('pageSize',20,50),datasetId,assetId,status};}
async function response<T>(run:()=>Promise<T>|T):Promise<T>{try{return await run();}catch(error){if(error instanceof KernelError){const status=error.code==='FORBIDDEN'?403:error.code==='MAPPING_RUN_NOT_FOUND'?404:['REVISION_CONFLICT','OPERATION_CONFLICT','SOURCE_NOT_CURRENT','SOURCE_CHANGED'].includes(error.code)?409:['KERNEL_UNAVAILABLE','AUTHORIZATION_UNAVAILABLE','BULK_STORE_REQUIRED'].includes(error.code)?503:422;throw new DomainError('映射请求未能完成，请核对权限、输入及运行状态。',status,error.code);}throw error;}}
export function mappingController(service:DataMappingService){
 @Controller('api/data/semantic/mapping')
 class DataMappingController {
  @Get('context') context(@Req() request:Request){return response(()=>{semanticRequest(request,'none');return service.context(request.identity);});}
  @Get('coverage') coverage(@Req() request:Request){return response(async()=>{const ids=mappingCoverage(request);return {items:await service.coverage(request.identity,ids)};});}
  @Get('runs') runs(@Req() request:Request){return response(()=>{const q=mappingPage(request);return service.runs(request.identity,q.page,q.pageSize,{datasetId:q.datasetId,assetId:q.assetId,status:q.status});});}
  @Get('runs/:id') run(@Req() request:Request,@Param('id') id:string){return response(()=>{semanticRequest(request,'none');return service.run(request.identity,integrationUuid(id));});}
  @Post('checks') @HttpCode(200) check(@Req() request:Request,@Body() input:unknown){return response(()=>{semanticRequest(request,'none');return service.check(request.identity,mappingBody(input,'check') as Parameters<DataMappingService['check']>[1]);});}
  @Post('runs/:id/apply') @HttpCode(200) apply(@Req() request:Request,@Param('id') id:string,@Body() input:unknown){return response(()=>{semanticRequest(request,'none');return service.apply(request.identity,integrationUuid(id),(mappingBody(input,'action') as {revision:number}).revision);});}
  @Post('runs/:id/reconcile') @HttpCode(200) reconcile(@Req() request:Request,@Param('id') id:string,@Body() input:unknown){return response(()=>{semanticRequest(request,'none');return service.reconcile(request.identity,integrationUuid(id),(mappingBody(input,'action') as {revision:number}).revision);});}
 }
 return DataMappingController;
}
