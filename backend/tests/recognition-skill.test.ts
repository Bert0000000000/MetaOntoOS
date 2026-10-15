import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseRecognitionFiles} from '../src/recognition/parser.ts';
import {validateRecognitionResult} from '../src/recognition/domain.ts';
import {emptyModel} from '../src/ontology/domain.ts';
import type {RecognitionTask} from '../../frontend/packages/workbench/src/contracts/recognition.ts';
test('the actually bundled skill candidate example passes real parser/evidence/model validation',async()=>{
 const content=await readFile(new URL('../../integrations/dsh-workbench/skills/ontology-recognition/SKILL.md',import.meta.url),'utf8');
 const parsed=await parseRecognitionFiles([{name:'equipment.csv',base64:Buffer.from('equipment_code,name\nEQ001,Pump').toString('base64')}]);
 const file=parsed.files[0]!;assert.equal(file.status,'parsed');const json=content.match(/```json\r?\n([^]*?)\r?\n```/)?.[1];assert.ok(json);
 const input=JSON.parse(json.replaceAll('FILE_ID',file.id).replaceAll('FILE_SHA256',file.sha256));input.execution={provider:'example-only',model:'example-only',runId:'example-only'};
 assert.equal(validateRecognitionResult({files:parsed.files} as RecognitionTask,input,emptyModel()).candidates.length,1);
 input.candidates[0].definition.properties[0].origin='document';assert.throws(()=>validateRecognitionResult({files:parsed.files} as RecognitionTask,input,emptyModel()));
});
