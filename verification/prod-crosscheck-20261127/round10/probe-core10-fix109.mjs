// Round10 #109 focused regression: shared history query contract + evaluate amount contract.
// Read-only: history is a GET; evaluate is a non-writing authorization evaluation.
import { login, raw, save, state, check } from './core10-lib.mjs';

const loginInfo = await login();
console.log('LOGIN', JSON.stringify(loginInfo));

// history: GET only, single `limit` in 1..500.
const historyCases = [
  ['F109-H1', '?limit=5', 200, '题述主用例'],
  ['F109-H2', '?limit=0', 400, '下界'],
  ['F109-H3', '?limit=5&workspace=x', 400, '夹带未知参数'],
  ['F109-H4', '?limit=abc', 400, '非数字'],
  ['F109-H5', '?limit=501', 400, '上界+1'],
  ['F109-H6', '', 200, '缺省'],
  ['F109-H7', '?limit=1', 200, '下界'],
  ['F109-H8', '?limit=500', 200, '上界'],
  ['F109-H9', '?foo=1', 400, '无 limit 的未知参数'],
  ['F109-H10', '?limit=-1', 400, '负数'],
  ['F109-H11', '?limit=1&limit=2', 400, '重复参数'],
];
const historyResults = [];
for (const [id, query, expected, note] of historyCases) {
  const r = await raw('GET', '/shared-api/history' + query, { cookie: state.cookie });
  const assertions = [];
  if (expected === 200) {
    assertions.push({ what: 'body 为数组', ok: Array.isArray(r.body), got: Array.isArray(r.body) ? `array(${r.body.length})` : typeof r.body });
    const limit = Number(new URLSearchParams(query).get('limit') ?? 100);
    if (Array.isArray(r.body)) assertions.push({ what: `条目数 <= limit(${limit}) 且 >0`, ok: r.body.length > 0 && r.body.length <= Math.min(limit, 500), got: r.body.length });
    if (Array.isArray(r.body) && r.body.length) assertions.push({ what: '条目含 revision/at/actorId/action', ok: ['revision', 'at', 'actorId', 'action'].every((k) => k in r.body[0]), got: Object.keys(r.body[0]).join(',') });
  } else {
    assertions.push({ what: '返回 400', ok: r.status === 400, got: r.status });
  }
  const entry = check({ id, area: '#109-history', method: 'GET', path: '/shared-api/history' + query, expected, response: r, assertions, note });
  historyResults.push(entry);
}
// consistency: newest revision equals shared state revision
{
  const st = await raw('GET', '/shared-api/state', { cookie: state.cookie });
  const latest = historyResults.find((h) => h.path.endsWith('limit=5'))?.body?.[0];
  const stateRevision = st.body?.state?.revision;
  check({ id: 'F109-H12', area: '#109-history', method: 'GET', path: '/shared-api/state', expected: 200, response: st, assertions: [{ what: 'history[0].revision 等于 state.revision', ok: latest?.revision === stateRevision, got: `${latest?.revision} vs ${stateRevision}` }], note: '历史头与状态版本一致' });
}

// evaluate: amount 非负契约
const evalBase = { subjectId: 'local-operator', resourceId: 'application', action: 'write' };
const evalCases = [
  ['F109-E1', { ...evalBase, amount: -1 }, 200, { decision: 'deny', access: false }, '题述主用例：amount:-1'],
  ['F109-E2', { ...evalBase, amount: 0 }, 200, { decision: 'allow', access: true }, '零金额'],
  ['F109-E3', { ...evalBase, amount: 999999 }, 200, { decision: 'confirm', access: true }, '超阈值需确认'],
  ['F109-E4', { ...evalBase, amount: -0.5 }, 200, { decision: 'deny', access: false }, '非整数负值'],
  ['F109-E5', { ...evalBase, amount: '1' }, 200, { decision: 'deny', access: false }, '字符串金额'],
  ['F109-E6', evalBase, 200, { decision: 'deny', access: false }, '缺省金额'],
  ['F109-E7', { subjectId: 'local-operator', resourceId: 'shared', action: 'read' }, 200, { decision: 'allow', access: true }, '已登记资源读'],
  ['F109-E8', { ...evalBase, resourceId: 'nope' }, 200, { decision: 'deny', access: false }, '未登记资源'],
];
for (const [id, body, expected, want, note] of evalCases) {
  const r = await raw('POST', '/shared-api/evaluate', { body, cookie: state.cookie });
  const assertions = [{ what: 'HTTP 200（非 422 拦截）', ok: r.status === expected, got: r.status }];
  for (const [k, v] of Object.entries(want)) assertions.push({ what: `${k} === ${JSON.stringify(v)}`, ok: r.body?.[k] === v, got: r.body?.[k] });
  assertions.push({ what: 'access 为布尔值', ok: typeof r.body?.access === 'boolean', got: typeof r.body?.access });
  assertions.push({ what: 'reason 为非空中文说明', ok: typeof r.body?.reason === 'string' && r.body.reason.length > 0 && /[\u4e00-\u9fa5]/.test(r.body.reason), got: r.body?.reason });
  check({ id, area: '#109-evaluate', method: 'POST', path: '/shared-api/evaluate', expected, response: r, assertions, note });
}

save('a-fix109.json', { at: new Date().toISOString(), login: loginInfo, checks: state.checks });
const ok = state.checks.filter((c) => c.ok && (c.assertions || []).every((a) => a.ok)).length;
console.log(`\n#109 checks=${state.checks.length} ok=${ok} fail=${state.checks.length - ok}`);
