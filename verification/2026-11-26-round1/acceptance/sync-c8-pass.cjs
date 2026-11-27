const fs = require('fs');
const path = require('path');
const root = __dirname;
const reportPath = path.join(root, 'report.md');
let lines = fs.readFileSync(reportPath, 'utf8').split(/\r?\n/);
const head = '98f4d48f4077cadfee7ca5ccb331e2571de0addd';

function replaceLine(prefix, next) {
  const i = lines.findIndex(line => line.startsWith(prefix));
  if (i < 0) throw new Error('missing line: ' + prefix);
  lines[i] = next;
}
function replaceLineContains(needle, next) {
  const i = lines.findIndex(line => line.includes(needle));
  if (i < 0) throw new Error('missing needle: ' + needle);
  lines[i] = next;
}

replaceLine('- 分支 / 产品代码 HEAD：', '- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `' + head + '`（C8 路径授权修复 `98f4d48f`）。运行态与 HEAD 一致；验收期间只写 acceptance/，未改产品代码。');
replaceLine('- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；', '- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=currentRevision=' + head + '`。对象 grant 独立探针与真实 Neo4j 路径测试均通过；B6 证据的 v25→v30 结果保留为历史。');

replaceLineContains('**一句话结论：', '**一句话结论：本轮审计修复与 Round5/6/7 补丁均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现、C5 质量规则字段定位、D4a AI 故障策略、A3 重复发布幂等、A8 版本对比、A10 影响分析、B2 发布审计、C4 运行记录、E4 个人运行时、A11 对象级授权、C8 字段掩码/对象拒绝/路径逐节点授权、A1 草稿持久化、F1 建模发布链路、G7 issue 状态映射、G6 仓库卫生、C 组 PG 成功链、B6 dsh 回滚均已独立复核；A3 于 §23、A10/B2/C4/E4 于 §22、C8 于 §33、A1/F1 于 §25、G7 于 §27、G6 于 §28、C1/C2/C3/C10/F6 于 §30、B6 于 §31、A11 于 §32 转 PASS。当前 A–G 为 46 PASS / 7 PARTIAL / 0 BLOCKED / 0 FAIL，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**');

replaceLine('| PASS |', '| PASS | 46 |');
replaceLine('| PARTIAL |', '| PARTIAL | 7 |');

replaceLineContains('> `FAIL` 只用于发现明确的代码/行为错误', '> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。A1/F1 于 §25、G7 于 §27、G6 于 §28、C1/C2/C3/C10/F6 于 §30、B6 于 §31、A11 于 §32、C8 于 §33 升 PASS；F5 仍 PARTIAL；当前 46 PASS / 7 PARTIAL / 0 BLOCKED。');
replaceLineContains('- `通过` 要求 A–G 所有 P0/P1 通过；', '- `通过` 要求 A–G 所有 P0/P1 通过；当前 46 PASS / 7 PARTIAL / 0 BLOCKED，A9/D1/D2/D3/D4/F4/F5 等 7 项 PARTIAL 均未达到“通过”，不满足。');

replaceLine('| C8 服务字段掩码/对象拒绝/路径检查 |', '| C8 服务字段掩码/对象拒绝/路径检查 | PASS | §24 字段掩码（未批准 403、7 列省略 name、非输出列 422）；§24/§32 对象级拒绝（真实/不存在对象同 403 同文案，sameDenial=true）；§33 真实 Neo4j + shared `platformAuthorizer` 路径测试 5/5（p1 有 grant、p2/p3 无 → path 空；补 p2/p3 grant → 1 条；relation 端点缺 grant → 403）；`paths` 预检传 `resourceId=object:<from>`；26/26 单测 + typecheck 0。C8 升 PASS，ACC-037/ACC-043 关闭。 |');

replaceLineContains('- **A–G 全链路验收：不通过。** **45 PASS / 8 PARTIAL', '- **A–G 全链路验收：不通过。** **46 PASS / 7 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；A3/A8/A10/B2/C4/E4、C8（§33）、A1/F1、G7、G6、C1/C2/C3/C4/C10/F6、B6、A11 均已独立复签 PASS；F3/C7、C6、C5、D4a 已分别独立复签；剩余 PARTIAL 为 A9/D1/D2/D3/D4/F4/F5；总体验收仍不通过。');

replaceLineContains('C8 仍为 PARTIAL 的唯一原因', '> 历史说明：上表与本节是 03:10 时点判定。后续 §24 已确认对象级拒绝、路径查询整体拒绝、存在性不泄露均 PASS；**ACC-023 已由 `4ac0bbc3`/`d879b6d8` 的 filterOracle 422 关闭**。C8 在 03:10 时点仍为 PARTIAL 的唯一原因是“部分授权路径逐节点校验”未构造（§33 已由真实图 + shared authorizer 5/5 关闭并升 PASS）。');

const evidenceIndex = lines.findIndex(line => line.startsWith('- 对象级授权复核：'));
if (evidenceIndex < 0) throw new Error('missing evidence index');
lines.splice(evidenceIndex + 1, 0, '- C8 路径逐节点复核：`addendum-22-c8-object-grant/report.md`、`addendum-22-c8-object-grant/section-33.md`、`c8-object-grant/path-shared-grant-independent.log`、`tools/probe-c8-object-grant.mjs`；§33。');

lines.push('');
lines.push(fs.readFileSync(path.join(root, 'addendum-22-c8-object-grant', 'section-33.md'), 'utf8').trim());
fs.writeFileSync(reportPath, lines.join('\n') + '\n');

const coveragePath = path.join(root, 'coverage.json');
const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
const c8 = coverage.items.find(item => item.id === 'C8');
if (!c8) throw new Error('missing C8 coverage');
c8.status = 'PASS';
c8.evidence = [
  '§24 独立复跑 probe-c8-field-mask.mjs：未批准 403 CONSUMER_NOT_APPROVED；批准后 200/2 行/7 列省略 property-poc-material-name、code 可见；filterOracle 非输出列 422 SERVICE_UNKNOWN_COLUMN；ACC-023 关闭。',
  '§24/§32 对象级拒绝：真实对象与不存在对象均 403 FORBIDDEN 同文案；catalog 403；sameDenial=true/noExistenceLeak=true；对象 grant A 200、B/不存在对象 403 同文案。',
  '§33 真实 Neo4j + shared platformAuthorizer 路径测试独立重跑 5/5：p1 有 object grant、p2/p3 无 → path 空；补 p2/p3 grant → path 1 条；relation 端点缺 p2 grant → 403 FORBIDDEN；无存在性泄露。日志 c8-object-grant/path-shared-grant-independent.log。',
  '代码：platform-service.ts paths 预检传 resourceId=object:<from>；platform-authority.ts 任意 object grant 时 relation:read 放行到 participant 检查，readRelation 逐 participant object:read；shared/domain.ts hasAnyObjectGrant 仅用于 relation 端点预检。',
  '测试：shared-domain + platform-authority + platform-service 26/26 pass；backend typecheck 0；C8 于 §33 升 PASS，ACC-037/ACC-043 关闭。'
];
coverage.summary = { total: 53, pass: 46, partial: 7, blocked: 0, fail: 0 };
coverage.commit = head;
coverage.headRevision = head;
coverage.runtimeRevision = head;
coverage.generatedAt = new Date().toISOString();
coverage.updatedAt = coverage.generatedAt;
if (coverage.runtime) coverage.runtime.revision = head;
fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n');

const findingsPath = path.join(root, 'findings.json');
const findings = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
const acc037 = findings.findings.find(item => item.id === 'ACC-037');
if (!acc037) throw new Error('missing ACC-037');
acc037.title = 'C8 已闭环：字段掩码/对象拒绝/存在性/路径逐节点授权均通过';
acc037.status = 'PASS';
acc037.blocking = false;
acc037.blocking_reason = '';
acc037.resolution = '§33 真实 Neo4j + shared platformAuthorizer 路径测试 5/5，paths 预检传 from object resourceId，relation 端点逐 participant object:read；C8 升 PASS。';
if (!acc037.evidence.includes('§33 真实 Neo4j + shared platformAuthorizer 路径测试独立重跑 5/5')) acc037.evidence.push('§33 真实 Neo4j + shared platformAuthorizer 路径测试独立重跑 5/5：p1 有 grant、p2/p3 无 → path 空；补 p2/p3 grant → 1 条；relation 端点缺 p2 grant → 403；无存在性泄露。');

const acc043 = findings.findings.find(item => item.id === 'ACC-043');
if (!acc043) throw new Error('missing ACC-043');
acc043.title = 'C8 paths 预检已传 from object resourceId，对象级 grant 可进入逐节点授权（已关闭）';
acc043.status = 'PASS';
acc043.blocking = false;
acc043.blocking_reason = '';
acc043.resolution = 'commit 98f4d48f 将 paths 预检 resourceId 设为 object:<from>；真实图 + shared authorizer 5/5 证明 object-only grant 可进入路径遍历，且无 participant 授权时整条 403。';

const acc044 = findings.findings.find(item => item.id === 'ACC-044');
if (acc044) {
  acc044.status = 'PASS';
  acc044.title = '运行态 revision 标签已与产品 HEAD 对齐（98f4d48f）';
  acc044.blocking_reason = '';
  acc044.resolution = '3103/3104 已重启到 98f4d48f，currentRevision=runningRevision=98f4d48f；原标签漂移仅历史。';
}
findings.commit = head;
findings.runtimeRevision = head;
findings.generatedAt = new Date().toISOString();
fs.writeFileSync(findingsPath, JSON.stringify(findings, null, 2) + '\n');

console.log('synced', { reportLines: lines.length, summary: coverage.summary, findings: findings.findings.length, blocking: findings.blocking });
