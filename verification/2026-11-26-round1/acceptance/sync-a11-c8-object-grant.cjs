const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname);
const reportPath = path.join(root, 'report.md');
const coveragePath = path.join(root, 'coverage.json');
const findingsPath = path.join(root, 'findings.json');
const sectionPath = path.join(root, 'addendum-21-object-grant', 'section-32.md');
const now = new Date().toISOString();

let report = fs.readFileSync(reportPath, 'utf8');
const lines = report.split('\n');

function replaceLine(prefix, next) {
  const index = lines.findIndex(line => line.startsWith(prefix));
  if (index < 0) throw new Error('line not found: ' + prefix);
  lines[index] = next;
}

replaceLine('- 分支 / 产品代码 HEAD：', '- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `248eba04`（test-only；对象 grant 产品实现 `6396a0ed`；B6 证据 `27fbe189`）。运行态进程启动于 12:00:38，加载工作树对象 grant 代码；`runningRevision=5a85872f` 标签未更新（ACC-044 P3）。验收期间只写 acceptance/，未改产品代码。');
replaceLine('- 运行态：', '- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=5a85872f`，`currentRevision=248eba04`（test-only）。对象 grant 独立探针 2026-11-26T04:11Z 实测通过；B6 证据的 v25→v30 结果保留为历史。');
replaceLine('| PASS | 44 |', '| PASS | 45 |');
replaceLine('| PARTIAL | 9 |', '| PARTIAL | 8 |');
replaceLine('> `FAIL` 只用于', '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。A1/F1 于 §25、G7 于 §27、G6 于 §28、C1/C2/C3/C10/F6 于 §30、B6 于 §31、A11 于 §32 升 PASS；C8 整体与 F5 仍 PARTIAL；当前 45 PASS / 8 PARTIAL / 0 BLOCKED。');
replaceLine('- `通过` 要求', '- `通过` 要求 A–G 所有 P0/P1 通过；当前 45 PASS / 8 PARTIAL / 0 BLOCKED，A9/C8/D1/D2/D3/D4/F4/F5 等 8 项 PARTIAL 均未达到“通过”，不满足。');
replaceLine('- `有条件通过` 仅允许', '- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；当前无 blocking finding，但 C8/D4/D1/D2/F4/F5 等核心项仍为 PARTIAL，不能按“低风险 P2”处理，故不满足。');
replaceLine('- `不通过` 的核心事实：', '- `不通过` 的核心事实：A3/A8/A10/B2/C4/E4、C 组 C1/C2/C3/C10/F6、G6/G7、A1/F1、A11 已升 PASS；B6 于 §31 升 PASS；但 F5 旧消费方版本过渡、C8 路径逐节点部分授权、D4 生产出网/真实 provider 等仍未通过，按“所有 P0/P1 通过”门槛不能判定通过。');
replaceLine('- **A–G 全链路验收：不通过。**', '- **A–G 全链路验收：不通过。** **45 PASS / 8 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；A3/A8/A10/B2/C4/E4、C8 字段掩码/对象拒绝/对象 grant 子项、A1/F1、G7、G6、C1/C2/C3/C4/C10/F6、B6、A11 均已独立复签 PASS；F3/C7、C6、C5、D4a 已分别独立复签；剩余 PARTIAL 为 A9/C8/D1/D2/D3/D4/F4/F5；总体验收仍不通过。');
replaceLine('- **是否满足“有条件通过”：否。**', '- **是否满足“有条件通过”：否。** 当前无 blocking finding，但 F5、C8、D4 等核心项仍为 PARTIAL，不是“仅外部 Billing/已登记低风险 P2”的唯一残留，不能按低风险 P2 处理。');
replaceLine('- **建议：**', '- **建议：** 不要把 D4a 本地 PASS 写成 D4 生产就绪；下轮优先补 F5 旧消费方版本过渡、C8 shared object grant 路径逐节点、D4 生产出网/真实 provider；A11 与 C 组、B6、A1/A3/A8/A10/B2/C4/E4/G6/G7 已关闭，可作为 PR #76 更新依据。');
replaceLine('| A11 字段级掩码/对象级授权 |', '| A11 字段级掩码/对象级授权 | PASS | §32：字段掩码直调 API PASS；对象级 grant 独立运行态 A 200 / B 403 / 不存在对象 403 同文案（sameDenial=true），role 仅 `ontology:read + object:<A>:read`；`platform-authority.ts` 对象分支不回退 centre，hiddenFields/scope 仍校验；单测 15/15、platform-service 10/10、typecheck 0、gate 27/27 |');
replaceLine('| C8 服务字段掩码/对象拒绝/路径检查 |', '| C8 服务字段掩码/对象拒绝/路径检查 | PARTIAL | §24：字段掩码/对象拒绝/存在性 PASS；§32：对象 grant allow/deny PASS；真实 Neo4j 路径测试 4/4（隐藏中间节点路径为空），但合成图 + 测试 authorizer、运行态 `relationCount=0`，shared object grant 路径逐节点未构造；`paths` 预检未传 `resourceId`（ACC-043 P2）；C8 仅此子项 PARTIAL |');

const oneLineIndex = lines.findIndex(line => line.startsWith('**一句话结论：'));
if (oneLineIndex >= 0) {
  lines[oneLineIndex] = lines[oneLineIndex].replace('、C8 字段掩码/对象拒绝子项', '、A11 对象级授权、C8 字段掩码/对象拒绝子项');
}

const evidenceIndex = lines.findIndex(line => line.startsWith('## 10. Addendum'));
if (evidenceIndex < 0) throw new Error('evidence anchor not found');
lines.splice(evidenceIndex, 0, '- 对象级授权复核：`addendum-21-object-grant/report.md`、`addendum-21-object-grant/section-32.md`、`c8-object-grant/result-independent.json`、`c8-object-grant/independent.log`、`c8-object-grant/path-neo4j-independent.log`、`tools/probe-c8-object-grant.mjs`；§32');

report = lines.join('\n');
const section = fs.readFileSync(sectionPath, 'utf8');
if (!report.includes('## 32. Addendum')) {
  report = report.replace(/\s*$/, '\n\n' + section.replace(/\s*$/, '') + '\n');
}
fs.writeFileSync(reportPath, report);

const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
const a11 = coverage.items.find(x => x.id === 'A11');
const c8 = coverage.items.find(x => x.id === 'C8');
if (!a11 || !c8) throw new Error('coverage items missing');
a11.status = 'PASS';
a11.evidence = [
  '§32 独立运行态 probe-c8-object-grant.mjs（result-independent.json，2026-11-26T04:11Z）：临时身份仅 ontology:read + object:<A>:read；A 200 且有 values；B 403 FORBIDDEN；不存在对象 403 同 code 同文案，sameDenial=true；cleanup member/role disabled。直调 /semantic-data-api/objects/A，绕过 UI。',
  '代码：backend/src/shared/domain.ts objectResourceId/hasObjectGrant 允许 object:<id> grant（未登记 resource 也可发布）；platform-authority.ts 对 object:read/write 先走对象级 grant，命中后不回退 centre，hiddenFields/scope 仍校验；platform-service.ts object() 把 objectId 作为 resourceId 传入预授权。',
  '字段掩码（§24）仍 PASS：第二身份 data read + hiddenFields=[property-poc-material-name] 直调数据服务 → 200/2 行/7 列省略 name，未批准 403，非输出列过滤 422。',
  '测试：shared-domain.test.ts + ontology-kernel-platform-authority.test.ts 15/15；ontology-kernel-platform-service.test.ts 10/10（含 object-scoped grant allow/deny）；backend typecheck 0；quality gate 27/27。',
  'A11 从 PARTIAL 升 PASS；对象 B/不存在对象 403 同文案，不泄露存在性。'
];
c8.evidence = [
  '§24 独立复跑 probe-c8-field-mask.mjs @d879b6d8：未批准 consumer 403 CONSUMER_NOT_APPROVED；批准后 200/2 行/7 列省略 property-poc-material-name、code 可见；filterOracle 非输出列 422 SERVICE_UNKNOWN_COLUMN；cleanup 成功；ACC-023 关闭。',
  '§24 对象级拒绝独立复跑：真实对象与不存在对象均 403 FORBIDDEN 同文案；catalog 403；sameDenial=true/noExistenceLeak=true。',
  '§32 对象 grant：A 200、B 403、不存在对象 403 同文案（sameDenial=true）；role 仅 ontology:read + object:<A>:read。',
  '§32 真实 Neo4j 路径测试 ontology-kernel-paths-neo4j.test.ts 独立重跑 4/4：正常链返回；隐藏中间节点后路径为空；深度限制不破坏图。日志 c8-object-grant/path-neo4j-independent.log。',
  'C8 仅剩一个子项 PARTIAL：运行态 relationCount=0，无法构造 shared object grant + 部分节点可读的关系路径；Neo4j 测试使用合成图 + 测试 authorizer，未走 shared evaluateAccess；且 platform-service.ts:110-111 的 paths 预检 readAccess 未传 resourceId（ACC-043 P2）。'
];
coverage.summary = {total: 53, pass: 45, partial: 8, blocked: 0, fail: 0};
coverage.commit = '248eba04c52a6c101aa133dbc2683683362696b2';
coverage.headRevision = '248eba04c52a6c101aa133dbc2683683362696b2';
coverage.runtimeRevision = '5a85872fadc90a91d470589c0fdfa1e92c24bd62';
coverage.productCommit = '6396a0edadb30eccdce61bbca55d6e8726b322d7';
coverage.generatedAt = now;
fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n');

const findings = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
const acc009 = findings.findings.find(x => x.id === 'ACC-009');
const acc037 = findings.findings.find(x => x.id === 'ACC-037');
if (!acc009 || !acc037) throw new Error('findings missing');
acc009.title = 'A11 对象级授权已闭环：object:<id> grant 直调 API 允许 A、拒绝 B/不存在对象';
acc009.status = 'PASS';
acc009.blocking = false;
acc009.evidence = [
  '§32 独立运行态 c8-object-grant/result-independent.json（2026-11-26T04:11Z）：role 仅 ontology:read + object:<A>:read；A 200 有 values；B 403 FORBIDDEN；不存在对象 403 同 code/同文案；sameDenial=true；cleanup member/role disabled。',
  '代码：backend/src/shared/domain.ts objectResourceId/hasObjectGrant；platform-authority.ts 对象分支先走 grant、不回退 centre，hiddenFields/scope 仍校验；platform-service.ts:139 object() 传 resourceId=id。',
  '测试：shared-domain + platform-authority 15/15；platform-service 10/10；backend typecheck 0；quality gate 27/27。',
  '字段掩码（§24）继续 PASS：7 列省略 name、未批准 403、非输出列 422。'
];
acc009.actual = 'A11 PASS：字段掩码直调 API 仍按 hiddenFields 生效；对象级 grant 让 A 返回 200，B/不存在对象同 403 且不可区分；不再依赖 centre 全量权限。';
acc009.repro = 'tools/probe-c8-object-grant.mjs：创建临时 role（ontology:read + object:<A>:read）和 disabled-after-cleanup member，直调 /semantic-data-api/objects/A、/B、/missing；A 200，B/fake 403 同文案。';
acc009.resolution = 'commit 6396a0ed 实现 object:<id> grant；platform-authority 对象分支 + platform-service object() 传 resourceId；对象级 allow/deny 运行态与单测均通过。A11 关闭。';
acc009.blocking_reason = '';
acc009.suspected_files = ['backend/src/shared/domain.ts', 'backend/src/ontology-kernel/platform-authority.ts', 'backend/src/ontology-kernel/platform-service.ts'];
acc037.title = 'C8 字段掩码/对象拒绝/存在性/路径实现 PASS；仅 shared object grant 的运行态路径逐节点未构造（C8 PARTIAL）';
acc037.status = 'PARTIAL';
acc037.blocking = false;
acc037.evidence = [
  '§24 字段掩码：未批准 403；批准后 7 列省略 name、code 可见、2 行；非输出列 422；ACC-023 已关闭。',
  '§24 对象拒绝：真实/不存在对象 403 同文案；catalog 403；sameDenial/noExistenceLeak=true。',
  '§32 对象 grant：A 200、B/fake 403 同文案；role 仅 ontology:read + object:<A>:read。',
  '§32 真实 Neo4j 路径测试独立重跑 4/4：隐藏中间节点路径为空；日志 c8-object-grant/path-neo4j-independent.log。',
  '未验证：运行态 relationCount=0，无法构造 shared object grant + 部分节点可读路径；Neo4j 测试使用合成图 + 测试 authorizer；paths 预检未传 resourceId（ACC-043 P2）。'
];
acc037.actual = 'C8 仅剩运行态 shared object grant 路径逐节点未构造：字段掩码、对象拒绝、存在性、对象 grant 直读、真实 Neo4j 路径实现均已 PASS；本机无关系数据，且 paths 预检仍要求 centre read，无法按 shared grant 构造部分授权路径。';
acc037.blocking_reason = 'C8 仅一个子项未构造，无已证明越权，不阻断本轮；C8 保持 PARTIAL。';
acc037.suspected_files = ['backend/src/data/service.ts', 'backend/src/data/repository.ts', 'backend/src/ontology-kernel/platform-service.ts', 'backend/src/ontology-kernel/platform-authority.ts'];

findings.findings.push({
  id: 'ACC-043',
  title: 'C8 路径预检未传 objectId：shared object grant 身份在逐节点校验前被 centre read 要求拒绝',
  severity: 'P2',
  status: 'PARTIAL',
  blocking: false,
  evidence: [
    'backend/src/ontology-kernel/platform-service.ts:110-111：paths 先 this.readAccess(lease)，authorizer 收到 object:read 但无 resourceId；platform-authority.ts 对象分支要求 request.resourceId 才走 object grant，否则回落 requirements [ontology,read]/[data,read]。',
    '§32 运行态对象 grant probe 的 relationCount=0，无法构造关系路径；role 仅 ontology:read + object:<A>:read，缺少 centre data:read，因此 paths 预检不会进入逐节点。'
  ],
  expected: '对象级 grant 可用于对象读取，并在路径查询中按节点授权/剪枝；或明确 paths 仅允许 centre read 身份。',
  actual: '对象 GET 已按 object grant allow/deny；paths 预检未传 resourceId，object-only grant 身份无法进入逐节点授权，shared object grant 路径场景未验证。',
  repro: '创建仅 ontology:read + object:<A>:read 的成员；直调 GET /semantic-data-api/objects/A → 200；尝试 GET /semantic-data-api/paths?...from=A&to=B → 预检 403（identity 无 centre data:read）。',
  suspected_files: ['backend/src/ontology-kernel/platform-service.ts', 'backend/src/ontology-kernel/platform-authority.ts'],
  blocking_reason: 'P2：不影响对象 GET 的 allow/deny，但使 C8 的 shared grant 路径逐节点场景无法构造；C8 保持 PARTIAL。'
});
findings.findings.push({
  id: 'ACC-044',
  title: '运行态 revision 标签漂移：进程加载工作树对象 grant 代码，但 runningRevision 仍为父提交 5a85872f',
  severity: 'P3',
  status: 'PARTIAL',
  blocking: false,
  evidence: [
    'npm run dev:status：currentRevision 6396a0ed（随后 248eba04 test-only），runningRevision 5a85872f。',
    '后端进程 88476 启动时间 2026-11-26 12:00:38，早于 6396a0ed commit 12:06:14；后端由 tsx src/main.ts 直接运行工作树源码。',
    '12:11 独立探针实测对象 grant A 200/B 403，证明进程加载了同一份工作树代码，而非 5a85872f 旧语义。'
  ],
  expected: '运行态 revision 标签与进程实际加载代码一致，便于审计复现。',
  actual: '标签未更新；行为已由独立探针证明为对象 grant 代码，但无法仅凭 runningRevision 复现。',
  repro: 'npm run dev:status --silent；比较进程 StartTime 与 6396a0ed commit 时间；运行 probe-c8-object-grant。',
  suspected_files: ['scripts/development.mjs'],
  blocking_reason: 'P3 证据标签问题，不影响已实测行为；不阻断。'
});
findings.findings.push({
  id: 'ACC-045',
  title: 'lead 的 c8-object-grant/result.json 中文 double-encoded mojibake；独立重跑已生成干净证据',
  severity: 'P3',
  status: 'PASS',
  blocking: false,
  evidence: [
    'result-lead.json 中 403 message 为乱码（如“褰撳墠韬唤…”），但 code/status 正确。',
    '独立重跑 result-independent.json 为正确 UTF-8，message 为“当前身份没有此操作的权限。”；sameDenial=true。'
  ],
  expected: '验收证据中的中文可读，且同一语义的 code/message 可比对。',
  actual: 'lead 原始文件乱码；独立重跑已修正，结论不受影响。',
  repro: '对比 c8-object-grant/result-lead.json 与 result-independent.json。',
  suspected_files: [],
  blocking_reason: 'P3 证据格式问题，已由独立重跑修正。'
});
findings.generatedAt = now;
if (typeof findings.count === 'number') findings.count = findings.findings.length;
fs.writeFileSync(findingsPath, JSON.stringify(findings, null, 2) + '\n');
console.log(JSON.stringify({reportLines: fs.readFileSync(reportPath, 'utf8').split('\n').length, coverage: coverage.summary, findings: findings.findings.length, blocking: findings.findings.filter(x => x.blocking).map(x => x.id)}, null, 2));
