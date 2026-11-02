import {test} from 'node:test';
import assert from 'node:assert/strict';
import {embedTexts,embeddingIndexVersion} from '../src/knowledge/embedding.ts';

const config:any={origin:'https://embed.test',apiKey:'test',model:'m',dimension:3,metric:'cosine'};
const provider=(embeddings:(text:string)=>number[],order:(count:number)=>number[]=count=>Array.from({length:count},(_,i)=>i))=>(async(_url:any,init:any)=>{
 const body=JSON.parse(String(init.body)),indices=order(body.input.length);
 return new Response(JSON.stringify({data:body.input.map((text:string,index:number)=>({index:indices[index],embedding:embeddings(text)}))}),{status:200});
}) as any;

test('embeddings are sorted by index, batched and validated against the configured dimension',async()=>{
 const calls:number[]=[];const fetcher=(async(_url:any,init:any)=>{const body=JSON.parse(String(init.body));calls.push(body.input.length);return new Response(JSON.stringify({data:body.input.map((text:string,index:number)=>({index:body.input.length-1-index,embedding:[index+1,0,0]})).reverse()}))}) as any;
 const vectors=await embedTexts(config,['a','b'],fetcher);
 assert.deepEqual(calls,[2]);assert.equal(vectors.length,2);assert.deepEqual(vectors[0],[2,0,0]);
 await embedTexts(config,Array.from({length:70},(_,i)=>'t'+i),fetcher);
 assert.deepEqual(calls,[2,64,6]);
 await assert.rejects(embedTexts({...config,dimension:4},['a'],provider(()=>[1,0,0])),{code:'EMBEDDING_INVALID'});
 await assert.rejects(embedTexts(config,['a'],(async()=>new Response(JSON.stringify({data:[]}),{status:200})) as any),{code:'EMBEDDING_INVALID'});
 await assert.rejects(embedTexts(config,['a'],(async()=>new Response('bad',{status:500})) as any),{code:'EMBEDDING_UNAVAILABLE'});
 await assert.rejects(embedTexts(config,['a'],(async()=>{throw Error('network');}) as any),{code:'EMBEDDING_UNAVAILABLE'});
 assert.equal(embeddingIndexVersion(config,'paragraph-800-v1'),'m:3:cosine:paragraph-800-v1');
});
