const test = require('node:test');
const assert = require('node:assert/strict');
let D = {};
try { D = require('../assets/data-state.js'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
const copy = x => JSON.parse(JSON.stringify(x));
const asset = (s, id = 'crm-partners') => s.assets.find(a => a.id === id);
const act = (s, action, p = {}, c = {}) => D.dispatch(s, action, p, c);
const write = extra => ({assetId:'platform-records',requestId:'req-1',operation:'update',recordId:'platform-1',values:{name:'修改后'},expectedVersion:1,modelVersion:'1.0',authorized:true,confirmed:true,...extra});
function unchanged(s, action, p, c) { const before = copy(s); const r = act(s,action,p,c); assert.equal(r.ok,false); assert.deepEqual(s,before); return r; }

test('demo exposes published definitions and four distinguishable asset kinds', () => {
  assert.equal(typeof D.createDemo,'function','data API must exist');
  const s = D.createDemo(); assert.equal(s.schemaVersion,1);
  assert.deepEqual(new Set(s.assets.map(a=>a.kind)),new Set(['table','api','platform','documents']));
  assert.equal(s.publishedModels[0].status,'published');
  assert.ok(s.assets.every(a=>a.fields.length && a.draftConfig && a.effectiveConfig));
});
test('source references prevent deletion and disabled sources block execution', () => {
  const s = D.createDemo(); unchanged(s,'source-delete',{id:'crm'});
  assert.equal(act(s,'source-status',{id:'crm',status:'disabled'}).ok,true);
  unchanged(s,'sync-start',{assetId:'crm-partners'});
  assert.equal(D.query(s,{assetId:'crm-partners'}).ok,false);
});
test('source and asset registration discover structures without publishing models', () => {
  const s = D.createDemo(), r = act(s,'source-save',{name:'新来源',kind:'database',address:'demo://new',credentialRef:'demo-read',scope:'all',mode:'both',version:'1.0'});
  assert.equal(r.ok,true); assert.equal(act(s,'connection-check',{id:r.id,scenario:'success'}).ok,true); const structures=act(s,'discover',{sourceId:r.id}).structures; assert.ok(structures[0].fields.length);
  const a=act(s,'asset-save',{name:'新表',kind:'table',sourceId:r.id,entity:'new',primaryKey:'id',objectRef:'model-partner',modelVersion:'1.0'}); assert.equal(a.ok,true);
  assert.equal(s.publishedModels.length,1); assert.equal(act(s,'asset-delete',{id:a.id}).ok,true); assert.equal(act(s,'source-delete',{id:r.id}).ok,true);
});
test('draft save and failed application leave effective config and active snapshots intact', () => {
  const s = D.createDemo(), a = asset(s), run = act(s,'sync-start',{assetId:a.id}).job, previous=copy(a.effectiveConfig), snapshot=copy(run.configSnapshot);
  assert.equal(act(s,'config-save',{assetId:a.id,frequency:'daily',limit:50}).ok,true); assert.deepEqual(a.effectiveConfig,previous);
  unchanged(s,'config-apply',{assetId:a.id},{applyFailure:true});
  assert.equal(act(s,'config-apply',{assetId:a.id}).ok,true); assert.equal(a.effectiveConfig.frequency,'daily'); assert.deepEqual(run.configSnapshot,snapshot);
  assert.equal(act(s,'sync-start',{assetId:a.id}).ok,false,'same asset active concurrency blocked');
});
test('mapping derives converted values only after application and preserves originals', () => {
  const s = D.createDemo(), a=asset(s), original=copy(a.records);
  assert.equal(D.convert('2026/10/01',{transform:'date'}).value,'2026-10-01'); assert.equal(D.convert('bad',{transform:'date'}).ok,false);
  assert.equal(D.convert('12.5',{transform:'unit',factor:1000}).value,12500); assert.equal(D.convert('',{transform:'number'}).ok,false);
  const r=act(s,'mapping-save',{assetId:a.id,sourceField:'amount',targetField:'amount',transform:'unit',factor:1000}); assert.equal(r.ok,true);
  assert.equal(act(s,'config-apply',{assetId:a.id}).ok,true);
  const q=D.query(s,{assetId:a.id}); assert.equal(q.rows[0].converted.amount,a.records[0].values.amount*1000); assert.deepEqual(a.records,original);
});
test('structure changes retain old evidence and invalidate stale mapping application', () => {
  const s=D.createDemo(), a=asset(s), history=copy(a.effectiveMappings); assert.equal(act(s,'structure-change',{assetId:a.id}).ok,true);
  assert.ok(a.impacts.length); assert.deepEqual(a.effectiveMappings,history); unchanged(s,'config-apply',{assetId:a.id});
});
test('sync checkpoint resume updates deletes and deduplicates without replaying committed records', () => {
  const s=D.createDemo(), a=asset(s), j=act(s,'sync-start',{assetId:a.id,scenario:'failure'}).job;
  assert.equal(act(s,'job-step',{id:j.id}).ok,true); assert.equal(j.checkpoint,1);
  assert.equal(act(s,'job-step',{id:j.id}).ok,true); assert.equal(j.status,'failed'); const checkpoint=j.checkpoint;
  assert.equal(act(s,'job-resume',{id:j.id}).ok,true); assert.equal(j.checkpoint,checkpoint);
  while(j.status==='running') assert.equal(act(s,'job-step',{id:j.id}).ok,true);
  assert.equal(j.status,'success'); assert.equal(new Set(a.records.map(r=>r.sourceRecordId)).size,a.records.length);
  assert.ok(a.records.some(r=>r.sourceDeleted)); assert.ok(j.counts.duplicates>0);
});
test('query aggregation covers filtered set before pagination and partial failures expose gaps', () => {
  const s=D.createDemo(), q=D.query(s,{assetId:'erp-orders',pageSize:1,aggregate:'sum',field:'amount'});
  assert.equal(q.rows.length,1); assert.equal(q.aggregate.value,600); assert.equal(q.aggregate.count,3);
  const p=D.query(s,{assetId:'erp-orders',scenario:'partial',aggregate:'sum'}); assert.equal(p.complete,false); assert.ok(p.gaps.length); assert.equal(p.aggregate.complete,false);
  for(const scenario of ['timeout','unavailable','denied']) { const r=D.query(s,{assetId:'erp-orders',scenario}); assert.equal(r.ok,false); assert.equal(r.aggregate,null); assert.equal(r.complete,false); }
  assert.equal(D.query(s,{assetId:'erp-orders',filter:'not-present'}).total,0);
});
test('viewer is immutable while no-execute may edit config but cannot execute writes', () => {
  const s=D.createDemo(); unchanged(s,'config-save',{assetId:'crm-partners',limit:2},{role:'viewer'});
  assert.equal(act(s,'config-save',{assetId:'crm-partners',limit:2},{role:'no-execute'}).ok,true);
  unchanged(s,'record-request',write(),{role:'no-execute'}); assert.equal(D.query(s,{assetId:'crm-partners'}).ok,true);
});
test('platform mutation rejects authorization version and model errors without changing facts', () => {
  const s=D.createDemo(); for(const extra of [{authorized:false},{confirmed:false},{expectedVersion:999},{modelVersion:'draft'},{values:{unknown:'x'}},{values:{amount:'bad'}}]) unchanged(s,'record-request',write(extra));
  const r=act(s,'record-request',write()); assert.equal(r.ok,true); assert.equal(r.receipt.readback.values.name,'修改后'); assert.equal(r.receipt.recordVersion,2);
  const again=act(s,'record-request',write()); assert.equal(again.ok,true); assert.equal(again.receipt.id,r.receipt.id); assert.equal(s.receipts.length,1);
  unchanged(s,'record-request',write({values:{name:'different'}}));
});
test('platform links validate targets and deletion dependencies then unlink changes readback', () => {
  const s=D.createDemo(); unchanged(s,'record-request',write({operation:'link',targetId:'missing'}));
  const r=act(s,'record-request',write({operation:'link',targetId:'platform-2'})); assert.equal(r.ok,true); assert.ok(r.receipt.readback.links.includes('platform-2'));
  unchanged(s,'record-request',write({operation:'delete',recordId:'platform-2',requestId:'del'}));
  const u=act(s,'record-request',write({operation:'unlink',targetId:'platform-2',requestId:'unlink',expectedVersion:2})); assert.equal(u.ok,true); assert.deepEqual(u.receipt.readback.links,[]);
});
test('platform import is atomic and archive/create/delete maintain receipt provenance', () => {
  const s=D.createDemo(); unchanged(s,'record-request',write({operation:'import',records:[{name:'good',amount:1,date:'2026-10-01',status:'active'},{amount:'bad'}]}));
  const created=act(s,'record-request',write({operation:'create',values:{name:'新增',amount:5,date:'2026-10-01',status:'active'}})); assert.equal(created.ok,true);
  const archived=act(s,'record-request',write({requestId:'archive',operation:'archive',recordId:created.id,expectedVersion:1})); assert.equal(archived.receipt.readback.archived,true);
  const deleted=act(s,'record-request',write({requestId:'delete',operation:'delete',recordId:created.id,expectedVersion:2})); assert.equal(deleted.ok,true); assert.equal(asset(s,'platform-records').records.some(r=>r.id===created.id),false);
});
test('unknown source execution requires readback before retries and nonidempotent repeats reject', () => {
  const s=D.createDemo(), p={assetId:'crm-partners',capabilityId:'cap-crm-update',requestId:'op-1',authorized:true,confirmed:true,modelVersion:'1.0',scenario:'unknown'};
  const r=act(s,'operation-request',p); assert.equal(r.receipt.status,'unknown'); unchanged(s,'operation-request',p);
  const facts=copy(asset(s).records), v=act(s,'operation-verify',{id:r.receipt.id,scenario:'success'}); assert.equal(v.receipt.status,'success'); assert.deepEqual(asset(s).records,facts); assert.equal(v.receipt.verifications.length,1);
  assert.equal(act(s,'operation-request',{...p,scenario:'success'}).receipt.id,r.receipt.id);
  const n={...p,assetId:'erp-orders',capabilityId:'cap-erp-submit',requestId:'no-idem',scenario:'partial',targets:[{targetId:'order-1',authorized:true},{targetId:'order-2',authorized:true}]}; assert.equal(act(s,'operation-request',n).receipt.status,'partial'); unchanged(s,'operation-request',n);
});
test('document upload failure leaves no facts and explicit duplicate version preserves history and scope', () => {
  const s=D.createDemo(), p={assetId:'reference-docs',name:'资料',type:'text/plain',size:20,content:'固定原文',scope:'team',duplicate:'reject'};
  for(const extra of [{scenario:'failure'},{scenario:'cancel'},{type:'application/x-executable'},{size:999999999}]) unchanged(s,'file-add',{...p,...extra});
  const r=act(s,'file-add',p); assert.equal(r.ok,true); unchanged(s,'file-add',p);
  const v=act(s,'file-add',{...p,duplicate:'version',content:'新版本'}); assert.equal(v.ok,true); assert.equal(v.file.version,2); assert.equal(v.file.history[0].content,'固定原文'); assert.equal(v.file.scope,'team');
  assert.equal(act(s,'file-status',{assetId:p.assetId,id:v.id,status:'unavailable'}).ok,true); assert.equal(v.file.status,'unavailable');
});
test('technical quality detects four classes and explanation never edits records', () => {
  const s=D.createDemo(), a=asset(s), before=copy(a.records); assert.equal(act(s,'quality-check',{assetId:a.id}).ok,true);
  for(const type of ['missing','duplicate','format','relation']) assert.ok(a.quality.some(q=>q.type===type),type);
  assert.equal(act(s,'quality-note',{assetId:a.id,index:0,note:'已核对，保留源事实'}).ok,true); assert.deepEqual(a.records,before); assert.equal(a.quality[0].notes.length,1);
});
test('capability references and historical receipts guard removal while config failure is atomic', () => {
  const s=D.createDemo(); unchanged(s,'asset-delete',{id:'crm-partners'}); unchanged(s,'source-save',{id:'crm',name:'坏修改',mode:'invalid'});
  unchanged(s,'config-save',{assetId:'crm-partners',limit:2},{saveFailure:true});
  const r=act(s,'operation-request',{assetId:'crm-partners',capabilityId:'cap-crm-update',requestId:'dep',authorized:true,confirmed:true,modelVersion:'1.0'}); assert.equal(r.ok,true);
  unchanged(s,'capability-delete',{id:'cap-crm-update'});
});
test('editing idle assets preserves records and configuration without requiring a job', () => {
  const s=D.createDemo(), a=asset(s), records=copy(a.records);
  const r=act(s,'asset-save',{id:a.id,name:'CRM 伙伴表修订'}); assert.equal(r.ok,true); assert.equal(a.name,'CRM 伙伴表修订'); assert.deepEqual(a.records,records);
});
test('effective configuration includes immutable mappings and seeded files respect source scope', () => {
  const s=D.createDemo(), a=asset(s); assert.deepEqual(a.effectiveConfig.mappings,a.effectiveMappings); assert.equal(a.effectiveConfig.structureVersion,1);
  assert.equal(act(s,'config-apply',{assetId:'reference-docs'}).ok,true);
  assert.equal(act(s,'config-apply',{assetId:a.id}).ok,true); assert.deepEqual(a.effectiveConfig.mappings,a.effectiveMappings);
});
test('invalid incremental start never consumes generated ids or changes state', () => {
  const s=D.createDemo(), a=asset(s); s.sources[0].incremental=false;
  unchanged(s,'sync-start',{assetId:a.id,incremental:true});
});
test('source implementation rejects missing required inputs and target outside contract scope', () => {
  const s=D.createDemo(), p={assetId:'crm-partners',capabilityId:'cap-crm-update',requestId:'params',authorized:true,confirmed:true,modelVersion:'1.0'};
  unchanged(s,'operation-request',{...p,params:{targetId:'crm-1'}});
  unchanged(s,'operation-request',{...p,params:{targetId:'outside',status:'active'}});
  const r=act(s,'operation-request',{...p,params:{targetId:'crm-1',status:'active'}}); assert.equal(r.ok,true); assert.equal(r.receipt.inputs.targetId,'crm-1'); assert.equal(r.receipt.results[0].target,'crm-1');
});
test('viewer read failures return a failure result without creating a job', () => {
  const s=D.createDemo(), before=copy(s); const r=act(s,'query',{assetId:'crm-partners',scenario:'denied'},{role:'viewer'});
  assert.equal(r.ok,false); assert.equal(r.result.complete,false); assert.deepEqual(s,before);
});
test('asset registration respects maintenance location and source kind', () => {
  const s=D.createDemo(); unchanged(s,'asset-save',{name:'错误平台记录',kind:'platform',sourceId:'crm',entity:'wrong',primaryKey:'id',objectRef:'model-partner',modelVersion:'1.0'});
  unchanged(s,'source-save',{id:'crm',kind:'platform'});
});
test('filter and calculation field errors cannot become complete empty or zero results', () => {
  const s=D.createDemo(); assert.equal(D.query(s,{assetId:'erp-orders',sort:'missing'}).ok,false);
  assert.equal(D.query(s,{assetId:'erp-orders',aggregate:'sum',field:'missing'}).ok,false);
  assert.equal(D.query(s,{assetId:'erp-orders',filter:{field:'amount',operator:'gt',value:'invalid'}}).ok,false);
});
test('disabled source permits saving a repair but blocks applying or running it', () => {
  const s=D.createDemo(); assert.equal(act(s,'source-status',{id:'crm',status:'disabled'}).ok,true);
  assert.equal(act(s,'config-save',{assetId:'crm-partners',frequency:'daily'}).ok,true);
  unchanged(s,'config-apply',{assetId:'crm-partners'}); unchanged(s,'sync-start',{assetId:'crm-partners'});
});
test('source structure changes cannot start stale batches and old running batch keeps structure evidence', () => {
  const s=D.createDemo(), a=asset(s), j=act(s,'sync-start',{assetId:a.id}).job, before=copy(j.configSnapshot);
  assert.equal(act(s,'structure-change',{assetId:a.id}).ok,true); assert.deepEqual(j.configSnapshot,before);
  while(j.status==='running') act(s,'job-step',{id:j.id}); unchanged(s,'sync-start',{assetId:a.id});
  const amount=a.mappings.find(m=>m.sourceField==='amount'); assert.equal(act(s,'mapping-delete',{assetId:a.id,id:amount.id}).ok,true);
  assert.equal(act(s,'config-apply',{assetId:a.id}).ok,true); const fresh=act(s,'sync-start',{assetId:a.id}).job;
  assert.equal(fresh.configSnapshot.structureVersion,2); assert.equal(fresh.configSnapshot.structure.some(f=>f.name==='amount'),false); assert.deepEqual(j.configSnapshot,before);
});
test('platform business records never mutate through technical synchronization', () => {
  const s=D.createDemo(); unchanged(s,'sync-start',{assetId:'platform-records'},{role:'no-execute'});
  const j=act(s,'sync-start',{assetId:'crm-partners'}).job; j.assetId='platform-records';
  unchanged(s,'job-step',{id:j.id}); j.status='paused'; unchanged(s,'job-resume',{id:j.id});
});
test('capability input contracts normalize editor serialized fields and reject malformed schemas', () => {
  const s=D.createDemo(), cap=s.capabilities[0];
  assert.equal(act(s,'capability-save',{id:cap.id,name:'编辑能力',input:JSON.stringify(cap.input),output:JSON.stringify(cap.output)}).ok,true);
  assert.deepEqual(cap.input,['targetId','status']); assert.equal(act(s,'operation-request',{assetId:cap.assetId,capabilityId:cap.id,requestId:'edited',authorized:true,confirmed:true,modelVersion:'1.0',params:{targetId:'crm-1',status:'active'}}).ok,true);
  unchanged(s,'capability-save',{name:'非法',sourceId:'crm',assetId:'crm-partners',operation:'update',input:'[broken',output:'receipt',limits:'1',idempotent:true,readback:true});
});
test('published metric selection determines aggregate and rejects unrelated model versions', () => {
  const s=D.createDemo(), q=D.query(s,{assetId:'erp-orders',metric:'sum',aggregate:'count'});
  assert.equal(q.aggregate.type,'sum'); assert.equal(q.aggregate.value,600);
  assert.equal(D.query(s,{assetId:'erp-orders',metric:'sum',modelVersion:'draft'}).ok,false);
  assert.equal(D.query(s,{assetId:'erp-orders',metric:'unpublished'}).ok,false);
});
test('narrowing source scope invalidates old effective read and execution authorization', () => {
  const s=D.createDemo(),j=act(s,'sync-start',{assetId:'crm-partners'}).job; assert.equal(act(s,'source-save',{id:'crm',scope:'team'}).ok,true);
  assert.equal(D.query(s,{assetId:'crm-partners'}).ok,false); unchanged(s,'sync-start',{assetId:'crm-partners'});
  unchanged(s,'operation-request',{assetId:'crm-partners',capabilityId:'cap-crm-update',requestId:'scope',authorized:true,confirmed:true,modelVersion:'1.0'});
  assert.equal(act(s,'config-save',{assetId:'crm-partners',scope:'team'}).ok,true); assert.equal(act(s,'config-apply',{assetId:'crm-partners'}).ok,true);
  assert.equal(D.query(s,{assetId:'crm-partners'}).ok,true);
  unchanged(s,'job-step',{id:j.id});j.status='paused';unchanged(s,'job-resume',{id:j.id});
});
test('new document source versions require an available readable source', () => {
  const s=D.createDemo();act(s,'source-status',{id:'files',status:'disabled'});
  unchanged(s,'file-status',{assetId:'reference-docs',id:'doc-handbook',status:'available',newVersion:true});
});
test('query and runtime job limits are enforced with explicit gaps and alerts preserving snapshots', () => {
  const s=D.createDemo(); act(s,'config-save',{assetId:'erp-orders',limit:1});act(s,'config-apply',{assetId:'erp-orders'});
  const q=D.query(s,{assetId:'erp-orders',aggregate:'sum'}); assert.equal(q.total,1); assert.equal(q.complete,false);assert.ok(q.gaps.some(g=>g.type==='limit'));assert.equal(q.aggregate.value,100);
  const qJob=act(s,'query',{assetId:'erp-orders'}).job;assert.ok(qJob.events.some(e=>e.type==='alert'));
  const j=act(s,'sync-start',{assetId:'crm-partners'}).job,snapshot=copy(j.configSnapshot);act(s,'job-save',{id:j.id,limit:1,alert:'on-failure'});
  act(s,'job-step',{id:j.id});act(s,'job-step',{id:j.id});assert.equal(j.status,'partial');assert.equal(j.checkpoint,1);assert.deepEqual(j.configSnapshot,snapshot);assert.ok(j.events.some(e=>e.type==='alert'));
});
test('writer credential references expose connector write support after successful checks', () => {
  const s=D.createDemo(), r=act(s,'source-save',{name:'可写新库',kind:'database',address:'demo://newdb',credentialRef:'demo-writer',scope:'all',mode:'both',version:'1.0'});
  assert.equal(act(s,'connection-check',{id:r.id,scenario:'success'}).ok,true);assert.equal(s.sources.find(x=>x.id===r.id).writable,true);
  const a=act(s,'asset-save',{name:'新库表',kind:'table',sourceId:r.id,entity:'new',primaryKey:'id',objectRef:'model-partner',modelVersion:'1.0'});
  assert.equal(act(s,'capability-save',{name:'新写能力',sourceId:r.id,assetId:a.id,operation:'update',input:'targetId,status',output:'receipt,readback',limits:'仅示例',idempotent:true,readback:true}).ok,true);
  assert.equal(act(s,'source-save',{id:r.id,writable:false}).ok,true);act(s,'connection-check',{id:r.id,scenario:'success'});assert.equal(s.sources.find(x=>x.id===r.id).writable,false);
});
test('partial source execution requires explicit individually authorized targets and reconciliation is distinct', () => {
  const s=D.createDemo(), p={assetId:'crm-partners',capabilityId:'cap-crm-update',requestId:'explicit',authorized:true,confirmed:true,modelVersion:'1.0',params:{targetId:'crm-1',status:'active'},scenario:'partial'};
  unchanged(s,'operation-request',p);unchanged(s,'operation-request',{...p,targets:[{targetId:'crm-1',authorized:true},{targetId:'crm-2',authorized:false}]});
  const r=act(s,'operation-request',{...p,targets:[{targetId:'crm-1',authorized:true},{targetId:'crm-2',authorized:true}]}).receipt;
  const initial=copy(r.results),facts=copy(asset(s).records);assert.deepEqual(r.results.map(x=>x.target),['crm-1','crm-2']);
  assert.equal(act(s,'operation-verify',{id:r.id,scenario:'success'}).ok,true);assert.deepEqual(r.results,initial);assert.ok(r.currentResults.every(x=>x.status==='success'));assert.equal(r.status,'success');assert.deepEqual(asset(s).records,facts);
});
test('connection check messages distinguish credential permission and connectivity failures', () => {
  for(const [scenario,message] of [['credential','凭据失效'],['permission','权限不足'],['failure','连接失败']]) { const s=D.createDemo();assert.ok(act(s,'connection-check',{id:'crm',scenario}).message.includes(message)); }
});
test('professional source write declarations cannot override a checked read-only credential', () => {
  const s=D.createDemo();assert.ok(s.sources.every(src=>src.checkResult&&src.checkResult.credentialRef===src.credentialRef));
  const p={assetId:'crm-partners',capabilityId:'cap-crm-update',requestId:'credential-guard',authorized:true,confirmed:true,modelVersion:'1.0',params:{targetId:'crm-1',status:'active'}};
  assert.equal(act(s,'source-save',{id:'crm',credentialRef:'demo-reader'}).ok,true);assert.equal(s.sources[0].checkStatus,'unchecked');unchanged(s,'operation-request',p);
  act(s,'connection-check',{id:'crm',scenario:'success'});assert.equal(s.sources[0].checkResult.writable,false);
  assert.equal(act(s,'source-save',{id:'crm',writable:true}).ok,true);assert.equal(s.sources[0].writable,false);unchanged(s,'operation-request',p);
  act(s,'connection-check',{id:'crm',scenario:'success'});assert.equal(s.sources[0].writable,false);unchanged(s,'operation-request',p);
  assert.equal(act(s,'source-save',{id:'crm',credentialRef:'demo-writer',writable:true}).ok,true);unchanged(s,'operation-request',p);
  act(s,'connection-check',{id:'crm',scenario:'success'});assert.equal(act(s,'operation-request',p).ok,true);
  act(s,'source-save',{id:'crm',writable:false});act(s,'connection-check',{id:'crm',scenario:'success'});assert.equal(s.sources[0].writable,false);
});
