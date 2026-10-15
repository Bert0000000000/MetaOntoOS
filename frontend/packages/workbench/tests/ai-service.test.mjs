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

test('method editor preserves ordered steps and criteria with detached loaded state and rejects invalid step data',async()=>{
 const {newMethodEdit,methodEditFromResource,methodEditInput,isMethodDirty}=await import('../src/features/ai/editor-model.ts');
 const edit={...newMethodEdit(),key:'compare',name:'核对',goal:'形成结论',situations:['核对'],assumptions:['来源'],steps:[{id:'collect',title:'收集',instructions:'收集来源'},{id:'compare',title:'核对',instructions:'核对来源'}],input:'来源资料',output:'差异清单及出处',criteria:['每条结论有依据']};
 const input=methodEditInput(edit);assert.deepEqual(input.config.steps,[{id:'collect',title:'收集',instructions:'收集来源'},{id:'compare',title:'核对',instructions:'核对来源'}]);assert.deepEqual(input.config.steps.map(s=>s.id),['collect','compare']);assert.equal(input.config.output,'差异清单及出处');assert.deepEqual(input.config.criteria,['每条结论有依据']);
 const record={key:'compare',name:'核对',revision:4,draft:input.config},loaded=methodEditFromResource(record);loaded.steps.reverse();loaded.steps[0].instructions='新的核对说明';loaded.criteria[0]='新依据';assert.equal(record.draft.steps[1].instructions,'核对来源');assert.equal(record.draft.criteria[0],'每条结论有依据');assert.equal(isMethodDirty(loaded,methodEditFromResource(record)),true);assert.deepEqual(methodEditInput(loaded).config.steps.map(s=>s.id),['compare','collect']);
 const legacy=methodEditFromResource({...record,draft:{description:'',goal:'结论',situations:['核对'],assumptions:['来源']}});assert.deepEqual(methodEditInput(legacy).config.steps,[]);assert.equal(legacy.input,'');assert.deepEqual(legacy.criteria,[]);
 for(const change of [{steps:[edit.steps[0],edit.steps[0]]},{steps:[{...edit.steps[0],id:'bad id'}]},{steps:[{...edit.steps[0],title:''}]},{steps:[{...edit.steps[0],instructions:''}]},{steps:Array(101).fill(edit.steps[0])},{input:'x'.repeat(4001)},{output:'x'.repeat(4001)},{criteria:['']},{criteria:Array(51).fill('x')}])assert.throws(()=>methodEditInput({...edit,...change}));
});

test('AI HTTP responses normalize known legacy drafts and reject malformed or partial step fields',async()=>{
 const {createHttpAiService}=await import('../src/services/http-ai-service.ts');
 const legacy={description:'',goal:'结论',situations:['核对'],assumptions:['来源']},record={id:'78c6791a-8436-45ca-8043-3f177a34af20',key:'method',kind:'method',name:'核对',revision:0,status:'active',publishedVersion:null,draft:legacy,createdAt:'2026-10-15T00:00:00Z',updatedAt:'2026-10-15T00:00:00Z',createdBy:'person',updatedBy:'person'};
 const full={...legacy,steps:[{id:'collect',title:'收集',instructions:'收集来源'}],input:'来源',output:'结论',criteria:['有出处']};
 const service=createHttpAiService({fetch:async()=>Response.json(record)});assert.deepEqual((await service.get(record.id)).draft,{...legacy,steps:[],input:'',output:'',criteria:[]});assert.equal(record.draft.steps,undefined);
 for(const draft of [{...legacy,steps:[]},{...full,steps:[full.steps[0],full.steps[0]]},{...full,steps:[{...full.steps[0],instructions:42}]},{...full,input:42},{...full,criteria:['']},{...full,unknown:true}])await assert.rejects(createHttpAiService({fetch:async()=>Response.json({...record,draft})}).get(record.id),/响应/);
 const complete=await createHttpAiService({fetch:async()=>Response.json({...record,draft:full})}).get(record.id);assert.equal(complete.draft.steps[0].instructions,'收集来源');
});
test('unsubmitted method edits survive a centre remount but never transfer to a replacement identity service',async()=>{
 const {createMethodEditStore}=await import('../src/features/ai/edit-session.ts');const store=createMethodEditStore(),owner={},replacement={},value={resource:null,edit:{key:'unsent',name:'未提交输入',description:'',goal:'保留',situations:['核对'],assumptions:['来源'],steps:[{id:'collect',title:'收集',instructions:'来源资料'}],input:'资料',output:'结论',criteria:['有依据']}};
 store.set(owner,value);value.edit.goal='调用方变动';assert.equal(store.get(owner).edit.goal,'保留');const read=store.get(owner);read.edit.assumptions[0]='变动';assert.equal(store.get(owner).edit.assumptions[0],'来源');read.edit.steps[0].instructions='变动';read.edit.criteria[0]='变动';assert.equal(store.get(owner).edit.steps[0].instructions,'来源资料');assert.equal(store.get(owner).edit.criteria[0],'有依据');assert.equal(store.get(owner).edit.input,'资料');assert.equal(store.get(owner).edit.output,'结论');assert.equal(store.get(replacement),null);store.clear(owner);assert.equal(store.get(owner),null);
});
for(const mode of ['create','save'])for(const returnWhen of ['pending','settled'])test(`${mode} receipt survives unmount and return ${returnWhen} without repeating a mutation`,async()=>{
 const {createMethodEditStore}=await import('../src/features/ai/edit-session.ts');const {createHttpAiService}=await import('../src/services/http-ai-service.ts');
 const store=createMethodEditStore(),draft={description:'',goal:'用户输入',situations:['核对'],assumptions:['来源'],steps:[{id:'collect',title:'收集',instructions:'保留步骤输入'}],input:'用户输入资料',output:'待核对结论',criteria:['保留判断依据']},record={id:'78c6791a-8436-45ca-8043-3f177a34af20',key:'method',kind:'method',name:'核对',revision:mode==='create'?0:4,status:'active',publishedVersion:null,draft,createdAt:'2026-10-15T00:00:00Z',updatedAt:'2026-10-15T00:00:00Z',createdBy:'person',updatedBy:'person'};
 let release;const gate=new Promise(resolve=>{release=resolve;}),calls=[];const service=createHttpAiService({fetch:async(url,options)=>{calls.push({url,method:options.method});if(options.method!=='GET')await gate;return Response.json(record);}});
 const input={resource:mode==='create'?null:{...record,revision:3},edit:{key:'method',name:'核对',...draft,...(mode==='save'?{revision:3}:{})},conflicted:false};store.set(service,input);
 const write=()=>mode==='create'?service.create({key:'method',kind:'method',name:'核对',config:draft}):service.save(record.id,{revision:3,name:'核对',config:draft});
 const original=store.write(service,write);await Promise.resolve();assert.equal(calls.length,1);assert.equal(store.get(service).pending,true);
 // The editor is gone. A return before settlement sees the same retained input and joins its original write.
 if(returnWhen==='settled'){release();await original;assert.equal(store.get(service).committed.id,record.id);}
 const restored=store.get(service);assert.equal(restored.edit.goal,'用户输入');assert.equal(restored.edit.steps[0].instructions,'保留步骤输入');assert.equal(restored.edit.output,'待核对结论');assert.deepEqual(restored.edit.criteria,['保留判断依据']);assert.equal(restored.edit.revision,mode==='save'?3:undefined);
 store.set(service,{...restored,committed:null}); // A stale React input effect must not erase a successful receipt.
 const resumed=store.write(service,write);if(returnWhen==='pending'){assert.equal(resumed,original);release();}
 const saved=await resumed;assert.equal(saved.id,record.id);assert.equal(store.get(service).pending,false);assert.equal(store.get(service).committed.revision,record.revision);
 assert.equal((await service.get(saved.id)).draft.goal,'用户输入');assert.deepEqual(calls.map(x=>x.method),[mode==='create'?'POST':'PUT','GET']);
});
test('late mutation completion cannot populate a replacement service or overwrite an explicitly discarded edit session',async()=>{
 const {createMethodEditStore}=await import('../src/features/ai/edit-session.ts');const store=createMethodEditStore(),oldService={},replacementService={},value={resource:null,edit:{key:'old',name:'旧输入',description:'',goal:'原目标',situations:['核对'],assumptions:['来源']}};
 let release;const gate=new Promise(resolve=>{release=resolve;});store.set(oldService,value);const pending=store.write(oldService,()=>gate);store.set(replacementService,{...value,edit:{...value.edit,key:'other',goal:'新账号输入'}});
 store.clear(oldService);store.set(oldService,{...value,edit:{...value.edit,key:'new-session',goal:'同账号新会话输入'}});release({id:'old-result',revision:0});await pending;
 assert.equal(store.get(oldService).edit.goal,'同账号新会话输入');assert.equal(store.get(oldService).committed,undefined);assert.equal(store.get(replacementService).edit.goal,'新账号输入');assert.equal(store.get(replacementService).committed,undefined);assert.equal(store.get(replacementService).pending,false);
});
