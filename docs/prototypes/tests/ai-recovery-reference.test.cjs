const test = require('node:test');
const assert = require('node:assert/strict');
const AI = require('../assets/ai-state.js');

function dispatch(state, action, payload, context = {}) {
  const result = AI.dispatch(state, action, payload, { role: 'admin', ...context });
  assert.equal(result.ok, true, result.message);
  return result;
}

function evaluation(value, { reference = '已核对', output, kind = 'equals', omitReference = false } = {}) {
  let state = AI.createDemo();
  const model = state.resources.find(resource => resource.type === 'model' && resource.status === 'active');
  const sample = { id: 'reference-sample', input: '核对资料', source: 'data:isolated@1',
    ...(omitReference ? {} : { reference }), ...(output === undefined ? {} : { simulatedOutput: output }) };
  state = dispatch(state, 'evaluation-set-save', {
    id: 'reference-regression', name: '空白规则回归', samples: [sample],
    rules: [{ id: 'check', kind, ...(value === undefined ? {} : { value }), weight: 1 }],
  }).state;
  return dispatch(state, 'evaluation-run', { setId: 'reference-regression', targetId: model.id, targetKind: 'model' }).details;
}

for (const [label, value] of [['omitted', undefined], ['blank', ''], ['whitespace-only', '   ']]) {
  test(`${label} evaluation rule uses the sample reference`, () => {
    const report = evaluation(value);
    assert.equal(report.samples[0].status, 'passed');
    assert.equal(report.samples[0].scores.rule.score, 100);
    assert.equal(report.summary.passed, 1);
  });
}
for (const value of [0, false]) {
  test(`explicit ${value} rule value is retained instead of falling back to the reference`, () => {
    const report = evaluation(value, { reference: 'different reference', output: value });
    assert.equal(report.samples[0].status, 'passed');
    assert.equal(report.samples[0].scores.rule.score, 100);
  });
}
test('explicit nonblank comparison values remain authoritative', () => {
  const report = evaluation('另外要求');
  assert.equal(report.samples[0].status, 'failed');
  assert.equal(report.samples[0].scores.rule.score, 0);
});
test('blank rules without a sample reference remain pending human review', () => {
  const report = evaluation('', { omitReference: true });
  assert.equal(report.samples[0].status, 'pending-human');
  assert.equal(report.samples[0].scores.rule.score, null);
});
test('human evaluation rules remain pending even with a reference', () => {
  const report = evaluation('', { kind: 'human' });
  assert.equal(report.samples[0].status, 'pending-human');
  assert.equal(report.samples[0].scores.rule.score, null);
});

for (const [label, context] of [['unavailable source', { scene: 'sourceUnavailable' }], ['denied team', { deniedTeamIds: ['team-analysis'] }]]) {
  test(`${label} failure receipt survives persistence and allows a later valid retry`, () => {
    const initial = AI.createDemo();
    const before = JSON.stringify(initial);
    const failed = dispatch(initial, 'runtime-load', { teamId: 'team-analysis' }, context);
    assert.equal(JSON.stringify(initial), before);
    assert.equal(failed.details.status, 'failed');
    assert.equal(failed.details.readStatus, 'failed');
    assert.deepEqual(failed.details.members, []);
    assert.equal(AI.validateState(failed.state).ok, true);
    assert.ok(failed.details.snapshot === null || failed.details.snapshot.resources.length === 0, 'Unread resources must not appear in a failed source receipt');
    const restored = JSON.parse(JSON.stringify(failed.state));
    assert.equal(AI.validateState(restored).ok, true);
    const retried = dispatch(restored, 'runtime-load', { teamId: 'team-analysis' });
    assert.equal(retried.details.status, 'active');
    assert.equal(AI.validateState(retried.state).ok, true);
    assert.equal(retried.state.loads.length, 2);
    assert.equal(retried.state.loads[0].status, 'failed');
  });
}
