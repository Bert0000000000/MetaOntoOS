(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./application-api.js'));
  else root.ApplicationApiViews = factory(root.ApplicationApi);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (API) {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
  const method = value => `<span class="app-api-method ${value === 'POST' ? 'post' : ''}">${esc(value)}</span>`;
  function settings(contract, h) {
    const current = contract.draft, selected = current.operations.length ? current.operations : API.operations.map(operation => operation.id);
    return h.notice('接口配置保存到当前应用草稿，发布应用后生效。示例不签发真实凭证。') +
      `<label class="field"><span><input type="checkbox" name="enabled" ${current.enabled ? 'checked' : ''}> 启用此应用的对外 API</span></label><div class="app-api-settings">` + API.operations.map(operation =>
        `<label class="app-api-setting"><input type="checkbox" name="operation" value="${operation.id}" ${selected.includes(operation.id) ? 'checked' : ''}><span><strong>${esc(operation.name)}</strong><small>${esc(operation.description)}</small><code>${esc(operation.scope)}</code></span></label>`).join('') +
      `</div>${h.notice('外部调用采用应用生效快照中的资源 ID 与版本。启动流程只创建任务，后续业务动作继续遵循应用的权限与确认要求。')}`;
  }
  function body(state, appId, selection, inputs, result, h) {
    const c = API.contract(state, appId), op = c.operations.find(operation => operation.id === selection) || c.operations[0];
    const req = API.request(state, appId, op.id, inputs);
    const configured = c.effective.enabled ? c.effective.operations.length : 0;
    const status = c.status === 'disabled' ? '应用已停用' : c.available ? '已启用 · 模拟' : '未启用';
    const options = (items, field) => items.length ? items.map(item => [item.id, item.name + ' · ' + item.id + (item.version ? ' · v' + item.version : '')]) : [['', '暂无当前生效版本采用的' + field]];
    let parameters = '';
    if (op.id === 'form.read') parameters += h.select('表单 ID', 'formId', options(c.forms, '表单'), inputs.formId || c.forms[0]?.id);
    if (op.id === 'flow.read' || op.id === 'run.start') parameters += h.select('流程 ID', 'flowId', options(c.flows, '流程'), inputs.flowId || c.flows[0]?.id);
    if (op.id === 'run.read') parameters += h.select('运行任务 ID', 'runId', options(c.runs, '任务'), inputs.runId || c.runs[0]?.id);
    if (op.id === 'run.start') parameters += h.field('请求标识 · Idempotency-Key', 'idempotencyKey', req.idempotencyKey, 'text', 'required maxlength="120"') + h.field('任务名称', 'name', req.body.name, 'text', 'required maxlength="120"') + h.select('示例业务记录 ID', 'recordId', state.records.map(record => [record.id, record.name + ' · ' + record.id]), req.body.recordId) + h.area('任务输入', 'input', req.body.input);
    parameters += h.select('模拟调用身份', 'credentialMode', [['current', '当前应用 · 按权限调用'], ['readonly', '当前应用 · 只读凭证'], ['missing', '未提供凭证'], ['foreign', '其他应用的凭证']], inputs.credentialMode || 'current');
    const response = result && result.appId === appId && result.operationId === op.id ? result.response : null;
    const responseBody = response ? `<div class="app-api-response-heading" role="status"><strong>HTTP ${response.status}</strong>${h.tag(response.ok ? response.replayed ? '返回原任务' : '模拟成功' : '模拟拒绝', response.ok ? 'published' : 'warning')}</div><pre class="app-api-code" id="api-response" data-testid="api-response">${esc(JSON.stringify(response.body, null, 2))}</pre>${response.ok && response.body.data?.runId ? h.btn('查看对应流程任务', 'api-task', `data-id="${esc(response.body.data.runId)}"`, 'small') : ''}` : '<p class="muted">执行模拟调用后，在这里查看状态与返回内容。</p>';
    return h.title('对外 API', '在当前应用内管理开放接口，供外部系统查询应用资源和发起流程任务。', h.btn('下载接口文档', 'api-export') + h.btn('配置开放接口', 'api-config', h.attrs(), 'primary')) +
      `<div class="app-stats">${h.stat('应用标识', esc(appId), '接口与资源均属于此应用')}${h.stat('生效应用版本', c.applicationVersion ? 'v' + esc(c.applicationVersion) : '—', '对外调用采用此发布快照')}${h.stat('接口状态', status, '当前浏览器内的配置模拟')}${h.stat('已开放接口', configured + ' / ' + API.operations.length, '按应用发布配置生效')}</div>` +
      (c.pending ? h.notice('接口草稿有调整，发布应用后才会对模拟调用生效。' + h.btn('去版本与发布', 'goto', 'data-route="releases"', 'small'), 'warning') : '') +
      `<section class="app-panel app-api-connection"><div><span class="app-eyebrow">APPLICATION API</span><h2>接口根地址</h2><code id="api-base-address">${esc(c.server + c.basePath)}</code><p>地址为部署示例。此原型的调用在当前浏览器内模拟。</p></div><div><strong>应用级授权</strong><code>Authorization: Bearer &lt;APPLICATION_ACCESS_TOKEN&gt;</code><p>凭证绑定应用和接口权限；调用其他应用会被拒绝。真实凭证签发将在服务接入时确定。</p></div></section>` +
      `<div class="app-api-workspace"><section class="app-panel app-api-list"><div class="app-panel-title"><h2>接口目录</h2>${h.tag('5 个接口')}</div><nav aria-label="当前应用接口目录">${c.operations.map(operation => `<button class="app-api-operation ${op.id === operation.id ? 'active' : ''}" data-do="api-select" data-id="${operation.id}" ${op.id === operation.id ? 'aria-current="page"' : ''}>${method(operation.method)}<strong>${esc(operation.name)}</strong><small>${esc(operation.suffix || '/')}</small><span class="app-api-availability">${operation.enabled ? '已开放 · 模拟' : '未开放'}</span></button>`).join('')}</nav></section>` +
      `<section class="app-panel app-api-detail"><div class="app-panel-title"><h2>${esc(op.name)}</h2>${h.tag(op.enabled ? '已开放 · 模拟' : '当前版本未开放', op.enabled ? 'published' : 'draft')}</div><p class="app-api-description">${esc(op.description)}</p><div class="app-api-endpoint">${method(op.method)}<code>${esc(op.path)}</code></div><dl class="app-definition"><dt>需要权限</dt><dd><code>${esc(op.scope)}</code></dd><dt>版本采用</dt><dd>应用生效版本固定引用的资源版本；已开始任务保留启动版本。</dd></dl><form id="api-call-form" data-operation="${op.id}"><div class="app-field-grid">${parameters}</div><div class="form-actions"><span class="muted">使用示例数据，保存在当前浏览器。</span>${op.id === 'run.start' ? h.btn('生成新请求标识', 'api-new-request', '', 'small') : ''}<button class="button primary" type="submit" ${op.id === 'run.start' ? h.attrs() : ''}>模拟调用</button></div></form><div class="app-api-code-heading"><h3>调用示例</h3>${h.btn('复制调用示例', 'api-copy-curl', '', 'small')}</div><pre class="app-api-code" id="api-curl">${esc(API.curl(req))}</pre><div class="app-api-code-heading"><h3>模拟响应</h3></div>${responseBody}</section></div>` +
      h.notice('启动接口返回 202 表示已创建流程任务。任务完成、执行确认和业务实际完成会分别核对；相同请求标识与参数再次提交会返回原任务。接口配置、授权及响应均为本地原型模拟。');
  }
  return Object.freeze({body, settings});
});
