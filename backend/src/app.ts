import 'reflect-metadata';
import { timingSafeEqual,createHash } from 'node:crypto';
import { Body,Catch,Controller,Get,HttpCode,HttpException,Module,Param,Post,Put,type ArgumentsHost,type CanActivate,type ExceptionFilter,type ExecutionContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter,type NestFastifyApplication } from '@nestjs/platform-fastify';
import type { RuntimeConfig } from './config.ts';
import { OntologyRepository } from './ontology/repository.ts';
import {SharedRepository} from './shared/repository.ts';
import {assertSharedAccess} from './shared/domain.ts';
import {sql} from 'drizzle-orm';
import type {SharedCommand,AccessRequest,SharedState} from '../../frontend/packages/workbench/src/contracts/shared.ts';
import { DomainError,type OntologyModel,type OntologyObject } from './ontology/domain.ts';
import type { ModelingCommand,PublicationTarget,DataPreviewRequest } from '../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
function body(value:unknown):Record<string,unknown> {
  if(!value||typeof value!=='object'||Array.isArray(value)) throw new DomainError('请求内容格式无效。');
  return value as Record<string,unknown>;
}
function revision(value:unknown):number {
  if(!Number.isSafeInteger(value)||Number(value)<0) throw new DomainError('修订号格式无效。');
  return value as number;
}
@Catch()
class ApiErrors implements ExceptionFilter {
  catch(error:unknown,host:ArgumentsHost):void {
    const response=host.switchToHttp().getResponse();
    const status=error instanceof DomainError?error.status:error instanceof HttpException?error.getStatus():500;
    response.status(status===400?422:status).send({message:error instanceof DomainError?error.message:status<500?'请求内容或路径无效。':'持久化操作失败，当前输入仍保留；请重试或重新读取。',code:error instanceof DomainError?error.code:status<500?'INVALID_REQUEST':'PERSISTENCE_FAILED'});
  }
}
export async function createApp(config:RuntimeConfig):Promise<NestFastifyApplication> {
  const repo=new OntologyRepository(config,async(tx,action)=>{
    const rows=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${config.workspaceId} for share`) as unknown as {state:SharedState}[];
    if(!rows[0])throw new DomainError('共享授权尚未初始化。',503,'AUTHORIZATION_UNAVAILABLE');
    assertSharedAccess(rows[0].state,config.operatorId,'ontology',action);
  });
  const shared=new SharedRepository(config);
  @Controller('api/shared')
  class SharedController {
    @Get('state') load(){return shared.load();}
    @Get('history') history(){return shared.history();}
    @Post('commands') @HttpCode(200) command(@Body() input:unknown){const b=body(input);if(typeof b.action!=='string')throw new DomainError('配置操作无效。');return shared.command({revision:revision(b.revision),action:b.action,payload:body(b.payload)} as SharedCommand);}
    @Post('evaluate') @HttpCode(200) evaluate(@Body() input:unknown){return shared.evaluate(body(input) as unknown as AccessRequest);}
    @Post('credentials/check') @HttpCode(200) credential(@Body() input:unknown){return shared.credentialCheck(body(input) as unknown as {id:string;subjectId:string;resourceId:string});}
    @Get('parameters/:centre/:key') parameter(@Param('centre') centre:string,@Param('key') key:string){return shared.parameter(centre,key);}
  }
  @Controller('api/ontology')
  class OntologyController {
    @Get('model') load() { return repo.load(); }
    @Post('modeling/command') @HttpCode(200) command(@Body() input:unknown) {const b=body(input);return repo.command(b.command as ModelingCommand,revision(b.revision));}
    @Post('modeling/check') @HttpCode(200) check(@Body() input:unknown) {return repo.check(body(input).target as PublicationTarget);}
    @Post('modeling/preview') @HttpCode(200) preview(@Body() input:unknown) {return repo.preview(body(input).request as DataPreviewRequest);}
    @Put('model') save(@Body() input:unknown) {const b=body(input);return repo.saveModel(b.model as OntologyModel,revision(b.revision));}
    @Post('import') @HttpCode(200) import(@Body() input:unknown) {const b=body(input);return repo.importModel(b.model as OntologyModel,revision(b.revision));}
    @Get('drafts') list() {return repo.listDrafts();}
    @Post('drafts') @HttpCode(200) create(@Body() input:unknown) {
      const b=body(input);if(b.parentId!==undefined&&typeof b.parentId!=='string') throw new DomainError('上级对象标识格式无效。');
      return repo.createDraft(b.parentId as string|undefined);
    }
    @Post('drafts/copy') @HttpCode(200) copy(@Body() input:unknown) {return repo.copyDraft(body(input).data as OntologyObject);}
    @Put('drafts/:id') saveDraft(@Param('id') id:string,@Body() input:unknown) {
      const b=body(input);return repo.saveDraft(id,{data:b.data as OntologyObject,revision:revision(b.revision),step:b.step as number|undefined});
    }
    @Post('drafts/:id/remove') @HttpCode(200) remove(@Param('id') id:string,@Body() input:unknown) {return repo.removeDraft(id,revision(body(input).revision));}
    @Post('drafts/:id/restore') @HttpCode(200) restore(@Param('id') id:string,@Body() input:unknown) {return repo.restoreDraft(id,revision(body(input).revision));}
    @Post('drafts/:id/complete') @HttpCode(200) complete(@Param('id') id:string,@Body() input:unknown) {return repo.completeDraft(id,revision(body(input).revision));}
  }
  @Controller()
  class HealthController { @Get('health') async health() {await shared.authorize('ontology','read');await repo.load();return {ready:true,scope:'local-development-workspace'};} }
  @Module({controllers:[OntologyController,SharedController,HealthController]}) class AppModule {}
  const app=await NestFactory.create<NestFastifyApplication>(AppModule,new FastifyAdapter({logger:false,bodyLimit:2*1024*1024}),{logger:false});
  const expected=createHash('sha256').update(config.apiToken).digest();
  const guard:CanActivate={async canActivate(context:ExecutionContext) {
    const request=context.switchToHttp().getRequest();
    if(request.method==='GET'&&request.url==='/health') return true;
    const header=request.headers.authorization;
    if(typeof header!=='string'||!header.startsWith('Bearer ')||!timingSafeEqual(createHash('sha256').update(header.slice(7)).digest(),expected)) throw new DomainError('请通过已授权宿主访问本地工作区。',401,'UNAUTHORIZED');
    // Caller headers never choose workspace/operator; the private token binds both.
    if(context.getClass()===OntologyController){
      // Resolve permission from Nest's selected handler, including encoded routes.
      const handler=context.getHandler();
      const read=[OntologyController.prototype.load,OntologyController.prototype.list,OntologyController.prototype.check,OntologyController.prototype.preview].includes(handler as never);
      await shared.authorize('ontology',read?'read':'write');
    }
    return true;
  }};
  app.useGlobalGuards(guard);app.useGlobalFilters(new ApiErrors());
  app.getHttpAdapter().getInstance().addHook('onClose',async()=>{await Promise.all([repo.close(),shared.close()]);});
  await app.init();await app.getHttpAdapter().getInstance().ready();return app;
}
