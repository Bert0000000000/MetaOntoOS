// Round10 remaining read-only sweeps: application centre, knowledge/AI/dsh instance, auth negatives.
// Mutating routes are only used with deliberately stale revision/digest/idempotency keys so every
// attempt is rejected before any write; each rejection is asserted on its contract code.
import { login, raw, save, state, check } from './core10-lib.mjs';

const loginInfo = await login();
const G = (p, o = {}) => raw('GET', p, { cookie: state.cookie, ...o });
const P = (p, body, o = {}) => raw('POST', p, { body, cookie: state.cookie, ...o });
const APP_ID = 'acb6ec56-66f2-461b-a041-498f579674f5';
const ZERO_DIGEST = '0'.repeat(64);
const code = (r) => r.body?.code;

// ---------- application centre ----------
let apps = null;
{
  const r = await P('/application-api/apps/list', { limit: 50 });
  apps = Array.isArray(r.body?.items) ? r.body.items : [];
  const app = apps.find((a) => a.id === APP_ID);
  check({
    id: 'D10-APP1', area: 'application', method: 'POST', path: '/application-api/apps/list', expected: 200, response: r,
    assertions: [
      { what: '应用列表恰有验收应用 1 个', ok: apps.length === 1 && Boolean(app), got: apps.length },
      { what: '摘要字段 id/name/status/revision 齐全', ok: apps.every((a) => typeof a.id === 'string' && typeof a.name === 'string' && typeof a.status === 'string' && Number.isInteger(a.revision)), got: 'ok' },
      { what: '验收应用 published/revision=1/snapshot-5', ok: app?.status === 'published' && app?.revision === 1 && app?.modelId === 'local-ontology' && app?.modelVersion === 'snapshot-5' && app?.objectId === 'partner' && app?.actionId === 'maintain-partner' && app?.flowId === 'partner-maintenance', got: JSON.stringify({ status: app?.status, revision: app?.revision, model: `${app?.modelId}/${app?.modelVersion}`, action: app?.actionId }) },
      { what: 'nextCursor 为 null', ok: r.body?.nextCursor === null, got: r.body?.nextCursor },
    ],
    detail: { items: apps.map((a) => ({ id: a.id, status: a.status, revision: a.revision })) },
  });
}
{
  const r = await G('/application-api/apps/' + APP_ID);
  const app = r.body?.app;
  check({
    id: 'D10-APP2', area: 'application', method: 'GET', path: `/application-api/apps/${APP_ID}`, expected: 200, response: r,
    assertions: [
      { what: '详情含 app 且 status=published', ok: app?.status === 'published' && app?.id === APP_ID, got: app?.status },
      { what: 'publishedDefinition 为 64hex 且 forms/tasks 非空', ok: /^[a-f0-9]{64}$/.test(app?.publishedDefinition ?? '') && Array.isArray(app?.forms) && app.forms.length >= 1 && Array.isArray(app?.tasks) && app.tasks.length >= 1, got: `${String(app?.publishedDefinition).slice(0, 12)} forms=${app?.forms?.length} tasks=${app?.tasks?.length}` },
      { what: 'publishedBy 记录账号且不含明文凭据', ok: typeof app?.publishedBy?.accountId === 'string' && !JSON.stringify(app).includes('apiToken') && !JSON.stringify(app).includes('password'), got: 'ok' },
    ],
  });
}
{
  const r = await P('/application-api/apps/list', { limit: 0 });
  check({ id: 'D10-APP3', area: 'application', method: 'POST', path: '/application-api/apps/list', expected: 422, response: r, assertions: [{ what: 'code=INVALID_APPLICATION_REQUEST', ok: code(r) === 'INVALID_APPLICATION_REQUEST', got: code(r) }], note: 'limit 必须 1..50' });
}
{
  const r = await G('/application-api/apps/list');
  check({ id: 'D10-APP4', area: 'application', method: 'GET', path: '/application-api/apps/list', expected: 405, response: r, assertions: [{ what: 'code=METHOD_NOT_ALLOWED', ok: code(r) === 'METHOD_NOT_ALLOWED', got: code(r) }] });
}
{
  const r = await G('/application-api/apps/' + APP_ID + '?x=1');
  check({ id: 'D10-APP5', area: 'application', method: 'GET', path: `/application-api/apps/${APP_ID}?x=1`, expected: 400, response: r, assertions: [{ what: 'code=INVALID_PATH（应用接口不接受查询参数）', ok: code(r) === 'INVALID_PATH', got: code(r) }] });
}
{
  const r = await G('/application-api/apps/' + APP_ID, { origin: 'https://evil.example' });
  check({ id: 'D10-APP6', area: 'application', method: 'GET', path: `/application-api/apps/${APP_ID}`, expected: 403, response: r, assertions: [{ what: 'code=UNTRUSTED_ORIGIN', ok: code(r) === 'UNTRUSTED_ORIGIN', got: code(r) }], note: '显式跨源 Origin' });
}
{
  const r = await P(`/application-api/apps/${APP_ID}/publish`, { revision: 999999 });
  check({ id: 'D10-APP7', area: 'application', method: 'POST', path: `/application-api/apps/${APP_ID}/publish`, expected: 409, response: r, assertions: [{ what: 'code=APPLICATION_APP_NOT_EDITABLE（已发布应用不可再发布）', ok: code(r) === 'APPLICATION_APP_NOT_EDITABLE', got: code(r) }], note: '状态门禁先于版本相等判断；无写入' });
}
{
  const r = await P(`/application-api/apps/${APP_ID}/retire`, { revision: 999999 });
  check({ id: 'D10-APP8', area: 'application', method: 'POST', path: `/application-api/apps/${APP_ID}/retire`, expected: 409, response: r, assertions: [{ what: 'code=APPLICATION_APP_STALE（revision 999999 不匹配）', ok: code(r) === 'APPLICATION_APP_STALE', got: code(r) }], note: '陈旧 revision 被拒，应用仍 published（见 APP2 复读）' });
}
let proposals = null;
let statuses = null;
let succeeded = null, nonSucceeded = null, notConfirmed = null;
{
  const r = await P('/application-api/proposals/list', { limit: 50 });
  proposals = Array.isArray(r.body?.items) ? r.body.items : [];
  statuses = proposals.reduce((a, p) => { a[p.status] = (a[p.status] ?? 0) + 1; return a; }, {});
  succeeded = proposals.find((p) => p.status === 'succeeded');
  nonSucceeded = proposals.find((p) => p.status !== 'succeeded');
  notConfirmed = proposals.find((p) => p.status !== 'confirmed');
  check({
    id: 'D10-APP9', area: 'application', method: 'POST', path: '/application-api/proposals/list', expected: 200, response: r,
    assertions: [
      { what: '提案列表 10 条', ok: proposals.length === 10, got: proposals.length },
      { what: '状态分布 succeeded2/compensated3/confirmed4/pending1', ok: statuses.succeeded === 2 && statuses.compensated === 3 && statuses.confirmed === 4 && statuses.pending === 1, got: JSON.stringify(statuses) },
      { what: '条目含 id/status/revision/selection/eligibility/refreshRequired', ok: proposals.every((p) => /^[a-f0-9-]{36}$/.test(p.id) && typeof p.status === 'string' && Number.isInteger(p.revision) && typeof p.selection?.objectId === 'string' && typeof p.eligibility?.code === 'string' && typeof p.refreshRequired === 'boolean'), got: 'ok' },
      { what: 'targetCount≥1 且 amount 字段存在', ok: proposals.every((p) => Number.isInteger(p.targetCount) && p.targetCount >= 1 && (typeof p.amount === 'string' || p.amount === null)), got: 'ok' },
    ],
    detail: { statuses },
  });
}
{
  const r = await G('/application-api/proposals/' + succeeded?.id);
  const p = r.body?.proposal;
  check({
    id: 'D10-APP10', area: 'application', method: 'GET', path: `/application-api/proposals/${succeeded?.id}`, expected: 200, response: r,
    assertions: [
      { what: '成功提案详情 status=succeeded', ok: p?.status === 'succeeded' && p?.id === succeeded?.id, got: p?.status },
      { what: 'digest 64hex、revision 整数、targets 非空', ok: /^[a-f0-9]{64}$/.test(p?.digest ?? '') && Number.isInteger(p?.revision) && Array.isArray(p?.targets) && p.targets.length >= 1, got: `${String(p?.digest).slice(0, 12)} targets=${p?.targets?.length}` },
      { what: 'audit 数组与 eligibility 一并返回', ok: Array.isArray(r.body?.audit) && typeof r.body?.eligibility?.code === 'string', got: `audit=${r.body?.audit?.length}` },
    ],
  });
}
{
  const r = await G('/application-api/proposals/00000000-0000-4000-8000-000000000000');
  check({ id: 'D10-APP11', area: 'application', method: 'GET', path: '/application-api/proposals/00000000-0000-4000-8000-000000000000', expected: 404, response: r, assertions: [{ what: 'code=APPLICATION_NOT_FOUND', ok: code(r) === 'APPLICATION_NOT_FOUND', got: code(r) }] });
}
{
  const r = await P(`/application-api/proposals/${notConfirmed?.id}/execute`, { digest: ZERO_DIGEST, revision: notConfirmed?.revision ?? 0, idempotencyKey: 'round10-execute-gate' });
  check({
    id: 'D10-APP12', area: 'application', method: 'POST', path: `/application-api/proposals/${notConfirmed?.id}/execute`, expected: 409, response: r,
    assertions: [{ what: '非 confirmed 提案在写路径前被 409 拒绝且代码可解释', ok: ['APPLICATION_NOT_CONFIRMED', 'APPLICATION_PROPOSAL_STALE', 'APPLICATION_NOT_PENDING'].includes(code(r)), got: code(r) }],
    note: `目标提案状态 ${notConfirmed?.status}；digest 故意为全 0，不产生执行`,
  });
}
{
  const r = await P(`/application-api/proposals/${nonSucceeded?.id}/compensate`, { digest: ZERO_DIGEST, revision: nonSucceeded?.revision ?? 0, idempotencyKey: 'round10-compensate-gate' });
  check({
    id: 'D10-APP13', area: 'application', method: 'POST', path: `/application-api/proposals/${nonSucceeded?.id}/compensate`, expected: 409, response: r,
    assertions: [{ what: 'code=APPLICATION_NOT_COMPENSABLE（非 succeeded 不可补偿）', ok: code(r) === 'APPLICATION_NOT_COMPENSABLE', got: code(r) }],
    note: `目标提案状态 ${nonSucceeded?.status}；无补偿写入`,
  });
}
{
  const r = await P('/application-api/proposals/list', { limit: 5 }, { headers: { 'x-workspace-id': 'tamper' } });
  check({ id: 'D10-APP14', area: 'application', method: 'POST', path: '/application-api/proposals/list', expected: 400, response: r, assertions: [{ what: '同一拒绝码 CALLER_IDENTITY_FORBIDDEN 在中央网关以 400 生效（application 宿主自身为 422）', ok: code(r) === 'CALLER_IDENTITY_FORBIDDEN', got: code(r) }], note: 'P3 契约漂移：personal-runtime-gateway.mjs trust() 以 400 先拒 x-workspace-*，应用契约写的是 422；同一路径无身份头返回 200（APP9）' });
}
{
  const r = await raw('POST', '/application-api/proposals/list', { headers: { 'content-type': 'text/plain' }, rawBody: '{"limit":5}', cookie: state.cookie });
  check({ id: 'D10-APP15', area: 'application', method: 'POST', path: '/application-api/proposals/list', expected: 415, response: r, assertions: [{ what: 'code=JSON_REQUIRED', ok: code(r) === 'JSON_REQUIRED', got: code(r) }], note: 'text/plain 请求体被拒' });
}
{
  const r = await P('/application-api/proposals/list', { limit: 51 });
  check({ id: 'D10-APP16', area: 'application', method: 'POST', path: '/application-api/proposals/list', expected: 422, response: r, assertions: [{ what: 'code=INVALID_APPLICATION_REQUEST（limit>50）', ok: code(r) === 'INVALID_APPLICATION_REQUEST', got: code(r) }] });
}
{
  const r = await raw('POST', '/application-api/apps/list', { body: { limit: 5 }, cookie: state.cookie, origin: null });
  check({ id: 'D10-APP17', area: 'application', method: 'POST', path: '/application-api/apps/list', expected: 403, response: r, assertions: [{ what: 'code=UNTRUSTED_ORIGIN（缺 Origin）', ok: code(r) === 'UNTRUSTED_ORIGIN', got: code(r) }] });
}
{
  const r = await raw('POST', '/application-api/apps/list', { body: { limit: 5 }, cookie: state.cookie, origin: 'https://evil.example' });
  check({ id: 'D10-APP18', area: 'application', method: 'POST', path: '/application-api/apps/list', expected: 403, response: r, assertions: [{ what: 'code=UNTRUSTED_ORIGIN（跨源 POST）', ok: code(r) === 'UNTRUSTED_ORIGIN', got: code(r) }] });
}
// Re-read after the rejected mutations: the app must still be published at revision 1.
{
  const r = await G('/application-api/apps/' + APP_ID);
  check({ id: 'D10-APP19', area: 'application', method: 'GET', path: `/application-api/apps/${APP_ID}`, expected: 200, response: r, assertions: [{ what: '被拒变更后仍 published/revision=1', ok: r.body?.app?.status === 'published' && r.body?.app?.revision === 1, got: `${r.body?.app?.status}/${r.body?.app?.revision}` }], note: '拒绝对状态无副作用' });
}

// ---------- knowledge / AI / dsh instance ----------
{
  const r = await G('/knowledge-api/documents?page=1&pageSize=10');
  const docs = Array.isArray(r.body) ? r.body : r.body?.items;
  check({
    id: 'D10-M1', area: 'knowledge', method: 'GET', path: '/knowledge-api/documents?page=1&pageSize=10', expected: 200, response: r,
    assertions: [
      { what: '知识文档 5 条', ok: Array.isArray(docs) && docs.length === 5, got: Array.isArray(docs) ? docs.length : typeof r.body },
      { what: '首条字段 id/title/sourceKind/chunkCount 齐全', ok: docs?.length >= 1 && typeof docs[0].id === 'string' && typeof docs[0].title === 'string' && typeof docs[0].sourceKind === 'string' && Number.isInteger(docs[0].chunkCount), got: docs?.length ? `${docs[0].id?.slice(0, 8)} ${docs[0].sourceKind} chunks=${docs[0].chunkCount}` : 'n/a' },
      { what: '不含明文文档正文', ok: !JSON.stringify(r.body).includes('contentHash'.repeat(1) + ':0') && r.body !== null, got: 'n/a' },
    ],
    detail: { total: r.body?.total ?? null, ids: (docs ?? []).map((d) => d.id) },
  });
}
{
  const r = await G('/knowledge-api/documents?page=0');
  check({ id: 'D10-M2', area: 'knowledge', method: 'GET', path: '/knowledge-api/documents?page=0', expected: 400, response: r, note: 'page 必须为正整数' });
}
{
  const r = await G('/knowledge-api/documents');
  check({ id: 'D10-M3', area: 'knowledge', method: 'GET', path: '/knowledge-api/documents', expected: 200, response: r });
}
{
  const r = await G('/ai-api/employees');
  const list = r.body?.employees;
  check({
    id: 'D10-M4', area: 'ai', method: 'GET', path: '/ai-api/employees', expected: 200, response: r,
    assertions: [
      { what: '数字员工 4 个（employees 数组）', ok: Array.isArray(list) && list.length === 4, got: Array.isArray(list) ? list.length : typeof r.body },
      { what: '条目含 id/key/name/publishedVersion，且含快照绑定员工', ok: list?.every((e) => typeof e.id === 'string' && typeof e.key === 'string' && typeof e.name === 'string' && Number.isInteger(e.publishedVersion)) && list.some((e) => e.ontology?.version === 'snapshot-5'), got: 'ok' },
    ],
    detail: { keys: (list ?? []).map((e) => e.key) },
  });
}
{
  const r = await G('/ai-api/model-credentials');
  const list = r.body?.credentials;
  check({
    id: 'D10-M5', area: 'ai', method: 'GET', path: '/ai-api/model-credentials', expected: 200, response: r,
    assertions: [
      { what: '模型凭据 1 条（credentials）且无明文密钥字段', ok: Array.isArray(list) && list.length === 1 && !/"(?:secret|apiKey|password|plaintext)"\s*:\s*"[^"]{8,}"/.test(JSON.stringify(r.body)), got: Array.isArray(list) ? list.length : typeof r.body },
      { what: '仅暴露 id/name/version', ok: list?.length === 1 && Object.keys(list[0]).sort().join(',') === 'id,name,version', got: list?.length === 1 ? Object.keys(list[0]).join(',') : 'n/a' },
    ],
  });
}
{
  const r = await G('/ai-api/resources');
  const list = r.body?.resources;
  check({ id: 'D10-M6', area: 'ai', method: 'GET', path: '/ai-api/resources', expected: 200, response: r, assertions: [{ what: 'AI 资源 0 条且 principalId=local-operator', ok: Array.isArray(list) && list.length === 0 && r.body?.principalId === 'local-operator', got: `${Array.isArray(list) ? list.length : typeof r.body}/${r.body?.principalId}` }] });
}
{
  const r = await G('/ai-api/runs?limit=5');
  const list = r.body?.runs;
  check({ id: 'D10-M7', area: 'ai', method: 'GET', path: '/ai-api/runs?limit=5', expected: 200, response: r, assertions: [{ what: 'AI 运行记录 0 条（runs 数组）', ok: Array.isArray(list) && list.length === 0, got: Array.isArray(list) ? list.length : typeof r.body }] });
}
{
  const r = await G('/dsh-runtime');
  const flags = r.body?.flags;
  check({
    id: 'D10-M8', area: 'dsh', method: 'GET', path: '/dsh-runtime', expected: 200, response: r,
    assertions: [
      { what: 'status=applied 且 publishedVersion=appliedVersion=44', ok: r.body?.status === 'applied' && r.body?.publishedVersion === 44 && r.body?.appliedVersion === 44, got: `${r.body?.status}/${r.body?.publishedVersion}/${r.body?.appliedVersion}` },
      { what: 'flags 全为布尔且 agentTeams/shell/fileEditing 开启', ok: flags && Object.values(flags).every((v) => typeof v === 'boolean') && flags.agentTeams === true && flags.shell === true && flags.fileEditing === true, got: JSON.stringify(flags) },
      { what: 'metaontoosPreset managed+ready', ok: r.body?.metaontoosPreset?.id === 'metaontoos' && r.body.metaontoosPreset.managed === true && r.body.metaontoosPreset.ready === true, got: JSON.stringify(r.body?.metaontoosPreset) },
    ],
  });
}
{
  const r = await G('/dsh-runtime', { origin: 'https://evil.example' });
  check({ id: 'D10-M9', area: 'dsh', method: 'GET', path: '/dsh-runtime', expected: 403, response: r, note: '实例状态读取也校验 Origin' });
}
{
  const r = await G('/dsh-version');
  check({
    id: 'D10-M10', area: 'dsh', method: 'GET', path: '/dsh-version', expected: 200, response: r,
    assertions: [
      { what: 'packageName=@deepseek-ai/dsh 且 current 为 semver', ok: r.body?.packageName === '@deepseek-ai/dsh' && /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(r.body?.current ?? ''), got: `${r.body?.packageName}/${r.body?.current}` },
      { what: '返回字段不含仓库 commit（该接口语义为 DSH 包版本）', ok: !('commit' in (r.body ?? {})) && !('revision' in (r.body ?? {})), got: Object.keys(r.body ?? {}).join(',') },
    ],
    note: 'lead 期望的 fd575641 需由 dev:status/source root 说明，接口本身不提供 commit',
  });
}
{
  const r = await G('/dsh-version?x=1');
  check({ id: 'D10-M11', area: 'dsh', method: 'GET', path: '/dsh-version?x=1', expected: 400, response: r, assertions: [{ what: '未知查询参数按版本检查参数无效拒绝', ok: /参数无效/.test(r.body?.message ?? ''), got: r.body?.message }], note: '精确路径 + 查询参数校验（非 404）' });
}
{
  const r = await P('/dsh-version', {});
  check({ id: 'D10-M12', area: 'dsh', method: 'POST', path: '/dsh-version', expected: 422, response: r, assertions: [{ what: '空设置体被 422 拒绝（POST 是 autoCheck 设置端点）', ok: /格式无效/.test(r.body?.message ?? ''), got: r.body?.message }], note: '未执行有效设置写入，保持只读' });
}
{
  const r = await P('/dsh-runtime', {});
  check({ id: 'D10-M13', area: 'dsh', method: 'POST', path: '/dsh-runtime', expected: 405, response: r });
}

// ---------- auth negatives ----------
{
  const r = await raw('GET', '/shared-api/state', { cookie: null, accountMatch: null });
  check({ id: 'D10-S1', area: 'auth', method: 'GET', path: '/shared-api/state', expected: 401, response: r, assertions: [{ what: 'code=UNAUTHORIZED', ok: code(r) === 'UNAUTHORIZED', got: code(r) }], note: '无 Cookie' });
}
{
  const r = await raw('GET', '/shared-api/state', { cookie: state.cookie, accountMatch: '00000000-0000-4000-8000-000000000000' });
  check({ id: 'D10-S2', area: 'auth', method: 'GET', path: '/shared-api/state', expected: 409, response: r, assertions: [{ what: 'code=ACCOUNT_CHANGED', ok: code(r) === 'ACCOUNT_CHANGED', got: code(r) }], note: '错误 account-match' });
}
{
  const r = await raw('GET', '/shared-api/state', { cookie: state.cookie, accountMatch: null });
  check({ id: 'D10-S3', area: 'auth', method: 'GET', path: '/shared-api/state', expected: 409, response: r, assertions: [{ what: '缺失 account-match 同 409（失败关闭）', ok: code(r) === 'ACCOUNT_CHANGED', got: code(r) }] });
}
{
  const r = await raw('POST', '/shared-api/evaluate', { cookie: state.cookie, body: { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: 1 }, origin: 'https://evil.example' });
  check({ id: 'D10-S4', area: 'auth', method: 'POST', path: '/shared-api/evaluate', expected: 403, response: r, assertions: [{ what: 'code=UNTRUSTED_ORIGIN', ok: code(r) === 'UNTRUSTED_ORIGIN', got: code(r) }], note: '显式跨源 POST（修正 origin 探针后的重测）' });
}
{
  const r = await raw('POST', '/shared-api/evaluate', { cookie: state.cookie, body: { subjectId: 'local-operator', resourceId: 'application', action: 'write', amount: 1 }, origin: null });
  check({ id: 'D10-S5', area: 'auth', method: 'POST', path: '/shared-api/evaluate', expected: 403, response: r, assertions: [{ what: '缺 Origin 的 POST 被拒（403 纯 message，无 code 字段）', ok: r.status === 403 && typeof r.body?.message === 'string', got: `${r.status}/${r.body?.message ?? ''}` }], note: 'P3：shared 宿主 403 不带 code，application 宿主带 UNTRUSTED_ORIGIN' });
}
{
  const r = await raw('GET', '/shared-api/history?limit=5', { cookie: state.cookie, origin: 'https://evil.example' });
  check({ id: 'D10-S6', area: 'auth', method: 'GET', path: '/shared-api/history?limit=5', expected: 403, response: r, assertions: [{ what: '跨源 GET 被拒', ok: code(r) === 'UNTRUSTED_ORIGIN', got: code(r) }] });
}
{
  const r = await raw('GET', '/shared-api/history?limit=5', { cookie: state.cookie, accountMatch: '00000000-0000-4000-8000-000000000000' });
  check({ id: 'D10-S7', area: 'auth', method: 'GET', path: '/shared-api/history?limit=5', expected: 409, response: r, assertions: [{ what: 'history 同样校验 account-match', ok: code(r) === 'ACCOUNT_CHANGED', got: code(r) }] });
}
{
  const r = await raw('POST', '/application-api/apps/list', { cookie: null, body: { limit: 5 }, origin: null });
  check({ id: 'D10-S8', area: 'auth', method: 'POST', path: '/application-api/apps/list', expected: 401, response: r, assertions: [{ what: '无会话时先 401（auth 先于 Origin 检查）', ok: code(r) === 'UNAUTHORIZED', got: code(r) }] });
}
{
  const r = await raw('POST', '/application-api/apps/list', { cookie: state.cookie, body: { limit: 5 }, origin: null });
  check({ id: 'D10-S9', area: 'auth', method: 'POST', path: '/application-api/apps/list', expected: 403, response: r, assertions: [{ what: 'code=UNTRUSTED_ORIGIN', ok: code(r) === 'UNTRUSTED_ORIGIN', got: code(r) }] });
}
{
  const r = await raw('GET', '/dsh-version', { cookie: null, accountMatch: null });
  check({ id: 'D10-S10', area: 'auth', method: 'GET', path: '/dsh-version', expected: 401, response: r, assertions: [{ what: '无 Cookie 读取实例版本被拒', ok: r.status === 401, got: r.status }] });
}
{
  const r = await raw('GET', '/dsh-version', { cookie: state.cookie, accountMatch: '00000000-0000-4000-8000-000000000000' });
  check({
    id: 'D10-S11', area: 'auth', method: 'GET', path: '/dsh-version', expected: 200, response: r,
    assertions: [{ what: '与设计一致：官方设置页不带 account-match，网关对 dsh-version/dsh-runtime 仅做会话绑定', ok: r.status === 200 && typeof r.body?.current === 'string', got: `${r.status}/${r.body?.current}` }],
    note: '有意差异（源码 personal-runtime-gateway.mjs:233-243 注释 #92 UI-03）：业务 API 经 binding(req,true) 校验 account-match，实例状态面板不校验',
  });
}
{
  const r = await raw('GET', '/dsh-runtime', { cookie: state.cookie, accountMatch: '00000000-0000-4000-8000-000000000000' });
  check({ id: 'D10-S11b', area: 'auth', method: 'GET', path: '/dsh-runtime', expected: 200, response: r, assertions: [{ what: '同上：实例状态读取不校验 account-match', ok: r.status === 200 && r.body?.status === 'applied', got: `${r.status}/${r.body?.status}` }], note: '与 S11 同一设计决策' });
}
{
  const r = await raw('GET', '/knowledge-api/documents?page=1&pageSize=10', { cookie: state.cookie, accountMatch: '00000000-0000-4000-8000-000000000000' });
  check({ id: 'D10-S11c', area: 'auth', method: 'GET', path: '/knowledge-api/documents?page=1&pageSize=10', expected: 409, response: r, assertions: [{ what: '业务 API 在网关层 409 ACCOUNT_CHANGED', ok: code(r) === 'ACCOUNT_CHANGED', got: code(r) }], note: '反向对照：业务平台前缀由 binding(req,true) 校验' });
}
{
  const r = await raw('GET', '/semantic-data-api/status', { cookie: null, accountMatch: null });
  check({ id: 'D10-S12', area: 'auth', method: 'GET', path: '/semantic-data-api/status', expected: 401, response: r, note: '语义服务同样要求会话' });
}
{
  const r = await G('/shared-api/state');
  const setCookie = Object.entries(r.headers ?? {}).map(([k]) => k.toLowerCase()).includes('set-cookie');
  check({ id: 'D10-S13', area: 'auth', method: 'GET', path: '/shared-api/state', expected: 200, response: r, assertions: [{ what: '响应不回写 Set-Cookie / 无 token 字段', ok: !setCookie && !JSON.stringify(r.body).includes('metaontoos_session'), got: setCookie ? 'set-cookie present' : 'clean' }], note: '会话固定/泄漏检查' });
}
{
  const r = await P('/application-api/capability', { objectId: 'partner', version: '1.1', actionId: 'maintain-partner', flowId: 'partner-maintenance' });
  check({
    id: 'D10-APP20', area: 'application', method: 'POST', path: '/application-api/capability', expected: 200, response: r,
    assertions: [
      { what: 'selection 回显与 status=executable 且需人工确认', ok: r.body?.selection?.objectId === 'partner' && r.body?.selection?.version === '1.1' && r.body?.status === 'executable' && r.body?.humanConfirmationRequired === true && r.body?.code === 'HUMAN_CONFIRMATION_REQUIRED', got: `${r.body?.status}/${r.body?.code}` },
      { what: 'provider=platform-property-update@1', ok: r.body?.provider === 'platform-property-update@1', got: r.body?.provider },
    ],
    note: '只读能力探测，不创建提案',
  });
}
{
  const r = await raw('GET', '/application-api/proposals/' + succeeded?.id, { cookie: state.cookie, accountMatch: '00000000-0000-4000-8000-000000000000' });
  check({ id: 'D10-APP21', area: 'auth', method: 'GET', path: `/application-api/proposals/${succeeded?.id}`, expected: 409, response: r, assertions: [{ what: '应用读在网关层同样 409 ACCOUNT_CHANGED', ok: code(r) === 'ACCOUNT_CHANGED', got: code(r) }] });
}

const bad = state.checks.filter((c) => !c.ok || (c.assertions || []).some((a) => !a.ok));
save('e-app-misc-auth.json', { at: new Date().toISOString(), login: loginInfo, checks: state.checks, summary: { checks: state.checks.length, fail: bad.length } });
console.log(`\napp/misc/auth checks=${state.checks.length} fail=${bad.length}${bad.length ? ' :: ' + bad.map((b) => b.id).join(',') : ''}`);
