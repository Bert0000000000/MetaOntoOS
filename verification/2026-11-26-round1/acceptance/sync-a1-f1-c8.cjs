const fs = require('node:fs');
const root='verification/2026-11-26-round1/acceptance';
const read=path=>fs.readFileSync(`${root}/${path}`,'utf8');
const write=(path,value)=>fs.writeFileSync(`${root}/${path}`,value);

const commit='4ac0bbc3';
const runtime='2f7f9a3b';

// coverage
const coverage=JSON.parse(read('coverage.json'));
coverage.commit=commit;
coverage.runtime=runtime;
coverage.generatedAt='2026-11-26T09:56:00+08:00';
coverage.notes='A1/F1 于 §25 升 PASS；C8 于 §24 复核对象/路径拒绝后仍 PARTIAL；G6 保持 PARTIAL。';
const item=id=>coverage.items.find(x=>x.id===id);
const a1=item('A1');
a1.status='PASS';
a1.evidence=[
  '§25 独立读回 @2f7f9a3b：隔离模型 acceptance-r6-a1-20261125234631 v1 draft rev1 digest 1808ab26…，目录条目存在，1 个对象类型；a1-f1-current.json',
  'Round6 证据 a1-refresh-readback.final.json：保存后内核 GET versions/1?revision=1 → 200；整页刷新后同一 GET 仍 200、digest 不变；UI 重开后对象可见；active local-ontology/snapshot-5 rev6 digest 111e64f0… 未变',
  '首保后立即读回曾 500 PERSISTENCE_FAILED（select state ... for share 57014），内核已 committed rev1、随后读回 200；根因 databaseBusy 仅看外层 code 已由 0a80bca0 修复并加 LINT-08；本轮未复跑 A1 写路径（ACC-038 P3）',
  'A1 判据为保存草稿持久化 + 刷新可读回 + UI 可重开，上述均成立；偶发 500 不改变 PASS'
];
const f1=item('F1');
f1.status='PASS';
f1.evidence=[
  '§25 独立读回 @2f7f9a3b：acceptance-r6-f1-20261126000349 v1 published rev3 digest 7934e389…，2 objectTypes/1 relationType；catalog models 含该条目且 digest 匹配；objects 200 digest 匹配；active 未切换；catalog-current.json',
  'Round6 证据 f1-model-publish.final.json：2 对象类型 + 1 属性 + 1 关系 → draft rev2 → 显式发布 rev3 → catalog 200 可见（2 types/1 relation）→ objects 200；digest 7934e389…',
  '发布 POST /commands 200；GET versions/1?revision=3 200；关系 n:1、属性设备编号；active local-ontology/snapshot-5 rev6 未变',
  '小缺口（不影响 PASS）：关系 key 未持久化、发布成功 notice 延迟约 60s、首次尝试同源 500 后重试通过（P3）'
];
const c8=item('C8');
c8.evidence=[
  '§24 独立复跑 probe-c8-field-mask.mjs @2f7f9a3b：服务 32ce328b… 定义 8 列含 property-poc-material-name；第二身份 data read + hiddenFields=[name]；未批准 consumer 403 CONSUMER_NOT_APPROVED；批准后 200 返回 7 列省略 name、code 可见、2 行 values 长度=7；cleanup revoke 200/member/role disabled；verdict=true',
  '§24 对象级拒绝独立复跑 probe-c8-object-denial.mjs：真实对象 src_0307… 与不存在对象均 403 FORBIDDEN 同文案“当前身份没有此操作的权限。”；catalog 同样 403；sameDenial=true、noExistenceLeak=true；cleanup disabled',
  '§24 路径查询：合法参数 /paths?modelId=local-ontology&version=23.1&from=…&to=…&maxDepth=2 → 403 FORBIDDEN，pathQuery.status=403，已进入授权判定并整体拒绝；但“部分授权逐节点校验”未验证',
  '代码：selectVisibleServiceColumns 先剔掩码列；maskedColumns/evidence.columns 只列实际输出列；service-catalog.test.ts 8/8；4ac0bbc3 过滤契约修复已提交但运行态未部署（ACC-023 保留）',
  'C8 整体仍 PARTIAL：仅剩部分授权路径逐点校验未验证；ACC-023/ACC-024 保留'
];
const g6=item('G6');
g6.evidence=[
  '§25 复核 g6-git-hygiene.json：12/12 最近提交符合 Conventional Commits；15 个证据文件秘密扫描 0 命中；两个预存未跟踪脚本仍在；无 git 写操作',
  '但机器 criteria：noTrackedModifications=false、headMatchesRunningInstance=false、workingTreeOnlyRound6Files=false，顶层 pass=false；快照时 15 个已跟踪修改 + 31 个未跟踪条目（多来自并行会话），Round6 report 表头 G6 PASS 与其机器 JSON 矛盾',
  '故 G6 保持 PARTIAL，不升级；G7 待 lead 更新 GitHub 后另验'
];
coverage.summary={total:coverage.items.length,pass:coverage.items.filter(x=>x.status==='PASS').length,partial:coverage.items.filter(x=>x.status==='PARTIAL').length,blocked:coverage.items.filter(x=>x.status==='BLOCKED').length,fail:coverage.items.filter(x=>x.status==='FAIL').length};
write('coverage.json',JSON.stringify(coverage,null,2)+'\n');

// findings
const findings=JSON.parse(read('findings.json'));
findings.commit=commit;
findings.runtime=runtime;
findings.generatedAt='2026-11-26T09:56:00+08:00';
const get=id=>findings.findings.find(x=>x.id===id);
const acc37=get('ACC-037');
acc37.title='C8 字段掩码/对象拒绝/存在性不泄露/路径整体拒绝 PASS；部分授权逐节点校验未验证（C8 整体 PARTIAL）';
acc37.evidence.push('§24 对象级拒绝独立复跑：真实对象与假对象均 403 FORBIDDEN 且同文案，catalog 403；合法参数 /paths → 403，sameDenial/noExistenceLeak=true；cleanup disabled');
acc37.evidence.push('§24 路径查询整体拒绝已验证，但“部分授权逐节点校验”仍未验证；4ac0bbc3 过滤契约修复未部署，ACC-023 保留');
acc37.actual='字段掩码、对象级拒绝、拒绝不泄露存在性、路径查询整体拒绝均已运行态 PASS；仅部分授权路径逐节点校验未验证，因此 C8 整体仍 PARTIAL。';
findings.findings.push({
  id:'ACC-038',
  title:'A1 首次保存后立即读回曾 500（PERSISTENCE_FAILED/57014），修复后未复跑写路径（A1 仍 PASS）',
  severity:'P3',
  status:'PARTIAL',
  blocking:false,
  evidence:[
    '§25/Round6 a1-refresh-readback.final.json：首保后 UI GET versions/1?revision=1 返回 500 PERSISTENCE_FAILED，cause select state ... for share 57014；内核已 committed rev1，随后及刷新后读回 200',
    '根因 databaseBusy 仅看外层 code，已由 0a80bca0 cause-chain<4 + LINT-08 修复；当前 runtime 2f7f9a3b 未复跑 A1 写路径'
  ],
  expected:'保存后立即读回稳定 200，无 PERSISTENCE_FAILED。',
  actual:'保存持久化与刷新读回成立，但首次读回曾 500；修复已提交，未在本轮 runtime 复跑。',
  repro:'Round6 ontology a1-refresh-readback 探针；或新建隔离模版保存后立即 GET versions/1?revision=1。',
  suspected_files:['backend/src/app.ts','backend/src/shared'],
  blocking_reason:'不影响 A1 判据（保存持久化/刷新读回/UI 重开均成立），列为 P3 回归复测缺口。'
});
findings.findings.push({
  id:'ACC-039',
  title:'G6 机器证据 pass=false 与 Round6 report 表头 PASS 矛盾；G6 保持 PARTIAL',
  severity:'P3',
  status:'PARTIAL',
  blocking:false,
  evidence:[
    '§25 g6-git-hygiene.json criteria: noTrackedModifications=false、headMatchesRunningInstance=false、workingTreeOnlyRound6Files=false，顶层 pass=false',
    '快照时工作树 15 个已跟踪修改 + 31 个未跟踪条目（多来自并行会话）；12/12 Conventional、秘密扫描 0 命中、2 个预存脚本仍在',
    'Round6 ontology report.md 表头将 G6 写为 PASS，与其自身机器 JSON 不一致'
  ],
  expected:'G6 证据的机器判定与报告文字一致；工作树仅本轮文件且 head 与实例一致。',
  actual:'机器判定 pass=false；报告表头 PASS；G6 保持 PARTIAL。',
  repro:'node verification/2026-11-26-round1/tools/round6-ontology-g6-git.mjs; 或读取 acceptance/round6-probes/ontology/g6-git-hygiene.json。',
  suspected_files:['verification/2026-11-26-round1/acceptance/round6-probes/ontology'],
  blocking_reason:'不阻断；G7 待 lead 更新 GitHub 后另验。'
});
findings.blocking=findings.findings.filter(x=>x.blocking).map(x=>x.id);
write('findings.json',JSON.stringify(findings,null,2)+'\n');

// report
let lines=read('report.md').split('\n');
const replaceLine=(prefix,value)=>{const i=lines.findIndex(l=>l.startsWith(prefix));if(i<0)throw new Error('missing '+prefix);lines[i]=value};
replaceLine('- 分支 / 产品代码 HEAD：','- 分支 / 产品代码 HEAD：`audit/round1-2026-11-26` / `4ac0bbc3`（C8 字段掩码、A3 重复发布幂等、A10 影响摘要 1 MiB、B2 history diff、C4 run record、E4 healthcheck、500 日志序列化；C8 过滤契约 4ac0bbc3 已提交但未部署）。运行态为 `2f7f9a3b` 构建。工作树另有 lead 探针与两个预存脚本；验收期间我只写 acceptance/，未改产品代码。');
replaceLine('- 运行态：','- 运行态：3103（官网 + 工作台）、3104（API）均 healthy；`runningRevision=2f7f9a3b31c33a77626ad047e35c3436c0792902`，`currentRevision=4ac0bbc3`；C8 字段掩码、A3/A10/B2/C4/E4 修复均已部署；personal-runtime 容器 healthy/FailingStreak 0。A1/F1 证据于 §25 升 PASS。');
replaceLine('**一句话结论：','**一句话结论：本轮审计修复、Round5/6/7 补丁与证据均未发现代码回归；`#43/#48/#49/#52/#58/#59`、DSH 0.2.3 迁移、F2 单类型物化、G2 专用库、partner v1.1 环境纵切、F3 语义数据服务/分页契约、C6 运算可复现、C5 质量规则字段定位、D4a AI 故障策略、A3 重复发布幂等、A8 版本对比、A10 影响分析、B2 发布审计、C4 运行记录、E4 个人运行时、C8 字段掩码/对象拒绝子项，以及 A1 草稿持久化、F1 建模发布链路均已独立复核；A3 于 §23、A10/B2/C4/E4 于 §22、C8 于 §24、A1/F1 于 §25 转 PASS/子项 PASS，但 C8 整体仍 PARTIAL，F5 仍 PARTIAL（旧消费方过渡未演练）；A–G 为 36 PASS / 17 PARTIAL / 0 BLOCKED，无 blocking finding，但不满足“所有 P0/P1 通过”，故总体验收仍为“不通过”。**');
replaceLine('| PASS | 34 |','| PASS | 36 |');
replaceLine('| PARTIAL | 19 |','| PARTIAL | 17 |');
replaceLine('> `FAIL` 只用于','> `FAIL` 只用于发现明确的代码/行为错误；本轮未发现此类回归。但 PARTIAL/BLOCKED 都不是“通过”，只要 P0/P1 未全部通过且不满足“有条件通过”的限定，结论就是“不通过”。因此 0 FAIL 与“不通过”并不矛盾。A1/F1 于 §25 升 PASS；C8 整体与 F5 仍 PARTIAL；当前 36 PASS / 17 PARTIAL / 0 BLOCKED。');
replaceLine('- `通过` 要求','- `通过` 要求 A–G 所有 P0/P1 通过；当前 36 PASS / 17 PARTIAL / 0 BLOCKED，F5/A11/C8/D4 等 17 项 PARTIAL 均未达到“通过”，不满足。');
replaceLine('| A1 创建/编辑/保存草稿持久化 |','| A1 创建/编辑/保存草稿持久化 | PASS | §25：隔离模型 `acceptance-r6-a1-20261125234631@1` draft rev1 digest `1808ab26…`；保存后内核读回 200，整页刷新后仍 200/digest 不变，UI 重开对象可见，active 未动；首次读回偶发 500 已定位 57014 并由 `0a80bca0` 修复（未复跑，ACC-038 P3） |');
replaceLine('| F1 建模对象+关系→草稿→发布→目录 |','| F1 建模对象+关系→草稿→发布→目录 | PASS | §25：`acceptance-r6-f1-20261126000349@1` 2 对象类型 + 1 属性 + 1 关系 → draft rev2 → 发布 rev3 digest `7934e389…`；catalog/objects 200 且 digest 匹配，active 未切换；关系 key 未持久化/成功提示延迟为 P3 |');
replaceLine('| C8 服务字段掩码/对象拒绝/路径检查 |','| C8 服务字段掩码/对象拒绝/路径检查 | PARTIAL | §24：字段掩码 PASS（第二身份 hiddenFields，未批准 403，批准后 7 列省略 name）；对象级拒绝 PASS（真实/假对象同 403 同文案，catalog 403，无存在性泄露）；路径查询合法参数 → 403 整体拒绝 PASS；仅“部分授权逐节点校验”未验证；ACC-023 待 `4ac0bbc3` 部署、ACC-024 P3 |');
replaceLine('| G6 无秘密/Conventional Commits/仅本轮文件 |','| G6 无秘密/Conventional Commits/仅本轮文件 | PARTIAL | §25：12/12 Conventional、秘密扫描 0 命中；但 `g6-git-hygiene.json` 机器 `pass=false`（15 个已跟踪修改、31 个未跟踪、head≠实例），G6 保持 PARTIAL；G7 另验 |');
replaceLine('- **A–G 全链路验收：不通过。**','- **A–G 全链路验收：不通过。** **36 PASS / 17 PARTIAL / 0 BLOCKED / 0 FAIL**；无 blocking finding；A3/A8/A10/B2/C4/E4、C8 字段掩码/对象拒绝子项、A1/F1 均已独立复签 PASS；F3/C7、C6、C5、D4a 已分别独立复签；F5 仍 PARTIAL（旧消费方过渡未演练）；C8 整体、A11/D4 等仍 PARTIAL；总体验收仍不通过。');
replaceLine('- **是否满足“有条件通过”：否。**','- **是否满足“有条件通过”：否。** 当前无 blocking finding，但 F5、A11、C8、D4 等核心项仍为 PARTIAL，不是“仅外部 Billing/已登记低风险 P2”的唯一残留，不能按低风险 P2 处理。');
replaceLine('- **建议：**','- **建议：** 不要把 D4a 本地 PASS 写成 D4 生产就绪；下轮优先补 F5 旧消费方版本过渡、C8 部分授权逐节点校验、D4 生产出网/真实 provider、G7 issue→fix 映射；A1/A3/A8/A10/B2/C4/E4 已关闭，可作为 PR #76 更新依据。');
// 1.1 revisions
replaceLine('currentRevision 4903bde6','currentRevision 4ac0bbc3');
replaceLine('runningRevision 4da5141b','runningRevision 2f7f9a3b');
// section 9 evidence insert
{
  const i=lines.findIndex(l=>l.startsWith('## 10.'));
  if(i<0)throw new Error('missing section 10');
  lines.splice(i,0,'- A1/F1 复核：`round6-probes/ontology/a1-f1-current.json`、`catalog-current.json`、`verify-a1-f1-current.mjs`、`inspect-catalog-current.mjs`；`addendum-15-a1-f1/section-25.md`','- C8 对象/路径拒绝：`c8-object-denial/result.json`、`logs/c8-object-denial-independent-r2.log`、`addendum-14-c8-field-mask/section-24.md`');
}
// replace section 24 to end
{
  const i=lines.findIndex(l=>l.startsWith('## 24.'));
  if(i<0)throw new Error('missing section 24');
  lines=lines.slice(0,i);
}
const sec24=read('addendum-14-c8-field-mask/section-24.md').replace(/\s+$/,'');
const sec25=read('addendum-15-a1-f1/section-25.md').replace(/\s+$/,'');
const text=lines.join('\n').replace(/\s+$/,'')+'\n\n'+sec24+'\n\n'+sec25+'\n';
write('report.md',text);
console.log(JSON.stringify({coverage:coverage.summary,findings:findings.findings.length,blocking:findings.blocking,reportLines:text.split('\n').length},null,2));
