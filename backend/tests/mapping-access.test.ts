import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mappingAccess,mappingReadAccess} from '../src/ontology-kernel/source-import.ts';
import type {AuthorizationLease} from '../src/ontology-kernel/platform-authority.ts';

function lease(calls:string[],{denyWrite=false}={}):AuthorizationLease {
 return {
  principalId:'alice',workspaceId:'w',authorizationRevision:'7',
  assertUnexpired:()=>{},
  authorizer:async request=>{
   calls.push(request.action);
   if(denyWrite&&(request.action==='object:write'||request.action==='relation:write'))throw Object.assign(new Error('denied'),{code:'FORBIDDEN'});
   return {revision:'7'};
  },
 };
}

test('mapping read surfaces need model:read/object:read only',async()=>{
 const calls:string[]=[];
 await mappingReadAccess(lease(calls,{denyWrite:true}));
 assert.deepEqual(calls,['model:read','object:read']);
});

test('mapping write path still requires object:write and batch actor binding',async()=>{
 const calls:string[]=[];
 await mappingAccess(lease(calls));
 assert.ok(calls.includes('object:write'));
 calls.length=0;
 await assert.rejects(mappingAccess(lease(calls),{actorId:'bob',expected:[]}),{code:'FORBIDDEN'});
 assert.deepEqual(calls,[]);
});
