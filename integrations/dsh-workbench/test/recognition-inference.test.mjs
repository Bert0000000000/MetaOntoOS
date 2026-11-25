import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createDshInference,createInferenceHandler,hash} from '../src/recognition-inference.mjs';
async function fixture(t,{flushed=true,corrupt=false,delay=0,candidates=[],onPrompt=()=>{}}={}){
 const receiptRoot=await mkdtemp(join(tmpdir(),'recognition-inference-'));t.after(()=>rm(receiptRoot,{recursive:true,force:true}));let disposed=false,cancelled=false,drained=false,loader,finish;const skill={content:'test instructions',version:hash('test instructions')};
 const events=[{type:'turn/start',data:{turn:1}},{type:'assistant/message',data:{turn:1,message:{source:{provider:'actual',model:'actual'},content:[{type:'text',text:JSON.stringify({candidates,questions:[]})}]}}},{type:'turn/end',data:{turn:1,reason:{kind:'completed'}}}];
 const agent={id:'owned-agent',session:{},followup(message){onPrompt(JSON.parse(message.content[0].text));const idle=new Promise(resolve=>{finish=resolve;});this.whenIdle=()=>idle;void(async()=>{await loader.execute({}, {agent,signal:new AbortController().signal});if(delay)setTimeout(()=>{drained=true;finish();},delay);else{drained=true;finish();}})();},whenIdle:async()=>{},cancel(){cancelled=true;drained=true;finish?.();}};
 const ctx={skills:{get:async()=>({content:skill.content})},sessionQuery:{readSession:async()=>({events})},sessions:{flush:async()=>flushed},sessionPersistence:{open:async()=>({read:async()=>({events:corrupt?[]:events}),close:async()=>{}})},agentDefaultModel:{currentSelection:()=>({provider:'configured',model:'configured'})},agents:{async create(options){assert.equal(options.agentOptions.maxTokens,65536,'complete multi-sheet results need room for reasoning and candidate JSON');const files=await readdir(receiptRoot);assert.equal(files.length,1,'durable request receipt exists before Agent/provider creation');assert.equal(JSON.parse(await readFile(join(receiptRoot,files[0]),'utf8')).input.task.id,'task');await options.setup({tools:{presentAs(){},schemas:()=>[],register:tool=>loader=tool,guard(){}},systemPrompt:{section(){}}},agent);return {agent,async dispose(){assert.equal(drained,true);disposed=true;}};}},get(name){return this[name];}};
 return {ctx,skill,receiptRoot,disposed:()=>disposed,cancelled:()=>cancelled,infer:await createDshInference(ctx,{receiptRoot,skill,createUserMessage:value=>value})};
}
const input={task:{id:'task',files:[],selections:[]},snapshot:{revision:0}};
test('inference requires durable completion and exact readback, disposes the owned Agent',async t=>{
 const f=await fixture(t);assert.equal((await f.infer(input,new AbortController().signal)).execution.provider,'actual');assert.equal(f.disposed(),true);
 for(const options of [{flushed:false},{corrupt:true}]){const bad=await fixture(t,options);await assert.rejects(bad.infer(input,new AbortController().signal));assert.equal(bad.disposed(),true);}
 const missing=await createDshInference({get:()=>undefined},{skill:f.skill,receiptRoot:f.receiptRoot});await assert.rejects(missing(input,new AbortController().signal),{code:'INFERENCE_UNAVAILABLE'});
});
test('cancellation cancels, drains and disposes rather than abandoning a live Agent',async t=>{
 const f=await fixture(t,{delay:100});const cancel=new AbortController();const work=f.infer(input,cancel.signal);setTimeout(()=>cancel.abort(),20);await assert.rejects(work);assert.equal(f.cancelled(),true);assert.equal(f.disposed(),true);
});

test('actual inference transport binds compact source handles before returning candidates',async t=>{
 let prompt;const evidence={fileId:'source-1',sha256:'server-bound',quote:'编码',location:{kind:'table',sheet:'CSV',rowStart:1,rowEnd:1,columnStart:1,columnEnd:1}};
 const f=await fixture(t,{candidates:[{id:'candidate',evidence:[evidence]}],onPrompt:value=>prompt=value});
 const file={id:'owned-original',sha256:'a'.repeat(64),tables:[]};const value=await f.infer({...input,task:{...input.task,files:[file]}},new AbortController().signal);
 assert.equal(prompt.task.files[0].id,'source-1');assert.equal(prompt.task.files[0].sha256,'server-bound');assert.deepEqual(value.candidates[0].evidence[0],{...evidence,fileId:file.id,sha256:file.sha256});
});

test('inference transport separates malformed JSON from invalid typed requests',async t=>{
 const token='t'.repeat(40),infer=await createDshInference({get:()=>undefined},{skill:{version:hash('unused')},receiptRoot:'unused',createUserMessage:value=>value});
 const server=createServer(createInferenceHandler({token,infer}));server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const url=`http://127.0.0.1:${server.address().port}/metaontoos-platform/recognition-inference`;
 const post=body=>fetch(url,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body});
 const malformed=await post('{"task":');assert.equal(malformed.status,400);assert.deepEqual(await malformed.json(),{code:'INVALID_JSON',message:'推理请求体不是合法 JSON。'});
 const invalid=await post(JSON.stringify({task:{files:[]},snapshot:{revision:0},engineRequest:{stage:'adopt',system:'',payload:{}}}));assert.equal(invalid.status,422);const failure=await invalid.json();assert.equal(failure.code,'INVALID_REQUEST');assert.equal(failure.message,'推理引擎请求参数无效。');
});
