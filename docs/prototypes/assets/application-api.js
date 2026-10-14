(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./application-state.js'));
  else root.ApplicationApi = factory(root.ApplicationState);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (A) {
  'use strict';
  // Interface design and local simulation only. No HTTP server, real credentials,
  // tenant authorization, provider calls or production idempotency store are implemented.
  const server = 'https://api.example.com';
  const operations = Object.freeze([
    {id: 'app.read', name: '查询应用信息', method: 'GET', suffix: '', scope: 'app:read', description: '读取生效应用信息、共享本体关联及采用的资源版本。'},
    {id: 'form.read', name: '查询表单定义', method: 'GET', suffix: '/forms/{formId}', scope: 'resource:read', description: '读取应用已采用的表单版本与共享属性说明。'},
    {id: 'flow.read', name: '查询流程定义', method: 'GET', suffix: '/flows/{flowId}', scope: 'resource:read', description: '按独立流程 ID 读取应用已采用的流程版本。'},
    {id: 'run.start', name: '启动流程任务', method: 'POST', suffix: '/flows/{flowId}/runs', scope: 'run:start', description: '创建流程运行任务，保留启动时版本，并继续按应用策略核对业务动作。'},
    {id: 'run.read', name: '查询任务结果', method: 'GET', suffix: '/runs/{runId}', scope: 'run:read', description: '查询当前应用内的运行状态、流程版本与当前位置。'}
  ].map(Object.freeze));
  const object = value => value && typeof value === 'object' && !Array.isArray(value);
  const text = value => typeof value === 'string' ? value.trim() : '';
  const base = appId => '/api/v1/applications/' + encodeURIComponent(appId);
  function configErrors(config) {
    if (!object(config) || typeof config.enabled !== 'boolean' || !Array.isArray(config.operations)) return ['请明确接口是否启用和允许开放的接口列表。'];
    if (config.operations.some(id => !operations.some(operation => operation.id === id)) || new Set(config.operations).size !== config.operations.length) return ['接口列表包含未知或重复的接口。'];
    if (config.enabled && !config.operations.length) return ['启用时至少选择一个对外接口。'];
    return [];
  }
  const config = value => configErrors(value).length ? {enabled: false, operations: []} : {enabled: value.enabled, operations: [...value.operations]};
  function context(state, appId) {
    const app = state?.apps?.find(app => app.id === appId);
    const release = app?.releases?.find(release => release.version === app.activeVersion);
    return {app, release, effective: config(release?.snapshot?.externalApi), draft: config(app?.draft?.externalApi)};
  }
  function saveConfig(state, appId, input) {
    const {app} = context(state, appId), errors = configErrors(input);
    if (!app) return {ok: false, errors: ['请先创建或进入业务应用。']};
    if (errors.length) return {ok: false, errors};
    const draft = A.clone(app.draft); draft.externalApi = config(input);
    return A.saveDraft(state, appId, draft);
  }
  function resources(state, appId, kind) {
    const {release} = context(state, appId), plural = kind + 's', field = kind + 'Id';
    return (release?.snapshot?.[kind + 'Refs'] || []).flatMap(ref => {
      const resource = state?.[plural]?.find(resource => resource.id === ref[field] && resource.appId === appId && !resource.deleted);
      const version = resource?.versions?.find(version => version.version === ref.version);
      return version ? [{id: resource.id, version: version.version, name: version.snapshot.name, definition: A.clone(version.snapshot)}] : [];
    });
  }
  function contract(state, appId) {
    const {app, release, effective, draft} = context(state, appId);
    if (!app) return null;
    const available = app.status === 'published' && !!release && effective.enabled;
    return {applicationId: appId, name: release?.snapshot?.name || app.draft.name, applicationVersion: release?.version || '', status: app.status, basePath: base(appId), server, effective, draft,
      pending: JSON.stringify(effective) !== JSON.stringify(draft), available, forms: resources(state, appId, 'form'), flows: resources(state, appId, 'flow'),
      runs: (state.tasks || []).filter(task => task.appId === appId).map(task => ({id: task.id, name: task.name, flowId: task.flowId, flowVersion: task.flowVersion})),
      operations: operations.map(operation => ({...operation, path: base(appId) + operation.suffix, enabled: available && effective.operations.includes(operation.id), configured: draft.enabled && draft.operations.includes(operation.id)}))};
  }
  function request(state, appId, operationId, input = {}, extra = {}) {
    const c = contract(state, appId), operation = operations.find(operation => operation.id === operationId) || operations[0];
    const values = {formId: input.formId || c?.forms[0]?.id || '{formId}', flowId: input.flowId || c?.flows[0]?.id || '{flowId}', runId: input.runId || c?.runs[0]?.id || '{runId}'};
    const path = (base(appId) + operation.suffix).replace(/\{(formId|flowId|runId)\}/g, (_, key) => encodeURIComponent(values[key]));
    return {method: operation.method, path, ...(operation.id === 'run.start' ? {body: {name: input.name ?? '外部发起的资料核对', recordId: input.recordId ?? state.records[0]?.id ?? '', input: input.input ?? '核对来源与业务资料'}, idempotencyKey: input.idempotencyKey ?? 'request-001'} : {}), ...extra};
  }
  const response = (status, version, data, error, extra = {}) => ({ok: status < 400, status, simulated: true, body: {simulated: true, applicationVersion: version || '', ...(error ? {error} : {data})}, ...extra});
  const fail = (status, code, message, version) => response(status, version, null, {code, message});
  const runData = task => ({applicationId: task.appId, runId: task.id, name: task.name, flowId: task.flowId, flowVersion: task.flowVersion, recordId: task.recordId, status: task.status, step: task.step});
  function simulate(state, input) {
    if (!object(input) || !Array.isArray(state?.apps) || !Array.isArray(state?.tasks) || !Array.isArray(state?.records)) return fail(503, 'STATE_UNAVAILABLE', '当前应用示例不可用。');
    const match = /^\/api\/v1\/applications\/([^/?#]+)(?:\/(forms|flows|runs)\/([^/?#]+)(\/runs)?)?$/.exec(input.path || '');
    if (!match || (match[4] && match[2] !== 'flows')) return fail(404, 'ENDPOINT_NOT_FOUND', '接口地址不存在。');
    let appId, resourceId;
    try { appId = decodeURIComponent(match[1]); resourceId = decodeURIComponent(match[3] || ''); } catch (_) { return fail(400, 'INVALID_PATH', '接口地址编码无效。'); }
    const operationId = !match[2] ? 'app.read' : match[4] ? 'run.start' : {forms: 'form.read', flows: 'flow.read', runs: 'run.read'}[match[2]];
    const operation = operations.find(operation => operation.id === operationId);
    if (input.method !== operation.method) return fail(405, 'METHOD_NOT_ALLOWED', '请采用接口说明中的请求方法。');
    const auth = input.credential;
    if (!object(auth) || !text(auth.appId) || !Array.isArray(auth.scopes)) return fail(401, 'UNAUTHENTICATED', '缺少有效的应用级模拟凭证。');
    if (auth.appId !== appId) return fail(403, 'APPLICATION_SCOPE_MISMATCH', '此凭证不属于请求的应用。');
    if (!auth.scopes.includes(operation.scope)) return fail(403, 'SCOPE_REQUIRED', '此凭证没有接口所需权限：' + operation.scope);
    const {app, release, effective} = context(state, appId), version = release?.version;
    if (!app) return fail(404, 'APPLICATION_NOT_FOUND', '应用不存在。');
    if (app.status !== 'published' || !release || !effective.enabled) return fail(503, 'API_UNAVAILABLE', '应用尚未发布、已停用，或当前生效版本未启用接口。', version);
    if (!effective.operations.includes(operationId)) return fail(404, 'ENDPOINT_NOT_EXPOSED', '此接口没有在当前应用版本中开放。', version);
    if (operationId === 'app.read') {
      const snapshot = release.snapshot;
      return response(200, version, {applicationId: app.id, name: snapshot.name, purpose: snapshot.purpose, audience: snapshot.audience, sharedOntologyRefs: A.clone((snapshot.refs || []).filter(ref => ref.kind !== 'flow')), forms: resources(state, appId, 'form').map(({id, version, name}) => ({formId: id, version, name})), flows: resources(state, appId, 'flow').map(({id, version, name}) => ({flowId: id, version, name}))});
    }
    if (operationId === 'run.read') {
      const task = state.tasks.find(task => task.id === resourceId && task.appId === appId);
      return task ? response(200, task.api?.applicationVersion || version, runData(task)) : fail(404, 'RUN_NOT_FOUND', '当前应用没有此任务。', version);
    }
    let body, fingerprint;
    if (operationId === 'run.start') {
      if (!/^[A-Za-z0-9._:-]{1,120}$/.test(input.idempotencyKey || '')) return fail(400, 'IDEMPOTENCY_KEY_REQUIRED', '启动任务需要 1–120 位字母、数字或 . _ : - 组成的 Idempotency-Key。', version);
      if (!object(input.body) || Object.keys(input.body).some(key => !['name', 'recordId', 'input'].includes(key)) || !text(input.body.name) || !text(input.body.recordId) || (input.body.input !== undefined && typeof input.body.input !== 'string')) return fail(400, 'INVALID_INPUT', '请提供任务名称、业务记录 ID 和文本输入；应用与流程由地址确定。', version);
      body = {name: text(input.body.name), recordId: text(input.body.recordId), input: text(input.body.input)};
      fingerprint = JSON.stringify({flowId: resourceId, ...body});
      const existing = state.tasks.find(task => task.appId === appId && task.api?.idempotencyKey === input.idempotencyKey);
      if (existing) return existing.api.fingerprint === fingerprint ? response(200, existing.api.applicationVersion, runData(existing), null, {replayed: true}) : fail(409, 'IDEMPOTENCY_CONFLICT', '同一个请求标识已用于不同参数，请核对原任务或采用新标识。', version);
    }
    const kind = operationId === 'form.read' ? 'form' : 'flow', resource = resources(state, appId, kind).find(resource => resource.id === resourceId);
    if (!resource) return fail(404, 'RESOURCE_NOT_FOUND', '资源不属于当前应用，或未被当前生效版本采用。', version);
    if (operationId !== 'run.start') return response(200, version, {applicationId: appId, [kind + 'Id']: resource.id, version: resource.version, definition: resource.definition});
    if (!state.records.some(record => record.id === body.recordId)) return fail(404, 'RECORD_NOT_FOUND', '当前示例没有此业务记录。', version);
    const task = A.startTask(state, {appId, flowId: resource.id, flowVersion: resource.version, ...body});
    if (task.ok === false) return fail(422, 'TASK_REJECTED', task.errors.join(' '), version);
    task.api = {applicationVersion: version, idempotencyKey: input.idempotencyKey, fingerprint};
    task.history.push({event: '外部接口发起', detail: '本地模拟请求；保留应用与流程启动版本，业务动作仍需核对。', time: new Date().toISOString(), simulated: true});
    return response(202, version, runData(task));
  }
  function curl(input) {
    const quote = value => "'" + String(value).replace(/'/g, "'\\''") + "'";
    return ['curl --request ' + input.method + ' ' + quote(server + input.path), '  --header ' + quote('Authorization: Bearer <APPLICATION_ACCESS_TOKEN>'), ...(input.body ? ['  --header ' + quote('Content-Type: application/json'), '  --header ' + quote('Idempotency-Key: ' + input.idempotencyKey), '  --data ' + quote(JSON.stringify(input.body))] : [])].join(' \\\n');
  }
  function openApi(state, appId) {
    const c = contract(state, appId);
    if (!c) return null;
    const paths = {};
    for (const operation of c.operations) {
      const params = [...operation.path.matchAll(/\{(\w+)\}/g)].map(match => ({name: match[1], in: 'path', required: true, schema: {type: 'string'}}));
      if (operation.id === 'run.start') params.push({name: 'Idempotency-Key', in: 'header', required: true, schema: {type: 'string', minLength: 1, maxLength: 120}});
      const success = operation.id === 'run.start' ? '202' : '200';
      paths[operation.path] = {[operation.method.toLowerCase()]: {operationId: operation.id.replace('.', '_'), summary: operation.name, description: operation.description, 'x-application-scope': operation.scope, 'x-enabled-in-active-release': operation.enabled, parameters: params,
        ...(operation.id === 'run.start' ? {requestBody: {required: true, content: {'application/json': {schema: {type: 'object', additionalProperties: false, required: ['name', 'recordId'], properties: {name: {type: 'string'}, recordId: {type: 'string'}, input: {type: 'string'}}}}}}} : {}),
        responses: {[success]: {description: operation.id === 'run.start' ? '已创建模拟任务，业务执行仍按应用策略核对' : '查询成功', content: {'application/json': {schema: {type: 'object'}}}}, ...(operation.id === 'run.start' ? {'200': {description: '相同请求重放，返回原任务'}, '409': {description: '请求标识与参数冲突'}} : {}), '400': {description: '请求参数无效'}, '401': {description: '缺少有效凭证'}, '403': {description: '应用范围或权限不匹配'}, '404': {description: '接口或应用内资源不可用'}, '503': {description: '应用未发布、已停用或接口未启用'}}}};
    }
    return {openapi: '3.0.3', info: {title: c.name + ' · 对外 API 设计', version: c.applicationVersion || 'draft', description: '可评审接口契约。示例域名与浏览器模拟，不代表已上线服务。'}, servers: [{url: server, description: '地址示例，需要在真实部署时确定'}], security: [{applicationBearer: []}], paths, components: {securitySchemes: {applicationBearer: {type: 'http', scheme: 'bearer', description: '真实凭证签发、授权与吊销需后续接入；不使用浏览器模拟身份作为正式凭证。'}}}, 'x-prototype-simulation': true, 'x-application-id': appId};
  }
  return Object.freeze({operations, contract, saveConfig, request, simulate, curl, openApi});
});
