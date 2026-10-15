import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assertRecognitionAcceptanceScope,assertRecognitionDatabaseTarget} from '../recognition-acceptance-scope.mjs';

test('recognition acceptance requires an opted-in UUID scope and its owned ports even in CI',()=>{
  const valid={optIn:true,workspaceId:'test-recognition-ui-12345678-1234-4567-9876-123456789abc',apiPort:3134,origin:'http://127.0.0.1:3133'};
  assert.doesNotThrow(()=>assertRecognitionAcceptanceScope(valid));
  for(const override of [{optIn:false},{workspaceId:'local-ontology'},{workspaceId:'test-recognition-ui-invalid'},{apiPort:3104},{origin:'http://127.0.0.1:3103'}])assert.throws(()=>assertRecognitionAcceptanceScope({...valid,...override}));
});

test('acceptance checks application and cleanup database targets before starting mutation services',()=>{
  const valid={applicationUrl:'postgres://metaontoos_ontology_app:test@127.0.0.1:56422/postgres',adminUrl:'postgres://postgres:test@127.0.0.1:56422/postgres'};
  assert.doesNotThrow(()=>assertRecognitionDatabaseTarget(valid));
  for(const override of [{adminUrl:'postgres://postgres:test@remote.example:56422/postgres'},{adminUrl:'postgres://postgres:test@localhost:56422/postgres'},{adminUrl:'postgres://postgres:test@127.0.0.1:5432/postgres'},{adminUrl:'postgres://postgres:test@127.0.0.1:56422/other'},{applicationUrl:'postgres://postgres:test@127.0.0.1:56422/postgres'}])assert.throws(()=>assertRecognitionDatabaseTarget({...valid,...override}));
});
