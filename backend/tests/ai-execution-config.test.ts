import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseModelConfig} from '../../frontend/packages/workbench/src/contracts/model-config.ts';
const old={description:'',mode:'internal',protocol:'openai-completions',modelId:'fixture',endpoint:'http://127.0.0.1:12345/v1',credentialRef:'provider',capabilities:['text'],contextLimit:8192,maxOutputTokens:64,parameters:{temperature:0.2},taskTypes:['conversation']};
const full={...old,timeoutMs:1000,retries:1,allowBackup:true,backup:{resourceId:'11111111-1111-4111-8111-111111111111',version:2}};
test('execution configuration is complete, bounded and preserves extensions on both exact legacy save shapes',()=>{
 assert.deepEqual(parseModelConfig(full),full);
 assert.deepEqual(parseModelConfig(old,full as never),full);
 const legacy=Object.fromEntries(Object.entries(old).slice(0,7));
 assert.deepEqual(parseModelConfig(legacy,full as never),full);
 assert.deepEqual(parseModelConfig({...full,allowBackup:false,backup:null}),{...full,allowBackup:false,backup:null});
 for(const patch of [{timeoutMs:99},{timeoutMs:300001},{timeoutMs:1.5},{retries:4},{retries:-1},{retries:'1'},{allowBackup:'yes'},{backup:{resourceId:full.backup.resourceId,version:0}},{backup:{resourceId:full.backup.resourceId,version:2,latest:true}},{allowBackup:true,backup:null},{extra:true}])assert.equal(parseModelConfig({...full,...patch}),null);
 assert.equal(parseModelConfig({...old,timeoutMs:1000}),null);
});
test('call selection and task discriminators are exact scalar strings',async()=>{
 const {parseCallInput}=await import('../src/ai/model-call-domain.ts');
 assert.throws(()=>parseCallInput({idempotencyKey:'stable-key',selection:{kind:['version'],revision:0,version:1}},'check'));
 assert.throws(()=>parseCallInput({idempotencyKey:'stable-key',selection:{kind:'draft',revision:0},taskType:['conversation'],requiredCapabilities:['text'],context:{system:'',messages:[{role:'user',content:'test'}],tools:[]}},'inference'));
});
test('fingerprints are stable across object order and reject expanded shared JSON under a finite byte budget',async()=>{
 const {callFingerprint}=await import('../src/ai/model-call-domain.ts');
 const input={idempotencyKey:'stable-key',selection:{kind:'draft',revision:1}} as const;
 assert.equal(callFingerprint('id','check',input),callFingerprint('id','check',{selection:{revision:1,kind:'draft'},idempotencyKey:'stable-key'}));
 const schema={enum:['x'.repeat(1024*1024)]};
 assert.throws(()=>callFingerprint('id','inference',{...input,context:{system:'',messages:[],tools:Array(32).fill({name:'t',description:'',inputSchema:schema})}} as never),(e:unknown)=>e instanceof Error&&'code' in e&&e.code==='INVALID_MODEL_CONTEXT');
});
