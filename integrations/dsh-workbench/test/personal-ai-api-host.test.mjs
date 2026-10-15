import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
const impl=await import('../src/personal-ai-api-host.mjs').catch(()=>({}));
const empty={state:{revision:0,providers:[],defaultProviderId:null,defaultModel:null},runtime:{status:'not-connected',appliedRevision:null}};
async function instance(handler){const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');return {server,url:`http://127.0.0.1:${server.address().port}`};}
test('personal proxy delegates only fixed routes, session cookie and private transport; projects all responses',async t=>{
 assert.equal(typeof impl.createPersonalAiApiHandler,'function','personal AI proxy must exist');
 let seen,reply=empty,status=200,origin;const upstream=await instance(async(req,res)=>{const parts=[];for await(const part of req)parts.push(part);seen={url:req.url,headers:req.headers,body:Buffer.concat(parts).toString()};res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(reply));});t.after(()=>{upstream.server.closeAllConnections();upstream.server.close();});
 const host=await instance(impl.createPersonalAiApiHandler({config:{origin:upstream.url,token:'service-owned',authMode:'account'},authorize:()=>401,origin:()=>origin,maxBytes:1024}));origin=host.url;t.after(()=>{host.server.closeAllConnections();host.server.close();});const url=origin+'/metaontoos-platform/personal-ai-api';
 assert.equal((await fetch(url+'/config')).status,401);
 const headers={'X-MetaOntoOS-Account-Match':'fixture-account',Cookie:'dsh_native=never-forward; metaontoos_session=fixture-session'};
 for(const match of [undefined,'bad,duplicate','x'.repeat(101),'bad space'])assert.equal((await fetch(url+'/config',{headers:{Cookie:'metaontoos_session=fixture-session',...(match===undefined?{}:{'X-MetaOntoOS-Account-Match':match})}})).status,422);
 assert.deepEqual(await (await fetch(url+'/config',{headers})).json(),empty);assert.equal(seen.url,'/api/personal-ai/config');assert.equal(seen.headers.authorization,'Bearer service-owned');assert.equal(seen.headers.cookie,'metaontoos_session=fixture-session');assert.equal(seen.headers['x-metaontoos-account-match'],'fixture-account');
 for(const spoof of [{Authorization:'Bearer attacker'},{'X-Account-Id':'other'},{'X-Principal-Id':'other'}])assert.equal((await fetch(url+'/config',{headers:{...headers,...spoof}})).status,400);
 assert.equal((await fetch(url+'/config',{headers:{Cookie:'metaontoos_session=a; metaontoos_session=b'}})).status,401);
 for(const path of ['/config?owner=bob','/%63onfig','/../personal-ai-api/config?x=1'])assert.equal((await fetch(url+path,{headers})).status,400);
 assert.equal((await fetch(url+'/secrets',{headers})).status,404);assert.equal((await fetch(url+'/config',{method:'POST',headers:{...headers,Origin:origin}})).status,405);
 assert.equal((await fetch(url+'/commands',{method:'POST',headers:{...headers,Origin:'https://evil.test','Content-Type':'application/json'},body:'{}'})).status,403);
 assert.equal((await fetch(url+'/commands',{method:'POST',headers:{...headers,Origin:origin,'Content-Type':'application/json'},body:'x'.repeat(1025)})).status,413);
 const secret='submitted-secret';reply={...empty,apiKey:secret,envelope:'ciphertext'};const result=await fetch(url+'/commands',{method:'POST',headers:{...headers,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({revision:0,action:'provider-save',payload:{apiKey:secret}})});assert.equal((await result.text()).includes(secret),false);assert.equal(seen.headers.origin,origin);
 status=422;reply={message:secret,code:secret};const failure=await fetch(url+'/config',{headers});assert.equal((await failure.text()).includes(secret),false);
 status=200;reply={...empty,state:{...empty.state,providers:[{id:'p',name:secret,kind:'deepseek',baseUrl:'https://api.example.test',models:['m'],hasApiKey:true,credentialVersion:1,updatedAt:new Date().toISOString(),apiKey:secret}]}};
 const injected=await fetch(url+'/commands',{method:'POST',headers:{...headers,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({payload:{apiKey:secret}})});assert.equal(injected.status,502);assert.equal((await injected.text()).includes(secret),false);
});

test('personal proxy fails closed on missing account service, hostile trust, malformed and oversized upstream responses',async t=>{
 assert.equal(typeof impl.createPersonalAiApiHandler,'function');
 let payload='not-json',origin;
 const upstream=await instance((_req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(payload);});t.after(()=>{upstream.server.closeAllConnections();upstream.server.close();});
 const config={origin:upstream.url,token:'service-owned',authMode:'account'};
 const host=await instance(impl.createPersonalAiApiHandler({config,authorize:()=>undefined,origin:()=>origin}));origin=host.url;t.after(()=>{host.server.closeAllConnections();host.server.close();});
 const url=origin+'/metaontoos-platform/personal-ai-api/config',headers={'X-MetaOntoOS-Account-Match':'fixture-account',Cookie:'metaontoos_session=fixture-session'};
 assert.equal((await fetch(url,{headers})).status,502);
 payload=JSON.stringify({...empty,runtime:{status:'applied',appliedRevision:0}});assert.equal((await fetch(url,{headers})).status,502);
 payload=' '.repeat(2*1024*1024+1);assert.equal((await fetch(url,{headers})).status,502);
 const preview=await instance(impl.createPersonalAiApiHandler({config:{...config,authMode:undefined},authorize:()=>undefined,origin:'unused'}));t.after(()=>{preview.server.closeAllConnections();preview.server.close();});
 assert.equal((await fetch(preview.url+'/metaontoos-platform/personal-ai-api/config',{headers})).status,503);
 const hostile=await instance(impl.createPersonalAiApiHandler({config,authorize:()=>403,origin:'unused'}));t.after(()=>{hostile.server.closeAllConnections();hostile.server.close();});assert.equal((await fetch(hostile.url+'/metaontoos-platform/personal-ai-api/config',{headers})).status,403);
});

test('short submitted Keys embedded in otherwise valid public fields never pass response projection',async t=>{
 let secret='tinykey',origin;
 const upstream=await instance(async(req,res)=>{for await(const _part of req){}res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({...empty,state:{...empty.state,revision:1,providers:[{id:'p',name:'prefix-'+secret+'-suffix',kind:'deepseek',baseUrl:'https://api.example.test',models:['m'],hasApiKey:true,credentialVersion:1,updatedAt:new Date().toISOString()}]}}));});t.after(()=>{upstream.server.closeAllConnections();upstream.server.close();});
 const host=await instance(impl.createPersonalAiApiHandler({config:{origin:upstream.url,token:'service-owned',authMode:'account'},authorize:()=>undefined,origin:()=>origin}));origin=host.url;t.after(()=>{host.server.closeAllConnections();host.server.close();});
 for(const value of ['tinykey','Z']){secret=value;const command={revision:0,action:'provider-save',payload:{id:'p',name:'Provider',kind:'deepseek',baseUrl:'https://api.example.test',models:['m'],apiKey:secret}};
  const response=await fetch(origin+'/metaontoos-platform/personal-ai-api/commands',{method:'POST',headers:{'X-MetaOntoOS-Account-Match':'fixture-account',Cookie:'metaontoos_session=fixture-session',Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(command)});
  assert.equal(response.status,502);assert.equal((await response.text()).includes(secret),false);
 }
});
