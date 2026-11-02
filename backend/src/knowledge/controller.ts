import {Body,Controller,HttpCode,Post,Req} from '@nestjs/common';

/**
 * HTTP entry for the knowledge base. The repository existed but had no route, so nothing outside
 * its tests could reach it; this is the missing boundary, not a second permission model.
 */
export function knowledgeController(search:(request:any,input:unknown)=>Promise<unknown>){
 @Controller('api/knowledge')
 class KnowledgeController {
  @Post('search') @HttpCode(200) run(@Req() request:any,@Body() input:unknown){return search(request,input);}
 }
 return KnowledgeController;
}
