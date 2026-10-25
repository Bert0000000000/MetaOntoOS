import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {validateEffectiveUi,faultTransportOverride,workspaceOverride,experimentConfig,finishRegressionReport} from './safety.mjs';
const fixture=()=>{const suffix='0123456789',databaseName='metaontoos_personal_ai_'+suffix,databaseUrl='postgres://metaontoos_ontology_app:fixture@127.0.0.1:56422/'+databaseName;return {plan:{optIn:'1',databaseName,applicationUrl:databaseUrl,adminUrl:'postgres://postgres:fixture@127.0.0.1:56422/'+databaseName,ports:[56653,56654],existingDatabases:[],existingNamespaceCount:0},ui:{databaseUrl,workspaceId:'g2_ui_'+suffix,operatorId:'g2_admin',apiToken:'a'.repeat(43),vaultKey:'v'.repeat(43),port:56654,webOrigin:'http://127.0.0.1:56653',auth:{url:'https://127.0.0.1:56421',anonKey:'anon-fixture',serviceRoleKey:'service-fixture',bootstrapEmail:'g2-admin-'+suffix+'@example.com',bootstrapTokenHash:'a'.repeat(64)},ontologyKernel:{provider:'neo4j',origin:'http://127.0.0.1:56642',username:'neo4j',password:'fixture-secret',namespace:'g2_'+suffix}}};};
test('effective config guard rejects all drift before a process action can run without disclosing values',()=>{
 const saved=fixture();assert.equal(validateEffectiveUi(saved,structuredClone(saved.ui)).port,56654);
 for(const mutate of [c=>c.databaseUrl=c.databaseUrl.replace(saved.plan.databaseName,'postgres'),c=>c.workspaceId='local-ontology',c=>c.port=3104,c=>c.webOrigin='http://127.0.0.1:3103',c=>c.auth.url='https://remote.example',c=>c.auth.serviceRoleKey='changed-sensitive-value',c=>c.apiToken='changed-sensitive-value',c=>c.vaultKey='changed-sensitive-value',c=>c.ontologyKernel.origin='http://127.0.0.1:7474',c=>c.ontologyKernel.namespace='main',c=>c.ontologyKernel.password='changed-sensitive-value',c=>c.unexpected=true]){
  const actual=structuredClone(saved.ui);mutate(actual);let processEffects=0;assert.throws(()=>{validateEffectiveUi(saved,actual);processEffects++;},error=>{assert.equal(error.message,'UI_CONFIGURATION_REJECTED');assert.ok(!error.message.includes('sensitive'));return true;});assert.equal(processEffects,0);
 }
});
test('only a live owned loopback server capability admits the exact fault origin; DB and namespace remain fixed',async()=>{
 const server=createServer();await new Promise(ok=>server.listen(0,'127.0.0.1',ok));try{const saved=fixture(),permit=faultTransportOverride(server),actual=experimentConfig(saved,permit);assert.equal(validateEffectiveUi(saved,actual,permit),actual);
  for(const mutate of [c=>c.databaseUrl=c.databaseUrl.replace(saved.plan.databaseName,'postgres'),c=>c.ontologyKernel.namespace='other',c=>c.ontologyKernel.origin='http://127.0.0.1:55555',c=>c.workspaceId='g2_cross_0123456789']){const wrong=structuredClone(actual);mutate(wrong);assert.throws(()=>validateEffectiveUi(saved,wrong,permit));}
  assert.throws(()=>validateEffectiveUi(saved,actual,{kind:'fault',server}));
 }finally{await new Promise(ok=>server.close(ok));}assert.throws(()=>faultTransportOverride(server));
});
test('generated alternate workspace capability changes only its paired workspace and bootstrap email',()=>{
 const saved=fixture(),permit=workspaceOverride(),actual=experimentConfig(saved,permit);assert.match(actual.workspaceId,/^g2_cross_[a-f0-9]{10}$/);assert.equal(validateEffectiveUi(saved,actual,permit),actual);
 for(const mutate of [c=>c.workspaceId='local-ontology',c=>c.auth.bootstrapEmail='existing@example.com',c=>c.port=3104,c=>c.ontologyKernel.namespace='other']){const wrong=structuredClone(actual);mutate(wrong);assert.throws(()=>validateEffectiveUi(saved,wrong,permit));}
 assert.throws(()=>validateEffectiveUi(saved,actual,{kind:'workspace',workspaceId:actual.workspaceId,bootstrapEmail:actual.auth.bootstrapEmail}));
});
test('regression failure and signal preserve all receipts but reject and exit nonzero',async()=>{
 const dir=await mkdtemp(resolve(tmpdir(),'ontology-regression-guard-'));
 const child=spawnSync(process.execPath,['-e','process.exit(7)']);
 for(const [name,outcome] of [['exit',{code:child.status,signal:child.signal}],['signal',{code:null,signal:'SIGTERM'}]]){
  const report={results:[{name:'first',code:0,signal:null},{name,...outcome}]},path=resolve(dir,name+'.json');await assert.rejects(finishRegressionReport(report,path),/REGRESSION_FAILED/);assert.deepEqual(JSON.parse(await readFile(path,'utf8')),report);
  const script=`import {finishRegressionReport} from ${JSON.stringify(new URL('./safety.mjs',import.meta.url).href)};await finishRegressionReport(${JSON.stringify(report)},${JSON.stringify(resolve(dir,name+'-cli.json'))});`;
  assert.notEqual(spawnSync(process.execPath,['--input-type=module','-e',script]).status,0);
 }
 assert.deepEqual(await finishRegressionReport({results:[{code:0,signal:null}]},resolve(dir,'pass.json')),{results:[{code:0,signal:null}]});
});
