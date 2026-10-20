import test from 'node:test';
import assert from 'node:assert/strict';
import {createHttpObjectQueryService} from '../src/services/http-object-query-service.ts';
const input={objectId:'orders',mode:'published',version:'1.0',aggregates:[{propertyId:'amount',op:'sum'}]},result={objectId:'orders',mode:'published',modelVersion:'1.0',page:1,pageSize:50,revision:1,readAt:'2026-10-20T00:00:00Z',complete:true,totalRows:1,matchingCount:1,rows:[{recordId:'001',canonicalRowId:'source:001',values:{id:'001',amount:'120000'},rawValues:{id:'001',amount:'120000'},identityStatus:'present',missingFields:[],provenance:{sourceId:'source',sheet:'CSV',bindingIds:['binding']}}],fields:[{id:'id',name:'编号',key:'id',type:'string',origin:'source'}],sums:{amount:'120000'},evidence:{complete:true,scannedRows:1,totalRows:1,duplicateRecordIds:[],missingIdentityRows:0,sources:[]}};
const service=value=>createHttpObjectQueryService({fetch:async()=>new Response(JSON.stringify(value),{headers:{'content-type':'application/json'}})});
test('query rejects incomplete or mismatched snapshots and malformed row DTOs before display',async()=>{
 for(const change of [{modelVersion:'2.0'},{complete:false},{page:2},{rows:[{values:{id:'fake'}}]},{evidence:{...result.evidence,totalRows:999}}])await assert.rejects(()=>service({...result,...change}).query(input));
 assert.deepEqual(await service(result).query(input),result);
});
test('query delayed body abort never returns old account evidence',async()=>{
 let released;const abort=new AbortController(),s=createHttpObjectQueryService({fetch:async()=>new Response(new ReadableStream({start(c){released=()=>{try{c.enqueue(new TextEncoder().encode(JSON.stringify(result)));c.close();}catch{}};}}),{headers:{'content-type':'application/json'}})});
 const work=s.query(input,abort.signal);abort.abort();released?.();await assert.rejects(work);
});
