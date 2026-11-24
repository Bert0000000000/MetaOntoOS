import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDshInference,hash,readInferenceResult} from '../src/recognition-inference.mjs';

function events(value, reason='completed') {
 return [{type:'turn/start',data:{turn:1}}, {type:'assistant/message',data:{turn:1,message:{source:{provider:'actual',model:'actual'},content:[{type:'text',text:JSON.stringify(value)}]}}}, {type:'turn/end',data:{turn:1,reason:{kind:reason}}}];
}
test('engine stage accepts structured draft JSON with actual model provenance',()=>{
 const value={classes:[{id:'order'}],relationships:[],mappings:[]};
 const result=readInferenceResult(events(value),'concepts');
 assert.deepEqual(result.result,value);
 assert.equal(result.execution.model,'actual');
});
test('stage responses cannot forge provenance or bypass incomplete-turn rejection',()=>{
 assert.throws(()=>readInferenceResult(events({mappings:[],execution:{provider:'fake'}}),'mapping'));
 assert.throws(()=>readInferenceResult(events({mappings:[]},'max-tokens'),'mapping'));
 assert.throws(()=>readInferenceResult(events({repairs:[]}),'arbitrary'));
});

async function stagedFixture(t,{stage='concepts',flushed=true,corrupt=false,loadSkill=true,shadowed=false,extraTool=false,selectPresentation=true}={}){
 const receiptRoot=await mkdtemp(join(tmpdir(),'recognition-engine-stage-'));
 t.after(()=>rm(receiptRoot,{recursive:true,force:true}));
 const skill={content:'Authoritative candidate instructions',version:hash('Authoritative candidate instructions')};
 const output=stage==='concepts'?{classes:[{id:'order'}],relationships:[],mappings:[]}:stage==='mapping'?{mappings:[]}:{repairs:[]};
 const recorded=[...events(output),{type:'request/header',data:{header:{tools:[{name:extraTool?'read_file':'ontology_recognition_load_skill'}]}}}];
 const observed={created:0,disposed:false,readerClosed:false,readback:false,flushes:0};let loader,pending=Promise.resolve();
 const agent={session:{},followup(message){observed.prompt=JSON.parse(message.content[0].text);pending=loadSkill?loader.execute({}, {agent,signal:new AbortController().signal}):Promise.resolve();},whenIdle:()=>pending,cancel(){observed.cancelled=true;}};
 const ctx={
  skills:{list:async()=>[{name:'ontology-recognition'}],get:async()=>({content:shadowed?'Changed instructions':skill.content,provider:'fixture-skill-provider'})},
  sessionQuery:{readSession:async()=>({events:recorded})},
  sessions:{flush:async()=>{observed.flushes++;return flushed;}},
  sessionPersistence:{open:async()=>({read:async()=>{observed.readback=true;return {events:corrupt?[]:recorded};},close:async()=>{observed.readerClosed=true;}})},
  agentDefaultModel:{currentSelection:()=>({provider:'configured',model:'configured'})},
  agents:{async create(options){
   observed.created++;observed.options=options;
   const receipts=await readdir(receiptRoot);assert.equal(receipts.length,1,'request is durable before Agent creation');
   observed.receipt=JSON.parse(await readFile(join(receiptRoot,receipts[0]),'utf8'));
   await options.setup({tools:{...(selectPresentation?{presentAs(value){observed.presentation=value;}}:{}),schemas:()=>[{name:'read_file'},{name:'run_code'}],restrict(value){observed.restriction=value;},register(tool){loader=tool;},guard(fn){observed.guard=fn;}},systemPrompt:{section(value){observed.system=value;}}},agent);
   return {agent,dispose:async()=>{observed.disposed=true;}};
  }},get(name){return this[name];}
 };
 const input={task:{id:'engine-task',revision:2,files:[],selections:[]},snapshot:{revision:3},engineRequest:{stage,system:'Return the exact stage schema.',payload:{businessContext:'采购',profile:{sheets:[{name:'opaque-sheet'}]}}}};
 return {input,output,observed,receiptRoot,skill,infer:await createDshInference(ctx,{receiptRoot,skill,createUserMessage:value=>value})};
}

test('all engine stages use scoped skill, exact payload and durable actual-model provenance',async t=>{
 for(const stage of ['concepts','mapping','refine'])await t.test(stage,async t=>{
  const f=await stagedFixture(t,{stage}),result=await f.infer(f.input,new AbortController().signal),o=f.observed;
  assert.deepEqual(result.result,f.output);assert.deepEqual(o.prompt,f.input.engineRequest.payload);
  assert.deepEqual(o.receipt.input.engineRequest,f.input.engineRequest);
  assert.equal(o.presentation,'native');assert.deepEqual(o.restriction,{deny:['read_file']});
  assert.equal(o.guard({name:'ontology_recognition_load_skill'}),undefined);
  for(const name of ['run_code','read_file','publish'])assert.equal(typeof o.guard({name}),'string');
  assert.match(o.system.text,/stage contract replaces the candidate-output format/);assert.ok(o.system.text.endsWith(f.input.engineRequest.system));
  assert.equal(o.options.agentOptions.maxTokens,65536);
  assert.equal(result.execution.provider,'actual');assert.equal(result.execution.model,'actual');
  assert.equal(result.execution.runId,result.execution.agentId+':1');assert.equal(result.execution.skillVersion,f.skill.version);
  assert.deepEqual(result.execution.tools,['ontology_recognition_load_skill']);
  assert.equal(o.readback,true);assert.equal(o.readerClosed,true);assert.equal(o.disposed,true);
  const receiptName=(await readdir(f.receiptRoot)).find(name=>name.endsWith('.evidence.json'));
  assert.ok(receiptName);const receipt=JSON.parse(await readFile(join(f.receiptRoot,receiptName),'utf8'));
  assert.deepEqual(receipt.execution,result.execution);assert.equal(receipt.skillProvider,'fixture-skill-provider');
 });
});

test('a host that moved presentation into the preset still runs staged inference',async t=>{
  // dsh 0.2.3 dropped the per-agent presentation selector: the composed executor
  // row decides what the model sees, so the setup hook must not require it.
  const f=await stagedFixture(t,{selectPresentation:false}),result=await f.infer(f.input,new AbortController().signal),o=f.observed;
  assert.equal(o.presentation,undefined);assert.deepEqual(result.result,f.output);
  assert.deepEqual(o.restriction,{deny:['read_file']});assert.equal(typeof o.guard({name:'run_code'}),'string');
});

test('staged inference rejects missing skill, non-durable results, corrupted readback and escaped tools',async t=>{
 for(const [options,code] of [[{loadSkill:false},'SKILL_NOT_LOADED'],[{shadowed:true},'SKILL_SHADOWED'],[{flushed:false},'INFERENCE_NOT_DURABLE'],[{corrupt:true},'INFERENCE_READBACK_MISMATCH'],[{extraTool:true},'INFERENCE_TOOL_SCOPE']])await t.test(code,async t=>{
  const f=await stagedFixture(t,options);
  await assert.rejects(f.infer(f.input,new AbortController().signal),{code});assert.equal(f.observed.disposed,true);
  assert.equal((await readdir(f.receiptRoot)).some(name=>name.endsWith('.evidence.json')),false);
  if(options.corrupt)assert.equal(f.observed.readerClosed,true);
 });
});

test('invalid engine request is rejected before receipt or Agent creation',async t=>{
 const f=await stagedFixture(t);
 for(const engineRequest of [{...f.input.engineRequest,stage:'adopt'}, {...f.input.engineRequest,payload:[]}, {...f.input.engineRequest,execution:{provider:'forged'}}, {...f.input.engineRequest,system:42}]){
  await assert.rejects(f.infer({...f.input,engineRequest},new AbortController().signal),{code:'INVALID_REQUEST'});
 }
 assert.equal(f.observed.created,0);assert.deepEqual(await readdir(f.receiptRoot),[]);
});

test('malformed JSON is a typed format failure, never a generic provider outage',()=>{
 const bad=events({mappings:[]});
 bad[1].data.message.content[0].text='{"mappings":[],"notes":["an "unescaped" quote"]}';
 assert.throws(()=>readInferenceResult(bad,'mapping'),error=>error.code==='INFERENCE_JSON');
});
