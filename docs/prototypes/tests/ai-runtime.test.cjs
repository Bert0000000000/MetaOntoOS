const test = require('node:test');
const assert = require('node:assert/strict');
const Runtime = require('../assets/ai-runtime.js');

const clone = value => JSON.parse(JSON.stringify(value));
function resource(id, type, config) {
  return { id, type, name: id, status: 'active', availability: 'available', version: 1,
    draft: clone(config), published: clone(config), history: [{ version: 1, config: clone(config) }] };
}
function fixture() {
  const state = { schemaVersion: 1, revision: 0, resources: [], teams: [], records: [], loads: [], tasks: [], evaluationSets: [], evaluations: [] };
  state.resources = [
    resource('model-a', 'model', { modelId: 'model-analyst', mode: 'external', endpoint: 'https://analyst.invalid', contextLimit: 8000, capabilities: ['text'] }),
    resource('model-b', 'model', { modelId: 'model-reviewer', mode: 'internal', endpoint: 'https://reviewer.invalid', contextLimit: 4000, capabilities: ['text'] }),
    resource('knowledge-a', 'knowledge', { documents: [{ id: 'doc-a', title: '分析资料', content: '固定分析资料', source: 'data:doc-a', sourceVersion: 3, scope: ['business'], status: 'active', version: 1, indexVersion: 1 }] }),
    resource('knowledge-b', 'knowledge', { documents: [{ id: 'doc-b', title: '核对资料', content: '固定核对资料', source: 'data:doc-b', sourceVersion: 4, scope: ['business'], status: 'active', version: 1, indexVersion: 1 }] }),
    resource('method-a', 'method', { goal: '整理', assumptions: ['资料可用'], steps: ['列出来源'], input: '资料', output: '依据', criteria: ['出处'], cases: ['示例'], restrictions: ['仅示例'], dependencies: [{ id: 'knowledge-a', version: 1 }] }),
    resource('method-b', 'method', { goal: '核对', assumptions: ['依据可用'], steps: ['比较'], input: '依据', output: '核对', criteria: ['一致'], cases: ['示例'], restrictions: ['仅示例'], dependencies: [{ id: 'knowledge-b', version: 1 }] }),
    resource('mcp-business', 'mcp', { provider: 'data', tools: [{ id: 'business-read', name: '读取', kind: 'read', version: 1, centre: 'data', status: 'active' }, { id: 'business-write', name: '写入', kind: 'write', version: 2, centre: 'application', status: 'active' }] }),
    resource('skill-a', 'skill', { instructions: '分析摘要', compatible: ['0.2.1-alpha.2'], conditions: ['资料可用'], inputSchema: { type: 'object' }, outputSchema: { type: 'object' }, allowedTools: ['business-read'], files: [{ path: 'SKILL.md', content: '# 分析技能\n只整理分析依据。' }, { path: 'references/source.md', content: '固定分析来源' }], dependencies: [{ id: 'model-a', version: 1 }, { id: 'knowledge-a', version: 1 }, { id: 'method-a', version: 1 }, { id: 'mcp-business', version: 1 }] }),
    resource('skill-b', 'skill', { instructions: '核对摘要', compatible: ['0.2.1-alpha.2'], conditions: ['依据可用'], inputSchema: { type: 'object' }, outputSchema: { type: 'object' }, allowedTools: ['business-read', 'business-write'], files: [{ path: 'SKILL.md', content: '# 核对技能\n只核对出处。' }], dependencies: [{ id: 'model-b', version: 1 }, { id: 'knowledge-b', version: 1 }, { id: 'method-b', version: 1 }, { id: 'mcp-business', version: 1 }] }),
    resource('dsh-platform', 'dsh', { componentVersion: '0.2.1-alpha.2', enabledCapabilities: ['AgentTeam', 'SKILL'], source: 'AI 中心' }),
    resource('employee-analyst', 'employee', { job: '分析师', responsibilities: ['整理依据'], instructions: '采用分析资料', identityRef: 'shared:analyst', objectScope: ['business', 'sales'], outputSchema: { type: 'object', required: ['evidence'] }, allowedTools: ['business-read'], dependencies: [{ id: 'model-a', version: 1 }, { id: 'knowledge-a', version: 1 }, { id: 'method-a', version: 1 }, { id: 'skill-a', version: 1 }, { id: 'mcp-business', version: 1 }] }),
    resource('employee-reviewer', 'employee', { job: '核对员', responsibilities: ['核对产出'], instructions: '采用核对资料', identityRef: 'shared:reviewer', objectScope: ['business', 'audit'], outputSchema: { type: 'object', required: ['review'] }, allowedTools: ['business-read', 'business-write'], dependencies: [{ id: 'model-b', version: 1 }, { id: 'knowledge-b', version: 1 }, { id: 'method-b', version: 1 }, { id: 'skill-b', version: 1 }, { id: 'mcp-business', version: 1 }] })
  ];
  const config = { goal: '分析并核对资料', leadId: 'employee-analyst', members: [{ employeeId: 'employee-analyst', version: 1, role: '分析' }, { employeeId: 'employee-reviewer', version: 1, role: '核对' }], taskPlan: [{ id: 'step-evidence', subject: '整理依据', employeeId: 'employee-analyst', blockedBy: [] }, { id: 'step-review', subject: '核对产出', employeeId: 'employee-reviewer', blockedBy: ['step-evidence'] }] };
  state.teams = [{ id: 'team-analysis', name: '分析团队', status: 'active', version: 1, draft: clone(config), published: clone(config), history: [{ version: 1, config: clone(config) }] }];
  state.evaluationSets = [{ id: 'eval-basic', name: '固定核对集', version: 1, samples: [{ id: 'sample-reference', title: '有参考', input: '核对资料', source: 'data:fixture@1', reference: '已核对' }, { id: 'sample-open', title: '无参考', input: '提出建议', source: 'data:fixture@1' }], rules: [{ id: 'correct', kind: 'equals', weight: 1 }], history: [] }];
  return state;
}
function frozen(value) {
  Object.freeze(value);
  for (const child of Object.values(value)) if (child && typeof child === 'object' && !Object.isFrozen(child)) frozen(child);
  return value;
}
function configFor(state, id) { return state.resources.find(item => item.id === id).history[0].config; }
function action(state, name, payload, context = {}) {
  const result = Runtime.dispatch(state, name, payload, context);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.state.revision, state.revision + 1);
  assert.notEqual(result.state, state);
  return result;
}
function rejected(state, name, payload, context = {}) {
  const before = clone(state);
  const result = Runtime.dispatch(frozen(state), name, payload, context);
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
  assert.deepEqual(state, before);
  return result;
}
function createTask(state = fixture(), overrides = {}, context = {}) {
  return action(state, 'task-create', { teamId: 'team-analysis', question: '有哪些依据？', goal: '整理并核对', objectScope: ['business'], outputRequirements: ['出处', '核对意见'], constraints: ['仅示例'], businessRef: { applicationId: 'app-orders', taskId: 'order-17', actionId: 'action-review' }, ...overrides }, context);
}

test('two members load their own pinned models, knowledge, methods, tools and execution scope', () => {
  const state = frozen(fixture());
  const result = Runtime.resolveTeam(state, 'team-analysis', {});
  assert.equal(result.ok, true);
  assert.equal(result.status, 'active');
  const [analyst, reviewer] = result.members;
  assert.equal(analyst.model.id, 'model-a');
  assert.equal(reviewer.model.id, 'model-b');
  assert.equal(analyst.knowledge[0].id, 'knowledge-a');
  assert.equal(reviewer.methods[0].id, 'method-b');
  assert.deepEqual(analyst.tools.map(tool => tool.id), ['business-read']);
  assert.deepEqual(reviewer.tools.map(tool => tool.id), ['business-read', 'business-write']);
  assert.equal(analyst.identityRef, 'shared:analyst');
  assert.deepEqual(reviewer.objectScope, ['business', 'audit']);
  assert.equal(analyst.configStatus, 'applied');
  assert.notEqual(analyst.hostSessionId, reviewer.hostSessionId);
  assert.equal(state.revision, 0);
});

test('skill summary discovery is separate from complete content loading and relative resources', () => {
  const member = Runtime.resolveTeam(fixture(), 'team-analysis', {}).members[0];
  assert.equal(member.skills[0].summaryStatus, 'discovered');
  assert.equal(member.skills[0].contentStatus, 'loaded');
  assert.equal(member.skills[0].content, '# 分析技能\n只整理分析依据。');
  assert.equal(member.skills[0].resourceBase, 'ai-resource://skill-a@1/');
  assert.equal(member.skills[0].files[1].path, 'references/source.md');
});

test('a discovered summary without SKILL.md cannot start the affected member', () => {
  const state = fixture();
  configFor(state, 'skill-a').files = [{ path: 'references/source.md', content: '说明' }];
  const result = Runtime.resolveTeam(state, 'team-analysis', {});
  assert.equal(result.ok, false);
  assert.equal(result.status, 'partial');
  assert.equal(result.members[0].skills[0].summaryStatus, 'discovered');
  assert.equal(result.members[0].skills[0].contentStatus, 'missing');
  assert.notEqual(result.members[0].status, 'active');
  assert.equal(result.members[1].status, 'active');
});

test('explicit missing versions never fall back to current published or draft configs', () => {
  const state = fixture();
  const skill = state.resources.find(item => item.id === 'skill-a');
  skill.version = 2; skill.history = []; skill.published.files[0].content = '错误的新版本';
  const result = Runtime.resolveTeam(state, 'team-analysis', {});
  assert.equal(result.ok, false);
  assert.equal(result.members[0].skills[0].contentStatus, 'missing');
  assert.equal(result.members[0].skills[0].content, null);
  assert.equal(result.members[0].employeeVersion, 1);
});

test('an incompatible package and unavailable tools block loading rather than only annotating an active member', () => {
  const state = fixture();
  configFor(state, 'skill-a').compatible = ['9.0'];
  configFor(state, 'mcp-business').tools[1].status = 'disabled';
  const result = Runtime.resolveTeam(state, 'team-analysis', {});
  assert.equal(result.status, 'failed');
  assert.equal(result.members[0].skills[0].contentStatus, 'incompatible');
  assert.notEqual(result.members[1].status, 'active');
});

test('employee declarations do not grant a skill additional tools', () => {
  const state = fixture();
  configFor(state, 'skill-a').allowedTools.push('business-write');
  const result = Runtime.resolveTeam(state, 'team-analysis', {});
  assert.equal(result.members[0].status, 'failed');
  assert.match(result.members[0].issues.join(' '), /business-write/);
});

for (const scene of ['denied', 'sourceUnavailable']) {
  test(`${scene} rejects before exposing team/member/resource contents`, () => {
    const result = Runtime.resolveTeam(fixture(), 'team-analysis', { scene });
    assert.equal(result.ok, false);
    assert.equal(result.snapshot, null);
    assert.deepEqual(result.members, []);
    assert.equal(JSON.stringify(result).includes('# 分析技能'), false);
  });
}

test('member loading failures and unapplied configs remain separate visible stages', () => {
  for (const [scene, contentStatus] of [['loadFailure', 'failed'], ['applyFailure', 'not-loaded'], ['partial', 'failed']]) {
    const result = Runtime.resolveTeam(fixture(), 'team-analysis', { scene });
    const member = result.members[scene === 'partial' ? 1 : 0];
    assert.equal(member.skills[0].summaryStatus, 'discovered');
    assert.equal(member.skills[0].contentStatus, contentStatus);
    assert.equal(member.status, 'failed');
    assert.equal(member.readStatus, 'read');
  }
});

test('runtime records a failed attempt while preserving deep historical snapshots after publication edits', () => {
  const state = fixture();
  const loaded = action(state, 'runtime-load', { teamId: 'team-analysis' });
  const receipt = loaded.state.loads[0];
  assert.equal(receipt.simulated, true);
  assert.equal(receipt.source, 'AI 中心');
  configFor(loaded.state, 'model-a').modelId = 'changed-later';
  loaded.state.teams[0].draft.goal = '新草稿';
  assert.equal(receipt.snapshot.resources.find(item => item.id === 'model-a').config.modelId, 'model-analyst');
  assert.equal(receipt.snapshot.team.config.goal, '分析并核对资料');
  const failed = action(loaded.state, 'runtime-load', { teamId: 'team-analysis' }, { scene: 'partial' });
  assert.equal(failed.details.status, 'partial');
  assert.equal(failed.state.loads[1].members[1].status, 'failed');
});

test('team draft save preserves the published version; publication validates leader and dependency cycles', () => {
  const state = fixture();
  const config = clone(state.teams[0].draft);
  config.goal = '新的团队目标';
  const saved = action(state, 'team-save', { id: 'team-analysis', name: '改名团队', config });
  assert.equal(saved.state.teams[0].published.goal, '分析并核对资料');
  const published = action(saved.state, 'team-publish', { id: 'team-analysis' });
  assert.equal(published.state.teams[0].version, 2);
  assert.equal(published.state.teams[0].published.goal, '新的团队目标');
  assert.equal(published.state.teams[0].history.find(item => item.version === 1).config.goal, '分析并核对资料');
  const bad = fixture(); bad.teams[0].draft.leadId = 'unknown';
  rejected(bad, 'team-publish', { id: 'team-analysis' });
  const cycle = fixture(); cycle.teams[0].draft.taskPlan[0].blockedBy = ['step-review'];
  rejected(cycle, 'team-publish', { id: 'team-analysis' });
});

test('new team drafts need publication, while disabled teams reject new loads and task delegation', () => {
  const created = action(fixture(), 'team-save', { name: '新团队', config: clone(fixture().teams[0].draft) });
  const fresh = created.state.teams.find(item => item.id === created.id);
  assert.equal(fresh.status, 'draft');
  assert.equal(Runtime.resolveTeam(created.state, fresh.id, {}).ok, false);
  const disabled = action(fixture(), 'team-status', { id: 'team-analysis', status: 'disabled' });
  assert.equal(Runtime.resolveTeam(disabled.state, 'team-analysis', {}).ok, false);
  rejected(disabled.state, 'task-create', { teamId: 'team-analysis', question: '问题', goal: '目标', objectScope: ['business'], outputRequirements: ['结果'] });
});

test('team deletion is blocked by load/task/evaluation consumers but unused drafts can be deleted', () => {
  const loaded = action(fixture(), 'runtime-load', { teamId: 'team-analysis' });
  rejected(loaded.state, 'team-delete', { id: 'team-analysis' });
  const saved = action(fixture(), 'team-save', { name: '临时团队', config: clone(fixture().teams[0].draft) });
  const removed = action(saved.state, 'team-delete', { id: saved.id });
  assert.equal(removed.state.teams.some(item => item.id === saved.id), false);
});

test('a task pins resources and keeps the source business reference separate from outputs', () => {
  const created = createTask();
  const task = created.details;
  assert.equal(task.status, 'pending');
  assert.equal(task.snapshot.resources.find(item => item.id === 'skill-a').version, 1);
  assert.deepEqual(task.businessRef, { applicationId: 'app-orders', taskId: 'order-17', actionId: 'action-review' });
  assert.equal(task.businessStatus, 'unknown');
  assert.deepEqual(task.outputs, []);
  assert.equal(task.members[0].status, 'active');
  assert.equal(created.state.loads.length, 1);
});

test('task creation rejects incomplete inputs, widened scope and failed member configurations immutably', () => {
  const base = { teamId: 'team-analysis', question: '问题', goal: '目标', objectScope: ['business'], outputRequirements: ['结果'] };
  for (const payload of [{ ...base, question: '' }, { ...base, objectScope: ['secret'] }, { ...base, outputRequirements: [] }]) rejected(fixture(), 'task-create', payload);
  for (const scene of ['denied', 'loadFailure', 'partial', 'applyFailure']) rejected(fixture(), 'task-create', base, { scene });
});

test('employee-only delegation uses that employee and its own model rather than copying the team lead', () => {
  const created = createTask(fixture(), { teamId: undefined, employeeId: 'employee-reviewer' });
  assert.equal(created.details.members.length, 1);
  assert.equal(created.details.members[0].model.id, 'model-b');
  assert.equal(created.details.employeeId, 'employee-reviewer');
});

test('dependency tasks cannot be claimed early or by a different assignee', () => {
  const created = createTask();
  const started = action(created.state, 'task-event', { id: created.id, event: 'start' });
  rejected(started.state, 'task-event', { id: created.id, event: 'claim', stepId: 'step-review', employeeId: 'employee-reviewer' });
  rejected(clone(started.state), 'task-event', { id: created.id, event: 'claim', stepId: 'step-evidence', employeeId: 'employee-reviewer' });
  const claimed = action(clone(started.state), 'task-event', { id: created.id, event: 'claim', stepId: 'step-evidence', employeeId: 'employee-analyst' });
  assert.equal(claimed.details.steps[0].claimedBy, 'employee-analyst');
  rejected(claimed.state, 'task-event', { id: created.id, event: 'assign', stepId: 'step-evidence', employeeId: 'employee-reviewer' });
});

test('assigned members can complete prerequisite steps, send messages and produce a reviewed intelligent result', () => {
  let result = createTask(); const id = result.id;
  result = action(result.state, 'task-event', { id, event: 'start' });
  result = action(result.state, 'task-event', { id, event: 'assign', stepId: 'step-evidence', employeeId: 'employee-analyst' });
  result = action(result.state, 'task-event', { id, event: 'claim', stepId: 'step-evidence', employeeId: 'employee-analyst' });
  result = action(result.state, 'task-event', { id, event: 'message', employeeId: 'employee-analyst', content: '依据已整理' });
  result = action(result.state, 'task-event', { id, event: 'step-complete', stepId: 'step-evidence', employeeId: 'employee-analyst', content: '固定分析依据' });
  assert.equal(result.details.steps[1].status, 'pending');
  result = action(result.state, 'task-event', { id, event: 'claim', stepId: 'step-review', employeeId: 'employee-reviewer' });
  result = action(result.state, 'task-event', { id, event: 'step-complete', stepId: 'step-review', employeeId: 'employee-reviewer', content: '固定核对意见' });
  result = action(result.state, 'task-event', { id, event: 'complete', content: '汇总结果' });
  assert.equal(result.details.status, 'pending-review');
  assert.equal(result.details.outputs[0].sources[0].source, 'data:doc-a');
  assert.equal(result.details.messages[0].content, '依据已整理');
  result = action(result.state, 'task-event', { id, event: 'review', content: '已人工核对' });
  assert.equal(result.details.status, 'completed');
  assert.equal(result.details.businessStatus, 'unknown');
  rejected(result.state, 'task-event', { id, event: 'start' });
});

test('resume preserves adopted versions after publication and supplements do not rewrite source inputs', () => {
  let result = createTask(); const id = result.id;
  result = action(result.state, 'task-event', { id, event: 'start' });
  result = action(result.state, 'task-event', { id, event: 'wait', content: '需要更多材料' });
  result = action(result.state, 'task-event', { id, event: 'supplement', content: '补充了固定材料' });
  assert.equal(result.details.question, '有哪些依据？');
  assert.equal(result.details.supplements[0].content, '补充了固定材料');
  result = action(result.state, 'task-event', { id, event: 'resume' });
  result = action(result.state, 'task-event', { id, event: 'interrupt', content: '人工中断' });
  const model = result.state.resources.find(item => item.id === 'model-a');
  model.version = 2; model.published.modelId = 'new-model'; model.history.push({ version: 2, config: clone(model.published) });
  result = action(result.state, 'task-event', { id, event: 'resume' });
  assert.equal(result.details.snapshot.resources.find(item => item.id === 'model-a').version, 1);
  assert.equal(result.details.members[0].model.config.modelId, 'model-analyst');
});

test('permission revocation is checked on resume without mutating the interrupted attempt', () => {
  let result = createTask(); const id = result.id;
  result = action(result.state, 'task-event', { id, event: 'start' });
  result = action(result.state, 'task-event', { id, event: 'interrupt' });
  rejected(result.state, 'task-event', { id, event: 'resume' }, { scene: 'denied' });
  rejected(clone(result.state), 'task-event', { id, event: 'resume' }, { deniedResourceIds: ['skill-a'] });
});

test('a pinned knowledge version cannot bypass current source removal or scope revocation on resume', () => {
  for (const change of ['source', 'scope', 'removed']) {
    let result = createTask(); const id = result.id;
    result = action(result.state, 'task-event', { id, event: 'start' });
    result = action(result.state, 'task-event', { id, event: 'interrupt' });
    const knowledge = result.state.resources.find(item => item.id === 'knowledge-a');
    if (change === 'source') knowledge.published.documents[0].sourceStatus = 'unavailable';
    if (change === 'scope') knowledge.published.documents[0].scope = ['secret'];
    if (change === 'removed') knowledge.published.documents = [];
    rejected(result.state, 'task-event', { id, event: 'resume' });
  }
});

test('current tool status and host capability withdrawal block resume while preserving adopted versions', () => {
  for (const change of ['tool', 'host']) {
    let result = createTask(); const id = result.id;
    result = action(result.state, 'task-event', { id, event: 'start' });
    result = action(result.state, 'task-event', { id, event: 'interrupt' });
    if (change === 'tool') result.state.resources.find(item => item.id === 'mcp-business').published.tools[0].status = 'disabled';
    else result.state.resources.find(item => item.id === 'dsh-platform').published.enabledCapabilities = ['SKILL'];
    const denied = rejected(result.state, 'task-event', { id, event: 'resume' });
    assert.equal(denied.state.tasks[0].snapshot.resources.find(item => item.id === 'mcp-business').version, 1);
  }
});

test('runtime honors the shared scopes context and hides inaccessible source text before loading', () => {
  const resolved = Runtime.resolveTeam(fixture(), 'team-analysis', { scopes: ['public'] });
  assert.equal(resolved.ok, false);
  assert.equal(JSON.stringify(resolved).includes('固定分析资料'), false);
  const base = { teamId: 'team-analysis', question: '问题', goal: '目标', objectScope: ['business'], outputRequirements: ['结果'] };
  rejected(fixture(), 'task-create', base, { scopes: ['public'] });
  rejected(fixture(), 'evaluation-run', { setId: 'eval-basic', targetId: 'knowledge-a', targetKind: 'knowledge' }, { scopes: ['public'] });
});

test('host loading requires enabled Team capability and the explicitly supported component version', () => {
  for (const change of ['capability', 'version']) {
    const state = fixture();
    if (change === 'capability') configFor(state, 'dsh-platform').enabledCapabilities = ['SKILL'];
    else configFor(state, 'dsh-platform').componentVersion = '9.0';
    const resolved = Runtime.resolveTeam(state, 'team-analysis', {});
    assert.equal(resolved.ok, false);
    assert.equal(resolved.members.every(member => member.status === 'failed'), true);
    assert.equal(resolved.members.every(member => member.configStatus !== 'applied'), true);
  }
});

test('new loads check current provider tool status and host object/tool constraints before applying a member', () => {
  const toolState = fixture();
  toolState.resources.find(item => item.id === 'mcp-business').published.tools[0].status = 'disabled';
  assert.equal(Runtime.resolveTeam(toolState, 'team-analysis', {}).ok, false);
  const scoped = fixture(); configFor(scoped, 'dsh-platform').objectScope = ['public'];
  assert.equal(Runtime.resolveTeam(scoped, 'team-analysis', {}).members.every(member => member.status === 'failed'), true);
  const filtered = fixture(); configFor(filtered, 'dsh-platform').allowedTools = ['business-read'];
  const loaded = Runtime.resolveTeam(filtered, 'team-analysis', {});
  assert.equal(loaded.status, 'partial');
  assert.equal(loaded.members[0].status, 'active');
  assert.equal(loaded.members[1].status, 'failed');
});

test('provider contract changes invalidate pinned tool calls instead of silently upgrading adopted contracts', () => {
  const state = fixture();
  state.resources.find(item => item.id === 'mcp-business').published.tools[0].version = 2;
  assert.equal(Runtime.resolveTeam(state, 'team-analysis', {}).ok, false);
  rejected(clone(state), 'evaluation-run', { setId: 'eval-basic', targetId: 'skill-a', targetKind: 'skill' });
  let result = createTask(); const id = result.id;
  result = action(result.state, 'task-event', { id, event: 'start' });
  result = action(result.state, 'task-event', { id, event: 'interrupt' });
  result.state.resources.find(item => item.id === 'mcp-business').published.tools[0].version = 2;
  rejected(result.state, 'task-event', { id, event: 'resume' });
});

test('standalone skill evaluations check permitted tool contracts before producing a score', () => {
  rejected(fixture(), 'evaluation-run', { setId: 'eval-basic', targetId: 'skill-a', targetKind: 'skill' }, { deniedTools: ['business-read'] });
});

test('live host version and scope/tool restrictions are checked on resume without replacing the adopted host config', () => {
  for (const change of ['version', 'scope', 'tools']) {
    let result = createTask(); const id = result.id;
    result = action(result.state, 'task-event', { id, event: 'start' });
    result = action(result.state, 'task-event', { id, event: 'interrupt' });
    const host = result.state.resources.find(item => item.id === 'dsh-platform');
    if (change === 'version') host.published.componentVersion = '9.0';
    if (change === 'scope') host.published.objectScope = ['public'];
    if (change === 'tools') host.published.allowedTools = ['business-read'];
    const denied = rejected(result.state, 'task-event', { id, event: 'resume' });
    assert.equal(denied.state.tasks[0].snapshot.dsh.config.componentVersion, '0.2.1-alpha.2');
  }
});

test('failed content loading records planned associations without claiming host member or session creation', () => {
  const result = action(fixture(), 'runtime-load', { teamId: 'team-analysis' }, { scene: 'partial' });
  assert.equal(result.details.members[0].hostCreated, true);
  assert.equal(result.details.members[1].hostCreated, false);
  assert.equal(result.details.members[1].hostSessionId, null);
  assert.equal(result.details.members[1].hostMemberId, null);
  assert.match(result.details.members[1].plannedHostSessionId, /^dsh-session:/);
  assert.equal(result.details.members[1].stages.member, 'not-created');
});

test('cancel marks the intelligent task but never rolls back or changes business references', () => {
  const created = createTask();
  const cancelled = action(created.state, 'task-event', { id: created.id, event: 'cancel', content: '取消智能委托' }, { scene: 'cancelUnknown' });
  assert.equal(cancelled.details.status, 'cancelled');
  assert.equal(cancelled.details.cancellation.hostStatus, 'unknown');
  assert.equal(cancelled.details.cancellation.businessRollback, 'not-requested');
  assert.equal(cancelled.details.businessStatus, 'unknown');
  assert.deepEqual(cancelled.details.businessRef, created.details.businessRef);
  rejected(cancelled.state, 'task-event', { id: created.id, event: 'resume' });
});

test('failed attempts keep their evidence and retry creates an explicit new attempt with current team references', () => {
  let result = createTask(); const id = result.id;
  result = action(result.state, 'task-event', { id, event: 'start' });
  result = action(result.state, 'task-event', { id, event: 'fail', content: '模拟成员失败', employeeId: 'employee-reviewer' });
  assert.equal(result.details.members[1].status, 'failed');
  result.state.teams[0].draft.goal = '修订团队目标';
  result = action(result.state, 'team-publish', { id: 'team-analysis' });
  result = action(result.state, 'task-event', { id, event: 'retry' });
  assert.notEqual(result.id, id);
  assert.equal(result.details.previousAttemptId, id);
  assert.equal(result.details.attempt, 2);
  assert.equal(result.details.snapshot.team.version, 2);
  assert.equal(result.state.tasks.find(item => item.id === id).status, 'failed');
  assert.equal(result.state.tasks.find(item => item.id === id).snapshot.team.version, 1);
});

test('partial output cannot be approved as a complete intelligent task', () => {
  let result = createTask(); const id = result.id;
  result = action(result.state, 'task-event', { id, event: 'start' });
  result = action(result.state, 'task-event', { id, event: 'complete', content: '部分汇总', partial: true });
  assert.equal(result.details.completionStatus, 'partial');
  rejected(result.state, 'task-event', { id, event: 'review', content: '确认完成' });
});

test('a simulated model timeout is a recorded failed task outcome rather than a running task', () => {
  const created = createTask();
  const started = action(created.state, 'task-event', { id: created.id, event: 'start' }, { scene: 'modelTimeout' });
  assert.equal(started.details.status, 'failed');
  assert.match(started.details.timeline.at(-1).content, /超时/);
});

test('evaluation set saves preserve old inputs and reject duplicate samples and invalid rules', () => {
  const state = fixture();
  const saved = action(state, 'evaluation-set-save', { id: 'eval-basic', name: '改进集', samples: [{ id: 's1', input: '新输入', source: 'data:new@2', reference: '新的参考' }], rules: [{ id: 'r1', kind: 'contains', value: '参考', weight: 1 }] });
  assert.equal(saved.state.evaluationSets[0].version, 2);
  assert.equal(saved.state.evaluationSets[0].history[0].config.samples[0].input, '核对资料');
  rejected(fixture(), 'evaluation-set-save', { name: '无效集', samples: [{ id: 'same', input: '甲', source: 's' }, { id: 'same', input: '乙', source: 's' }], rules: [{ id: 'r', kind: 'equals' }] });
  rejected(fixture(), 'evaluation-set-save', { name: '无效规则', samples: [{ id: 's', input: '甲', source: 's' }], rules: [{ id: 'r', kind: 'unknown' }] });
});

test('evaluation separates actual rules, simulated model scores and pending human review', () => {
  const result = action(fixture(), 'evaluation-run', { setId: 'eval-basic', targetId: 'employee-analyst', targetKind: 'employee' });
  assert.equal(result.details.summary.passed, 1);
  assert.equal(result.details.summary.pending, 1);
  const [referenced, open] = result.details.samples;
  assert.equal(referenced.scores.rule.provenance, 'actual-rule');
  assert.equal(referenced.scores.rule.score, 100);
  assert.equal(referenced.scores.model.provenance, 'simulated-model');
  assert.equal(open.status, 'pending-human');
  assert.equal(open.scores.human.provenance, 'human');
  assert.equal(open.scores.human.score, null);
  assert.equal(result.details.simulated, true);
  assert.equal(result.details.samples[0].usage.provenance, 'simulated');
});

for (const [kind, targetId] of [['knowledge', 'knowledge-a'], ['model', 'model-a'], ['skill', 'skill-a'], ['employee', 'employee-reviewer'], ['team', 'team-analysis']]) {
  test(`evaluation pins ${kind} target and dependency configurations`, () => {
    const state = fixture();
    const result = action(state, 'evaluation-run', { setId: 'eval-basic', targetId, targetKind: kind });
    assert.equal(result.details.targetVersion, 1);
    if (kind === 'team') assert.equal(result.details.snapshot.team.id, 'team-analysis');
    else assert.equal(result.details.snapshot.resources.some(item => item.id === targetId && item.version === 1), true);
    if (kind === 'employee') assert.equal(result.details.snapshot.resources.some(item => item.id === 'model-b'), true);
  });
}

test('evaluation comparison requires the same set version, inputs and scoring rules', () => {
  let result = action(fixture(), 'evaluation-run', { setId: 'eval-basic', targetId: 'model-a', targetKind: 'model' });
  const baselineId = result.id;
  result = action(result.state, 'evaluation-run', { setId: 'eval-basic', targetId: 'model-b', targetKind: 'model', baselineId });
  assert.equal(result.details.comparison.comparable, true);
  assert.equal(result.details.comparison.ruleScoreDelta, 0);
  result = action(result.state, 'evaluation-set-save', { id: 'eval-basic', name: '修订集', samples: [{ id: 'changed', input: '不同输入', source: 'data:v2', reference: '结果' }], rules: [{ id: 'new-rule', kind: 'contains', value: '结果' }] });
  result = action(result.state, 'evaluation-run', { setId: 'eval-basic', targetId: 'model-a', targetKind: 'model', baselineId });
  assert.equal(result.details.comparison.comparable, false);
  assert.equal(result.details.comparison.ruleScoreDelta, undefined);
  assert.match(result.details.comparison.reason, /版本|输入|规则/);
});

test('old evaluation snapshots survive input and resource edits, and used sets cannot be deleted', () => {
  const result = action(fixture(), 'evaluation-run', { setId: 'eval-basic', targetId: 'model-a', targetKind: 'model' });
  result.state.evaluationSets[0].samples[0].input = '后改的输入';
  configFor(result.state, 'model-a').modelId = '后改的模型';
  assert.equal(result.details.setSnapshot.samples[0].input, '核对资料');
  assert.equal(result.details.snapshot.resources.find(item => item.id === 'model-a').config.modelId, 'model-analyst');
  rejected(result.state, 'evaluation-set-delete', { id: 'eval-basic' });
  const removed = action(fixture(), 'evaluation-set-delete', { id: 'eval-basic' });
  assert.equal(removed.state.evaluationSets.length, 0);
});

test('evaluation execution failure remains visible and never counts as passing or actual model evidence', () => {
  const result = action(fixture(), 'evaluation-run', { setId: 'eval-basic', targetId: 'model-a', targetKind: 'model' }, { scene: 'modelTimeout' });
  assert.equal(result.details.summary.passed, 0);
  assert.equal(result.details.summary.executionFailed, 2);
  assert.equal(result.details.samples[0].status, 'execution-failed');
  assert.equal(result.details.samples[0].scores.model.score, null);
  assert.equal(result.details.samples[0].scores.model.provenance, 'simulated-model');
});

test('all mutations reject read-only users and save failure with the exact original state', () => {
  for (const name of ['team-save', 'team-publish', 'team-status', 'team-delete', 'runtime-load', 'task-create', 'task-event', 'evaluation-set-save', 'evaluation-set-delete', 'evaluation-run']) {
    rejected(fixture(), name, {}, { role: 'viewer' });
    rejected(fixture(), name, {}, { scene: 'saveFailure' });
  }
  rejected(fixture(), 'unknown-action', {});
});
