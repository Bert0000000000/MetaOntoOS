import {Body,Controller,Get,HttpCode,Param,Post,Req} from '@nestjs/common';
import type {VerifiedIdentity} from '../identity/service.ts';
import {DomainError} from '../ontology/domain.ts';
import {KernelError,type Command,type ModelDirectoryQuery} from './contracts.ts';
import {PlatformKernelService} from './platform-service.ts';
import type {SemanticQuery,SemanticPathQuery} from '../../../frontend/packages/workbench/src/contracts/semantic-data.ts';
interface Request {url:string;headers:Record<string,string|undefined>;identity?:VerifiedIdentity}
export const semanticIdentityHeader=(name:string)=>/^x-(?:metaontoos-)?(?:account|identity|workspace|user|operator|principal|tenant|role)(?:-|$)/i.test(name);
const invalid=():never=>{throw new DomainError('语义服务请求格式无效。',422,'INVALID_REQUEST');};
export function publicSemanticId(value:unknown):string {
 // Public width is UTF-16 code units, matching DOM maxlength and the legacy kernel.
 if(typeof value!=='string'||!value||value.length>128||value.trim()!==value||value==='.'||value==='..'||/[\p{Cc}\p{Cs}%/\\]/u.test(value))invalid();return value as string;
}
function integer(value:string|undefined,fallback?:number,max=Number.MAX_SAFE_INTEGER):number|undefined {if(value===undefined)return fallback;if(!/^(0|[1-9][0-9]*)$/.test(value))invalid();const n=Number(value);if(!Number.isSafeInteger(n)||n>max)invalid();return n;}
export function semanticRequest(request:Pick<Request,'url'|'headers'>,kind:'none'|'detail'|'page'|'models'|'paths'):SemanticQuery|ModelDirectoryQuery|SemanticPathQuery|{revision?:number}|undefined {
 if(Object.keys(request.headers).some(semanticIdentityHeader))throw new DomainError('语义请求不得声明身份。',422,'CALLER_IDENTITY_FORBIDDEN');
 const url=new URL(request.url,'http://localhost'),allowed=kind==='none'?[]:kind==='detail'?['revision']:kind==='models'?['page','pageSize','dataRevision']:kind==='paths'?['modelId','version','from','to','maxDepth','limit','dataRevision']:['modelId','version','typeId','page','pageSize','dataRevision','search'];const values:Record<string,string>={};
 if((kind==='models'||kind==='paths')&&request.url.includes('?')&&(!url.searchParams.size||url.searchParams.toString()!==request.url.slice(request.url.indexOf('?')+1)))invalid();
 for(const [key,value] of url.searchParams){if(!allowed.includes(key)||Object.hasOwn(values,key))invalid();values[key]=value;}
 if(kind==='none')return;
 if(kind==='detail')return values.revision===undefined?{}:{revision:integer(values.revision)};
 if(kind==='paths')return {
  modelId:publicSemanticId(values.modelId),version:publicSemanticId(values.version),from:publicSemanticId(values.from),to:publicSemanticId(values.to),
  ...(values.maxDepth===undefined?{}:{maxDepth:integer(values.maxDepth)}),...(values.limit===undefined?{}:{limit:integer(values.limit)}),
  ...(values.dataRevision===undefined?{}:{dataRevision:values.dataRevision}),
 };
 const page=integer(values.page,1,1000000)!,pageSize=integer(values.pageSize,20,50)!;if(page<1||pageSize<1)invalid();
 if(values.dataRevision!==undefined&&!/^(0|[1-9][0-9]{0,19})$/.test(values.dataRevision))invalid();
 if(values.search!==undefined&&(values.search.length<1||values.search.length>100||/[\p{Cc}]/u.test(values.search)))invalid();
 const pagination={page,pageSize,...(values.dataRevision===undefined?{}:{dataRevision:values.dataRevision})};if(kind==='models')return pagination;
 return {modelId:publicSemanticId(values.modelId),version:publicSemanticId(values.version),...pagination,...(values.typeId===undefined?{}:{typeId:publicSemanticId(values.typeId)}),...(values.search===undefined?{}:{search:values.search})};
}
export function semanticCommand(input:unknown):Omit<Command,'workspaceId'> {
 if(!input||typeof input!=='object'||Array.isArray(input))invalid();const value=input as Record<string,unknown>;
 if(Object.keys(value).length!==4||Object.keys(value).some(key=>!['operationId','expectedRevision','kind','payload'].includes(key))||typeof value.kind!=='string'||!['saveModel','publishModel','activateModel','adoptRecognitionCandidates','putObject','putRelation','publishObjectRelease'].includes(value.kind)||!Number.isSafeInteger(value.expectedRevision)||Number(value.expectedRevision)<0||Buffer.byteLength(JSON.stringify(value),'utf8')>256*1024)invalid();publicSemanticId(value.operationId);
 const visit=(node:unknown,path:string[]=[])=>{if(!node||typeof node!=='object')return;for(const [key,item] of Object.entries(node)){
  if(key==='snapshot'&&path.includes('release'))continue;
  // Execution bindings and identity runtimes carry a numeric schema version, not a public id.
  if(key==='version'&&typeof item==='number'&&['execution','runtime'].includes(path[path.length-1]??''))continue;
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
async function response<T>(run:()=>Promise<T>):Promise<T>{try{return await run();}catch(error){if(error instanceof KernelError){const status=error.code==='FORBIDDEN'?403:['SEMANTIC_REVISION_CHANGED','REVISION_CONFLICT','AUTHORIZATION_CHANGED'].includes(error.code)?409:error.code==='MODEL_NOT_FOUND'?404:error.code==='SEMANTIC_RESPONSE_TOO_LARGE'?413:503;throw new DomainError(status===403?'当前身份没有此操作的权限。':status===413?'响应超出上限，请缩小读取范围。':'语义服务暂不可用。',status,error.code);}throw error;}}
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
  @Get('objects/:id') object(@Req() request:Request,@Param('id') value:string){const r=revision(request);return response(()=>service.object(request.identity,id(value),r));}
  @Get('relations/:id') relation(@Req() request:Request,@Param('id') value:string){const r=revision(request);return response(()=>service.relation(request.identity,id(value),r));}
 }
 @Controller('api/ontology/kernel')
 class OntologyKernelController {
  @Get('models') models(@Req() request:Request){const query=semanticRequest(request,'models') as ModelDirectoryQuery;return response(()=>service.models(request.identity,query));}
  @Get('models/active') activeModel(@Req() request:Request){semanticRequest(request,'none');return response(()=>service.activeModel(request.identity));}
  @Post('models/:modelId/versions/:version/check') @HttpCode(200) checkModel(@Req() request:Request,@Param('modelId') modelId:string,@Param('version') version:string,@Body() input:unknown){semanticRequest(request,'none');const expected=modelCheckRevision(input);return response(()=>service.checkModel(request.identity,id(modelId),id(version),expected));}
  @Post('commands') @HttpCode(200) command(@Req() request:Request,@Body() input:unknown){semanticRequest(request,'none');const command=semanticCommand(input);return response(()=>service.command(request.identity,command));}
  @Get('models/:modelId/versions/:version') async model(@Req() request:Request,@Param('modelId') modelId:string,@Param('version') version:string){const r=revision(request);const value=await response(()=>service.model(request.identity,id(modelId),id(version),r));if(value===null)throw new DomainError('模型版本不存在。',404,'MODEL_NOT_FOUND');return value;}
  @Get('operations/:id') operation(@Req() request:Request,@Param('id') value:string){semanticRequest(request,'none');return response(()=>service.operation(request.identity,id(value)));}
  @Get('projection') projection(@Req() request:Request){semanticRequest(request,'none');return response(()=>service.projectionStatus(request.identity));}
  @Post('projection/rebuild') @HttpCode(200) rebuildProjection(@Req() request:Request){semanticRequest(request,'none');return response(()=>service.rebuildProjection(request.identity));}
 }
 return {SemanticDataController,OntologyKernelController};
}
