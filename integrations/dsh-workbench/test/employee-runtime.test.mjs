import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const definition=JSON.parse(await readFile(new URL('../../../frontend/packages/workbench/src/contracts/metaontoos-agent.json',import.meta.url),'utf8'));

test('builtin employee uses canonical config and native availability while discarding remote secrets',async()=>{
 const {createEmployeeRuntimeDirectory}=await import('../src/employee-runtime-directory.ts');
 let roster={ok:true,value:{presets:[{id:'standard',isDefault:true},{id:'metaontoos',isDefault:false,name:'remote name',description:'secret description',apiKey:'secret'}]}};
 const directory=createEmployeeRuntimeDirectory({catalog:async()=>null,presetCatalog:async()=>roster,startPreset(){},current:()=>true,openWorkbench(){}});
 const [preset]=await directory.presets();assert.equal(preset.id,'metaontoos');assert.equal(preset.name,'MetaOntoOS');assert.equal(preset.available,true);assert.deepEqual(preset.config,definition.employee);assert.equal(JSON.stringify(preset).includes('secret'),false);
 preset.config.role='caller mutation';assert.equal((await directory.presets())[0].config.role,definition.employee.role);
 for(const presets of [[],[{id:'other',isDefault:true}],[{id:'metaontoos',isDefault:false,broken:'secret error'}],[{id:'metaontoos',isDefault:false},{id:'metaontoos',isDefault:false}],[{id:'metaontoos',isDefault:false,broken:42}]]){roster={ok:true,value:{presets}};const [missing]=await directory.presets();assert.equal(missing.available,false);assert.equal(JSON.stringify(missing).includes('secret'),false);}
 roster={ok:false,error:'secret token'};assert.equal((await directory.presets())[0].available,false);
});

test('builtin preset requests reject aborted and late identity responses including catalog failures',async()=>{
 const {createEmployeeRuntimeDirectory}=await import('../src/employee-runtime-directory.ts');let active=true,finish,fail;
 const directory=createEmployeeRuntimeDirectory({catalog:async()=>null,presetCatalog:()=>new Promise((resolve,reject)=>{finish=resolve;fail=reject;}),startPreset(){},current:()=>active,openWorkbench(){}});
 const late=directory.presets();active=false;finish({ok:true,value:{presets:[{id:'metaontoos',isDefault:false}]}});await assert.rejects(late);active=true;
 const abort=new AbortController(),cancelled=directory.presets(abort.signal);abort.abort();fail(Error('secret error'));await assert.rejects(cancelled,e=>!e.message.includes('secret'));
});

test('builtin starts validate latest roster, reject unknown IDs and failures, deduplicate starts and reject identity changes',async()=>{
 const {createEmployeeRuntimeDirectory}=await import('../src/employee-runtime-directory.ts');let active=true,broken=false,finish,starts=0;
 const directory=createEmployeeRuntimeDirectory({catalog:async()=>null,presetCatalog:async()=>({ok:true,value:{presets:[{id:'metaontoos',isDefault:false,...(broken?{broken:'secret broken'}:{})}]}}),startPreset:id=>{assert.equal(id,'metaontoos');starts++;return new Promise(r=>finish=r);},current:()=>active,openWorkbench(){}});
 await assert.rejects(directory.startPreset('standard'));assert.equal(starts,0);broken=true;await assert.rejects(directory.startPreset('metaontoos'),e=>!e.message.includes('secret'));assert.equal(starts,0);broken=false;
 const first=directory.startPreset('metaontoos'),second=directory.startPreset('metaontoos');await Promise.resolve();await Promise.resolve();assert.equal(starts,1);finish();await Promise.all([first,second]);
 const changed=directory.startPreset('metaontoos');await Promise.resolve();await Promise.resolve();active=false;finish();await assert.rejects(changed);active=true;
 const failure=createEmployeeRuntimeDirectory({catalog:async()=>null,presetCatalog:async()=>({ok:true,value:{presets:[{id:'metaontoos',isDefault:false}]}}),startPreset(){throw Error('secret start');},current:()=>true,openWorkbench(){}});await assert.rejects(failure.startPreset('metaontoos'),e=>!e.message.includes('secret'));
});
test('native employee directory whitelists only metadata and rejects late identity or aborted catalog responses',async()=>{
 const {createEmployeeRuntimeDirectory}=await import('../src/employee-runtime-directory.ts');
 let generation=1,finish,opened=0;const raw={default:{provider:'personal',model:'model'},groups:[{id:'personal',name:'Personal',endpoint:'secret-endpoint',apiKey:'secret-key',models:[{id:'model',name:'Model',credential:'secret'}]}],failures:[{id:'failed',name:'Failed',message:'secret failure'}]};
 const directory=createEmployeeRuntimeDirectory({catalog:async()=>({ok:true,value:raw}),current:()=>generation===1,openWorkbench:()=>opened++});
 assert.deepEqual(await directory.models(),{default:{providerId:'personal',modelId:'model'},groups:[{id:'personal',name:'Personal',models:[{id:'model',name:'Model'}]}],unavailableProviders:[{id:'failed',name:'Failed'}]});assert.equal(JSON.stringify(await directory.models()).includes('secret'),false);directory.openWorkbench();assert.equal(opened,1);
 const late=createEmployeeRuntimeDirectory({catalog:()=>new Promise(r=>finish=r),current:()=>generation===1,openWorkbench(){}});const request=late.models();generation++;finish({ok:true,value:raw});await assert.rejects(request);generation=1;
 const abort=new AbortController(),pending=late.models(abort.signal);abort.abort();finish({ok:true,value:raw});await assert.rejects(pending);
 await assert.rejects(createEmployeeRuntimeDirectory({catalog:async()=>({ok:false,error:'secret error'}),current:()=>true,openWorkbench(){}}).models(),e=>!e.message.includes('secret'));
});
