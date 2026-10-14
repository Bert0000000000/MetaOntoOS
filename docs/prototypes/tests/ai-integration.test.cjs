const test = require('node:test');
const assert = require('node:assert/strict');
const Resources = require('../assets/ai-state.js');
const Runtime = require('../assets/ai-runtime.js');

function change(state, action, payload) {
  const result = Resources.dispatch(state, action, payload, { role: 'editor' });
  assert.equal(result.ok, true, result.message);
  return result.state;
}
function updateResource(state, id, config) {
  const resource = Resources.resource(state, id);
  state = change(state, 'resource-save', { id, type: resource.type, name: resource.name, config });
  return change(state, 'resource-publish', { id });
}

// Break caught: a host-wide model/skill default overwrites one employee's configuration.
test('I01 actual resource seed reaches each member with its own adopted model and loadable skill content', () => {
  const resolution = Runtime.resolveTeam(Resources.createDemo(), 'team-analysis', { role: 'editor' });
  assert.equal(resolution.ok, true, resolution.issues.join('; '));
  const analyst = resolution.members.find(member => member.employeeId === 'employee-analyst');
  const reviewer = resolution.members.find(member => member.employeeId === 'employee-reviewer');
  assert.equal(analyst.model.id, 'model-external');
  assert.equal(reviewer.model.id, 'model-internal');
  assert.equal(analyst.skills[0].version, 1);
  assert.equal(analyst.skills[0].summaryStatus, 'discovered');
  assert.equal(analyst.skills[0].contentStatus, 'loaded');
  assert.ok(analyst.skills[0].content.includes('客户依据整理'));
  assert.ok(analyst.skills[0].files.some(file => file.path === 'references/evidence.md'));
});

// Break caught: publishing new resources rewrites the source bundle of an earlier host load.
test('I02 new employee and skill versions affect only a newly adopted team while old read receipts retain old content', () => {
  let state = change(Resources.createDemo(), 'runtime-load', { teamId: 'team-analysis' });
  const first = JSON.stringify(state.loads[0]);
  const skill = Resources.config(state, 'skill-evidence');
  skill.instructions += '\n版本更新证据：二次核对所有出处。';
  skill.files.find(file => file.path === 'SKILL.md').content = skill.instructions;
  state = updateResource(state, 'skill-evidence', skill);
  const employee = Resources.config(state, 'employee-analyst');
  employee.dependencies.find(reference => reference.id === 'skill-evidence').version = 2;
  state = updateResource(state, 'employee-analyst', employee);
  const team = state.teams.find(item => item.id === 'team-analysis');
  const config = JSON.parse(JSON.stringify(team.draft));
  config.members.find(member => member.employeeId === 'employee-analyst').version = 2;
  state = change(state, 'team-save', { id: team.id, name: team.name, config });
  state = change(state, 'team-publish', { id: team.id });
  const adopted = Runtime.resolveTeam(state, 'team-analysis', { role: 'editor' });
  assert.equal(adopted.ok, true, adopted.issues.join('; '));
  const analyst = adopted.members.find(member => member.employeeId === 'employee-analyst');
  const reviewer = adopted.members.find(member => member.employeeId === 'employee-reviewer');
  assert.equal(analyst.employeeVersion, 2);
  assert.equal(analyst.skills[0].version, 2);
  assert.equal(analyst.skills[0].resourceBase, 'ai-resource://skill-evidence@2/');
  assert.ok(analyst.skills[0].content.includes('版本更新证据'));
  assert.equal(reviewer.employeeVersion, 1);
  assert.equal(reviewer.skills[0].version, 1);
  assert.equal(reviewer.skills[0].resourceBase, 'ai-resource://skill-evidence@1/');
  assert.equal(JSON.stringify(state.loads[0]), first);
});

// Break caught: reading errors report active members or lose the visible failed receipt.
test('I03 unavailable AI configuration records a failed attempt without exposing a bundle or loaded members', () => {
  const original = Resources.createDemo();
  const result = Resources.dispatch(original, 'runtime-load', { teamId: 'team-analysis' }, { role: 'editor', scene: 'sourceUnavailable' });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.state.loads.length, 1);
  assert.equal(result.state.loads[0].status, 'failed');
  assert.equal(result.state.loads[0].snapshot, null);
  assert.deepEqual(result.state.loads[0].members, []);
  assert.equal(original.loads.length, 0);
  assert.equal(Resources.validateState(result.state).ok, true);
  assert.equal(Resources.validateState(JSON.parse(JSON.stringify(result.state))).ok, true);
  const retry = Resources.dispatch(result.state, 'runtime-load', { teamId: 'team-analysis' }, { role: 'editor' });
  assert.equal(retry.ok, true, retry.message);
  assert.equal(retry.state.loads.at(-1).status, 'active');
});

// Break caught: browser/resource dispatcher grants a readonly caller runtime management rights.
test('I04 readonly context blocks runtime operations through the resource dispatcher without state changes', () => {
  const original = Resources.createDemo();
  const before = JSON.stringify(original);
  const result = Resources.dispatch(original, 'runtime-load', { teamId: 'team-analysis' }, { role: 'viewer' });
  assert.equal(result.ok, false);
  assert.equal(result.state, original);
  assert.equal(JSON.stringify(original), before);
});
