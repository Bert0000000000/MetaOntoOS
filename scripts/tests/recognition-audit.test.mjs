import {test} from 'node:test';
import assert from 'node:assert/strict';
import {projectRecognitionAudit} from '../../backend/scripts/fixtures/recognition-audit.mjs';

test('native recognition audit correlates actual tool results without exposing prompts, headers or unrelated output',()=>{
  const secret='private-test-value';
  const events=[
    {seq:0,type:'request/header',data:{headers:{Authorization:secret},tools:[{name:'ontology_recognition_never_called'}]}},
    {seq:1,type:'user/message',data:{content:[{type:'text',text:secret},{type:'file',attachment:{attachmentId:'attached-file',name:'equipment.csv',bytes:15}}]}},
    {seq:2,type:'assistant/message',data:{message:{source:{provider:'actual-provider',model:'actual-model'},content:[{type:'text',text:secret},{type:'tool-call',id:'call-1',name:'ontology_recognition_create_task',arguments:JSON.stringify({attachmentIds:['attached-file'],unknown:secret})}]}}},
    {seq:3,type:'tool/result',data:{message:{toolCallId:'call-1',isError:false,content:[{type:'text',text:JSON.stringify({task:{id:'task-1',status:'parsed'},sources:[{nativeSessionId:'session-1',eventSeq:1,attachmentId:'attached-file',platformFileId:'platform-file',sha256:'a'.repeat(64)}],secret})}]}}},
    {seq:4,type:'turn/end',data:{turn:1,reason:{kind:'completed'}}}
  ];
  const result=projectRecognitionAudit(events);
  assert.deepEqual(result.calls.map(call=>[call.name,call.isError,call.taskId]),[['ontology_recognition_create_task',false,'task-1']]);
  assert.equal(result.calls[0].sources[0].platformFileId,'platform-file');assert.equal(result.attachments[0].attachmentId,'attached-file');
  assert.deepEqual(result.models,[{provider:'actual-provider',model:'actual-model'}]);assert.equal(result.endReason,'completed');
  assert.equal(JSON.stringify(result).includes(secret),false);assert.equal(JSON.stringify(result).includes('never_called'),false);
});
