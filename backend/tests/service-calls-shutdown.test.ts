import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ServiceCallLog} from '../src/observability/service-calls.ts';

test('service-call log shutdown is bounded when its database is unreachable',async()=>{
 const log=new ServiceCallLog({databaseUrl:'postgres://metaontoos:unreachable@127.0.0.1:1/postgres',workspaceId:'test-service-calls'});
 log.record({principalId:'owner',surface:'semantic',method:'POST',path:'/api/data/semantic/mapping/context',status:401,durationMs:1,operationId:null});
 const started=Date.now();
 await log.close();
 assert.ok(Date.now()-started<15000,'close must not wait forever for a pending insert');
});
