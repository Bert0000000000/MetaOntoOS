/**
 * Build the HNSW index for the configured embedding model. Runs as a release/ops step, not in the
 * request path: the index expression fixes the dimension, so it must be created after the model is
 * chosen and can stay absent while embeddings are unconfigured.
 *
 * Idempotent but not name-only: the index name carries dimension and metric, while the partial
 * predicate carries the model, so an existing index is only reused when its definition still
 * matches the configured model. Builds use CONCURRENTLY so a model rotation on a populated table
 * does not block embedding writes; a failed concurrent build leaves an invalid index that is
 * dropped and rebuilt on the next run. Sibling indexes for old dimensions are reported, never
 * dropped.
 */
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import type {EmbeddingConfig} from '../src/config.ts';

const PREFIX='knowledge_embeddings_ann_';

type AnnSql={
 (strings:TemplateStringsArray,...values:unknown[]):Promise<unknown[]>;
 unsafe(query:string):Promise<unknown>;
};
interface IndexRow{valid:boolean;definition:string}

export function indexDefinitionMatches(definition:string,embedding:EmbeddingConfig):boolean{
 const ops=embedding.metric==='cosine'?'vector_cosine_ops':embedding.metric==='l2'?'vector_l2_ops':'vector_ip_ops';
 return definition.includes(`vector(${embedding.dimension})`)&&definition.includes(ops)
  &&definition.includes(`'${embedding.model}'`)&&definition.includes(`dimension = ${embedding.dimension}`)
  &&definition.includes(`'${embedding.metric}'`);
}

async function readIndex(sql:AnnSql,name:string):Promise<IndexRow|undefined>{
 const [row]=await sql`select i.indisvalid as valid, pg_get_indexdef(c.oid) as definition
  from pg_class c join pg_index i on i.indexrelid = c.oid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'metaontoos_knowledge' and c.relname = ${name}` as IndexRow[];
 return row;
}

export async function ensureKnowledgeAnn(embedding:EmbeddingConfig,sql:AnnSql){
 const {dimension,metric,model}=embedding;
 if(!Number.isSafeInteger(dimension)||dimension<1||dimension>8192)throw new Error('Invalid embedding dimension');
 if(!/^[A-Za-z0-9._/-]{1,200}$/.test(model))throw new Error('Invalid embedding model name');
 const ops=metric==='cosine'?'vector_cosine_ops':metric==='l2'?'vector_l2_ops':'vector_ip_ops';
 const name=`${PREFIX}${dimension}_${metric}`;
 const existing=await readIndex(sql,name);
 const reusable=existing!==undefined&&existing.valid&&indexDefinitionMatches(existing.definition,embedding);
 let rebuilt=false;
 if(existing&&!reusable){
  await sql.unsafe(`drop index concurrently if exists metaontoos_knowledge."${name}"`);
  rebuilt=true;
 }
 if(!reusable){
  await sql.unsafe(`create index concurrently "${name}" on metaontoos_knowledge.embeddings using hnsw ((embedding::vector(${dimension})) ${ops}) where model = '${model}' and dimension = ${dimension} and metric = '${metric}'`);
 }
 const index=reusable?existing:await readIndex(sql,name);
 if(!index?.valid)throw new Error('Knowledge ANN index is invalid after build');
 if(!indexDefinitionMatches(index.definition,embedding))throw new Error('Knowledge ANN index definition does not match the configured model');
 const siblings=await sql`select c.relname as name from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'metaontoos_knowledge' and c.relkind = 'i'
  and c.relname like ${PREFIX+'%'} and c.relname <> ${name} order by c.relname` as {name:string}[];
 const [count]=await sql`select count(*)::int as n from metaontoos_knowledge.embeddings
  where model = ${model} and dimension = ${dimension} and metric = ${metric}` as {n:number}[];
 return {indexed:true,index:name,rows:count?.n??0,created:!reusable,rebuilt,definition:index.definition,
  staleIndexes:siblings.map(row=>row.name)};
}

async function main(){
 const {readConfig}=await import('../src/config.ts');
 const config=await readConfig();
 const embedding=config.embedding;
 if(!embedding){
  console.log(JSON.stringify({indexed:false,reason:'EMBEDDING_NOT_CONFIGURED'}));
  return;
 }
 const admin=JSON.parse(await readFile(process.env.METAONTOOS_ADMIN_CONFIG ?? new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const require=createRequire(new URL('../package.json',import.meta.url));
 const postgres=require('postgres');
 const sql=postgres(admin.databaseUrl,{max:1,onnotice:()=>{}});
 try{
  console.log(JSON.stringify(await ensureKnowledgeAnn(embedding,sql)));
 }finally{
  await sql.end();
 }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await main();
