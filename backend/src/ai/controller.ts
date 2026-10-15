import {Body,Controller,Get,HttpCode,Param,Post,Put,Req,Query} from '@nestjs/common';
import {AiRepository} from './repository.ts';
/** Factory binds the same verified identity resolver as the other platform controllers. */
export function aiController(resolve:(request:any)=>AiRepository){
 @Controller('api/ai') class AiController{
  @Get('model-credentials') modelCredentials(@Req() request:any,@Query() query:unknown){return resolve(request).modelCredentials(query);}
  @Get('resources') list(@Req() request:any,@Query() query:unknown){return resolve(request).list(query);}
  @Get('resources/:id') get(@Req() request:any,@Param('id') id:string){return resolve(request).get(id);}
  @Post('resources') @HttpCode(200) create(@Req() request:any,@Body() input:unknown){return resolve(request).create(input);}
  @Put('resources/:id') save(@Req() request:any,@Param('id') id:string,@Body() input:unknown){return resolve(request).save(id,input);}
  @Post('resources/:id/publish') @HttpCode(200) publish(@Req() request:any,@Param('id') id:string,@Body() input:unknown){return resolve(request).publish(id,input);}
  @Post('resources/:id/status') @HttpCode(200) status(@Req() request:any,@Param('id') id:string,@Body() input:unknown){return resolve(request).setStatus(id,input);}
  @Get('resources/:id/versions') versions(@Req() request:any,@Param('id') id:string,@Query() query:unknown){return resolve(request).versions(id,query);}
 }return AiController;
}
