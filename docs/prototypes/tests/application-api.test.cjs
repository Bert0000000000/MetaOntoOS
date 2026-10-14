const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../assets/application-state.js');
let API = {};
try { API = require('../assets/application-api.js'); } catch (error) {
  if (error.code !== 'MODULE_NOT_FOUND' || !error.message.includes('application-api.js')) throw error;
}
const credential = (appId = 'operations', scopes = ['app:read', 'resource:read', 'run:read', 'run:start']) => ({appId, scopes});
const request = (operation = 'app.read', extra = {}) => API.request(A.createDemo(), 'operations', operation, {}, {credential: credential(), ...extra});
function enabled() {
  const state = A.createDemo();
  assert.equal(API.saveConfig(state, 'operations', {enabled: true, operations: ['app.read', 'form.read', 'flow.read', 'run.start', 'run.read']}).ok, true);
  assert.equal(A.publish(state, 'operations', '示例接口使用者').ok, true);
  return state;
}
const start = (extra = {}) => ({method: 'POST', path: '/api/v1/applications/operations/flows/FLOW-000001/runs', credential: credential(), idempotencyKey: 'external-request-1', body: {name: '外部资料核对', recordId: 'partner-1', input: '保留业务依据'}, ...extra});

test('API configuration stays in the application draft until that application is published', () => {
  assert.equal(typeof API.saveConfig, 'function', 'The application API design module is available');
  const state = A.createDemo(), oldRelease = A.clone(state.apps[0].releases[0]);
  assert.equal(API.simulate(state, request()).status, 503);
  assert.equal(API.saveConfig(state, 'operations', {enabled: true, operations: ['app.read']}).ok, true);
  assert.equal(API.simulate(state, request()).status, 503);
  assert.deepEqual(state.apps[0].releases[0], oldRelease);
  assert.equal(A.publish(state, 'operations', '示例接口使用者').ok, true);
  const response = API.simulate(state, request());
  assert.equal(response.status, 200);
  assert.equal(response.body.data.applicationId, 'operations');
  assert.equal(response.body.applicationVersion, '2.0');
});

test('public application information and resource definitions use published snapshots instead of drafts or latest resource versions', () => {
  const state = enabled();
  state.apps[0].draft.name = '尚未发布的应用改名';
  state.forms[0].draft.name = '尚未发布的表单改名';
  state.flows[0].draft.name = '尚未发布的流程改名';
  const before = A.clone(state);
  assert.equal(API.simulate(state, request()).body.data.name, '业务协作工作台');
  const form = API.simulate(state, request('form.read'));
  assert.equal(form.body.data.formId, 'FORM-000001');
  assert.equal(form.body.data.definition.name, '业务伙伴资料表单');
  const flow = API.simulate(state, request('flow.read'));
  assert.equal(flow.body.data.flowId, 'FLOW-000001');
  assert.equal(flow.body.data.version, '1.0');
  assert.equal(flow.body.data.definition.steps.some(step => step.id === 'source-check'), false);
  assert.deepEqual(state, before, 'Read calls must not upgrade or overwrite draft state');
});

test('missing credentials, credentials from another application and insufficient scopes cannot start tasks', () => {
  const state = enabled(), before = A.clone(state);
  for (const [auth, status, code] of [[null, 401, 'UNAUTHENTICATED'], [credential('another-app'), 403, 'APPLICATION_SCOPE_MISMATCH'], [credential('operations', ['run:read']), 403, 'SCOPE_REQUIRED']]) {
    const response = API.simulate(state, start({credential: auth}));
    assert.equal(response.status, status);
    assert.equal(response.body.error.code, code);
  }
  assert.deepEqual(state, before);
});

test('only resources adopted by this application release can be queried or started', () => {
  const state = enabled();
  state.flows.push({...A.clone(state.flows[0]), id: 'FLOW-FOREIGN', appId: 'other'});
  state.forms.push({...A.clone(state.forms[0]), id: 'FORM-FOREIGN', appId: 'other'});
  for (const suffix of ['flows/FLOW-FOREIGN', 'forms/FORM-FOREIGN', 'flows/FLOW-MISSING']) {
    assert.equal(API.simulate(state, {method: 'GET', path: '/api/v1/applications/operations/' + suffix, credential: credential()}).status, 404);
  }
  assert.equal(API.simulate(state, start({path: '/api/v1/applications/operations/flows/FLOW-FOREIGN/runs'})).status, 404);
  state.apps[0].releases.at(-1).snapshot.flowRefs.push({flowId: 'FLOW-FOREIGN', version: '1.0'});
  assert.equal(API.simulate(state, {method: 'GET', path: '/api/v1/applications/operations/flows/FLOW-FOREIGN', credential: credential()}).status, 404, 'Even a malformed reference cannot transfer resource ownership');
});

test('an external start creates a task tied to the application and fixed flow version without executing a business action', () => {
  const state = enabled(), facts = A.clone(state.records), actions = A.clone(state.actions), count = state.tasks.length;
  const response = API.simulate(state, start());
  assert.equal(response.status, 202);
  assert.equal(response.body.data.flowId, 'FLOW-000001');
  assert.equal(response.body.data.flowVersion, '1.0');
  assert.equal(response.body.data.applicationId, 'operations');
  const task = state.tasks.find(task => task.id === response.body.data.runId);
  assert.equal(state.tasks.length, count + 1);
  assert.equal(task.api.applicationVersion, '2.0');
  assert.equal(task.status, '进行中');
  assert.deepEqual(state.records, facts);
  assert.deepEqual(state.actions, actions);
  const read = API.simulate(state, {method: 'GET', path: '/api/v1/applications/operations/runs/' + task.id, credential: credential()});
  assert.equal(read.status, 200);
  assert.equal(read.body.data.runId, task.id);
  assert.equal(read.body.data.flowVersion, '1.0');
});

test('repeating a request key returns its original task even after publication changes and rejects a changed payload', () => {
  const state = enabled();
  const first = API.simulate(state, start()), count = state.tasks.length;
  state.apps[0].draft.flowRefs[0].version = '2.0';
  assert.equal(A.publish(state, 'operations', '新的示例版本').ok, true);
  const replay = API.simulate(state, start());
  assert.equal(replay.status, 200);
  assert.equal(replay.replayed, true);
  assert.equal(replay.body.data.runId, first.body.data.runId);
  assert.equal(replay.body.data.flowVersion, '1.0');
  assert.equal(replay.body.applicationVersion, '2.0');
  assert.equal(state.tasks.length, count);
  const conflict = API.simulate(state, start({body: {name: '不同请求', recordId: 'partner-1', input: '保留业务依据'}}));
  assert.equal(conflict.status, 409);
  assert.equal(conflict.body.error.code, 'IDEMPOTENCY_CONFLICT');
  const another = API.simulate(state, start({idempotencyKey: 'external-request-2'}));
  assert.equal(another.status, 202);
  assert.equal(another.body.data.flowVersion, '2.0');
  assert.equal(state.tasks.length, count + 1);
});

test('a missing request key or invalid task input is rejected without creating any task', () => {
  const state = enabled(), before = A.clone(state);
  for (const extra of [{idempotencyKey: ''}, {body: null}, {body: {recordId: 'partner-1'}}, {body: {name: '缺失对象', recordId: 'missing'}}, {body: {name: '参数越界', recordId: 'partner-1', applicationId: 'another'}}]) {
    assert.equal(API.simulate(state, start(extra)).ok, false);
  }
  assert.deepEqual(state, before);
});

test('unpublished endpoint changes do not bypass the active exposure setting and disabling the application stops requests', () => {
  const state = enabled();
  assert.equal(API.saveConfig(state, 'operations', {enabled: true, operations: ['app.read']}).ok, true);
  assert.equal(API.simulate(state, start()).status, 202);
  assert.equal(A.publish(state, 'operations', '只读对外接口').ok, true);
  const count = state.tasks.length;
  assert.equal(API.simulate(state, start({idempotencyKey: 'second'})).status, 404);
  assert.equal(A.manageRelease(state, 'operations', 'disable').ok, true);
  assert.equal(API.simulate(state, request()).status, 503);
  assert.equal(state.tasks.length, count);
});

test('task results are isolated by application even when a caller knows another application task ID', () => {
  const state = enabled(), other = A.clone(state.apps[0]);
  other.id = other.key = 'other'; other.draft.flowRefs = [];
  other.releases.at(-1).snapshot.flowRefs = []; state.apps.push(other);
  const path = '/api/v1/applications/other/runs/task-1';
  assert.equal(API.simulate(state, {method: 'GET', path, credential: credential('other')}).status, 404);
  assert.equal(API.simulate(state, {method: 'GET', path, credential: credential()}).status, 403);
});

test('malformed paths and wrong methods fail without mutating application state', () => {
  const state = enabled(), before = A.clone(state);
  for (const [method, path, status] of [['DELETE', '/api/v1/applications/operations', 405], ['GET', '/api/v1/applications/operations/flows/FLOW-000001/runs', 405], ['GET', '/api/v1/applications/operations/unrelated', 404], ['GET', '/api/v1/applications/%ZZ', 400]]) {
    assert.equal(API.simulate(state, {method, path, credential: credential()}).status, status);
  }
  assert.deepEqual(state, before);
});

test('invalid API configurations cannot replace a valid draft', () => {
  const state = enabled(), before = A.clone(state);
  for (const config of [null, {enabled: 'yes', operations: []}, {enabled: true, operations: ['unsafe.write']}, {enabled: true, operations: []}, {enabled: true, operations: ['app.read', 'app.read']}]) {
    assert.equal(API.saveConfig(state, 'operations', config).ok, false);
  }
  assert.equal(API.saveConfig(state, 'missing', {enabled: false, operations: []}).ok, false);
  assert.deepEqual(state, before);
});

test('documentation exports use only the selected application and credential placeholders', () => {
  const state = enabled();
  const document = API.openApi(state, 'operations');
  assert.equal(document.openapi, '3.0.3');
  assert.ok(Object.keys(document.paths).every(path => path.startsWith('/api/v1/applications/operations')));
  assert.equal(Object.keys(document.paths).length, 5);
  assert.equal(document.paths['/api/v1/applications/operations/flows/{flowId}/runs'].post.requestBody.required, true);
  assert.equal(document['x-prototype-simulation'], true);
  const curl = API.curl(start());
  assert.ok(curl.includes('Authorization: Bearer <APPLICATION_ACCESS_TOKEN>'));
  assert.ok(curl.includes('Idempotency-Key: external-request-1'));
  assert.ok(curl.includes('/applications/operations/flows/FLOW-000001/runs'));
});
