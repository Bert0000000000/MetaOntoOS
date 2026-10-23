import test from 'node:test';import assert from 'node:assert/strict';
import {validateTarget,verifyContainer,verifyImage,sourceManifest} from './runtime.mjs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join} from 'node:path';
test('probe runner rejects production, remote, credential-bearing and ambiguous destinations',()=>{
 for(const origin of ['http://127.0.0.1:3104','http://127.0.0.1:56421','http://example.com:56641','http://u:p@127.0.0.1:56641','http://127.0.0.1:56641/x','http://127.0.0.1:56641/?x=1','http://127.0.0.1:56641/#x'])assert.throws(()=>validateTarget('typedb',origin,'g0_test'));
 assert.throws(()=>validateTarget('unknown','http://127.0.0.1:56641','g0_test'));
 assert.throws(()=>validateTarget('typedb','http://127.0.0.1:56641','../../real'));
 assert.equal(validateTarget('typedb','http://127.0.0.1:56641','g0_test').origin,'http://127.0.0.1:56641');
});
const owned=()=>({Name:'/metaontoos-g0-typedb-20261023',Id:'fake',Image:'sha256:fake',Config:{Image:'typedb/typedb:3.14.1',Labels:{'io.metaontoos.g0':'20261023','io.metaontoos.g0.engine':'typedb'}},State:{Running:true},HostConfig:{Memory:1536*1024*1024,NanoCpus:1500000000},Mounts:[{Type:'volume',Name:'metaontoos-g0-typedb-20261023-data',Destination:'/var/lib/typedb/data'}],NetworkSettings:{Ports:{'8000/tcp':[{HostIp:'127.0.0.1',HostPort:'56641'}]}}});
test('container ownership, quota, port and volume are verified before execution',()=>{
 assert.equal(verifyContainer('typedb',owned()).image,'typedb/typedb:3.14.1');
 for(const change of [c=>c.Name='/supabase_db_metaontoos',c=>delete c.Config.Labels['io.metaontoos.g0'],c=>c.HostConfig.Memory=0,c=>c.Mounts[0].Name='production',c=>c.NetworkSettings.Ports['8000/tcp'][0].HostIp='0.0.0.0',c=>c.State.Running=false]){const c=owned();change(c);assert.throws(()=>verifyContainer('typedb',c));}
});
test('image digest metadata must belong to the actual running image ID',()=>{
 const metadata=verifyContainer('typedb',owned());
 assert.throws(()=>verifyImage(metadata,{Id:'sha256:other',RepoDigests:['typedb/typedb@sha256:other']}));
 assert.deepEqual(verifyImage(metadata,{Id:'sha256:fake',RepoDigests:['typedb/typedb@sha256:fake']}).repoDigests,['typedb/typedb@sha256:fake']);
});
test('executed-source manifest hashes contents and detects changes independently of Git HEAD',async()=>{
 const root=await mkdtemp(join(tmpdir(),'metaontoos-g0-source-'));
 try{
  await writeFile(join(root,'a.mjs'),'export const n=1;');await writeFile(join(root,'b.mjs'),'export const n=2;');
  const before=await sourceManifest(root,['b.mjs','a.mjs']),same=await sourceManifest(root,['a.mjs','b.mjs']);
  assert.deepEqual(before,same);assert.equal(before.files[0].path,'a.mjs');
  assert.match(before.files[0].sha256,/^[a-f0-9]{64}$/);assert.equal(before.files[0].bytes,17);
  await writeFile(join(root,'a.mjs'),'export const n=3;');
  const after=await sourceManifest(root,['a.mjs','b.mjs']);assert.notEqual(after.sha256,before.sha256);assert.notEqual(after.files[0].sha256,before.files[0].sha256);
  await assert.rejects(sourceManifest(root,['../outside']));
 }finally{await rm(root,{recursive:true});}
});
