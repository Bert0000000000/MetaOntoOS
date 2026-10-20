import {Body,Controller,Get,HttpCode,Param,Post,Put,Query,Req,Res} from '@nestjs/common';
import {DomainError} from '../ontology/domain.ts';
import type {DataIntegrationServiceImpl} from './integration-service.ts';

function noQuery(query:Record<string,unknown>){if(Object.keys(query).length)throw new DomainError('此数据集成接口不接受附加查询参数。',422,'INVALID_DATA_INTEGRATION_REQUEST');}
async function cancellable<T>(request:any,response:any,work:(signal:AbortSignal)=>Promise<T>):Promise<T>{
 const controller=new AbortController(),abort=()=>controller.abort(),closed=()=>{if(!response.raw.writableEnded)abort();};
 request.raw.once('aborted',abort);response.raw.once('close',closed);
 try{return await work(controller.signal);}finally{request.raw.off('aborted',abort);response.raw.off('close',closed);}
}
export function dataIntegrationController(resolve:(request:any)=>DataIntegrationServiceImpl){
 @Controller('api/data/integration')
 class DataIntegrationController {
  @Get('sources') sources(@Req() r:any,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).sources();}
  @Post('sources') @HttpCode(200) createSource(@Req() r:any,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).createSource(input);}
  @Put('sources/:id') saveSource(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).saveSource(id,input);}
  @Post('sources/:id/inspect') @HttpCode(200) inspect(@Req() r:any,@Res({passthrough:true}) response:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return cancellable(r,response,signal=>resolve(r).inspectSource(id,input,signal));}
  @Get('datasets') datasets(@Req() r:any,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).datasets();}
  @Post('datasets') @HttpCode(200) createDataset(@Req() r:any,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).createDataset(input);}
  @Get('datasets/:id') getDataset(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).getDataset(id);}
  @Put('datasets/:id') saveDataset(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).saveDataset(id,input);}
  @Get('datasets/:id/rows') rows(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){return resolve(r).rows(id,q);}
  @Post('datasets/:id/runs') @HttpCode(200) startRun(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).startRun(id,input);}
  @Get('runs/:id') getRun(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>){noQuery(q);return resolve(r).getRun(id);}
  @Post('runs/:id/cancel') @HttpCode(200) cancel(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).cancelRun(id,input);}
  @Post('runs/:id/resume') @HttpCode(200) resume(@Req() r:any,@Param('id') id:string,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return resolve(r).resumeRun(id,input);}
  @Post('imports') @HttpCode(200) importFiles(@Req() r:any,@Res({passthrough:true}) response:any,@Query() q:Record<string,unknown>,@Body() input:any){noQuery(q);return cancellable(r,response,signal=>resolve(r).importFiles(input,signal));}
 }
 return DataIntegrationController;
}
