import {Body,Controller,Get,HttpCode,Param,Post,Req} from '@nestjs/common';
import {APPLICATION_INGRESS_HEADER,validateApplicationRequest} from '../../../frontend/packages/workbench/src/contracts/application.mjs';
import type {VerifiedIdentity} from '../identity/service.ts';
import {DomainError} from '../ontology/domain.ts';
import {ApplicationRepository,type ApplicationActor} from './repository.ts';
type Request={identity?:VerifiedIdentity;url:string;headers:Record<string,unknown>};
function actor(request:Request):ApplicationActor {
 if(!request.identity)throw new DomainError('请登录。',401,'UNAUTHORIZED');
 const channel=request.headers[APPLICATION_INGRESS_HEADER];
 if(channel!=='human'&&channel!=='agent')throw new DomainError('需要受信应用入口。',403,'APPLICATION_INGRESS_REQUIRED');
 if(Object.keys(request.headers).some(name=>/^x-(?:account|identity|workspace|user|operator|principal|tenant|role|channel)(?:-|$)/i.test(name))||request.url.includes('?')||request.url.includes('%')||request.url.includes('..'))throw new DomainError('应用请求不得声明身份或附加路径。',422,'CALLER_IDENTITY_FORBIDDEN');
 return {identity:request.identity,invocation:channel};
}
function input(kind:'create'|'capability'|'confirm'|'execute'|'compensate'|'list'|'apps-list'|'app-save'|'app-publish'|'app-retire',value:unknown){try{return validateApplicationRequest(kind as 'create',value);}catch{throw new DomainError('应用请求格式无效。',422,'INVALID_APPLICATION_REQUEST');}}
export function applicationController(repository:ApplicationRepository){
 @Controller('api/application')
 class ApplicationController {
  @Post('capability') @HttpCode(200) capability(@Req() r:Request,@Body() b:unknown){return repository.capability(actor(r),input('capability',b));}
  @Post('proposals') @HttpCode(200) create(@Req() r:Request,@Body() b:unknown){return repository.create(actor(r),input('create',b));}
  @Post('proposals/list') @HttpCode(200) list(@Req() r:Request,@Body() b:unknown){return repository.list(actor(r),input('list',b));}
  @Get('proposals/:id') read(@Req() r:Request,@Param('id') id:string){return repository.read(actor(r),id);}
  @Post('proposals/:id/confirm') @HttpCode(200) confirm(@Req() r:Request,@Param('id') id:string,@Body() b:unknown){return repository.confirm(actor(r),id,input('confirm',b));}
  @Post('proposals/:id/execute') @HttpCode(200) execute(@Req() r:Request,@Param('id') id:string,@Body() b:unknown){return repository.execute(actor(r),id,input('execute',b));}
   @Post('proposals/:id/compensate') @HttpCode(200) compensate(@Req() r:Request,@Param('id') id:string,@Body() b:unknown){return repository.compensate(actor(r),id,input('compensate',b));}
   @Post('apps/list') @HttpCode(200) appsList(@Req() r:Request,@Body() b:unknown){return repository.appsList(actor(r),input('apps-list',b));}
   @Post('apps/save') @HttpCode(200) appSave(@Req() r:Request,@Body() b:unknown){return repository.appSave(actor(r),input('app-save',b));}
   @Get('apps/:id') appRead(@Req() r:Request,@Param('id') id:string){return repository.appRead(actor(r),id);}
   @Post('apps/:id/publish') @HttpCode(200) appPublish(@Req() r:Request,@Param('id') id:string,@Body() b:unknown){return repository.appPublish(actor(r),id,input('app-publish',b));}
   @Post('apps/:id/retire') @HttpCode(200) appRetire(@Req() r:Request,@Param('id') id:string,@Body() b:unknown){return repository.appRetire(actor(r),id,input('app-retire',b));}
 }
 return ApplicationController;
}
