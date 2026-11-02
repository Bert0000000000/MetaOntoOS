import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chunkDocument,KNOWLEDGE_CHUNK_CHARS} from '../src/knowledge/repository.ts';

test('paragraph chunking keeps exact offsets and splits long paragraphs deterministically',()=>{
  const content='第一段。\n\n第二段。';
  const chunks=chunkDocument(content);
  assert.equal(chunks.length,2);
  for(const chunk of chunks) assert.equal(content.slice(chunk.startOffset,chunk.endOffset),chunk.text);
  assert.equal(chunks[1]!.startOffset,chunks[0]!.endOffset+2);
  const long='x'.repeat(KNOWLEDGE_CHUNK_CHARS*2+50),split=chunkDocument(long);
  assert.deepEqual(split.map(chunk=>chunk.text.length),[KNOWLEDGE_CHUNK_CHARS,KNOWLEDGE_CHUNK_CHARS,50]);
  assert.deepEqual(split.map(chunk=>chunk.startOffset),[0,KNOWLEDGE_CHUNK_CHARS,KNOWLEDGE_CHUNK_CHARS*2]);
  assert.deepEqual(split.map(chunk=>chunk.ordinal),[0,1,2]);
  assert.throws(()=>chunkDocument('   \n\n  '),{code:'EMPTY_DOCUMENT'});
});
