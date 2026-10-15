import test from 'node:test';
import assert from 'node:assert/strict';
const draft={description:'',mode:'external',protocol:'openai-completions',modelId:'deepseek-flash',endpoint:'https://api.deepseek.com',credentialRef:'provider',capabilities:['text']};
const id='78c6791a-8436-45ca-8043-3f177a34af20',record={id,key:'model',kind:'model',name:'模型',revision:0,status:'active',publishedVersion:null,draft,createdAt:'2026-10-15T00:00:00Z',updatedAt:'2026-10-15T00:00:00Z',createdBy:'person',updatedBy:'person'};
test('model service sends kind filter, validates discriminated snapshots and minimal credential options',async()=>{
 const {createHttpAiService}=await import('../src/services/http-ai-service.ts');const calls=[],service=createHttpAiService({fetch:async(url)=>{calls.push(url);return Response.json(url.includes('/model-credentials')?{credentials:[{id:'provider',name:'凭据',version:2}]}:url.includes('/versions')?{versions:[{kind:'model',resourceId:id,version:1,name:'模型',config:draft,at:record.createdAt,actorId:'person'}],nextCursor:null}:url.includes('/resources?')?{resources:[record],principalId:'person',canWrite:true,canPublish:true,canManage:true,nextCursor:null}:record);}});
 assert.equal((await service.get(id)).kind,'model');assert.equal((await service.list(undefined,{kind:'model'})).resources[0].id,id);assert.ok(calls[1].endsWith('?kind=model'));assert.equal((await service.versions(id)).versions[0].kind,'model');assert.deepEqual(await service.modelCredentials(),{credentials:[{id:'provider',name:'凭据',version:2}]});
 for(const config of [{...draft,goal:'cross-kind'},{...draft,endpoint:'https://a.test/?key=x'},{...draft,capabilities:['text','text']}])await assert.rejects(createHttpAiService({fetch:async()=>Response.json({...record,draft:config})}).get(id),/响应/);
 await assert.rejects(createHttpAiService({fetch:async()=>Response.json({credentials:[{id:'provider',name:'凭据',version:1,secret:'must-not-pass'}]})}).modelCredentials(),/响应/);
 await assert.rejects(createHttpAiService({fetch:async()=>Response.json({resources:[record],principalId:'person',canWrite:true,canPublish:true,canManage:true,nextCursor:null})}).list(),/响应/);
});
test('model edit defaults are editable metadata, detached and validated without secrets',async()=>{
 const {newModelEdit,modelEditInput,modelEditFromResource}=await import('../src/features/ai/model-editor-model.ts');
 const initial=newModelEdit();assert.equal(initial.endpoint,'https://api.deepseek.com');assert.equal(initial.modelId,'deepseek-flash');assert.equal(initial.credentialRef,'');
 assert.throws(()=>modelEditInput({...initial,key:'model',name:'模型'}));
 const edit=modelEditFromResource(record);edit.capabilities.push('vision');assert.deepEqual(record.draft.capabilities,['text']);assert.equal(modelEditInput(edit).config.capabilities[1],'vision');
});
test('retained model restoration rejects a changed server kind instead of opening an edit for a different type',async()=>{
 const {restoreRetainedMethod}=await import('../src/features/ai/catalog-model.ts');
 await assert.rejects(restoreRetainedMethod({get:async()=>({...record,kind:'method'})},{resource:record,kind:'model',edit:{...draft,key:'model',name:'保留'},pending:true}),/类型/);
});
for(const command of ['create','save','publish','status'])test(`model ${command} receipt retains identity, original CAS and kind across remount`,async()=>{
 const {createMethodEditStore}=await import('../src/features/ai/edit-session.ts');const {restoreRetainedMethod}=await import('../src/features/ai/catalog-model.ts');const store=createMethodEditStore(),service={},other={};let release,calls=0;const gate=new Promise(resolve=>release=resolve),session={resource:command==='create'?null:record,edit:{key:record.key,name:record.name,...draft,revision:command==='create'?undefined:0},command:['publish','status'].includes(command)?command:undefined,kind:'model'};
 store.set(service,session);const pending=store.write(service,()=>{calls++;return gate;});await Promise.resolve();const retained=await restoreRetainedMethod({get:async()=>({...record,revision:9})},store.get(service));assert.equal(retained.kind,'model');assert.equal(retained.edit.revision,command==='create'?undefined:0);assert.equal(store.write(service,()=>{throw Error('must join original');}),pending);release({...record,revision:1});await pending;assert.equal(calls,1);assert.equal(store.get(other),null);assert.equal(store.get(service).committed.kind,'model');
});
