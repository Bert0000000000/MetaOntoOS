import test from 'node:test';
import assert from 'node:assert/strict';
import { modelDiff,formalReleases,assertNoNewDeprecatedReferences } from '../src/services/modeling-helpers.ts';
import { createOntologySeed } from '../src/services/ontology-service.ts';
test('version differences identify changed object fields while ignoring PostgreSQL JSONB key order',()=>{
  assert.deepEqual(modelDiff({objects:[{id:'o',name:'设备',description:'旧'}]},{objects:[{description:'旧',name:'设备',id:'o'}]}),[]);
  assert.deepEqual(modelDiff({objects:[{id:'o',name:'设备',description:'旧'}]},{objects:[{description:'新',name:'设备',id:'o'}]}),[{path:'objects[o].description',before:'旧',after:'新'}]);
});
test('import provenance disqualifies migrated browser history even if its original payload claimed formal authority',()=>{
  const model=createOntologySeed(),original={...model.releases[0],publication:'formal',simulated:false};
  model.releases=[{...original,publication:'imported',importProvenance:{kind:'browser-import',importedAt:'2026-10-15T00:00:00Z',originalRecord:original}}];
  assert.deepEqual(formalReleases(model),[]);
  model.releases[0].publication='formal';assert.deepEqual(formalReleases(model),[]);
});
test('shared deprecated reference guard preserves prior metric pins but rejects new consumers and version pins',()=>{
  const before=createOntologySeed(),id=before.semantics.items[0].id;before.semantics.items[0].deprecated=true;
  const next=structuredClone(before);next.semantics.items.push({id:'new-metric',versions:[],draft:{kind:'metric',settings:{inputConcepts:[{semanticId:id,version:'1.0'}]}}});
  assert.throws(()=>assertNoNewDeprecatedReferences(before,next),/停用/);
  before.semantics.items.push({id:'existing-metric',versions:[{version:'1',snapshot:{kind:'metric',settings:{inputConcepts:[{semanticId:id,version:'1.0'}]}}}]});
  const retained=structuredClone(before);retained.semantics.items.at(-1).draft={kind:'metric',settings:{inputConcepts:[{semanticId:id,version:'1.0'}]}};
  assert.doesNotThrow(()=>assertNoNewDeprecatedReferences(before,retained));
  retained.semantics.items.at(-1).draft.settings.inputConcepts[0].version='2.0';assert.throws(()=>assertNoNewDeprecatedReferences(before,retained),/停用/);
});
