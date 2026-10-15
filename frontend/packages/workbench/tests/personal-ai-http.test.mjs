import test from 'node:test';
import assert from 'node:assert/strict';
const impl = await import('../src/services/http-personal-ai-service.ts').catch(() => ({}));
const snapshot = {state:{revision:0,providers:[],defaultProviderId:null,defaultModel:null},runtime:{status:'not-connected',appliedRevision:null}};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
test('personal client requires a bounded verified account binding and captures it once',async()=>{
 for(const options of [undefined,{}, {accountId:''},{accountId:'bad,duplicate'},{accountId:'x'.repeat(101)}])assert.throws(()=>impl.createHttpPersonalAiService(options),e=>e.code==='INVALID_ACCOUNT');
 let sent;const options={accountId:'account-a',fetch:async(_url,init)=>{sent=init.headers['X-MetaOntoOS-Account-Match'];return json(snapshot);}};const service=impl.createHttpPersonalAiService(options);options.accountId='account-b';await service.load();assert.equal(sent,'account-a');
});
test('personal client records exact same-origin transport and pending runtime',async()=>{
 assert.equal(typeof impl.createHttpPersonalAiService,'function','personal AI client is missing');
 const calls=[];const service=impl.createHttpPersonalAiService({accountId:"account-a",fetch:async(...args)=>{calls.push(args);return json(snapshot);}});
 assert.deepEqual(await service.load(),snapshot);
 await service.command({revision:0,action:'provider-delete',payload:{id:'mine'}});
 assert.equal(calls[0][0],'/metaontoos-platform/personal-ai-api/config');assert.equal(calls[1][0],'/metaontoos-platform/personal-ai-api/commands');
 for(const [,options] of calls){assert.equal(options.credentials,'same-origin');assert.equal(options.cache,'no-store');assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,undefined);assert.equal(options.headers['X-MetaOntoOS-Account-Match'],'account-a');}
 assert.equal(calls[1][1].method,'POST');
});
test('malformed, secret-bearing and applied-runtime responses fail closed',async()=>{
 assert.equal(typeof impl.createHttpPersonalAiService,'function');
 for(const value of [{...snapshot,apiKey:'secret'},{...snapshot,runtime:{status:'applied',appliedRevision:1}},{...snapshot,state:{...snapshot.state,revision:-1}},{...snapshot,state:{...snapshot.state,providers:[{id:'x',apiKey:'secret'}]}}]) await assert.rejects(impl.createHttpPersonalAiService({accountId:"account-a",fetch:async()=>json(value)}).load(),/响应/);
});
test('conflict and uncertain mutations use fixed errors and never retry',async()=>{
 assert.equal(typeof impl.createHttpPersonalAiService,'function');
 for(const status of [401,403,409,503]){let count=0;await assert.rejects(impl.createHttpPersonalAiService({accountId:"account-a",fetch:async()=>{count++;return json({message:'private-key',code:'private-key'},status);}}).command({revision:0,action:'provider-delete',payload:{id:'x'}}),e=>e.status===status&&!e.message.includes('private-key')&&!e.code.includes('private-key'));assert.equal(count,1);}
});
test('escaped submitted Key echoed inside an otherwise public name is rejected',async()=>{
 const value={...snapshot,state:{...snapshot.state,providers:[{id:'mine',name:'echoed-secret',kind:'deepseek',baseUrl:'https://api.deepseek.com',models:['deepseek-chat'],hasApiKey:true,credentialVersion:1,updatedAt:'2026-10-15T00:00:00Z'}]}};
 const raw=JSON.stringify(value).replace('echoed-secret','\\u0065choed-secret');
 const service=impl.createHttpPersonalAiService({accountId:"account-a",fetch:async()=>new Response(raw,{headers:{'Content-Type':'application/json'}})});
 await assert.rejects(service.command({revision:0,action:'provider-save',payload:{id:'mine',name:'Mine',kind:'deepseek',baseUrl:'https://api.deepseek.com',models:['deepseek-chat'],apiKey:'echoed-secret'}}),e=>e.code==='INVALID_RESPONSE'&&!e.message.includes('echoed-secret'));
});
