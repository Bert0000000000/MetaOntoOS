import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recognitionBrowserFixture} from '../scripts/recognition-fixture.ts';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import {emptyModel} from '../src/ontology/domain.ts';
import {validateRecognitionResult,adoptRecognitionCandidates} from '../src/recognition/domain.ts';
import type {RecognitionTask} from '../../frontend/packages/workbench/src/contracts/recognition.ts';
import type {OntologySnapshot} from '../../frontend/packages/workbench/src/contracts/ontology.ts';

async function task(name='device.csv'):Promise<RecognitionTask>{
  const {files}=await parseRecognitionFiles([{name,base64:Buffer.from('设备编码,位置\nP-1,A区').toString('base64')}]);
  return {id:'recognition-test-123456789012',revision:0,entry:'upload',createdAt:'2026-10-15',updatedAt:'2026-10-15',status:'parsed',files,selections:[],runs:[],candidates:[],questions:[],targetModelRevision:0};
}
test('isolated UI fixture passes actual evidence/model validation and enforces dependent relation selection',async()=>{
  const parsed=await task(),model=emptyModel(),result=await recognitionBrowserFixture(parsed,{schemaVersion:1,updatedAt:'2026-10-15',model,revision:0,source:'database'},new AbortController().signal);
  validateRecognitionResult(parsed,result,model);parsed.candidates=result.candidates;parsed.status='ready';
  const input={requestId:'fixture-review',revision:0,modelRevision:0,selections:result.candidates.map(candidate=>({candidateId:candidate.id}))};
  const adopted=adoptRecognitionCandidates(parsed,input,model).model;
  assert.equal(adopted.working.objects.length,2);assert.equal(adopted.working.relations.length,1);assert.equal(adopted.semantics.items.length,1);
  assert.throws(()=>adoptRecognitionCandidates(parsed,{...input,selections:[{candidateId:'candidate-relation'}]},model));
});
test('isolated failure and cancellation fixtures settle without returning candidates',async()=>{
  const snapshot:OntologySnapshot={schemaVersion:1,updatedAt:'2026-10-15',model:emptyModel(),revision:0,source:'database'};
  await assert.rejects(recognitionBrowserFixture(await task('inference-failure.csv'),snapshot,new AbortController().signal),/Isolated acceptance/);
  const controller=new AbortController();controller.abort();
  await assert.rejects(recognitionBrowserFixture(await task('inference-cancel.csv'),snapshot,controller.signal),{name:'AbortError'});
});
