import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,type RequestListener} from 'node:http';
import {once} from 'node:events';
const modulePath='../src/personal-ai/domain.ts';
const impl=await import(modulePath).catch(()=>({}));
const provider={id:'own-provider',name:'My provider',kind:'deepseek',baseUrl:'https://api.deepseek.com',models:['deepseek-chat'],apiKey:'fixture-key'};
test('personal commands validate bounded owner-free input and keep secrets out of state',()=>{
  assert.equal(typeof impl.applyPersonalAiCommand,'function','personal AI domain must exist');
  const initial=impl.initialPersonalAiState();
  let state=impl.applyPersonalAiCommand(initial,{revision:0,action:'provider-save',payload:provider});
  assert.equal(state.providers[0].credentialVersion,1);assert.equal(state.providers[0].hasApiKey,true);assert.equal(JSON.stringify(state).includes('fixture-key'),false);
  state=impl.applyPersonalAiCommand(state,{revision:1,action:'default-set',payload:{providerId:provider.id,model:'deepseek-chat'}});
  state=impl.applyPersonalAiCommand(state,{revision:2,action:'provider-save',payload:{...provider,apiKey:undefined}});
  assert.equal(state.providers[0].credentialVersion,1);
  state=impl.applyPersonalAiCommand(state,{revision:3,action:'provider-save',payload:{...provider,apiKey:'rotated'}});assert.equal(state.providers[0].credentialVersion,2);
  state=impl.applyPersonalAiCommand(state,{revision:4,action:'provider-save',payload:{...provider,apiKey:undefined,removeApiKey:true}});assert.equal(state.providers[0].credentialVersion,3);assert.equal(state.providers[0].hasApiKey,false);
  state=impl.applyPersonalAiCommand(state,{revision:5,action:'provider-delete',payload:{id:provider.id}});assert.equal(state.defaultProviderId,null);assert.equal(state.defaultModel,null);
  for(const payload of [{...provider,ownerId:'other'},{...provider,id:'../other'},{...provider,name:'x'.repeat(121)},{...provider,models:Array(65).fill('model')},{...provider,models:['bad\nmodel']},{...provider,apiKey:''},{...provider,apiKey:'x'.repeat(4097)},{...provider,apiKey:'bad\u0000key'},{...provider,apiKey:'new',removeApiKey:true},...['file:///tmp/key','https://user:pass@example.test','https://example.test/?key=secret','https://example.test/#secret'].map(baseUrl=>({...provider,baseUrl}))])assert.throws(()=>impl.applyPersonalAiCommand(initial,{revision:0,action:'provider-save',payload}));
  assert.throws(()=>impl.applyPersonalAiCommand(initial,{revision:0,action:'provider-save',payload:provider,accountId:'other'}));
  assert.throws(()=>impl.applyPersonalAiCommand(initial,{revision:0,action:'default-set',payload:{providerId:'missing',model:'unknown'}}));
  assert.throws(()=>impl.applyPersonalAiCommand(state,{revision:0,action:'provider-delete',payload:{id:provider.id}}),/修订/);
  let full=initial;for(let i=0;i<16;i++)full=impl.applyPersonalAiCommand(full,{revision:i,action:'provider-save',payload:{...provider,id:'p'+i}});
  assert.throws(()=>impl.applyPersonalAiCommand(full,{revision:16,action:'provider-save',payload:{...provider,id:'overflow'}}));
});

test('maximum valid Unicode providers remain readable through the proxy after successive domain saves',async t=>{
 let state=impl.initialPersonalAiState();
 for(let i=0;i<16;i++)state=impl.applyPersonalAiCommand(state,{revision:i,action:'provider-save',payload:{id:'provider-'+i,name:'供'.repeat(120),kind:'openai-compatible',baseUrl:'https://api.example.test/'+'路'.repeat(2023),models:Array.from({length:64},(_,index)=>'模'.repeat(197)+String(index).padStart(3,'0'))}});
 const expected={state,runtime:{status:'not-connected',appliedRevision:null}};
 assert.ok(Buffer.byteLength(JSON.stringify(expected))>512*1024);
 const instance=async(handler:RequestListener)=>{const server=createServer(handler);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});const address=server.address() as {port:number};return `http://127.0.0.1:${address.port}`;};
 let payload=JSON.stringify(expected);
 const upstream=await instance((_req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(payload);});
 const modulePath='../../integrations/dsh-workbench/src/personal-ai-api-host.mjs';const {createPersonalAiApiHandler}=await import(modulePath);
 const host=await instance(createPersonalAiApiHandler({config:{origin:upstream,token:'service-owned',authMode:'account'},authorize:()=>undefined,origin:'unused'}));
 for(const serialized of [JSON.stringify(expected),JSON.stringify(expected).replace(/[^\x20-\x7e]/g,char=>'\\u'+char.charCodeAt(0).toString(16).padStart(4,'0'))]){
  payload=serialized;const response=await fetch(host+'/metaontoos-platform/personal-ai-api/config',{headers:{Cookie:'metaontoos_session=fixture-session','X-MetaOntoOS-Account-Match':'fixture-account'}});
  assert.equal(response.status,200);assert.deepEqual(await response.json(),expected);
 }
});
