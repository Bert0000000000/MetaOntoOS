import {Body,Controller,Get,HttpCode,Param,Post,Req} from '@nestjs/common';
import type {VerifiedIdentity} from '../identity/service.ts';
import {DomainError} from '../ontology/domain.ts';
import {KernelError,type Command,type ModelDirectoryQuery} from './contracts.ts';
import {PlatformKernelService} from './platform-service.ts';
import type {SemanticQuery,SemanticPathQuery} from '../../../frontend/packages/workbench/src/contracts/semantic-data.ts';
interface Request {url:string;headers:Record<string,string|undefined>;identity?:VerifiedIdentity}
/**
 * Contract of the read-only semantic table route: one type of one published version, bounded rows.
 * The type is mandatory; `limit` defaults to the 1000-row ceiling and `offset` to 0.
 */
export type SemanticTableQuery={modelId:string;version:string;typeId:string;limit:number;offset:number;dataRevision?:string};
export const semanticIdentityHeader=(name:string)=>/^x-(?:metaontoos-)?(?:account|identity|workspace|user|operator|principal|tenant|role)(?:-|$)/i.test(name);
const invalid=():never=>{throw new DomainError('语义服务请求格式无效。',422,'INVALID_REQUEST');};
// A whole-model `saveModel` is a bounded management write (this workspace's 41-object model is
// 294,360 B), so it owns a larger envelope than the 256 KiB command budget. Every other kernel
// command, and every other route, keeps the legacy bound: the route-level limit in app.ts only
// widens the /commands path and the kind decides the real ceiling here.
export const COMMAND_BODY_LIMIT=256*1024;
export const MODEL_SAVE_BODY_LIMIT=4*1024*1024;
export function commandBodyLimit(kind:unknown):number{return kind==='saveModel'?MODEL_SAVE_BODY_LIMIT:COMMAND_BODY_LIMIT;}
export function commandBodyBytes(input:unknown):number{return Buffer.byteLength(JSON.stringify(input??null),'utf8');}
const oversized=():never=>{throw new DomainError('语义命令超出允许大小。',413,'REQUEST_TOO_LARGE');};
export function publicSemanticId(value:unknown):string {
 // Public width is UTF-16 code units, matching DOM maxlength and the legacy kernel.
 if(typeof value!=='string'||!value||value.length>128||value.trim()!==value||value==='.'||value==='..'||/[\p{Cc}\p{Cs}%/\\]/u.test(value))invalid();return value as string;
}
function integer(value:string|undefined,fallback?:number,max=Number.MAX_SAFE_INTEGER):number|undefined {if(value===undefined)return fallback;if(!/^(0|[1-9][0-9]*)$/.test(value))invalid();const n=Number(value);if(!Number.isSafeInteger(n)||n>max)invalid();return n;}
export function semanticRequest(request:Pick<Request,'url'|'headers'>,kind:'none'|'detail'|'page'|'models'|'paths'|'table'|'active'):SemanticQuery|ModelDirectoryQuery|SemanticPathQuery|SemanticTableQuery|{revision?:number}|{typeId?:string}|undefined {
 if(Object.keys(request.headers).some(semanticIdentityHeader))throw new DomainError('语义请求不得声明身份。',422,'CALLER_IDENTITY_FORBIDDEN');
  const url=new URL(request.url,'http://localhost'),allowed=kind==='none'?[]:kind==='detail'?['revision','typeId','ownerTypeId']:kind==='active'?['typeId']:kind==='models'?['page','pageSize','dataRevision','modelId']:kind==='paths'?['modelId','version','from','to','maxDepth','limit','dataRevision']:kind==='table'?['modelId','version','typeId','limit','offset','dataRevision']:['modelId','version','typeId','page','pageSize','dataRevision','search'];const values:Record<string,string>={};
 if((kind==='models'||kind==='paths')&&request.url.includes('?')&&(!url.searchParams.size||url.searchParams.toString()!==request.url.slice(request.url.indexOf('?')+1)))invalid();
 for(const [key,value] of url.searchParams){if(!allowed.includes(key)||Object.hasOwn(values,key))invalid();values[key]=value;}
 if(kind==='none')return;
  if(kind==='detail')return {...(values.revision===undefined?{}:{revision:integer(values.revision)}),...(values.typeId===undefined?{}:{typeId:publicSemanticId(values.typeId)}),...(values.ownerTypeId===undefined?{}:{ownerTypeId:publicSemanticId(values.ownerTypeId)})};
 // ADR 0024: the active pointer is per object type. An optional exact type id avoids a whole
 // directory walk just to answer "which version is current"; no id keeps the legacy workspace read.
 if(kind==='active')return values.typeId===undefined?{}:{typeId:publicSemanticId(values.typeId)};
 if(kind==='paths'){
  // Contract: modelId, version, from and to are required. Name what is missing instead of letting
  // the first absent id fall through to the generic envelope error.
  const missing=['modelId','version','from','to'].filter(key=>values[key]===undefined);
  if(missing.length)throw new DomainError(`路径查询缺少必填参数：${missing.join('、')}。`,422,'INVALID_PATH_QUERY');
  return {
  modelId:publicSemanticId(values.modelId),version:publicSemanticId(values.version),from:publicSemanticId(values.from),to:publicSemanticId(values.to),
  ...(values.maxDepth===undefined?{}:{maxDepth:integer(values.maxDepth)}),...(values.limit===undefined?{}:{limit:integer(values.limit)}),
  ...(values.dataRevision===undefined?{}:{dataRevision:values.dataRevision}),
 };
 }
 if(kind==='table'){
  // A table is exactly one type of one published version: name what is missing instead of letting
  // an absent id fall through to the generic envelope error.
  const missing=['modelId','version','typeId'].filter(key=>values[key]===undefined);
  if(missing.length)throw new DomainError(`语义表查询缺少必填参数：${missing.join('、')}。`,422,'INVALID_REQUEST');
  const limit=integer(values.limit,1000,1000)!,offset=integer(values.offset,0)!,dataRevision=values.dataRevision;
  if(limit<1||offset<0||dataRevision!==undefined&&!/^(0|[1-9][0-9]{0,19})$/.test(dataRevision))invalid();
  return {modelId:publicSemanticId(values.modelId),version:publicSemanticId(values.version),typeId:publicSemanticId(values.typeId),limit,offset,...(dataRevision===undefined?{}:{dataRevision})};
 }
 const page=integer(values.page,1,1000000)!,pageSize=integer(values.pageSize,20,50)!;if(page<1||pageSize<1)invalid();
 if(values.dataRevision!==undefined&&!/^(0|[1-9][0-9]{0,19})$/.test(values.dataRevision))invalid();
 if(values.search!==undefined&&(values.search.length<1||values.search.length>100||/[\p{Cc}]/u.test(values.search)))invalid();
 const pagination={page,pageSize,...(values.dataRevision===undefined?{}:{dataRevision:values.dataRevision})};if(kind==='models')return {...pagination,...(values.modelId===undefined?{}:{modelId:publicSemanticId(values.modelId)})};
 return {modelId:publicSemanticId(values.modelId),version:publicSemanticId(values.version),...pagination,...(values.typeId===undefined?{}:{typeId:publicSemanticId(values.typeId)}),...(values.search===undefined?{}:{search:values.search})};
}
export function semanticCommand(input:unknown):Omit<Command,'workspaceId'> {
 if(!input||typeof input!=='object'||Array.isArray(input))invalid();const value=input as Record<string,unknown>;
 // Envelope size is checked before the structural walk so an oversized saveModel names the real
 // reason (413) instead of the generic 422.
 if(commandBodyBytes(value)>commandBodyLimit(value.kind))oversized();
 if(Object.keys(value).length!==4||Object.keys(value).some(key=>!['operationId','expectedRevision','kind','payload'].includes(key))||typeof value.kind!=='string'||!['saveModel','publishModel','activateModel','adoptRecognitionCandidates','putObject','putRelation','publishObjectRelease'].includes(value.kind)||!Number.isSafeInteger(value.expectedRevision)||Number(value.expectedRevision)<0)invalid();publicSemanticId(value.operationId);
 const visit=(node:unknown,path:string[]=[])=>{if(!node||typeof node!=='object')return;for(const [key,item] of Object.entries(node)){
  if(key==='snapshot'&&path.includes('release'))continue;
   // Execution bindings, identity runtimes and recognition discovery blocks carry a numeric schema
   // version, not a public id. Rejecting `discovery.version` made every type adopted from a file
   // candidate unpublishable: the draft was written by the adoption channel, but saving it as a
   // user version failed with INVALID_REQUEST before the kernel ever saw it.
 if(key==='version'&&typeof item==='number'&&(['execution','runtime'].includes(path[path.length-1]??'')||path[path.length-1]==='discovery'))continue;
  if(['id','modelId','version','typeId','objectId','relationId','roleId'].includes(key))publicSemanticId(item);
  else if(key==='digest'&&(typeof item!=='string'||!/^[a-f0-9]{64}$/.test(item)))invalid();
  else if(key==='objectTypeIds'){if(!Array.isArray(item))invalid();(item as unknown[]).forEach(publicSemanticId);}
  else if(key!=='values')visit(item,[...path,key]);
 }};visit(value.payload);
 if(value.kind==='activateModel'&&(!value.payload||typeof value.payload!=='object'||Object.keys(value.payload).length!==2||!Object.hasOwn(value.payload,'modelId')||!Object.hasOwn(value.payload,'version')))invalid();
 if(value.kind==='adoptRecognitionCandidates'){
  // Envelope check only: semantic validation (closed decisions, unique candidates) lives in
  // validation.adoptionCandidates, which the kernel service runs before the executor is called.
  const p=value.payload;
  if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).sort().join(',')!=='candidates,expectedModelRevision,modelId,taskId'||!Array.isArray((p as Record<string,unknown>).candidates)||((p as Record<string,unknown>).candidates as unknown[]).length<1)invalid();
 }
 return value as Omit<Command,'workspaceId'>;
}
function modelCheckRevision(input:unknown):number {
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||!Object.hasOwn(input,'expectedRevision')||Buffer.byteLength(JSON.stringify(input),'utf8')>65536)invalid();
 const value=(input as {expectedRevision:unknown}).expectedRevision;if(!Number.isSafeInteger(value)||Number(value)<0)invalid();return value as number;
}
async function response<T>(run:()=>Promise<T>):Promise<T>{try{return await run();}catch(error){if(error instanceof KernelError){const ambiguous=error.code==='OBJECT_ID_AMBIGUOUS'||error.code==='RELATION_ID_AMBIGUOUS';const status=error.code==='FORBIDDEN'?403:['SEMANTIC_REVISION_CHANGED','REVISION_CONFLICT','AUTHORIZATION_CHANGED',...(['OBJECT_ID_AMBIGUOUS','RELATION_ID_AMBIGUOUS'] as const)].includes(error.code)?409:error.code==='MODEL_NOT_FOUND'?404:error.code==='SEMANTIC_RESPONSE_TOO_LARGE'?413:503;const message=status===403?'当前身份没有此操作的权限。':ambiguous?error.code==='OBJECT_ID_AMBIGUOUS'?'同名对象存在于多个类型，请指定对象类型。':'同一关系编号存在于多个归属类型，请指定归属类型。':status===409?error.code==='AUTHORIZATION_CHANGED'?'访问授权已变化，请重新加载。':'模型修订已变化，请重新读取。':status===413?'响应超出上限，请缩小读取范围。':status===404?'模型版本不存在。':'语义服务暂不可用。';throw new DomainError(message,status,error.code);}throw error;}}
export function semanticControllers(service:PlatformKernelService){
 const id=(value:string)=>publicSemanticId(value);
 const revision=(request:Request)=>(semanticRequest(request,'detail') as {revision?:number}).revision;
 @Controller('api/data/semantic')
 class SemanticDataController {
  @Get('status') status(@Req() request:Request){semanticRequest(request,'none');return response(()=>service.status(request.identity));}
  @Get('catalog') catalog(@Req() request:Request){semanticRequest(request,'none');return response(()=>service.catalog(request.identity));}
  @Get('objects') objects(@Req() request:Request){const query=semanticRequest(request,'page') as SemanticQuery;return response(()=>service.page(request.identity,'objects',query));}
  @Get('relations') relations(@Req() request:Request){const query=semanticRequest(request,'page') as SemanticQuery;return response(()=>service.page(request.identity,'relations',query));}
  @Get('paths') paths(@Req() request:Request){const query=semanticRequest(request,'paths') as SemanticPathQuery;return response(()=>service.paths(request.identity,query));}
  @Get('table') table(@Req() request:Request){const query=semanticRequest(request,'table') as SemanticTableQuery;return response(()=>service.semanticTable(request.identity,query));}
  @Get('objects/:id') async object(@Req() request:Request,@Param('id') value:string){const detail=semanticRequest(request,'detail') as {revision?:number;typeId?:string};const object=await response(()=>service.object(request.identity,id(value),detail.revision,detail.typeId));if(object===null)throw new DomainError('对象不存在。',404,'NOT_FOUND');return object;}
  @Get('relations/:id') async relation(@Req() request:Request,@Param('id') value:string){const detail=semanticRequest(request,'detail') as {revision?:number;ownerTypeId?:string};const relation=await response(()=>service.relation(request.identity,id(value),detail.revision,detail.ownerTypeId));if(relation===null)throw new DomainError('关系不存在。',404,'NOT_FOUND');return relation;}
 }
 @Controller('api/ontology/kernel')
 class OntologyKernelController {
  @Get('models') models(@Req() request:Request){const query=semanticRequest(request,'models') as ModelDirectoryQuery;return response(()=>service.models(request.identity,query));}
  @Get('models/active-overview') activeModelOverview(@Req() request:Request){semanticRequest(request,'none');return response(()=>service.activeModelOverview(request.identity));}
  @Get('models/active') activeModel(@Req() request:Request){const query=semanticRequest(request,'active') as {typeId?:string};return response(()=>service.activeModel(request.identity,query.typeId));}
  @Post('models/:modelId/versions/:version/check') @HttpCode(200) checkModel(@Req() request:Request,@Param('modelId') modelId:string,@Param('version') version:string,@Body() input:unknown){semanticRequest(request,'none');const expected=modelCheckRevision(input);return response(()=>service.checkModel(request.identity,id(modelId),id(version),expected));}
  @Post('commands') @HttpCode(200) command(@Req() request:Request,@Body() input:unknown){semanticRequest(request,'none');const command=semanticCommand(input);return response(()=>service.command(request.identity,command));}
  @Get('models/:modelId/versions/:version') async model(@Req() request:Request,@Param('modelId') modelId:string,@Param('version') version:string){const r=revision(request);const value=await response(()=>service.model(request.identity,id(modelId),id(version),r));if(value===null)throw new DomainError('模型版本不存在。',404,'MODEL_NOT_FOUND');return value;}
  @Get('operations/:id') async operation(@Req() request:Request,@Param('id') value:string){semanticRequest(request,'none');const operation=await response(()=>service.operation(request.identity,id(value)));if(operation===null)throw new DomainError('操作记录不存在。',404,'NOT_FOUND');return operation;}
  @Get('projection') projection(@Req() request:Request){semanticRequest(request,'none');return response(()=>service.projectionStatus(request.identity));}
  @Post('projection/rebuild') @HttpCode(200) rebuildProjection(@Req() request:Request){semanticRequest(request,'none');return response(()=>service.rebuildProjection(request.identity));}
 }
 return {SemanticDataController,OntologyKernelController};
}
