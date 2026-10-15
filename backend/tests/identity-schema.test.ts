import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import postgres from 'postgres';

test('identity storage keeps accounts and sessions behind forced app-role RLS',async()=>{
  const config=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const admin=postgres(config.databaseUrl,{max:1,onnotice:()=>{}});
  try {
    const tables=await admin<{relname:string;relrowsecurity:boolean;relforcerowsecurity:boolean}[]>`select c.relname,c.relrowsecurity,c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='metaontoos_identity' and c.relname in ('accounts','sessions') order by c.relname`;
    assert.deepEqual(tables.map(row=>({name:row.relname,rls:row.relrowsecurity,forced:row.relforcerowsecurity})),[
      {name:'accounts',rls:true,forced:true},{name:'sessions',rls:true,forced:true}
    ]);
    const policies=await admin<{tablename:string;roles:string[]}[]>`select tablename,roles from pg_policies where schemaname='metaontoos_identity' order by tablename`;
    assert.deepEqual(policies.map(row=>({table:row.tablename,roles:row.roles})),[
      {table:'accounts',roles:['metaontoos_ontology_app']},{table:'sessions',roles:['metaontoos_ontology_app']}
    ]);
  } finally {await admin.end();}
});
