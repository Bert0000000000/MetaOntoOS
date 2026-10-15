import {Body,Controller,Get,HttpCode,Param,Post,Put,Req} from '@nestjs/common';
import {AiRepository} from './repository.ts';
/** Factory binds the same verified identity resolver as the other platform controllers. */
export function aiController(resolve:(request:any)=>AiRepository){
 @Controller('api/ai') class AiController{
  @Get('resources') list(@Req() request:any){return resolve(request).list();}
  @Get('resources/:id') get(@Req() request:any,@Param('id') id:string){return resolve(request).get(id);}
  @Post('resources') @HttpCode(200) create(@Req() request:any,@Body() input:unknown){return resolve(request).create(input);}
  @Put('resources/:id') save(@Req() request:any,@Param('id') id:string,@Body() input:unknown){return resolve(request).save(id,input);}
 }return AiController;
}
