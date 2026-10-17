import {Body,Controller,Get,HttpCode,Param,Post,Put,Req,Query} from '@nestjs/common';
import {AiRepository} from './repository.ts';
import {ModelCallService} from './model-call-service.ts';
/** Factory binds the same verified identity resolver as the other platform controllers. */
export function aiController(resolve:(request:any)=>AiRepository,calls:(request:any)=>ModelCallService){
 @Controller('api/ai') class AiController{
  @Post('resources/:id/check') @HttpCode(200) check(@Req() request:any,@Param('id') id:string,@Body() input:unknown){return calls(request).start(id,'check',input);}
  @Post('resources/:id/calls') @HttpCode(200) infer(@Req() request:any,@Param('id') id:string,@Body() input:unknown){return calls(request).start(id,'inference',input);}
  @Get('resources/:id/calls') calls(@Req() request:any,@Param('id') id:string,@Query() query:unknown){return calls(request).list(id,query);}
  @Get('model-calls/:id') call(@Req() request:any,@Param('id') id:string){return calls(request).get(id);}
  @Post('model-calls/:id/cancel') @HttpCode(200) cancel(@Req() request:any,@Param('id') id:string,@Body() input:unknown){return calls(request).cancel(id,input);}
  @Get('model-credentials') modelCredentials(@Req() request:any,@Query() query:unknown){return resolve(request).modelCredentials(query);}
  @Get('resources') list(@Req() request:any,@Query() query:unknown){return resolve(request).list(query);}
  @Get('resources/:id') get(@Req() request:any,@Param('id') id:string){return resolve(request).get(id);}
  @Post('resources') @HttpCode(200) create(@Req() request:any,@Body() input:unknown){return resolve(request).create(input);}
  @Put('resources/:id') save(@Req() request:any,@Param('id') id:string,@Body() input:unknown){return resolve(request).save(id,input);}
  @Post('resources/:id/publish') @HttpCode(200) publish(@Req() request:any,@Param('id') id:string,@Body() input:unknown){return resolve(request).publish(id,input);}
  @Post('resources/:id/status') @HttpCode(200) status(@Req() request:any,@Param('id') id:string,@Body() input:unknown){return resolve(request).setStatus(id,input);}
  @Get('resources/:id/versions') versions(@Req() request:any,@Param('id') id:string,@Query() query:unknown){return resolve(request).versions(id,query);}
  @Get('resources/:id/versions/:version') version(@Req() request:any,@Param('id') id:string,@Param('version') version:string){return resolve(request).resolvePublishedVersion(id,/^[1-9][0-9]*$/.test(version)?Number(version):NaN);}
  @Get('employees') runtimeEmployees(@Req() request:any){return resolve(request).runtimeEmployees();}
  @Get('employees/:id/versions/:version') runtimeEmployeeVersion(@Req() request:any,@Param('id') id:string,@Param('version') version:string){return resolve(request).runtimeEmployeeVersion(id,/^[1-9][0-9]*$/.test(version)?Number(version):NaN);}
  @Post('runs/events') @HttpCode(200) ingestRunEvents(@Req() request:any,@Body() input:unknown){return resolve(request).ingestRunEvents(input);}
  @Get('runs') listRuns(@Req() request:any,@Query() query:unknown){return resolve(request).listRuns(query);}
  @Get('runs/:id') getRun(@Req() request:any,@Param('id') id:string){return resolve(request).getRun(id);}
 }return AiController;
}
