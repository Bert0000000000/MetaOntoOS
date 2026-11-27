import fs from 'node:fs';
const dir='verification/2026-11-26-round1/acceptance';
const head='7d2ab123fee2f627a7e18f184be2a06819eea6f5';
const runtime='162509dfb2d1e4329f1cab9b72480040b9959fb9';
const now='2026-11-26T07:15:00+08:00';
let r=fs.readFileSync(`${dir}/report.md`,'utf8');
function line(prefix,next){const b=r;r=r.split('\n').map(x=>x.startsWith(prefix)?next:x).join('\n');if(r===b)throw new Error('missing '+prefix);}
line('- 分支 / 产品代码 HEAD：','- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `7d2ab123fee2f627a7e18f184be2a06819eea6f5`（提交仅 D4 验收证据，无产品代码差异）。');
line('- 运行态：','- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=162509dfb2d1e4329f1cab9b72480040b9959fb9`，`currentRevision=7d2ab123fee2f627a7e18f184be2a06819eea6f5`（HEAD 为证据提交，运行态为 D4 验证构建）。');
line('**一句话结论：','**一句话结论：本轮审计修复、Round5 F3 补丁、C6 运算证据、C5 质量规则证据与 D4 本地故障验证均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现与版本感知、C5 质量规则字段定位、D4a AI 故障/超时/限流/密钥/目的地策略均已独立复核；F3/C7、ACC-001、C6/ACC-007、C5/ACC-006 关闭为非阻断；D4a 本地 PASS，但 D4 生产出网/真实外部 provider 未验证，D4 整体为 PARTIAL；A–G 仍有 25 项 PARTIAL、0 项 BLOCKED，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**');
line('| PARTIAL |','| PARTIAL | 25 |');
line('| BLOCKED |','| BLOCKED | 0 |');
line('> `FAIL` 只用于','> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。Addendum 07（§17）完成 F3/C7 分页契约独立复签，F3/C7 转 PASS、ACC-001 关闭；Addendum 08（§18）完成 C6 运算可复现/版本感知独立复签，C6/ACC-007 转 PASS；Addendum 09（§19）完成 C5 质量规则/字段定位独立复签，C5/ACC-006 转 PASS；Addendum 10（§20）完成 D4 本地复核：D4a PASS、D4 PARTIAL（生产出网未验证）；总体验收仍为不通过。');
line('- `通过` 要求','- `通过` 要求 A–G 所有 P0/P1 通过；当前 28 PASS / 25 PARTIAL / 0 BLOCKED，D4 与其余 24 项 PARTIAL 均未达到“通过”，不满足。');
line('- `有条件通过`','- `有条件通过` 仅允许“外部阻断（GitHub Billing）或已登记低风险 P2”；当前无 blocking finding，D4 是 PARTIAL 而非单纯外部 Billing/已登记低风险 P2，且仍有其他核心 PARTIAL，故不满足。');
line('- `不通过` 的核心事实','- `不通过` 的核心事实：F3/C7/ACC-001、C6/ACC-007、C5/ACC-006 已由 §17/§18/§19 独立复签闭环；D4a 本地故障/密钥/目的地策略由 §20 复核 PASS，但 D4 的生产出网（安全组/防火墙/代理）与真实外部 provider 未验证，D4 整体只能 PARTIAL；按“所有 P0/P1 通过”门槛不能判定通过。F2 单类型、G2 专用库、应用 partner 纵切均已单独复核。');
line('| D4 AI 失败/超时/限流、密钥不回显、出网策略','| D4 AI 失败/超时/限流、密钥不回显、出网策略 | PARTIAL | §20 独立复核：D4a 本地 PASS（ok/429/503/timeout/origin 拒绝，密钥不回显，5 资源 disabled）；生产安全组/防火墙/代理与真实外部 provider 未验证（ACC-032 P2），不能写成 D4 整体 PASS。 |');
line('> 当前 **无 blocking findings**','> 当前 **无 blocking findings**。D4 由 BLOCKED 收窄为 PARTIAL（D4a 本地 PASS；生产出网/真实 provider 未验证），使总体验收仍不能判“通过”；ACC-002 仍 PARTIAL/非阻断（D1/D2/F4 残余 authoring/补偿/AI 版本一致性）；ACC-003 仍 PARTIAL/非阻断（单类型 F2）；C5 已由 §19 转 PASS，ACC-006 关闭；C6 已由 §18 转 PASS。');
line('| ACC-008 D4 |','| ACC-008 D4 | §20 独立复核：D4a 本地 PASS（故障码、超时、密钥不回显、未批准 origin 拒绝）；D4 生产出网/真实外部 provider 未验证 | D4 整体 PARTIAL；保留 ACC-032，生产环境补安全组/防火墙/代理与真实 provider 证据 |');
const acc008=r.split('\n').find(x=>x.startsWith('| ACC-008 D4 |'));
if(!acc008)throw new Error('ACC-008 row missing');
r=r.replace(acc008,acc008+'\n| ACC-032 D4 生产出网 | 腾讯云安全组/防火墙/代理与真实外部 provider 未验证 | 生产网络策略与真实供应商联调；不得用本地 fixture 代替 |');
line('- **A–G 全链路验收：不通过。**','- **A–G 全链路验收：不通过。** **28 PASS / 25 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；F3/C7、ACC-001、C6/ACC-007、C5/ACC-006 已分别于 §17/§18/§19 独立复签 PASS；D4a 由 §20 复核 PASS，但 D4 整体 PARTIAL（生产出网/真实外部 provider 未验证）。D1/D2/F4 仍 PARTIAL（应用 authoring、补偿、AI 版本一致性未覆盖）；F5 缺 data-service 消费者与旧版本过渡演练；C8 的第二身份运行态掩码仍缺。');
line('- **是否满足“有条件通过”：否。**','- **是否满足“有条件通过”：否。** 当前没有 external Billing 之外的“已登记低风险 P2”作为唯一残留；D4 是 PARTIAL（本地 PASS、生产出网未验证），不能按低风险 P2 处理。');
line('- **建议：**','- **建议：** 不要把 D4a 本地 PASS 写成 D4 生产就绪；合并前补 D4 生产安全组/防火墙/代理与真实外部 provider 证据，并把 C8 第二身份掩码、F5 旧版本消费者过渡、G7 issue→fix 映射列为后续门槛。F3/C7/ACC-001、C6/ACC-007、C5/ACC-006 已关闭，可作为 PR #76 的更新依据。');
const evidence='- D4 本地复核：`addendum-10-d4-local/report.md`、`addendum-10-d4-local/section-20.md`、`d4-local/result.json`、`d4-local/config-boundary.json`、`d4-local/verify-d4-independent.mjs`、`d4-local/independent.json`、`d4-ai-failure/evidence.md`、`tools/probe-d4-local.mjs`';
const marker='\n## 10.';
if(!r.includes(marker))throw new Error('marker missing');
r=r.replace(marker,'\n'+evidence+'\n'+marker);
r=r.trimEnd()+'\n\n'+fs.readFileSync(`${dir}/addendum-10-d4-local/section-20.md`,'utf8').trim()+'\n';
fs.writeFileSync(`${dir}/report.md`,r);

const c=JSON.parse(fs.readFileSync(`${dir}/coverage.json`,'utf8'));
const d4=c.items.find(x=>x.id==='D4');
d4.status='PARTIAL';
d4.evidence=[
 '§20 独立读回 d4-local/independent.json：ok succeeded/OK；429 PROVIDER_RATE_LIMITED；503 PROVIDER_UNAVAILABLE；timeout unknown/PROVIDER_TIMEOUT；未批准 origin 3139 MODEL_ORIGIN_NOT_APPROVED；5 资源 disabled；无 d4-local-secret-* 泄漏。',
 'd4-local/result.json checks 全 true，provider seen 仅 4 次已批准调用；backend/tests/ai-model-transport.test.ts 4/4 pass。',
 '环境已恢复：backend-config.json 无 modelNetwork/dataNetwork/3138/3139；3103/3104 healthy。',
 '未覆盖：腾讯云生产安全组/防火墙/代理与真实外部 provider 网络行为（ACC-032 P2）。'
];
c.summary={total:53,pass:28,partial:25,blocked:0,fail:0};
c.commit=head;c.headRevision=head;c.runtimeRevision=runtime;c.generatedAt=now;c.updatedAt=now;
c.note='D4a 本地 PASS；D4 整体 PARTIAL（生产出网/真实 provider 未验证）；仅此一项不再 BLOCKED。';
fs.writeFileSync(`${dir}/coverage.json`,JSON.stringify(c,null,2)+'\n');

const f=JSON.parse(fs.readFileSync(`${dir}/findings.json`,'utf8'));
const a8=f.findings.find(x=>x.id==='ACC-008');
a8.title='D4a 本地故障/密钥/目的地策略 PASS；生产出网与真实 provider 未验证（D4 PARTIAL）';
a8.status='PARTIAL';a8.blocking=false;
a8.evidence=[
 'd4-local/independent.json：ok/429/503/timeout/origin 五条独立读回与 lead result.json 一致；无 d4-local-secret-*；5 资源 disabled。',
 'backend/tests/ai-model-transport.test.ts 4/4 pass（429/503/超时/307/非法响应/未批准 origin/私网解析）。',
 'config-boundary.json 与 backend-config.json：临时 3138 origin 已恢复，无 modelNetwork/dataNetwork/3138/3139；3103/3104 healthy。'
];
a8.expected='AI 失败/超时/限流可诊断、密钥不回显、出网策略受控。';
a8.actual='D4a 本地 PASS；生产安全组/防火墙/代理与真实外部 provider 未验证，D4 整体 PARTIAL。';
a8.repro='读取 d4-local/result.json 与 independent.json；检查 config-boundary.json；运行 ai-model-transport.test.ts。';
a8.resolution='本地 D4a 已签 PASS；D4 生产出网另记 ACC-032；D4 整体 PARTIAL。';
a8.blocking_reason='非阻断；剩余为生产网络/真实 provider 环境证据，不是本地代码失败。';
if(!f.findings.some(x=>x.id==='ACC-032')){
 f.findings.push({
  id:'ACC-032',title:'D4 生产出网/真实外部 provider 未验证（本地 fixture 不能替代）',severity:'P2',blocking:false,status:'PARTIAL',
  evidence:['d4-local/result.json 使用 127.0.0.1:3138 隔离 fixture；未连接真实外部 provider。','未采集腾讯云安全组/防火墙/代理拒绝或放行证据。','config-boundary.json 证明临时 origin 已恢复，不构成生产出网能力。'],
  expected:'生产安全组/防火墙/代理与真实外部 provider 的失败/超时/限流路径可验证。',
  actual:'本地 D4a PASS；生产出网与真实 provider 未验证。',
  repro:'在生产/预发执行同等故障注入并采集网络策略证据；当前仅本地。',
  suspected_files:['backend/src/ai','infra/tencent'],
  blocking_reason:'非阻断 P2；D4 整体保持 PARTIAL，不能判生产就绪。'
 });
}
f.generatedAt=now;f.commit=head;f.runtimeRevision=runtime;
fs.writeFileSync(`${dir}/findings.json`,JSON.stringify(f,null,2)+'\n');
console.log('done');