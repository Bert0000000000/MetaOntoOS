import type {EmbeddingConfig} from '../config.ts';
import {DomainError} from '../ontology/domain.ts';

const BATCH=64;
const invalid=()=>new DomainError('嵌入服务响应无效，入库未写入。',502,'EMBEDDING_INVALID');
const unavailable=()=>new DomainError('嵌入服务不可用，入库未写入。',503,'EMBEDDING_UNAVAILABLE');

/**
 * OpenAI-compatible embeddings. The provider is configuration, not code: choosing a model later
 * means filling `embedding` in the runtime config, and the dimension is validated from the first
 * response rather than guessed here.
 */
export async function embedTexts(config:EmbeddingConfig,texts:string[],fetcher:typeof fetch=fetch):Promise<number[][]>{
 if(!texts.length)return [];
 const vectors:number[][]=[];
 for(let offset=0;offset<texts.length;offset+=BATCH){
  const batch=texts.slice(offset,offset+BATCH);
  let response:Response;
  try{response=await fetcher(new URL(config.path??'/v1/embeddings',config.origin).href,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${config.apiKey}`},body:JSON.stringify({model:config.model,input:batch}),signal:AbortSignal.timeout(30000)});}
  catch{throw unavailable();}
  if(!response.ok)throw unavailable();
  let body:unknown;try{body=await response.json();}catch{throw invalid();}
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
export const embeddingIndexVersion=(config:EmbeddingConfig,chunkingVersion:string)=>`${config.model}:${config.dimension}:${config.metric}:${chunkingVersion}`;
