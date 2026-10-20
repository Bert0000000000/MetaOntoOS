import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertAiAcceptanceScope,assertAiDatabaseTarget} from '../ai-acceptance-scope.mjs';

const scope={optIn:true,workspaceId:'test-ai-ui-00000000-0000-4000-8000-000000000001',apiPort:3144,origin:'http://127.0.0.1:3143'};
const target={applicationUrl:'postgres://metaontoos_ontology_app:private@127.0.0.1:56422/postgres',adminUrl:'postgres://postgres:private@127.0.0.1:56422/postgres'};
function withDatabaseMode(mode,run){const names=['NODE_ENV','METAONTOOS_TEST_DATABASE_NAME'],before=names.map(k=>process.env[k]);try{for(const name of names){if(mode[name]===undefined)delete process.env[name];else process.env[name]=mode[name];}run();}finally{for(let i=0;i<names.length;i++){if(before[i]===undefined)delete process.env[names[i]];else process.env[names[i]]=before[i];}}}
const ownedName='metaontoos_personal_ai_0123456789',owned=Object.fromEntries(Object.entries(target).map(([k,v])=>{const url=new URL(v);url.pathname='/'+ownedName;return [k,url.href];}));

test('AI acceptance requires explicit opt-in and a disposable UUID workspace',()=>{
  assert.doesNotThrow(()=>assertAiAcceptanceScope(scope));
  for(const patch of [{optIn:false},{workspaceId:'local-ontology'},{workspaceId:'test-ai-ui-'},{workspaceId:'test-ai-ui-00000000-0000-4000-8000-000000000001-extra'}]){
    assert.throws(()=>assertAiAcceptanceScope({...scope,...patch}));
  }
});

test('AI acceptance never binds the ordinary services or a non-loopback browser origin',()=>{
  for(const patch of [{apiPort:3104},{apiPort:3143},{origin:'http://127.0.0.1:3103'},{origin:'http://localhost:3143'},{origin:'https://127.0.0.1:3143'},{origin:'http://127.0.0.1:3143/path'},{origin:'http://127.0.0.1:3143?key=private'},{origin:'http://private@127.0.0.1:3143'},{apiPort:NaN},{apiPort:70000}]){
    assert.throws(()=>assertAiAcceptanceScope({...scope,...patch}));
  }
});

test('AI cleanup requires the verified database, restricted app role and matching local admin target',()=>{
 withDatabaseMode({},()=>{
  assert.doesNotThrow(()=>assertAiDatabaseTarget(target));
  for(const patch of [{applicationUrl:target.applicationUrl.replace('metaontoos_ontology_app','postgres')},{applicationUrl:target.applicationUrl.replace('56422','5432')},{adminUrl:target.adminUrl.replace('127.0.0.1','192.0.2.1')},{adminUrl:target.adminUrl.replace('/postgres','/another')},{adminUrl:target.adminUrl.replace('postgres:private','another:private')}]){
    assert.throws(()=>assertAiDatabaseTarget({...target,...patch}));
  }
 });
});
test('dedicated acceptance mode admits only the exact database for both restricted and admin connections',()=>{
 withDatabaseMode({NODE_ENV:'test',METAONTOOS_TEST_DATABASE_NAME:ownedName},()=>{
  assert.doesNotThrow(()=>assertAiDatabaseTarget(owned));
  for(const patch of [target,{applicationUrl:target.applicationUrl},{adminUrl:target.adminUrl},{adminUrl:owned.adminUrl.replace(ownedName,'metaontoos_personal_ai_abcdef1234')},{applicationUrl:owned.applicationUrl.replace('56422','5432')},{applicationUrl:owned.applicationUrl.replace('metaontoos_ontology_app','postgres')},{adminUrl:owned.adminUrl.replace('127.0.0.1','192.0.2.1')},{adminUrl:owned.adminUrl.replace('postgres:private','another:private')},{adminUrl:owned.adminUrl+'?sslmode=disable'},{applicationUrl:owned.applicationUrl+'#fragment'}])assert.throws(()=>assertAiDatabaseTarget({...owned,...patch}));
 });
 for(const mode of [{NODE_ENV:'test'},{NODE_ENV:'test',METAONTOOS_TEST_DATABASE_NAME:'metaontoos_personal_ai_not-a-nonce'},{NODE_ENV:'production',METAONTOOS_TEST_DATABASE_NAME:ownedName},{METAONTOOS_TEST_DATABASE_NAME:ownedName}])withDatabaseMode(mode,()=>{assert.throws(()=>assertAiDatabaseTarget(owned));assert.doesNotThrow(()=>assertAiDatabaseTarget(target));});
});
