import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import postgres from 'postgres';
import { createApp } from '../src/app.ts';
import { readConfig } from '../src/config.ts';
import { emptyModel } from '../src/ontology/domain.ts';
test('protected Nest/Fastify API validates bodies, errors, workflow and persistence',async()=>{
  const config={...await readConfig(),workspaceId:`test-api-${randomUUID()}`},adminConfig=JSON.parse(await readFile(new URL('../.local/migration-admin.json',import.meta.url),'utf8'));
  const app=await createApp(config),server=app.getHttpAdapter().getInstance();
  const request=async(method:'GET'|'PUT'|'POST',path:string,payload?:Record<string,unknown>,authorized=true)=>server.inject({method,url:`/api/ontology${path}`,payload,headers:authorized?{authorization:`Bearer ${config.apiToken}`}:{}});
  try {
    assert.equal((await request('GET','/model',undefined,false)).statusCode,401);
    assert.equal((await server.inject({method:'GET',url:'/health'})).statusCode,200);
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
