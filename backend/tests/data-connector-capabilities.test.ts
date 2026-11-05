import {test} from 'node:test';
import assert from 'node:assert/strict';
import {connectorCapability,connectorCatalog,connectorRef,sourceCapability,sourceConnectorType} from '../src/data/connector-capabilities.ts';

const operations=['spec','check','discover','read','incremental','delete','upsert','write'] as const;

test('every connector declares all operations explicitly and undeclared write semantics stay false',()=>{
  const catalog=connectorCatalog();
  assert.deepEqual(catalog.items.map(item=>item.type),['file','http-json','postgresql']);
  for(const item of catalog.items){
    assert.equal(item.version,1);
    for(const operation of operations)assert.equal(typeof item.operations[operation],'boolean',item.type+':'+operation);
  }
  const http=catalog.items.find(item=>item.type==='http-json')!,postgres=catalog.items.find(item=>item.type==='postgresql')!,file=catalog.items.find(item=>item.type==='file')!;
  assert.deepEqual({...http.operations},{spec:true,check:true,discover:true,read:true,incremental:false,delete:false,upsert:false,write:false});
  assert.deepEqual({...postgres.operations},{spec:true,check:true,discover:true,read:true,incremental:true,delete:false,upsert:false,write:false});
  assert.equal(file.operations.check,false);assert.equal(file.operations.read,true);assert.equal(file.operations.write,false);
  assert.equal(http.pagination,'configurable');assert.equal(postgres.pagination,'keyset');assert.equal(file.pagination,'none');
  // Incremental is explicitly watermark-only and never claims source delete detection.
  assert.equal(postgres.incrementalMode,'watermark');assert.equal(postgres.deleteDetection,'none');
  assert.equal(http.incrementalMode,undefined);assert.equal(http.deleteDetection,undefined);
  assert.equal(postgres.limits.pageSizeMax,500);assert.equal(postgres.limits.maxRows,2000);
});

test('capability copies are detached so a caller cannot change the declaration',()=>{
  const first=connectorCapability('postgresql');first.operations.write=true;first.limits.maxRows=999999;
  const second=connectorCapability('postgresql');
  assert.equal(second.operations.write,false);assert.equal(second.limits.maxRows,2000);
  assert.equal(Object.isFrozen(second),false);
});

test('legacy sources are HTTP JSON and persisted declarations are authoritative',()=>{
  assert.equal(sourceConnectorType({name:'legacy',config:{}}),'http-json');
  assert.deepEqual(connectorRef({name:'legacy',config:{}}),{type:'http-json',version:1});
  assert.equal(sourceConnectorType({connector:{type:'postgresql',version:1}}),'postgresql');
  const persisted={type:'http-json',version:1,operations:{spec:true,check:true,discover:true,read:true,incremental:false,delete:false,upsert:false,write:false},pagination:'configurable',limits:{maxRows:10}};
  assert.deepEqual(sourceCapability({connector:{type:'http-json',version:1},capabilities:persisted}),persisted);
  // A malformed persisted declaration never widens support; it falls back to the registry.
  assert.equal(sourceCapability({connector:{type:'postgresql',version:1},capabilities:{type:'postgresql',operations:null}}).operations.write,false);
});
