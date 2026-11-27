const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname);
const reportPath = path.join(root, 'report.md');
const coveragePath = path.join(root, 'coverage.json');
const findingsPath = path.join(root, 'findings.json');
const sectionPath = path.join(root, 'addendum-14-c8-field-mask', 'section-24.md');
const runtimeFull = 'd879b6d833431d2fe06b7ce746d95ed4093a7b88';
const runtimeShort = 'd879b6d8';
const now = '2026-11-26T10:02:00+08:00';

let report = fs.readFileSync(reportPath, 'utf8');
function mustReplace(text, from, to, label) {
  if (!text.includes(from)) throw new Error('missing ' + label);
  return text.replace(from, to);
}
report = mustReplace(report,
  '`4ac0bbc3` C8 过滤契约与 `d879b6d8` quality-gate 路径检查已提交但未部署）。运行态为 `2f7f9a3b` 构建。',
  '`4ac0bbc3` C8 过滤契约与 `d879b6d8` quality-gate 路径检查均已部署）。运行态/HEAD 均为 `d879b6d8` 构建。',
  'header deploy');
report = mustReplace(report,
  '`runningRevision=2f7f9a3b31c33a77626ad047e35c3436c0792902`，`currentRevision=d879b6d8`',
  '`runningRevision=' + runtimeFull + '`，`currentRevision=' + runtimeFull + '`',
  'header runtime');
report = report.replace(/^runningRevision 2f7f9a3b$/m, 'runningRevision ' + runtimeShort);
const c8Row = '| C8 服务字段掩码/对象拒绝/路径检查 | PARTIAL | §24：字段掩码 PASS（第二身份 hiddenFields，未批准 403，批准后 7 列省略 name）；对象级拒绝 PASS（真实/假对象同 403 同文案，catalog 403，无存在性泄露）；路径查询合法参数 → 403 整体拒绝 PASS；仅“部分授权逐节点校验”未构造，保持未验证；ACC-023 已由 d879b6d8 filterOracle 422 关闭；ACC-024 P3 |';
report = report.replace(/^\| C8 服务字段掩码\/对象拒绝\/路径检查 \|.*$/m, c8Row);
const acc037Row = '| ACC-037 C8 对象级/路径/存在性 | 字段掩码、对象级拒绝、路径整体拒绝、403/404 存在性语义均 PASS；仅部分授权逐节点校验未构造；ACC-023 已关闭、ACC-024 P3 | P2；C8 保持 PARTIAL（仅逐节点子项） |';
report = report.replace(/^\| ACC-037 C8 对象级\/路径\/存在性 \|.*$/m, acc037Row);
const acc023Row = '| ACC-023 数据服务过滤预言机 | **已关闭（PASS）**：d879b6d8 下非输出列 `property-poc-material-safety-stock` 过滤 → 422 `SERVICE_UNKNOWN_COLUMN`；批准后输出仍 7 列省略 name | 已由 4ac0bbc3 修复并部署；保留历史 raw asset 证据 |';
report = report.replace(/^\| ACC-023 数据服务过滤预言机 \|.*$/m, acc023Row);
const anchor = '- C8 字段掩码复签：`addendum-14-c8-field-mask/report.md`、`addendum-14-c8-field-mask/section-24.md`、`c8-field-mask/result.json`、`logs/c8-field-mask-independent-r2.log`、`logs/c8-field-mask-independent.log`、`logs/backend-service-catalog-2f7f9a3b.log`、`tools/probe-c8-field-mask.mjs`';
report = mustReplace(report, anchor,
  anchor + '\n- C8 ACC-023 关闭复核：`c8-field-mask/acc023-d879.log`、`c8-field-mask/result.json`（d879b6d8，非输出列 filter → 422 SERVICE_UNKNOWN_COLUMN）。',
  'section 9 c8 evidence');
const section = fs.readFileSync(sectionPath, 'utf8').trimEnd();
const start = report.indexOf('## 24.');
const end = report.indexOf('## 25.');
if (start < 0 || end < 0 || end <= start) throw new Error('missing section 24 boundaries');
report = report.slice(0, start) + section + '\n\n' + report.slice(end);
fs.writeFileSync(reportPath, report);

const coverage = JSON.parse(fs.readFileSync(coveragePath, 'utf8'));
const c8 = coverage.items.find(x => x.id === 'C8');
if (!c8) throw new Error('C8 coverage missing');
c8.status = 'PARTIAL';
c8.evidence = [
  '§24 d879b6d8 独立复跑 probe-c8-field-mask.mjs：未批准 consumer 403 CONSUMER_NOT_APPROVED；批准后 200/2 行/7 列省略 property-poc-material-name、code 可见；filterOracle 非输出列 property-poc-material-safety-stock → 422 SERVICE_UNKNOWN_COLUMN；cleanup revoke 200/member/role disabled；verdict=true',
  '§24 对象级拒绝独立复跑 probe-c8-object-denial.mjs：真实对象 src_0307… 与不存在对象均 403 FORBIDDEN 同文案“当前身份没有此操作的权限。”；catalog 403；sameDenial=true/noExistenceLeak=true；cleanup disabled',
  '§24 路径查询：合法参数 /paths?modelId=local-ontology&version=23.1&from=…&to=…&maxDepth=2 → 403 FORBIDDEN，已进入授权判定并整体拒绝；部分授权逐节点校验未构造（只读边界，无法新增部分节点可读路径）',
  '代码：selectVisibleServiceColumns/serviceContractColumns 先剔掩码列并限制过滤列为可见输出列；4ac0bbc3 已随 d879b6d8 部署；service-catalog.test.ts 8/8',
  'C8 整体仍 PARTIAL：仅剩部分授权路径逐节点校验未验证；ACC-023 已关闭；ACC-024 P3 保留'
];
coverage.commit = runtimeShort;
coverage.runtime = runtimeShort;
coverage.runtimeRevision = runtimeFull;
coverage.headRevision = runtimeFull;
coverage.updatedAt = now;
fs.writeFileSync(coveragePath, JSON.stringify(coverage, null, 2) + '\n');

const findings = JSON.parse(fs.readFileSync(findingsPath, 'utf8'));
const acc023 = findings.findings.find(x => x.id === 'ACC-023');
if (!acc023) throw new Error('ACC-023 missing');
acc023.title = '已关闭：数据服务过滤列未限制在输出契约内（filter oracle）';
acc023.status = 'PASS';
acc023.actual = 'd879b6d8 起，过滤列被限制为可见输出列；非输出列 property-poc-material-safety-stock 作为 filter → 422 SERVICE_UNKNOWN_COLUMN，不再返回可推断行归属的 200/0 行。历史 raw asset 服务上的 oracle 已随契约修复关闭。';
acc023.resolution = '4ac0bbc3 修复并随 d879b6d8 部署；独立探针 filterOracle 422、批准调用仍 7 列省略 name；cleanup 成功。';
acc023.resolvedAt = now;
acc023.evidence = (acc023.evidence || []).concat([
  'd879b6d8 独立复跑 tools/probe-c8-field-mask.mjs：filterOracle property-poc-material-safety-stock → 422 SERVICE_UNKNOWN_COLUMN；未批准 403；批准后 200/2 行/7 列省略 name；cleanup 成功；证据 c8-field-mask/result.json、c8-field-mask/acc023-d879.log'
]);
const acc037 = findings.findings.find(x => x.id === 'ACC-037');
if (!acc037) throw new Error('ACC-037 missing');
acc037.title = 'C8 字段掩码/对象拒绝/存在性不泄露/路径整体拒绝 PASS；仅部分授权逐节点校验未验证（C8 整体 PARTIAL）';
acc037.status = 'PARTIAL';
acc037.actual = '字段掩码、对象级拒绝、拒绝不泄露存在性、路径查询整体拒绝均已运行态 PASS；ACC-023 已由 d879b6d8 filterOracle 422 关闭；仅部分授权路径逐节点校验无法在只读且不改产品数据/共享配置的边界内构造，因此 C8 整体仍 PARTIAL。';
acc037.evidence = (acc037.evidence || []).filter(x => !x.includes('4ac0bbc3 过滤契约修复未部署')).concat([
  'd879b6d8 独立复跑：filterOracle 非输出列 → 422 SERVICE_UNKNOWN_COLUMN；未批准 403；批准后 7 列省略 name、2 行；cleanup 成功；ACC-023 关闭',
  '部分授权逐节点校验未构造：需要一条路径上部分节点可读、部分不可读的成员授权；本轮只读且不改产品数据/共享配置，无法新增该场景，保持未验证（非已证明缺陷）'
]);
findings.commit = runtimeShort;
findings.runtime = runtimeShort;
findings.runtimeRevision = runtimeFull;
findings.generatedAt = now;
fs.writeFileSync(findingsPath, JSON.stringify(findings, null, 2) + '\n');
console.log('synced C8/ACC-023 at', runtimeShort);
