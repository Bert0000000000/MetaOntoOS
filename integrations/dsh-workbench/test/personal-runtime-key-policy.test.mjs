import test from 'node:test';
import assert from 'node:assert/strict';
const {requirePersonalModelKey}=await import('../src/personal-runtime-key-policy.mjs').catch(()=>({}));

test('every inference requires a credential resolved from the personal vault before delegating',async()=>{
 assert.equal(typeof requirePersonalModelKey,'function');
 const input={options:{provider:'private-route',model:'test-model'},providers:[{provider:'private-route',settingsNs:'llm-pi-ai',settingsPath:['providers','private-route']}],settings:[{ns:'llm-pi-ai',value:{providers:{'private-route':{api:'openai-completions',apiKeyEnv:'OWN_KEY'}}}}],builtinModels:()=>[],resolve:async()=>undefined};
 await assert.rejects(requirePersonalModelKey(input),{code:'PERSONAL_KEY_REQUIRED'});
 const seen=[];await requirePersonalModelKey({...input,resolve:async ref=>{seen.push(ref);return {value:'user-key'};}});assert.deepEqual(seen,['OWN_KEY']);
 await assert.rejects(requirePersonalModelKey({...input,settings:[{ns:'llm-pi-ai',value:{providers:{'private-route':{api:'openai-completions'}}}}]}),{code:'PERSONAL_KEY_REQUIRED'});
 await assert.rejects(requirePersonalModelKey({...input,options:{provider:'other-owner-route',model:'test-model'}}),{code:'PERSONAL_KEY_REQUIRED'});
});

test('API-key-only runtime rejects ambient cloud protocols even when a key is present',async()=>{
 assert.equal(typeof requirePersonalModelKey,'function');
 const input={options:{provider:'amazon-bedrock',model:'cloud-model'},providers:[{provider:'amazon-bedrock',settingsNs:'llm-pi-ai',settingsPath:['providers','amazon-bedrock']}],settings:[{ns:'llm-pi-ai',value:{providers:{'amazon-bedrock':{apiKeyEnv:'OWN_KEY'}}}}],builtinModels:()=>[{id:'cloud-model',api:'bedrock-converse-stream'}],resolve:async()=>({value:'user-key'})};
 await assert.rejects(requirePersonalModelKey(input),{code:'PERSONAL_API_PROTOCOL_REQUIRED'});
 await requirePersonalModelKey({...input,options:{provider:'deepseek-official',model:'deepseek-chat'},providers:[{provider:'deepseek-official',settingsNs:'llm-deepseek',settingsPath:[]}],settings:[{ns:'llm-deepseek',value:{apiKeyEnv:'DEEPSEEK_API_KEY'}}]});
});
