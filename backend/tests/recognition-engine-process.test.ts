import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {runReverseEngine} from '../src/recognition/engine-process.ts';

async function script(t:any,source:string){const dir=await mkdtemp(join(tmpdir(),'ontology-engine-test-'));t.after(()=>rm(dir,{recursive:true,force:true}));const file=join(dir,'runner.py');await writeFile(file,source);return file;}
test('process exchanges stage requests, returns result only after clean exit, and hides credentials',async t=>{
 const runner=await script(t,`import json,sys,os
start=json.loads(sys.stdin.readline())
assert start['type']=='start'
assert 'METAONTOOS_API_CONFIG' not in os.environ
print(json.dumps({'type':'completion','id':'1','stage':'concepts','system':'json only','payload':{'profile':{}}}),flush=True)
reply=json.loads(sys.stdin.readline())
assert reply['id']=='1'
print(json.dumps({'type':'result','draft':reply['result'],'quality':{}}),flush=True)
`);
 const stages:string[]=[];
 const result=await runReverseEngine({},async request=>{stages.push(request.stage);return {classes:[]};},new AbortController().signal,{runner});
 assert.deepEqual(result.draft,{classes:[]});assert.deepEqual(stages,['concepts']);
});

test('cancellation completes even when a model callback never settles',async t=>{
 const runner=await script(t,`import json,sys,time
sys.stdin.readline()
print(json.dumps({'type':'completion','id':'1','stage':'concepts','system':'json','payload':{}}),flush=True)
time.sleep(30)
`);
 const controller=new AbortController();
 const pending=runReverseEngine({},()=>{controller.abort();return new Promise(()=>{});},controller.signal,{runner});
 await assert.rejects(Promise.race([pending,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error('cancel did not settle')),3000);timer.unref();})]),(error:any)=>error.code==='ANALYSIS_CANCELLED');
});
test('early child exit does not wait on a hung model callback',async t=>{
 for(const code of [0,1]){
  const runner=await script(t,`import json,sys,time
sys.stdin.readline()
print(json.dumps({'type':'completion','id':'1','stage':'concepts','system':'json','payload':{}}),flush=True)
time.sleep(0.1)
sys.exit(${code})
`);
  await assert.rejects(runReverseEngine({},()=>new Promise(()=>{}),new AbortController().signal,{runner}),(error:any)=>error.code==='ENGINE_FAILED');
 }
});

test('process rejects malformed output, failed exit and cancellation',async t=>{
 for(const source of ['print("not json")','import sys; print(\'{"type":"result","draft":{},"quality":{}}\'); sys.exit(1)']){
  const runner=await script(t,source);await assert.rejects(runReverseEngine({},async()=>({}),new AbortController().signal,{runner}));
 }
 const runner=await script(t,'import time; time.sleep(30)'),controller=new AbortController();
 const pending=runReverseEngine({},async()=>({}),controller.signal,{runner});setTimeout(()=>controller.abort(),80);await assert.rejects(pending);
});
