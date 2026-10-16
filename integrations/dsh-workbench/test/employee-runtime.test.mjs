import test from 'node:test';
import assert from 'node:assert/strict';
test('native employee directory whitelists only metadata and rejects late identity or aborted catalog responses',async()=>{
 const {createEmployeeRuntimeDirectory}=await import('../src/employee-runtime-directory.ts');
 let generation=1,finish,opened=0;const raw={default:{provider:'personal',model:'model'},groups:[{id:'personal',name:'Personal',endpoint:'secret-endpoint',apiKey:'secret-key',models:[{id:'model',name:'Model',credential:'secret'}]}],failures:[{id:'failed',name:'Failed',message:'secret failure'}]};
 const directory=createEmployeeRuntimeDirectory({catalog:async()=>({ok:true,value:raw}),current:()=>generation===1,openSettings:()=>opened++});
 assert.deepEqual(await directory.models(),{default:{providerId:'personal',modelId:'model'},groups:[{id:'personal',name:'Personal',models:[{id:'model',name:'Model'}]}],unavailableProviders:[{id:'failed',name:'Failed'}]});assert.equal(JSON.stringify(await directory.models()).includes('secret'),false);directory.openSettings();assert.equal(opened,1);
 const late=createEmployeeRuntimeDirectory({catalog:()=>new Promise(r=>finish=r),current:()=>generation===1,openSettings(){}});const request=late.models();generation++;finish({ok:true,value:raw});await assert.rejects(request);generation=1;
 const abort=new AbortController(),pending=late.models(abort.signal);abort.abort();finish({ok:true,value:raw});await assert.rejects(pending);
 await assert.rejects(createEmployeeRuntimeDirectory({catalog:async()=>({ok:false,error:'secret error'}),current:()=>true,openSettings(){}}).models(),e=>!e.message.includes('secret'));
});
