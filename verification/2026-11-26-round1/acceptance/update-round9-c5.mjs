import fs from 'node:fs';
const dir='verification/2026-11-26-round1/acceptance';
const revision='b98df28f3cd89dde98a2a8668bcbd7fe2e35a625';
const now='2026-11-26T06:50:00+08:00';

let r=fs.readFileSync(`${dir}/report.md`,'utf8');
function line(prefix,next){const before=r;r=r.split('\n').map(x=>x.startsWith(prefix)?next:x).join('\n');if(r===before)throw new Error('missing prefix: '+prefix);}
line('- 分支 / 产品代码 HEAD：','- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `b98df28f3cd89dde98a2a8668bcbd7fe2e35a625`（C5 质量证据环境；HEAD 与运行态一致；其后无产品代码提交）。');
line('- 运行态：','- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=b98df28f3cd89dde98a2a8668bcbd7fe2e35a625`，`currentRevision=b98df28f3cd89dde98a2a8668bcbd7fe2e35a625`。');
line('**一句话结论：','**一句话结论：本轮审计修复、Round5 F3 补丁、C6 运算证据与 C5 质量规则证据均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现与版本感知、C5 质量规则字段定位均已独立复核；F3/C7、ACC-001、C6/ACC-007、C5/ACC-006 关闭为非阻断；A–G 仍有 23 项 PARTIAL、1 项 BLOCKED（D4），无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**');
line('| PASS |','| PASS | 28 |');
line('| PARTIAL |','| PARTIAL | 23 |');
line('| BLOCKED |','| BLOCKED | 1 |');
line('> `FAIL` 只用于','> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。Addendum 07（§17）完成 F3/C7 分页契约独立复签，F3/C7 转 PASS、ACC-001 关闭；Addendum 08（§18）完成 C6 运算可复现/版本感知独立复签，C6/ACC-007 转 PASS；Addendum 09（§19）完成 C5 质量规则/字段定位独立复签，C5/ACC-006 转 PASS；总体验收仍为不通过（仅 D4 BLOCKED）。');
line('- `通过` 要求','- `通过` 要求 A–G 所有 P0/P1 通过；当前 28 PASS / 23 PARTIAL / 1 BLOCKED（D4），D4 仍无法判定通过，不满足。');
line('- `有条件通过`','- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；当前无 blocking finding，但 D4 是未验证的 BLOCKED，不是外部 Billing 或已登记低风险 P2，故不满足。');
line('- `不通过` 的核心事实','- `不通过` 的核心事实：F3/C7/ACC-001、C6/ACC-007、C5/ACC-006 已分别由 §17/§18/§19 独立复签闭环；但 D4（AI 异常/超时/限流/密钥不回显/出网）仍为 BLOCKED，按“所有 P0/P1 通过”门槛不能判定通过。F2 单类型、G2 专用库、应用 partner 纵切均已单独复核。');
line('| C5 质量规则','| C5 质量规则/结果定位到字段 | PASS | §19 独立读回：dataset `d73f0ef9…` active、policy off、2 条规则（`/note` missing、`/amount` range）；sync run succeeded 3 行；latest check failed、issueCount 2，定位到 `row:2/columnIds:[\"/note\"]` 与 `row:3/columnIds:[\"/amount\"]`；结果不含原始值。环境边界：临时 localhost origin 已恢复，生产出网未验证（ACC-031 P3）。 |');
line('当前 **无 blocking findings**；下表保留','当前 **无 blocking findings**；下表保留本轮已收窄/关闭的三项，便于追溯，均不阻断。');
const acc003=r.split('\n').find(x=>x.startsWith('| ACC-003 '));
if(!acc003)throw new Error('missing ACC-003 row');
r=r.replace(acc003,acc003+'\n| ACC-006 C5 | C5 | P2（PASS，非阻断） | §19 独立读回：规则可配置，issue 定位到行号+字段；检查结果不回显原始值；原治理覆盖度 pending 不再作为 C5 阻断 |');
line('> 当前 **无 blocking findings**','> 当前 **无 blocking findings**。仅 D4 一项仍为 BLOCKED（未验证，不等于代码失败），使总体验收不能判“通过”；ACC-002 仍 PARTIAL/非阻断（D1/D2/F4 残余 authoring/补偿/AI 版本一致性）；ACC-003 仍 PARTIAL/非阻断（单类型 F2）；C5 已由 §19 转 PASS，ACC-006 关闭；C6 已由 §18 转 PASS。');
line('| ACC-006 C5 |','| ACC-031 C5 环境边界 | C5 HTTP source 临时 127.0.0.1:3137 origin，已恢复；不写成生产出网能力 | 生产网络策略/跨网 source 另行验证；C5 功能 PASS 不受影响 |');
line('- **A–G 全链路验收：不通过。**','- **A–G 全链路验收：不通过。** **28 PASS / 23 PARTIAL / 1 BLOCKED（D4）/ 0 FAIL**；无 blocking finding；F3/C7、ACC-001、C6/ACC-007、C5/ACC-006 已分别于 §17/§18/§19 独立复签 PASS。仅 D4 仍为 BLOCKED，故不满足“所有 P0/P1 通过”。D1/D2/F4 仍 PARTIAL（应用 authoring、补偿、AI 版本一致性未覆盖）；F5 缺 data-service 消费者与旧版本过渡演练；C8 的第二身份运行态掩码仍缺。');
line('- **是否满足“有条件通过”：否。**','- **是否满足“有条件通过”：否。** 当前没有 external Billing 之外的“已登记低风险 P2”作为唯一残留；D4 是未验证的 BLOCKED，不能按低风险 P2 处理。');
line('- **建议：**','- **建议：** 不要把本轮修复的 PASS 写成“全链路验收通过”；合并前至少补 D4 的异常路径/密钥/出网环境，并把 C8 第二身份掩码、F5 旧版本消费者过渡、G7 issue→fix 映射列为后续门槛。F3/C7/ACC-001、C6/ACC-007、C5/ACC-006 已关闭，可作为 PR #76 的更新依据。');
const c5evidence='- C5 质量独立复签：`addendum-09-c5-quality/report.md`、`addendum-09-c5-quality/section-19.md`、`c5-quality/result.json`、`c5-quality/verify-c5-independent.mjs`、`c5-quality/independent.json`、`c5-quality/config-boundary.json`、`tools/probe-c5-quality.mjs`';
const marker='\n## 10.';
if(!r.includes(marker))throw new Error('missing §10 marker');
r=r.replace(marker,'\n'+c5evidence+'\n'+marker);
r=r.trimEnd()+'\n\n'+fs.readFileSync(`${dir}/addendum-09-c5-quality/section-19.md`,'utf8').trim()+'\n';
fs.writeFileSync(`${dir}/report.md`,r);

const c=JSON.parse(fs.readFileSync(`${dir}/coverage.json`,'utf8'));
const c5=c.items.find(x=>x.id==='C5');
c5.status='PASS';
c5.evidence=[
 '§19 独立读回：GET /data-api/integration/datasets/d73f0ef9… → active，qualityPolicy off，2 rules（missing /note、range /amount）；fields 3。',
 'GET /integration/runs/4b5f4774… → succeeded rowCount 3；GET /integration/datasets/d73f0ef9…/quality-checks → failed rowCount 3 issueCount 2，ruleVersion a1eae6a6…，scope all-committed-rows。',
 'issues: row2 columnIds ["/note"] message 必填列为空；row3 columnIds ["/amount"] message 值超出允许的数字范围；结果不含原始值 2026-01-01。',
 '环境边界：临时 127.0.0.1:3137 origin 已恢复，backend-config.json 无 dataNetwork/3137；生产出网未验证（ACC-031 P3）。'
];
c.summary={total:53,pass:28,partial:23,blocked:1,fail:0};
c.commit=revision;c.headRevision=revision;c.runtimeRevision=revision;
c.generatedAt=now;c.updatedAt=now;
c.note='C5 已于 §19 独立复签 PASS；仅 D4 BLOCKED。';
fs.writeFileSync(`${dir}/coverage.json`,JSON.stringify(c,null,2)+'\n');

const f=JSON.parse(fs.readFileSync(`${dir}/findings.json`,'utf8'));
const a6=f.findings.find(x=>x.id==='ACC-006');
a6.title='C5 质量规则/字段定位已独立复核（原治理覆盖度 pending 不再是阻断）';
a6.severity='P2';
a6.status='PASS';
a6.blocking=false;
a6.evidence=[
 'acceptance/c5-quality/independent.json：只读读回 dataset active/policy off/2 rules；latest check failed、issueCount 2，row2/columnIds ["/note"]、row3/columnIds ["/amount"]；无原始值。',
 'acceptance/c5-quality/result.json：lead 探针 verdict true；source/dataset/run/quality-check 链路与 checks 一致。',
 'c5-quality/config-boundary.json：临时 localhost origin 已恢复，生产网络策略未验证。'
];
a6.expected='质量规则可配置并产出可按字段定位的结果。';
a6.actual='已满足：两条规则持久化，质量检查 failed，issue 定位到行号+字段路径，结果不回显原始值。';
a6.repro='只读 GET /integration/datasets/d73f0ef9…、/integration/runs/4b5f4774…、/integration/datasets/d73f0ef9…/quality-checks。';
a6.resolution='§19 独立复签 PASS；关闭。生产出网边界另记 ACC-031。';
a6.blocking_reason='无；C5 功能 PASS。';
if(!f.findings.some(x=>x.id==='ACC-031')){
 f.findings.push({
  id:'ACC-031',title:'C5 证据依赖临时 localhost origin（生产网络策略未验证）',severity:'P3',blocking:false,status:'PARTIAL',
  evidence:['probe-c5-quality.mjs 使用 http://127.0.0.1:3137 本地 source；lead 临时加入 dataNetwork.allowedOrigins 后已恢复。','c5-quality/config-boundary.json：backend-config.json 无 dataNetwork 键、不含 3137；3103/3104 healthy。'],
  expected:'C5 质量功能独立于生产出网策略；生产 source 白名单/跨网能力另行验收。',
  actual:'功能 PASS；临时 localhost origin 已恢复，生产网络策略未验证。',
  repro:'检查 backend-config.json 的 dataNetwork/3137；当前不存在。',
  suspected_files:['backend/src/data','backend/src/app.ts'],
  blocking_reason:'环境边界，非阻断；不得写成生产出网能力。'
 });
}
f.generatedAt=now;f.commit=revision;f.runtimeRevision=revision;
fs.writeFileSync(`${dir}/findings.json`,JSON.stringify(f,null,2)+'\n');
console.log('updated');