import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import definition from '../../../frontend/packages/workbench/src/contracts/metaontoos-agent.json' with {type:'json'};
import {registerMetaOntoOSPreset} from '../src/metaontoos-agent-preset.mjs';
import {featureIds,transformPreset} from '../src/dsh-runtime-config.mjs';
import {createOfficialDshAdapter,registerDshRuntimeHost} from '../src/dsh-runtime-host.mjs';

const packageRoot=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(new URL('../.local/package.json',import.meta.url));
const [{Context},{Loader,Group}]=await Promise.all(['@deepseek-ai/cordis','@deepseek-ai/cordis-plugin-loader'].map(name=>import(pathToFileURL(require.resolve(name)).href)));
const standard=()=>({id:'standard',order:1,plugins:[{id:'persona',name:'@deepseek-ai/dsh-persona',config:{prefix:'Native'}},{id:'shell',name:'@deepseek-ai/dsh-tool-pwsh',disabled:{__js:"process.platform !== 'win32'"}},{id:'nested',name:'cordis:group',group:true,isolate:{planMode:true},config:[{id:'plan-mode',name:'@deepseek-ai/dsh-plan-mode',config:{section:'Native plan'}}]}]});
async function fixture(t,{collision=false}={}){
 const ctx=new Context(),definitions=new Map(),disposed=[];let registrations=0,fail=false;
 await ctx.plugin(Loader);
 await ctx.plugin({apply(scope){scope.provide('agentPresets',{defaultId:'standard',async register(config){registrations++;if(fail)throw Error('transient activation');if(definitions.has(config.id))throw Error('Duplicate agent preset');definitions.set(config.id,structuredClone(config));return async()=>{disposed.push(config.id);definitions.delete(config.id);};},async list(){return [...definitions.values()].map(({id,name,description})=>({id,name,description}));}});}});
 const entry={disabled:false,options:{id:'preset-standard',name:'@deepseek-ai/dsh-agent-preset',config:standard()}};
 const editor={entries:()=>[entry,...collision?[{disabled:false,options:{id:'user-metaontoos',name:'@deepseek-ai/dsh-agent-preset',config:{id:'metaontoos',plugins:[]}}}]:[]]};
 await ctx.plugin({apply(scope){scope.provide('configEditor',editor);}});
 const manager=registerMetaOntoOSPreset(ctx,{packageRoot});
 t.after(async()=>{await manager.stop();await ctx.fiber.dispose();});
 return {ctx,entry,manager,definitions,disposed,registrations:()=>registrations,fail:value=>{fail=value;}};
}
test('real Loader declares selectable canonical identity and inherits every raw Standard child except persona',async t=>{
 const f=await fixture(t),before=structuredClone(f.entry.options.config);
 await f.manager.refresh();
 assert.deepEqual(await f.ctx.agentPresets.list(),[{id:'metaontoos',name:'HuntianOS',description:definition.description}]);
 const next=f.definitions.get('metaontoos');
 assert.deepEqual(next.plugins.slice(1),before.plugins.slice(1));
 assert.ok(next.plugins[0].config.prefix.includes(definition.employee.instructions));
 assert.deepEqual(f.entry.options.config,before);
 assert.equal(f.ctx.agentPresets.defaultId,'standard');
 assert.equal(f.manager.entries().length,1);
 assert.equal(f.manager.entries()[0].fiber.state,2);
 assert.equal([...f.ctx.loader.entries()].length,0,'Owned subtree must not replace another Host subtree');
});
test('policy baseline survives cloning and repeated reconciliation, while Standard refresh updates the owned declaration',async t=>{
 const f=await fixture(t),flags=Object.fromEntries(featureIds.map(id=>[id,true]));flags.agentTeams=false;flags.shell=false;
 f.entry.options.config=transformPreset(f.entry.options.config,{version:1,flags},'file:///policy.mjs');
 await f.manager.refresh();const next=f.definitions.get('metaontoos');
 assert.deepEqual(transformPreset(next,{version:1,flags},'file:///policy.mjs'),next);
 await f.manager.refresh();assert.equal(f.registrations(),1);
 f.entry.options.config.plugins.splice(1,0,{id:'new-native-row',name:'cordis:group',group:true,config:[]});
 await f.manager.refresh();assert.equal(f.registrations(),2);assert.ok(f.definitions.get('metaontoos').plugins.some(row=>row.id==='new-native-row'));
 await f.manager.stop();assert.equal(f.definitions.has('metaontoos'),false);
});
test('user declarations and foreign registry definitions with the same identity are never replaced',async t=>{
 const unavailable={id:'metaontoos',managed:false,ready:false};
 const a=await fixture(t,{collision:true});assert.deepEqual(a.manager.status(),unavailable);await assert.rejects(a.manager.refresh(),/conflict/i);assert.equal(a.registrations(),0);assert.deepEqual(a.manager.status(),unavailable);
 const b=await fixture(t);b.definitions.set('metaontoos',{id:'metaontoos',name:'User',plugins:[]});await assert.rejects(b.manager.refresh(),/conflict/i);assert.equal(b.definitions.get('metaontoos').name,'User');assert.deepEqual(b.manager.status(),unavailable);
});
test('ownership status rejects Standard drift, lost tree and failed live configuration reads without throwing',async t=>{
 const f=await fixture(t);assert.deepEqual(f.manager.status(),{id:'metaontoos',managed:false,ready:false});
 await f.manager.refresh();assert.deepEqual(f.manager.status(),{id:'metaontoos',managed:true,ready:true});
 f.entry.options.config.plugins.push({id:'new-native',name:'cordis:group',group:true,config:[]});
 assert.deepEqual(f.manager.status(),{id:'metaontoos',managed:true,ready:false});
 await f.manager.refresh();assert.deepEqual(f.manager.status(),{id:'metaontoos',managed:true,ready:true});
 const editor=f.ctx.get('configEditor'),read=editor.entries;
 editor.entries=()=>[...read(),{disabled:true,options:{id:'user-preset',name:'@deepseek-ai/dsh-agent-preset',config:{id:'metaontoos',plugins:[]}}}];
 assert.deepEqual(f.manager.status(),{id:'metaontoos',managed:false,ready:false},'Even a disabled same-ID user declaration marks ownership ambiguous');
 editor.entries=()=>{throw Error('private config detail');};
 assert.deepEqual(f.manager.status(),{id:'metaontoos',managed:false,ready:false});editor.entries=read;
 await f.manager.entries()[0].fiber.dispose();assert.deepEqual(f.manager.status(),{id:'metaontoos',managed:false,ready:false});
 await f.manager.stop();assert.deepEqual(f.manager.status(),{id:'metaontoos',managed:false,ready:false});
});
test('a resolved native persona module is replaced in place without losing any sibling rows',async t=>{
 const f=await fixture(t);f.entry.options.config.plugins[0].name=pathToFileURL(require.resolve('@deepseek-ai/dsh-persona')).href;
 await f.manager.refresh();const next=f.definitions.get('metaontoos');
 assert.equal(next.plugins.length,f.entry.options.config.plugins.length);
 assert.ok(next.plugins[0].config.prefix.includes(definition.employee.instructions));
 assert.deepEqual(next.plugins.slice(1),f.entry.options.config.plugins.slice(1));
});
test('failed declaration activation can retry, refreshes serialize, and stopped owners cannot re-register',async t=>{
 const f=await fixture(t);f.fail(true);await assert.rejects(f.manager.refresh(),/activation/i);
 assert.deepEqual(f.manager.status(),{id:'metaontoos',managed:false,ready:false});
 f.fail(false);await Promise.all([f.manager.refresh(),f.manager.refresh()]);assert.equal(f.definitions.get('metaontoos').id,'metaontoos');assert.equal(f.registrations(),2);
 await f.manager.stop();await assert.rejects(f.manager.refresh(),/stopped/i);assert.equal(f.definitions.has('metaontoos'),false);
});

test('real native registry activates a scoped persona, offers a lease and rebuilds the identity after cold restart',async()=>{
 const [{default:Registry},{default:SystemPrompt}]=await Promise.all(['@deepseek-ai/dsh-agent-preset-registry','@deepseek-ai/dsh-system-prompt'].map(name=>import(pathToFileURL(require.resolve(name)).href)));
 for(let restart=0;restart<2;restart++){
  const ctx=new Context();ctx.baseUrl=new URL('../.local/package.json',import.meta.url).href;let manager;
  try{
   await ctx.plugin(Loader,{baseUrl:new URL('../.local/package.json',import.meta.url).href});
   ctx.loader.builtins.group=Group;
   await ctx.plugin({apply(scope){scope.provide('sessionProjections',{register:()=>{}});}});
   // 0.2.3 agent-preset-registry also injects 'agents'; this focused registry fixture does not run real Agents.
   await ctx.plugin({apply(scope){scope.provide('agents',{});}});
   await ctx.plugin(SystemPrompt,{personaPrefix:'Deployment persona'});
   await ctx.plugin(Registry,{default:'standard'});
   const native={id:'standard',plugins:[{id:'persona',name:'@deepseek-ai/dsh-persona',config:{prefix:'Native',includeRuntimeContext:false}},{id:'native',name:'cordis:group',group:true,config:[]}]};
   await ctx.plugin({apply(scope){scope.provide('configEditor',{entries:()=>[{disabled:false,options:{id:'preset-standard',name:'@deepseek-ai/dsh-agent-preset',config:native}}]});}});
   manager=registerMetaOntoOSPreset(ctx,{packageRoot});await manager.refresh();
   const roster=await ctx.agentPresets.remoteExportList();
   assert.equal(JSON.stringify(roster).includes('HuntianOS'),true);
   assert.equal(ctx.agentPresets.defaultId,'standard');
   const inventory=await ctx.agentPresets.compositionInventory();
   assert.equal(inventory.find(p=>p.id==='metaontoos').broken,undefined);
   const lease=await ctx.agentPresets.acquireScope('metaontoos');
   try{
    const prompt=await ctx.systemPrompt.assemble({scope:lease.key});
    const persona=prompt.sections.find(section=>section.text.includes(definition.employee.instructions));assert.ok(persona,'The real scoped prompt receives the canonical instructions');
    const employee=definition.employee,ordered=[employee.role,...employee.responsibilities,employee.instructions,...employee.boundaries,employee.inputRequirements,employee.outputRequirements,...employee.skills.flatMap(skill=>[skill.name,skill.description,skill.content])];
    let position=-1;
    for(const fragment of ordered){const next=persona.text.indexOf(fragment,position+1);assert.ok(next>position,`The real scoped persona must contain the canonical section in order: ${fragment.slice(0,50)}`);position=next;}
    assert.equal(manager.entries()[0].options.config.plugins[0].config.includeRuntimeContext,false,'The native runtime-context policy survives persona replacement');
   }finally{await lease[Symbol.asyncDispose]();}
   await manager.stop();assert.equal((await ctx.agentPresets.list()).length,0);
  }finally{await manager?.stop();await ctx.fiber.dispose();}
 }
});

test('published adapter audits the owned native declaration and repairs Standard composition drift',async t=>{
 const f=await fixture(t),flags=Object.fromEntries(featureIds.map(id=>[id,true]));flags.agentTeams=false;
 const published={version:3,flags};
 const log={disabled:false,options:{id:'session-log',name:'@deepseek-ai/dsh-session-log-deepseek'}},editor=f.ctx.get('configEditor');
 editor.entries=()=>[f.entry,log];editor.edit=async(entry,change)=>{entry.options.config=change(entry.options.config);};
 const registry=f.ctx.get('agentPresets');
 registry.compositionInventory=async()=>[f.entry.options.config,f.definitions.get('metaontoos')].filter(Boolean).map(p=>({id:p.id,rows:[{moduleName:p.plugins.at(-1).name,enabled:true,fiberState:2}]}));
 registry.acquireScope=async()=>({key:{},async [Symbol.asyncDispose](){}});
 await f.ctx.plugin({apply(scope){scope.provide('settings',{describe:()=>[{ns:'session-log',revision:0,value:{enabled:true}}]});scope.provide('tools',{schemas:()=>[]});}});
 const adapter=createOfficialDshAdapter(f.ctx,{packageRoot,presetManager:f.manager});
 assert.deepEqual(adapter.presetStatus(),{id:'metaontoos',managed:false,ready:false});
 await adapter.apply(published);
 assert.deepEqual(adapter.presetStatus(),{id:'metaontoos',managed:true,ready:true});
 assert.ok(await adapter.verify(published),'Owned declaration must be included in exact composition inventory accounting');
 f.entry.options.config.plugins.unshift({id:'fresh-native',name:'cordis:group',group:true,config:[]});
 assert.deepEqual(adapter.presetStatus(),{id:'metaontoos',managed:true,ready:false});
 assert.equal(await adapter.verify(published),null,'A changed raw Standard composition invalidates the native readback');
 await adapter.apply(published);assert.ok(await adapter.verify(published));
 assert.deepEqual(f.definitions.get('metaontoos').plugins.filter(row=>row.id!=='persona'),f.entry.options.config.plugins.filter(row=>row.id!=='persona'));
 const inventory=registry.compositionInventory;registry.compositionInventory=async()=>(await inventory()).map(preset=>preset.id==='metaontoos'?{...preset,id:'foreign'}:preset);
 await assert.rejects(adapter.verify(published),/Preset activation failed/,'Equal roster counts cannot hide a missing owned identity');
});

test('Host bootstrap makes the native preset visible while published configuration is unavailable',async t=>{
 const f=await fixture(t);let handler;
 await f.ctx.plugin({apply(scope){scope.provide('webServer',{port:3103,register:options=>{handler=options.handler;return ()=>{};}});scope.provide('connection',{requestRejection:()=>undefined});}});
 const controller=registerDshRuntimeHost(f.ctx,{packageRoot,config:null,intervalMs:60000});
 const deadline=Date.now()+2000;
 while(controller.status().status==='not-connected'&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,5));
 assert.equal(controller.status().status,'error','No policy receipt is invented during outage');
 assert.equal(f.definitions.get('metaontoos')?.name,'HuntianOS');
 const res={writeHead(status){this.status=status;},end(body){this.body=JSON.parse(body);}};
 await handler({url:'/metaontoos-platform/dsh-runtime',method:'GET',headers:{}},res);
 assert.equal(res.status,200);assert.deepEqual(res.body.metaontoosPreset,{id:'metaontoos',managed:true,ready:true});
});
test('adapter owner projection fails closed and whitelists only trusted public status fields',()=>{
 const ctx={};
 assert.deepEqual(createOfficialDshAdapter(ctx,{packageRoot}).presetStatus(),{id:'metaontoos',managed:false,ready:false});
 const adapter=createOfficialDshAdapter(ctx,{packageRoot,presetManager:{status:()=>{throw Error('private credentials');}}});
 assert.deepEqual(adapter.presetStatus(),{id:'metaontoos',managed:false,ready:false});
 const whitelist=createOfficialDshAdapter(ctx,{packageRoot,presetManager:{status:()=>({id:'metaontoos',managed:true,ready:true,secret:'private'})}});
 assert.deepEqual(whitelist.presetStatus(),{id:'metaontoos',managed:true,ready:true});
});
