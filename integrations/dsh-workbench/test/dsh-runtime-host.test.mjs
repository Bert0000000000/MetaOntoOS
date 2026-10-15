import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {createDshReconciler,createDshRuntimeHandler,createOfficialDshAdapter} from '../src/dsh-runtime-host.mjs';
import {featureIds} from '../src/dsh-runtime-config.mjs';
const flags=Object.fromEntries(featureIds.map(id=>[id,true]));flags.agentTeams=false;

test('an active global native Team tool row cannot be acknowledged as an applied managed policy',async()=>{
  const ctx={get:name=>name==='configEditor'?{entries:()=>[]}:{},loader:{entries:()=>[{disabled:false,options:{name:'@deepseek-ai/dsh-experimental-tool-agent-team'}}]}};
  const adapter=createOfficialDshAdapter(ctx,{packageRoot:fileURLToPath(new URL('../',import.meta.url))});
  await assert.rejects(adapter.apply({version:2,flags}),/Global Team tools conflict/);
  await assert.rejects(adapter.verify({version:2,flags}),/Global Team tools conflict/);
});
test('acknowledges only readback, clears current success on transport failure and retries drift',async()=>{
  let version=1,applied=0,verified=0,fail=false,drift=false,readbackFail=false;
  const reconciler=createDshReconciler({load:async()=>{if(fail)throw Error('private-secret');return {version,flags};},adapter:{
    async apply(v){applied++;assert.equal(v.version,version);drift=false;},
    async verify(){verified++;if(readbackFail)throw Error('private-path');if(drift)return null;return {features:[]};}
  }});
  await reconciler.refresh();assert.equal(reconciler.status().status,'applied');assert.equal(reconciler.status().appliedVersion,1);
  await reconciler.refresh();assert.equal(applied,1);assert.ok(verified>=2);
  drift=true;await reconciler.refresh();assert.equal(applied,2);
  fail=true;await reconciler.refresh();assert.equal(reconciler.status().status,'error');assert.equal(JSON.stringify(reconciler.status()).includes('private-secret'),false);
  fail=false;version=2;readbackFail=true;await reconciler.refresh();assert.equal(reconciler.status().status,'error');assert.equal(reconciler.status().appliedVersion,1);
  readbackFail=false;await reconciler.refresh();assert.equal(reconciler.status().appliedVersion,2);
});
test('serializes refreshes and never races acknowledgements',async()=>{
  let loads=0,finish;const blocked=new Promise(resolve=>finish=resolve);
  const reconciler=createDshReconciler({load:async()=>{loads++;return {version:1,flags};},adapter:{async apply(){await blocked;},async verify(){return {features:[]};}}});
  const a=reconciler.refresh(),b=reconciler.refresh();assert.equal(a,b);
  await new Promise(resolve=>setImmediate(resolve));assert.equal(reconciler.status().status,'applying');assert.equal(loads,1);
  finish();await a;assert.equal(reconciler.status().status,'applied');
});
test('status route requires existing host admission and exact same-origin GET',async()=>{
  const calls=[];const res=()=>({writeHead(status,headers){this.status=status;this.headers=headers;},end(body){this.body=JSON.parse(body);}});
  const handler=createDshRuntimeHandler({authorize:r=>r.headers.authorization==='fixture'?undefined:401,origin:'http://127.0.0.1:3103',read:()=>{calls.push(1);return {status:'not-connected'};}});
  for(const [method,origin,auth,expected] of [['GET',undefined,undefined,401],['POST','http://127.0.0.1:3103','fixture',405],['GET','https://outside.invalid','fixture',403],['GET','http://127.0.0.1:3103','fixture',200]]){
    const response=res();await handler({method,url:'/metaontoos-platform/dsh-runtime',headers:{origin,authorization:auth}},response);assert.equal(response.status,expected);
  }
  assert.equal(calls.length,1);
});
