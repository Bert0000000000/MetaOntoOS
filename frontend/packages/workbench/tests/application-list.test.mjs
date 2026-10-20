import test from 'node:test';import assert from 'node:assert/strict';
import {ApplicationListReader} from '../src/features/application/application-list.ts';
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
test('fresh receipt refresh fences a delayed previous page even if transport ignores abort',async()=>{
 let release,first=true;const reader=new ApplicationListReader({list:async(input,signal)=>input.after?new Promise(r=>release=()=>r({request:input,items:[{id:b,status:'pending'}],nextCursor:null})):({request:input,items:[{id:a,status:first?'pending':'succeeded'}],nextCursor:first?a:null})});
 await reader.refresh();const old=reader.more();first=false;await reader.refresh();release();await old;assert.deepEqual(reader.getSnapshot().value.items,[{id:a,status:'succeeded'}]);assert.equal(reader.getSnapshot().busy,false);reader.dispose();assert.equal(reader.getSnapshot().value,null);
});
