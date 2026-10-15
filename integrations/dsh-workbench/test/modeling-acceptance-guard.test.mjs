import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {assertModelingMutationScope as guard} from '../scripts/modeling-acceptance-guard.mjs';
test('explicit local mutation opt-in cannot target daily data or another service',()=>{
  const scoped={ci:false,optIn:true,workspaceId:'test-modeling-ui-'+randomUUID(),port:3114,origin:'http://127.0.0.1:3113'};
  assert.doesNotThrow(()=>guard(scoped));
  for(const override of [{workspaceId:'local-ontology'},{workspaceId:'test-modeling-ui-------------------------------------'},{port:3104},{origin:'http://127.0.0.1:3103'},{optIn:false}])assert.throws(()=>guard({...scoped,...override}),/Mutations require/);
  assert.doesNotThrow(()=>guard({...scoped,workspaceId:'local-ontology',port:3104,origin:'http://127.0.0.1:3103',readonly:true,optIn:false}));
  assert.doesNotThrow(()=>guard({...scoped,ci:true,workspaceId:'ci-fixture',optIn:false}));
});
