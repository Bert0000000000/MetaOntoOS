import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
const runner=await import('../migrate.mjs').catch(error=>{if(error.code==='ENOENT')return {};throw error;});

const digest=source=>createHash('sha256').update(source.replace(/\r\n/g,'\n')).digest('hex');
const source=name=>readFile(new URL('../../../backend/migrations/'+name,import.meta.url),'utf8');

function database(existing){
 const applied=[],recorded=[];
 const tx=async(strings,...values)=>{
  const query=strings.join('?');
  if(query.includes('pg_roles'))return [{rolsuper:false,rolcreatedb:false,rolcreaterole:false,rolinherit:false,rolreplication:false,rolbypassrls:false}];
  if(query.includes('select name,sha256'))return existing;
  if(query.includes('insert into metaontoos_deployment.migrations'))recorded.push(values);
  return [];
 };
 tx.unsafe=async sql=>applied.push(sql);
 return {tx,applied,recorded};
}

test('existing migrations remain unchanged while 0017 applies once with its exact file digest',async()=>{
 assert.equal(typeof runner.applyMigrations,'function','Importable migration runner required');
 const names=runner.files;
 const existing=await Promise.all(names.filter(name=>name!=='0017_data_mapping.sql').map(async name=>({name,sha256:digest(await source(name))})));
 const db=database(existing);
 await runner.applyMigrations(db.tx,{databaseUrl:'postgres://metaontoos_ontology_app:'+('a'.repeat(64))+'@127.0.0.1:56422/postgres'});
 assert.equal(db.applied.length,1);
 assert.equal(db.applied[0],await source('0017_data_mapping.sql'));
 assert.deepEqual(db.recorded,[['0017_data_mapping.sql',digest(await source('0017_data_mapping.sql'))]]);
 existing.push({name:db.recorded[0][0],sha256:db.recorded[0][1]});
 const rerun=database(existing);
 await runner.applyMigrations(rerun.tx,{});
 assert.deepEqual(rerun.applied,[]);
 assert.deepEqual(rerun.recorded,[]);
});

test('old checksum mismatch is refused without rebaselining',async()=>{
 assert.equal(typeof runner.applyMigrations,'function','Importable migration runner required');
 const db=database([{name:'0001_ontology.sql',sha256:'0'.repeat(64)}]);
 await assert.rejects(()=>runner.applyMigrations(db.tx,{}),/Applied migration checksum changed: 0001_ontology.sql/);
 assert.deepEqual(db.applied,[]);
 assert.deepEqual(db.recorded,[]);
});
