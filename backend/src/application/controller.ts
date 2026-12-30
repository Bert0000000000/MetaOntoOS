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
function input(kind:'create'|'capability'|'confirm'|'execute'|'compensate'|'list'|'apps-list'|'app-save'|'app-publish'|'app-retire'|'app-versions'|'app-version-read'|'authoring-catalog'|'app-generate'|'run-start'|'run-list'|'run-close'|'run-event',value:unknown){try{return validateApplicationRequest(kind as 'create',value);}catch{throw new DomainError('应用请求格式无效。',422,'INVALID_APPLICATION_REQUEST');}}
// The repository and provider reject with the bare English code as the message (`reject(code,status)`),
// which would otherwise leak the raw code as the user-facing message. Translate only those identities, keeping
// the status and code intact so clients and tests keep matching on the contract code.
const APPLICATION_MESSAGES:Record<string,string>={APPLICATION_APP_NOT_FOUND:'应用不存在。',APPLICATION_APP_VERSION_NOT_FOUND:'应用版本不存在。',APPLICATION_APP_BUILDER_INVALID:'应用页面定义未通过校验：请确认每个动作绑定至少有一个页面和一个动作入口，页面、说明块和按钮标题不为空，数据列与绑定表单一致。',APPLICATION_APP_FORM_INVALID:'应用表单未通过校验：请检查每个动作绑定的表单字段、名称与必填映射。',APPLICATION_APP_NO_FORM_FIELDS:'该业务动作没有可用于表单的平台属性，无法自动生成应用。',APPLICATION_NOT_FOUND:'应用提案不存在。',APPLICATION_RUN_NOT_FOUND:'应用运行记录不存在。',APPLICATION_RUN_CLOSED:'本次运行已结束，请重新进入应用。',APPLICATION_RUN_PROPOSAL_MISMATCH:'提案与本次运行不属于同一应用或账号。',APPLICATION_WORKSPACE_UNAVAILABLE:'当前工作区不可用，请重新登录。',APPLICATION_READ_FORBIDDEN:'当前账号没有查看应用中心的权限。',APPLICATION_WRITE_FORBIDDEN:'当前账号没有发起或确认应用的权限。',APPLICATION_ACTOR_FORBIDDEN:'当前账号不是演示成员，无法访问应用中心。'};
const applicationMessage=(status:number):string=>status===403?'当前账号没有执行该应用操作的权限。':status===404?'应用资源不存在。':status===409?'应用状态已变化，请重新读取提案。':status===503?'应用服务暂不可用，请稍后重试。':'应用请求未完成，请核对提案内容。';
export function translateApplicationError(error:unknown):never {
 if(error instanceof DomainError&&typeof error.code==='string'&&error.message===error.code)throw new DomainError(APPLICATION_MESSAGES[error.code]??applicationMessage(error.status),error.status,error.code);
 throw error;
}
const complete=<T>(call:()=>T|Promise<T>):Promise<T>=>Promise.resolve().then(call).catch(translateApplicationError);
export function applicationController(repository:ApplicationRepository){
 @Controller('api/application')
 class ApplicationController {
  @Post('capability') @HttpCode(200) capability(@Req() r:Request,@Body() b:unknown){return complete(()=>repository.capability(actor(r),input('capability',b)));}
  @Post('proposals') @HttpCode(200) create(@Req() r:Request,@Body() b:unknown){return complete(()=>repository.create(actor(r),input('create',b)));}
  @Post('proposals/list') @HttpCode(200) list(@Req() r:Request,@Body() b:unknown){return complete(()=>repository.list(actor(r),input('list',b)));}
  @Get('proposals/:id') read(@Req() r:Request,@Param('id') id:string){return complete(()=>repository.read(actor(r),id));}
  @Post('proposals/:id/confirm') @HttpCode(200) confirm(@Req() r:Request,@Param('id') id:string,@Body() b:unknown){return complete(()=>repository.confirm(actor(r),id,input('confirm',b)));}
  @Post('proposals/:id/execute') @HttpCode(200) execute(@Req() r:Request,@Param('id') id:string,@Body() b:unknown){return complete(()=>repository.execute(actor(r),id,input('execute',b)));}
   @Post('proposals/:id/compensate') @HttpCode(200) compensate(@Req() r:Request,@Param('id') id:string,@Body() b:unknown){return complete(()=>repository.compensate(actor(r),id,input('compensate',b)));}
   @Post('apps/list') @HttpCode(200) appsList(@Req() r:Request,@Body() b:unknown){return complete(()=>repository.appsList(actor(r),input('apps-list',b)));}
   @Post('apps/save') @HttpCode(200) appSave(@Req() r:Request,@Body() b:unknown){return complete(()=>repository.appSave(actor(r),input('app-save',b)));}
   @Post('authoring/catalog') @HttpCode(200) authoringCatalog(@Req() r:Request,@Body() b:unknown){return complete(()=>repository.authoringCatalog(actor(r),input('authoring-catalog',b)));}
   @Post('apps/generate') @HttpCode(200) appGenerate(@Req() r:Request,@Body() b:unknown){return complete(()=>repository.appGenerate(actor(r),input('app-generate',b)));}
   @Get('apps/:id') appRead(@Req() r:Request,@Param('id') id:string){return complete(()=>repository.appRead(actor(r),id));}
   @Post('apps/:id/publish') @HttpCode(200) appPublish(@Req() r:Request,@Param('id') id:string,@Body() b:unknown){return complete(()=>repository.appPublish(actor(r),id,input('app-publish',b)));}
   @Post('apps/:id/retire') @HttpCode(200) appRetire(@Req() r:Request,@Param('id') id:string,@Body() b:unknown){return complete(()=>repository.appRetire(actor(r),id,input('app-retire',b)));}
   @Get('apps/:id/versions') appVersions(@Req() r:Request,@Param('id') id:string){return complete(()=>repository.appVersions(actor(r),id));}
   @Get('apps/:id/versions/:version') appVersionRead(@Req() r:Request,@Param('id') id:string,@Param('version') version:string){return complete(()=>repository.appVersionRead(actor(r),id,version));}
   @Post('runs/start') @HttpCode(200) runStart(@Req() r:Request,@Body() b:unknown){return complete(()=>repository.runStart(actor(r),input('run-start',b)));}
   @Post('runs/list') @HttpCode(200) runList(@Req() r:Request,@Body() b:unknown){return complete(()=>repository.runList(actor(r),input('run-list',b)));}
   @Get('runs/:id') runRead(@Req() r:Request,@Param('id') id:string){return complete(()=>repository.runRead(actor(r),id));}
   @Post('runs/:id/events') @HttpCode(200) runEvent(@Req() r:Request,@Param('id') id:string,@Body() b:unknown){return complete(()=>repository.runEvent(actor(r),id,input('run-event',b)));}
   @Post('runs/:id/close') @HttpCode(200) runClose(@Req() r:Request,@Param('id') id:string,@Body() b:unknown){return complete(()=>repository.runClose(actor(r),id,input('run-close',b)));}
  }
 return ApplicationController;
}
