import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,readFile,writeFile,symlink,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const runtime=await import('../start.mjs').catch(error=>{if(error.code==='ENOENT')return {};throw error;});
const release='/srv/metaontoos/releases/'+'a'.repeat(40);

test('cloud API uses npm TSX CLI with the real release tsconfig and preserves child failure',async()=>{
 assert.equal(typeof runtime.startApi,'function','Importable cloud API starter required');
 const parent=Object.assign(new EventEmitter(),{env:{PRIVATE_FIXTURE:'retained'}});
 const child=new EventEmitter();child.kill=()=>{};
 const status=await runtime.startApi({release,processRef:parent,spawnImpl:(command,args,options)=>{
  assert.equal(command,'/opt/metaontoos-node/bin/npm');
  assert.deepEqual(args,['start']);
  assert.equal(options.cwd,release+'/backend');
  assert.equal(options.stdio,'inherit');
  assert.deepEqual(options.env,{PRIVATE_FIXTURE:'retained',TSX_TSCONFIG_PATH:release+'/backend/tsconfig.json'});
  queueMicrotask(()=>child.emit('exit',37,null));return child;
 }});
 assert.equal(status,37);
 assert.equal(parent.listenerCount('SIGTERM'),0);
});

test('API wrapper forwards termination and refuses to report a signal or spawn failure as success',async()=>{
 assert.equal(typeof runtime.startApi,'function','Importable cloud API starter required');
 const parent=Object.assign(new EventEmitter(),{env:{}}),child=new EventEmitter();
 child.kill=signal=>{assert.equal(signal,'SIGTERM');queueMicrotask(()=>child.emit('exit',null,signal));};
 const result=runtime.startApi({release,processRef:parent,spawnImpl:()=>{queueMicrotask(()=>parent.emit('SIGTERM'));return child;}});
 assert.equal(await result,143);
 const bad=new EventEmitter();bad.kill=()=>{};
 await assert.rejects(()=>runtime.startApi({release,processRef:parent,spawnImpl:()=>{queueMicrotask(()=>bad.emit('error',Error('spawn failed')));return bad;}}),/spawn failed/);
 assert.equal(parent.listenerCount('SIGINT'),0);
});

test('entrypoint still executes when invoked through the current-release symlink',async t=>{
 const folder=await mkdtemp(join(tmpdir(),'cloud-start-'));t.after(()=>rm(folder,{recursive:true,force:true}));
 const config=join(folder,'private-fixture.json');await writeFile(config,JSON.stringify({apiToken:'fixture'}));
 const source=await readFile(new URL('../start.mjs',import.meta.url),'utf8');
 const target=join(folder,'start.mjs'),link=join(folder,'current.mjs');
 await writeFile(target,source.replace("const config='/srv/metaontoos/shared/backend-config.json';",'const config='+JSON.stringify(config)+';'));
 try{await symlink(target,link,'file');}catch(error){if(error.code==='EPERM'){t.skip('Windows symlink privilege unavailable');return;}throw error;}
 await assert.rejects(()=>promisify(execFile)(process.execPath,[link,'invalid-mode']),error=>error.code===1&&error.stderr.includes('Select api or web'));
});
