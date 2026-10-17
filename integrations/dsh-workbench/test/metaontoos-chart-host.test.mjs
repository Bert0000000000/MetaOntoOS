import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createBindings} from '../src/recognition-native.mjs';
import {registerMetaOntoOSCharts} from '../src/metaontoos-chart-host.mjs';

async function fixture(t,handler){
 const server=createServer(handler);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>new Promise(resolve=>server.close(resolve)));
 const config={origin:`http://127.0.0.1:${server.address().port}`,token:'fixture-service',authMode:'account'},tools=new Map(),session={},agent={id:'session-a',session};
 const ctx={agents:{get:id=>id===agent.id?agent:undefined},sessions:{get:id=>id===agent.id?session:undefined},effect:run=>run(),tools:{register:tool=>{tools.set(tool.name,tool);return()=>tools.delete(tool.name);}}};
 const bindings=createBindings(ctx,config,{verify:async()=>({user:{id:'account-a',principalId:'person-a'},expiresAt:new Date(Date.now()+60000).toISOString()})});
 registerMetaOntoOSCharts(ctx,{config,origin:'http://127.0.0.1:3103',bindings});
 return {config,ctx,tools,agent,bindings,exec:(signal=new AbortController().signal)=>({agent,signal,callId:'call-1'})};
}
const model={schemaVersion:1,revision:4,source:'database',model:{working:{objects:[{id:'orders',name:'订单',properties:[{},{}]}],relations:[]}}};
const pathModel={schemaVersion:1,revision:5,source:'database',model:{working:{
 objects:[{id:'orders',name:'订单',key:'order'},{id:'work-order',name:'工单',key:'workOrder'}],
 relations:[{id:'rel-work-order',name:'has_work_order',from:'orders',to:'work-order',cardinality:'0..n'}],
}}};
test('native chart tool uses session binding and real HTTP model values, preserving replay metadata',async t=>{
 let requests=0;const f=await fixture(t,(req,res)=>{requests++;assert.equal(req.url,'/api/ontology/model');assert.equal(req.method,'GET');assert.equal(req.headers.authorization,'Bearer fixture-service');assert.equal(req.headers.cookie,'session=account-a');res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(model));});
 await f.bindings.bind(f.agent.id,'session=account-a');const tool=f.tools.get('metaontoos_ontology_chart');
 const result=await tool.execute({chart:'bar',metric:'properties'},f.exec());assert.equal(requests,1);assert.equal(result.source.revision,4);assert.deepEqual(result.points,[{label:'订单',value:2,target:{kind:'ontology-object',objectId:'orders'}}]);
 assert.deepEqual(tool.output.presentationMeta({},result),{metaontoosChart:result});assert.ok(tool.output.render({},result)[0].text.includes('订单'));
 await assert.rejects(tool.execute({chart:'bar',metric:'properties',accountId:'someone'},f.exec()));assert.equal(requests,1);
});
test('missing/revoked binding cannot query or emit provided charts',async t=>{
 let requests=0;const f=await fixture(t,(_req,res)=>{requests++;res.writeHead(500);res.end();});
 const tool=f.tools.get('metaontoos_ontology_chart'),args={chart:'bar',metric:'properties'};
 await assert.rejects(tool.execute(args,f.exec()));assert.equal(requests,0);
 await f.bindings.bind(f.agent.id,'session=account-a');f.bindings.revoke();await assert.rejects(tool.execute(args,f.exec()));assert.equal(requests,0);
 await assert.rejects(f.tools.get('metaontoos_show_chart').execute({chart:'bar',title:'测试',unit:'个',source:'用户提供',points:[{label:'a',value:1}]},f.exec()));
});
test('revocation during model read cancels the request and never returns chart data',async t=>{
 let requestStarted,finish;const started=new Promise(resolve=>requestStarted=resolve),gate=new Promise(resolve=>finish=resolve);
 const f=await fixture(t,async(_req,res)=>{requestStarted();await gate;res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(model));});
 await f.bindings.bind(f.agent.id,'session=account-a');const pending=f.tools.get('metaontoos_ontology_chart').execute({chart:'bar',metric:'properties'},f.exec());
 await started;f.bindings.revoke();finish();await assert.rejects(pending);
});
test('business denial returns an error and source claims cannot escape the provided-data tool',async t=>{
 const f=await fixture(t,(_req,res)=>{res.writeHead(403,{'Content-Type':'application/json'});res.end(JSON.stringify({message:'sensitive-debug-value'}));});
 await f.bindings.bind(f.agent.id,'session=account-a');await assert.rejects(f.tools.get('metaontoos_ontology_chart').execute({chart:'pie',metric:'relations'},f.exec()),error=>!error.message.includes('sensitive-debug-value'));
 const tool=f.tools.get('metaontoos_show_chart'),args={chart:'pie',title:'用户统计',unit:'个',source:'用户粘贴的数据',points:[{label:'a',value:3}]};
 assert.equal((await tool.execute(args,f.exec())).source.kind,'provided');await assert.rejects(tool.execute({...args,points:[{label:'a',value:3,url:'https://evil.invalid'}]},f.exec()));
});
test('native ontology path tool reads the authorized model and preserves path replay metadata',async t=>{
 let requests=0;const f=await fixture(t,(_req,res)=>{requests++;res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(pathModel));});
 await f.bindings.bind(f.agent.id,'session=account-a');const tool=f.tools.get('metaontoos_ontology_path');
 const result=await tool.execute({from:'订单',to:'工单'},f.exec());
 assert.equal(requests,1);
 assert.equal(result.source.revision,5);
 assert.deepEqual(result.nodes.map(node=>node.label),['订单','工单']);
 assert.deepEqual(result.edges.map(edge=>edge.label),['has_work_order']);
 assert.deepEqual(tool.output.presentationMeta({},result),{metaontoosPath:result});
 assert.ok(tool.output.render({},result)[0].text.includes('has_work_order'));
 await assert.rejects(tool.execute({from:'订单',to:'工单',url:'https://evil.invalid'},f.exec()));assert.equal(requests,1);
});
