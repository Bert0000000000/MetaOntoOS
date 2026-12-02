#!/usr/bin/env node
/**
 * Demo seed/bootstrap: persist explicit initial platform state from the frozen source rows.
 *
 * Atlas §11: a read-time fallback from source to platform state is NOT acceptable. The baseline
 * must be written once through the trusted object-state writer (`expectedRevision: 0`), so every
 * later platform write has an explainable revision chain. This script:
 *
 *   1. reads the frozen release through the plain bound reader (source values, before overlay);
 *   2. opens the state writer per object and scans the complete identity set once;
 *   3. writes only rows with no state yet (`revision === 0`);
 *   4. numbers stay fixed decimal strings, booleans stay booleans, strings stay strings.
 *
 * Run after the seed + proposals setup (object_state rows created by proposals are preserved):
 *   node backend/node_modules/tsx/dist/cli.mjs tools/demo-seed/seed-state.ts
 */
import {randomUUID} from 'node:crypto';
import {readConfig} from '../../backend/src/config.ts';
import {OntologyRepository} from '../../backend/src/ontology/repository.ts';
import type {BoundRow} from '../../backend/src/ontology/bound-data.ts';
import {demoConfigPath} from './lib/runtime-paths.mjs';

const configPath=process.argv[2]??demoConfigPath();
const OBJECTS=['object-poc-material','object-poc-inventory','object-poc-supplier'];
const config=await readConfig(configPath);
const repository=new OntologyRepository(config);
const results=[];
try{
 for(const objectId of OBJECTS){
  const platformFields=await repository.withBoundObjectReader({objectId,mode:'published'},async reader=>{
   const fields=reader.fields.filter(property=>property.origin==='platform');
   const rows=new Map<string,{values:Record<string,string|boolean>}>();
   await reader.scan({maxRows:1000},async batch=>{
    for(const row of batch){
     const values={};
     for(const property of fields){
      const value=row.values[property.id];
      if(value===undefined||value===null||value==='')continue;
      if(property.type==='number'){
       const raw=row.rawValues[property.id];
       if(typeof raw==='string'&&raw)values[property.id]=raw;
      }else if(property.type==='boolean')values[property.id]=value;
      else if(property.type==='string')values[property.id]=String(value);
     }
     if(Object.keys(values).length)rows.set(row.canonicalRowId,{values});
    }
   });
   return {ids:fields.map(property=>property.id),rows};
  });
  const summary=await repository.withObjectStateWriter({objectId,mode:'published'},async(_tx,session)=>{
   const updates=[];let skipped=0;
   await session.reader.scan({maxRows:1000},async rows=>{
    for(const row of rows){
     const state=(row as {state?:{businessIdentityKey:string;revision:number}}).state;
     if(!state)throw new Error(`${objectId}: 状态会话没有返回业务身份。`);
     if(state.revision>0){skipped++;continue;}
     const source=platformFields.rows.get(row.canonicalRowId);
     if(!source){continue;}
     updates.push({businessIdentityKey:state.businessIdentityKey,expectedRevision:0,values:source.values});
    }
   });
   const applied=updates.length?await session.compareAndSet({executionId:randomUUID(),assertWrite:async()=>{}},updates):[];
   return {objectId,fields:platformFields.ids,scanned:updates.length+skipped,written:applied.length,skipped};
  });
  results.push(summary);
 }
 console.log(JSON.stringify({ok:true,workspaceId:config.workspaceId,objects:results,totalWritten:results.reduce((sum,item)=>sum+item.written,0)},null,2));
}catch(error){
 console.error(JSON.stringify({ok:false,code:(error as {code?:string})?.code??'ERROR',message:String((error as Error)?.message??error)}));
 process.exitCode=1;
}finally{
 await repository.close();
}
