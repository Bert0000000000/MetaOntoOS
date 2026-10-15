import test from 'node:test';
import assert from 'node:assert/strict';
import {inferenceSourceTask,bindInferenceSources} from '../src/recognition-sources.mjs';
const files=[{id:'uploaded-original',sha256:'a'.repeat(64),tables:[{sheet:'设备'}]},{id:'other-original',sha256:'b'.repeat(64),tables:[]}];
test('technical inference uses compact source handles while preserving selected coordinates and original inputs',()=>{
 const original={id:'task',files,selections:[{fileId:files[1].id,sheet:'明细',headerRow:2,rowStart:3,rowEnd:8}]},before=structuredClone(original),value=inferenceSourceTask(original);
 assert.deepEqual(value.files.map(f=>[f.id,f.sha256]),[['source-1','server-bound'],['source-2','server-bound']]);assert.equal(value.selections[0].fileId,'source-2');assert.equal(value.selections[0].headerRow,2);assert.deepEqual(original,before);
 assert.equal(JSON.stringify(value).includes(files[0].sha256),false);assert.equal(JSON.stringify(value).includes(files[0].id),false);
});
test('source binding restores only the authorized file version and never trusts model-supplied fingerprints',()=>{
 const result={candidates:[{id:'one',evidence:[{fileId:'source-2',sha256:'server-bound',quote:'编码',location:{kind:'table',sheet:'明细',rowStart:2,rowEnd:2,columnStart:1,columnEnd:1}}]}],questions:[]};
 const bound=bindInferenceSources(result,files);assert.equal(bound.candidates[0].evidence[0].fileId,files[1].id);assert.equal(bound.candidates[0].evidence[0].sha256,files[1].sha256);assert.deepEqual(bound.candidates[0].evidence[0].location,result.candidates[0].evidence[0].location);assert.equal(result.candidates[0].evidence[0].fileId,'source-2');
 for(const patch of [{fileId:'source-3'},{fileId:'source-01'},{fileId:'uploaded-original'},{sha256:'invented-hash'},{sha256:files[1].sha256}]){
  const invalid=structuredClone(result);Object.assign(invalid.candidates[0].evidence[0],patch);assert.throws(()=>bindInferenceSources(invalid,files),{code:'INFERENCE_SOURCE'});
 }
});
