import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash,randomUUID} from 'node:crypto';
import {startRecognitionModelFixture} from '../verification/personal-recognition/model-fixture.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const tool={type:'function',function:{name:'ontology_recognition_load_skill',description:'Load the authoritative skill',parameters:{type:'object',properties:{},additionalProperties:false}}};
const skill={content:'Authoritative test skill',version:sha('Authoritative test skill')};
const owners=()=>['a','b'].map(id=>({id,channels:['primary','secondary'].map(channel=>({route:'recognition-'+channel,key:randomUUID(),model:'controlled-'+id+'-'+channel,answer:id==='a'?'\u007b"candidates":[],"questions":[]}':'{\n  "candidates": [],\n  "questions": []\n}'}))}));
const request=(channel,marker,messages,tools=[tool])=>({model:channel.model,stream:true,tools,messages:messages??[{role:'user',content:JSON.stringify({task:{id:marker},instructions:marker})}]});
const call=(fixture,channel,body,key=channel.key)=>fetch(fixture.localURL+'/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(body)});
const stream=async response=>{
 const wire=await response.text(),chunks=wire.split('\n').filter(line=>line.startsWith('data: {')).map(line=>JSON.parse(line.slice(6)));
 assert.match(wire,/data: \[DONE\]/);assert.ok(chunks.length>1,'Tool and text deltas must be streamed across multiple SSE events');
 const calls=new Map();let content='';
 for(const chunk of chunks){const delta=chunk.choices[0].delta;content+=delta.content??'';for(const value of delta.tool_calls??[]){const item=calls.get(value.index)??{id:'',type:'function',function:{name:'',arguments:''}};item.id+=value.id??'';item.function.name+=value.function?.name??'';item.function.arguments+=value.function?.arguments??'';calls.set(value.index,item);}}
 return {content,calls:[...calls.values()],finish:chunks.at(-1).choices[0].finish_reason};
};
const first=async(fixture,channel,marker)=>{
 const body=request(channel,marker),response=await call(fixture,channel,body);assert.equal(response.status,200);const result=await stream(response);
 assert.equal(result.finish,'tool_calls');assert.equal(result.content,'');assert.equal(result.calls.length,1);assert.equal(result.calls[0].function.name,'ontology_recognition_load_skill');assert.equal(result.calls[0].function.arguments,'{}');
 return {body,call:result.calls[0]};
};
const followup=(initial,result=skill)=>({...initial.body,messages:[...initial.body.messages,{role:'assistant',content:null,tool_calls:[initial.call]},{role:'tool',tool_call_id:initial.call.id,content:JSON.stringify(result)}]});

test('recognition fixture streams loader first, then independently verifiable empty JSON for each owner and channel',async()=>{
 const accounts=owners(),fixture=await startRecognitionModelFixture(accounts);
 try{
  for(const owner of accounts)for(const channel of owner.channels){const marker='PERSONAL_RECOGNITION:'+randomUUID(),initial=await first(fixture,channel,marker);const response=await call(fixture,channel,followup(initial));assert.equal(response.status,200);const result=await stream(response);assert.equal(result.finish,'stop');assert.equal(result.content,channel.answer);assert.deepEqual(JSON.parse(result.content),{candidates:[],questions:[]});
   const observed=fixture.requests.filter(entry=>entry.marker===marker);assert.deepEqual(observed.map(entry=>entry.stage),['load-skill','answer']);assert.ok(observed.every(entry=>entry.owner===owner.id&&entry.channel===channel.route&&entry.model===channel.model&&entry.keySha256===sha(channel.key)));assert.equal(observed[1].skillVersion,skill.version);assert.equal(observed[1].answerSha256,sha(channel.answer));
  }
  const evidence=JSON.stringify({requests:fixture.requests,rejected:fixture.rejected});for(const owner of accounts)for(const channel of owner.channels)assert.equal(evidence.includes(channel.key),false);
 }finally{await fixture.close();}
});

test('recognition fixture refuses absent or expanded tool scope and malformed tool results',async()=>{
 const accounts=owners(),channel=accounts[0].channels[0],fixture=await startRecognitionModelFixture(accounts);
 try{
  for(const tools of [[],[tool,{type:'function',function:{name:'shell',parameters:{}}}]])assert.equal((await call(fixture,channel,request(channel,'PERSONAL_RECOGNITION:'+randomUUID(),undefined,tools))).status,422);
  const initial=await first(fixture,channel,'PERSONAL_RECOGNITION:'+randomUUID());
  assert.equal((await call(fixture,channel,followup(initial,{content:skill.content,version:'0'.repeat(64)}))).status,422);
  const orphan=followup(initial);orphan.messages[2].tool_call_id='foreign-call';assert.equal((await call(fixture,channel,orphan)).status,422);
  assert.equal(fixture.requests.some(entry=>entry.stage==='answer'),false);
 }finally{await fixture.close();}
});

test('recognition fixture binds a loader exchange to the same owner, channel and model',async()=>{
 const accounts=owners(),a=accounts[0].channels[0],b=accounts[1].channels[0],fixture=await startRecognitionModelFixture(accounts);
 try{
  const initial=await first(fixture,a,'PERSONAL_RECOGNITION:'+randomUUID());
  assert.equal((await call(fixture,b,{...followup(initial),model:b.model})).status,422);
  assert.equal((await call(fixture,a,{...initial.body,model:b.model})).status,400);
  const response=await call(fixture,a,followup(initial));assert.equal(response.status,200);assert.equal((await stream(response)).content,a.answer);
 }finally{await fixture.close();}
});

test('recognition fixture rejects revoked and unknown keys without an answer or another owner request',async()=>{
 const accounts=owners(),a=accounts[0].channels[0],b=accounts[1].channels[0],fixture=await startRecognitionModelFixture(accounts);
 try{
  const initial=await first(fixture,a,'PERSONAL_RECOGNITION:'+randomUUID());fixture.revoke(a.key);
  assert.equal((await call(fixture,a,followup(initial))).status,401);assert.equal((await call(fixture,a,initial.body,randomUUID())).status,401);
  assert.equal(fixture.requests.some(entry=>entry.stage==='answer'),false);assert.equal(fixture.requests.some(entry=>entry.owner==='b'),false);
  const other=await first(fixture,b,'PERSONAL_RECOGNITION:'+randomUUID());assert.equal((await call(fixture,b,followup(other))).status,200);
  fixture.restore(a.key);assert.equal((await call(fixture,a,followup(initial))).status,200);
  assert.deepEqual(fixture.rejected.map(entry=>entry.status),[401,401]);
 }finally{await fixture.close();}
});

test('recognition fixture retains the task marker when the native harness appends another user message',async()=>{
 const accounts=owners(),channel=accounts[0].channels[0],fixture=await startRecognitionModelFixture(accounts);
 try{
  const marker='PERSONAL_RECOGNITION:'+randomUUID(),body=request(channel,marker);body.messages.push({role:'user',content:'Begin the current authorized task now.'});
  const response=await call(fixture,channel,body);assert.equal(response.status,200);const parsed=await stream(response),initial={body,call:parsed.calls[0]};
  const done=await call(fixture,channel,followup(initial));assert.equal(done.status,200);assert.equal((await stream(done)).content,channel.answer);assert.ok(fixture.requests.every(entry=>entry.marker===marker));
 }finally{await fixture.close();}
});

test('official tool-free session title traffic is recorded separately from technical recognition proof',async()=>{
 const accounts=owners(),channel=accounts[0].channels[0],fixture=await startRecognitionModelFixture(accounts);
 try{
  const marker='PERSONAL_RECOGNITION:'+randomUUID(),body=request(channel,marker,[{role:'system',content:'Create a concise title for an AI coding-assistant session from the supplied human messages.\nReturn only the title.'},{role:'user',content:'Generate the session title from this JSON array of human messages:\n'+JSON.stringify([marker])}],[]);
  const response=await call(fixture,channel,body);assert.equal(response.status,200);assert.equal((await stream(response)).content,'Controlled title a recognition-primary');assert.deepEqual(fixture.requests,[]);assert.equal(fixture.auxiliary.length,1);assert.equal(fixture.auxiliary[0].owner,'a');assert.equal(fixture.auxiliary[0].marker,marker);assert.equal(fixture.auxiliary[0].keySha256,sha(channel.key));
 }finally{await fixture.close();}
});
