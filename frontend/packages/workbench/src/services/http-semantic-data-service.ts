import type {SemanticDataService,SemanticModelRef,SemanticObject,SemanticRelation,SemanticQuery,SemanticPathQuery,SemanticPaths,SemanticPage,SemanticCatalog,SemanticCatalogModel,SemanticStatus,SemanticObjectReadScope,SemanticRelationReadScope} from '../contracts/semantic-data.ts';
const LIMIT=2*1024*1024;
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const shape=(v:unknown,keys:string[]):v is Record<string,unknown>=>record(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const id=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=128&&v.trim()===v&&!/[\p{Cc}\p{Cs}/\\%]/u.test(v)&&v!=='.'&&v!=='..';
const tag=(v:unknown):v is string=>typeof v==='string'&&v.length>0&&v.length<=256&&!/[\u0000-\u001f\u007f]/u.test(v);
const dataRevision=(v:unknown):v is string=>typeof v==='string'&&/^(?:0|[1-9][0-9]{0,19})$/.test(v);
const model=(v:unknown):v is SemanticModelRef=>shape(v,['modelId','version','digest'])&&id(v.modelId)&&id(v.version)&&typeof v.digest==='string'&&/^[a-f0-9]{64}$/.test(v.digest);
const sameModel=(a:SemanticModelRef,b:SemanticModelRef)=>a.modelId===b.modelId&&a.version===b.version&&a.digest===b.digest;
const uuid=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const digest=(v:unknown)=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function source(v:unknown){
 const batch=(x:unknown)=>!Object.hasOwn(x as object,'batchId')||tag((x as {batchId?:unknown}).batchId);
 if(shape(v,['kind','datasetId','assetId','row','inputDigest','mappingRunId','planDigest'])||shape(v,['kind','datasetId','assetId','row','inputDigest','mappingRunId','batchId','planDigest']))return batch(v)&&v.kind==='file-asset'&&digest(v.datasetId)&&typeof v.assetId==='string'&&v.assetId.length>0&&v.assetId.length<=1500&&count(v.row)&&v.row>=1&&digest(v.inputDigest)&&uuid(v.mappingRunId)&&digest(v.planDigest);
 return (shape(v,['kind','datasetId','sourceId','runId','row','inputDigest','mappingRunId','planDigest'])||shape(v,['kind','datasetId','sourceId','runId','row','inputDigest','mappingRunId','batchId','planDigest']))&&batch(v)&&v.kind==='http-snapshot'&&digest(v.datasetId)&&uuid(v.sourceId)&&uuid(v.runId)&&count(v.row)&&v.row>=1&&digest(v.inputDigest)&&uuid(v.mappingRunId)&&digest(v.planDigest);
}
function object(v:unknown):v is SemanticObject{return shape(v,['objectId','typeId','model','revision','values',...(record(v)&&Object.hasOwn(v,'source')?['source']:[])])&&(!Object.hasOwn(v,'source')||source(v.source))&&id(v.objectId)&&id(v.typeId)&&model(v.model)&&count(v.revision)&&record(v.values)&&Object.entries(v.values).every(([k,value])=>id(k)&&(typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value)));}
const valuesOk=(v:unknown)=>record(v)&&Object.entries(v).every(([k,value])=>id(k)&&(typeof value==='string'||typeof value==='boolean'||typeof value==='number'&&Number.isFinite(value)));
function relation(v:unknown):v is SemanticRelation{return shape(v,['relationId','typeId','model','revision','authority','participants',...(record(v)&&Object.hasOwn(v,'values')?['values']:[])])&&id(v.relationId)&&id(v.typeId)&&model(v.model)&&count(v.revision)&&shape(v.authority,['kind'])&&v.authority.kind==='platform'&&Array.isArray(v.participants)&&v.participants.every(p=>shape(p,['roleId','objectId','objectRevision'])&&id(p.roleId)&&id(p.objectId)&&count(p.objectRevision))&&new Set(v.participants.map(p=>p.roleId+'\0'+p.objectId)).size===v.participants.length&&(!Object.hasOwn(v,'values')||valuesOk(v.values));}
function catalogRelationType(v:unknown):v is SemanticCatalogModel['relationTypes'][number]{
 if(!record(v)||Object.keys(v).some(k=>!['id','roles','from'].includes(k))||!Object.hasOwn(v,'id')||!Object.hasOwn(v,'roles')||!id(v.id)||Object.hasOwn(v,'from')&&!id(v.from)||!Array.isArray(v.roles))return false;
 return new Set(v.roles.map(r=>r?.id)).size===v.roles.length&&v.roles.every(r=>shape(r,['id','objectTypeIds','min','max'])&&id(r.id)&&Array.isArray(r.objectTypeIds)&&r.objectTypeIds.every(id)&&new Set(r.objectTypeIds).size===r.objectTypeIds.length&&count(r.min)&&count(r.max)&&r.max>=r.min);
}
function catalog(v:unknown):v is SemanticCatalog{
 if(!shape(v,['engine','dataRevision','authorizationRevision','models'])||v.engine!=='neo4j'||!dataRevision(v.dataRevision)||!tag(v.authorizationRevision)||!Array.isArray(v.models))return false;
 const seen=new Set<string>(),active=new Set<string>();let workspaceMarker=false;
 return v.models.every(m=>{
  // The two explicit facts are optional (older backends omit them) but must be truthful when
  // present: strict booleans, `activeInModel` equals the legacy `active` pointer, a workspace
  // marker implies `active`, and at most one catalog entry may be the workspace model.
  if(!record(m)||Object.keys(m).some(k=>!['model','active','objectTypes','relationTypes','activeInModel','workspaceActive'].includes(k))||!Object.hasOwn(m,'model')||!Object.hasOwn(m,'active')||!Object.hasOwn(m,'objectTypes')||!Object.hasOwn(m,'relationTypes'))return false;
  if(!model(m.model)||typeof m.active!=='boolean'||!Array.isArray(m.objectTypes)||!Array.isArray(m.relationTypes))return false;
  if(Object.hasOwn(m,'activeInModel')&&(typeof m.activeInModel!=='boolean'||m.activeInModel!==m.active))return false;
  if(Object.hasOwn(m,'workspaceActive')){
   if(typeof m.workspaceActive!=='boolean')return false;
   if(m.workspaceActive===true){if(m.active!==true||workspaceMarker)return false;workspaceMarker=true;}
  }
  const key=m.model.modelId+'\0'+m.model.version;if(seen.has(key)||m.active&&active.has(m.model.modelId))return false;seen.add(key);if(m.active)active.add(m.model.modelId);
  if(!m.objectTypes.every(t=>shape(t,['id','propertyCount'])&&id(t.id)&&count(t.propertyCount))||new Set(m.objectTypes.map(t=>t.id)).size!==m.objectTypes.length)return false;
  return new Set(m.relationTypes.map(t=>t?.id)).size===m.relationTypes.length&&m.relationTypes.every(catalogRelationType);
 });
}
function detailScope(kind:'objects'|'relations',scope:unknown):string|undefined{
 if(scope===undefined)return undefined;
 const key=kind==='objects'?'typeId':'ownerTypeId';
 if(!record(scope)||Object.keys(scope).length!==1||!Object.hasOwn(scope,key)||!id(scope[key]))throw Error('本体数据读取范围无效。');
 return scope[key] as string;
}
function query(input:SemanticQuery):SemanticQuery{
 if(!record(input)||Object.keys(input).some(k=>!['modelId','version','typeId','page','pageSize','dataRevision','search'].includes(k))||!id(input.modelId)||!id(input.version)||input.typeId!==undefined&&!id(input.typeId)||input.page!==undefined&&(!count(input.page)||input.page<1||input.page>1000000)||input.pageSize!==undefined&&(!count(input.pageSize)||input.pageSize<1||input.pageSize>50)||input.dataRevision!==undefined&&!dataRevision(input.dataRevision)||input.search!==undefined&&(typeof input.search!=='string'||input.search.length<1||input.search.length>100||/[\u0000-\u001f\u007f]/.test(input.search)))throw Error('本体数据请求参数无效。');
 return {...input};
}
function page<T extends SemanticObject|SemanticRelation>(v:unknown,q:SemanticQuery,kind:'objects'|'relations'):v is SemanticPage<T>{
 if(!shape(v,['items','model','dataRevision','authorizationRevision','pagination'])||!model(v.model)||v.model.modelId!==q.modelId||v.model.version!==q.version||!dataRevision(v.dataRevision)||q.dataRevision!==undefined&&v.dataRevision!==q.dataRevision||!tag(v.authorizationRevision)||!Array.isArray(v.items)||!shape(v.pagination,['page','pageSize','total','totalPages']))return false;
 const p=v.pagination;if(!count(p.page)||p.page!==(q.page??1)||p.page>1000000||!count(p.pageSize)||p.pageSize!==(q.pageSize??20)||!count(p.total)||!count(p.totalPages)||p.totalPages!==Math.max(1,Math.ceil(p.total/p.pageSize))||p.page>p.totalPages||v.items.length!==Math.min(p.pageSize,Math.max(0,p.total-(p.page-1)*p.pageSize)))return false;
 const seen=new Set<string>();return v.items.every(item=>{if(!(kind==='objects'?object(item):relation(item)))return false;const identifier='objectId' in item?item.objectId:item.relationId;if(seen.has(identifier)||!sameModel(item.model,v.model as SemanticModelRef)||q.typeId!==undefined&&item.typeId!==q.typeId)return false;seen.add(identifier);return true;});
}
const invalid=()=>Object.assign(Error('本体数据响应无效或与请求不一致，请重新读取。'),{code:'INVALID_SEMANTIC_RESPONSE'});
function pathQuery(input:SemanticPathQuery):SemanticPathQuery{
 if(!record(input)||Object.keys(input).some(k=>!['modelId','version','from','to','maxDepth','limit','dataRevision'].includes(k))||!id(input.modelId)||!id(input.version)||!id(input.from)||!id(input.to)||input.from===input.to||input.maxDepth!==undefined&&(!count(input.maxDepth)||input.maxDepth<1||input.maxDepth>4)||input.limit!==undefined&&(!count(input.limit)||input.limit<1||input.limit>20)||input.dataRevision!==undefined&&!dataRevision(input.dataRevision))throw Error('路径查询参数无效。');
 return {...input};
}
function paths(v:unknown,q:SemanticPathQuery):v is SemanticPaths{
 if(!shape(v,['engine','model','dataRevision','authorizationRevision','paths','truncated','limits'])||v.engine!=='neo4j'||!model(v.model)||v.model.modelId!==q.modelId||v.model.version!==q.version||!dataRevision(v.dataRevision)||q.dataRevision!==undefined&&v.dataRevision!==q.dataRevision||!tag(v.authorizationRevision)||!Array.isArray(v.paths)||typeof v.truncated!=='boolean')return false;
 const limits=v.limits,maxDepth=q.maxDepth??3,limit=q.limit??10;
 if(!shape(limits,['maxDepth','limit'])||!count(limits.maxDepth)||!count(limits.limit)||limits.maxDepth!==maxDepth||limits.limit!==limit||v.paths.length>limit)return false;
 const ref=v.model as SemanticModelRef;
 return v.paths.every(entry=>{
  if(!record(entry)||!shape(entry,['objects','relations'])||!Array.isArray(entry.objects)||!Array.isArray(entry.relations))return false;
  const objects=entry.objects as unknown[],relations=entry.relations as unknown[];
  if(objects.length!==relations.length+1||relations.length<1||relations.length>maxDepth)return false;
  if(!objects.every(item=>object(item)&&sameModel(item.model,ref))||!relations.every(item=>relation(item)&&sameModel(item.model,ref)))return false;
  const chain=objects as SemanticObject[],edges=relations as SemanticRelation[];
  return edges.every((edge,index)=>edge.participants.some(p=>p.objectId===chain[index].objectId)&&edge.participants.some(p=>p.objectId===chain[index+1].objectId));
 });
}
async function boundedJson(response:Response,signal?:AbortSignal):Promise<unknown>{
 const large=()=>Object.assign(Error('本体数据响应超过 2 MiB，请缩小页面后重试。'),{code:'SEMANTIC_RESPONSE_TOO_LARGE'});
 if(Number(response.headers.get('Content-Length'))>LIMIT){await response.body?.cancel();throw large();}if(!response.body)return null;
 const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true}),abort=()=>{void reader.cancel().catch(()=>{});};
 signal?.addEventListener('abort',abort,{once:true});let size=0,body='';
 try{while(true){signal?.throwIfAborted();const {done,value}=await reader.read();signal?.throwIfAborted();if(done)break;size+=value.byteLength;if(size>LIMIT){await reader.cancel();throw large();}body+=decoder.decode(value,{stream:true});}body+=decoder.decode();try{return JSON.parse(body);}catch{return undefined;}}
 finally{signal?.removeEventListener('abort',abort);reader.releaseLock();}
}
/** The verified platform session is the only caller authority; no browser record cache. */
export function createHttpSemanticDataService(options:{fetch?:typeof globalThis.fetch;baseUrl?:string}={}):SemanticDataService{
 const fetcher=options.fetch??globalThis.fetch,base=(options.baseUrl??'/metaontoos-platform/semantic-data-api').replace(/\/$/,'');
 if(!/^\/(?!\/)[A-Za-z0-9_/-]+$/.test(base)||base.split('/').some(p=>p==='.'||p==='..')||base.includes('//'))throw Error('本体数据服务必须使用同源规范路径。');
 async function request(path:string,signal?:AbortSignal){
  signal?.throwIfAborted();const response=await fetcher(base+path,{method:'GET',credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},redirect:'error',signal});
  const value=await boundedJson(response,signal);signal?.throwIfAborted();
  if(!response.ok)throw Object.assign(Error(record(value)&&typeof value.message==='string'&&value.message.length<=1000?value.message:`本体数据读取失败（${response.status}）。`),{status:response.status,code:record(value)&&typeof value.code==='string'?value.code:'SEMANTIC_API_UNAVAILABLE'});
  if(response.headers.get('Content-Type')?.split(';',1)[0].trim().toLowerCase()!=='application/json')throw invalid();return value;
 }
 async function readPage<T extends SemanticObject|SemanticRelation>(kind:'objects'|'relations',input:SemanticQuery,signal?:AbortSignal):Promise<SemanticPage<T>>{const q=query(input),params=new URLSearchParams();for(const key of ['modelId','version','typeId','page','pageSize','dataRevision','search'] as const)if(q[key]!==undefined)params.set(key,String(q[key]));const value=await request('/'+kind+'?'+params.toString(),signal);if(!page<T>(value,q,kind))throw invalid();return value;}
 async function detail<T extends SemanticObject|SemanticRelation>(kind:'objects'|'relations',identifier:string,revision?:number,signal?:AbortSignal,scope?:SemanticObjectReadScope|SemanticRelationReadScope):Promise<T|null>{if(!id(identifier)||revision!==undefined&&!count(revision))throw Error('本体数据标识或修订无效。');const scopeId=detailScope(kind,scope),params=new URLSearchParams();if(revision!==undefined)params.set('revision',String(revision));if(scopeId!==undefined)params.set(kind==='objects'?'typeId':'ownerTypeId',scopeId);let value;try{value=await request('/'+kind+'/'+encodeURIComponent(identifier)+(params.toString()?'?'+params.toString():''),signal);}catch(error){// A missing object or relation is a 404 on the wire (C-42); the contract keeps `null` as the
  // absent-detail result, so map only that status and let every other refusal surface.
  if((error as {status?:unknown}).status===404)return null;throw error;}if(value===null)return null;if(!(kind==='objects'?object(value):relation(value)))throw invalid();const entry=value as SemanticObject|SemanticRelation;if(('objectId' in entry?entry.objectId:entry.relationId)!==identifier||revision!==undefined&&entry.revision!==revision)throw invalid();if(kind==='objects'&&scopeId!==undefined&&(entry as SemanticObject).typeId!==scopeId)throw invalid();return entry as T;}
 async function readPaths(input:SemanticPathQuery,signal?:AbortSignal):Promise<SemanticPaths>{const q=pathQuery(input),params=new URLSearchParams();for(const key of ['modelId','version','from','to','maxDepth','limit','dataRevision'] as const)if(q[key]!==undefined)params.set(key,String(q[key]));const value=await request('/paths?'+params.toString(),signal);if(!paths(value,q))throw invalid();return value;}
 return{async status(signal){const value=await request('/status',signal);if(!shape(value,['engine','state'])||value.engine!=='neo4j'||!['ready','unconfigured','unavailable'].includes(String(value.state)))throw invalid();return {engine:'neo4j',state:value.state as SemanticStatus['state']};},async catalog(signal){const value=await request('/catalog',signal);if(!catalog(value))throw invalid();return value;},objects:(q,s)=>readPage<SemanticObject>('objects',q,s),relations:(q,s)=>readPage<SemanticRelation>('relations',q,s),object:(i,r,s,scope)=>detail<SemanticObject>('objects',i,r,s,scope),relation:(i,r,s,scope)=>detail<SemanticRelation>('relations',i,r,s,scope),paths:(q,s)=>readPaths(q,s)};
}
