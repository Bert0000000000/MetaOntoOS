import test from 'node:test';
import assert from 'node:assert/strict';
import {changePropertyOrigin,assignmentBranch,amountBranch,executionBranch} from '../src/features/ontology/runtime-editor.ts';
test('changing origin clears hidden defaults and typed branches replace all inactive fields atomically',()=>{
 assert.deepEqual(changePropertyOrigin({origin:'platform',defaultRule:{kind:'literal',value:'0.1'},extension:{x:1}},'source'),{origin:'source',defaultRule:null,extension:{x:1}});
 assert.deepEqual(assignmentBranch({propertyId:'p',value:'old',parameter:'stale'},'parameter'),{propertyId:'p',parameter:''});
 assert.deepEqual(assignmentBranch({propertyId:'p',parameter:'old'},'literal'),{propertyId:'p',value:''});
 assert.deepEqual(amountBranch('nonmonetary','old'),{kind:'nonmonetary'});
 assert.equal(executionBranch(false),null);
 assert.deepEqual(executionBranch(true).assignments,[]);
});
