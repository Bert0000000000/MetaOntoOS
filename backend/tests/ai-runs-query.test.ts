import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runQueryLimit} from '../src/ai/repository.ts';
const invalid=(value:unknown)=>assert.throws(()=>runQueryLimit(value),(error:any)=>error.status===422&&error.code==='INVALID_RUN_QUERY');
test('run query limit accepts the HTTP query string and keeps the bounded integer contract',()=>{
 const nullPrototype=Object.assign(Object.create(null),{limit:'30'});
 for(const [input,expected] of [[{},30],[{limit:undefined},30],[{limit:1},1],[{limit:30},30],[{limit:50},50],[{limit:'1'},1],[{limit:'30'},30],[{limit:'50'},50],[nullPrototype,30]] as const)assert.equal(runQueryLimit(input),expected);
 for(const value of [0,'0','00','-1',1.5,'1.5','abc','30 ',' 30','9999',51,'51',3000,Number.MAX_SAFE_INTEGER])invalid({limit:value});
 for(const value of [null,[],['30'],{limit:{}},'30',30,true,{limit:'1',cursor:'x'}])invalid(value);
});
