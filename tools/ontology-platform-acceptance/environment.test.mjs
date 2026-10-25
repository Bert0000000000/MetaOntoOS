import test from 'node:test';
import assert from 'node:assert/strict';
import {guardEnvironment,verifyPostgresContainer,targetPsqlArgs,guardAuthOrigin,guardSchema} from './environment.mjs';
const name='metaontoos_personal_ai_0123456789';
const good=()=>({optIn:'1',databaseName:name,applicationUrl:`postgres://metaontoos_ontology_app:secret@127.0.0.1:56422/${name}`,adminUrl:`postgres://postgres:secret@127.0.0.1:56422/${name}`,ports:[56653,56654],existingDatabases:[],existingNamespaceCount:0});
test('accepts only explicitly selected fresh dedicated database',()=>assert.equal(guardEnvironment(good()).databaseName,name));
test('rejects production, malformed and occupied resources',()=>{
 for(const patch of [{optIn:undefined},{databaseName:'postgres'},{databaseName:'metaontoos_personal_ai_123'},{existingDatabases:[name]},{existingNamespaceCount:1},{ports:[3103,3104]},{ports:[56653,3104]}]) assert.throws(()=>guardEnvironment({...good(),...patch}));
});
test('rejects wrong database, role, host, port and URL decorations on either connection',()=>{
 for(const key of ['applicationUrl','adminUrl'])for(const mutate of [u=>u.replace(name,'postgres'),u=>u.replace('127.0.0.1','remote.example'),u=>u.replace('56422','5432'),u=>u.replace(/\/\/[^:]+:/,'//wrong:'),u=>u+'?sslmode=disable',u=>u+'#fragment'])assert.throws(()=>guardEnvironment({...good(),[key]:mutate(good()[key])}));
});
const container=()=>({Id:'verified-container',Name:'/supabase_db_metaontoos',Config:{Labels:{'com.supabase.cli.project':'metaontoos','com.docker.compose.project':'metaontoos','com.supabase.cli.workdir':'D:\\Hermes\\Runtime\\MetaOntoOS\\desktop'}},State:{Running:true},NetworkSettings:{Ports:{'5432/tcp':[{HostIp:'127.0.0.1',HostPort:'56422'}]}}});
test('requires running exact local Supabase container labels and binding',()=>{
 assert.equal(verifyPostgresContainer(container()).id,'verified-container');
 for(const mutate of [c=>c.Name='/wrong',c=>c.State.Running=false,c=>c.Config.Labels['com.supabase.cli.project']='wrong',c=>c.NetworkSettings.Ports['5432/tcp'][0].HostIp='0.0.0.0']){const c=container();mutate(c);assert.throws(()=>verifyPostgresContainer(c));}
});
test('all target psql commands include guarded new database and stop on error',()=>{
 const args=targetPsqlArgs(good());assert.equal(args[args.indexOf('-d')+1],name);assert.ok(args.includes('ON_ERROR_STOP=1'));assert.throws(()=>targetPsqlArgs({...good(),databaseName:'postgres'}));
});
test('actual GoTrue origin is exact verified local HTTPS endpoint',()=>{
 assert.equal(guardAuthOrigin('https://127.0.0.1:56421'),'https://127.0.0.1:56421');
 for(const url of ['https://cloud.example:56421','http://127.0.0.1:56421','https://127.0.0.1:443','https://user:pass@127.0.0.1:56421','https://127.0.0.1:56421/auth','https://127.0.0.1:56421?x=1','https://127.0.0.1:56421#x'])assert.throws(()=>guardAuthOrigin(url));
});
test('source and target app/admin URLs must use identical hostname',()=>assert.throws(()=>guardEnvironment({...good(),adminUrl:good().adminUrl.replace('127.0.0.1','localhost')})));
test('schema guard rejects empty dump, reconnect, cluster writes and COPY rows',()=>{
 assert.doesNotThrow(()=>guardSchema('CREATE SCHEMA metaontoos_ontology;\nCREATE TABLE metaontoos_ontology.objects(id text);'));
 for(const sql of ['', '\\connect postgres','CREATE ROLE evil;','ALTER ROLE postgres PASSWORD x;','ALTER SYSTEM SET x=y;','CREATE DATABASE wrong;','DROP DATABASE postgres;','COPY x FROM stdin;'])assert.throws(()=>guardSchema(sql));
});
