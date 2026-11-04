import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import postgres from 'postgres';
import {DomainError} from '../src/ontology/domain.ts';
import {validatePostgresConfig,validatePostgresSelection,postgresFieldColumns} from '../src/data/postgres-domain.ts';
import {inspectPostgres,readPostgresPage} from '../src/data/postgres-transport.ts';

const code=(expected:string)=>(error:unknown)=>error instanceof DomainError&&error.code===expected;
const quote=(value:string)=>'"'+value.replaceAll('"','""')+'"';

test('real PostgreSQL discovery, least-privilege checks and bounded keyset reads',async t=>{
 if(process.env.METAONTOOS_ACCEPTANCE_MUTATIONS!=='true')throw new Error('Disposable database mutation opt-in required.');
 const adminConfig=JSON.parse(await readFile(process.env.METAONTOOS_DATA_TEST_ADMIN_CONFIG??new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
 const admin=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
 const suffix=randomBytes(6).toString('hex'),schema='r2a_transport_'+suffix,role='r2a_reader_'+suffix,password=randomBytes(18).toString('base64url');
 const policy={allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:56422,addresses:['127.0.0.1']}]};
 const config=validatePostgresConfig({host:'127.0.0.1',port:56422,database:'postgres',schema,user:role,auth:{kind:'password',credentialRef:'db-key'},tls:{mode:'disable'}});
 try{
  await admin.unsafe(`create schema ${quote(schema)}`);
  await admin.unsafe(`create table ${quote(schema)}.items(id integer primary key,name text not null,amount numeric(12,2),active boolean,note text)`);
  await admin.unsafe(`insert into ${quote(schema)}.items values (1,'A',0,true,null),(2,'B',10.5,false,'x'),(3,'C',20,true,'y'),(4,'D',30,false,null),(5,'E',40,true,'z')`);
  await admin.unsafe(`create role ${quote(role)} login password '${password}'`);
  await admin.unsafe(`grant connect on database ${quote('postgres')} to ${quote(role)}`);
  await admin.unsafe(`grant usage on schema ${quote(schema)} to ${quote(role)}`);
  await admin.unsafe(`grant select on ${quote(schema)}.items to ${quote(role)}`);

  await t.test('check discovers tables, columns, types and primary keys under a SELECT-only role',async()=>{
   const inspection=await inspectPostgres(config,policy,password,AbortSignal.timeout(10000));
   assert.equal(inspection.readOnly,true);assert.equal(inspection.canRead,true);assert.equal(inspection.serverVersion.startsWith('17.'),true);
   const table=inspection.tables.find(item=>item.name==='items');assert.ok(table);
   assert.deepEqual(table.primaryKey,['id']);
   assert.deepEqual(table.columns.map(column=>[column.name,column.udtName,column.nullable,column.comparable]),[
    ['id','int4',false,true],['name','text',false,true],['amount','numeric',true,true],['active','bool',true,true],['note','text',true,true],
   ]);
   assert.equal(JSON.stringify(inspection).includes(password),false);
  });

  const inspection=await inspectPostgres(config,policy,password,AbortSignal.timeout(10000)),table=inspection.tables.find(item=>item.name==='items')!;
  await t.test('bounded keyset pages preserve zero, null, false and exact numeric text',async()=>{
   const admitted=validatePostgresSelection({schema,table:'items',keyColumns:['id'],pageSize:2},inspection.tables),fields=[{name:'编号',path:'/id'},{name:'名称',path:'/name'},{name:'金额',path:'/amount'},{name:'启用',path:'/active'},{name:'备注',path:'/note'}];
   const columns=[...new Set([...postgresFieldColumns(fields,table),...admitted.selection.keyColumns])];
   let position={index:0,cursor:null as string|null};const pages=[];
   for(;;){const page=await readPostgresPage({config,policy,table:{schema,table:'items'},columns,keyColumns:['id'],pageSize:2,fields,position,secret:password,signal:AbortSignal.timeout(10000)});pages.push(page);if(page.done)break;position={index:position.index+1,cursor:page.nextCursor};}
   assert.deepEqual(pages.map(page=>page.records.length),[2,2,1]);
   assert.deepEqual(pages.flatMap(page=>page.records),[
    {id:1,name:'A',amount:'0.00',active:true,note:null},{id:2,name:'B',amount:'10.50',active:false,note:'x'},
    {id:3,name:'C',amount:'20.00',active:true,note:'y'},{id:4,name:'D',amount:'30.00',active:false,note:null},
    {id:5,name:'E',amount:'40.00',active:true,note:'z'},
   ]);
   assert.equal(pages.at(-1)!.done,true);assert.equal(pages.at(-1)!.nextCursor,null);
   assert.equal(JSON.stringify(pages).includes(password),false);
  });

  await t.test('unapproved target, wrong credential and unavailable privilege fail closed',async()=>{
   await assert.rejects(inspectPostgres({...config,port:56423},{allowedOrigins:[]},password,AbortSignal.timeout(5000)),code('DATA_POSTGRES_TARGET_NOT_APPROVED'));
   await assert.rejects(inspectPostgres(config,policy,'wrong-password',AbortSignal.timeout(5000)),code('DATA_POSTGRES_AUTH_REJECTED'));
   await admin.unsafe(`revoke select on ${quote(schema)}.items from ${quote(role)}`);
   await assert.rejects(inspectPostgres(config,policy,password,AbortSignal.timeout(5000)),code('DATA_POSTGRES_PERMISSION_DENIED'));
   await admin.unsafe(`grant select on ${quote(schema)}.items to ${quote(role)}`);
  });

  await t.test('a held exclusive lock is bounded by the connector lock timeout',async()=>{
   const holder=postgres(adminConfig.databaseUrl,{max:1,onnotice:()=>{}});
   try{
    await holder.begin(async tx=>{
     await tx.unsafe(`lock table ${quote(schema)}.items in access exclusive mode`);
     await assert.rejects(readPostgresPage({config,policy,table:{schema,table:'items'},columns:['id'],keyColumns:['id'],pageSize:2,fields:[{name:'编号',path:'/id'}],position:{index:0,cursor:null},secret:password,signal:AbortSignal.timeout(10000)}),code('DATA_POSTGRES_LOCK_TIMEOUT'));
    });
   }finally{await holder.end({timeout:1});}
  });

  await t.test('a single page above two MiB fails closed instead of being stored',async()=>{
   await admin.unsafe(`create table ${quote(schema)}.big(id integer primary key,payload text)`);
   await admin.unsafe(`insert into ${quote(schema)}.big values (1,repeat('x',${3*1024*1024}))`);
   await admin.unsafe(`grant select on ${quote(schema)}.big to ${quote(role)}`);
   await assert.rejects(readPostgresPage({config,policy,table:{schema,table:'big'},columns:['id','payload'],keyColumns:['id'],pageSize:1,fields:[{name:'编号',path:'/id'}],position:{index:0,cursor:null},secret:password,signal:AbortSignal.timeout(10000)}),code('DATA_POSTGRES_RESPONSE_TOO_LARGE'));
   await admin.unsafe(`drop table ${quote(schema)}.big`);
  });

  await t.test('callers cannot substitute SQL or select an undiscovered table',async()=>{
   await assert.rejects(Promise.resolve().then(()=>validatePostgresSelection({schema,table:'items; drop table x',keyColumns:['id']},inspection.tables)),code('INVALID_DATA_POSTGRES_SELECTION'));
   await assert.rejects(Promise.resolve().then(()=>validatePostgresSelection({schema,table:'items',keyColumns:['note']},inspection.tables)),code('INVALID_DATA_POSTGRES_SELECTION'));
   await assert.rejects(readPostgresPage({config,policy,table:{schema,table:'items'},columns:['id'],keyColumns:['id'],pageSize:501,fields:[{name:'编号',path:'/id'}],position:{index:0,cursor:null},secret:password,signal:AbortSignal.timeout(5000)}),code('INVALID_DATA_POSTGRES_POSITION'));
  });
 }finally{
  await admin.unsafe(`drop schema if exists ${quote(schema)} cascade`).catch(()=>{});
  await admin.unsafe(`drop role if exists ${quote(role)}`).catch(()=>{});
  await admin.end({timeout:1});
 }
});
