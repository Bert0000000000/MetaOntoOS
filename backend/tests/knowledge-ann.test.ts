import assert from 'node:assert/strict';
import test from 'node:test';
import type {EmbeddingConfig} from '../src/config.ts';
import {ensureKnowledgeAnn} from '../scripts/ensure-knowledge-ann.ts';

const embedding:EmbeddingConfig={origin:'https://dashscope.aliyuncs.com',apiKey:'fixture-key',model:'text-embedding-v4',dimension:1024,metric:'cosine'};
const definition=(model:string,dimension=1024,metric='cosine',ops='vector_cosine_ops')=>
 `CREATE INDEX knowledge_embeddings_ann_${dimension}_${metric} ON metaontoos_knowledge.embeddings USING hnsw (((embedding)::vector(${dimension})) ${ops}) WHERE ((model = '${model}'::text) AND (dimension = ${dimension}) AND (metric = '${metric}'::text))`;

type IndexRow={valid:boolean;definition:string}|null;
function fixture(options:{reads?:IndexRow[];siblings?:string[];rows?:number}={}){
 const reads=options.reads??[null],siblings=options.siblings??[],rows=options.rows??0;
 const ddl:string[]=[];
 let position=0;
 const sql=Object.assign(async(strings:TemplateStringsArray,...values:unknown[])=>{
  const query=strings.join('?');
  if(query.includes('pg_index i')){
   const row=reads[Math.min(position,reads.length-1)];position++;
   return row?[row]:[];
  }
  if(query.includes("c.relkind = 'i'"))return siblings.map(name=>({name}));
  if(query.includes('count(*)'))return [{n:rows}];
  throw new Error('Unexpected SQL probe: '+query);
 },{unsafe:async(query:string)=>{ddl.push(query);return [];}});
 return {sql,ddl};
}

test('a current, valid index is reused without DDL',async()=>{
 const {sql,ddl}=fixture({reads:[{valid:true,definition:definition('text-embedding-v4')}],rows:3});
 const result=await ensureKnowledgeAnn(embedding,sql);
 assert.deepEqual(ddl,[]);
 assert.equal(result.created,false);
 assert.equal(result.rebuilt,false);
 assert.equal(result.rows,3);
 assert.deepEqual(result.staleIndexes,[]);
});

test('a missing index is built concurrently',async()=>{
 const {sql,ddl}=fixture({reads:[null,{valid:true,definition:definition('text-embedding-v4')}]});
 const result=await ensureKnowledgeAnn(embedding,sql);
 assert.equal(ddl.length,1);
 assert.match(ddl[0],/^create index concurrently "knowledge_embeddings_ann_1024_cosine"/);
 assert.match(ddl[0],/\(\(embedding::vector\(1024\)\) vector_cosine_ops\)/);
 assert.equal(result.created,true);
});

test('an invalid index left by a failed concurrent build is dropped and rebuilt',async()=>{
 const {sql,ddl}=fixture({reads:[{valid:false,definition:definition('text-embedding-v4')},{valid:true,definition:definition('text-embedding-v4')}]});
 const result=await ensureKnowledgeAnn(embedding,sql);
 assert.equal(ddl.length,2);
 assert.match(ddl[0],/^drop index concurrently if exists/);
 assert.match(ddl[1],/^create index concurrently/);
 assert.equal(result.rebuilt,true);
});

test('a same-name index built for another model is rebuilt instead of silently reused',async()=>{
 const stale={valid:true,definition:definition('text-embedding-v3')};
 const {sql,ddl}=fixture({reads:[stale,{valid:true,definition:definition('text-embedding-v4')}]});
 const result=await ensureKnowledgeAnn(embedding,sql);
 assert.equal(ddl.length,2);
 assert.equal(result.rebuilt,true);
 assert.match(result.definition,/'text-embedding-v4'/);
});

test('the same model with a different metric or dimension never matches',async()=>{
 for(const variant of [{...embedding,dimension:384},{...embedding,metric:'l2' as const}]){
  const {sql,ddl}=fixture({reads:[{valid:true,definition:definition('text-embedding-v4')},{valid:true,definition:definition('text-embedding-v4')}]});
  await assert.rejects(()=>ensureKnowledgeAnn(variant,sql));
  assert.equal(ddl.length,2);
 }
});

test('old sibling indexes are reported but never dropped',async()=>{
 const {sql,ddl}=fixture({reads:[{valid:true,definition:definition('text-embedding-v4')}],siblings:['knowledge_embeddings_ann_384_cosine']});
 const result=await ensureKnowledgeAnn(embedding,sql);
 assert.deepEqual(ddl,[]);
 assert.deepEqual(result.staleIndexes,['knowledge_embeddings_ann_384_cosine']);
});

test('an index that is still invalid after the build fails the step',async()=>{
 const {sql}=fixture({reads:[null,{valid:false,definition:definition('text-embedding-v4')}]});
 await assert.rejects(()=>ensureKnowledgeAnn(embedding,sql),/invalid after build/);
});

test('invalid models or dimensions are rejected before any DDL',async()=>{
 for(const variant of [{...embedding,model:"bad'name"},{...embedding,dimension:0},{...embedding,dimension:8193}]){
  const {sql,ddl}=fixture({reads:[null]});
  await assert.rejects(()=>ensureKnowledgeAnn(variant,sql));
  assert.deepEqual(ddl,[]);
 }
});
