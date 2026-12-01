import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialSharedState} from '../src/shared/domain.ts';
import type {VerifiedIdentity} from '../src/identity/service.ts';
const modulePath='../src/ontology-kernel/platform-authority.ts';
const authority=await import(modulePath).catch(()=>({} as any));
const identity:VerifiedIdentity={id:'account',principalId:'alice',email:'alice@example.test',label:'Alice',createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+60000).toISOString(),sessionAgeMinutes:0,dshAdmin:false};
Object.defineProperty(identity,'sessionId',{value:'private-session',enumerable:false});
test('platform authority exists and preserves private session binding',()=>{
 assert.equal(typeof authority.copySessionEvidence,'function');
 assert.equal(authority.copySessionEvidence(identity).sessionId,'private-session');
});
test('published grants distinguish model write/publish and reject other workspace/principal',async()=>{
 assert.equal(typeof authority.platformAuthorizer,'function');
 const state=initialSharedState('alice');state.roles[0]!.effective!.grants=[{resourceId:'ontology',actions:['write'],effect:'allow',recordScope:'all',hiddenFields:[]}];
 const authorize=authority.platformAuthorizer(state,'w',identity,()=>{});
 await authorize({workspaceId:'w',principalId:'alice',action:'model:write'});
 for(const request of [{workspaceId:'w',principalId:'alice',action:'model:publish'},{workspaceId:'other',principalId:'alice',action:'model:write'},{workspaceId:'w',principalId:'bob',action:'model:write'}])await assert.rejects(authorize(request),{code:'FORBIDDEN'});
});
test('object-scoped grants authorize one object and deny the next without a centre-wide fallback',async()=>{
 assert.equal(typeof authority.platformAuthorizer,'function');
 const state=initialSharedState('alice');
 const grants=[{resourceId:'object:obj-a',actions:['read'] as ['read'],effect:'allow' as const,recordScope:'all' as const,hiddenFields:['secret']}];
 state.roles.push({id:'object-reader',name:'Object reader',status:'active',builtin:false,version:1,draft:{grants},effective:{grants}});
 state.members[0]!.roleIds=['object-reader'];
 const authorize=authority.platformAuthorizer(state,'w',identity,()=>{});
 await authorize({workspaceId:'w',principalId:'alice',action:'object:read',resourceId:'obj-a'});
 await assert.rejects(authorize({workspaceId:'w',principalId:'alice',action:'object:read',resourceId:'obj-b'}),{code:'FORBIDDEN'});
 await assert.rejects(authorize({workspaceId:'w',principalId:'alice',action:'object:read',resourceId:'obj-a',field:'secret'}),{code:'FORBIDDEN'});
});
test('own scopes fail closed; hidden fields and expired sessions cannot be read',async()=>{
 assert.equal(typeof authority.platformAuthorizer,'function');
 const state=initialSharedState('alice');state.roles[0]!.effective!.grants[0]!.recordScope='own';
 await assert.rejects(authority.platformAuthorizer(state,'w',identity,()=>{})({workspaceId:'w',principalId:'alice',action:'object:read'}),{code:'FORBIDDEN'});
 state.roles[0]!.effective!.grants[0]!.recordScope='all';state.roles[0]!.effective!.grants[0]!.hiddenFields=['secret'];
 const authorize=authority.platformAuthorizer(state,'w',identity,()=>{});
 await authorize({workspaceId:'w',principalId:'alice',action:'object:read',field:'name'});
 await assert.rejects(authorize({workspaceId:'w',principalId:'alice',action:'object:read',field:'secret'}),{code:'FORBIDDEN'});
 await assert.rejects(authority.platformAuthorizer(state,'w',identity,()=>{throw new Error('expired');})({workspaceId:'w',principalId:'alice',action:'object:read'}),/expired/);
});
test('data field masks do not block model reads while hidden object fields still fail closed',async()=>{
 const state=initialSharedState('alice');
 state.roles.push({id:'viewer',name:'Viewer',status:'active',builtin:false,version:1,
  draft:{grants:[]},effective:{grants:[
   {resourceId:'ontology',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]},
   {resourceId:'data',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:['property-poc-material-safety-stock','安全库存量']},
   {resourceId:'application',actions:['read'],effect:'allow',recordScope:'all',hiddenFields:[]},
  ]}});
 state.members[0]!.roleIds=['viewer'];
 const authorize=authority.platformAuthorizer(state,'w',identity,()=>{});
 await authorize({workspaceId:'w',principalId:'alice',action:'model:read'});
 await authorize({workspaceId:'w',principalId:'alice',action:'operation:read'});
 await authorize({workspaceId:'w',principalId:'alice',action:'object:read',field:'name'});
 await assert.rejects(authorize({workspaceId:'w',principalId:'alice',action:'object:read',field:'property-poc-material-safety-stock'}),{code:'FORBIDDEN'});
 await assert.rejects(authorize({workspaceId:'w',principalId:'alice',action:'object:read',field:'安全库存量'}),{code:'FORBIDDEN'});
});
test('lease start failure cannot invoke Graph; cleanup failure preserves committed and unknown results',async()=>{
 assert.equal(typeof authority.withAuthorizationLease,'function');
 let touched=false;
 await assert.rejects(authority.withAuthorizationLease(async()=>{throw new Error('lease failed');},async()=>{touched=true;}),/lease failed/);assert.equal(touched,false);
 for(const result of [{state:'committed',operationId:'op',receipt:{kind:'saveModel',entityId:'m',revision:1}},{state:'unknown',operationId:'op',reconciliationRequired:true}]){
  const actual=await authority.withAuthorizationLease(async(run:any)=>{await run({});throw new Error('cleanup');},async()=>result);
  assert.deepEqual(actual,result);
 }
 await assert.rejects(authority.withAuthorizationLease(async(run:any)=>{await run({});throw new Error('cleanup');},async()=>({items:[]})),/cleanup/);
});
test('missing session evidence is rejected before any PG or Graph access',async()=>{
 const authorityInstance=new authority.PlatformAuthority({databaseUrl:'postgres://fixture:fixture@127.0.0.1:1/no_database',workspaceId:'w',operatorId:'owner',auth:{}});
 let called=false;try{for(const evidence of [undefined,{...identity}])await assert.rejects(authorityInstance.withLease(evidence,async()=>{called=true;}),{status:401});assert.equal(called,false);}finally{await authorityInstance.close();}
});
