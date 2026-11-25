import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {createBindings,registerRecognitionTools} from '../src/recognition-native.mjs';
let runtime;
try{const require=createRequire(new URL('../.local/package.json',import.meta.url));const modules=await Promise.all(['cordis','dsh-agent','dsh-session','dsh-system-prompt','dsh-tools','dsh-llm','dsh-session-projection','dsh-agent-loop'].map(name=>import(pathToFileURL(require.resolve('@deepseek-ai/'+name)).href)));const toolExecutor=await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-tool-executor-native')).href);runtime=Object.assign({},...modules);runtime.toolExecutorPlugin=toolExecutor;}catch(error){if(error.code!=='MODULE_NOT_FOUND')throw error;}
test('native tools execute through the installed public registry on a real exact Agent and persist candidate API requests',{skip:!runtime},async t=>{
 const ctx=new runtime.Context();t.after(()=>ctx.fiber.dispose());
 // 0.2.3: AgentRegistry/SystemPrompt/ToolRuntime depend on sessionProjections, and tools need a mounted executor.
 for(const plugin of [runtime.SessionProjectionRegistry,runtime.AgentRegistry,runtime.SessionStore,runtime.LlmRuntime,runtime.SystemPrompt,runtime.ToolRuntime,runtime.toolExecutorPlugin,runtime.AgentLoop]){const fiber=await ctx.plugin(plugin);assert.equal(fiber.state,2,plugin.name);}
 const requests=[];const backend=createServer(async(req,res)=>{let body='';for await(const part of req)body+=part;requests.push({path:req.url,headers:req.headers,body:body?JSON.parse(body):undefined});res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({id:'task-1',revision:2,files:[],candidates:[]}));});backend.listen(0,'127.0.0.1');await once(backend,'listening');t.after(()=>backend.close());
 const config={origin:`http://127.0.0.1:${backend.address().port}`,token:'private-test-service-bearer'},bindings=createBindings(ctx,config);await ctx.plugin({inject:['tools'],apply:scope=>registerRecognitionTools(scope,{config,origin:'http://127.0.0.1:3131',bindings})});
 const handle=await ctx.agents.create({sessionId:'native-contract-session'});t.after(()=>handle.dispose());const agent=handle.agent;
 let call=0;const execute=async(name,args)=>{const batch=await ctx.tools.execute({agent,calls:[{id:'call-'+(++call),name:'ontology_recognition_'+name,arguments:JSON.stringify(args)}],signal:new AbortController().signal});return batch.results[0].result;};
 assert.equal((await execute('get_task',{taskId:'task-1'})).isError,true);assert.equal(requests.length,0);
 await bindings.bind(agent.id);assert.equal((await execute('get_task',{taskId:'task-1',cookie:'spoof'})).isError,true);assert.equal(requests.length,0);
 const read=await execute('get_task',{taskId:'task-1'});assert.equal(read.isError,false);assert.equal(requests[0].path,'/api/ontology/recognition/tasks/task-1');
 assert.ok(JSON.stringify(read).includes('http://127.0.0.1:3131/workbench#ontology-recognition=task-1'));
 const result={candidates:[],questions:[]};
 assert.equal((await execute('submit_candidates',{taskId:'task-1',revision:1,result})).isError,false);assert.deepEqual(requests[1].body.result.candidates,[]);assert.equal(requests[1].body.result.execution.provider,'native-agent-caller-reported');assert.equal(requests[1].body.result.execution.agentId,agent.id);assert.equal(requests[1].headers.authorization,'Bearer private-test-service-bearer');assert.equal(requests[1].headers.cookie,undefined);
 const analyzed=await execute('analyze_task',{taskId:'task-1',revision:2,instructions:'识别设备'});assert.equal(analyzed.isError,false);assert.ok(JSON.stringify(analyzed).includes('http://127.0.0.1:3131/workbench#ontology-recognition=task-1'),'the final analysis tool must return the authoritative review link');assert.equal(requests[2].path,'/api/ontology/recognition/tasks/task-1/analyze');assert.deepEqual(requests[2].body,{revision:2,instructions:'识别设备'});
 bindings.revoke();assert.equal((await execute('get_task',{taskId:'task-1'})).isError,true);assert.equal(requests.length,3);
 const names=ctx.tools.schemas(agent).filter(tool=>tool.name.startsWith('ontology_recognition_')).map(tool=>tool.name);assert.equal(names.length,6);assert.ok(!names.some(name=>/adopt|publish|read_ontology/.test(name)),'the retired legacy ontology read is not exposed as a tool');
});
