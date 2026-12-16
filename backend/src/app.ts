import {DataMappingService} from './data-mapping/service.ts';
import {mappingController} from './data-mapping/controller.ts';
import {KnowledgeRepository} from './knowledge/repository.ts';
import {knowledgeController} from './knowledge/controller.ts';
import 'reflect-metadata';
import {PlatformKernelService} from './ontology-kernel/platform-service.ts';
import {ReleaseDataGuard,repositoryReleaseDataProbe} from './ontology-kernel/release-data-guard.ts';
import {PublishConsumerGuard} from './ontology-kernel/publish-consumer-guard.ts';
import {PostgresPublishConsumerProbe} from './application/publish-consumer-probe.ts';
import {commandBodyBytes,commandBodyLimit,COMMAND_BODY_LIMIT,MODEL_SAVE_BODY_LIMIT,semanticControllers,semanticIdentityHeader} from './ontology-kernel/controller.ts';
import {ApplicationRepository} from './application/repository.ts';
import type {ActiveModelReader} from './ontology-kernel/model-reader.ts';
import {applicationController} from './application/controller.ts';
import {APPLICATION_LIMITS} from '../../frontend/packages/workbench/src/contracts/application.mjs';
import {AiRepository} from './ai/repository.ts';
import {AI_REQUEST_BYTES} from '../../frontend/packages/workbench/src/contracts/ai-limits.ts';
import {aiController} from './ai/controller.ts';
import {DataRepository} from './data/repository.ts';
import {dataController} from './data/controller.ts';
import {DataImpactService} from './data/impact-analysis.ts';
import {PlatformRecordService} from './data/platform-records.ts';
import {DataIntegrationRepository} from './data/integration-repository.ts';
import {DataIntegrationRuntime,DataIntegrationServiceImpl} from './data/integration-service.ts';
import {dataIntegrationController} from './data/integration-controller.ts';
import {ScheduleDispatchStore} from './data/scheduler-store.ts';
import {SchedulerWorker} from './data/scheduler-worker.ts';
import {EventOutboxStore} from './data/event-store.ts';
import {EventRelay} from './data/event-relay.ts';
import {createHttpEventSink} from './data/event-sink.ts';
import {NotificationStore,StaleNotificationWorker} from './data/notifications-store.ts';
import {notificationController} from './data/notifications-controller.ts';
import {metadataChangesController} from './data/metadata-changes-controller.ts';
import {ParsedFileRegistrationRepository} from './data/registration.ts';
import {DATA_REGISTRATION_CHANNEL_ENV,KernelFirstParsedFileRegistration,dataRegistrationChannel} from './data/kernel-first-registration.ts';
import {PostgresModelChangeLock} from './ontology-kernel/model-change-lock.ts';
import {ModelCallRepository} from './ai/model-call-repository.ts';
import {ModelCallRuntime,ModelCallService} from './ai/model-call-service.ts';
import {timingSafeEqual,createHash} from 'node:crypto';
import {createObjectStore,type ObjectStoreLike} from './storage/object-store.ts';
import {finishRequest,recordAuthFailure,recordHealthSuccess,recordRequest,renderMetrics,startRequest} from './observability/metrics.ts';
import {ServiceCallLog,serviceCallSurface} from './observability/service-calls.ts';
import {Body,Catch,Controller,Get,Header,HttpCode,HttpException,Module,Param,Post,Put,Query,Req,Res,type ArgumentsHost,type CanActivate,type ExceptionFilter,type ExecutionContext,type OnApplicationShutdown} from '@nestjs/common';
import {NestFactory} from '@nestjs/core';
import {FastifyAdapter,type NestFastifyApplication} from '@nestjs/platform-fastify';
import type {FastifyReply} from 'fastify';
import {resolveEventRelayConfig,resolveSchedulerConfig,resolveStaleCheckConfig,legacyModelingMode,LEGACY_MODELING_RETIRED_MESSAGE,LEGACY_MODEL_READ_RETIRED_MESSAGE,LEGACY_MODEL_READ_RETIRED_CODE,type RuntimeConfig} from './config.ts';
import {OntologyRepository} from './ontology/repository.ts';
import {OBJECT_QUERY_LIMITS,validateObjectQueryEnvelope} from '../../frontend/packages/workbench/src/contracts/object-query.mjs';
import {SharedRepository} from './shared/repository.ts';
import {PersonalAiRepository} from './personal-ai/repository.ts';
import {NativeCredentialRepository} from './personal-ai/native-credentials.ts';
import {PERSONAL_AI_ACCOUNT_MATCH_HEADER,isPersonalAiAccountMatch} from '../../frontend/packages/workbench/src/contracts/personal-ai.ts';
import {assertSharedAccess} from './shared/domain.ts';
import {assertActorSession} from './shared/actor-session.ts';
import {IdentityService,type VerifiedIdentity,type IdentitySession} from './identity/service.ts';
import {sql} from 'drizzle-orm';
import type {SharedCommand,AccessRequest,SharedState} from '../../frontend/packages/workbench/src/contracts/shared.ts';
import {DomainError,type OntologyModel,type OntologyObject} from './ontology/domain.ts';
import type {ModelingCommand,PublicationTarget} from '../../frontend/packages/workbench/src/contracts/ontology-modeling.ts';
import {RecognitionRepository} from './recognition/repository.ts';
import {RecognitionKernelAdoption} from './recognition/kernel-adoption.ts';
import {KernelFirstRecognitionAdoption,recognitionAdoptionChannel} from './recognition/kernel-first-adoption.ts';
import {RecognitionServiceImpl,type RecognitionAnalyzer} from './recognition/service.ts';
import {createRecognitionAnalyzer} from './recognition/transport.ts';
import type {CreateRecognitionInput,AnalyzeRecognitionInput,PrepareRecognitionInput,SubmitRecognitionInput,RecognitionAdoptionInput,SaveRecognitionDraftInput,BuildRecognitionIndexInput,SuggestRecognitionIndexInput} from '../../frontend/packages/workbench/src/contracts/recognition.ts';

interface IdentityRequest {headers:Record<string,string|undefined>;method:string;url:string;identity?:VerifiedIdentity}
function body(value:unknown):Record<string,unknown> {
  if(!value||typeof value!=='object'||Array.isArray(value))throw new DomainError('请求内容格式无效。');return value as Record<string,unknown>;
}
function authBody(value:unknown,fields:string[]):Record<string,string> {
  const input=body(value);
  if(Object.keys(input).some(key=>!fields.includes(key))||fields.some(key=>typeof input[key]!=='string')||JSON.stringify(input).length>16384)throw new DomainError('账号请求格式无效。');
  return input as Record<string,string>;
}
function revision(value:unknown):number {if(!Number.isSafeInteger(value)||Number(value)<0)throw new DomainError('修订号格式无效。');return value as number;}
/** Query writes carry a JSON envelope only; `text/plain` must fail as a media-type error, not as a body-shape one. */
const jsonMediaType=(request:{headers:Record<string,string|undefined>})=>/^application\/json(?:\s*;.*)?$/iu.test(request.headers['content-type']??'');
/**
 * `X-MetaOntoOS-Account-Match` is the platform's own account-binding marker: the official
 * frontend sets it, the personal-runtime broker forwards it on object queries, and the gateway
 * strips it before delegating. Data/shared accept and ignore it for compatibility. The ontology
 * object/measure query boundary validates it instead: when present it must equal the verified
 * identity, so a direct 3104 request cannot claim another account (GitHub #101).
 */
const callerIdentityHeader=(name:string)=>semanticIdentityHeader(name)&&name.toLowerCase()!=='x-metaontoos-account-match';
const assertAccountMatch=(request:IdentityRequest)=>{
  const match=request.headers['x-metaontoos-account-match'];
  if(match===undefined)return;
  if(typeof match!=='string'||match!==request.identity?.id)throw new DomainError('请求声明的账号与当前会话不一致。',422,'CALLER_IDENTITY_FORBIDDEN');
};
/** `limit` is optional and defaults to the historic 100; anything outside 1–500 is rejected instead of ignored. */
const sharedHistoryLimit=(value:string|undefined):number|undefined=>{
  if(value===undefined)return undefined;
  if(!/^[1-9][0-9]{0,2}$/u.test(value)||Number(value)>500)throw new DomainError('历史记录条数无效：limit 必须为 1–500 的整数。',422,'INVALID_REQUEST');
  return Number(value);
};
/** One instance of each worker per app; stopped on both Nest shutdown and Fastify close. */
class SchedulerShutdown implements OnApplicationShutdown {
  constructor(private readonly workers:{stop:()=>Promise<void>}[]){}
  async onApplicationShutdown():Promise<void>{await Promise.all(this.workers.map(worker=>worker.stop()));}
}
/** PostgreSQL query cancellation or lock timeout: a retryable dependency state, not a persistence defect. */
const DATABASE_BUSY_CODES=new Set(['57014','55P03']);
function databaseBusy(error:unknown):boolean {
  let current:unknown=error;
  for(let depth=0;depth<4&&current!==null&&current!==undefined;depth++){
    if(current instanceof DomainError||current instanceof HttpException)return false;
    const code=(current as {code?:unknown}).code;
    if(typeof code==='string'&&DATABASE_BUSY_CODES.has(code))return true;
    current=(current as {cause?:unknown}).cause;
  }
  return false;
}
export function apiErrorStatus(error:unknown):number {
  if(error instanceof DomainError)return error.status;
  if(error instanceof HttpException)return error.getStatus();
  return databaseBusy(error)?503:500;
}
/** Bounded, credential-free cause for the server log; request bodies, headers and cookies never enter it. */
export function apiErrorCause(error:unknown):{name:string;code:string|null;message:string;cause?:unknown[]}|null {
  if(error===null||error===undefined)return null;
  const chain:Array<{name:string;code:string|null;message:string}>=[];
  let current:unknown=error;
  for(let depth=0;depth<4&&current!==null&&current!==undefined;depth++){
    const name=typeof (current as {name?:unknown}).name==='string'?(current as {name:string}).name:'Error';
    const code=typeof (current as {code?:unknown}).code==='string'?(current as {code:string}).code:null;
    const message=typeof (current as {message?:unknown}).message==='string'?(current as {message:string}).message.slice(0,300):'';
    chain.push({name,code,message});
    current=(current as {cause?:unknown}).cause;
  }
  return chain.length===1?chain[0]!:({...chain[0]!,cause:chain.slice(1)});
}
@Catch()
class ApiErrors implements ExceptionFilter {
  catch(error:unknown,host:ArgumentsHost):void {
    const response=host.switchToHttp().getResponse();
    const status=apiErrorStatus(error);
    const busy=status===503&&databaseBusy(error);
    // Only the closed auth enum enters the metric; messages, headers and identities never do.
    if(status===401||status===403)recordAuthFailure(status===403?'forbidden':error instanceof DomainError&&error.code==='SESSION_EXPIRED'?'expired':'unauthenticated');
    if(status>=500){
      const request=host.switchToHttp().getRequest<{method?:string;url?:string}>();
      console.error('[api] request failed',{status,method:request?.method??null,path:String(request?.url??'').split('?')[0]||null,cause:JSON.stringify(apiErrorCause(error))});
    }
    if(error instanceof DomainError&&error.retryAfter!==undefined)response.header('Retry-After',String(error.retryAfter));
    response.status(status===400?422:status).send({message:error instanceof DomainError?error.message:status<500?'请求内容或路径无效。':busy?'数据正在被其他操作占用，请稍后重试。':'持久化操作失败，当前输入仍保留；请重试或重新读取。',code:error instanceof DomainError?error.code:status<500?'INVALID_REQUEST':busy?'DATA_BUSY':'PERSISTENCE_FAILED',...(error instanceof DomainError&&error.code==='APPLICATION_COMMIT_UNKNOWN'?{status:'unknown',reconciliation:'read-proposal-and-retry-same-key'}:{})});
  }
}
export async function createApp(config:RuntimeConfig,options:{recognitionAnalyzer?:RecognitionAnalyzer;objectStore?:ObjectStoreLike;applicationModelReader?:ActiveModelReader}={}):Promise<NestFastifyApplication> {
  // The recognition write path cannot work without a store: build it from configuration unless a caller injected one.
  const objectStore=options.objectStore??(config.objectStorage?createObjectStore(config.objectStorage):undefined);
  const repo=new OntologyRepository(config,async(tx,action,scope)=>{
    const rows=await tx.execute(sql`select state from metaontoos_shared.workspaces where id=${config.workspaceId} for key share`) as unknown as {state:SharedState}[];
    if(!rows[0])throw new DomainError('共享授权尚未初始化。',503,'AUTHORIZATION_UNAVAILABLE');
    assertActorSession(rows[0].state,scope);
    assertSharedAccess(rows[0].state,scope.principalId??scope.operatorId,'ontology',action);
  },objectStore?{objectStore}:undefined);
  const shared=new SharedRepository(config),personalAi=new PersonalAiRepository(config),nativeCredentials=new NativeCredentialRepository(config),identity=config.auth?new IdentityService(config):null;
  // Preview hosts still need the operator workspace so the published dsh config,
  // brand and feature flags resolve before the first shared-state load. The CI
  // platform browser host opts in explicitly; ordinary preview tests keep their
  // existing empty-workspace expectations.
  if(identity||process.env.METAONTOOS_PREVIEW_BOOTSTRAP==='true')await shared.prepare();
  const ai=new AiRepository(config);
  // Phase 3 §5.3: recognition adoption is a kernel command. Slice 2B puts the kernel-first executor
  // behind a server-only environment flag; the default remains the legacy PostgreSQL outbox channel.
  // Browser input cannot select the channel, and a rollback only switches wiring back to legacy.
  const adoptionChannel=recognitionAdoptionChannel();
  if(adoptionChannel==='kernel-first')console.info('[recognition] adoption channel kernel-first');
  const adoption=adoptionChannel==='kernel-first'?new KernelFirstRecognitionAdoption(config):new RecognitionKernelAdoption(config);
  // Slice 3B: data registration has the same server-only channel switch. Kernel-first is the
  // ADR 0024 default; a deployment without a kernel (unit fixtures, legacy hosts) keeps the
  // synchronous PG channel unless the operator explicitly demanded kernel-first. Browser input
  // cannot choose either.
  let registrationChannel=dataRegistrationChannel();
  if(registrationChannel==='kernel-first'&&!config.ontologyKernel){
    const explicit=process.env[DATA_REGISTRATION_CHANNEL_ENV];
    if(explicit!==undefined&&explicit!=='')throw new Error('Data registration kernel-first channel requires a semantic kernel.');
    registrationChannel='legacy';
  }
  if(registrationChannel==='kernel-first')console.info('[data] registration channel kernel-first');
  // One dedicated advisory-lock client per app (separate from the ontology pool), shared by every
  // request; the executor itself is per-request because PostgreSQL reads are actor-scoped.
  const registrationLock=registrationChannel==='kernel-first'?new PostgresModelChangeLock(config):null;
  const publishConsumers=new PublishConsumerGuard(new PostgresPublishConsumerProbe(config));
  const semantic=new PlatformKernelService(config,undefined,undefined,undefined,adoption,new ReleaseDataGuard(repositoryReleaseDataProbe(repo)),publishConsumers),{SemanticDataController,OntologyKernelController}=semanticControllers(semantic);
  const mapping=new DataMappingService(config),DataMappingController=mappingController(mapping);
  const application=new ApplicationRepository(config,options.applicationModelReader),ApplicationController=applicationController(application);
  const data=new DataRepository(config);
  const impact=new DataImpactService(config),records=new PlatformRecordService(config);
  const integration=new DataIntegrationRepository(config),integrationRuntime=new DataIntegrationRuntime();
  // The built-in worker acts as the configured operator, not as a browser session. It is created
  // once per app and stays disabled unless the runtime explicitly sets scheduler.enabled=true.
  const schedulerConfig=resolveSchedulerConfig(config.scheduler);
  const scheduler=schedulerConfig.enabled?(()=>{
    const systemConfig={...config,auth:undefined},repo=new DataIntegrationRepository(systemConfig),service=new DataIntegrationServiceImpl(repo,integrationRuntime,systemConfig);
    return {repo,worker:new SchedulerWorker({port:new ScheduleDispatchStore(systemConfig,repo.connection),schedules:()=>repo.schedules(),runner:{run:item=>service.runSchedule({datasetId:item.datasetId,expectedDueAt:item.slot})},config:schedulerConfig,onError:error=>console.error('[scheduler]',error instanceof Error?error.message:'scheduler error')})};
  })():null;
  // The outbox relay has the same posture as the scheduler: one optional worker per app, disabled
  // by default, acting as the configured operator. A configured sink must be a controlled HTTP
  // origin approved by dataNetwork; without a sink it is an explicit internal no-op bus.
  const eventRelayConfig=resolveEventRelayConfig(config.events?.relay);
  const eventRelay=eventRelayConfig.enabled?(()=>{
    const systemConfig={...config,auth:undefined},repo=new DataIntegrationRepository(systemConfig);
    const sink=eventRelayConfig.sinkUrl?createHttpEventSink({url:eventRelayConfig.sinkUrl,policy:config.dataNetwork}):undefined;
    return {repo,worker:new EventRelay({port:new EventOutboxStore(systemConfig,repo.connection),config:eventRelayConfig,sink,onError:error=>console.error('[events]',error instanceof Error?error.message:'event relay error')})};
  })():null;
  // The in-app inbox is always readable. The stale scan is a separate opt-in worker because it
  // reads dataset/run evidence on a schedule; it never writes business facts.
  const notifications=new NotificationStore(config);
  const staleCheckConfig=resolveStaleCheckConfig(config.notifications?.staleCheck);
  const staleNotifications=staleCheckConfig.enabled?(()=>{
    const systemConfig={...config,auth:undefined};
    return {worker:new StaleNotificationWorker({store:new NotificationStore(systemConfig),config:staleCheckConfig,onError:error=>console.error('[notifications]',error instanceof Error?error.message:'stale scan error')})};
  })():null;
  const NotificationController=notificationController((request:IdentityRequest)=>request.identity?notifications.forActor(request.identity):notifications);
  const DataController=dataController((request:IdentityRequest)=>request.identity?data.forActor(request.identity):data,(request:IdentityRequest)=>{
    const repository=request.identity?repo.forActor(request.identity):repo;
    return registrationChannel==='kernel-first'?new KernelFirstParsedFileRegistration(config,{ontology:repository,lock:registrationLock!}):new ParsedFileRegistrationRepository(repository);
  },detail=>{if(detail.asset.status==='disabled'&&detail.integration)integrationRuntime.cancelDataset(config.workspaceId,detail.integration.datasetId);},()=>impact,()=>records);
  const MetadataChangesController=metadataChangesController((request:IdentityRequest)=>new DataIntegrationServiceImpl(request.identity?integration.forActor(request.identity):integration,integrationRuntime,request.identity?{...config,principalId:request.identity.principalId,sessionCreatedAt:request.identity.createdAt}:config,async()=>{if(identity)await identity.assertCurrentSession(request.headers.cookie,request.identity);}));
  const DataIntegrationController=dataIntegrationController((request:IdentityRequest)=>new DataIntegrationServiceImpl(request.identity?integration.forActor(request.identity):integration,integrationRuntime,request.identity?{...config,principalId:request.identity.principalId,sessionCreatedAt:request.identity.createdAt}:config,async()=>{if(identity)await identity.assertCurrentSession(request.headers.cookie,request.identity);}));
  const modelCalls=new ModelCallRepository(config),modelRuntime=new ModelCallRuntime();
  const AiController=aiController((request:IdentityRequest)=>request.identity?ai.forActor(request.identity):ai,(request:IdentityRequest)=>new ModelCallService(request.identity?modelCalls.forActor(request.identity):modelCalls,modelRuntime,config.modelNetwork,async()=>{
    if(identity)await identity.assertCurrentSession(request.headers.cookie,request.identity);
  }));
  const sharedFor=(request:IdentityRequest)=>request.identity?shared.forActor(request.identity):shared;
  const ontologyFor=(request:IdentityRequest)=>request.identity?repo.forActor(request.identity):repo;
  const recognitionRuns=new Map<string,AbortController>();
  const recognitionAnalyzer=options.recognitionAnalyzer??(config.recognitionBridge?createRecognitionAnalyzer(config.recognitionBridge):undefined);
  const recognitionFor=(request:IdentityRequest)=>new RecognitionServiceImpl(new RecognitionRepository(ontologyFor(request),objectStore),request.identity&&config.recognitionBridge&&!options.recognitionAnalyzer?createRecognitionAnalyzer(config.recognitionBridge,{cookie:(request.headers.cookie??'').split(';').map(part=>part.trim()).find(part=>part.startsWith('metaontoos_session='))??'',accountId:request.identity.id}):recognitionAnalyzer,recognitionRuns);
  const KnowledgeController=knowledgeController(async(request:IdentityRequest,action,input)=>{
    const knowledge=new KnowledgeRepository({...config,principalId:request.identity?.principalId,sessionCreatedAt:request.identity?.createdAt},sharedFor(request));
    try{return action==='search'?await knowledge.search(input):action==='similar'?await knowledge.similar(input):action==='combined'?await knowledge.combined(input):action==='ingest'?await knowledge.ingest(input):await knowledge.list(input);}finally{await knowledge.close();}
  });
  const requireIdentity=()=>{if(!identity)throw new DomainError('账号服务尚未配置。',503,'IDENTITY_UNAVAILABLE');return identity;};
  // Legacy modeling retirement (plan §2.5): only user-facing writes are frozen. The internal
  // model-change channel (outbox flush) and the kernel command routes are outside this gate.
  const legacyMode=legacyModelingMode(config);
  const assertLegacyWritable=()=>{if(legacyMode!=='writable')throw new DomainError(LEGACY_MODELING_RETIRED_MESSAGE,410,'LEGACY_MODELING_RETIRED');};
  const liveIdentityReadInFlight=new Map<string,Promise<VerifiedIdentity>>();
  function resolveLiveIdentityRead(cookie:string|undefined):Promise<VerifiedIdentity>{
    const service=requireIdentity();
    const values=typeof cookie==='string'&&cookie.length<=8192?cookie.split(';').map(part=>part.trim()).filter(part=>part.startsWith('metaontoos_session=')):[];
    // Invalid/duplicate cookies must pass through the normal fail-closed parser,
    // never join an admitted request merely because one valid value is present.
    if(values.length!==1||!/^metaontoos_session=[A-Za-z0-9_-]{43}$/.test(values[0]!))return service.resolve(cookie);
    const key=createHash('sha256').update(values[0]!).digest('hex'),existing=liveIdentityReadInFlight.get(key);
    if(existing)return existing;
    // Overlapping session/native identity reads share one linearized resolve,
    // never a completed admission. Native repository execute still locks and
    // rechecks the current session/account/workspace, policy and expiry itself.
    const pending=service.resolve(values[0]!);liveIdentityReadInFlight.set(key,pending);
    const remove=()=>{liveIdentityReadInFlight.delete(key);};
    void pending.then(remove,remove);return pending;
  }
  const sessionResult=(result:IdentitySession,response:FastifyReply)=>{response.header('Set-Cookie',result.cookie);return {user:result.user,expiresAt:result.expiresAt};};
  const attempts=new Map<string,{count:number;until:number}>();
  function limit(kind:string,email:string) {
    const now=Date.now(),key=kind+':'+createHash('sha256').update(email.trim().toLowerCase()).digest('hex');
    for(const [id,item] of attempts)if(item.until<=now)attempts.delete(id);
    if(attempts.size>=1000&&!attempts.has(key))throw new DomainError('请求过于频繁，请稍后重试。',429,'RATE_LIMITED',60);
    const value=attempts.get(key)??{count:0,until:now+60000};value.count++;attempts.set(key,value);
    if(value.count>8)throw new DomainError('请求过于频繁，请稍后重试。',429,'RATE_LIMITED',Math.max(1,Math.ceil((value.until-now)/1000)));
    return ()=>attempts.delete(key);
  }
  @Controller('api/auth')
  class IdentityController {
    @Get('config') config(){return identity?identity.publicConfig():{mode:'preview'};}
    @Post('login') @HttpCode(200) async login(@Body() input:unknown,@Res({passthrough:true}) response:FastifyReply){const b=authBody(input,['email','password']);const succeeded=limit('login',b.email!);const result=await requireIdentity().login(b as {email:string;password:string});succeeded();return sessionResult(result,response);}
    @Post('initialize') @HttpCode(200) async initialize(@Body() input:unknown,@Res({passthrough:true}) response:FastifyReply){const b=authBody(input,['email','password','bootstrapToken']);const succeeded=limit('initialize','administrator');const result=await requireIdentity().initialize(b as {email:string;password:string;bootstrapToken:string});succeeded();return sessionResult(result,response);}
    @Post('dev-session') @HttpCode(200) async devSession(@Res({passthrough:true}) response:FastifyReply){const result=await requireIdentity().devSession();response.header('Cache-Control','no-store');return sessionResult(result,response);}
    @Get('session') async session(@Req() request:IdentityRequest){const user=await resolveLiveIdentityRead(request.headers.cookie);return {user:{id:user.id,email:user.email,principalId:user.principalId,label:user.label},expiresAt:user.expiresAt,capabilities:{dshAdmin:user.dshAdmin===true}};}
    @Post('logout') @HttpCode(200) async logout(@Req() request:IdentityRequest,@Res({passthrough:true}) response:FastifyReply){await requireIdentity().logout(request.headers.cookie);response.header('Set-Cookie','metaontoos_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'+(config.webOrigin?.startsWith('https:')?'; Secure':''));return {ok:true};}
    @Get('accounts') async accounts(@Req() request:IdentityRequest){const service=requireIdentity();return service.listAccounts(await resolveLiveIdentityRead(request.headers.cookie));}
    @Post('accounts') @HttpCode(200) async create(@Req() request:IdentityRequest,@Body() input:unknown){const b=authBody(input,['principalId','email','password']),service=requireIdentity(),actor=await service.resolve(request.headers.cookie),succeeded=limit('account:'+actor.id,b.email!);const account=await service.createAccount(actor,b as {principalId:string;email:string;password:string});succeeded();return account;}
  }
  @Controller('api/internal/dsh')
  class DshConfigController {
    @Get('config') config(){return shared.readPublishedDshConfig();}
    @Get('brand') brand(){return shared.readPublishedBrand();}
    @Get('version') version(){return shared.readDshVersion();}
    @Post('version') @HttpCode(200) saveVersion(@Body() input:unknown){return shared.persistDshVersion(input);}
    @Post('feature') @HttpCode(200) feature(@Body() input:unknown){const value=body(input);if(typeof value.principalId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(value.principalId)||typeof value.feature!=='string'||typeof value.enabled!=='boolean')throw new DomainError('原生插件同步参数无效。');return shared.forActor({principalId:value.principalId,createdAt:new Date().toISOString()}).publishDshFlag(value.feature,value.enabled);}
  }
  @Controller('api/personal-ai')
  class PersonalAiController {
    @Get('config') load(@Req() request:IdentityRequest){return personalAi.load(request.identity!);}
    @Post('commands') @HttpCode(200) command(@Req() request:IdentityRequest,@Body() input:unknown){return personalAi.command(request.identity!,input);}
  }
  @Controller('api/internal/personal-runtime')
  class NativeCredentialController {
    @Post('credentials') @HttpCode(200) async execute(@Req() request:IdentityRequest,@Body() input:unknown,@Res() response:FastifyReply){
      // Fastify sends returned strings as text. The private protocol includes
      // raw JSON string values, so serialize every result with the same codec.
      return response.type('application/json').send(JSON.stringify((await nativeCredentials.execute(request.identity!,input))??null));
    }
  }
  @Controller('api/shared')
  class SharedController {
    @Get('state') load(@Req() request:IdentityRequest){return sharedFor(request).load();}
    @Get('history') history(@Req() request:IdentityRequest,@Query('limit') limit?:string){return sharedFor(request).history(sharedHistoryLimit(limit));}
    @Post('commands') @HttpCode(200) command(@Req() request:IdentityRequest,@Body() input:unknown){const b=body(input);if(typeof b.action!=='string')throw new DomainError('配置操作无效。');return sharedFor(request).command({revision:revision(b.revision),action:b.action,payload:body(b.payload)} as SharedCommand);}
    @Post('evaluate') @HttpCode(200) evaluate(@Req() request:IdentityRequest,@Body() input:unknown){return sharedFor(request).evaluate(body(input) as unknown as AccessRequest);}
    @Post('credentials/check') @HttpCode(200) credential(@Req() request:IdentityRequest,@Body() input:unknown){return sharedFor(request).credentialCheck(body(input) as unknown as {id:string;subjectId:string;resourceId:string});}
    @Get('parameters/:centre/:key') parameter(@Req() request:IdentityRequest,@Param('centre') centre:string,@Param('key') key:string){return sharedFor(request).parameter(centre,key);}
  }
  @Controller('api/ontology')
  class OntologyController {
    // Phase 5 Slice 4: the ordinary model read is retired for product consumers. It remains
    // reachable only in the explicit writable rollback mode; every other mode answers 410 and the
    // host no longer proxies this path. The frozen snapshot lives on `archive/model` (read-only).
    @Get('model') load(@Req() request:IdentityRequest){
      if(legacyMode!=='writable')throw new DomainError(LEGACY_MODEL_READ_RETIRED_MESSAGE,410,LEGACY_MODEL_READ_RETIRED_CODE);
      return ontologyFor(request).load();
    }
    // Explicit archive read: PostgreSQL frozen snapshot only, no kernel projection or head fallback.
    @Get('archive/model') archiveModel(@Req() request:IdentityRequest){return ontologyFor(request).archiveSnapshot();}
    @Get('modeling/registration-context') registrationContext(@Req() request:IdentityRequest,@Query('typeId') typeId?:string){
      if(typeId!==undefined&&(typeof typeId!=='string'||typeId.length>128||!/^[A-Za-z0-9_-]{1,128}$/.test(typeId)))throw new DomainError('目标对象类型标识无效。',422,'INVALID_REQUEST');
      return ontologyFor(request).registrationContext(typeId);
    }
    @Post('model/publish') @HttpCode(200) async publishModel(@Req() request:IdentityRequest,@Body() input:unknown){
      const b=body(input);if(Object.keys(b).length!==1||!Object.hasOwn(b,'revision'))throw new DomainError('发布请求格式无效。',422,'INVALID_REQUEST');
      const expected=revision(b.revision),repository=ontologyFor(request);let status=await repository.kernelMirrorStatus();
      if(!status.configured)throw new DomainError('语义内核尚未配置。',409,'KERNEL_NOT_CONFIGURED');
      if(status.revision!==expected)throw new DomainError('模型修订已变化，请重新读取。',409,'SEMANTIC_REVISION_CHANGED');
      if(!status.hasRevision){await repository.ensureModelMirror();await repository.flushModelSync();status=await repository.kernelMirrorStatus();if(!status.hasRevision)throw new DomainError('内核镜像尚未同步，请稍后重试。',503,'KERNEL_NOT_READY');}
      // D7: internal revisions are mirrored into the reserved draft version, so publishing the
      // legacy page's current revision means publishing that resolved version; older deployments
      // still mirror under the PostgreSQL revision itself.
      const channel=await repository.internalChannelVersion();
      const version=channel&&channel.digest===status.digest?channel.version:String(expected);
      return semantic.publishModelVersion(request.identity,config.workspaceId,version);
    }
    @Post('objects/query') @HttpCode(200) async queryObject(@Req() request:IdentityRequest,@Body() input:unknown){
      if(!jsonMediaType(request))throw new DomainError('对象查询请使用 JSON 请求。',415,'JSON_REQUIRED');
      if(request.url!=='/api/ontology/objects/query'||Object.keys(request.headers).some(callerIdentityHeader))throw new DomainError('对象查询不得声明身份或附加路径。',422,'CALLER_IDENTITY_FORBIDDEN');
      assertAccountMatch(request);
      let query;try{query=validateObjectQueryEnvelope(input);}catch{throw new DomainError('对象查询请求格式无效。');}
      const result=await ontologyFor(request).queryObject(query);
      if(identity)await identity.assertCurrentSession(request.headers.cookie,request.identity);
      return result;
    }
    @Post('measures/query') @HttpCode(200) async queryMeasure(@Req() request:IdentityRequest,@Body() input:unknown){
      if(!jsonMediaType(request))throw new DomainError('度量查询请使用 JSON 请求。',415,'JSON_REQUIRED');
      if(request.url!=='/api/ontology/measures/query'||Object.keys(request.headers).some(callerIdentityHeader))throw new DomainError('度量查询不得声明身份或附加路径。',422,'CALLER_IDENTITY_FORBIDDEN');
      assertAccountMatch(request);
      const b=body(input);if(Object.keys(b).length!==1||!Object.hasOwn(b,'request'))throw new DomainError('度量查询请求格式无效。');
      const result=await ontologyFor(request).queryMeasure(body(b.request));
      if(identity)await identity.assertCurrentSession(request.headers.cookie,request.identity);
      return result;
    }
    @Post('modeling/command') @HttpCode(200) command(@Req() request:IdentityRequest,@Body() input:unknown){const b=body(input);return ontologyFor(request).command(b.command as ModelingCommand,revision(b.revision));}
    @Post('modeling/check') @HttpCode(200) check(@Req() request:IdentityRequest,@Body() input:unknown){return ontologyFor(request).check(body(input).target as PublicationTarget);}
    @Put('model') save(@Req() request:IdentityRequest,@Body() input:unknown){const b=body(input);return ontologyFor(request).saveModel(b.model as OntologyModel,revision(b.revision));}
    @Post('import') @HttpCode(200) import(@Req() request:IdentityRequest,@Body() input:unknown){const b=body(input);return ontologyFor(request).importModel(b.model as OntologyModel,revision(b.revision));}
    @Get('drafts') list(@Req() request:IdentityRequest){return ontologyFor(request).listDrafts();}
    @Post('drafts') @HttpCode(200) create(@Req() request:IdentityRequest,@Body() input:unknown){const b=body(input);if(b.parentId!==undefined&&typeof b.parentId!=='string')throw new DomainError('上级对象标识格式无效。');return ontologyFor(request).createDraft(b.parentId as string|undefined);}
    @Post('drafts/copy') @HttpCode(200) copy(@Req() request:IdentityRequest,@Body() input:unknown){return ontologyFor(request).copyDraft(body(input).data as OntologyObject);}
    @Put('drafts/:id') saveDraft(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){const b=body(input);return ontologyFor(request).saveDraft(id,{data:b.data as OntologyObject,revision:revision(b.revision),step:b.step as number|undefined});}
    @Post('drafts/:id/remove') @HttpCode(200) remove(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){return ontologyFor(request).removeDraft(id,revision(body(input).revision));}
    @Post('drafts/:id/restore') @HttpCode(200) restore(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){return ontologyFor(request).restoreDraft(id,revision(body(input).revision));}
    @Post('drafts/:id/complete') @HttpCode(200) complete(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){return ontologyFor(request).completeDraft(id,revision(body(input).revision));}
  }
  @Controller('api/ontology/recognition')
  class RecognitionController {
    @Get('tasks') list(@Req() request:IdentityRequest){return recognitionFor(request).list();}
    @Post('tasks') @HttpCode(200) create(@Req() request:IdentityRequest,@Body() input:unknown){return recognitionFor(request).create(body(input) as unknown as CreateRecognitionInput);}
 @Post('tasks/:id/files/:fileId/remove') @HttpCode(200) removeFile(@Req() request:IdentityRequest,@Param('id') id:string,@Param('fileId') fileId:string,@Body() input:unknown){const b=body(input);if(Object.keys(b).length!==1||!Object.hasOwn(b,'revision'))throw new DomainError('移除文件请求格式无效。');return recognitionFor(request).removeFile(id,fileId,revision(b.revision));}
 @Post('tasks/:id/indexes') @HttpCode(200) buildIndex(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){return recognitionFor(request).buildIndex(id,body(input) as unknown as BuildRecognitionIndexInput);}
 @Post('tasks/:id/index-suggestions') @HttpCode(200) suggestIndex(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){return recognitionFor(request).suggestIndex(id,body(input) as unknown as SuggestRecognitionIndexInput);}
    @Get('tasks/:id') get(@Req() request:IdentityRequest,@Param('id') id:string){return recognitionFor(request).get(id);}
    @Post('tasks/:id/draft') @HttpCode(200) draft(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){return recognitionFor(request).saveDraft(id,body(input) as unknown as SaveRecognitionDraftInput);}
    @Post('tasks/:id/prepare') @HttpCode(200) prepare(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){return recognitionFor(request).prepare(id,body(input) as unknown as PrepareRecognitionInput);}
    @Post('tasks/:id/analyze') @HttpCode(200) analyze(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){return recognitionFor(request).analyze(id,body(input) as unknown as AnalyzeRecognitionInput);}
    @Post('tasks/:id/start') @HttpCode(200) start(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){return recognitionFor(request).start(id,body(input) as unknown as AnalyzeRecognitionInput);}
    @Post('tasks/:id/candidates') @HttpCode(200) candidates(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){return recognitionFor(request).submitCandidates(id,body(input) as unknown as SubmitRecognitionInput);}
    @Post('tasks/:id/cancel') @HttpCode(200) cancel(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){const b=body(input);if(Object.keys(b).some(k=>k!=='revision'))throw new DomainError('取消请求格式无效。');return recognitionFor(request).cancel(id,revision(b.revision));}
    @Post('tasks/:id/adopt') @HttpCode(200) adopt(@Req() request:IdentityRequest,@Param('id') id:string,@Body() input:unknown){return recognitionFor(request).adopt(id,body(input) as unknown as RecognitionAdoptionInput);}
  }
  @Controller()
  class HealthController { @Get('health') async health(){if(identity){await identity.publicConfig();await repo.ready();}else{await shared.authorize('ontology','read');await repo.load();}recordHealthSuccess();return {ready:true,scope:'local-development-workspace'};} }
  @Controller()
  class MetricsController { @Get('metrics') @Header('Content-Type','text/plain; version=0.0.4; charset=utf-8') metrics(){return renderMetrics();} }
  @Module({controllers:[DataMappingController,SemanticDataController,OntologyKernelController,KnowledgeController,ApplicationController,DataController,DataIntegrationController,MetadataChangesController,NotificationController,AiController,OntologyController,RecognitionController,SharedController,IdentityController,DshConfigController,PersonalAiController,NativeCredentialController,HealthController,MetricsController],providers:[{provide:'R6_SCHEDULER_SHUTDOWN',useValue:new SchedulerShutdown([...(scheduler?[scheduler.worker]:[]),...(eventRelay?[eventRelay.worker]:[]),...(staleNotifications?[staleNotifications.worker]:[])])}]}) class AppModule {}
  const app=await NestFactory.create<NestFastifyApplication>(AppModule,new FastifyAdapter({logger:false,bodyLimit:2*1024*1024}),{logger:false});
  // Route templates, not raw URLs: bounded cardinality and no identifiers in labels.
  const requestStarted=new WeakMap<object,bigint>();
  app.getHttpAdapter().getInstance().addHook('onRequest',((request:any,_reply:any,done:any)=>{requestStarted.set(request,process.hrtime.bigint());startRequest();done();}) as any);
  const serviceCalls=new ServiceCallLog({databaseUrl:config.databaseUrl,workspaceId:config.workspaceId});
  app.getHttpAdapter().getInstance().addHook('onClose',((_instance:any,done:any)=>{void serviceCalls.close().finally(done);}) as any);
  app.getHttpAdapter().getInstance().addHook('onResponse',((request:any,reply:any,done:any)=>{
    // Only a matched Fastify route template is a label; unmatched URLs are never exported raw.
    // Fastify 5 exposes it on routeOptions; routerPath is the deprecated alias and is not used.
    const begin=requestStarted.get(request),route=request.routeOptions?.url??'unmatched';
    const duration=begin===undefined?0:Number(process.hrtime.bigint()-begin)/1e6;
    recordRequest(request.method,route,reply.statusCode,duration);
    finishRequest();
    const surface=serviceCallSurface(route);
    if(surface){
      const body=request.body&&typeof request.body==='object'?request.body as {operationId?:unknown}:undefined;
      serviceCalls.record({principalId:request.identity?.principalId??config.operatorId,surface,method:request.method,path:route,status:reply.statusCode,durationMs:Math.max(0,Math.round(duration)),operationId:typeof body?.operationId==='string'?body.operationId:null});
    }
    done();
  }) as any);
  // Domain-specific finite envelopes; unrelated routes retain the default 2MiB.
  app.getHttpAdapter().getInstance().addHook('onRoute',(route:{url:string;method:string|string[];bodyLimit?:number})=>{if(route.url==='/api/ontology/objects/query')route.bodyLimit=OBJECT_QUERY_LIMITS.requestBytes;if(route.url==='/api/ontology/recognition/tasks'&&route.method==='POST')route.bodyLimit=24*1024*1024;if(route.url.startsWith('/api/personal-ai/'))route.bodyLimit=256*1024;if((route.url==='/api/ai/resources'&&route.method==='POST')||(route.url==='/api/ai/resources/:id'&&route.method==='PUT')||(route.url==='/api/ai/resources/:id/calls'&&route.method==='POST'))route.bodyLimit=AI_REQUEST_BYTES;});
  app.getHttpAdapter().getInstance().addHook('onRoute',(route:{url:string;bodyLimit?:number})=>{if(route.url.startsWith('/api/data/integration/'))route.bodyLimit=route.url==='/api/data/integration/imports'?24*1024*1024:16*1024;});
  const expected=createHash('sha256').update(config.apiToken).digest(),webOrigin=config.webOrigin??'http://127.0.0.1:3103';
  app.getHttpAdapter().getInstance().addHook('onRoute',(route:{url:string;bodyLimit?:number})=>{if(route.url.startsWith('/api/application/'))route.bodyLimit=APPLICATION_LIMITS.requestBytes;});
  app.getHttpAdapter().getInstance().addHook('onRoute',(route:{url:string;method?:string|string[];bodyLimit?:number})=>{if(route.url==='/api/knowledge/documents'&&route.method==='POST')route.bodyLimit=2*1024*1024;else if(route.url.startsWith('/api/knowledge/'))route.bodyLimit=16*1024;});
  // Only the `/commands` path gets the wider envelope, because a whole-model `saveModel` is a
  // bounded management write (41 objects/40 bindings ≈ 294 KB). The handler and the guard below
  // keep 256 KiB for every other kind, so promptObject/putObject keep the documented budget.
  app.getHttpAdapter().getInstance().addHook('onRoute',(route:{url:string;bodyLimit?:number})=>{if(route.url.startsWith('/api/data/semantic/'))route.bodyLimit=65536;else if(route.url.startsWith('/api/ontology/kernel/commands'))route.bodyLimit=MODEL_SAVE_BODY_LIMIT;else if(route.url.startsWith('/api/ontology/kernel/'))route.bodyLimit=COMMAND_BODY_LIMIT;});
  // The documented 256 KB command envelope stays the enforced default: the earlier 64 KB limit
  // would reject a save of this workspace's own projected model (~221 KB before this issue).
  const semanticWindowMs=60000,semanticLimit=120,semanticRate=new Map<string,{count:number;until:number}>();
  app.getHttpAdapter().getInstance().addHook('onRequest',((request:any,reply:any,done:any)=>{
    if(!request.url.startsWith('/api/data/semantic/')&&!request.url.startsWith('/api/ontology/kernel/'))return done();
    const now=Date.now();
    for(const [key,item] of semanticRate)if(item.until<=now)semanticRate.delete(key);
    const key=createHash('sha256').update(String(request.headers.cookie??request.headers.authorization??'')).digest('hex');
    const item=semanticRate.get(key)??{count:0,until:now+semanticWindowMs};
    item.count++;semanticRate.set(key,item);
    if(item.count>semanticLimit){reply.header('Retry-After',String(Math.max(1,Math.ceil((item.until-now)/1000)))).status(429).send({message:'请求过于频繁，请稍后重试。',code:'RATE_LIMITED'});return reply;}
    done();
  }) as any);
  app.getHttpAdapter().getInstance().addHook('onSend',(request:any,reply:any,payload:any,done:any)=>{
    // The host proxy already sets these on every proxied response. The direct 3104 listener must
    // match that boundary for 401/404/health too, otherwise a browser can sniff an error body or
    // cache a rejected response differently depending on which port it reached.
    reply.header('X-Content-Type-Options','nosniff');
    reply.header('Cache-Control','no-store');
    // The same origin serves JSON, metrics and health; framing protection belongs at
    // the listener boundary so a new controller cannot opt out (GitHub #100).
    reply.header('X-Frame-Options','SAMEORIGIN');
    reply.header('Content-Security-Policy',"default-src 'none'; frame-ancestors 'self'");
    // HSTS is ignored on plain HTTP (local runs) and applies when this listener is reached over
    // TLS directly; the host proxy sets the same policy on the 3103 boundary (GitHub #100).
    reply.header('Strict-Transport-Security','max-age=31536000');
    if(request.url.startsWith('/api/data/semantic/')||request.url.startsWith('/api/ontology/kernel/'))reply.header('X-MetaOntoOS-Api-Version','1');
    done(null,payload);
  });
  const guard:CanActivate={async canActivate(context:ExecutionContext){
    const request=context.switchToHttp().getRequest<IdentityRequest>();
    if(request.method==='GET'&&request.url==='/health')return true;
    const header=request.headers.authorization;
    if(typeof header!=='string'||!header.startsWith('Bearer ')||!timingSafeEqual(createHash('sha256').update(header.slice(7)).digest(),expected))throw new DomainError('请通过已授权宿主访问本地工作区。',401,'UNAUTHORIZED');
    // A 294 KB saveModel must reach the handler; every other kernel command keeps the legacy
    // 256 KiB envelope and is rejected here, before the identity gate and the kernel service.
    if(request.method==='POST'&&request.url.startsWith('/api/ontology/kernel/commands')){const body=(request as IdentityRequest&{body?:unknown}).body;if(commandBodyBytes(body)>COMMAND_BODY_LIMIT&&commandBodyLimit((body as {kind?:unknown}|undefined)?.kind)===COMMAND_BODY_LIMIT)throw new DomainError('语义命令超出允许大小。',413,'REQUEST_TOO_LARGE');}
    if([DataMappingController,SemanticDataController,OntologyKernelController].includes(context.getClass() as never)){
      if(Object.keys(request.headers).some(callerIdentityHeader))throw new DomainError('语义请求不得声明身份。',422,'CALLER_IDENTITY_FORBIDDEN');
      requireIdentity();
      if(request.headers.origin&&request.headers.origin!==webOrigin)throw new DomainError('仅允许当前平台同源访问。',403,'FORBIDDEN');
    }
    if([DataController,DataIntegrationController,MetadataChangesController].includes(context.getClass() as never)&&Object.keys(request.headers).some(callerIdentityHeader))throw new DomainError('数据请求不得声明工作区或身份。',422,'CALLER_IDENTITY_FORBIDDEN');
    // Shared settings still accept the host's legacy X-Operator-Id hint, but it is ignored:
    // identity continues to come from the verified session. Other caller-chosen claims are refused.
    if(context.getClass()===SharedController&&Object.keys(request.headers).some(name=>callerIdentityHeader(name)&&name.toLowerCase()!=='x-operator-id'))throw new DomainError('共享请求不得声明身份。',422,'CALLER_IDENTITY_FORBIDDEN');
    if(context.getClass()===ApplicationController)requireIdentity();
    if(context.getClass()===DshConfigController&&request.method!=='GET'&&!(request.method==='POST'&&['/api/internal/dsh/feature','/api/internal/dsh/version'].includes(request.url)))throw new DomainError('内部配置仅支持读取或指定的宿主写入。',405,'METHOD_NOT_ALLOWED');
    if(context.getClass()===NativeCredentialController){
      requireIdentity();
      if(request.url!=='/api/internal/personal-runtime/credentials'||Object.keys(request.headers).some(callerIdentityHeader))throw new DomainError('原生凭据请求不得声明身份或附加路径。');
    }
    if(context.getClass()===PersonalAiController){
      requireIdentity();
      if(request.url!=='/api/personal-ai/config'&&request.url!=='/api/personal-ai/commands'||Object.keys(request.headers).some(callerIdentityHeader))throw new DomainError('个人配置请求不得声明身份或附加路径。');
      if(request.headers.origin&&request.headers.origin!==webOrigin)throw new DomainError('仅允许当前平台同源访问。',403,'FORBIDDEN');
    }
    if(identity&&request.method!=='GET'&&request.headers.origin!==webOrigin)throw new DomainError('仅允许当前平台的同源操作。',403,'FORBIDDEN');
    if(identity&&context.getClass()!==IdentityController&&context.getClass()!==DshConfigController&&context.getClass()!==MetricsController)request.identity=await(context.getClass()===NativeCredentialController?resolveLiveIdentityRead(request.headers.cookie):identity.resolve(request.headers.cookie));
    if(context.getClass()===PersonalAiController||context.getClass()===NativeCredentialController){
      const match=request.headers[PERSONAL_AI_ACCOUNT_MATCH_HEADER.toLowerCase()];
      if(!isPersonalAiAccountMatch(match))throw new DomainError('个人配置需绑定当前已验证账号。');
      if(match!==request.identity!.id)throw new DomainError('当前账号已变化，请重新登录后读取个人配置。',403,'ACCOUNT_MISMATCH');
    }
    if(context.getClass()===OntologyController){
      // Classify the handler selected by Nest, including encoded read-only POST routes.
      const handler=context.getHandler();
      // Phase 4: the legacy preview/lineage/mirror/local-sources HTTP routes are removed (no product
      // consumer). The repository keeps `preview`/`lineage`/`localSources`/`kernelMirrorStatus` as
      // internal methods for recognition/data service tests and the publish flow.
      // `load` stays a read for authorization so the retirement answer is 410 after access is
      // resolved, not a misleading write/authorization failure; the handler itself gates the mode.
      const read=[OntologyController.prototype.load,OntologyController.prototype.archiveModel,OntologyController.prototype.registrationContext,OntologyController.prototype.queryObject,OntologyController.prototype.queryMeasure,OntologyController.prototype.list,OntologyController.prototype.check].includes(handler as never);
      await sharedFor(request).authorize('ontology',read?'read':'write');
      if(!read)assertLegacyWritable();
    }
    if(context.getClass()===RecognitionController){
      const read=[RecognitionController.prototype.list,RecognitionController.prototype.get].includes(context.getHandler() as never);
      await sharedFor(request).authorize('ontology',read?'read':'write');
      await sharedFor(request).authorize('data','read');
      if([RecognitionController.prototype.create,RecognitionController.prototype.prepare].includes(context.getHandler() as never))await sharedFor(request).authorize('data','write');
      // Recognition intake/analysis is a data-center capability and stays available when legacy
      // modeling is retired (Phase 3 moved candidate adoption to the kernel command path). Only the
      // legacy direct-model-write route (`adopt`, which still writes the PG modeling snapshot) keeps
      // the 410 retirement gate.
      if(context.getHandler()===RecognitionController.prototype.adopt)assertLegacyWritable();
    }
    return true;
  }};
  app.useGlobalGuards(guard);app.useGlobalFilters(new ApiErrors());
  app.getHttpAdapter().getInstance().addHook('onClose',async()=>{for(const controller of recognitionRuns.values())controller.abort();recognitionRuns.clear();await Promise.all([scheduler?.worker.stop(),eventRelay?.worker.stop()]);await Promise.all([modelRuntime.close(),integrationRuntime.close()]);await Promise.all([mapping.close(),semantic.close(),application.close(),repo.close(),shared.close(),ai.close(),data.close(),impact.close(),records.close(),integration.close(),scheduler?.repo.close(),eventRelay?.repo.close(),modelCalls.close(),personalAi.close(),nativeCredentials.close(),identity?.close(),adoption.close(),registrationLock?.close()]);});
  await app.init();await app.getHttpAdapter().getInstance().ready();
  scheduler?.worker.start();eventRelay?.worker.start();staleNotifications?.worker.start();
  return app;
}
