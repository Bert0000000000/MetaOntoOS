import test from 'node:test';
import assert from 'node:assert/strict';
import * as runner from '../scripts/ai-migration.mjs';
const check=kinds=>`CHECK ((kind = ANY (ARRAY[${kinds.map(x=>`'${x}'::text`).join(', ')}])))`;
test('migration plan retains employee-capable checks and rejects inconsistent schema states',()=>{
 assert.equal(typeof runner.aiMigrationPlan,'function');
 const plan=runner.aiMigrationPlan;
 assert.deepEqual(plan([]),['0005_ai.sql','0006_ai_versions.sql','0007_ai_models.sql','0008_ai_model_calls.sql','0009_ai_employees.sql','0011_ai_runs.sql','0022_timestamps.sql']);
 const rows=kinds=>['resources','versions'].map(table=>({table,definition:check(kinds),validated:true}));
 assert.equal(plan(rows(['method','model','employee'])).includes('0007_ai_models.sql'),false);
 assert.equal(plan(rows(['method','model'])).includes('0007_ai_models.sql'),true);
 assert.throws(()=>plan([{table:'resources',definition:check(['method','model','employee']),validated:true},{table:'versions',definition:check(['method','model']),validated:true}]),/AI_SCHEMA_INCONSISTENT/);
 assert.throws(()=>plan(rows(['method','model','other'])),/AI_SCHEMA_INCONSISTENT/);
 assert.throws(()=>plan([{table:'versions',definition:check(['method','model','employee']),validated:true}]),/AI_SCHEMA_INCONSISTENT/);
 assert.throws(()=>plan(rows(['method','model','employee']).map(x=>({...x,validated:false}))),/AI_SCHEMA_INCONSISTENT/);
});
test('migration target keeps production PostgreSQL and admits only exact dedicated test names before connecting',()=>{
 const admin='postgres://postgres:fixture@127.0.0.1:56422/postgres',app='postgres://metaontoos_ontology_app:fixture@127.0.0.1:56422/postgres',name='metaontoos_personal_ai_0123456789';
 const path=(value,database)=>{const url=new URL(value);url.pathname='/'+database;return url.href;};
 const before={NODE_ENV:process.env.NODE_ENV,METAONTOOS_TEST_DATABASE_NAME:process.env.METAONTOOS_TEST_DATABASE_NAME};
 try{
  delete process.env.NODE_ENV;delete process.env.METAONTOOS_TEST_DATABASE_NAME;assert.equal(runner.aiMigrationTarget(admin,app),'postgres');assert.equal(runner.aiMigrationTarget(admin.replace('127.0.0.1','localhost'),app.replace('127.0.0.1','localhost')),'postgres');
  process.env.NODE_ENV='test';process.env.METAONTOOS_TEST_DATABASE_NAME=name;const ownAdmin=path(admin,name),ownApp=path(app,name);assert.equal(runner.aiMigrationTarget(ownAdmin,ownApp),name);
  for(const[a,b]of [[admin,app],[ownAdmin,app],[admin,ownApp],[path(admin,'metaontoos_personal_ai_abcdef1234'),ownApp],[ownAdmin+'?sslmode=disable',ownApp],[ownAdmin,ownApp+'#fragment'],[ownAdmin.replace('56422','5432'),ownApp],[ownAdmin.replace('127.0.0.1','192.0.2.1'),ownApp],[ownAdmin.replace('postgres:fixture','another:fixture'),ownApp]])assert.throws(()=>runner.aiMigrationTarget(a,b),/DB_TARGET_REJECTED/);
  for(const mode of [{NODE_ENV:'production',METAONTOOS_TEST_DATABASE_NAME:name},{NODE_ENV:'test',METAONTOOS_TEST_DATABASE_NAME:'invalid'},{NODE_ENV:'test'},{}]){for(const key of Object.keys(before)){if(mode[key]===undefined)delete process.env[key];else process.env[key]=mode[key];}assert.throws(()=>runner.aiMigrationTarget(ownAdmin,ownApp),/DB_TARGET_REJECTED/);assert.equal(runner.aiMigrationTarget(admin,app),'postgres');}
 }finally{for(const[key,value]of Object.entries(before)){if(value===undefined)delete process.env[key];else process.env[key]=value;}}
});
