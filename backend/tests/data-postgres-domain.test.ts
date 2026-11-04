import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DomainError} from '../src/ontology/domain.ts';
import {validateDataNetworkPolicy} from '../src/data/http-network-config.ts';
import {resolvePostgresDestination} from '../src/data/postgres-transport.ts';
import {
  buildPostgresReadQuery,decodePostgresCursor,encodePostgresCursor,normalizePostgresRow,normalizePostgresValue,
  postgresFieldColumns,quotePostgresIdentifier,validatePostgresConfig,validatePostgresSelection,validatePostgresSelectionShape,validatePostgresSourceInput,
} from '../src/data/postgres-domain.ts';
import {validateDatasetInput} from '../src/data/http-domain.ts';
import type {DataPostgresTable} from '../../frontend/packages/workbench/src/contracts/data-integration.ts';

const code=(expected:string)=>(error:unknown)=>error instanceof DomainError&&error.code===expected;
const config=(change:Record<string,unknown>={})=>({host:'127.0.0.1',port:56422,database:'postgres',user:'reader',schema:'public',auth:{kind:'password',credentialRef:'db-key'},tls:{mode:'disable'},...change});
const table:DataPostgresTable={schema:'public',name:'items',primaryKey:['id'],columns:[
  {name:'id',dataType:'integer',udtName:'int4',nullable:false,ordinal:1,primaryKey:true,comparable:true},
  {name:'name',dataType:'text',udtName:'text',nullable:false,ordinal:2,primaryKey:false,comparable:true},
  {name:'payload',dataType:'jsonb',udtName:'jsonb',nullable:true,ordinal:3,primaryKey:false,comparable:false},
  {name:'a/b',dataType:'text',udtName:'text',nullable:true,ordinal:4,primaryKey:false,comparable:true},
]};

test('database config accepts only host/port/database and a credential reference',()=>{
  assert.deepEqual(validatePostgresConfig(config()),config());
  assert.deepEqual(validatePostgresConfig({...config(),schema:undefined}).schema,'public');
  for(const change of [
    {host:'postgres://user:pass@db.example/app'},{host:'db example'},{port:0},{port:65536},{database:''},{database:'x'.repeat(64)},
    {schema:'pg_catalog'},{schema:'information_schema'},{auth:{kind:'password'}},{auth:{kind:'password',credentialRef:'',password:'inline'}},
    {auth:{kind:'bearer',credentialRef:'x'}},{tls:{mode:'skip'}},{tls:{mode:'require',ca:[]}},{dsn:'postgres://db'},{password:'inline'},
  ])assert.throws(()=>validatePostgresConfig({...config(),...change}),code('INVALID_DATA_POSTGRES_CONFIG'),JSON.stringify(change));
  assert.throws(()=>validatePostgresConfig({...config(),host:'db.example',tls:{mode:'disable'}}),code('INVALID_DATA_POSTGRES_CONFIG'));
  assert.deepEqual(validatePostgresConfig({...config(),host:'db.example',tls:{mode:'verify-full'}}).tls,{mode:'verify-full'});
});

test('database source labels are server-assigned and a client cannot relabel another connector',()=>{
  const source=validatePostgresSourceInput({name:' PG 订单 ',description:'只读',status:'active',config:config(),requestId:'11111111-1111-4111-8111-111111111111'});
  assert.equal(source.name,'PG 订单');assert.deepEqual(source.connector,{type:'postgresql',version:1});
  assert.throws(()=>validatePostgresSourceInput({name:'x',description:'',status:'active',config:config(),connector:{type:'http-json',version:1}}),code('INVALID_DATA_POSTGRES_SOURCE_INPUT'));
  assert.throws(()=>validatePostgresSourceInput({name:'x',description:'',status:'active',config:config(),workspaceId:'other'}),code('INVALID_DATA_POSTGRES_SOURCE_INPUT'));
});

test('dataset selection is bounded and must match a discovered table and key',()=>{
  assert.deepEqual(validatePostgresSelectionShape({schema:'public',table:'items',keyColumns:['id']}),{schema:'public',table:'items',keyColumns:['id'],pageSize:200});
  assert.throws(()=>validatePostgresSelectionShape({schema:'public',table:'items',keyColumns:['id'],pageSize:501}),code('INVALID_DATA_POSTGRES_SELECTION'));
  assert.throws(()=>validatePostgresSelectionShape({schema:'public',table:'items',keyColumns:['id','id']}),code('INVALID_DATA_POSTGRES_SELECTION'));
  assert.throws(()=>validatePostgresSelectionShape({schema:'pg_catalog',table:'pg_class',keyColumns:['oid']}),code('INVALID_DATA_POSTGRES_SELECTION'));
  const admitted=validatePostgresSelection({schema:'public',table:'items',keyColumns:['id'],pageSize:2},[table]);
  assert.equal(admitted.table.name,'items');
  assert.throws(()=>validatePostgresSelection({schema:'public',table:'missing',keyColumns:['id']},[table]),code('INVALID_DATA_POSTGRES_SELECTION'));
  assert.throws(()=>validatePostgresSelection({schema:'public',table:'items',keyColumns:['payload']},[table]),code('INVALID_DATA_POSTGRES_SELECTION'));
  assert.throws(()=>validatePostgresSelection({schema:'public',table:'items',keyColumns:['name']},[table]),code('INVALID_DATA_POSTGRES_SELECTION'));
  assert.throws(()=>validatePostgresSelection({schema:'public',table:'no_pk',keyColumns:['id']},[{...table,name:'no_pk',primaryKey:[]}]),code('DATA_POSTGRES_KEY_REQUIRED'));
});

test('selected fields map one-to-one to discovered columns and reject nested or duplicate sources',()=>{
  assert.deepEqual(postgresFieldColumns([{name:'编号',path:'/id'},{name:'名称',path:'/name'}],table),['id','name']);
  assert.deepEqual(postgresFieldColumns([{name:'斜杠',path:'/a~1b'}],table),['a/b']);
  for(const fields of [[{name:'嵌套',path:'/a/b'}],[{name:'未知',path:'/nope'}],[{name:'编号',path:'/id'},{name:'别名',path:'/id'}],[{name:'根',path:''}]])assert.throws(()=>postgresFieldColumns(fields,table),code('INVALID_DATA_POSTGRES_FIELDS'));
});

test('query builder always emits one internal SELECT with quoted identifiers and parameterised values',()=>{
  assert.deepEqual(buildPostgresReadQuery({schema:'public',table:'items',columns:['id','name'],keyColumns:['id'],cursor:null,limit:3}),{text:'SELECT "id", "name" FROM "public"."items" ORDER BY "id" LIMIT $1::int',params:[3]});
  const cursor=encodePostgresCursor([2]);
  assert.deepEqual(buildPostgresReadQuery({schema:'public',table:'items',columns:['id'],keyColumns:['id'],cursor,limit:2}),{text:'SELECT "id" FROM "public"."items" WHERE "id" > $1 ORDER BY "id" LIMIT $2::int',params:[2,2]});
  const composite=buildPostgresReadQuery({schema:'public',table:'items',columns:['a','b'],keyColumns:['a','b'],cursor:encodePostgresCursor(['x',2]),limit:1});
  assert.equal(composite.text,'SELECT "a", "b" FROM "public"."items" WHERE ("a", "b") > ($1, $2) ORDER BY "a", "b" LIMIT $3::int');
  const injected=buildPostgresReadQuery({schema:'public',table:'x"; DROP TABLE y; --',columns:['id'],keyColumns:['id'],cursor:null,limit:1});
  assert.equal(injected.text,'SELECT "id" FROM "public"."x""; DROP TABLE y; --" ORDER BY "id" LIMIT $1::int');
  assert.ok(injected.text.startsWith('SELECT '));
  assert.throws(()=>buildPostgresReadQuery({schema:'public',table:'items',columns:[],keyColumns:['id'],cursor:null,limit:1}),code('DATA_POSTGRES_QUERY'));
});

test('identifiers are quoted safely and invalid identifiers never reach SQL',()=>{
  assert.equal(quotePostgresIdentifier('a"b'),'"a""b"');
  for(const value of ['','x'.repeat(64),'bad\u0000name','bad\nname'])assert.throws(()=>quotePostgresIdentifier(value),code('INVALID_DATA_POSTGRES_IDENTIFIER'));
});

test('cursors round-trip bounded scalar key values and reject malformed data',()=>{
  const cursor=encodePostgresCursor(['x',2,false]);assert.deepEqual(decodePostgresCursor(cursor,3),['x',2,false]);
  for(const value of ['', 'not*base64', Buffer.from(JSON.stringify([{x:1}])).toString('base64url'), Buffer.from(JSON.stringify([null])).toString('base64url')])assert.throws(()=>decodePostgresCursor(value,1),code('DATA_POSTGRES_CURSOR'));
  assert.throws(()=>decodePostgresCursor(cursor,2),code('DATA_POSTGRES_CURSOR'));
});

test('raw values are JSON-safe without losing zero, false or explicit null',()=>{
  assert.deepEqual(normalizePostgresValue({a:0,b:false,c:null,d:NaN,e:10n,f:new Date('2026-11-04T00:00:00.000Z'),g:new Uint8Array([1,2]),h:[null,-0]}),{a:0,b:false,c:null,d:'NaN',e:'10',f:'2026-11-04T00:00:00.000Z',g:'AQI=',h:[null,-0]});
  assert.deepEqual(normalizePostgresRow({id:1,note:null}),{id:1,note:null});
  assert.throws(()=>normalizePostgresRow([1]),code('DATA_POSTGRES_ROW'));
});

test('dataset validator accepts an optional database selection and rejects malformed shapes',()=>{
  const dataset={name:'订单',description:'',sourceId:'11111111-1111-4111-8111-111111111111',sourceRevision:0,mode:'copy',fields:[{name:'编号',path:'/id'}],status:'active'};
  assert.deepEqual(validateDatasetInput({...dataset,postgres:{schema:'public',table:'items',keyColumns:['id'],pageSize:100}}),{...dataset,postgres:{schema:'public',table:'items',keyColumns:['id'],pageSize:100}});
  assert.deepEqual(validateDatasetInput({...dataset,postgres:{schema:'public',table:'items',keyColumns:['id']}}).postgres,{schema:'public',table:'items',keyColumns:['id'],pageSize:200});
  for(const postgres of [{schema:'public',table:'items',keyColumns:[]},{schema:'public',table:'items',keyColumns:['id'],pageSize:0},{schema:'public',table:'items',keyColumns:['id'],query:'select 1'}])assert.throws(()=>validateDatasetInput({...dataset,postgres}),code('INVALID_DATA_DATASET_INPUT'));
});

test('network policy validates approved PostgreSQL targets and defaults to denial',async()=>{
  validateDataNetworkPolicy({allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:56422}]});
  for(const policy of [
    {allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:0}]},
    {allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:56422},{host:'127.0.0.1',port:56422}]},
    {allowedOrigins:[],allowedPostgresTargets:[{host:'http://127.0.0.1',port:56422}]},
    {allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:56422,addresses:['bad']}]},
    {allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:56422}],extra:true},
  ])assert.throws(()=>validateDataNetworkPolicy(policy as never),/Invalid trusted data network policy/);
  const parsed=validatePostgresConfig(config());
  await assert.rejects(resolvePostgresDestination(parsed,{allowedOrigins:[]}),code('DATA_POSTGRES_TARGET_NOT_APPROVED'));
  const approved=await resolvePostgresDestination(parsed,{allowedOrigins:[],allowedPostgresTargets:[{host:'127.0.0.1',port:56422,addresses:['127.0.0.1']}]});
  assert.deepEqual(approved,{address:'127.0.0.1',family:4});
  const resolver=async()=>[{address:'10.0.0.5',family:4}];
  const pinned=validatePostgresConfig({...config(),host:'db.internal',tls:{mode:'require'}});
  assert.deepEqual(await resolvePostgresDestination(pinned,{allowedOrigins:[],allowedPostgresTargets:[{host:'db.internal',port:56422,addresses:['10.0.0.5']}]},resolver),{address:'10.0.0.5',family:4});
  await assert.rejects(resolvePostgresDestination(pinned,{allowedOrigins:[],allowedPostgresTargets:[{host:'db.internal',port:56422,addresses:['10.0.0.6']}]},resolver),code('DATA_POSTGRES_TARGET_BLOCKED'));
});
