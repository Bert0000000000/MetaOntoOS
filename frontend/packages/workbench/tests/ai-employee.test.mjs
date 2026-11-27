import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {compileFunction} from 'node:vm';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {employeeComponentDriver,employeeComponent,employeeButton,deferredEmployeeResult} from './employee-component-driver.mjs';
const employeeFixture=(id,name=id)=>({id,key:id,kind:'employee',name,revision:0,status:'active',publishedVersion:null,draft:{description:'',role:'',responsibilities:[],instructions:'',useCases:[],boundaries:[],inputRequirements:'',outputRequirements:'',provider:{mode:'initiator-default'},skills:[],allowedTools:[]},createdAt:'2026-10-16T00:00:00Z',updatedAt:'2026-10-16T00:00:00Z',createdBy:'person',updatedBy:'person'});
const directory={models:async()=>({default:null,groups:[],unavailableProviders:[]}),openWorkbench(){}};
const builtinElement=hub=>employeeComponent(hub.tree,'BuiltinEmployee');
const builtinProps=async runtimeDirectory=>{const driver=employeeComponentDriver(),hub=driver.mount(driver.AiHubPage,{service:{},runtime:runtimeDirectory}),element=builtinElement(hub);assert.ok(element,'AI center exposes its builtin independent of employee database');return {driver,hub,element};};
test('builtin employee displays canonical read-only capabilities and prevents duplicate start clicks',async()=>{
 const definition=JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../src/contracts/metaontoos-agent.json',import.meta.url),'utf8')),start=deferredEmployeeResult(),calls=[];
 const runtimeDirectory={...directory,presets:async()=>[{id:'metaontoos',name:'HuntianOS',description:definition.description,config:definition.employee,available:true}],startPreset:id=>{calls.push(id);return start.promise;}};
 const {driver,element}=await builtinProps(runtimeDirectory),builtin=driver.mount(element.type,element.props);await builtin.flush();
 const text=JSON.stringify(builtin.tree);for(const label of ['平台内置','HuntianOS','企业本体分析与决策助手','沿用发起人的个人模型配置','职责','指令','技能','边界','输出要求'])assert.ok(text.includes(label),label);
 assert.equal(text.includes('保存草稿'),false);assert.equal(text.includes('发布版本'),false);
 const action=employeeButton(builtin.tree,'开始对话');assert.ok(action);action.props.onClick();action.props.onClick();await builtin.flush();assert.deepEqual(calls,['metaontoos']);start.resolve();await builtin.flush();assert.equal(employeeButton(builtin.tree,'开始对话').props.disabled,false);builtin.unmount();
});
test('builtin employee stays unavailable without runtime support and hides failures and stale identity results',async()=>{
 const first=await builtinProps(directory),missing=first.driver.mount(first.element.type,first.element.props);await missing.flush();assert.equal(employeeButton(missing.tree,'开始对话').props.disabled,true);assert.ok(JSON.stringify(missing.tree).includes('不可用'));missing.unmount();
 const late=deferredEmployeeResult(),runtimeA={...directory,presets:()=>late.promise,startPreset:async()=>{}},testCase=await builtinProps(runtimeA),builtin=testCase.driver.mount(testCase.element.type,testCase.element.props);await builtin.flush();
 builtin.render({runtime:{...directory,presets:async()=>{throw Error('secret catalog');},startPreset:async()=>{}}});await builtin.flush();late.resolve([{id:'metaontoos',available:true}]);await builtin.flush();assert.equal(employeeButton(builtin.tree,'开始对话').props.disabled,true);assert.equal(JSON.stringify(builtin.tree).includes('secret'),false);builtin.unmount();
});
test('builtin start failures remain retryable without leaking host errors or replacing self-created edits',async()=>{
 const definition=JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../src/contracts/metaontoos-agent.json',import.meta.url),'utf8')),saved=employeeFixture('A'),service={list:async()=>({resources:[saved],principalId:'person',canWrite:true,nextCursor:null}),get:async()=>saved};
 const runtimeDirectory={...directory,presets:async()=>[{id:'metaontoos',name:'HuntianOS',description:definition.description,config:definition.employee,available:true}],startPreset:async()=>{throw Error('secret host');}},state=await employeeWorkspace(service,runtimeDirectory);
 state.view().onSelect(saved);await state.workspace.flush();const edit=structuredClone(state.view().session.edit);edit.name='正在编辑';state.view().onEdit(edit);await state.workspace.flush();
 const entry=await builtinProps(runtimeDirectory),builtin=entry.driver.mount(entry.element.type,entry.element.props);await builtin.flush();employeeButton(builtin.tree,'开始对话').props.onClick();await builtin.flush();assert.equal(JSON.stringify(builtin.tree).includes('secret'),false);assert.ok(JSON.stringify(builtin.tree).includes('启动失败'));assert.equal(employeeButton(builtin.tree,'开始对话').props.disabled,false);assert.equal(state.view().session.edit.name,'正在编辑');builtin.unmount();state.workspace.unmount();
});
test('a preset removed after initial roster disables the builtin following failed start',async()=>{
 const definition=JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../src/contracts/metaontoos-agent.json',import.meta.url),'utf8'));let available=true;
 const runtimeDirectory={...directory,presets:async()=>[{id:'metaontoos',name:'HuntianOS',description:definition.description,config:definition.employee,available,message:available?undefined:'当前预设不可用'}],startPreset:async()=>{available=false;throw Error('preset removed');}};
 const entry=await builtinProps(runtimeDirectory),builtin=entry.driver.mount(entry.element.type,entry.element.props);await builtin.flush();employeeButton(builtin.tree,'开始对话').props.onClick();await builtin.flush();assert.equal(employeeButton(builtin.tree,'开始对话').props.disabled,true);assert.ok(JSON.stringify(builtin.tree).includes('当前预设不可用'));builtin.unmount();
});
async function employeeWorkspace(service,runtimeDirectory=directory,runtime=employeeComponentDriver()){const hub=runtime.mount(runtime.AiHubPage,{service,runtime:runtimeDirectory}),workspaceElement=employeeComponent(hub.tree,'EmployeeWorkspace');assert.ok(workspaceElement);const workspace=runtime.mount(workspaceElement.type,workspaceElement.props);await workspace.flush();return {runtime,workspace,view:()=>workspace.tree.props};}

test('actual employee model configuration action returns to the workbench and restores unsaved input on return',async()=>{
 const saved=employeeFixture('A'),navigation=[],writes=[],service={list:async()=>({resources:[saved],principalId:'person',canWrite:true,canPublish:true,canManage:true,nextCursor:null}),get:async()=>structuredClone(saved),save:async()=>writes.push('save'),create:async()=>writes.push('create')};
 const runtimeDirectory={models:async()=>({default:{providerId:'own',modelId:'model'},groups:[{id:'own',name:'Own provider',models:[{id:'model',name:'Own model'}]}],unavailableProviders:[]}),openWorkbench(){navigation.push('metaontoos-home');}};
 const first=await employeeWorkspace(service,runtimeDirectory);first.view().onSelect(saved);await first.workspace.flush();const edit=structuredClone(first.view().session.edit);edit.name='未保存员工';edit.config.instructions='保留完整指令';edit.config.provider={mode:'named',providerId:'own',modelId:'model'};first.view().onEdit(edit);await first.workspace.flush();
 const detail=first.runtime.mount(first.runtime.EmployeeDetail,first.view()),editorElement=employeeComponent(detail.tree,'EmployeeEditor');const editor=first.runtime.mount(editorElement.type,editorElement.props);await editor.flush();
 const action=employeeButton(editor.tree,'前往工作台配置模型');assert.ok(action,'Employee must expose truthful workbench navigation instead of claiming to open settings');assert.ok(JSON.stringify(editor.tree).includes('左侧栏原生“设置”'));action.props.onClick();assert.deepEqual(navigation,['metaontoos-home']);editor.unmount();detail.unmount();first.workspace.unmount();
 const restored=await employeeWorkspace(service,runtimeDirectory,first.runtime);assert.deepEqual(restored.view().session.edit,edit);assert.equal(restored.view().session.resource.id,'A');assert.deepEqual(writes,[]);restored.workspace.unmount();
});

for(const command of ['publish','status'])test(`actual workspace ${command} failure followed by edit and Save sends corrected draft only`,async()=>{
 const saved=employeeFixture('A'),calls=[];const service={list:async()=>({resources:[saved],principalId:'person',canWrite:true,canPublish:true,canManage:true,nextCursor:null}),get:async()=>structuredClone(saved),publish:async()=>{calls.push('publish');throw Error('INCOMPLETE_EMPLOYEE');},setStatus:async()=>{calls.push('status');throw Error('status rejected');},save:async(id,input)=>{calls.push('save');assert.equal(id,'A');assert.equal(input.config.role,'已补全角色');assert.deepEqual(input.config.responsibilities,['新职责']);saved.draft=structuredClone(input.config);saved.revision++;return structuredClone(saved);}};
 const {workspace,view}=await employeeWorkspace(service);view().onSelect(saved);await workspace.flush();view().onCommand(command);await workspace.flush();assert.ok(view().session.error);
 const edit=structuredClone(view().session.edit);edit.config.role='已补全角色';edit.config.responsibilities=['新职责'];view().onEdit(edit);await workspace.flush();view().onSave();await workspace.flush();assert.deepEqual(calls,[command,'save']);assert.equal(view().session.resource.draft.role,'已补全角色');assert.equal(view().session.command,undefined);workspace.unmount();
});

for(const intervening of ['edit','save'])test(`actual delayed selection cannot replace employee A after an intervening ${intervening}`,async()=>{
 const a=employeeFixture('A'),b=employeeFixture('B'),selection=deferredEmployeeResult(),saveResult=deferredEmployeeResult();let selectReads=0;
 const service={list:async()=>({resources:[a,b],principalId:'person',canWrite:true,canPublish:true,canManage:true,nextCursor:null}),get:async id=>id==='B'?(selectReads++,selection.promise):structuredClone(a),save:async()=>saveResult.promise};
 const {workspace,view}=await employeeWorkspace(service);view().onSelect(a);await workspace.flush();view().onSelect(b);await workspace.flush();assert.equal(selectReads,1);
 const edit=structuredClone(view().session.edit);edit.name='A new unsaved input';view().onEdit(edit);await workspace.flush();if(intervening==='save'){view().onSave();await workspace.flush();assert.equal(view().session.pending,true);}
 selection.resolve(b);await workspace.flush();assert.equal(view().session.resource.id,'A');assert.equal(view().session.edit.name,'A new unsaved input');
 if(intervening==='save'){a.name=edit.name;a.revision++;saveResult.resolve(structuredClone(a));await workspace.flush();assert.equal(view().session.resource.id,'A');assert.equal(view().session.resource.name,edit.name);}
 workspace.unmount();
});

test('actual detail resets outstanding history state on employee change and rejects the old response',async()=>{
 const runtime=employeeComponentDriver(),a=employeeFixture('A'),b=employeeFixture('B'),old=deferredEmployeeResult(),next=deferredEmployeeResult(),calls=[];
 const session=r=>({resource:r,edit:{key:r.key,name:r.name,revision:r.revision,config:structuredClone(r.draft)}}),service={versions:async(id,signal)=>{calls.push({id,signal});return id==='A'?old.promise:next.promise;}};
 const props={session:session(a),catalog:{canWrite:true,canPublish:true,canManage:true},service,runtime:directory,onEdit(){},onSave(){},onCommand(){},onReadLatest(){},onBack(){}};
 const detail=runtime.mount(runtime.EmployeeDetail,props);employeeButton(detail.tree,'查看版本历史').props.onClick();await detail.flush();assert.equal(employeeButton(detail.tree,'查看版本历史').props.disabled,true);
 detail.render({...props,session:session(b)});await detail.flush();assert.equal(calls[0].signal.aborted,true);assert.equal(employeeButton(detail.tree,'查看版本历史').props.disabled,false,'B history must not inherit A busy state');employeeButton(detail.tree,'查看版本历史').props.onClick();await detail.flush();assert.equal(calls[1].id,'B');
 old.resolve({versions:[{resourceId:'A',version:1,name:'A old response',at:a.createdAt,actorId:'person',config:a.draft}],nextCursor:'old.cursor'});await detail.flush();assert.equal(employeeButton(detail.tree,'查看版本历史').props.disabled,true,'A finalizer cannot clear B loading state');next.resolve({versions:[{resourceId:'B',version:1,name:'B history',at:b.createdAt,actorId:'person',config:b.draft}],nextCursor:null});await detail.flush();assert.equal(employeeButton(detail.tree,'查看版本历史').props.disabled,false);const history=JSON.stringify(detail.tree);assert.ok(history.includes('B history'));assert.equal(history.includes('A old response'),false);detail.unmount();
});
test('employee edits and single-flight receipts survive remount without late writes crossing discarded or identity sessions',async()=>{
 const {createEmployeeEditStore,newEmployeeEdit}=await import('../src/features/ai/employees/employee-edit-session.ts');
 const store=createEmployeeEditStore(),owner={},other={},edit=newEmployeeEdit();edit.name='未保存';store.set(owner,{resource:null,edit});edit.name='changed caller';assert.equal(store.get(owner).edit.name,'未保存');assert.equal(store.get(other),null);
 let finish;const gate=new Promise(r=>finish=r),run=store.write(owner,()=>gate);assert.equal(store.write(owner,()=>{throw Error('duplicate');}),run);assert.equal(store.get(owner).pending,true);
 const receipt={kind:'employee',id:'receipt',revision:0};finish(receipt);await run;store.set(owner,{resource:null,edit:newEmployeeEdit()});assert.equal(store.get(owner).committed.id,'receipt');assert.equal((await store.write(owner,()=>{throw Error('repeat');})).id,'receipt');
 store.clear(owner);let late;store.set(owner,{resource:null,edit:newEmployeeEdit()});const old=store.write(owner,()=>new Promise(r=>late=r));await Promise.resolve();store.clear(owner);const next=newEmployeeEdit();next.name='新身份输入';store.set(owner,{resource:null,edit:next});late(receipt);await old;assert.equal(store.get(owner).edit.name,'新身份输入');assert.equal(store.get(owner).committed,undefined);assert.equal(store.get(other),null);
});
test('actual employee hub defaults to employee and renders four primary areas without requests in SSR',async()=>{
 const require=createRequire(import.meta.url),integrationRequire=createRequire(new URL('../../../../integrations/dsh-workbench/package.json',import.meta.url));
 const result=integrationRequire('esbuild').buildSync({stdin:{contents:`export * from './features/ai/AiHubPage.tsx'; export * from './features/ai/employees/EmployeeDetail.tsx'; export * from './ui/WorkbenchUI.tsx';`,resolveDir:fileURLToPath(new URL('../src',import.meta.url)),loader:'tsx'},bundle:true,platform:'node',format:'cjs',write:false,external:['react'],loader:{'.css':'empty'}});
 const compiled={exports:{}};compileFunction(result.outputFiles[0].text,['require','module','exports'])(require,compiled,compiled.exports);
 const {createHttpAiService}=await import('../src/services/http-ai-service.ts');
 const text=renderToStaticMarkup(React.createElement(compiled.exports.WorkbenchUIProvider,{value:{Button:'button',Input:'input',Modal:'dialog',Icon:'span'}},React.createElement(compiled.exports.AiHubPage,{service:createHttpAiService({fetch:async()=>{throw Error('SSR must not send requests');}}),runtime:{models:async()=>({default:null,groups:[],unavailableProviders:[]}),openWorkbench(){}},knowledge:{list:async()=>({items:[],pagination:{page:1,pageSize:20,total:0,totalPages:1},hiddenFields:[]}),ingest:async()=>{throw Error('SSR must not send requests');},search:async()=>({items:[],hiddenFields:[]}),similar:async()=>({items:[],model:'fake',dimension:4,metric:'cosine',hiddenFields:[]})}})));
 for(const label of ['数字员工','知识库','A2A / MCP 连接','任务与测评'])assert.ok(text.includes(label));
 assert.equal((text.match(/data-ai-area=/g)||[]).length,4);assert.equal(text.includes('智能资源类型'),false);assert.ok(text.includes('data-ai-area="employees" aria-current="page"'));
 assert.match(text,/<div[^>]+class="moo-ai-root"[^>]+data-testid="ai-frontend"[^>]+data-metaontoos-main="AI"/);
 assert.match(text,/<main[^>]+class="moo-ai-page moo-employee-page"[^>]+data-metaontoos-scroll="true"/,'the actual scrollport retains its host contract');
 const r=employeeFixture('A'),props={session:{resource:r,edit:{key:r.key,name:r.name,revision:r.revision,config:r.draft}},catalog:{canWrite:true,canPublish:true,canManage:true},service:{},runtime:directory,onEdit(){},onSave(){},onCommand(){},onReadLatest(){},onBack(){}};
 const detail=renderToStaticMarkup(React.createElement(compiled.exports.WorkbenchUIProvider,{value:{Button:'button',Input:'input',Modal:'dialog',Icon:'span'}},React.createElement(compiled.exports.EmployeeDetail,props)));
 assert.match(detail,/<article[^>]+class="moo-ai-detail"[^>]+data-testid="ai-employee-detail"[^>]+data-metaontoos-input-bounds="true"/,'employee detail owns the horizontal input bounds');
});
test('employee HTTP decoder accepts safe employee snapshots and strictly resolves matching fixed version',async()=>{
 const {createHttpAiService}=await import('../src/services/http-ai-service.ts');
 const config={description:'',role:'x',responsibilities:['x'],instructions:'',useCases:[],boundaries:[],inputRequirements:'',outputRequirements:'',provider:{mode:'initiator-default'},skills:[],allowedTools:[],ontology:{modelId:'local-ontology',version:'23.1'}};
 const id='78c6791a-8436-45ca-8043-3f177a34af20',record={id,key:'employee',kind:'employee',name:'核对员',revision:1,status:'active',publishedVersion:1,draft:config,createdAt:'2026-10-16T00:00:00Z',updatedAt:'2026-10-16T00:00:00Z',createdBy:'person',updatedBy:'person'},version={resourceId:id,kind:'employee',name:record.name,version:1,config,at:record.createdAt,actorId:'person'};
 const seen=[],service=createHttpAiService({fetch:async url=>{seen.push(url);return Response.json(url.endsWith('/versions/1')?version:record);}});
 assert.deepEqual(await service.get(id),record);assert.deepEqual(await service.resolvePublishedVersion(id,1),version);assert.ok(seen[1].endsWith('/versions/1'));
 for(const bad of [{...version,version:2},{...version,resourceId:'other'},{...version,kind:'bogus'},{...version,config:{...config,provider:{mode:'named',providerId:'p',modelId:'m',endpoint:'bad'}}}])await assert.rejects(createHttpAiService({fetch:async()=>Response.json(bad)}).resolvePublishedVersion(id,1));
});
