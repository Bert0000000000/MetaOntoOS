import test from 'node:test';
import assert from 'node:assert/strict';
import { createHttpOntologyServices } from '../src/services/http-ontology-service.ts';
import { createOntologySeed } from '../src/services/ontology-service.ts';
const snapshot = { schemaVersion: 1, revision: 3, updatedAt: '2026-10-15T00:00:00Z', source: 'database', model: createOntologySeed() };
test('HTTP save uses same-origin credentials, expected revision and committed readback', async () => {
  const calls = [], updates = [];
  const services = createHttpOntologyServices({ fetch: async (url, init) => { calls.push({url, init}); return new Response(JSON.stringify(snapshot), {status: 200}); }, onSnapshot: value => updates.push(value) });
  const readback = await services.ontology.save(snapshot.model, 2);
  assert.equal(readback.source, 'database'); assert.equal(updates.length, 1);
  assert.equal(calls[0].url, '/metaontoos-platform/ontology-api/model');
  assert.equal(calls[0].init.method, 'PUT'); assert.equal(calls[0].init.credentials, 'same-origin');
  assert.equal(JSON.parse(calls[0].init.body).revision, 2);
  assert.equal(new Headers(calls[0].init.headers).has('Authorization'), false);
});
test('conflicts and unavailable API fail explicitly without a seed/local fallback', async () => {
  const updates = [];
  const services = createHttpOntologyServices({ fetch: async () => new Response(JSON.stringify({message:'修订冲突：请重新读取。'}), {status:409}), onSnapshot: value=>updates.push(value) });
  await assert.rejects(services.ontology.save(snapshot.model, 2), /修订冲突/); assert.equal(updates.length,0);
  const offline = createHttpOntologyServices({ fetch: async ()=>new Response('private upstream text',{status:503}) });
  await assert.rejects(offline.ontology.load(), /业务服务.*503/);
});
test('HTTP conflict exposes server status/code so the autosave queue stops stale retries', async () => {
  const services=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify({message:'草稿已被其他页面修改。',code:'REVISION_CONFLICT'}),{status:409})});
  await assert.rejects(services.drafts.restore('draft-one',1),error=>error.status===409 && error.code==='REVISION_CONFLICT');
});
test('invalid successful snapshot is rejected before UI can claim persistence', async () => {
  const bad = {...snapshot, revision:-1};
  const services=createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify(bad))});
  await assert.rejects(services.ontology.load(), /返回.*无效/);
});
test('creation endpoints preserve current revision and encode ids, completion updates model', async () => {
  const draft={id:'draft-one',revision:2,status:'draft',step:2,maxStep:2,createdAt:snapshot.updatedAt,updatedAt:snapshot.updatedAt,completionRequested:false,data:snapshot.model.working.objects[0]};
  const calls=[], updates=[];
  const services=createHttpOntologyServices({fetch:async(url,init)=>{calls.push({url,init});return new Response(JSON.stringify(url.endsWith('/complete')?{draft:{...draft,status:'completed'},snapshot,objectId:draft.data.id}:draft));},onSnapshot:value=>updates.push(value)});
  await services.drafts.save(draft.id,{revision:2,data:draft.data,step:3});
  assert.equal(calls[0].init.method,'PUT'); assert.equal(JSON.parse(calls[0].init.body).step,3);
  await services.drafts.remove(draft.id,2); assert.match(calls[1].url,/draft-one\/remove$/);
  const complete=await services.drafts.complete(draft.id,2); assert.equal(complete.objectId,draft.data.id);assert.equal(updates.length,1);
});
test('explicit import preserves existing browser copy and sends full validated schema2', async()=>{
  const data=new Map([['metaontoos-ontology-frontend-v1',JSON.stringify({...snapshot,source:'local'})]]),calls=[];
  const services=createHttpOntologyServices({storage:{getItem:key=>data.get(key)??null},fetch:async(url,init)=>{calls.push({url,init});return new Response(JSON.stringify(snapshot));}});
  await services.ontology.importPrototype(0); assert.match(calls[0].url,/\/import$/);assert.equal(JSON.parse(calls[0].init.body).model.schemaVersion,2); assert.equal(data.size,1);
});
test('HTTP import accepts server-normalized migration provenance without demanding browser formal authority survive',async()=>{
  const original={...snapshot.model.releases[0],publication:'formal',simulated:false},model=structuredClone(snapshot.model);model.releases=[original];
  const normalized=structuredClone(model);normalized.releases=[{...original,publication:'imported',importProvenance:{kind:'browser-import',importedAt:'2026-10-15T00:00:00Z',originalRecord:original}}];
  const stored=JSON.stringify({...snapshot,source:'local',model}),data=new Map([['metaontoos-ontology-frontend-v1',stored]]),updates=[];
  const services=createHttpOntologyServices({storage:{getItem:key=>data.get(key)??null},fetch:async()=>new Response(JSON.stringify({...snapshot,model:normalized})),onSnapshot:s=>updates.push(s)});
  const result=await services.ontology.importPrototype(0);assert.equal(result.model.releases[0].publication,'imported');assert.deepEqual(result.model.releases[0].importProvenance.originalRecord,original);assert.equal(updates.length,1);assert.equal(data.get('metaontoos-ontology-frontend-v1'),stored);
});
test('mirror status is a validated read and publish reports the semantic revision',async()=>{
 const mirror={configured:true,source:'neo4j',revision:3,digest:'a'.repeat(64),pending:0,inSync:true,hasRevision:true},calls=[];
 const services=createHttpOntologyServices({fetch:async(url,init)=>{calls.push({url,init});return new Response(JSON.stringify(url.endsWith('/mirror')?mirror:{published:true,already:false,modelId:'m',version:'3',revision:3,digest:'a'.repeat(64)}));}});
 assert.deepEqual(await services.ontology.mirrorStatus(),mirror);
 assert.equal(calls[0].url,'/metaontoos-platform/ontology-api/mirror');assert.equal(calls[0].init.method,'GET');
 assert.equal((await services.ontology.publishToKernel(3)).revision,3);
 await assert.rejects(createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify({...mirror,inSync:'yes'}))}).ontology.mirrorStatus(),/镜像状态无效/);
 await assert.rejects(createHttpOntologyServices({fetch:async()=>new Response(JSON.stringify({message:'镜像暂不可用'}),{status:503})}).ontology.mirrorStatus(),/镜像暂不可用/);
});
test('abort signal goes to fetch and no client write is performed',async()=>{
  const abort=new AbortController();abort.abort();
  const services=createHttpOntologyServices({fetch:async(_url,init)=>{init.signal.throwIfAborted();throw new Error('must not continue');}});
  await assert.rejects(services.ontology.load(abort.signal), {name:'AbortError'});
});
