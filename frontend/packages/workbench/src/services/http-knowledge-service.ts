import type {KnowledgeDocument,KnowledgeDocumentPage,KnowledgeHit,KnowledgeService,KnowledgeSimilarHit,KnowledgeCombinedHit,KnowledgeCombinedResult} from '../contracts/knowledge.ts';

const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown,max=2000):v is string=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
// Retrieved chunk text is display text: line breaks and tabs are legitimate, while
// the remaining C0 controls are not. Titles still use the stricter single-line check.
const bodyText=(v:unknown,max=1_000_000):v is string=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(v);
const id=(v:unknown):v is string=>text(v,300)&&v.length>0&&v.trim()===v;
const count=(v:unknown):v is number=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0;
const digest=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const kind=(v:unknown):v is 'file'|'http'|'manual'|'dataset'|'asset'=>v==='file'||v==='http'||v==='manual'||v==='dataset'||v==='asset';
const nullableId=(v:unknown):v is string|null=>v===null||typeof v==='string'&&v.length>0&&v.length<=300&&!/[\u0000-\u001f\u007f]/.test(v);
const nullableDigest=(v:unknown):v is string|null=>v===null||digest(v);

function document(v:unknown):KnowledgeDocument|null{
 if(!record(v)||!id(v.id)||!text(v.title,300)||!kind(v.sourceKind)||!text(v.sourceRef,500)||!nullableId(v.sourceId)||!nullableDigest(v.sourceDigest)||v.contentHash!==null&&!digest(v.contentHash)||!count(v.chunkCount)||typeof v.createdAt!=='string'||!Number.isFinite(Date.parse(v.createdAt)))return null;
 return v as unknown as KnowledgeDocument;
}
function hit(v:unknown):KnowledgeHit|null{
 if(!record(v)||!id(v.documentId)||!id(v.chunkId)||typeof v.title!=='string'||v.title.length>300||v.text!==null&&!bodyText(v.text,1_000_000)||typeof v.hidden!=='boolean')return null;
 return v as unknown as KnowledgeHit;
}
function similarHit(v:unknown):KnowledgeSimilarHit|null{
 const base=hit(v);
 if(!base||!record(v)||typeof v.distance!=='number'||!Number.isFinite(v.distance))return null;
 return {...base,distance:v.distance};
}
function page(v:unknown):KnowledgeDocumentPage{
 if(!record(v)||!Array.isArray(v.items)||!record(v.pagination)||!Array.isArray(v.hiddenFields)||!v.hiddenFields.every(field=>typeof field==='string'))throw Error('知识库返回的文档页无效。');
 const items=v.items.map(document);if(items.some(item=>item===null))throw Error('知识库返回的文档页无效。');
 const p=v.pagination;
 if(!count(p.page)||p.page<1||!count(p.pageSize)||p.pageSize<1||p.pageSize>50||!count(p.total)||!count(p.totalPages))throw Error('知识库返回的分页无效。');
 return {items:items as KnowledgeDocument[],pagination:{page:p.page,pageSize:p.pageSize,total:p.total,totalPages:p.totalPages},hiddenFields:v.hiddenFields as string[]};
}

function combinedHit(v:unknown):KnowledgeCombinedHit|null{
 const base=hit(v);
 if(!base||!record(v)||!Array.isArray(v.matchedBy)||!v.matchedBy.length||!v.matchedBy.every(item=>item==='lexical'||item==='semantic')||!count(v.ordinal))return null;
 if(v.distance!==null&&(typeof v.distance!=='number'||!Number.isFinite(v.distance)))return null;
 if(v.startOffset!==null&&!count(v.startOffset))return null;
 if(v.endOffset!==null&&!count(v.endOffset))return null;
 return {...base,matchedBy:[...v.matchedBy] as ('lexical'|'semantic')[],distance:v.distance as number|null,ordinal:v.ordinal,startOffset:v.startOffset as number|null,endOffset:v.endOffset as number|null};
}
export function createHttpKnowledgeService(options:{fetch?:typeof globalThis.fetch;baseUrl?:string}={}):KnowledgeService{
 const fetcher=options.fetch??globalThis.fetch,base=(options.baseUrl??'/metaontoos-platform/knowledge-api').replace(/\/$/,'');
 async function request(path:string,method:string,input?:unknown,signal?:AbortSignal):Promise<unknown>{
  let response:Response;
  try{response=await fetcher(base+path,{method,credentials:'same-origin',cache:'no-store',signal,headers:input===undefined?{Accept:'application/json'}:{Accept:'application/json','Content-Type':'application/json'},...(input===undefined?{}:{body:JSON.stringify(input)})});}
  catch(error){if(signal?.aborted)throw error;throw Error('无法连接知识库服务，当前输入仍保留。');}
  let value:unknown;try{value=await response.json();}catch{throw Error('知识库服务响应无效。');}
  if(!response.ok){const body=record(value)?value:{};throw Object.assign(Error(typeof body.message==='string'?body.message:'知识库操作失败，当前输入仍保留。'),{status:response.status,code:typeof body.code==='string'?body.code:'REQUEST_FAILED'});}
  return value;
 }
 return {
  async list(query={},signal){
   const params=new URLSearchParams();
   if(query.page!==undefined)params.set('page',String(query.page));
   if(query.pageSize!==undefined)params.set('pageSize',String(query.pageSize));
   return page(await request('/documents'+(params.size?'?'+params.toString():''),'GET',undefined,signal));
  },
  async ingest(input,signal){
   const value=await request('/documents','POST',{title:input.title,content:input.content,source:{kind:input.source.kind,id:input.source.id}},signal);
   if(!record(value)||typeof value.reused!=='boolean'||!document(value.document))throw Error('知识库返回的入库结果无效。');
   return {document:document(value.document)!,reused:value.reused};
  },
  async search(query,signal){
   const value=await request('/search','POST',{query},signal);
   if(!record(value)||!Array.isArray(value.items)||!Array.isArray(value.hiddenFields)||!value.hiddenFields.every(field=>typeof field==='string'))throw Error('知识库返回的检索结果无效。');
   const items=value.items.map(hit);if(items.some(item=>item===null))throw Error('知识库返回的检索结果无效。');
   return {items:items as KnowledgeHit[],hiddenFields:value.hiddenFields as string[]};
  },
  async combined(query,signal){
   const value=await request('/combined','POST',{query},signal);
   if(!record(value)||!Array.isArray(value.items)||!Array.isArray(value.hiddenFields)||!record(value.semantic)||typeof value.semantic.configured!=='boolean')throw Error('知识库返回的组合检索结果无效。');
   const items=value.items.map(combinedHit);if(items.some(item=>item===null))throw Error('知识库返回的组合检索结果无效。');
   const semantic=value.semantic as Record<string,unknown>;
   return {items:items as KnowledgeCombinedHit[],lexical:{configured:true} as const,semantic:{configured:semantic.configured as boolean,model:typeof semantic.model==='string'?semantic.model:null,dimension:Number.isSafeInteger(semantic.dimension)?Number(semantic.dimension):null,metric:typeof semantic.metric==='string'?semantic.metric:null,reason:typeof semantic.reason==='string'?semantic.reason:null},hiddenFields:value.hiddenFields as string[]} satisfies KnowledgeCombinedResult;
  },
  async similar(query,signal){
   const value=await request('/similar','POST',{query},signal);
   if(!record(value)||!Array.isArray(value.items)||!Array.isArray(value.hiddenFields)||typeof value.model!=='string'||!Number.isSafeInteger(value.dimension)||typeof value.metric!=='string')throw Error('知识库返回的语义检索结果无效。');
   const items=value.items.map(similarHit);if(items.some(item=>item===null))throw Error('知识库返回的语义检索结果无效。');
   return {items:items as KnowledgeSimilarHit[],model:value.model,dimension:Number(value.dimension),metric:value.metric,hiddenFields:value.hiddenFields as string[]};
  },
 };
}
