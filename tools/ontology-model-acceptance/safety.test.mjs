import test from 'node:test';
import assert from 'node:assert/strict';
import {guardPlan,guardEffective,guardProcess,guardCheckout,freePort} from './safety.mjs';
const runtime={postgres:{id:'pg',imageId:'pg-image',mounts:[{name:'pg-volume',destination:'/var/lib/postgresql/data'}]},neo4j:{id:'neo',imageId:'neo-image',volume:'neo-volume'},applicationRole:{superuser:false,bypassRls:false}};
const plan={databaseName:'metaontoos_personal_ai_146ddc8ebf',applicationUrl:'postgres://metaontoos_ontology_app:test@127.0.0.1:56422/metaontoos_personal_ai_146ddc8ebf',adminUrl:'postgres://postgres:test@127.0.0.1:56422/metaontoos_personal_ai_146ddc8ebf',suffix:'abcdef1234',workspaceId:'g4_model_abcdef1234',namespace:'g4_model_abcdef1234',ports:[56660,56661,56662],runtime,configSha256:'hash'};
const config={databaseUrl:plan.applicationUrl,workspaceId:plan.workspaceId,operatorId:'g4_admin',port:56661,webOrigin:'http://127.0.0.1:56660',auth:{url:'https://127.0.0.1:56421',bootstrapEmail:'g4-admin-abcdef1234@example.com'},ontologyKernel:{provider:'neo4j',origin:'http://127.0.0.1:56642',namespace:plan.namespace},dataNetwork:{allowedOrigins:[{origin:'http://127.0.0.1:56662',addresses:['127.0.0.1']}]}};
test('only model acceptance target and fresh identity format allowed',()=>{
 assert.equal(guardPlan(plan),plan);
 for(const patch of [{databaseName:'postgres'},{workspaceId:'g3_mapping_abcdef1234'},{namespace:'g2_old'},{ports:[56653,56654]},{suffix:'invalid'},{applicationUrl:plan.applicationUrl.replace('metaontoos_ontology_app','postgres')}])assert.throws(()=>guardPlan({...plan,...patch}));
});
test('effective target pins full runtime metadata, role and every config field',()=>{
 assert.equal(guardEffective(plan,config,config,runtime,'hash'),config);
 for(const live of [{...runtime,postgres:{...runtime.postgres,imageId:'other'}},{...runtime,postgres:{...runtime.postgres,mounts:[]}},{...runtime,neo4j:{...runtime.neo4j,id:'other'}},{...runtime,applicationRole:{superuser:true,bypassRls:false}}])assert.throws(()=>guardEffective(plan,config,config,live,'hash'));
 for(const changed of [{...config,workspaceId:'other'},{...config,port:56654},{...config,ontologyKernel:{...config.ontologyKernel,namespace:'other'}}])assert.throws(()=>guardEffective(plan,config,changed,runtime,'hash'));
 assert.throws(()=>guardEffective(plan,config,config,runtime,'changed'));
});
test('checkout and process restart require exact identity including owned listener',()=>{
 guardCheckout('C:/Users/houuu/.codex/worktrees/ontology-g0/MetaPlatform-Ontology');
 assert.throws(()=>guardCheckout('D:/Hermes/Workspace/10_Projects/MetaPlatform-Ontology'));
 const own={pid:123,executable:'node.exe',args:['main.ts']},live={...own,listeners:[{pid:123,address:'127.0.0.1',port:56661}]};
 assert.equal(guardProcess(own,live,56661),own);
 for(const patch of [{pid:9},{executable:'other'},{args:['other']},{listeners:[]},{listeners:[{pid:9,address:'127.0.0.1',port:56661}]},{listeners:[{pid:123,address:'0.0.0.0',port:56661}]}])assert.throws(()=>guardProcess(own,{...live,...patch},56661));
});
test('port guard refuses every shared runtime port before trying to bind',async()=>{
 for(const port of [3103,3104,56421,56422,56642,56653,56654,56656,56657,56658])await assert.rejects(freePort(port));
});
