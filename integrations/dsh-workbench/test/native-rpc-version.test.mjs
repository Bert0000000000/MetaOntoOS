import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {MODEL_CATALOG_RPC,modelCatalogRpcFor,pinnedDshVersion} from '../verification/personal-runtime/native-rpc.mjs';

const root=new URL('../',import.meta.url);
const source=path=>readFileSync(new URL(path,root),'utf8');

test('native model catalog RPC follows the pinned official DSH protocol',()=>{
 assert.equal(pinnedDshVersion,'0.3.0-rc.4');
 assert.equal(MODEL_CATALOG_RPC,'models/catalog');
 assert.equal(modelCatalogRpcFor('0.3.0-rc.4'),'models/catalog');
 assert.equal(modelCatalogRpcFor('0.4.0'),'models/catalog');
 assert.equal(modelCatalogRpcFor('1.0.0'),'models/catalog');
 assert.equal(modelCatalogRpcFor('0.2.3-alpha.2'),'session/modelCatalog');
 assert.throws(()=>modelCatalogRpcFor(''),/Invalid DSH version/);
 assert.throws(()=>modelCatalogRpcFor(null),/must be a string/);
});

test('rc.4 owner catalog acceptance uses the migrated RPC for requests and response observation',()=>{
 for(const path of [
  '../../backend/scripts/verify-personal-runtime.ts',
  '../../backend/scripts/verify-dsh-administrator.ts',
  'verification/ai-service/employees/native-catalog.mjs',
 ]){
  const text=source(path);
  assert.ok(text.includes('MODEL_CATALOG_RPC'),path+' must import the runtime-matched RPC');
  assert.equal(text.includes("'session/modelCatalog'"),false,path+' must not call the removed session RPC');
  assert.equal(text.includes('/api/session/modelCatalog'),false,path+' must not observe the removed session route');
 }
});
