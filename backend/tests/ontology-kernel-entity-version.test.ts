import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Neo4jKernelStore} from '../src/ontology-kernel/neo4j/store.ts';

function fixture(){
 const statements:Array<{statement:string;parameters:Record<string,unknown>}>=[];
 const store=new Neo4jKernelStore({origin:'http://127.0.0.1:1',username:'u',password:'p',namespace:'n'});
 (store as unknown as {client:{transaction:(run:(tx:unknown)=>Promise<unknown>)=>Promise<unknown>}}).client={
  transaction:async run=>run({query:async(statement:string,parameters:Record<string,unknown>)=>{
   statements.push({statement,parameters});
   if(statement.includes('count(i)'))return [{total:1}];
   return [{id:'demo-material-1'}];
  }}),
 };
 return {store,statements};
}

test('object listing keeps instances from older model revisions when the target version still declares the type',async()=>{
 const {store,statements}=fixture();
 const page=await store.transaction('w',false,tx=>tx.listEntityIds!('objects',{modelId:'demo-ontology',version:'snapshot-8',offset:0,limit:20}));
 assert.equal(page.total,1);
 const count=statements.find(item=>item.statement.includes('count(i)'))!;
 const rows=statements.find(item=>item.statement.includes('RETURN i.objectId'))!;
 for(const query of [count,rows]){
  assert.equal(query.statement.includes('r.modelVersion=$version'),false);
  assert.match(query.statement,/HAS_OBJECT_TYPE/);
  assert.equal(query.parameters.version,'snapshot-8');
 }
 assert.match(rows.statement,/ORDER BY coalesce\(ot\.position,999999\),id/);
});

test('relation listing uses target relation types instead of the materialized revision version',async()=>{
 const {store,statements}=fixture();
 await store.transaction('w',false,tx=>tx.listEntityIds!('relations',{modelId:'demo-ontology',version:'snapshot-8',offset:0,limit:20}));
 const rows=statements.find(item=>item.statement.includes('RETURN i.relationId'))!;
 assert.equal(rows.statement.includes('r.modelVersion=$version'),false);
 assert.match(rows.statement,/HAS_RELATION_TYPE/);
});
