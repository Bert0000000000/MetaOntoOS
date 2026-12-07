// Round10 shared centre regression: state invariants + parameter reads + route negatives.
import { login, raw, save, state, check } from './core10-lib.mjs';

const loginInfo = await login();
const G = (p, opts = {}) => raw('GET', p, { cookie: state.cookie, ...opts });
const P = (p, body, opts = {}) => raw('POST', p, { body, cookie: state.cookie, ...opts });

// --- shared state invariants
{
  const r = await G('/shared-api/state');
  const s = r.body?.state ?? {};
  const activePolicies = (s.policies || []).filter((p) => p.status === 'active');
  const credentialLeak = /"(secret|token|password|apiKey|credentialValue)"/i.test(JSON.stringify(s));
  const assertions = [
    { what: 'state.revision 为整数 >= 374', ok: Number.isInteger(s.revision) && s.revision >= 374, got: s.revision },
    { what: 'schemaVersion 为整数 >= 1', ok: Number.isInteger(s.schemaVersion) && s.schemaVersion >= 1, got: s.schemaVersion },
    { what: 'members=18（含 local-operator 人类账号）', ok: (s.members || []).length === 18 && s.members.some((m) => m.id === 'local-operator' && m.kind === 'human' && m.status === 'active'), got: (s.members || []).length },
    { what: 'roles=18 policies=3 groups=1 credentials=1 resources=8', ok: [s.roles?.length, s.policies?.length, s.groups?.length, s.credentials?.length, s.resources?.length].join(',') === '18,3,1,1,8', got: [s.roles?.length, s.policies?.length, s.groups?.length, s.credentials?.length, s.resources?.length].join(',') },
    { what: '仅 1 条 ACTIVE 策略且权限资源为 application', ok: activePolicies.length === 1 && activePolicies[0].effective?.resourceId === 'application', got: `${activePolicies.length}/${activePolicies[0]?.effective?.resourceId}` },
    { what: 'settings.effective 五项与平台一致', ok: JSON.stringify({ p: s.settings?.effective?.platformName, l: s.settings?.effective?.language, t: s.settings?.effective?.timezone, c: s.settings?.effective?.concurrency, n: s.settings?.effective?.notification }) === JSON.stringify({ p: 'MetaOntoOS', l: 'zh-CN', t: 'Asia/Shanghai', c: 5, n: 'in-app' }), got: JSON.stringify(s.settings?.effective) },
    { what: 'identity.effective.sessionMinutes=1440', ok: s.identity?.effective?.sessionMinutes === 1440 && s.identity?.draft?.sessionMinutes === 1440, got: JSON.stringify(s.identity) },
    { what: '凭据不含明文秘密字段', ok: !credentialLeak && (s.credentials || []).every((c) => !('secret' in c) && !('token' in c)), got: credentialLeak ? 'leak-key-found' : 'clean' },
    { what: '响应不含会话 cookie 原文', ok: !/metaontoos_session=/.test(JSON.stringify(r.body)), got: 'clean' },
    { what: '账号绑定 1 个活动凭据且 subjectIds 含 local-operator', ok: s.credentials?.[0]?.status === 'active' && (s.credentials?.[0]?.subjectIds || []).includes('local-operator'), got: `${s.credentials?.[0]?.status}/${(s.credentials?.[0]?.subjectIds || []).join('|')}` },
  ];
  check({ id: 'C10-S1', area: 'shared-state', method: 'GET', path: '/shared-api/state', expected: 200, response: r, assertions, detail: { revision: s.revision, counts: { members: s.members?.length, roles: s.roles?.length, policies: s.policies?.length, groups: s.groups?.length, credentials: s.credentials?.length, resources: s.resources?.length }, policyStatuses: (s.policies || []).map((p) => [p.id, p.status]) } });
}

// --- parameters: five centres, platform-level effective values
const expected = { platformName: 'MetaOntoOS', timezone: 'Asia/Shanghai' };
for (const centre of ['SHARED', 'ONTO', 'DATA', 'AI', 'APP']) {
  for (const name of ['platformName', 'timezone']) {
    const r = await G(`/shared-api/parameters/${centre}/${name}`);
    check({
      id: `C10-P-${centre}-${name}`, area: 'shared-parameters', method: 'GET', path: `/shared-api/parameters/${centre}/${name}`, expected: 200, response: r,
      assertions: [
        { what: `value === ${expected[name]}`, ok: r.body?.value === expected[name], got: r.body?.value },
        { what: 'source=platform version=1', ok: r.body?.source === 'platform' && r.body?.version === 1, got: `${r.body?.source}/${r.body?.version}` },
      ],
    });
  }
}
{
  const r = await G('/shared-api/parameters/SHARED/concurrency');
  check({ id: 'C10-P-SHARED-concurrency', area: 'shared-parameters', method: 'GET', path: '/shared-api/parameters/SHARED/concurrency', expected: 200, response: r, assertions: [{ what: 'value === 5', ok: r.body?.value === 5, got: r.body?.value }] });
  const bad = await G('/shared-api/parameters/SHARED/nope');
  check({ id: 'C10-P-N1', area: 'shared-parameters', method: 'GET', path: '/shared-api/parameters/SHARED/nope', expected: 422, response: bad, assertions: [{ what: 'code=VALIDATION', ok: bad.body?.code === 'VALIDATION', got: bad.body?.code }] });
  const centre = await G('/shared-api/parameters/XX/platformName');
  check({ id: 'C10-P-N2', area: 'shared-parameters', method: 'GET', path: '/shared-api/parameters/XX/platformName', expected: 404, response: centre });
}

// --- route/query negatives
{
  const cases = [
    ['C10-N1', 'GET', '/shared-api/state?x=1', undefined, 400],
    ['C10-N2', 'GET', '/shared-api/evaluate', undefined, 405],
    ['C10-N3', 'POST', '/shared-api/state', {}, 405],
    ['C10-N4', 'GET', '/shared-api/nope', undefined, 404],
    ['C10-N5', 'GET', '/shared-api/state/extra', undefined, 404],
    ['C10-N6', 'POST', '/shared-api/evaluate', {}, 200],
  ];
  for (const [id, method, p, body, exp] of cases) {
    const r = method === 'GET' ? await G(p) : await P(p, body);
    check({ id, area: 'shared-routes', method, path: p, expected: exp, response: r, ...(id === 'C10-N6' ? { note: '空 body 未 422：body 校验不强制字段，返回 200 deny（见 C10-N7 断言）' } : {}) });
  }
}
// POST evaluate with empty body: body schema does not require fields; request fails closed with 200 deny.
{
  const r = await P('/shared-api/evaluate', {});
  check({ id: 'C10-N7', area: 'shared-routes', method: 'POST', path: '/shared-api/evaluate', expected: 200, response: r, assertions: [{ what: '空 body 失败关闭：decision=deny access=false', ok: r.body?.decision === 'deny' && r.body?.access === false && r.body?.scope === 'none', got: `${r.body?.decision}/${r.body?.access}/${r.body?.scope}` }], note: '缺字段未 422，而是 200 deny（失败关闭）；记录契约宽松点' });
}
// caller identity marker is not trusted: same state result, marker never forwarded
{
  const plain = await G('/shared-api/state');
  const marked = await G('/shared-api/state', { headers: { 'x-metaontoos-workspace': 'evil', 'x-metaontoos-operator': 'evil' } });
  check({
    id: 'C10-N8', area: 'shared-routes', method: 'GET', path: '/shared-api/state', expected: 200, response: marked,
    assertions: [{ what: '调用方身份头不影响结果（与普通请求同 revision）', ok: marked.body?.state?.revision === plain.body?.state?.revision, got: `${marked.body?.state?.revision} vs ${plain.body?.state?.revision}` }],
    note: 'shared 宿主忽略 x-metaontoos-* 身份头（application 宿主会 422 拒绝）；无越权影响，记录契约差异',
  });
}

save('b-shared.json', { at: new Date().toISOString(), login: loginInfo, checks: state.checks });
const bad = state.checks.filter((c) => !c.ok || (c.assertions || []).some((a) => !a.ok));
console.log(`\nshared checks=${state.checks.length} fail=${bad.length}${bad.length ? ' :: ' + bad.map((b) => b.id).join(',') : ''}`);
