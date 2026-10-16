import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimePublicOrigin} from '../src/runtime-public-origin.mjs';
test('public HTTPS origin is canonical and explicit, while local origin stays the default',()=>{
 assert.equal(runtimePublicOrigin(undefined,'http://127.0.0.1:3103'),'http://127.0.0.1:3103');
 assert.equal(runtimePublicOrigin('https://platform.example.com','http://127.0.0.1:3103'),'https://platform.example.com');
 for(const value of ['http://public.example.com','https://user:pass@example.com','https://example.com/','https://example.com/path','https://example.com?q=x','https://example.com#x','https://EXAMPLE.com','https://example.com\n'])assert.throws(()=>runtimePublicOrigin(value,'http://127.0.0.1:3103'));
});
