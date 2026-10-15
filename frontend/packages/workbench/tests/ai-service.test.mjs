import test from 'node:test';
import assert from 'node:assert/strict';
test('AI HTTP service uses protected same-origin routes and preserves rejected input without mutation retries',async()=>{
 const {createHttpAiService}=await import('../src/services/http-ai-service.ts');
 const record={id:'78c6791a-8436-45ca-8043-3f177a34af20',key:'method',kind:'method',name:'核对',revision:0,status:'active',publishedVersion:null,draft:{description:'',goal:'结论',situations:['核对'],assumptions:['来源']},createdAt:'2026-10-15T00:00:00Z',updatedAt:'2026-10-15T00:00:00Z',createdBy:'person',updatedBy:'person'};
 const calls=[],service=createHttpAiService({fetch:async(url,options)=>{calls.push({url,options});return Response.json(options.method==='GET'&&url.endsWith('/resources')?{resources:[record],principalId:'person',canWrite:true,canPublish:false}:record);}});
 const abort=new AbortController();assert.equal((await service.list(abort.signal)).resources[0].name,'核对');assert.equal(calls[0].options.signal,abort.signal);assert.equal(calls[0].options.credentials,'same-origin');assert.equal(calls[0].options.cache,'no-store');assert.equal(calls[0].options.headers.Authorization,undefined);
 await service.get(record.id);await service.create({key:'method',kind:'method',name:'核对',config:record.draft});await service.save(record.id,{revision:0,name:'核对',config:record.draft});assert.deepEqual(calls.map(x=>x.options.method),['GET','GET','POST','PUT']);assert.equal(calls[3].url,'/metaontoos-platform/ai-api/resources/'+record.id);
 let attempts=0;const conflict=createHttpAiService({fetch:async()=>{attempts++;return Response.json({message:'修订冲突',code:'REVISION_CONFLICT'},{status:409});}});const input={revision:0,name:'保留输入',config:record.draft};await assert.rejects(conflict.save(record.id,input),e=>e.status===409&&e.code==='REVISION_CONFLICT');assert.equal(input.name,'保留输入');assert.equal(attempts,1);
 for(const value of [{}, {...record,revision:-1},{...record,id:'90a44ac1-7e14-4975-aabd-c85a5e128d75'},{...record,draft:{...record.draft,goal:4}},{...record,createdAt:'invalid'},{...record,draft:{...record.draft,assumptions:[]}}])await assert.rejects(createHttpAiService({fetch:async()=>Response.json(value)}).get(record.id),/响应/);
});
test('method editor conversion preserves separate prerequisites, rejects blank entries and computes dirty state',async()=>{
 const {newMethodEdit,methodEditFromResource,methodEditInput,isMethodDirty}=await import('../src/features/ai/editor-model.ts');
 const edit=newMethodEdit();edit.key='compare';edit.name='核对';edit.goal='结论';edit.situations=['资料核对','来源核对'];edit.assumptions=['来源可访问'];assert.equal(isMethodDirty(edit,newMethodEdit()),true);const input=methodEditInput(edit);assert.deepEqual(input.config.situations,['资料核对','来源核对']);
 const record={key:'compare',name:'核对',revision:3,draft:input.config};const loaded=methodEditFromResource(record);loaded.assumptions[0]='修改';assert.equal(record.draft.assumptions[0],'来源可访问');assert.equal(methodEditInput(loaded).revision,3);loaded.assumptions=[''];assert.throws(()=>methodEditInput(loaded));
});
test('unsubmitted method edits survive a centre remount but never transfer to a replacement identity service',async()=>{
 const {createMethodEditStore}=await import('../src/features/ai/edit-session.ts');const store=createMethodEditStore(),owner={},replacement={},value={resource:null,edit:{key:'unsent',name:'未提交输入',description:'',goal:'保留',situations:['核对'],assumptions:['来源']}};
 store.set(owner,value);value.edit.goal='调用方变动';assert.equal(store.get(owner).edit.goal,'保留');const read=store.get(owner);read.edit.assumptions[0]='变动';assert.equal(store.get(owner).edit.assumptions[0],'来源');assert.equal(store.get(replacement),null);store.clear(owner);assert.equal(store.get(owner),null);
});
