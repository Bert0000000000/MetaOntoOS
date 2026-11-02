import type {EmbeddingConfig} from '../config.ts';
import {DomainError} from '../ontology/domain.ts';

const OPENAI_BATCH=64,DASHSCOPE_BATCH=10;
const invalid=()=>new DomainError('嵌入服务响应无效，入库未写入。',502,'EMBEDDING_INVALID');
const unavailable=()=>new DomainError('嵌入服务不可用，入库未写入。',503,'EMBEDDING_UNAVAILABLE');

/**
 * Embedding providers are configuration, not code. Two protocols are supported:
 * - `openai` (default): `{input: string[]}` and `data[].embedding`;
 * - `dashscope`: the native text-embedding route, `{input: {texts}}` and `output.embeddings[].embedding`.
 * The batch size is provider-specific (DashScope rejects more than 10), and the dimension is
 * validated from the first response rather than guessed.
 */
export async function embedTexts(config:EmbeddingConfig,texts:string[],fetcher:typeof fetch=fetch):Promise<number[][]>{
 if(!texts.length)return [];
 const provider=config.provider??'openai',batchSize=provider==='dashscope'?DASHSCOPE_BATCH:OPENAI_BATCH;
 const vectors:number[][]=[];
 for(let offset=0;offset<texts.length;offset+=batchSize){
  const batch=texts.slice(offset,offset+batchSize);
  const path=config.path??(provider==='dashscope'?'/api/v1/services/embeddings/text-embedding/text-embedding':'/v1/embeddings');
  let response:Response;
  try{response=await fetcher(new URL(path,config.origin).href,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${config.apiKey}`},body:JSON.stringify(provider==='dashscope'?{model:config.model,input:{texts:batch}}:{model:config.model,input:batch}),signal:AbortSignal.timeout(30000)});}
  catch{throw unavailable();}
  if(!response.ok)throw unavailable();
  let body:unknown;try{body=await response.json();}catch{throw invalid();}
  if(provider==='dashscope'){
   const data=(body as {output?:{embeddings?:unknown}})?.output?.embeddings;
   if(!Array.isArray(data)||data.length!==batch.length)throw invalid();
   const sorted=[...data].sort((a,b)=>Number((a as {text_index?:unknown})?.text_index)-Number((b as {text_index?:unknown})?.text_index));
   for(const [index,item] of sorted.entries()){
    const value=item as {text_index?:unknown;embedding?:unknown};
    if(Number(value.text_index)!==index)throw invalid();
    const embedding=value.embedding;
    if(!Array.isArray(embedding)||embedding.length!==config.dimension||embedding.some(entry=>typeof entry!=='number'||!Number.isFinite(entry)))throw invalid();
    vectors.push(embedding as number[]);
   }
   continue;
  }
  const data=(body as {data?:unknown})?.data;
  if(!Array.isArray(data)||data.length!==batch.length)throw invalid();
  const sorted=[...data].sort((a,b)=>Number((a as {index?:unknown})?.index)-Number((b as {index?:unknown})?.index));
  for(const [index,item] of sorted.entries()){
   const value=item as {index?:unknown;embedding?:unknown};
   if(Number(value.index)!==index)throw invalid();
   const embedding=value.embedding;
   if(!Array.isArray(embedding)||embedding.length!==config.dimension||embedding.some(entry=>typeof entry!=='number'||!Number.isFinite(entry)))throw invalid();
   vectors.push(embedding as number[]);
  }
 }
 return vectors;
}

/** The same chunk may be re-embedded by a different model or index build without rewriting history. */
export const embeddingIndexVersion=(config:EmbeddingConfig,chunkingVersion:string)=>`${config.provider==='dashscope'?'dashscope:':''}${config.model}:${config.dimension}:${config.metric}:${chunkingVersion}`;
