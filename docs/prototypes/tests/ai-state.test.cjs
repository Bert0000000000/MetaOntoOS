const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
let AI = {};
try { AI = require('../assets/ai-state.js'); } catch (error) { if (error.code !== 'MODULE_NOT_FOUND') throw error; }
const copy = value => JSON.parse(JSON.stringify(value));
function demo() { assert.equal(typeof AI.createDemo, 'function', 'AI resource behavior must be implemented'); return AI.createDemo(); }
function freeze(value) { if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(freeze); } return value; }
function act(state, action, payload = {}, context = {}) { return AI.dispatch(state, action, payload, context); }
function success(state, action, payload = {}, context = {}) { const result = act(state, action, payload, context); assert.equal(result.ok, true, result.message); assert.notEqual(result.state, state); assert.equal(result.state.revision, state.revision + 1); return result; }
function rejection(state, action, payload = {}, context = {}) { const before = copy(state); const result = act(freeze(state), action, payload, context); assert.equal(result.ok, false); assert.equal(result.state, state); assert.deepEqual(state, before); return result; }
function edit(state, id, changes) { const resource = AI.resource(state, id); return success(state, 'resource-save', {id, type:resource.type, name:resource.name, config:{...AI.config(state, id), ...changes}}).state; }
const document = changes => ({id:'doc-scope-test',title:'客户核对资料',content:'客户主体标识为 C-100。核对记录必须保留原文依据。',source:'数据中心固定样例',sourceVersion:1,scope:'business',status:'pending',version:1,indexVersion:0,tags:['核对'],expires:'2028-12-31',...changes});
function library(state, documents) { return success(state, 'resource-save', {id:'knowledge-test',type:'knowledge',name:'隔离核对知识库',config:{description:'隔离样例',dependencies:[],documents,directories:['核对'],tags:['样例'],semantics:[]}}).state; }

// Break caught: replacing published configuration during an ordinary draft save.
test('R01 draft edits and publication preserve the previous explicit resource version', () => {
  const original = freeze(demo());
  const changed = edit(original, 'employee-analyst', {instructions:'先按原文整理，再明确缺口。'});
  assert.equal(AI.config(changed, 'employee-analyst').instructions, '先按原文整理，再明确缺口。');
  assert.notEqual(AI.config(changed, 'employee-analyst', 1).instructions, '先按原文整理，再明确缺口。');
  const published = success(changed, 'resource-publish', {id:'employee-analyst'}).state;
  assert.equal(AI.resource(published, 'employee-analyst').version, 2);
  assert.equal(AI.config(published, 'employee-analyst', 2).instructions, '先按原文整理，再明确缺口。');
  assert.equal(AI.config(published, 'employee-analyst', 1).instructions, AI.config(original, 'employee-analyst', 1).instructions);
  const read = AI.config(published, 'employee-analyst', 1); read.instructions = 'outside mutation';
  assert.notEqual(AI.config(published, 'employee-analyst', 1).instructions, 'outside mutation');
});

// Break caught: cascading deletion destroys a resource still referenced by employees or teams.
test('R02 dependency consumers block deletion and team members use the same employee resource', () => {
  const state = demo();
  assert.ok(AI.consumers(state, 'skill-evidence').some(row => row.id === 'employee-analyst' && row.version === 1));
  assert.ok(AI.consumers(state, 'employee-analyst').some(row => row.id === 'team-analysis' && row.kind === 'team'));
  rejection(state, 'resource-delete', {id:'skill-evidence'});
  rejection(demo(), 'resource-delete', {id:'employee-analyst'});
});

// Break caught: an unreferenced draft cannot complete normal create/edit/delete management.
test('R03 an unreferenced library can be created and deleted without altering other resources', () => {
  const original = demo(); const created = library(original, []);
  assert.equal(AI.resource(created, 'knowledge-test').status, 'draft');
  const removed = success(created, 'resource-delete', {id:'knowledge-test'}).state;
  assert.equal(AI.resource(removed, 'knowledge-test'), null);
  assert.equal(removed.resources.length, original.resources.length);
  rejection(demo(), 'resource-save', {type:'knowledge',name:AI.resource(original,'knowledge-handbook').name,config:{description:'',dependencies:[],documents:[]}});
});

// Break caught: a saved dangling reference becomes an effective employee configuration.
test('R04 publication rejects missing dependencies and missing explicit versions', () => {
  let state = edit(demo(), 'employee-analyst', {dependencies:[{id:'skill-missing',version:1}]});
  rejection(state, 'resource-publish', {id:'employee-analyst'});
  state = edit(demo(), 'employee-analyst', {dependencies:[{id:'skill-evidence',version:98}]});
  assert.equal(AI.checkResource(state, 'employee-analyst').ok, false);
  rejection(state, 'resource-publish', {id:'employee-analyst'});
});

// Break caught: stopped dependencies and recursive dependency graphs pass readiness checks.
test('R05 dependency readiness rejects stopped resources and cycles', () => {
  const stopped = success(demo(), 'resource-status', {id:'skill-evidence',status:'disabled'}).state;
  assert.equal(AI.checkResource(stopped, 'employee-analyst').ok, false);
  rejection(stopped, 'resource-test', {id:'employee-analyst',input:{question:'核对客户'}});
  const cyclic = demo();
  for (const config of [cyclic.resources.find(r=>r.id==='knowledge-handbook').draft,cyclic.resources.find(r=>r.id==='knowledge-handbook').published,cyclic.resources.find(r=>r.id==='knowledge-handbook').history[0].config]) config.dependencies = [{id:'skill-evidence',version:1}];
  assert.equal(AI.checkResource(cyclic, 'skill-evidence').ok, false);
});

// Break caught: viewer context can mutate configuration or append a simulated execution record.
test('R06 read-only users cannot manage, search, index, or run resource actions', () => {
  const cases = [
    ['resource-save',{id:'knowledge-new',type:'knowledge',name:'新库',config:{dependencies:[],documents:[]}}],
    ['resource-publish',{id:'employee-analyst'}],['resource-status',{id:'model-external',status:'disabled'}],['resource-delete',{id:'model-external'}],
    ['knowledge-document-save',{id:'knowledge-handbook',document:document()}],['knowledge-document-delete',{id:'knowledge-handbook',documentId:'doc-handbook'}],
    ['knowledge-index',{id:'knowledge-handbook'}],['knowledge-search',{id:'knowledge-handbook',query:'客户'}],['resource-test',{id:'model-external',input:{question:'核对客户'}}]
  ];
  for (const [action,payload] of cases) rejection(demo(), action, payload, {role:'viewer'});
});

// Break caught: failed save/apply paths mutate caller-owned state before returning an error.
test('R07 save and apply failures keep the exact original state', () => {
  rejection(demo(), 'resource-save', {id:'employee-analyst',type:'employee',name:'分析员工',config:{}}, {scene:'saveFailure'});
  rejection(demo(), 'resource-publish', {id:'employee-analyst'}, {scene:'applyFailure'});
  rejection(demo(), 'resource-test', {id:'model-external',input:{question:'核对客户'}}, {scene:'denied'});
});

// Break caught: corrupt persistent state is silently filled in and reported as usable.
test('R08 stored state validation rejects structural corruption without repair', () => {
  const state = demo(); assert.equal(AI.validateState(state).ok, true);
  delete state.loads; const before = copy(state);
  assert.equal(AI.validateState(state).ok, false); assert.deepEqual(state,before);
  assert.equal(AI.validateState(null).ok, false);
  const duplicate=demo(); duplicate.resources.push(copy(duplicate.resources[0])); assert.equal(AI.validateState(duplicate).ok,false);
  const broken=demo(); broken.resources[0].draft.documents[0].sourceVersion='bad'; assert.equal(AI.validateState(broken).ok,false);
});

// Break caught: updated source content remains searchable through an old processing index.
test('R09 source updates invalidate indexing until a new index retains the new source version', () => {
  let state=library(demo(),[document()]);
  state=success(state,'knowledge-index',{id:'knowledge-test'}).state;
  let searched=success(state,'knowledge-search',{id:'knowledge-test',query:'C-100',scope:'business'});
  assert.equal(searched.details.results[0].sourceVersion,1); assert.equal(searched.details.results[0].indexVersion,1);
  state=success(searched.state,'knowledge-document-save',{id:'knowledge-test',document:document({content:'客户主体标识改为 C-200。',sourceVersion:2})}).state;
  assert.equal(AI.config(state,'knowledge-test').documents[0].status,'pending');
  const stale=success(state,'knowledge-search',{id:'knowledge-test',query:'C-200',scope:'business'}); assert.equal(stale.details.results.length,0);
  state=success(stale.state,'knowledge-index',{id:'knowledge-test'}).state;
  searched=success(state,'knowledge-search',{id:'knowledge-test',query:'C-200',scope:'business'});
  assert.equal(searched.details.results[0].sourceVersion,2); assert.equal(searched.details.results[0].documentVersion,2); assert.equal(searched.details.results[0].indexVersion,2);
});

// Break caught: requested query scope expands current authorization beyond document access.
test('R10 knowledge retrieval intersects requested and currently authorized scopes', () => {
  let state=library(demo(),[document(),document({id:'doc-finance',scope:'finance',content:'客户财务底稿为 F-9。'})]);
  state=success(state,'knowledge-index',{id:'knowledge-test'}).state;
  const allowed=success(state,'knowledge-search',{id:'knowledge-test',query:'客户',scope:'all'},{scopes:['business']});
  assert.deepEqual(allowed.details.results.map(result=>result.documentId),['doc-scope-test']);
  const reduced=success(allowed.state,'knowledge-search',{id:'knowledge-test',query:'客户',scope:'business'},{scopes:[]});
  assert.equal(reduced.details.results.length,0);
});

// Break caught: expired and disabled documents remain usable because an index exists.
test('R11 expiration and deactivation remove documents from subsequent retrieval', () => {
  let state=library(demo(),[document({expires:'2026-01-01'}),document({id:'doc-disabled',status:'disabled'})]);
  state=success(state,'knowledge-index',{id:'knowledge-test'}).state;
  const searched=success(state,'knowledge-search',{id:'knowledge-test',query:'客户'},{now:'2026-10-14T12:00:00+08:00'});
  assert.equal(searched.details.results.length,0); assert.ok(searched.details.omitted.some(row=>row.reason==='expired')); assert.ok(searched.details.omitted.some(row=>row.reason==='disabled'));
});

// Break caught: revisions or document removal retroactively rewrite evidence saved in a query record.
test('R12 retrieval receipts retain original text and source versions after deletion', () => {
  let state=library(demo(),[document()]); state=success(state,'knowledge-index',{id:'knowledge-test'}).state;
  const searched=success(state,'knowledge-search',{id:'knowledge-test',query:'C-100'}); const evidence=copy(searched.details.results[0]);
  const deleted=success(searched.state,'knowledge-document-delete',{id:'knowledge-test',documentId:'doc-scope-test'}).state;
  const record=deleted.records.find(row=>row.id===searched.id);
  assert.deepEqual(record.results[0],evidence); assert.equal(record.results[0].original,'客户主体标识为 C-100。核对记录必须保留原文依据。');
  rejection(deleted,'resource-delete',{id:'knowledge-test'});
});

// Break caught: source failure creates a successful index or leaks partially mutated drafts.
test('R13 unavailable knowledge sources refuse processing and retrieval immutably', () => {
  rejection(library(demo(),[document()]),'knowledge-index',{id:'knowledge-test'},{scene:'sourceUnavailable'});
  rejection(demo(),'knowledge-search',{id:'knowledge-handbook',query:'客户'},{scene:'sourceUnavailable'});
});

// Break caught: a source disagreement overwrites a published ontology definition.
test('R14 semantic disagreement is returned as a candidate with its published source', () => {
  const searched=success(demo(),'knowledge-search',{id:'knowledge-handbook',query:'客户'});
  const diffs=searched.details.results.flatMap(row=>row.semanticDiffs||[]);
  assert.ok(diffs.some(diff=>diff.status==='difference'&&diff.candidate===true&&diff.formalDefinitionCreated===false));
  assert.ok(diffs.every(diff=>diff.semanticVersion===1&&diff.semanticStatus==='published'));
  assert.equal('ontology' in searched.state,false);
});

// Break caught: method trial omits defined steps, assumptions, or source evidence.
test('R15 method trials follow their steps and retain source and implementation references', () => {
  const result=success(demo(),'resource-test',{id:'method-compare',input:{question:'核对客户资料',assumptionsMet:true}});
  assert.equal(result.details.steps.length,3); assert.ok(result.details.sources.some(row=>row.documentId==='doc-handbook'));
  assert.ok(result.details.implementations.some(row=>row.id==='skill-evidence'&&row.version===1));
  rejection(demo(),'resource-test',{id:'method-compare',input:{question:'核对客户资料',assumptionsMet:false}});
});

// Break caught: skill discovery is reported as content loading without reading its relative files.
test('R16 skill trial reads fixed content and validates input instead of executing code', () => {
  const result=success(demo(),'resource-test',{id:'skill-evidence',version:1,input:{question:'核对客户资料'}});
  assert.equal(result.details.skills[0].summaryStatus,'discovered'); assert.equal(result.details.skills[0].contentStatus,'loaded');
  assert.ok(result.details.skills[0].content.includes('原文')); assert.equal(result.details.skills[0].resourceBase,'ai-resource://skill-evidence@1/');
  assert.equal(result.details.executedCode,false); assert.ok(result.details.output.citations.length>0);
  rejection(demo(),'resource-test',{id:'skill-evidence',input:{question:19}});
  rejection(demo(),'resource-test',{id:'skill-evidence',input:{question:'核对客户'}},{scene:'incompatible'});
  rejection(demo(),'resource-test',{id:'skill-evidence',input:{question:'核对客户'}},{scene:'loadFailure'});
});

// Break caught: missing skill files or tools outside a caller's granted range pass package checks.
test('R17 package checks reject unsafe paths, missing files, and unauthorized tools', () => {
  const missing=edit(demo(),'skill-evidence',{files:[]}); rejection(missing,'resource-publish',{id:'skill-evidence'});
  const unsafe=edit(demo(),'skill-evidence',{files:[{path:'../escape.js',content:'fixed'}]}); rejection(unsafe,'resource-publish',{id:'skill-evidence'});
  rejection(demo(),'resource-test',{id:'skill-evidence',input:{question:'核对客户'}},{allowedTools:[]});
  const invalidOutput=edit(demo(),'skill-evidence',{outputSchema:{type:'object',required:['unavailableField'],properties:{unavailableField:{type:'string'}}}});
  rejection(invalidOutput,'resource-test',{id:'skill-evidence',input:{question:'核对客户'}});
});

// Break caught: model trials ignore context limits or omit actual configuration and usage.
test('R18 model calls retain explicit configuration and reject excessive context', () => {
  const result=success(demo(),'resource-test',{id:'model-external',version:1,input:{question:'核对客户',contextTokens:120}});
  assert.equal(result.details.actualModelId,'model-external'); assert.equal(result.details.modelVersion,1); assert.equal(result.details.attempts.length,1);
  assert.ok(result.details.usage.inputTokens>0); assert.ok(result.details.durationMs>0); assert.equal(result.details.simulated,true);
  rejection(demo(),'resource-test',{id:'model-external',input:{question:'核对客户',contextTokens:999999}});
  rejection(demo(),'resource-test',{id:'model-external',input:{question:'核对客户'}},{credentialStatus:'invalid'});
});

// Break caught: a timeout silently switches to an unapproved backup or ignores retry caps.
test('R19 model timeout uses only an allowed compatible backup and preserves main failures', () => {
  const recovered=success(demo(),'resource-test',{id:'model-external',input:{question:'核对客户',allowBackup:true,requiredCapabilities:['text']}},{scene:'modelTimeout'});
  assert.equal(recovered.details.actualModelId,'model-internal'); assert.equal(recovered.details.status,'succeeded');
  assert.equal(recovered.details.attempts.filter(row=>row.modelId==='model-external').length,2); assert.ok(recovered.details.attempts.some(row=>row.modelId==='model-internal'&&row.status==='succeeded'));
  const refused=success(demo(),'resource-test',{id:'model-external',input:{question:'核对客户',allowBackup:false}},{scene:'modelTimeout'});
  assert.equal(refused.details.actualModelId,null); assert.equal(refused.details.status,'timed-out'); assert.equal(refused.details.attempts.length,2);
  const constrained=success(demo(),'resource-test',{id:'model-external',input:{question:'核对客户',allowBackup:true,requiredCapabilities:['vision']}},{scene:'modelTimeout'});
  assert.equal(constrained.details.actualModelId,null); assert.ok(!constrained.details.attempts.some(row=>row.modelId==='model-internal'));
});

// Break caught: discovery and calls lack tool contract versions or fabricate business writes.
test('R20 MCP discovery, read calls, and application write references remain distinct', () => {
  const discovered=success(demo(),'resource-test',{id:'mcp-business',input:{operation:'discover',query:'读取'}});
  assert.equal(discovered.details.matches.length,1); assert.equal(discovered.details.matches[0].id,'business-read');
  const read=success(discovered.state,'resource-test',{id:'mcp-business',input:{operation:'call',toolId:'business-read',arguments:{objectId:'customer-demo'},toolVersion:1}});
  assert.equal(read.details.call.toolVersion,1); assert.equal(read.details.output.objectId,'customer-demo');
  const write=success(read.state,'resource-test',{id:'mcp-business',input:{operation:'call',toolId:'business-write',arguments:{objectId:'customer-demo',proposal:'核对资料'}}});
  assert.equal(write.details.status,'pending-confirmation'); assert.equal(write.details.businessAction.centre,'APP'); assert.equal(write.details.businessAction.status,'pending-confirmation');
  assert.equal(write.details.businessAction.executed,false); assert.equal(write.details.businessAction.businessSuccess,false);
});

// Break caught: an MCP call accepts bad parameters, stale contracts, disabled tools, or denied scope.
test('R21 MCP calls reject malformed arguments, contract conflicts, and access revocation', () => {
  const payload={id:'mcp-business',input:{operation:'call',toolId:'business-read',arguments:{objectId:'customer-demo'}}};
  rejection(demo(),'resource-test',{...payload,input:{...payload.input,arguments:{}}});
  rejection(demo(),'resource-test',{...payload,input:{...payload.input,toolVersion:2}});
  rejection(demo(),'resource-test',payload,{allowedTools:[]});
  const state=demo(); state.resources.find(row=>row.id==='mcp-business').draft.tools[0].status='disabled'; rejection(state,'resource-test',payload);
});

// Break caught: external task cancellation is mistaken for local collaboration or business rollback.
test('R22 external service receipts keep delegated progress, messages, and unconfirmed cancellation', () => {
  const result=success(demo(),'resource-test',{id:'service-review',input:{question:'核对资料',message:'请补充出处'}});
  assert.equal(result.details.kind,'service-test'); assert.equal(result.details.interactionKind,'external-service'); assert.ok(result.details.externalTaskId); assert.equal(result.details.messages.length,1); assert.ok(result.details.output.reference);
  const cancelled=success(result.state,'resource-test',{id:'service-review',input:{question:'核对资料',event:'cancel'}},{scene:'cancelUnknown'});
  assert.equal(cancelled.details.externalStatus,'cancel-unknown'); assert.equal(cancelled.details.businessReverted,false);
  const timeout=success(demo(),'resource-test',{id:'service-review',input:{question:'核对资料'}},{scene:'modelTimeout'}); assert.equal(timeout.details.status,'timed-out');
});

// Break caught: dsh trial loses platform-to-host references or treats an unsupported version as applied.
test('R23 dsh trials map context and interruption while unsupported capabilities block application', () => {
  const result=success(demo(),'resource-test',{id:'dsh-platform',input:{question:'核对资料',event:'interrupt'}});
  assert.ok(result.details.mapping.platformTaskId); assert.ok(result.details.mapping.hostSessionId); assert.ok(result.details.mapping.hostTaskId); assert.ok(result.details.mapping.resultRef);
  assert.ok(result.details.events.some(event=>event.event==='interrupt')); assert.equal(result.details.source,'AI 中心'); assert.equal(result.details.realHostApplied,false);
  const wrong=edit(demo(),'dsh-platform',{componentVersion:'0.0.0',enabledCapabilities:[]}); rejection(wrong,'resource-test',{id:'dsh-platform',input:{question:'核对资料'}});
});

// Break caught: employee trial merges every employee's tools instead of enforcing its own dependencies.
test('R24 employee trial uses its own model, knowledge, method, skill and granted tool scope', () => {
  const analyst=success(demo(),'resource-test',{id:'employee-analyst',version:1,input:{question:'核对客户资料'}});
  assert.equal(analyst.details.employeeId,'employee-analyst'); assert.equal(analyst.details.model.id,'model-external');
  assert.ok(analyst.details.knowledge.some(row=>row.id==='knowledge-handbook')); assert.ok(analyst.details.methods.some(row=>row.id==='method-compare')); assert.ok(analyst.details.skills.some(row=>row.id==='skill-evidence'&&row.contentStatus==='loaded'));
  assert.deepEqual(analyst.details.tools.map(row=>row.id),['business-read']); assert.equal(analyst.details.businessSuccess,false); assert.ok(analyst.details.output.citations.length>0);
  rejection(demo(),'resource-test',{id:'employee-analyst',input:{question:'核对客户'}},{identityStatus:'invalid'});
  rejection(demo(),'resource-test',{id:'employee-analyst',input:{question:'核对客户'}},{scopes:[]});
});

// Break caught: a mutable draft replaces a pinned trial or consumers fail to see saved evidence references.
test('R25 pinned trial snapshots survive later publication and prevent referenced deletion', () => {
  const trial=success(demo(),'resource-test',{id:'model-external',version:1,input:{question:'核对客户'}});
  const snapshot=copy(trial.details.snapshot);
  let changed=edit(trial.state,'model-external',{modelId:'external-demo-v2'}); changed=success(changed,'resource-publish',{id:'model-external'}).state;
  assert.deepEqual(changed.records.find(row=>row.id===trial.id).snapshot,snapshot);
  assert.equal(changed.records.find(row=>row.id===trial.id).snapshot.resources.find(row=>row.id==='model-external').config.modelId,'external-demo');
  assert.ok(AI.consumers(changed,'model-external').some(row=>row.kind==='record'));
});

// Break caught: unsafe remote endpoints or actual credential values are accepted into simulation state.
test('R26 configuration rejects non-simulation endpoints and secret material', () => {
  rejection(demo(),'resource-save',{id:'model-external',type:'model',name:'外部模型服务',config:{...AI.config(demo(),'model-external'),endpoint:'https://actual.example.com/api'}});
  rejection(demo(),'resource-save',{id:'model-external',type:'model',name:'外部模型服务',config:{...AI.config(demo(),'model-external'),apiKey:'never-store-secret'}});
});

// Break caught: browser usage eagerly requires runtime or cannot consume AIResources before AIRuntime exists.
test('R27 browser module can manage resources without an eagerly loaded runtime', () => {
  assert.equal(typeof AI.dispatch,'function');
  const source=fs.readFileSync(path.join(__dirname,'../assets/ai-state.js'),'utf8'); const context=vm.createContext({}); vm.runInContext(source,context);
  const state=context.AIResources.createDemo(); const trial=context.AIResources.dispatch(state,'resource-test',{id:'model-external',input:{question:'核对客户'}});
  assert.equal(trial.ok,true); const missing=context.AIResources.dispatch(state,'runtime-load',{teamId:'team-analysis'}); assert.equal(missing.ok,false); assert.equal(missing.state,state);
});

// Break caught: a declared tool is accepted even though no referenced service provides its contract.
test('R28 skill and employee checks reject tool declarations absent from their service contracts', () => {
  let state=edit(demo(),'skill-evidence',{allowedTools:['business-delete-unregistered']});
  rejection(state,'resource-publish',{id:'skill-evidence'});
  state=edit(demo(),'employee-analyst',{allowedTools:['business-delete-unregistered']});
  rejection(state,'resource-test',{id:'employee-analyst',input:{question:'核对资料'}});
});

// Break caught: a partial tool response is returned as a normal successful read or completed business write.
test('R29 partial MCP reads and unknown write outcomes retain their uncertainty', () => {
  const read=success(demo(),'resource-test',{id:'mcp-business',input:{operation:'call',toolId:'business-read',arguments:{objectId:'customer-demo'}}},{scene:'partial'});
  assert.equal(read.details.status,'partial'); assert.ok(read.details.gaps.length>0);
  const write=success(demo(),'resource-test',{id:'mcp-business',input:{operation:'call',toolId:'business-write',arguments:{objectId:'customer-demo',proposal:'核对资料'}}},{scene:'partial'});
  assert.equal(write.details.businessAction.status,'unknown'); assert.equal(write.details.businessAction.businessSuccess,false); assert.equal(write.details.businessAction.executed,false);
});

// Break caught: generic knowledge configuration editing bypasses document revision and index invalidation.
test('R30 generic knowledge edits preserve document history and invalidate changed content indexing', () => {
  const state=demo(), documents=AI.config(state,'knowledge-handbook').documents;
  documents[0].content='客户资料已经更新为新口径。';
  const changed=edit(state,'knowledge-handbook',{documents});
  const doc=AI.config(changed,'knowledge-handbook').documents[0];
  assert.equal(doc.version,2); assert.equal(doc.indexVersion,1); assert.equal(doc.status,'pending'); assert.equal(doc.chunks.length,0);
  assert.equal(doc.history[0].config.version,1); assert.ok(doc.history[0].config.content.includes('旧资料'));
  rejection(changed,'resource-publish',{id:'knowledge-handbook'});
  const searched=success(changed,'knowledge-search',{id:'knowledge-handbook',query:'新口径'}); assert.equal(searched.details.results.length,0);
});

// Break caught: host events or external delegation use scopes/capabilities that were never configured.
test('R31 external service scope and dsh event capabilities are enforced at trial time', () => {
  rejection(demo(),'resource-test',{id:'service-review',input:{question:'核对资料'}},{scopes:[]});
  const noInterrupt=edit(demo(),'dsh-platform',{enabledCapabilities:['AgentTeam','SKILL','task','resume']});
  rejection(noInterrupt,'resource-test',{id:'dsh-platform',input:{question:'核对资料',event:'interrupt'}});
  rejection(demo(),'resource-test',{id:'dsh-platform',input:{question:'核对资料'}},{scopes:[]});
});

// Break caught: model trial picks current backup configuration instead of the explicitly pinned version.
test('R32 model fallback retains a pinned backup configuration after the backup changes', () => {
  let state=edit(demo(),'model-internal',{modelId:'internal-new',capabilities:['vision']});
  state=success(state,'resource-publish',{id:'model-internal'}).state;
  const recovered=success(state,'resource-test',{id:'model-external',version:1,input:{question:'核对资料',allowBackup:true,requiredCapabilities:['text']}},{scene:'modelTimeout'});
  assert.equal(recovered.details.actualModelId,'model-internal'); assert.equal(recovered.details.modelVersion,1); assert.equal(recovered.details.modelIdentifier,'internal-demo');
});

// Break caught: first-use demo cannot execute the fixed reference/open evaluation examples.
test('R33 demo evaluation delegates to the real runtime and does not pass an unreferenced sample', () => {
  const result=success(demo(),'evaluation-run',{setId:'eval-evidence',targetId:'employee-analyst',targetKind:'employee'});
  assert.equal(result.details.samples.length,2); assert.equal(result.details.summary.passed,1); assert.equal(result.details.summary.pending,1);
  assert.equal(result.details.samples.find(row=>row.id==='sample-open').status,'pending-human');
  assert.equal(result.details.samples[0].scores.model.provenance,'simulated-model');
});

// Break caught: editing a draft makes the still-published employee version unavailable to the host.
test('R34 draft editing does not block the runtime from loading the prior published configuration', () => {
  const original=demo(), baseline=success(original,'runtime-load',{teamId:'team-analysis'});
  const changed=edit(baseline.state,'employee-analyst',{instructions:'尚未发布的新提示'});
  const loaded=success(changed,'runtime-load',{teamId:'team-analysis'});
  const analyst=loaded.details.members.find(member=>member.employeeId==='employee-analyst');
  assert.equal(analyst.instructions,AI.config(original,'employee-analyst',1).instructions); assert.equal(analyst.employeeVersion,1);
  assert.notEqual(analyst.instructions,'尚未发布的新提示');
  assert.equal(loaded.details.members.find(member=>member.employeeId==='employee-reviewer').model.id,'model-internal');
});

// Break caught: malformed nested team/receipt data survives persistence validation until rendering crashes.
test('R35 validation rejects broken published members and non-simulation receipts', () => {
  const team=demo(); team.teams[0].published.members='broken'; assert.equal(AI.validateState(team).ok,false);
  const receipt=demo(); receipt.records.push({id:'bad-record',resourceId:'model-external',simulated:false,snapshot:{}}); assert.equal(AI.validateState(receipt).ok,false);
  const history=demo(); history.resources[0].history[0].config.documents[0].chunks=[{id:'bad-chunk',text:'x',start:'bad',end:2}]; assert.equal(AI.validateState(history).ok,false);
});

// Break caught: a pinned old knowledge snapshot bypasses current source access revocation.
test('R36 historical knowledge retrieval still checks the current document scope', () => {
  const state=success(demo(),'knowledge-document-save',{id:'knowledge-handbook',document:{...AI.config(demo(),'knowledge-handbook').documents[0],scope:'finance'}}).state;
  const result=success(state,'knowledge-search',{id:'knowledge-handbook',version:1,query:'旧资料',scope:'business'},{scopes:['business']});
  assert.equal(result.details.results.length,0); assert.ok(result.details.omitted.some(row=>row.documentId==='doc-handbook'&&row.reason==='scope-denied'));
});

// Break caught: malformed skill or tool structure declarations can become a published contract.
test('R37 publication refuses malformed input and output schema declarations', () => {
  const skill=edit(demo(),'skill-evidence',{inputSchema:{type:'object',required:'question',properties:{question:{type:'string'}}}}); rejection(skill,'resource-publish',{id:'skill-evidence'});
  const state=demo(), tools=AI.config(state,'mcp-business').tools; tools[0].outputSchema={type:'invalid'};
  rejection(edit(state,'mcp-business',{tools}),'resource-publish',{id:'mcp-business'});
});

// Break caught: the UI's multiple requested scopes suppress all results or broaden current access.
test('R38 multi-scope retrieval accepts UI arrays and still intersects present authorization', () => {
  let state=library(demo(),[document(),document({id:'doc-finance',scope:'finance',content:'客户财务核对资料。'})]); state=success(state,'knowledge-index',{id:'knowledge-test'}).state;
  const both=success(state,'knowledge-search',{id:'knowledge-test',query:'客户',scope:['business','finance']},{scopes:['business','finance']}); assert.equal(both.details.results.length,2);
  const limited=success(both.state,'knowledge-search',{id:'knowledge-test',query:'客户',scope:['business','finance']},{scopes:['business']}); assert.deepEqual(limited.details.results.map(row=>row.documentId),['doc-scope-test']);
});

// Break caught: a pinned old MCP configuration bypasses current provider tool withdrawal or contract revision.
test('R39 pinned tool trials still check currently published status and provider contract versions', () => {
  const original=demo(), disabledTools=AI.config(original,'mcp-business').tools; disabledTools[0].status='disabled';
  let state=edit(original,'mcp-business',{tools:disabledTools}); state=success(state,'resource-publish',{id:'mcp-business'}).state;
  rejection(state,'resource-test',{id:'mcp-business',version:1,input:{operation:'call',toolId:'business-read',arguments:{objectId:'customer-demo'}}});
  const revisedTools=AI.config(demo(),'mcp-business').tools; revisedTools[0].version=2;
  state=success(edit(demo(),'mcp-business',{tools:revisedTools}),'resource-publish',{id:'mcp-business'}).state;
  rejection(state,'resource-test',{id:'mcp-business',version:1,input:{operation:'call',toolId:'business-read',arguments:{objectId:'customer-demo'}}});
});

// Break caught: caller resource-level revocation is ignored while a configured dependency remains present.
test('R40 resource-level grants restrict trials and nested dependencies before a receipt is exposed', () => {
  rejection(demo(),'resource-test',{id:'model-external',input:{question:'核对客户'}},{deniedResourceIds:['model-external']});
  rejection(demo(),'resource-test',{id:'skill-evidence',input:{question:'核对客户'}},{deniedResourceIds:['knowledge-handbook']});
  rejection(demo(),'knowledge-search',{id:'knowledge-handbook',query:'客户'},{allowedResourceIds:[]});
});

// Break caught: editing visible document fields resets hidden source failure or semantic provenance.
test('R41 partial document edits preserve semantic claims and current source availability', () => {
  const original=demo(), initial=AI.config(original,'knowledge-handbook').documents[0];
  let state=success(original,'knowledge-document-save',{id:'knowledge-handbook',document:{...initial,sourceStatus:'unavailable',status:'disabled'}}).state;
  state=success(state,'knowledge-document-save',{id:'knowledge-handbook',document:{id:'doc-handbook',title:initial.title,content:initial.content,source:initial.source,sourceVersion:1,scope:'business',tags:initial.tags,expires:initial.expires}}).state;
  assert.equal(AI.config(state,'knowledge-handbook').documents[0].sourceStatus,'unavailable'); assert.equal(AI.config(state,'knowledge-handbook').documents[0].status,'disabled'); assert.deepEqual(AI.config(state,'knowledge-handbook').documents[0].semanticClaims,initial.semanticClaims);
  rejection(state,'knowledge-index',{id:'knowledge-handbook'});
});

// Break caught: a field named credentialRef is used to persist a pasted credential rather than a fixed reference.
test('R42 resource saving accepts only the fixed demonstration credential and identity references', () => {
  rejection(demo(),'resource-save',{id:'model-external',type:'model',name:'外部模型服务',config:{...AI.config(demo(),'model-external'),credentialRef:'sk-this-must-not-be-persisted'}});
  rejection(demo(),'resource-save',{id:'employee-analyst',type:'employee',name:'资料分析员工',config:{...AI.config(demo(),'employee-analyst'),identityRef:'unregistered-production-user'}});
});

// Break caught: method source/implementation associations silently resolve a draft without a version.
test('R43 method source and implementation associations require explicit published versions', () => {
  const source=edit(demo(),'method-compare',{sources:[{resourceId:'knowledge-handbook',documentId:'doc-handbook',documentVersion:1}]}); rejection(source,'resource-publish',{id:'method-compare'});
  const implementation=edit(demo(),'method-compare',{implementations:[{id:'skill-evidence'}]}); rejection(implementation,'resource-publish',{id:'method-compare'});
});

// Break caught: a model's optional backupModelVersion field overrides the required dependency pin by absence.
test('R44 backup selection resolves the explicit dependency pin when the extra backup version field is absent', () => {
  const initial=demo(), externalConfig=AI.config(initial,'model-external'); delete externalConfig.backupModelVersion;
  let state=success(initial,'resource-save',{id:'model-external',type:'model',name:'外部模型服务',config:externalConfig}).state;
  state=edit(state,'model-internal',{modelId:'internal-new',capabilities:['vision']}); state=success(state,'resource-publish',{id:'model-internal'}).state;
  const result=success(state,'resource-test',{id:'model-external',input:{question:'核对资料',allowBackup:true,requiredCapabilities:['text']}},{scene:'modelTimeout'});
  assert.equal(result.details.actualModelId,'model-internal'); assert.equal(result.details.modelVersion,1); assert.equal(result.details.modelIdentifier,'internal-demo');
});

// Break caught: an accepted no-disclosure source failure makes stored state unreadable and blocks recovery.
test('R45 a failed source load remains valid through JSON refresh and allows a later normal action', () => {
  const failed=success(demo(),'runtime-load',{teamId:'team-analysis'},{scene:'sourceUnavailable'});
  assert.equal(failed.details.status,'failed'); assert.equal(failed.details.readStatus,'failed'); assert.equal(failed.details.snapshot,null); assert.deepEqual(failed.details.members,[]);
  assert.equal(failed.details.stages.source,'failed'); assert.equal(failed.details.stages.read,'failed');
  assert.equal(AI.validateState(failed.state).ok,true);
  const restored=JSON.parse(JSON.stringify(failed.state)); assert.equal(AI.validateState(restored).ok,true);
  const recovered=success(restored,'runtime-load',{teamId:'team-analysis'});
  assert.equal(recovered.details.status,'active'); assert.equal(recovered.state.loads.length,2); assert.equal(recovered.state.loads[0].snapshot,null);
});

// Break caught: a denied team read receipt invalidates storage even though no configuration was disclosed.
test('R46 a denied team load receipt can be refreshed without exposing members or blocking later actions', () => {
  const failed=success(demo(),'runtime-load',{teamId:'team-analysis'},{deniedTeamIds:['team-analysis']});
  assert.equal(failed.details.snapshot,null); assert.deepEqual(failed.details.members,[]); assert.equal(failed.details.readStatus,'failed');
  const restored=copy(failed.state); assert.equal(AI.validateState(restored).ok,true);
  const later=success(restored,'resource-test',{id:'model-external',input:{question:'正常核对'}}); assert.equal(later.details.status,'succeeded');
  rejection(demo(),'runtime-load',{teamId:'team-analysis'},{scene:'denied'});
});

// Break caught: loading a saved but unpublished team poisons persistence instead of recording a recoverable failure.
test('R47 an unpublished team failed-load receipt preserves its draft and valid persistent state', () => {
  const initial=demo(); const created=success(initial,'team-save',{id:'team-unpublished',name:'未发布团队',config:copy(initial.teams[0].draft)});
  const failed=success(created.state,'runtime-load',{teamId:'team-unpublished'}); assert.equal(failed.details.status,'failed'); assert.equal(failed.details.snapshot,null);
  const restored=copy(failed.state); assert.equal(AI.validateState(restored).ok,true); assert.equal(restored.teams.find(team=>team.id==='team-unpublished').version,0);
  const later=success(restored,'runtime-load',{teamId:'team-analysis'}); assert.equal(later.details.status,'active');
});

// Break caught: relaxing failed-load validation accepts active, partially read or content-bearing null snapshots.
test('R48 null snapshots are refused outside a fully unread failed no-content load receipt', () => {
  const accepted=act(demo(),'runtime-load',{teamId:'team-analysis'},{scene:'sourceUnavailable'}); assert.equal(accepted.ok,true);
  const mutations=[row=>{row.status='active';},row=>{row.readStatus='read';},row=>{row.stages.read='read';},row=>{row.stages.source='read';},row=>{row.members=[{employeeId:'employee-analyst',instructions:'must not disclose'}];},row=>{row.content='must not disclose';},row=>{row.stages.application='applied';},row=>{delete row.stages;}];
  for(const mutate of mutations){const malformed=copy(accepted.state); mutate(malformed.loads[0]); assert.equal(AI.validateState(malformed).ok,false);}
  const record=demo(); record.records.push({id:'record-null',simulated:true,snapshot:null,status:'failed'}); assert.equal(AI.validateState(record).ok,false);
  const active=success(demo(),'runtime-load',{teamId:'team-analysis'}).state; active.loads[0].snapshot=null; assert.equal(AI.validateState(active).ok,false);
});

// Break caught: an object-shaped snapshot hides malformed resource entries behind its resources array.
test('R49 malformed non-null resource snapshots are rejected rather than treated as valid receipts', () => {
  const active=success(demo(),'runtime-load',{teamId:'team-analysis'}).state;
  for(const resource of [null,{id:'broken',type:'model',version:1,config:'invalid'},{id:'broken',type:'invalid',version:1,config:{}},{id:'broken',type:'model',version:0,config:{}}]){
    const malformed=copy(active); malformed.loads[0].snapshot.resources=[resource]; assert.equal(AI.validateState(malformed).ok,false);
  }
});

// Break caught: explicit expiration is silently reset by save/index despite the source being future-dated.
test('R50 explicit expired documents remain expired through saving, indexing and pinned-version retrieval', () => {
  const original=demo(), initial=AI.config(original,'knowledge-handbook').documents[0];
  let state=success(original,'knowledge-document-save',{id:'knowledge-handbook',document:{...initial,status:'expired',expires:'2035-12-31',sourceKind:'data'}}).state;
  let doc=AI.config(state,'knowledge-handbook').documents[0]; assert.equal(doc.status,'expired'); assert.equal(doc.version,2); assert.equal(doc.history[0].config.status,'indexed');
  const indexed=success(state,'knowledge-index',{id:'knowledge-handbook',documentId:'doc-handbook'}); state=indexed.state;
  doc=AI.config(state,'knowledge-handbook').documents[0]; assert.equal(doc.status,'expired'); assert.equal(doc.indexVersion,1); assert.equal(indexed.details.processed.length,0);
  const current=success(state,'knowledge-search',{id:'knowledge-handbook',query:'旧资料'}); assert.equal(current.details.results.length,0); assert.ok(current.details.omitted.some(row=>row.documentId==='doc-handbook'&&row.reason==='expired'));
  const pinned=success(current.state,'knowledge-search',{id:'knowledge-handbook',query:'旧资料',version:1}); assert.equal(pinned.details.results.length,0); assert.ok(pinned.details.omitted.some(row=>row.documentId==='doc-handbook'&&row.reason==='expired'));
  const partial=success(pinned.state,'knowledge-document-save',{id:'knowledge-handbook',document:{id:'doc-handbook',title:initial.title,content:initial.content,source:initial.source,sourceVersion:1,scope:'business',tags:initial.tags}}).state;
  assert.equal(AI.config(partial,'knowledge-handbook').documents[0].status,'expired'); assert.equal(AI.config(partial,'knowledge-handbook').documents[0].sourceKind,'data');
  assert.equal(AI.config(partial,'knowledge-handbook',1).documents[0].status,'indexed');
});

// Break caught: generic knowledge configuration editing bypasses the explicit expiration lifecycle.
test('R51 generic knowledge editing preserves explicit expired status and requires explicit reactivation', () => {
  const state=demo(), documents=AI.config(state,'knowledge-handbook').documents; documents[0].status='expired';
  const changed=edit(state,'knowledge-handbook',{documents}); assert.equal(AI.config(changed,'knowledge-handbook').documents[0].status,'expired');
  const indexed=success(changed,'knowledge-index',{id:'knowledge-handbook',documentId:'doc-handbook'}).state; assert.equal(AI.config(indexed,'knowledge-handbook').documents[0].status,'expired');
  const reactivated=success(indexed,'knowledge-document-save',{id:'knowledge-handbook',document:{...AI.config(indexed,'knowledge-handbook').documents[0],status:'pending'}}).state;
  assert.equal(AI.config(reactivated,'knowledge-handbook').documents[0].status,'pending');
  const rebuilt=success(reactivated,'knowledge-index',{id:'knowledge-handbook',documentId:'doc-handbook'}).state; assert.equal(AI.config(rebuilt,'knowledge-handbook').documents[0].status,'indexed');
});

// Break caught: method source access uses its historical content despite current explicit or date expiration.
test('R52 method trials refuse historical original text after current source expiration', () => {
  for(const fields of [{status:'expired',expires:'2035-12-31'},{status:'indexed',expires:'2020-01-01'}]){
    const initial=demo(), source=AI.config(initial,'knowledge-handbook').documents[0];
    const changed=success(initial,'knowledge-document-save',{id:'knowledge-handbook',document:{...source,...fields}}).state;
    rejection(changed,'resource-test',{id:'method-compare',version:1,input:{question:'读取旧资料'}});
  }
});

// Break caught: employee declarations are ignored in nested knowledge/method calls and business tool scopes.
test('R53 public-only employee definitions cannot publish or trial business-only resources', () => {
  const changed=edit(demo(),'employee-analyst',{objectScope:['public']});
  assert.equal(AI.checkResource(changed,'employee-analyst').ok,false);
  rejection(changed,'resource-publish',{id:'employee-analyst'});
  rejection(changed,'resource-test',{id:'employee-analyst',input:{question:'读取客户原文'}});
  const pinned=demo(); const employee=pinned.resources.find(row=>row.id==='employee-analyst');
  for(const cfg of [employee.draft,employee.published,employee.history[0].config])cfg.objectScope=['public'];
  const denied=rejection(pinned,'resource-test',{id:'employee-analyst',version:1,input:{question:'读取客户原文'}});
  assert.equal(denied.details,undefined); assert.equal(denied.state.records.length,0);
});

// Break caught: method source references evade authorization and are omitted from the adopted dependency snapshot.
test('R54 direct method sources join authorization and snapshots without loading reverse skill implementations', () => {
  const changed=edit(demo(),'method-compare',{dependencies:[]});
  rejection(changed,'resource-test',{id:'method-compare',input:{question:'读取客户原文'}},{deniedResourceIds:['knowledge-handbook']});
  const normal=success(changed,'resource-test',{id:'method-compare',input:{question:'读取客户原文'}});
  const source=normal.details.snapshot.resources.find(row=>row.id==='knowledge-handbook'); assert.ok(source); assert.equal(source.version,1); assert.ok(source.config.documents[0].content.includes('客户'));
  assert.equal(normal.details.snapshot.resources.some(row=>row.id==='skill-evidence'),false); assert.equal(normal.details.sources[0].resourceId,'knowledge-handbook');
});

// Break caught: active load snapshots may be empty or have member shapes that cannot be rendered after refresh.
test('R55 active load receipts require retained resources and complete member collection structure', () => {
  const active=success(demo(),'runtime-load',{teamId:'team-analysis'}).state;
  const mutations=[row=>{row.snapshot.resources=[];},row=>{row.members=[];},row=>{row.members='invalid';},row=>{row.members[0].skills='invalid';},row=>{row.members[0].knowledge=null;}];
  for(const mutate of mutations){const malformed=copy(active);mutate(malformed.loads[0]);assert.equal(AI.validateState(malformed).ok,false);}
});

// Break caught: JSON-loaded team configurations lack collections that the team UI renders directly.
test('R56 missing team collections in draft, published or history JSON are rejected without repair', () => {
  for(const location of ['draft','published','history'])for(const field of ['members','taskPlan']){
    const malformed=demo(), team=malformed.teams[0]; team.history=[{version:1,config:copy(team.published)}];
    const cfg=location === 'history'?team.history[0].config:team[location]; delete cfg[field];
    const restored=JSON.parse(JSON.stringify(malformed)), before=copy(restored);
    assert.equal(AI.validateState(restored).ok,false); assert.deepEqual(restored,before);
    rejection(restored,'resource-test',{id:'model-external',input:{question:'正常试用'}});
  }
});

// Break caught: a legitimate incomplete team draft can be saved into the same unreadable shape as corrupt storage.
test('R57 fresh incomplete team saves explicitly create empty collections and remain readable after JSON refresh', () => {
  const payload=freeze({id:'team-empty-draft',name:'待完善团队',config:{goal:'配置中',leadId:''}}), before=copy(payload);
  const saved=success(demo(),'team-save',payload);
  assert.deepEqual(payload,before); assert.deepEqual(saved.details.draft.members,[]); assert.deepEqual(saved.details.draft.taskPlan,[]);
  const restored=copy(saved.state); assert.equal(AI.validateState(restored).ok,true); assert.equal(restored.teams.find(team=>team.id==='team-empty-draft').version,0);
  rejection(restored,'team-publish',{id:'team-empty-draft'});
  const next=success(copy(saved.state),'resource-test',{id:'model-external',input:{question:'正常试用'}}); assert.equal(next.details.status,'succeeded');
});

// Break caught: explicitly malformed fresh collection fields are silently treated as empty arrays.
test('R58 fresh team saves reject malformed collection fields immutably', () => {
  for(const config of [{goal:'配置中',members:null,taskPlan:[]},{goal:'配置中',members:[],taskPlan:'invalid'}]){
    rejection(demo(),'team-save',{id:'team-invalid-draft',name:'错误团队',config});
  }
});

// Break caught: a missing or impossible historical team config is ignored instead of triggering damaged-state recovery.
test('R59 team history JSON requires unique positive versions and complete configuration objects', () => {
  const initial=demo(), cfg=copy(initial.teams[0].published);
  for(const history of [[{version:1}],[{version:0,config:cfg}],[{version:2,config:cfg}],[{version:1,config:cfg},{version:1,config:cfg}]]){
    const malformed=copy(initial); malformed.teams[0].history=copy(history); const before=copy(malformed);
    assert.equal(AI.validateState(JSON.parse(JSON.stringify(malformed))).ok,false); assert.deepEqual(malformed,before);
  }
});
