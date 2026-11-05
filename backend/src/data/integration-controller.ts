import {Body,Controller,Get,HttpCode,Param,Post,Put,Query,Req,Res} from '@nestjs/common';
import {DomainError} from '../ontology/domain.ts';
import type {DataIntegrationServiceImpl} from './integration-service.ts';
import {dispatchQuery} from './scheduler-store.ts';
import {eventExportQuery,eventListQuery} from './event-store.ts';

function noQuery(query:Record<string,unknown>){if(Object.keys(query).length)throw new DomainError('此数据集成接口不接受附加查询参数。',422,'INVALID_DATA_INTEGRATION_REQUEST');}
function receiptQuery(query:Record<string,unknown>){
 for(const key of Object.keys(query))if(!['page','pageSize'].includes(key)||Array.isArray(query[key]))throw new DomainError('操作回执分页参数无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
 const number=(key:string,fallback:number,max:number)=>{const raw=query[key];if(raw===undefined)return fallback;if(typeof raw!=='string'||!/^[1-9]\d*$/.test(raw)||Number(raw)>max)throw new DomainError('操作回执分页参数无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');return Number(raw);};
 return {page:number('page',1,1000000),pageSize:number('pageSize',20,20)};
}
function runsQuery(query:Record<string,unknown>){
 for(const key of Object.keys(query))if(!['page','pageSize','datasetId','status'].includes(key))throw new DomainError('运行列表查询参数无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
 for(const key of ['page','pageSize','datasetId','status'])if(Array.isArray(query[key]))throw new DomainError('运行列表查询参数无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
 const number=(key:string,fallback:number,max:number)=>{const raw=query[key];if(raw===undefined)return fallback;if(typeof raw!=='string'||!/^[1-9]\d*$/.test(raw)||Number(raw)>max)throw new DomainError('运行列表查询参数无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');return Number(raw);};
 const datasetId=query.datasetId===undefined?undefined:String(query.datasetId);if(datasetId!==undefined&&!/^[a-f0-9]{64}$/.test(datasetId))throw new DomainError('数据集范围无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
 const status=query.status===undefined?undefined:String(query.status);if(status!==undefined&&!['pending','running','succeeded','failed','cancelled','interrupted'].includes(status))throw new DomainError('运行状态无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
 return {page:number('page',1,1000000),pageSize:number('pageSize',20,50),datasetId,status:status as any};
}
function pagedQuery(query:Record<string,unknown>,maxSize:number,label:string){
 for(const key of Object.keys(query))if(!['page','pageSize'].includes(key)||Array.isArray(query[key]))throw new DomainError(label+'分页参数无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');
 const number=(key:string,fallback:number)=>{const raw=query[key];if(raw===undefined)return fallback;if(typeof raw!=='string'||!/^[1-9]\d*$/.test(raw)||Number(raw)>(key==='page'?1000000:maxSize))throw new DomainError(label+'分页参数无效。',422,'INVALID_DATA_INTEGRATION_REQUEST');return Number(raw);};
 return {page:number('page',1),pageSize:number('pageSize',20)};
}
async function cancellable<T>(request:any,response:any,work:(signal:AbortSignal)=>Promise<T>):Promise<T>{
 const controller=new AbortController(),abort=()=>controller.abort(),closed=()=>{if(!response.raw.writableEnded)abort();};
 request.raw.once('aborted',abort);response.raw.once('close',closed);
 try{return await work(controller.signal);}finally{request.raw.off('aborted',abort);response.raw.off('close',closed);}
}
export function dataIntegrationController(resolve:(request:any)=>DataIntegrationServiceImpl){
 @Controller('api/data/integration')
 class DataIntegrationController {
  @Get('connectors') connectors(@Req() r:any,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).connectors!();}
  @Post('connectors/postgresql/spec') @HttpCode(200) specPostgres(@Req() r:any,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).specPostgresConfig!(input);}
  @Get('connectors/postgresql/sources') postgresSources(@Req() r:any,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).postgresSources!();}
  @Post('connectors/postgresql/sources') @HttpCode(200) createPostgresSource(@Req() r:any,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).createPostgresSource!(input);}
  @Put('connectors/postgresql/sources/:id') savePostgresSource(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).savePostgresSource!(id,input);}
  @Post('connectors/postgresql/sources/:id/check') @HttpCode(200) checkPostgresSource(@Req() r:any,@Res({passthrough:true}) response:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return cancellable(r,response,signal=>resolve(r).checkPostgresSource!(id,input,signal));}
  @Post('connectors/postgresql/sources/:id/discover') @HttpCode(200) discoverPostgresSource(@Req() r:any,@Res({passthrough:true}) response:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return cancellable(r,response,signal=>resolve(r).discoverPostgresSource!(id,input,signal));}
  @Get('sources') sources(@Req() r:any,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).sources();}
  @Post('sources') @HttpCode(200) createSource(@Req() r:any,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).createSource(input);}
  @Put('sources/:id') saveSource(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).saveSource(id,input);}
  @Post('sources/:id/inspect') @HttpCode(200) inspect(@Req() r:any,@Res({passthrough:true}) response:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return cancellable(r,response,signal=>resolve(r).inspectSource(id,input,signal));}
  @Post('sources/:id/operations/:operationId/invoke') @HttpCode(200) invokeSourceOperation(@Req() r:any,@Param('id') id:string,@Param('operationId') operationId:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).invokeSourceOperation(id,operationId,input);}
  @Get('sources/:id/operations/:operationId/receipts') sourceOperationReceipts(@Req() r:any,@Param('id') id:string,@Param('operationId') operationId:string,@Query() q:Record<string,unknown>){return resolve(r).sourceOperationReceipts(id,operationId,receiptQuery(q));}
  @Get('sources/:id/operations/:operationId/receipts/:requestId') sourceOperationReceipt(@Req() r:any,@Param('id') id:string,@Param('operationId') operationId:string,@Param('requestId') requestId:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).sourceOperationReceipt(id,operationId,requestId);}
  @Post('sources/:id/operations/:operationId/reconcile') @HttpCode(200) reconcileSourceOperation(@Req() r:any,@Param('id') id:string,@Param('operationId') operationId:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).reconcileSourceOperation(id,operationId,input);}
  @Get('datasets') datasets(@Req() r:any,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).datasets();}
  @Get('schedules') schedules(@Req() r:any,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).schedules();}
  @Post('schedules/run') @HttpCode(200) runSchedule(@Req() r:any,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).runSchedule!(input);}
  /** Built-in worker evidence; a disabled worker is reported explicitly instead of implied. */
  @Get('schedules/dispatches') scheduleDispatches(@Req() r:any,@Query() q:Record<string,unknown>){return resolve(r).scheduleDispatches!(dispatchQuery(q));}
  @Post('schedules/dispatches/retry') @HttpCode(200) retryScheduleDispatch(@Req() r:any,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).retryScheduleDispatch!(input);}
  @Post('schedules/:datasetId/cancel') @HttpCode(200) cancelScheduleDispatch(@Req() r:any,@Param('datasetId') datasetId:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).cancelScheduleDispatch!(datasetId,input??{});}
  @Post('datasets') @HttpCode(200) createDataset(@Req() r:any,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).createDataset(input);}
  @Get('datasets/:id') getDataset(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).getDataset(id);}
  @Put('datasets/:id') saveDataset(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).saveDataset(id,input);}
  @Get('datasets/:id/rows') rows(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){return resolve(r).rows(id,q);}
  @Get('datasets/:id/partitions') partitions(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){return resolve(r).partitions(id,pagedQuery(q,100,'分区列表'));}
  @Post('datasets/:id/backfills') @HttpCode(200) createBackfill(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).createBackfill(id,input);}
  @Get('datasets/:id/backfills') backfills(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){return resolve(r).backfills(id,pagedQuery(q,50,'回填列表'));}
  /** Cross-dataset backfill list for the run center; literal route before `backfills/:id`. */
  @Get('backfills') allBackfills(@Req() r:any,@Query() q:Record<string,unknown>){return resolve(r).allBackfills!(pagedQuery(q,50,'回填列表'));}
  @Get('backfills/:id') getBackfill(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).getBackfill(id);}
  @Post('backfills/:id/retry') @HttpCode(200) retryBackfill(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).retryBackfill(id,input??{});}
  @Post('backfills/:id/cancel') @HttpCode(200) cancelBackfill(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).cancelBackfill(id,input??{});}
  @Post('datasets/:id/quality-checks') @HttpCode(200) runQualityCheck(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).runQualityCheck(id,input);}
  @Get('datasets/:id/quality-checks') latestQualityCheck(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).qualityCheck(id);}
  @Post('datasets/:id/slo-evaluations') @HttpCode(200) runSloEvaluation(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).runSloEvaluation(id,input);}
  @Get('datasets/:id/slo-evaluations') latestSloEvaluation(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).sloEvaluations(id);}
  @Post('datasets/:id/runs') @HttpCode(200) startRun(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).startRun(id,input);}
  /** OpenLineage outbox surface. `export` is declared before `:id` so Nest does not shadow it. */
  @Get('events') events(@Req() r:any,@Query() q:Record<string,unknown>){return resolve(r).events(eventListQuery(q));}
  @Get('events/export') exportEvents(@Req() r:any,@Query() q:Record<string,unknown>){return resolve(r).exportEvents(eventExportQuery(q));}
  @Get('events/:id') event(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).event(id);}
  @Post('events/:id/replay') @HttpCode(200) replayEvent(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).replayEvent(id);}
  @Get('runs') listRuns(@Req() r:any,@Query() q:Record<string,unknown>){return resolve(r).runs(runsQuery(q));}
  @Get('runs/:id/evidence') runEvidence(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).runEvidence!(id);}
  @Get('runs/:id') getRun(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).getRun(id);}
  @Post('runs/:id/cancel') @HttpCode(200) cancel(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).cancelRun(id,input);}
  @Post('runs/:id/resume') @HttpCode(200) resume(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).resumeRun(id,input);}
  @Post('imports') @HttpCode(200) importFiles(@Req() r:any,@Res({passthrough:true}) response:any,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return cancellable(r,response,signal=>resolve(r).importFiles(input,signal));}
 }
 return DataIntegrationController;
}
