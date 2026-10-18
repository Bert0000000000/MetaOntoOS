import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRuntimeImageUpdater} from '../src/personal-runtime-server.mjs';

const current='sha256:'+'a'.repeat(64),target='sha256:'+'b'.repeat(64);
const owner={workspaceId:'workspace',accountId:'owner',capability:'capability',administration:true};

test('runtime updater reports a built target image and recreates only through the pool',async t=>{
  const directory=await mkdtemp(join(tmpdir(),'metaontoos-runtime-update-')),selectionFile=join(directory,'active-runtime.json');t.after(()=>rm(directory,{recursive:true,force:true}));
  const calls=[],pool={imageId:()=>current,recreate:async(value,image)=>{calls.push({value,image});}};
  const run=async args=>{assert.deepEqual(args.slice(0,4),['image','inspect','--format','{{.Id}}']);assert.equal(args[4],'metaontoos-personal-dsh:0.2.1-alpha.5');return target+'\n';};
  const updater=createRuntimeImageUpdater({pool,prefix:'metaontoos-personal-dsh',run,selectionFile});
  const status=await updater.status('0.2.1-alpha.5');
  assert.deepEqual(status.target,{version:'0.2.1-alpha.5',tag:'metaontoos-personal-dsh:0.2.1-alpha.5',imageId:target});
  assert.equal(status.available,true);assert.equal(status.current,false);
  assert.deepEqual(await updater.apply(owner,'0.2.1-alpha.5'),{status:'updated',version:'0.2.1-alpha.5',tag:'metaontoos-personal-dsh:0.2.1-alpha.5',imageId:target});
  assert.deepEqual(calls,[{value:owner,image:target}]);
  const selected=JSON.parse(await readFile(selectionFile,'utf8'));assert.equal(selected.imageId,target);assert.equal(selected.version,'0.2.1-alpha.5');
});

test('runtime updater never claims an update without a matching prebuilt image',async()=>{
  const pool={imageId:()=>current,recreate:async()=>{throw new Error('must not recreate');}};
  const missing=createRuntimeImageUpdater({pool,run:async()=>{throw new Error('No such image');}});
  const status=await missing.status('0.2.1-alpha.5');
  assert.equal(status.target,null);assert.equal(status.available,false);assert.equal(status.current,false);
  assert.match(status.message,/尚未构建/);
  await assert.rejects(missing.apply(owner,'0.2.1-alpha.5'),error=>error.status===409&&error.code==='IMAGE_UNAVAILABLE');
  const same=createRuntimeImageUpdater({pool,run:async()=>current+'\n'});
  assert.equal((await same.status('0.2.1-alpha.2')).current,true);
  assert.equal((await same.apply(owner,'0.2.1-alpha.2')).status,'current');
  await assert.rejects(missing.status('../bad'),error=>error.status===422);
});
