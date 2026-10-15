import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {validateDevelopmentConfig,ownsDevelopmentProcess} from '../development-config.mjs';
import {spawn} from 'node:child_process';
import {withDevelopmentChildren} from '../development-process.mjs';
const sourceRoot=resolve('fixture-source'),runtimeRoot=resolve('fixture-runtime');
const config={schemaVersion:1,sourceRoot,runtimeRoot,host:'127.0.0.1',platformPort:3103,apiPort:3104,platformDirectory:'.local/development',workspaceId:'local-ontology',operatorId:'local-operator'};
test('canonical development refuses a different checkout, overlapping data directory and conflicting ports',()=>{
  assert.deepEqual(validateDevelopmentConfig(config,sourceRoot),config);
  assert.throws(()=>validateDevelopmentConfig(config,resolve('another-worktree')),/checkout/);
  assert.throws(()=>validateDevelopmentConfig({...config,runtimeRoot:resolve(sourceRoot,'home')},sourceRoot),/outside/);
  assert.throws(()=>validateDevelopmentConfig({...config,apiPort:3103},sourceRoot),/ports/);
  assert.throws(()=>validateDevelopmentConfig({...config,host:'0.0.0.0'},sourceRoot),/loopback/);
});
test('development stop accepts only the recorded process generation and exact source entry',()=>{
  const recorded={pid:123,createdAt:'2026-10-15T00:00:00.000Z',marker:resolve(sourceRoot,'backend/src/main.ts')};
  const current={pid:123,createdAt:recorded.createdAt,commandLine:`node --import tsx "${recorded.marker}"`};
  assert.equal(ownsDevelopmentProcess(recorded,current),true);
  assert.equal(ownsDevelopmentProcess(recorded,{...current,pid:456}),false);
  assert.equal(ownsDevelopmentProcess(recorded,{...current,createdAt:'2026-10-15T00:01:00.000Z'}),false);
  assert.equal(ownsDevelopmentProcess(recorded,{...current,commandLine:'node unrelated-service.js'}),false);
  assert.equal(ownsDevelopmentProcess(recorded,null),false);
  assert.equal(ownsDevelopmentProcess(recorded,{...current,commandLine:null}),false);
  assert.equal(ownsDevelopmentProcess(recorded,{...current,commandLine:`node "${recorded.marker}.unrelated"`}),false);
});
test('startup inspection failure reaps an already spawned process even without a receipt',async()=>{
  let child;
  await assert.rejects(withDevelopmentChildren(async track=>{
    child=track(spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore',windowsHide:true}));
    await new Promise((accept,reject)=>{child.once('spawn',accept);child.once('error',reject);});
    throw new Error('process inspection failed');
  }),/process inspection failed/);
  assert.ok(child.exitCode!==null||child.signalCode!==null);
});
