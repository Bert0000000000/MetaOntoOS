import {Body,Controller,Get,HttpCode,Post,Query,Req} from '@nestjs/common';

/**
 * HTTP entry for the knowledge base. The repository existed but had no route, so nothing outside
 * its tests could reach it; this is the missing boundary, not a second permission model.
 */
export function knowledgeController(run:(request:any,action:'search'|'similar'|'ingest'|'list'|'combined',input:unknown)=>Promise<unknown>){
 @Controller('api/knowledge')
 class KnowledgeController {
  @Post('search') @HttpCode(200) search(@Req() request:any,@Body() input:unknown){return run(request,'search',input);}
  @Post('similar') @HttpCode(200) similar(@Req() request:any,@Body() input:unknown){return run(request,'similar',input);}
  @Post('combined') @HttpCode(200) combined(@Req() request:any,@Body() input:unknown){return run(request,'combined',input);}
  @Post('documents') @HttpCode(200) ingest(@Req() request:any,@Body() input:unknown){return run(request,'ingest',input);}
  @Get('documents') list(@Req() request:any,@Query() query:Record<string,unknown>){return run(request,'list',query);}
 }
 return KnowledgeController;
}
