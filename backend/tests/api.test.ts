import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import postgres from 'postgres';
import { createApp } from '../src/app.ts';
import { readConfig } from '../src/config.ts';
import { emptyModel } from '../src/ontology/domain.ts';
import { ObjectStore } from '../src/storage/object-store.ts';
// Recognition upload stores originals through the object store; this in-memory fake keeps the
// retired/readonly intake assertions independent from a configured storage backend.
const objectMemory = new Map<string, Uint8Array>();
const objectStore = new ObjectStore({ origin: 'https://store.test', serviceKey: 'k', bucket: 'originals' }, (async (url: any, init: any) => {
  const key = String(url).split('/object/originals/')[1];
  if (init?.method === 'POST') { objectMemory.set(key, new Uint8Array(init.body as unknown as Uint8Array)); return new Response('', { status: 200 }); }
  const value = objectMemory.get(key); return value ? new Response(value as unknown as BodyInit, { status: 200 }) : new Response('', { status: 404 });
}) as any);
test('protected Nest/Fastify API validates bodies, errors, workflow and persistence',async()=>{
  const config={...await readConfig(),workspaceId:`test-api-${randomUUID()}`,legacyModeling:{mode:'writable' as const}},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const app=await createApp(config),server=app.getHttpAdapter().getInstance();
  const request=async(method:'GET'|'PUT'|'POST',path:string,payload?:Record<string,unknown>,authorized=true)=>server.inject({method,url:`/api/ontology${path}`,payload,headers:authorized?{authorization:`Bearer ${config.apiToken}`}:{}});
  try {
    const unauthorized=await request('GET','/model',undefined,false);assert.equal(unauthorized.statusCode,401);
    // The direct 3104 listener must carry the same safety headers as the 3103 host proxy.
    assert.equal(unauthorized.headers['x-content-type-options'],'nosniff');
    assert.equal(unauthorized.headers['cache-control'],'no-store');
    const health=await server.inject({method:'GET',url:'/health'});assert.equal(health.statusCode,200);
    assert.equal(health.headers['x-content-type-options'],'nosniff');
    assert.equal(health.headers['cache-control'],'no-store');
    assert.equal((await server.inject({method:'GET',url:'/metrics'})).statusCode,401);
    const metrics=await server.inject({method:'GET',url:'/metrics',headers:{authorization:`Bearer ${config.apiToken}`}});
    assert.equal(metrics.statusCode,200);assert.match(String(metrics.headers['content-type']),/text\/plain/);assert.match(metrics.body,/metaontoos_http_requests_total/);
    // End-to-end wiring: the rejected scrape above increments the closed auth reason, and the
    // exposition includes the histogram/gauge families added for T1.3.
    assert.match(metrics.body,/metaontoos_http_request_duration_seconds_bucket/);
    assert.match(metrics.body,/metaontoos_http_requests_in_flight/);
    assert.match(metrics.body,/metaontoos_auth_failures_total\{reason="unauthenticated"\} [1-9][0-9]*/);
    assert.deepEqual((await request('GET','/model')).json().model,emptyModel());
    let response=await request('PUT','/model',{model:emptyModel(),revision:'bad'});assert.equal(response.statusCode,422);assert.equal(typeof response.json().message,'string');
    const malformed=await server.inject({method:'PUT',url:'/api/ontology/model',payload:'{',headers:{authorization:`Bearer ${config.apiToken}`,'content-type':'application/json'}});
    assert.equal(malformed.statusCode,422);assert.equal(typeof malformed.json().message,'string');
    response=await request('POST','/import',{model:emptyModel(),revision:0});assert.equal(response.statusCode,200);
    assert.equal((await request('POST','/import',{model:emptyModel(),revision:1})).statusCode,409);
    let draft=(await request('POST','/drafts',{})).json();assert.equal(draft.status,'draft');
    response=await request('PUT',`/drafts/${draft.id}`,{data:draft.data,revision:0,step:2});assert.equal(response.statusCode,422);
    for(const step of [2,3,4]) {
      response=await request('PUT',`/drafts/${draft.id}`,{data:{...draft.data,name:'API设备',key:'api_equipment'},revision:draft.revision,step});assert.equal(response.statusCode,200);draft=response.json();
    }
    const revision=draft.revision;
    response=await request('POST',`/drafts/${draft.id}/complete`,{revision});assert.equal(response.statusCode,200);
    const completed=response.json();assert.equal(completed.objectId,draft.data.id);
    assert.deepEqual((await request('POST',`/drafts/${draft.id}/complete`,{revision})).json(),completed);
    assert.equal((await request('POST',`/drafts/${draft.id}/restore`,{revision:completed.draft.revision})).statusCode,409);
    let copy=(await request('POST','/drafts/copy',{data:draft.data})).json();assert.notEqual(copy.data.id,draft.data.id);
    copy=(await request('POST',`/drafts/${copy.id}/remove`,{revision:0})).json();assert.equal(copy.status,'removed');
    copy=(await request('POST',`/drafts/${copy.id}/restore`,{revision:1})).json();assert.equal(copy.status,'draft');
    const stale=await request('PUT',`/drafts/${copy.id}`,{data:copy.data,revision:0});assert.equal(stale.statusCode,409);assert.equal(stale.json().code,'REVISION_CONFLICT');
    const spoofed=await server.inject({method:'GET',url:'/api/ontology/drafts',headers:{authorization:'Bearer wrong','x-workspace-id':config.workspaceId,'x-operator-id':config.operatorId}});assert.equal(spoofed.statusCode,401);
    assert.equal((await request('GET','/drafts')).json().length,2);
    // Phase 4: the legacy preview/lineage routes were removed with their host pipes; both are 404
    // while the product paths (kernel/object query/local sources) stay. The internal repository
    // preview/lineage methods remain covered by modeling-repository/object-query/bound-data tests.
    for(const [path,payload] of [['/modeling/preview',{request:{objectId:'absent'}}],['/lineage',{request:{objectId:'absent'}}]] as Array<[string,Record<string,unknown>]>)
      assert.equal((await request('POST',path,payload)).statusCode,404,path);
  } finally {
    await app.close(); const admin=postgres(adminConfig.databaseUrl,{max:1});
    try{await admin.begin(async tx=>{
      // Ontology rows reference the shared root, so they must go first.
      await tx`DELETE FROM metaontoos_ontology.draft_history WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_ontology.model_history WHERE workspace_id=${config.workspaceId}`;
      await tx`DELETE FROM metaontoos_ontology.objects WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_ontology.drafts WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_ontology.workspaces WHERE id=${config.workspaceId}`;
      await tx`DELETE FROM metaontoos_shared.secrets WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_shared.history WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_shared.workspaces WHERE id=${config.workspaceId}`;
    });}finally{await admin.end();}
  }
});

// Phase 5 Slice 4: the ordinary model read is retired together with the browser write routes; only
// the explicit archive read (frozen PostgreSQL snapshot) stays available. This is the production default.
test('the unset legacyModeling default retires the ordinary model read and user writes but keeps the archive read',async()=>{
  const base=await readConfig(),adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const config={...base,workspaceId:`test-api-retired-${randomUUID()}`};
  assert.equal(config.legacyModeling,undefined,'the fixture must not set an explicit mode');
  const app=await createApp(config,{objectStore}),server=app.getHttpAdapter().getInstance();
  const headers={authorization:`Bearer ${config.apiToken}`};
  const request=(method:'GET'|'PUT'|'POST',path:string,payload?:Record<string,unknown>)=>server.inject({method,url:`/api/ontology${path}`,payload,headers});
  try {
    const retiredRead=await request('GET','/model');
    assert.equal(retiredRead.statusCode,410);assert.equal(retiredRead.json().code,'LEGACY_MODEL_READ_RETIRED');
    // The archive read is strictly read-only and never bootstraps a workspace; initialize the
    // isolated workspace through the still-allowed draft list before opening the archive.
    assert.deepEqual((await request('GET','/drafts')).json(),[]);
    assert.equal((await request('GET','/archive/model')).statusCode,200,'the explicit archive read stays available');
    // Phase 4 removed the legacy mirror read route; status is only consumed internally.
    assert.equal((await request('GET','/mirror')).statusCode,404);
    for(const [method,path,payload] of [
      ['PUT','/model',{model:emptyModel(),revision:0}],
      ['POST','/import',{model:emptyModel(),revision:0}],
      ['POST','/modeling/command',{command:{type:'add-object'},revision:0}],
      ['POST','/model/publish',{revision:0}],
      ['POST','/drafts',{}],
    ] as Array<['PUT'|'POST',string,Record<string,unknown>]>){
      const response=await request(method,path,payload);
      assert.equal(response.statusCode,410,`${method} ${path}`);assert.equal(response.json().code,'LEGACY_MODELING_RETIRED');
    }
    // Phase 4 regression fix: recognition intake/analysis is a data-center capability and must keep
    // working when legacy modeling is retired. Only the legacy direct-model-write `adopt` route stays
    // frozen at 410 (candidate adoption now goes through the kernel command).
    const upload={entry:'upload',files:[{name:'retired.csv',base64:Buffer.from('name,code\nWidget,A1').toString('base64')}]};
    const created=await server.inject({method:'POST',url:'/api/ontology/recognition/tasks',payload:upload,headers});
    assert.equal(created.statusCode,200,created.body);assert.equal(created.json().status,'parsed');
    const createdTask=created.json();
    const adopt=await server.inject({method:'POST',url:`/api/ontology/recognition/tasks/${createdTask.id}/adopt`,payload:{requestId:randomUUID(),revision:0,modelRevision:0,selections:[]},headers});
    assert.equal(adopt.statusCode,410);assert.equal(adopt.json().code,'LEGACY_MODELING_RETIRED','legacy adopt stays retired');
    const taskWrites:Array<[string,Record<string,unknown>]>=[['draft',{}],['prepare',{}],['analyze',{revision:0}],['cancel',{revision:0}],['indexes',{}],['index-suggestions',{}],[`files/${createdTask.files[0].id}/remove`,{revision:0}]];
    for(const [suffix,payload] of taskWrites){
      const response=await server.inject({method:'POST',url:`/api/ontology/recognition/tasks/${createdTask.id}/${suffix}`,payload,headers});
      assert.notEqual(response.statusCode,410,`recognition ${suffix} must not be retired: ${response.body}`);
    }
    const loaded=(await request('GET','/archive/model')).json();assert.equal(loaded.revision,0);assert.deepEqual(loaded.model.working.objects,[]);
  } finally {
    await app.close(); const admin=postgres(adminConfig.databaseUrl,{max:1});
    try{await admin.begin(async tx=>{
      await tx`DELETE FROM metaontoos_ontology.draft_history WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_ontology.model_history WHERE workspace_id=${config.workspaceId}`;
      await tx`DELETE FROM metaontoos_ontology.objects WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_ontology.drafts WHERE workspace_id=${config.workspaceId}`;
      // Recognition uploads persist parsed datasets and originals; remove them before the workspace (FKs).
      for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','recognition_data_sets'])await tx.unsafe(`DELETE FROM metaontoos_ontology.${table} WHERE workspace_id=$1`,[config.workspaceId]);
      await tx`DELETE FROM metaontoos_storage.objects WHERE workspace_id=${config.workspaceId}`;
      await tx`DELETE FROM metaontoos_ontology.model_sync_intents WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_ontology.workspaces WHERE id=${config.workspaceId}`;
      await tx`DELETE FROM metaontoos_shared.secrets WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_shared.history WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_shared.workspaces WHERE id=${config.workspaceId}`;
    });}finally{await admin.end();}
  }
});

// Phase 1 Task 1.7: readonly freezes every legacy browser write path with 410 while the archive
// reads stay available. The retired mode shares the same gate (config unit test covers both).
test('legacy modeling readonly mode returns 410 for user writes and keeps archive reads',async()=>{
  const base=await readConfig(),adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const config={...base,workspaceId:`test-api-legacy-${randomUUID()}`,legacyModeling:{mode:'readonly' as const}};
  const app=await createApp(config,{objectStore}),server=app.getHttpAdapter().getInstance();
  const headers={authorization:`Bearer ${config.apiToken}`};
  const request=(method:'GET'|'PUT'|'POST',path:string,payload?:Record<string,unknown>)=>server.inject({method,url:`/api/ontology${path}`,payload,headers});
  try {
    // The archive read and draft list stay; the ordinary model read is retired. The legacy mirror
    // route is removed in Phase 4 (internal status only).
    assert.equal((await request('GET','/model')).statusCode,410);
    assert.deepEqual((await request('GET','/drafts')).json(),[]);
    assert.equal((await request('GET','/archive/model')).statusCode,200);
    assert.equal((await request('GET','/mirror')).statusCode,404);
    const writes:Array<['GET'|'PUT'|'POST',string,Record<string,unknown>]>=[
      ['PUT','/model',{model:emptyModel(),revision:0}],
      ['POST','/import',{model:emptyModel(),revision:0}],
      ['POST','/modeling/command',{command:{type:'add-object'},revision:0}],
      ['POST','/model/publish',{revision:0}],
      ['POST','/drafts',{}],
      ['POST','/drafts/copy',{data:emptyModel().working.objects[0]??{}}],
      ['PUT','/drafts/draft-id',{data:{},revision:0}],
      ['POST','/drafts/draft-id/remove',{revision:0}],
      ['POST','/drafts/draft-id/restore',{revision:0}],
      ['POST','/drafts/draft-id/complete',{revision:0}],
    ];
    for(const [method,path,payload] of writes){
      const response=await request(method,path,payload);
      assert.equal(response.statusCode,410,`${method} ${path}`);
      assert.equal(response.json().code,'LEGACY_MODELING_RETIRED',`${method} ${path}`);
      assert.match(response.json().message,/只读归档/);
    }
    // Phase 4 regression fix: readonly/retired must not freeze recognition intake. Only the legacy
    // direct-model-write adopt route stays at 410; analysis/draft/prepare/cancel stay reachable.
    const upload={entry:'upload',files:[{name:'readonly.csv',base64:Buffer.from('name,code\nWidget,A1').toString('base64')}]};
    const created=await server.inject({method:'POST',url:'/api/ontology/recognition/tasks',payload:upload,headers});
    assert.equal(created.statusCode,200,created.body);assert.equal(created.json().status,'parsed');
    const createdTask=created.json();
    const adopt=await server.inject({method:'POST',url:`/api/ontology/recognition/tasks/${createdTask.id}/adopt`,payload:{requestId:randomUUID(),revision:0,modelRevision:0,selections:[]},headers});
    assert.equal(adopt.statusCode,410);assert.equal(adopt.json().code,'LEGACY_MODELING_RETIRED');
    for(const [suffix,payload] of [['draft',{}],['prepare',{}],['analyze',{revision:0}],['cancel',{revision:0}]] as Array<[string,Record<string,unknown>]>){
      const response=await server.inject({method:'POST',url:`/api/ontology/recognition/tasks/${createdTask.id}/${suffix}`,payload,headers});
      assert.notEqual(response.statusCode,410,`recognition ${suffix} must not be retired: ${response.body}`);
    }
    // No rejected legacy write may have produced a side effect: revision 0, empty working model, no drafts.
    const loaded=(await request('GET','/archive/model')).json();
    assert.equal(loaded.revision,0);assert.deepEqual(loaded.model.working.objects,[]);
    assert.deepEqual((await request('GET','/drafts')).json(),[]);
  } finally {
    await app.close(); const admin=postgres(adminConfig.databaseUrl,{max:1});
    try{await admin.begin(async tx=>{
      await tx`DELETE FROM metaontoos_ontology.draft_history WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_ontology.model_history WHERE workspace_id=${config.workspaceId}`;
      await tx`DELETE FROM metaontoos_ontology.objects WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_ontology.drafts WHERE workspace_id=${config.workspaceId}`;
      // Recognition uploads persist parsed datasets and originals; remove them before the workspace (FKs).
      for(const table of ['recognition_adoptions','recognition_attachments','recognition_tasks','recognition_data_sets'])await tx.unsafe(`DELETE FROM metaontoos_ontology.${table} WHERE workspace_id=$1`,[config.workspaceId]);
      await tx`DELETE FROM metaontoos_storage.objects WHERE workspace_id=${config.workspaceId}`;
      await tx`DELETE FROM metaontoos_ontology.model_sync_intents WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_ontology.workspaces WHERE id=${config.workspaceId}`;
      await tx`DELETE FROM metaontoos_shared.secrets WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_shared.history WHERE workspace_id=${config.workspaceId}`;await tx`DELETE FROM metaontoos_shared.workspaces WHERE id=${config.workspaceId}`;
    });}finally{await admin.end();}
  }
});
