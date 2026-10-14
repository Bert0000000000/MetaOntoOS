const test = require('node:test');
const assert = require('node:assert/strict');
let A = {};
try { A = require('../assets/application-state.js'); } catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND' || !error.message.includes('application-state.js')) throw error;
}
const rejected = result => { assert.equal(result.ok, false); assert.ok(result.errors.length); };
const proposal = (state, extra = {}) => A.proposeAction(state, {appId: 'operations', recordId: 'partner-1', kind: 'update', origin: '人员', params: {status: 'inactive', amount: 18}, policy: 'manual', ...extra});
const review = (state, action) => A.reviewAction(state, action.id, {role: 'editor', available: true, precondition: true});
const ready = (state, extra) => { const action = proposal(state, extra); assert.equal(review(state, action).ok, true); assert.equal(A.approveAction(state, action.id).ok, true); return action; };

test('the seeded application can be checked and its records have distinguishable source evidence', () => {
  assert.equal(typeof A.createDemo, 'function', 'Application state API is available');
  const state = A.createDemo();
  assert.equal(A.checkApp(state, 'operations').ok, true);
  assert.equal(state.schemaVersion, 1);
  assert.equal(state.apps[0].name, '业务协作工作台');
  assert.equal(state.records.length, 3);
  assert.ok(state.records.every(record => record.sources.length > 1 && record.sources.every(source => source.target && source.time)));
  const copy = A.clone(state); copy.records[0].name = '只改副本';
  assert.notEqual(state.records[0].name, copy.records[0].name);
});

test('every initiator requires editor review and human confirmation before a manual write', () => {
  for (const origin of ['人员', '流程', 'AI']) {
    const state = A.createDemo(), before = A.clone(state.records), action = proposal(state, {origin});
    rejected(A.executeAction(state, action.id));
    rejected(A.reviewAction(state, action.id, {role: 'viewer', available: true, precondition: true}));
    assert.equal(review(state, action).ok, true);
    assert.equal(action.status, '待确认');
    rejected(A.executeAction(state, action.id));
    assert.deepEqual(state.records, before);
    assert.equal(A.approveAction(state, action.id).ok, true);
    rejected(A.executeAction(state, action.id, 'success', 'viewer'));
    assert.equal(A.executeAction(state, action.id).ok, true);
    assert.equal(state.records[0].status, 'inactive');
    assert.equal(state.records[0].amount, 18);
    assert.equal(action.status, '成功');
  }
});

test('preauthorized actions still require current availability and business conditions', () => {
  const state = A.createDemo(), action = proposal(state, {policy: 'preauthorized'}), before = A.clone(state.records);
  rejected(A.reviewAction(state, action.id, {role: 'editor', available: false, precondition: true}));
  rejected(A.approveAction(state, action.id));
  rejected(A.executeAction(state, action.id));
  rejected(A.reviewAction(state, action.id, {role: 'editor', available: true, precondition: false}));
  assert.deepEqual(state.records, before);
  assert.equal(review(state, action).ok, true);
  assert.equal(action.status, '可执行');
  assert.equal(A.executeAction(state, action.id).ok, true);
});

test('uncertain execution blocks retries and changes facts only after successful result reconciliation', () => {
  const state = A.createDemo(), action = ready(state), before = A.clone(state.records);
  assert.equal(A.executeAction(state, action.id, 'unknown').ok, true);
  assert.equal(action.status, '结果不明');
  assert.deepEqual(state.records, before);
  rejected(A.executeAction(state, action.id));
  rejected(A.reviewAction(state, action.id, {role: 'editor', available: true, precondition: true}));
  rejected(A.approveAction(state, action.id));
  assert.equal(A.reconcileAction(state, action.id, 'success').ok, true);
  assert.equal(state.records[0].amount, 18);
  assert.equal(action.status, '成功');
  const resolved = A.clone(state.records), results = action.results.length;
  rejected(A.reconcileAction(state, action.id, 'success'));
  rejected(A.executeAction(state, action.id));
  assert.deepEqual(state.records, resolved);
  assert.equal(action.results.length, results);
  assert.ok(action.results.some(result => result.kind === 'query'));
});

test('failed partial and reconciled failed outcomes retain the last confirmed facts', () => {
  for (const scenario of ['failure', 'partial', 'unknown']) {
    const state = A.createDemo(), action = ready(state), before = A.clone(state.records);
    assert.equal(A.executeAction(state, action.id, scenario).ok, true);
    assert.deepEqual(state.records, before);
    if (scenario === 'unknown') assert.equal(A.reconcileAction(state, action.id, 'failure').ok, true);
    assert.equal(action.status, scenario === 'partial' ? '部分成功' : '失败');
  }
});

test('create and archive writes use the same authorization path and apply exactly once', () => {
  const state = A.createDemo(), create = ready(state, {kind: 'create', recordId: '', params: {name: '新业务伙伴', status: 'active', amount: 2}, target: '平台业务记录'});
  assert.equal(A.executeAction(state, create.id).ok, true);
  assert.equal(state.records.length, 4);
  const added = state.records.find(record => record.name === '新业务伙伴');
  rejected(A.executeAction(state, create.id));
  assert.equal(state.records.length, 4);
  const archive = ready(state, {kind: 'archive', recordId: added.id, params: {}});
  assert.equal(A.executeAction(state, archive.id).ok, true);
  assert.equal(added.status, '已归档');
});

test('publish requires live references pages an action entry and an explicit scope', () => {
  const state = A.createDemo(), app = A.createApp(state, {name: '协作应用', key: 'collaboration', audience: '业务人员', purpose: '处理日常协作'});
  rejected(A.publish(state, app.id, '全部新任务'));
  const draft = A.clone(state.apps[0].draft);
  draft.flowRefs = []; draft.formRefs = []; draft.refs = draft.refs.filter(ref => ref.kind !== 'flow');
  draft.refs[0].status = 'disabled';
  assert.equal(A.saveDraft(state, app.id, draft).ok, true);
  rejected(A.publish(state, app.id, '全部新任务'));
  draft.refs[0].status = 'published'; draft.pages = draft.pages.filter(page => page.type !== 'records');
  assert.equal(A.saveDraft(state, app.id, draft).ok, true);
  rejected(A.publish(state, app.id, '全部新任务'));
  draft.pages = A.clone(state.apps[0].draft.pages);
  assert.equal(A.saveDraft(state, app.id, draft).ok, true);
  rejected(A.publish(state, app.id, ''));
  assert.equal(A.publish(state, app.id, '全部新任务').ok, true);
});

test('releases retain frozen content and rollback disable never rewrite live tasks or records', () => {
  const state = A.createDemo(), app = state.apps[0], before = A.clone({records: state.records, tasks: state.tasks});
  const draft = A.clone(app.draft); draft.purpose = '新增协作方式';
  assert.equal(A.saveDraft(state, app.id, draft).ok, true);
  assert.equal(A.publish(state, app.id, '仅新建任务').version, '2.0');
  draft.purpose = '外部修改'; app.draft.purpose = '下一次编辑';
  assert.equal(app.releases[1].snapshot.purpose, '新增协作方式');
  assert.equal(A.manageRelease(state, app.id, 'rollback', '1.0').ok, true);
  assert.equal(app.activeVersion, '1.0');
  assert.equal(A.manageRelease(state, app.id, 'disable').ok, true);
  rejected(proposal(state));
  assert.deepEqual({records: state.records, tasks: state.tasks}, before);
});

test('AI output and acceptance do not complete a task without its successful business action', () => {
  const state = A.createDemo(), task = A.startTask(state, {appId: 'operations', recordId: 'partner-1', name: '合作资料核对', flowVersion: '1.0'});
  assert.equal(A.advanceTask(state, task.id, 'ai').ok, true);
  assert.equal(task.status, '进行中');
  assert.equal(A.advanceTask(state, task.id, 'accept-ai').ok, true);
  assert.equal(task.status, '进行中');
  rejected(A.advanceTask(state, task.id, 'advance'));
  const action = ready(state);
  rejected(A.advanceTask(state, task.id, 'advance', action.id));
  assert.equal(A.executeAction(state, action.id).ok, true);
  assert.equal(A.advanceTask(state, task.id, 'advance', action.id).ok, true);
  assert.equal(task.status, '已完成');
  assert.equal(task.flowVersion, '1.0');
});

test('task completion rejects an action against another record or application', () => {
  const state = A.createDemo(), task = state.tasks[0], action = ready(state, {recordId: 'partner-2'});
  A.executeAction(state, action.id);
  rejected(A.advanceTask(state, task.id, 'advance', action.id));
  assert.equal(task.status, '进行中');
});

test('explicit migration checks impact and retains old version on failure and original history on success', () => {
  const state = A.createDemo(), task = state.tasks[0];
  A.advanceTask(state, task.id, 'ai');
  const history = A.clone(task.history), actions = A.clone(state.actions);
  rejected(A.migrationImpact(state, task.id, '2.0', ''));
  rejected(A.migrateTask(state, task.id, '2.0', '人工核对', 'failure'));
  assert.equal(task.flowVersion, '1.0');
  assert.deepEqual(task.history.slice(0, history.length), history);
  assert.equal(A.migrationImpact(state, task.id, '2.0', '人工核对').ok, true);
  assert.equal(A.migrateTask(state, task.id, '2.0', '人工核对').ok, true);
  assert.equal(task.flowVersion, '2.0');
  assert.deepEqual(task.history.slice(0, history.length), history);
  assert.deepEqual(state.actions, actions);
  A.advanceTask(state, task.id, 'cancel');
  rejected(A.migrateTask(state, task.id, '2.0', '人工核对'));
});

test('invalid identifiers enums fields and incomplete input are rejected without writes', () => {
  const state = A.createDemo(), before = A.clone(state);
  rejected(A.createApp(state, {name: '', key: 'bad'}));
  rejected(A.createApp(state, {name: '重复', key: 'operations', audience: '人员', purpose: '测试'}));
  rejected(A.saveDraft(state, 'operations', {name: '无效'}));
  rejected(A.manageRelease(state, 'operations', 'rollback', 'missing'));
  rejected(proposal(state, {params: {amount: -1}}));
  rejected(proposal(state, {origin: '伪造来源'}));
  rejected(proposal(state, {policy: 'bypass'}));
  rejected(proposal(state, {kind: 'delete'}));
  rejected(proposal(state, {recordId: 'missing'}));
  rejected(A.startTask(state, {appId: 'operations', recordId: 'partner-1', name: '任务', flowVersion: '9.0'}));
  rejected(A.addFeedback(state, {appId: 'operations', body: '反馈', center: 'invalid'}));
  assert.deepEqual(state, before);
});

test('task cancellation timeout and feedback remain local traceable outcomes', () => {
  const state = A.createDemo(), before = A.clone(state.records), task = state.tasks[0];
  const entry = A.addFeedback(state, {appId: 'operations', taskId: task.id, body: '核对步骤需要来源提示', center: 'APP'});
  assert.equal(entry.body, '核对步骤需要来源提示');
  assert.equal(entry.localOnly, true);
  assert.equal(A.advanceTask(state, task.id, 'timeout').ok, true);
  assert.equal(task.status, '已超时');
  rejected(A.advanceTask(state, task.id, 'advance'));
  assert.deepEqual(state.records, before);
});

test('changed action parameters and changed record facts invalidate the reviewed confirmation', () => {
  const state = A.createDemo(), action = ready(state), before = A.clone(state.records);
  action.params.amount = 90;
  rejected(A.executeAction(state, action.id));
  assert.deepEqual(state.records, before);
  action.params.amount = 18;
  state.records[0].amount = 13;
  rejected(A.executeAction(state, action.id));
  assert.equal(state.records[0].amount, 13);
});

test('malformed nested input is rejected safely instead of corrupting a saved draft', () => {
  const state = A.createDemo(), before = A.clone(state);
  for (const draft of [null, {...A.clone(state.apps[0].draft), pages: [null]}, {...A.clone(state.apps[0].draft), refs: [null]}]) rejected(A.saveDraft(state, 'operations', draft));
  rejected(A.proposeAction(state, null));
  rejected(A.startTask(state, null));
  rejected(A.addFeedback(state, null));
  rejected(A.reviewAction(state, 'missing', null));
  rejected(A.executeAction(state, 'missing'));
  rejected(A.checkApp(null, 'operations'));
  assert.deepEqual(state, before);
});

test('uncertain result reconciliation uses the executed request instead of later edited parameters', () => {
  const state = A.createDemo(), action = ready(state);
  assert.equal(A.executeAction(state, action.id, 'unknown').ok, true);
  action.params.amount = 99;
  assert.equal(A.reconcileAction(state, action.id, 'success').ok, true);
  assert.equal(state.records[0].amount, 18);
});

test('new tasks use only the current published snapshot and rollback preserves running task versions', () => {
  const state = A.createDemo(), app = state.apps[0], draft = A.clone(app.draft);
  draft.refs.find(ref => ref.kind === 'flow').version = '2.0';
  draft.flowRefs = [{flowId: 'FLOW-000001', version: '2.0'}];
  assert.equal(A.saveDraft(state, app.id, draft).ok, true);
  assert.equal(A.publish(state, app.id, '仅新建任务').ok, true);
  assert.equal(state.tasks[0].flowVersion, '1.0');
  rejected(A.startTask(state, {appId: app.id, recordId: 'partner-1', name: '旧版新任务', flowVersion: '1.0'}));
  const current = A.startTask(state, {appId: app.id, recordId: 'partner-1', name: '新版新任务', flowVersion: '2.0'});
  assert.equal(current.flowVersion, '2.0');
  const running = A.clone(state.tasks);
  assert.equal(A.manageRelease(state, app.id, 'rollback', '1.0').ok, true);
  assert.deepEqual(state.tasks, running);
  rejected(A.startTask(state, {appId: app.id, recordId: 'partner-1', name: '回退后新版任务', flowVersion: '2.0'}));
  assert.equal(A.startTask(state, {appId: app.id, recordId: 'partner-1', name: '回退后新任务', flowVersion: '1.0'}).flowVersion, '1.0');
});

test('form and relation pages can be configured alongside a unified action entry', () => {
  const state = A.createDemo(), draft = A.clone(state.apps[0].draft);
  draft.pages.push({id: 'form', name: '资料表单', type: 'form', components: ['记录详情']}, {id: 'relations', name: '业务关系', type: 'relations', components: ['对象列表']});
  assert.equal(A.saveDraft(state, 'operations', draft).ok, true);
  assert.equal(A.checkApp(state, 'operations').ok, true);
});

test('partial execution retains facts and requires separate outcome checks and compensation authorization', () => {
  const state = A.createDemo(), action = ready(state), before = A.clone(state.records);
  assert.equal(A.executeAction(state, action.id, 'partial').ok, true);
  assert.equal(action.status, '部分成功');
  assert.ok(action.results[0].detail.includes('分别确认'));
  assert.ok(action.results[0].detail.includes('补偿授权'));
  rejected(A.reconcileAction(state, action.id, 'success'));
  rejected(A.executeAction(state, action.id));
  assert.deepEqual(state.records, before);
});

test('successful quantity maintenance updates only the actual target source and leaves other evidence intact', () => {
  const state = A.createDemo(), record = state.records[0], otherSource = A.clone(record.sources[1]), action = ready(state);
  assert.equal(A.executeAction(state, action.id).ok, true);
  assert.equal(record.amount, 18);
  assert.equal(record.sources[0].value, 18);
  assert.equal(record.sources[0].target, '示例 A 系统允许的维护能力');
  assert.ok(record.sources[0].time > '2026-10-13 09:30');
  assert.deepEqual(record.sources[1], otherSource);
  const created = ready(state, {kind: 'create', recordId: '', params: {name: '平台新业务伙伴', amount: 3}, target: '平台业务记录'});
  assert.equal(A.executeAction(state, created.id).ok, true);
  const added = state.records.find(item => item.id === created.recordId);
  assert.equal(added.sources[0].name, '平台业务记录');
  assert.equal(added.sources[0].value, 3);
  assert.equal(added.sources[0].target, added.target);
});

test('a published action page cannot authorize writes without current object and action contracts', () => {
  for (const kind of ['object', 'action']) {
    const state = A.createDemo(), app = state.apps[0], draft = A.clone(app.draft), before = A.clone(state.records);
    draft.refs = draft.refs.filter(ref => ref.kind !== kind);
    assert.equal(A.saveDraft(state, app.id, draft).ok, true);
    assert.equal(A.publish(state, app.id, '只读应用示例').ok, true);
    assert.equal(app.status, 'published');
    rejected(proposal(state));
    assert.deepEqual(state.records, before);
  }
});

test('rollback to a snapshot missing a write contract blocks an already confirmed action', () => {
  const state = A.createDemo(), app = state.apps[0], draft = A.clone(app.draft);
  draft.refs = draft.refs.filter(ref => ref.kind !== 'action');
  A.saveDraft(state, app.id, draft);
  A.publish(state, app.id, '只读应用示例');
  A.manageRelease(state, app.id, 'rollback', '1.0');
  const action = ready(state), before = A.clone(state.records);
  assert.equal(A.manageRelease(state, app.id, 'rollback', '2.0').ok, true);
  rejected(A.executeAction(state, action.id));
  rejected(proposal(state));
  assert.deepEqual(state.records, before);
  assert.equal(A.manageRelease(state, app.id, 'rollback', '1.0').ok, true);
  assert.equal(A.executeAction(state, action.id).ok, true);
});

test('task input remains traceable through AI analysis and an explicit flow migration', () => {
  const state = A.createDemo();
  assert.ok(state.tasks[0].input);
  const task = A.startTask(state, {appId: 'operations', recordId: 'partner-1', name: '业务伙伴核对', flowVersion: '1.0', input: '  核对标识与维护说明  '});
  assert.equal(task.input, '核对标识与维护说明');
  assert.equal(A.advanceTask(state, task.id, 'ai').ok, true);
  assert.equal(A.migrateTask(state, task.id, '2.0', '人工核对').ok, true);
  assert.equal(task.input, '核对标识与维护说明');
});

const newApp = (state, key = 'second') => A.createApp(state, {name: '第二业务应用', key, audience: '业务人员', purpose: '独立业务协作'});
const flowDraft = (extra = {}) => ({name: '资料核对', key: 'verification', description: '应用内流程', goal: '核对资料', objectRefs: [], formId: '', steps: [{id: 'start', name: '开始核对', kind: 'start', formId: '', actionId: '', condition: ''}], ...extra});
const formDraft = (state, extra = {}) => ({name: '资料表单', key: 'details', description: '应用内表单', objectRef: A.clone(state.apps[0].draft.refs.find(ref => ref.kind === 'object')), fields: [{propertyId: 'name', name: '业务名称', type: 'string', required: true}], ...extra});

test('own flow and form resources require an existing application and retain global identities across edits', () => {
  const state = A.createDemo();
  rejected(A.saveFlow(state, 'missing', flowDraft()));
  rejected(A.saveForm(state, 'missing', formDraft(state)));
  const app = newApp(state), shared = A.clone(state.apps[0].draft.refs.filter(ref => ref.kind !== 'flow'));
  A.saveDraft(state, app.id, {...A.clone(app.draft), refs: shared});
  const flow = A.saveFlow(state, app.id, flowDraft()), form = A.saveForm(state, app.id, formDraft(state));
  assert.equal(flow.appId, app.id); assert.equal(form.appId, app.id);
  assert.notEqual(flow.id, 'FLOW-000001'); assert.notEqual(form.id, 'FORM-000001');
  const stable = {flowId: flow.id, formId: form.id};
  assert.equal(A.saveFlow(state, app.id, {...flowDraft(), name: '更名核对', key: 'renamed'}, flow.id).id, stable.flowId);
  assert.equal(A.saveForm(state, app.id, {...formDraft(state), name: '更名表单'}, form.id).id, stable.formId);
  rejected(A.saveFlow(state, app.id, {...flowDraft(), id: 'forged'}, flow.id));
  rejected(A.saveForm(state, 'operations', formDraft(state), form.id));
  assert.equal(A.listFlows(state, 'operations').length, 1);
  assert.equal(A.listFlows(state, app.id).length, 1);
  assert.equal(A.listForms(state, app.id)[0].id, stable.formId);
});

test('resource keys are unique within an application while global ids stay distinct across applications', () => {
  const state = A.createDemo(), second = newApp(state), third = newApp(state, 'third');
  const first = A.saveFlow(state, second.id, flowDraft()), other = A.saveFlow(state, third.id, flowDraft());
  rejected(A.saveFlow(state, second.id, flowDraft()));
  assert.notEqual(first.id, other.id);
  assert.equal(first.key, other.key);
});

test('shared object definitions are associated with application resources without changing their ownership', () => {
  const state = A.createDemo(), shared = A.clone(state.apps[0].draft.refs.filter(ref => ref.kind !== 'flow'));
  const form = A.saveForm(state, 'operations', formDraft(state)), flow = A.saveFlow(state, 'operations', flowDraft({objectRefs: [shared[0]], formId: form.id}));
  assert.equal(flow.draft.objectRefs[0].id, 'partner');
  assert.equal(form.draft.objectRef.id, 'partner');
  assert.equal(form.draft.objectRef.appId, undefined);
  assert.deepEqual(state.apps[0].draft.refs.filter(ref => ref.kind !== 'flow'), shared);
  rejected(A.saveFlow(state, 'operations', flowDraft({key: 'invalid-ref', objectRefs: [{id: 'unknown', name: '伪造对象', version: '1.0', status: 'published'}]})));
  rejected(A.saveForm(state, 'operations', formDraft(state, {key: 'unpublished', objectRef: {...shared[0], status: 'draft'}})));
});

test('flow forms and fixed application references reject resources belonging to another application', () => {
  const state = A.createDemo(), app = newApp(state), before = A.clone(state.flows);
  rejected(A.saveFlow(state, app.id, flowDraft({formId: 'FORM-000001'})));
  rejected(A.saveFlow(state, app.id, flowDraft({steps: [{id: 'form', name: '填表', kind: 'form', formId: 'FORM-000001'}]})));
  assert.deepEqual(state.flows, before);
  const draft = {...A.clone(app.draft), refs: A.clone(state.apps[0].draft.refs.filter(ref => ref.kind !== 'flow')), pages: A.clone(state.apps[0].draft.pages), flowRefs: [{flowId: 'FLOW-000001', version: '1.0'}], formRefs: [{formId: 'FORM-000001', version: '1.0'}]};
  assert.equal(A.saveDraft(state, app.id, draft).ok, true);
  rejected(A.checkApp(state, app.id)); rejected(A.publishApp(state, app.id, '第二应用'));
});

test('resource publication freezes its version and does not automatically publish an application', () => {
  const state = A.createDemo(), app = newApp(state);
  A.saveDraft(state, app.id, {...A.clone(app.draft), refs: A.clone(state.apps[0].draft.refs.filter(ref => ref.kind !== 'flow'))});
  const form = A.saveForm(state, app.id, formDraft(state)), flow = A.saveFlow(state, app.id, flowDraft({formId: form.id, objectRefs: [form.draft.objectRef]}));
  assert.equal(A.listForms(state, app.id, true).length, 0);
  assert.equal(A.publishForm(state, app.id, form.id, '表单试用').version, '1.0');
  assert.equal(A.publishFlow(state, app.id, flow.id, '流程试用').version, '1.0');
  assert.equal(app.status, 'draft'); assert.equal(app.releases.length, 0);
  assert.equal(A.listFlows(state, app.id, true)[0].id, flow.id);
  A.saveFlow(state, app.id, {...A.clone(flow.draft), name: '下一版流程'}, flow.id);
  assert.equal(flow.versions[0].snapshot.name, '资料核对');
  assert.equal(flow.status, 'draft');
  assert.equal(A.listFlows(state, app.id, true).length, 1, 'An edited draft retains its already published versions');
});

test('application publication fixes resource ids and versions and later resource publishing keeps tasks pinned', () => {
  const state = A.createDemo(), app = state.apps[0], flow = state.flows[0], original = A.clone(app.releases[0].snapshot);
  assert.equal(flow.id, 'FLOW-000001'); assert.equal(state.forms[0].id, 'FORM-000001');
  assert.equal(state.tasks[0].flowId, flow.id);
  A.saveFlow(state, app.id, {...A.clone(flow.draft), name: '第三版业务流程'}, flow.id);
  assert.equal(A.publishFlow(state, app.id, flow.id, '新流程').version, '3.0');
  assert.deepEqual(app.releases[0].snapshot, original);
  assert.equal(state.tasks[0].flowVersion, '1.0');
  rejected(A.startTask(state, {appId: app.id, recordId: 'partner-1', name: '未采用的新流程', flowId: flow.id, flowVersion: '3.0'}));
  A.saveDraft(state, app.id, {...A.clone(app.draft), flowRefs: [{flowId: flow.id, version: '3.0'}]});
  A.publishApp(state, app.id, '新建任务');
  const task = A.startTask(state, {appId: app.id, recordId: 'partner-1', name: '采用的新流程', flowId: flow.id, flowVersion: '3.0'});
  assert.equal(task.flowId, flow.id); assert.equal(task.flowVersion, '3.0');
  assert.equal(state.tasks[0].flowVersion, '1.0');
});

test('task migration uses its own flow published versions and validates a real target step', () => {
  const state = A.createDemo(), task = state.tasks[0], flow = state.flows[0];
  rejected(A.migrationImpact(state, task.id, '9.0', '人工核对'));
  rejected(A.migrationImpact(state, task.id, '2.0', '伪造位置'));
  assert.equal(A.migrationImpact(state, task.id, '2.0', '人工核对').details.flowId, flow.id);
  const history = A.clone(task.history);
  assert.equal(A.migrateTask(state, task.id, '2.0', '人工核对').ok, true);
  assert.equal(task.flowId, flow.id); assert.equal(task.flowVersion, '2.0');
  assert.deepEqual(task.history.slice(0, history.length), history);
});

test('soft deletion retains resources and blocks tasks ontology references and published application snapshots', () => {
  const state = A.createDemo();
  rejected(A.removeFlow(state, 'operations', 'FLOW-000001'));
  rejected(A.removeForm(state, 'operations', 'FORM-000001'));
  const flow = A.saveFlow(state, 'operations', flowDraft({key: 'unused'}));
  flow.externalReferences = [{id: 'ontology-process', name: '本体编排引用'}];
  rejected(A.removeFlow(state, 'operations', flow.id));
  flow.externalReferences = [];
  assert.equal(A.removeFlow(state, 'operations', flow.id).ok, true);
  assert.equal(flow.deleted, true);
  assert.ok(state.flows.includes(flow));
  assert.ok(!A.listFlows(state, 'operations').some(item => item.id === flow.id));
  const form = A.saveForm(state, 'operations', formDraft(state, {key: 'unused'}));
  assert.equal(A.removeForm(state, 'operations', form.id).ok, true);
  assert.equal(form.deleted, true);
});

test('upgrade projects old flow ownership while retaining app WIP releases task versions and action history', () => {
  const state = A.createDemo();
  delete state.flows; delete state.forms;
  const app = state.apps[0];
  for (const draft of [app.draft, ...app.releases.map(release => release.snapshot)]) { delete draft.flowRefs; delete draft.formRefs; draft.refs.find(ref => ref.kind === 'flow').id = 'legacy-flow'; }
  delete state.tasks[0].flowId;
  app.draft.name = '未发布的在制修改';
  state.actions.push({id: 'old-action', status: '成功', history: [{event: '已发生动作', detail: '不可改写'}]});
  const records = A.clone(state.records), actions = A.clone(state.actions), task = A.clone(state.tasks[0]), previous = A.clone(app.releases[0].snapshot);
  assert.equal(A.upgrade(state), state);
  assert.equal(app.draft.name, '未发布的在制修改');
  assert.equal(state.tasks[0].flowVersion, task.flowVersion);
  assert.deepEqual(state.tasks[0].history, task.history);
  assert.ok(state.tasks[0].flowId);
  assert.equal(state.flows[0].appId, app.id);
  assert.equal(app.releases[0].snapshot.legacy.refs.find(ref => ref.kind === 'flow').id, previous.refs.find(ref => ref.kind === 'flow').id);
  assert.deepEqual(state.records, records); assert.deepEqual(state.actions, actions);
  const upgraded = A.clone(state); A.upgrade(state); assert.deepEqual(state, upgraded);
});

test('legacy flow projection is application scoped even when two apps used the same old flow id', () => {
  const state = A.createDemo(), app = newApp(state);
  app.draft.refs = A.clone(state.apps[0].draft.refs);
  delete app.draft.flowRefs; delete app.draft.formRefs;
  A.upgrade(state);
  const second = A.listFlows(state, app.id)[0];
  assert.ok(second); assert.notEqual(second.id, 'FLOW-000001');
  assert.equal(second.appId, app.id);
  assert.equal(app.draft.flowRefs[0].flowId, second.id);
});

test('unbound flow drafts can be saved but need shared object binding and a scope before publication', () => {
  const state = A.createDemo(), flow = A.saveFlow(state, 'operations', flowDraft({key: 'unbound'}));
  rejected(A.publishFlow(state, 'operations', flow.id, '试用'));
  A.saveFlow(state, 'operations', {...A.clone(flow.draft), objectRefs: [A.clone(state.apps[0].draft.refs[0])]}, flow.id);
  rejected(A.publishFlow(state, 'operations', flow.id, ''));
  assert.equal(A.publishFlow(state, 'operations', flow.id, '试用').version, '1.0');
});

test('resource validation blocks malformed fields missing steps and invalid fixed versions without losing WIP', () => {
  const state = A.createDemo(), before = A.clone(state);
  rejected(A.saveFlow(state, 'operations', flowDraft({steps: []})));
  rejected(A.saveFlow(state, 'operations', flowDraft({steps: [null]})));
  rejected(A.saveForm(state, 'operations', formDraft(state, {fields: [null]})));
  rejected(A.saveDraft(state, 'operations', {...A.clone(state.apps[0].draft), flowRefs: null}));
  assert.deepEqual(state, before);
  A.saveDraft(state, 'operations', {...A.clone(state.apps[0].draft), formRefs: [{formId: 'FORM-000001', version: 'missing'}]});
  rejected(A.checkApp(state, 'operations'));
  rejected(A.publishApp(state, 'operations', '当前应用'));
});

test('upgrade keeps an existing owned flow draft and its history when importing a legacy release version', () => {
  const state = A.createDemo(), flow = state.flows[0], app = state.apps[0];
  flow.draft.name = '未发布流程修改'; flow.status = 'draft';
  flow.versions = flow.versions.filter(version => version.version !== '1.0');
  flow.history.push({event: '既有编辑', detail: '保留此记录'});
  const draft = A.clone(flow.draft), history = A.clone(flow.history);
  delete app.draft.flowRefs; delete app.releases[0].snapshot.flowRefs;
  A.upgrade(state);
  assert.deepEqual(flow.draft, draft); assert.deepEqual(flow.history, history);
  assert.equal(flow.status, 'draft');
  assert.ok(flow.versions.some(version => version.version === '1.0'));
});

test('legacy name-only flow references resolve to one owned resource across drafts snapshots and running tasks', () => {
  const state = A.createDemo(), app = state.apps[0];
  delete state.flows; delete state.forms; delete state.tasks[0].flowId;
  for (const draft of [app.draft, app.releases[0].snapshot]) {
    delete draft.flowRefs; delete draft.formRefs;
    const ref = draft.refs.find(item => item.kind === 'flow'); delete ref.id; delete ref.flowId; delete ref.appId;
  }
  A.upgrade(state);
  assert.equal(A.listFlows(state, app.id).length, 1);
  assert.equal(state.tasks[0].flowId, app.draft.flowRefs[0].flowId);
  assert.equal(app.releases[0].snapshot.flowRefs[0].flowId, app.draft.flowRefs[0].flowId);
});
