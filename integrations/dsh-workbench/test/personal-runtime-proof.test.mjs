import test from 'node:test';
import assert from 'node:assert/strict';
import {startModelFixture} from '../verification/personal-runtime/model-fixture.mjs';
import {overlappingOwnerRequests,terminalTurnFor,findUploadedImage} from '../verification/personal-runtime/assertions.mjs';

test('concurrency proof requires correlated distinct-owner prompt intervals, ignoring titles and same-owner overlap',()=>{
 const markers={a:'NATIVE_ACCEPTANCE:a',b:'NATIVE_ACCEPTANCE:b'};
 const request=(owner,marker,startedAt,endedAt)=>({owner,marker,startedAt,endedAt,stream:true,modelMatches:true});
 const sameOwner=[request('a',markers.a,1,5),request('a',null,2,6),request('b',markers.b,7,9)];
 assert.equal(overlappingOwnerRequests(sameOwner,markers),false);
 assert.equal(overlappingOwnerRequests([...sameOwner,request('b',null,3,4)],markers),false);
 assert.equal(overlappingOwnerRequests([request('a',markers.a,1,5),request('b',markers.b,4,8)],markers),true);
});
test('failure proof requires admitted request and its closed turn; unrelated, pending and canceled turns are distinguishable',()=>{
 const records=[{event:{type:'turn/start',seq:0,data:{turn:1}}},{event:{type:'turn/end',seq:1,data:{turn:1,reason:{kind:'error'}}}}];
 assert.equal(terminalTurnFor(records,'own-request'),null);
 records.push({event:{type:'agent/inbox/spliced',seq:2,data:{inserted:[{source:{kind:'user',rpcId:'own-request'}}]}}},{event:{type:'turn/start',seq:3,data:{turn:2}}});
 assert.equal(terminalTurnFor(records,'own-request'),null);
 records.push({event:{type:'turn/end',seq:4,data:{turn:2,reason:{kind:'error',error:{code:'AUTHENTICATION_FAILED'}}}}});
 assert.equal(terminalTurnFor(records,'own-request').reason.kind,'error');
 records.at(-1).event.data.reason={kind:'aborted'};assert.equal(terminalTurnFor(records,'own-request').reason.kind,'aborted');
});
test('model fixture differentiates two channels under the same owner and records correlated intervals without secrets',async()=>{
 const owners=[{id:'a',channels:[{route:'primary',key:'channel-secret-1',model:'model-1',answer:'ANSWER_ONE'},{route:'secondary',key:'channel-secret-2',model:'model-2',answer:'ANSWER_TWO'}]}];
 const fixture=await startModelFixture(owners);
 try{
  for(const channel of owners[0].channels){const response=await fetch(fixture.localURL+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+channel.key,'Content-Type':'application/json'},body:JSON.stringify({model:channel.model,stream:true,messages:[{role:'user',content:'NATIVE_ACCEPTANCE:'+channel.route+' actual prompt'}]})});assert.equal(response.status,200);const stream=await response.text(),answer=stream.split('\n').filter(line=>line.startsWith('data: {')).map(line=>JSON.parse(line.slice(6)).choices[0].delta.content??'').join('');assert.equal(answer,channel.answer);}
  assert.deepEqual(fixture.requests.map(r=>r.channel),['primary','secondary']);assert.deepEqual(fixture.requests.map(r=>r.model),['model-1','model-2']);
  assert.ok(fixture.requests.every(r=>r.endedAt>=r.startedAt&&r.marker?.startsWith('NATIVE_ACCEPTANCE:')));assert.equal(JSON.stringify(fixture.requests).includes('channel-secret'),false);
 }finally{await fixture.close();}
});

test('image handle text before the actual user marker remains correlated while title/history copies do not',async()=>{
 const owner={id:'a',key:'fixture-only-key',model:'fixture-model',answer:'ANSWER'},fixture=await startModelFixture([owner],{latencyMs:0});
 const marker='NATIVE_ACCEPTANCE:image-prompt';
 const call=async messages=>{const response=await fetch(fixture.localURL+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+owner.key,'Content-Type':'application/json'},body:JSON.stringify({model:owner.model,stream:true,messages})});assert.equal(response.status,200);await response.text();};
 try{
  const context={role:'user',content:'Current runtime context. This snapshot supersedes earlier runtime-context snapshots.\n\ncontrolled context'};
  const reminders=[context,{role:'user',content:'<system-reminder>controlled skill catalog</system-reminder>'},{role:'user',content:'Time sampled while processing this turn.'}];
  await call([{role:'user',content:[{type:'text',text:'Image handle for private-a.png'},{type:'image_url',image_url:{url:'data:image/png;base64,AA=='}},{type:'text',text:marker+' return the answer'}]},...reminders]);
  await call([{role:'user',content:marker},{role:'user',content:'Generate the session title from this JSON array: '+JSON.stringify([{role:'user',content:marker}])}]);
  await call([{role:'user',content:marker},{role:'assistant',content:'past answer'},{role:'user',content:'new unrelated message'},context]);
  assert.deepEqual(fixture.requests.map(request=>request.marker),[marker,null,null]);
 }finally{await fixture.close();}
});
test('persisted upload selection identifies the actual named image after official PNG to WebP transcoding',()=>{
 const upload={attachmentId:'real-upload-id',mediaType:'image/webp',name:'private-a.png',width:1,height:1,bytes:44};
 const page={records:[{event:{data:{content:[{type:'image',attachment:{attachmentId:'other-image',mediaType:'image/png',name:'another.png'}},{type:'image',attachment:upload}]}}}]};
 assert.equal(findUploadedImage(page,'private-a.png'),upload);
 assert.equal(findUploadedImage(page,'absent.png'),undefined);
});
