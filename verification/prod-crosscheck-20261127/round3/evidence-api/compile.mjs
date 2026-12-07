// Round3 compiler: folds harness + probe outputs into agent-api.json (findings + counts).
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const read = (f) => JSON.parse(fs.readFileSync(path.join(OUT, f), 'utf8'));

const harness = read('results.json');
const authflow = read('authflow.json');
const ratelimit = read('ratelimit.json');
const concurrency = read('concurrency.json');
const coverage = read('published-coverage.json');
const preflight = read('raw/preflight.json');

const byArea = {};
for (const r of harness) {
  byArea[r.area] ||= { total: 0, pass: 0, fail: 0, ids: [] };
  byArea[r.area].total += 1;
  byArea[r.area][r.verdict === 'PASS' ? 'pass' : 'fail'] += 1;
  if (r.verdict !== 'PASS') byArea[r.area].ids.push(r.id);
}

const findings = [
  {
    id: 'A-P1-01',
    severity: 'P1',
    title: '宿主 /auth/config 投影仍强制 bootstrapEmail，账号模式下恒 502，登录页读不到登录配置',
    endpoint: 'GET http://127.0.0.1:3103/metaontoos-platform/auth/config（转 3104 /api/auth/config）',
    request: 'curl -s -i -b evidence-api/raw/cookies.txt http://127.0.0.1:3103/metaontoos-platform/auth/config',
    expected: '200 {"mode":"account","bootstrapRequired":false}（3104 直连的返回），页面据此渲染登录表单',
    actual: '502 {"message":"账号服务响应无效，请重试。"}（匿名与已登录会话一致；3104 直连 200/44B）',
    repro: 'node -e "fetch(\'http://127.0.0.1:3103/metaontoos-platform/auth/config\').then(async r=>console.log(r.status,await r.text()))"',
    evidence: ['bodies/auth.config.anon.body.json', 'bodies/auth.config.anon.headers.txt', 'bodies/auth.config.authed.body.json', 'raw/auth-config-3104.txt'],
    rootCause: 'integrations/dsh-workbench/src/account-auth-host.mjs:37 要求 payload.bootstrapEmail 非空，而 backend/src/identity/service.ts:86 在 bootstrapRequired=false 时已不再返回该字段（#90 后端修复未同步到宿主投影）；抛出后 account-auth-host.mjs:190 统一 502。前端 LoginPage.tsx:50 因此显示“暂时无法读取登录配置”。',
  },
  {
    id: 'A-P2-01',
    severity: 'P2',
    title: '已发布对象读面不一致：本体 /objects/query 的 3 条 partner 在语义投影中为 0，而投影独有的 18 个对象在本体已发布面全部 404',
    endpoint: 'POST /api/ontology/objects/query（published） vs GET /api/data/semantic/objects?modelId=local-ontology&version=snapshot-5',
    request: '{"request":{"objectId":"partner","mode":"published","page":1,"pageSize":100}} 与 /api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=5',
    expected: '两个已发布读面对同一本体版本的对象数一致（或语义面显式告知投影待重建/不可用）',
    actual: '本体面 partner totalRows=3；语义面 pagination.total=0、items=[]、detail partner-001 404。语义面另有 object-excel-demo-device-1015=3、object-poc-finished-product=15 共 18 个对象，而这两个类型在本体已发布面返回 404 RELEASE_NOT_FOUND',
    repro: 'curl -s -X POST http://127.0.0.1:3104/api/ontology/objects/query -H "authorization: Bearer $TOKEN" -H "content-type: application/json" -H "Origin: http://127.0.0.1:3103" -d \'{"request":{"objectId":"partner","mode":"published","page":1,"pageSize":100}}\'  → totalRows 3；随后 curl "http://127.0.0.1:3104/api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=1&pageSize=5" → pagination.total 0',
    evidence: ['bodies/onto.objects.partner.published.body.json', 'bodies/sem.objects.partner.p1.body.json', 'published-coverage.json', 'raw/published-coverage.json'],
    impact: '数据中心「业务对象」页（DataCenterPage → SemanticDataExplorer 走 semantic-data-api）与本体对象浏览走不同读面，同一发布版本显示的对象集合互补而不重叠。',
  },
  {
    id: 'A-P2-02',
    severity: 'P2',
    title: '已发布对象覆盖仅 1/34 类型（partner 3 行）；31 类 404 RELEASE_NOT_FOUND、2 类 422 BOUND_OBJECT_UNBOUND',
    endpoint: 'POST /api/ontology/objects/query（published，逐类型）',
    request: '对 kernel active 定义的 34 个 objectType 逐个 mode=published&pageSize=1',
    expected: '已发布版本应覆盖验收对象类型，或对未发布类型给出一致的空集语义',
    actual: 'partner 200/3 行；31 类 404 RELEASE_NOT_FOUND（object-poc-inventory、object-poc-material 等）；2 类 422 BOUND_OBJECT_UNBOUND（object-create-ab7ec79e…、object-poc-material）',
    repro: 'node verification/prod-crosscheck-20261127/round3/evidence-api/published-coverage.mjs',
    evidence: ['published-coverage.json', 'raw/published-coverage.json'],
    blocked: true,
    blockedReason: '属数据/验收状态（发布时未纳入对象数据），非代码路径失败；需数据侧重新发布/回填后复测。',
  },
  {
    id: 'A-P3-01',
    severity: 'P3',
    title: '两端口均缺 Strict-Transport-Security（本地 HTTP 实例风险低，生产需确认 TLS 前置代理补齐）',
    endpoint: 'GET http://127.0.0.1:3104/health、GET http://127.0.0.1:3103/workbench',
    request: 'curl -s -I http://127.0.0.1:3104/health',
    expected: '存在 strict-transport-security（HTTPS 部署下）',
    actual: '响应头无 strict-transport-security（两个端口一致）；API JSON 面有 x-content-type-options: nosniff',
    repro: 'curl -s -D - -o NUL http://127.0.0.1:3104/health | findstr /i strict',
    evidence: ['bodies/hdr.hsts.api.headers.txt', 'bodies/hdr.hsts.ui.headers.txt'],
  },
  {
    id: 'A-P3-02',
    severity: 'P3',
    title: 'HTML 工作台壳缺 X-Content-Type-Options（JSON 面已设 nosniff）',
    endpoint: 'GET http://127.0.0.1:3103/workbench（Accept: text/html）',
    request: 'curl -s -I -H "Accept: text/html" http://127.0.0.1:3103/workbench',
    expected: 'HTML 响应也带 x-content-type-options: nosniff（加固一致性）',
    actual: '仅 cache-control/content-type/referrer-policy/vary，无 x-content-type-options',
    repro: 'curl -s -D - -o NUL -H "Accept: text/html" http://127.0.0.1:3103/workbench | findstr /i content-type-options',
    evidence: ['bodies/hdr.nosniff.ui.headers.txt'],
  },
  {
    id: 'A-P3-03',
    severity: 'P3',
    title: '分页越界语义两面不一致且契约未声明：语义面 422 SEMANTIC_PAGE_OUT_OF_RANGE，本体面 200 空页',
    endpoint: 'GET /api/data/semantic/objects?page=2 vs POST /api/ontology/objects/query page=8',
    request: 'semantic: modelId=local-ontology&version=snapshot-5&typeId=partner&page=2&pageSize=2；ontology: {"objectId":"object-poc-inventory","mode":"draft","page":8,"pageSize":100}',
    expected: '契约 docs/api/2026-10-30-semantic-service-contract.md 未写越界行为；若选择一种，两面应一致',
    actual: 'semantic 422 {"message":"页码超出当前范围。","code":"SEMANTIC_PAGE_OUT_OF_RANGE"}；ontology 200 rows=[] totalRows=633',
    repro: 'curl -s "http://127.0.0.1:3104/api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=partner&page=2&pageSize=2" → 422；curl -s -X POST …/api/ontology/objects/query -d \'{"request":{"objectId":"object-poc-inventory","mode":"draft","page":8,"pageSize":100}}\' → 200 rows []',
    evidence: ['bodies/sem.objects.partner.p2.body.json', 'bodies/onto.objects.inventory.draft.p8.body.json'],
  },
  {
    id: 'A-P3-04',
    severity: 'P3',
    title: '未知 typeId 在语义面返回 200 空页，与“类型存在但无数据”不可区分',
    endpoint: 'GET /api/data/semantic/objects?typeId=no-such-type',
    request: 'modelId=local-ontology&version=snapshot-5&typeId=no-such-type&page=1&pageSize=5',
    expected: '404/422 或显式 unknown-type 标记，便于调用方区分拼写错误与空数据',
    actual: '200 {"items":[],"pagination":{"total":0}}，无类型存在性标记',
    repro: 'curl -s "http://127.0.0.1:3104/api/data/semantic/objects?modelId=local-ontology&version=snapshot-5&typeId=no-such-type&page=1&pageSize=5"',
    evidence: ['bodies/sem.objects.typeUnknown.body.json'],
  },
  {
    id: 'A-P3-05',
    severity: 'P3',
    title: '数据中心治理/调度状态字段未接通：governance.coverage 恒 null（KERNEL_MODEL_READER_PENDING）、schedules 恒空',
    endpoint: 'GET /api/data/governance、GET /api/data/integration/schedules',
    request: 'curl -s -b cookies http://127.0.0.1:3104/api/data/governance',
    expected: 'coverage 为数值或有明确原因；schedules 有已配置调度时返回条目',
    actual: 'governance 200 coverage=null, coverageReason=KERNEL_MODEL_READER_PENDING, modelRevision=28；schedules 200 {"now":…,"items":[]}（runs 有 20+ 条）',
    repro: 'node harness.mjs（data.governance / data.schedules 两 case）',
    evidence: ['bodies/data.governance.body.json', 'bodies/data.integration.schedules.body.json'],
  },
  {
    id: 'A-P3-06',
    severity: 'P3',
    title: '非 JSON 请求体在 data/integration 路由返回 422 而非 415（契约只对 objects/measures 明确 415）',
    endpoint: 'POST /api/data/integration/imports',
    request: 'content-type: text/plain, body "x"',
    expected: '415 Unsupported Media Type（若按统一 JSON 契约）或契约显式说明 422',
    actual: '422 INVALID_REQUEST（objects/query 同类请求为 415 JSON_REQUIRED）',
    repro: 'curl -s -X POST http://127.0.0.1:3104/api/data/integration/imports -H "authorization: Bearer $TOKEN" -H "cookie: $COOKIE" -H "content-type: text/plain" -d x -w "%{http_code}"',
    evidence: ['bodies/data.integration.imports.nonJson.body.json', 'bodies/onto.objects.nonjson.body.json'],
  },
  {
    id: 'A-P3-07',
    severity: 'P3',
    title: '草稿库存 633 行 identityStatus=missing、recordId 为空（数据绑定状态，非代码缺陷）',
    endpoint: 'POST /api/ontology/objects/query（inventory draft）',
    request: '{"objectId":"object-poc-inventory","mode":"draft","page":1,"pageSize":100}',
    expected: '按 CLAUDE.md 事实与来源约束，行应有 recordId 或显式 identity 状态（已显式 missing，可接受）',
    actual: '100/100 返回行 recordId=""、identityStatus="missing"、canonicalRowId 存在；totalRows=633 全部同类',
    repro: 'node -e "…objects/query inventory draft…" 或 harness 的 onto.objects.inventory.draft.p1',
    evidence: ['bodies/onto.objects.inventory.draft.p1.body.json', 'bodies/onto.objects.inventory.filter.p1.body.json'],
  },
  {
    id: 'A-BLK-01',
    severity: 'blocked',
    title: '#85 的 >1000 行语义分页无法验证：已发布投影 total=0，草稿最大 633 行',
    endpoint: 'GET /api/data/semantic/objects、POST /api/ontology/objects/query',
    request: 'inventory draft pageSize=100（633 行）；semantic inventory total=0',
    expected: '需 >1000 行数据验证跨页/过滤稳定性',
    actual: '无任何类型可提供 >1000 行：published partner 3 行；draft inventory 633 行；semantic projection 该类型 0',
    repro: 'node published-coverage.mjs（inventoryDraftTotalRows=633）',
    evidence: ['published-coverage.json', 'bodies/onto.objects.inventory.draft.p1.body.json'],
    blockedReason: '数据量不足，非代码缺陷；已用 633 行验证分页/过滤语义（页 7=33 行、页 8=空页、totalRows 稳定）。',
  },
  {
    id: 'A-BLK-02',
    severity: 'blocked',
    title: '#91 生产登录 401 复测按指令不执行（生产无合法会话，禁止猜密码/测生产）',
    endpoint: '生产工作台（未访问）',
    request: '—',
    expected: '—',
    actual: '本轮仅在本地固定实例 3103/3104 复测；生产 #91 结论留给持有合法会话的验证方',
    repro: '—',
    evidence: [],
    blockedReason: '指令约束（不要测生产、不要猜密码）；本地 dev-login 链路已全量验证通过。',
  },
  {
    id: 'A-BLK-03',
    severity: 'blocked',
    title: '语义投影修复/重建验证需运维动作（/api/ontology/kernel/projection/rebuild 不在对外契约内）',
    endpoint: 'GET /api/ontology/kernel/projection、POST /api/ontology/kernel/projection/rebuild',
    request: 'GET projection → {"facts":80}',
    expected: '重建后 partner 等已发布对象应出现在语义面',
    actual: '未触发重建（只读复测、且该接口为运维接口）；A-P2-01 的结论不能排除“投影待重建”这一原因',
    repro: 'curl -s http://127.0.0.1:3104/api/ontology/kernel/projection -H "authorization: Bearer $TOKEN"',
    evidence: ['raw/projection.txt'],
    blockedReason: '重建属写操作/运维动作，超出只读复测范围；需负责人批准后在可回滚前提下执行并复测 A-P2-01。',
  },
];

const supplemental = [
  {
    id: 'conc.logins.16',
    verdict: 'PASS',
    title: '16 路并发 dev-login 全部 303，串行比 1.0（#88 通过）',
    evidence: ['raw/concurrency-logins.json', 'concurrency.json'],
  },
  {
    id: 'conc.reads.16',
    verdict: 'PASS',
    title: '16 路并发混合读全部 200，0×5xx、0×409，p95 855ms',
    evidence: ['raw/concurrency-reads.json', 'concurrency.json'],
  },
  {
    id: 'cov.published.34',
    verdict: 'PASS',
    title: '按 active 定义扫描 34 个已发布类型：1 类有数据（partner 3 行）、31 类 404、2 类 422',
    evidence: ['published-coverage.json'],
  },
  {
    id: 'cov.divergence.partner',
    verdict: 'FAIL',
    title: 'A-P2-01：本体已发布面 partner=3 行，而语义投影 partner=0（且投影独有 18 对象）',
    evidence: ['bodies/onto.objects.partner.published.body.json', 'bodies/sem.objects.partner.p1.body.json'],
  },
  {
    id: 'cov.inventory.draft.633',
    verdict: 'PASS',
    title: '#85 数据扫描：库存草稿 totalRows=633，页 1/2/7/8 = 100/100/33/0 一致',
    evidence: ['bodies/onto.objects.inventory.draft.p1.body.json', 'bodies/onto.objects.inventory.draft.p8.body.json'],
  },
  {
    id: 'auth.config.backend',
    verdict: 'PASS',
    title: '#90 后端权威：3104 /api/auth/config 匿名 200 且不含 bootstrapEmail',
    evidence: ['raw/auth-config-3104.txt'],
  },
];

const blocked = findings.filter((f) => f.blocked || f.severity === 'blocked').length;
const executed = harness.length + authflow.checks.length + ratelimit.checks.length + supplemental.length;
const failed = harness.filter((r) => r.verdict !== 'PASS').length + supplemental.filter((r) => r.verdict !== 'PASS').length;
const passed = executed - failed;

const out = {
  agent: 'verify-api',
  scope: 'API/契约方向全功能复测（本地固定实例 3103/3104）',
  generatedAt: new Date().toISOString(),
  environment: {
    revision: '0fbdaf69f455e48c19239d37bf51dcc15db4dbef',
    ui: 'http://127.0.0.1:3103',
    api: 'http://127.0.0.1:3104',
    sessionAccount: preflight?.accountId,
    mode: 'account',
    notes: '生产 #91 未测；本地 dev-login/session 全链验证；写操作仅幂等 notifications/read-all 与只读探测',
  },
  summary: {
    total: executed,
    pass: passed,
    fail: failed,
    blocked,
    breakdown: {
      harness: { total: harness.length, pass: harness.filter((r) => r.verdict === 'PASS').length, fail: harness.filter((r) => r.verdict !== 'PASS').length, areas: byArea },
      authLifecycle: { total: authflow.checks.length, pass: authflow.pass, fail: authflow.fail },
      rateLimit: { total: ratelimit.checks.length, pass: ratelimit.pass, fail: ratelimit.fail },
      concurrency: { logins: concurrency.summary.logins, reads: concurrency.summary.reads },
      publishedCoverage: coverage.summary,
      supplemental,
    },
    harnessFailures: harness.filter((r) => r.verdict !== 'PASS').map((r) => ({ id: r.id, http: r.http, path: r.path, note: r.note, checks: r.checks })),
  },
  findings,
  artifacts: {
    harness: 'evidence-api/harness.mjs',
    cases: 'evidence-api/harness.mjs（147 个 case，命名即矩阵项）',
    results: 'evidence-api/results.json',
    bodies: 'evidence-api/bodies/（每 case 的 body/headers 原样落盘）',
    authflow: 'evidence-api/authflow.json',
    concurrency: 'evidence-api/concurrency.json',
    ratelimit: 'evidence-api/ratelimit.json',
    publishedCoverage: 'evidence-api/published-coverage.json',
    raw: 'evidence-api/raw/（dev-login/session/并发/限流/重复探测原文）',
  },
};

const TARGET = path.join(OUT, '..', 'agent-api.json');
fs.writeFileSync(TARGET, JSON.stringify(out, null, 2));
console.log('wrote', TARGET, 'total', executed, 'pass', passed, 'fail', failed, 'blocked', blocked, 'findings', findings.length);
