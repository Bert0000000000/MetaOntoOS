import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogOnlyObjectTypeId,catalogParticipantObjectTypeId,catalogRelationOwnerTypeId} from '../src/services/semantic-read-scope.ts';

const model=(modelId)=>({modelId,version:'1',digest:'a'.repeat(64)});
const role=(id,objectTypeIds)=>({id,objectTypeIds,min:1,max:1});

test('L-01 object scope is derived only from a catalog entry with one declared object type',()=>{
 assert.equal(catalogOnlyObjectTypeId({objectTypes:[{id:'device'}]}),'device');
 assert.equal(catalogOnlyObjectTypeId({objectTypes:[]}),undefined);
 assert.equal(catalogOnlyObjectTypeId({objectTypes:[{id:'device'},{id:'workshop'}]}),undefined,'several types in a library model are never guessed');
});

test('L-01 relation owner mirrors type models, prefers explicit from over role order, and preserves the legacy fallback',()=>{
 const typeModel={model:model('device'),objectTypes:[{id:'device'}],relationTypes:[{id:'supplies',from:'other',roles:[role('target',['workshop'])]}]};
 assert.equal(catalogRelationOwnerTypeId(typeModel,'supplies'),'device','a single-type model is owned by its modelId as the kernel does');
 const library={model:model('library'),objectTypes:[{id:'device'},{id:'workshop'},{id:'site'}],relationTypes:[{id:'located-in',from:'site',roles:[role('target',['workshop']),role('locator',['device'])]}]};
 assert.equal(catalogRelationOwnerTypeId(library,'located-in'),'site','the explicit source wins even when an association role is listed first');
 const legacy={...library,relationTypes:[{id:'located-in',roles:[role('locator',['device']),role('target',['workshop'])]}]};
 assert.equal(catalogRelationOwnerTypeId(legacy,'located-in'),'device','older catalogs fall back to the first role type');
 assert.equal(catalogRelationOwnerTypeId(library,'missing'),undefined);
});

test('L-01 participant scope is sent only when the relation role names exactly one object type',()=>{
 const entry={model:model('library'),objectTypes:[{id:'device'},{id:'workshop'},{id:'site'}],relationTypes:[
  {id:'located-in',roles:[role('locator',['device']),role('target',['workshop','site']),role('any',[])]},
 ]};
 assert.equal(catalogParticipantObjectTypeId(entry,'located-in','locator'),'device');
 assert.equal(catalogParticipantObjectTypeId(entry,'located-in','target'),undefined,'several allowed role types stay unscoped');
 assert.equal(catalogParticipantObjectTypeId(entry,'located-in','any'),undefined);
 assert.equal(catalogParticipantObjectTypeId(entry,'located-in','missing'),undefined);
 assert.equal(catalogParticipantObjectTypeId(entry,'missing','locator'),undefined);
});
