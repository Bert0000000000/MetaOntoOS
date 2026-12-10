import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import postgres from 'postgres';
import {drizzle} from 'drizzle-orm/postgres-js';
import {sql} from 'drizzle-orm';
import {PostgresPlatformStateReader} from '../src/ontology-kernel/platform-state-read.ts';
import {platformStateFingerprints,objectStateIdentityKey} from '../src/data/object-state.ts';

/**
 * Real PostgreSQL / RLS coverage for the Option A platform-state reader (P0-C overlay).
 *
 * The unit suite (`platform-state-read.test.ts`) uses a fake executor; this suite proves the same
 * contract as the restricted application role against the real `metaontoos_data.object_state`
 * table and its FORCE ROW LEVEL SECURITY policy:
 *  - the workspace GUC decides visibility; an unset GUC sees nothing (fail closed);
 *  - stale fingerprint / other-release rows never match the reader's WHERE clause;
 *  - a damaged platform value is skipped instead of surfaced;
 *  - numeric values stay exact decimal text, booleans stay booleans;
 *  - a masked identity field still matches, and hidden fields never leave the overlay.
 *
 * Runs inside `npm run test:db`. The app-role URL comes from backend/.local/runtime-config.json
 * (written by the CI bootstrap) or METAONTOOS_TEST_APP_DATABASE_URL for a demo worktree.
 */

const readJson=async(url:string|URL)=>{try{return JSON.parse(await readFile(url,'utf8'))}catch{return null}};
const admin=await readJson(new URL('../.local/migration-admin.json',import.meta.url));
const local=await readJson(new URL('../.local/runtime-config.json',import.meta.url));
const appUrl=process.env.METAONTOOS_TEST_APP_DATABASE_URL??local?.databaseUrl??'';

const properties=[
 {id:'code',type:'string',required:true,origin:'source'},
 {id:'safety',type:'number',required:false,origin:'platform'},
 {id:'grade',type:'string',required:false,origin:'platform'},
 {id:'blocked',type:'boolean',required:false,origin:'platform'},
] as never[];
const rule={id:'rule-qa-state',keys:['code']};
const fingerprints=platformStateFingerprints(rule,properties,[]);
const schema={objectId:'object-qa-state',releaseVersion:'1.0',semantics:[],...fingerprints};
const identityKey=(code:string)=>objectStateIdentityKey({values:{code},rawValues:{}},fingerprints.keys);
const skip=!admin?.databaseUrl?'缺少 backend/.local/migration-admin.json':!appUrl?'缺少 app 角色连接（runtime-config.json 或 METAONTOOS_TEST_APP_DATABASE_URL）':false;

test('platform state reader: real PG fingerprints, RLS and overlay',{skip:skip||undefined},async()=>{
 const adminSql=postgres(admin.databaseUrl,{max:3,onnotice:()=>{}});
 const appSql=postgres(appUrl,{max:2,onnotice:()=>{}});
 const ws=()=>`qa-state-${randomUUID()}`,ws1=ws(),ws2=ws(),executionId=randomUUID();
 const insertState=async(workspace:string,overrides:Record<string,unknown>={})=>{
  const row={key:identityKey('MAT-1001'),identityFp:fingerprints.identitySchemaFingerprint,platformFp:fingerprints.platformSchemaFingerprint,values:{safety:'520',grade:'A',blocked:true},revision:2,objectVersion:'1.0',...overrides};
  await adminSql`insert into metaontoos_data.object_state(workspace_id,object_id,identity_schema_fingerprint,business_identity_key,platform_schema_fingerprint,platform_values,revision,updated_by,execution_id,object_version)
   values(${workspace},${schema.objectId},${row.identityFp},${row.key},${row.platformFp},${adminSql.json(row.values)},${row.revision},${'qa-operator'},${executionId}::uuid,${row.objectVersion})`;
 };
 const readAsApp=async(workspace:string|undefined,identityKeys:string[])=>{
  const db=drizzle(appSql);
  return db.transaction(async tx=>{
   if(workspace!==undefined)await tx.execute(sql`select set_config('metaontoos.workspace_id',${workspace},true),set_config('metaontoos.operator_id',${'qa-operator'},true)`);
   return new PostgresPlatformStateReader().read(tx as never,{workspaceId:workspace??'',schema:schema as never,objectVersion:'1.0',identityKeys});
  });
 };
 try{
  for(const workspace of [ws1,ws2]){
   await adminSql`insert into metaontoos_shared.workspaces(id,operator_id,revision,state) values(${workspace},${'qa-operator'},0,'{}'::jsonb) on conflict (id) do nothing`;
   await adminSql`insert into metaontoos_ontology.workspaces(id,operator_id,revision,snapshot) values(${workspace},${'qa-operator'},0,'{}'::jsonb) on conflict (id) do nothing`;
  }

  const good=identityKey('MAT-1001'),other=identityKey('INV-0003'),damaged=identityKey('MAT-1002'),stale=identityKey('MAT-1003'),wrongRelease=identityKey('MAT-1004');
  await insertState(ws1,{key:good});
  await insertState(ws1,{key:other,values:{safety:'22',grade:'B',blocked:false},revision:3});
  await insertState(ws1,{key:damaged,values:{safety:'not-a-number',grade:'A'}});
  await insertState(ws1,{key:stale,identityFp:'0'.repeat(64)});
  await insertState(ws1,{key:wrongRelease,objectVersion:'1.1'});
  await insertState(ws2,{key:other,values:{safety:'999',grade:'C'}});

  await test('restricted role reads only the valid rows and skips damaged values',async()=>{
   const result=await readAsApp(ws1,[good,other,damaged,stale,wrongRelease]);
   assert.equal(result.rows.size,2,'only the two undamaged rows of the pinned release are visible');
   const row=result.rows.get(good)!;
   assert.deepEqual(row.platformValues,{safety:'520',grade:'A',blocked:true});
   assert.equal(row.revision,2);
   assert.deepEqual(result.rows.get(other)?.platformValues,{safety:'22',grade:'B',blocked:false});
   assert.equal(result.skipped,1,'the damaged decimal string is skipped, never surfaced');
  });

  await test('RLS scopes rows to the workspace GUC',async()=>{
   const foreign=await readAsApp(ws2,[good]);
   assert.equal(foreign.rows.size,0,'ws2 cannot see ws1 rows even with the same identity key');
   const own=await readAsApp(ws2,[other]);
   assert.equal(own.rows.get(other)?.platformValues.safety,'999');
  });

  await test('unset workspace GUC sees nothing (fail closed)',async()=>{
   const result=await readAsApp(undefined,[good,other,damaged,stale,wrongRelease]);
   assert.equal(result.rows.size,0);
  });

  await test('masked identity field still matches, hidden platform field never surfaces',async()=>{
   const result=await readAsApp(ws1,[good]);
   const row=result.rows.get(good)!;
   const reader=new PostgresPlatformStateReader();
   assert.deepEqual(reader.overlay(new Set(['safety']),row),{safety:'520'});
   assert.deepEqual(reader.overlay(new Set(),row),{});
   assert.deepEqual(reader.overlay(new Set(['grade','blocked']),row),{grade:'A',blocked:true});
  });
 }finally{
  await adminSql`delete from metaontoos_data.object_state where workspace_id in (${ws1},${ws2})`;
  await adminSql`delete from metaontoos_ontology.workspaces where id in (${ws1},${ws2})`;
  await adminSql`delete from metaontoos_shared.workspaces where id in (${ws1},${ws2})`;
  await adminSql.end({timeout:5});
  await appSql.end({timeout:5});
 }
});
