// Round5 report builder: assembles agent-cross.json and agent-cross.md from the probe evidence.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { EVID } from './lib.mjs';

const p = name => JSON.parse(readFileSync(join(EVID, name), 'utf8'));
const p98 = p('probe-98-app.json');
const p99 = p('probe-99-published.json');
const p100 = p('probe-100-quota-import.json');
const p100b = p('probe-100-layer.json');
const p101 = p('probe-101-102.json');

const EV = name => `verification/prod-crosscheck-20261127/round5/evidence-cross5/${name}`;
const NOW = new Date().toISOString();

const env = {
  base: 'http://127.0.0.1:3103',
  api: 'http://127.0.0.1:3104',
  account: '0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e',
  currentRevision: '081b2647438364ca0b67a876e14c7eba8a0b7a51',
  runningRevision: '7da896c87ae7cb2ab34c1f1a796c018b9278351f',
  runtimeRoot: 'D:/Hermes/Runtime/MetaOntoOS/development',
  instances: 'workbench pid 184028 (started 2026-11-29T21:08:36Z), api pid 207572 (restarted 2026-11-29T21:05:56Z → 21:08:35Z)',
  activeModel: { modelId: 'local-ontology', workspaceActive: 'snapshot-5', revision: 6, digest: '111e64f0cd5368dfbc3dd079f9031809a15612ea4959cdbe729f928c4a5496ee' },
  attribution: '被测修复文件（application/provider.ts、ontology-kernel/model-reader.ts、data/object-state.ts、dsh-workbench/security-headers.mjs、account-auth-host.mjs）写于 2026-11-29T20:54–21:00Z；两端实例在 21:05:56–21:08:36Z 完成重启；提交 081b2647 于 21:10:07Z 落地。因此运行内容等于 081b2647，而 instance.json 的 runningRevision 仍显示上一 HEAD（7da896c8）。',
};

const items = [
  {
    issue: '#98', title: '应用中心链路：已发布应用 capability → 提案 → 确认 → 执行（不再 APPLICATION_APP_STALE）', result: 'pass',
    close: '可关闭',
    steps: [
      { label: 'apps/list {limit:50}', status: '200', evidence: EV('probe-98-app.json') },
      { label: `apps/{acb6ec56-66f2-461b-a041-498f579674f5}`, status: '200；publishedDefinitionVersion 缺省（legacy v1 pin）', evidence: EV('probe-98-app.json') },
      { label: 'capability {objectId partner, version 1.1, actionId maintain-partner, flowId partner-maintenance, appId}', status: '200 {status:"executable", code:"HUMAN_CONFIRMATION_REQUIRED", provider:"platform-property-update@1"}', evidence: EV('probe-98-app.json') },
      { label: 'proposals（idempotencyKey r5c-app-…）', status: '200；proposal 091bc4da-200a-461b-b9ac-6728d8dcd2f1 pending rev 0 digest 411ab040…；3 targets；eligibility canConfirm=true', evidence: EV('probe-98-app.json') },
      { label: 'confirm（r5c-confirm-…）', status: 'confirmed；canExecute=true', evidence: EV('probe-98-app.json') },
      { label: 'execute（r5c-exec-…）', status: '200；proposal status=succeeded rev 2；executionId a83fb5a2-2f56-4548-8b3a-ab14d5f83e7b；3 行 partner-status=active', evidence: EV('probe-98-app.json') },
      { label: 'execute 后 published partner@1.1', status: '200 totalRows 3（写入反映且不破坏行）', evidence: EV('probe-98-app.json'), note: 'evidence 文件内含 normalization 说明：提案终态词表是 succeeded（不是 executed），仅重算断言，原始步骤未改。' },
    ],
    assertions: {
      capabilityNoStale: p98.asserts.capabilityNoStale, capabilityExecutable: p98.asserts.capabilityExecutable,
      createAccepted: p98.asserts.createAccepted, createNotStale: p98.asserts.createNotStale,
      confirmed: p98.asserts.confirmed, executed: p98.asserts.executed, publishedIntact: p98.asserts.publishedIntact,
    },
    detail: '旧版 v1 定义 pin（应用记录无 publishedDefinitionVersion）经不可变模型版本快照对账后重新可执行，APPLICATION_APP_STALE 未再出现。单次幂等链路：一次创建、一次确认、一次执行；无重放、无补偿。',
    residual: '执行后 partner-* 平台状态从 rev 5 升到 rev 6（值本身幂等为 active）。',
  },
  {
    issue: '#99', title: '对象发布面 partner@1.0 vs 1.1：重复身份 422 消息明确性；1.1 仍 3 行', result: 'pass',
    close: '可关闭',
    steps: [
      { label: 'POST /ontology-api/objects/query partner mode=published version=1.0', status: '422 {code:"STATE_IDENTITY_DUPLICATE"}', evidence: EV('probe-99-published.json') },
      { label: 'source message', status: '「正式对象版本 partner@1.0 的冻结来源行存在重复业务身份（身份规则 identity-partner，键 partner-name），无法安全叠加平台状态。该版本不可用；请读取该对象的其他已发布版本，或修正来源数据后重新发布；已发布版本不可原地修改。」', evidence: EV('probe-99-published.json') },
      { label: '同请求 version=1.1', status: '200 totalRows 3 matchingCount 3 modelVersion 1.1 complete true', evidence: EV('probe-99-published.json') },
      { label: '同请求缺省 version', status: '200 modelVersion 1.1 totalRows 3', evidence: EV('probe-99-published.json') },
    ],
    assertions: {
      status422: p99.asserts.status422, codeIdentityDuplicate: p99.asserts.codeIdentityDuplicate, namesObjectAndVersion: p99.asserts.namesObjectAndVersion,
      namesIdentitySemantics: p99.asserts.namesIdentitySemantics, namesRuleAndKeys: p99.asserts.namesRuleAndKeys, saysVersionUnusable: p99.asserts.saysVersionUnusable,
      saysImmutable: p99.asserts.saysImmutable, notGenericOldMessage: p99.asserts.notGenericOldMessage, noRowsLeaked: p99.asserts.noRowsLeaked,
      v11Rows3: p99.asserts.v11Rows3, v11Matching3: p99.asserts.v11Matching3, v11Complete: p99.asserts.v11Complete, defaultResolves11: p99.asserts.defaultResolves11,
    },
    detail: '422 不再是通用文案：点名对象@版本、身份规则与键、版本不可用、改读其它已发布版本、发布版本不可原地修改；响应不携带 rows。1.1 三行仍为 业务伙伴示例 A/B/平台内业务伙伴示例（数量 8/11/9，来源 source-a/source-b/platform），三行业务身份互不相同。',
    residual: '三行 state.revision=6：因 #98 执行了一次平台状态提案；行数与身份均未改变。',
  },
  {
    issue: '#100', title: '数据导入 / 服务配额 429 的 Retry-After', result: 'fail',
    close: '不可关闭（后端已修，工作台边缘仍丢头）',
    steps: [
      { label: '8 并发 POST /data-api/integration/imports（同 requestId，UUID）', status: '[200,200,429,429,429,429,429,429]；429 body {code:"PARSER_BUSY"}；全部 retry-after=null', evidence: EV('probe-100-quota-import.json') },
      { label: '等待 2.2s 后重试一次导入', status: '200（Retry-After 语义可用，但客户端从响应头拿不到值）', evidence: EV('probe-100-quota-import.json') },
      { label: '新建语义服务（副本 68fdbe31）+ 发布 + consumer quotaPerHour=1 + approve', status: '200 / published / pending→active', evidence: EV('probe-100-quota-import.json') },
      { label: 'invoke 第 1 次 / 第 2 次', status: '200 rowCount 3 / 429 {code:"QUOTA_EXCEEDED",message:"消费方每小时调用配额已用尽。"}；retry-after=null', evidence: EV('probe-100-quota-import.json') },
      { label: '语义限流 429：3103 边缘 vs 3104 后端（130 次突发）', status: '3103 → 429 {code:"RATE_LIMITED"} retry-after=null；3104 → 429 同 code，retry-after="60"（后端确有 Retry-After）', evidence: EV('probe-100-layer.json') },
      { label: '第一轮尝试（未用 UUID requestId）', status: '422 {code:"INVALID_DATA_INTEGRATION_REQUEST", message:"请求或来源标识格式无效。"} —— 记为探针侧约束，不计产品缺陷', evidence: EV('probe-100-first-attempt.json') },
    ],
    assertions: { edgeImportBusyLacksRetryAfter: p100b.asserts.edgeImportBusyLacksRetryAfter, backendRetryAfterProvenViaSemantic: p100b.semanticDirect.retryAfter === '60', quota429AtEdgeNoRetryAfter: p100.quota429?.retryAfter === null },
    rootCause: '后端错误处理器已输出 Retry-After（backend/src/app.ts:143，DomainError.retryAfter；parser.ts:11 PARSER_BUSY=2，data/repository.ts:1143 QUOTA_EXCEEDED=3600，app.ts:412 限流=剩余秒数）。但工作台代理重建响应头：integrations/dsh-workbench/src/data-api-host.mjs:402（以及 :357 finish）与 semantic-api-host.mjs:278（以及 :171/:191/:265）只写 Content-Type/Cache-Control/X-Content-Type-Options，未透传 Retry-After。081b2647 只给 account-auth-host.mjs 补了透传，数据面未补。',
    impact: '生产产品面（3103）上的 429 仍无 Retry-After；调用方无法按服务端建议退避。round4 的 X-429 在产品面等价复现，修复仅到后端层。',
    residual: '配额测试生成两个已 retire 的服务记录（cb5cc9a1、8c66d124）与 3 个导入资产；均为测试数据，无生产影响。',
  },
  {
    issue: '#101', title: '对象查询伪造 account-match 422；安全响应头', result: 'pass',
    close: '可关闭',
    steps: [
      { label: '3103 /ontology-api/objects/query，伪造 x-metaontoos-account-match=0000…', status: '409 {code:"ACCOUNT_CHANGED"}（网关按会话绑定拒绝，伪造不生效）', evidence: EV('probe-101-102.json') },
      { label: '3103 /data-api/assets?…，同一伪造头', status: '409 {code:"ACCOUNT_CHANGED"}', evidence: EV('probe-101-102.json') },
      { label: '3104 直连 /api/ontology/objects/query，Bearer 宿主令牌 + cookie + 伪造头', status: '422 {code:"CALLER_IDENTITY_FORBIDDEN", message:"请求声明的账号与当前会话不一致。"}', evidence: EV('probe-101-102.json') },
      { label: '3104 同请求：正确头 / 不带头', status: '200 totalRows 3 / 200 totalRows 3', evidence: EV('probe-101-102.json') },
      { label: '安全头：3103 /、/login、/data-api/assets；3104 /api/health', status: '全部含 x-frame-options=SAMEORIGIN、content-security-policy（frame-ancestors \'self\'）、strict-transport-security=max-age=31536000、x-content-type-options=nosniff', evidence: EV('probe-101-102.json'), note: '业务页 CSP 仅为 frame-ancestors \'self\'（配合 XFO 满足防内嵌要求）；3104 为 default-src \'none\'; frame-ancestors \'self\'。' },
    ],
    assertions: { forgedHeaderRejectedAtEdge: p101.asserts101.forgedHeaderRejectedAtEdge, directForgedRejected422: p101.asserts101.directForgedRejected422, directCorrectAccepted: p101.asserts101.directCorrectAccepted, businessPrefixRejectsForged: p101.asserts101.businessPrefixRejectsForged, headersComplete: p101.asserts101.headersComplete },
    detail: '两层防护均生效：工作台层把声明账号与会话绑定比对，不一致即 409 并提示重新加载；后端直连时 422 拒绝并保持只读取本人身份；正常请求（带正确头/不带头）不受影响。',
    residual: '工作台 GET/POST 需显式声明账号（真实工作台前端天然满足）；第三方脚本直连 3103 不带该头会得到 409 ACCOUNT_CHANGED——这是绑定行为，不是伪造漏洞。',
  },
  {
    issue: '#102', title: '语义 catalog：workspaceActive snapshot-5 与显式 snapshot-6 的读取口径', result: 'pass',
    close: '可关闭（附 1 条非阻断观察）',
    steps: [
      { label: 'GET /semantic-data-api/catalog（local-ontology 版本表）', status: '22(33 types,false) / 23.1(34,false) / snapshot-4(34,false) / snapshot-5(34,workspaceActive=true,digest 111e64f0…) / snapshot-6(35,false,digest 1fda1061…) / snapshot-7(35,false,4ab82cdb…)', evidence: EV('probe-101-102.json') },
      { label: 'GET /ontology-kernel-api/models', status: 'workspaceActive 唯一快照 snapshot-5，且 active=true；snapshot-6 published 但 active=false/workspaceActive=false', evidence: EV('probe-101-102.json') },
      { label: 'GET /ontology-kernel-api/models/active', status: '200 definition.version=snapshot-5，digest 111e64f0…，revision 6', evidence: EV('probe-101-102.json') },
      { label: 'GET /ontology-kernel-api/models/local-ontology/versions/snapshot-6', status: '200 published revision 7 digest 1fda…，definition.objectTypes 35 个', evidence: EV('probe-101-102.json') },
      { label: 'GET /semantic-data-api/objects?version=snapshot-6&typeId=partner', status: '200 model.version=snapshot-6，digest 1fda…，pagination.total 0', evidence: EV('probe-101-102.json') },
      { label: 'GET /semantic-data-api/objects?version=snapshot-5&typeId=partner', status: '200 model.version=snapshot-5，digest 111e…，pagination.total 0', evidence: EV('probe-101-102.json') },
      { label: '只存在于 snapshot-6 的类型在 snapshot-5 下读取', status: '200（空页）——见观察 O-102，非 404', evidence: EV('probe-101-102.json') },
      { label: '草稿版本 23.2 语义读取 / 缺省 version', status: '404 {code:"MODEL_NOT_FOUND"} / 400 {message:"本体数据查询参数无效。"}（version 必填）', evidence: EV('probe-101-102.json') },
      { label: '显式 version=1.1（语义面与内核面）', status: '均 404 {code:"MODEL_NOT_FOUND"}：1.1 是对象版本，不是模型版本；1.1 的读取口径由发布对象面承担（见 #99：200、3 行）', evidence: EV('probe-102-versions.json') },
    ],
    assertions: {
      kernelWorkspaceActiveUnique: p101.asserts102.kernelWorkspaceActiveUnique, activeRouteResolvesSnapshot5: p101.asserts102.activeRouteResolvesSnapshot5,
      catalogWorkspaceActiveSnapshot5: p101.asserts102.catalogWorkspaceActiveSnapshot5, catalogOnlyOneWorkspaceActive: p101.asserts102.catalogOnlyOneWorkspaceActive,
      snapshot5DigestStable: p101.asserts102.snapshot5DigestStable, snapshot6DigestStable: p101.asserts102.snapshot6DigestStable,
      snapshot6ExplicitReadable: p101.asserts102.snapshot6ExplicitReadable, snapshot6KernelMatchesCatalog: p101.asserts102.snapshot6KernelMatchesCatalog,
      draftNotOnSemanticSurface: p101.asserts102.draftNotOnSemanticSurface, versionRequired: p101.asserts102.versionRequired,
      typeCountsDiffer: p101.asserts102.typeCountsDiffer, semanticAdditivity: p101.asserts102.semanticAdditivity,
      explicitVersionTypeIsolation: false,
    },
    detail: '读取口径结论：catalog 是逐版本权威清单（34 vs 35 个对象类型，digest 与 revision 独立）；workspaceActive 只标在 snapshot-5 且同时 active=true，是可加性工作区口径而非替代；显式 snapshot-6 读取返回该版本自身的 digest/类型集，不混入 snapshot-5；草稿版本在语义读面不可见（404），但内核模型面可见（200 draft，符合内核管理面语义）；version 必填；1.1 是对象版本而非模型版本（显式传 1.1 两次均 404 MODEL_NOT_FOUND），对象版本 1.1 的发布面读取见 #99。',
    observation: 'O-102：请求只存在于较新快照的 typeId 时，语义读返回 200 空页而非 404（版本不校验类型归属）。catalog 才是类型范围权威，该行为等价于「暂无数据」，不影响 #102 的读取口径结论；建议后续版本按契约补 404（非阻断）。',
  },
];

const summary = { total: items.length, pass: items.filter(i => i.result === 'pass').length, fail: items.filter(i => i.result === 'fail').length, blocked: 0, closedEligible: items.filter(i => i.result === 'pass').length, keepOpen: items.filter(i => i.result !== 'pass').map(i => i.issue) };

const findings = [
  {
    id: 'R5-F100-EDGE', area: '#100 Retry-After / workbench proxy', severity: 'P1', status: 'open',
    title: '工作台数据面代理未透传后端 Retry-After：导入/配额 429 在产品面上仍无 Retry-After',
    expected: '429 PARSER_BUSY / QUOTA_EXCEEDED / RATE_LIMITED 响应携带后端给出的 Retry-After（2 / 3600 / 剩余秒）。',
    observed: '3103 面：导入 8 并发 → 200,200,429×6（retry-after:null）；配额 → 429 QUOTA_EXCEEDED（retry-after:null）；语义限流 → 429 RATE_LIMITED（retry-after:null）。3104 面同限流 → retry-after:"60"。',
    impact: '调用方无法退避；round4 X-429 在产品面仍未关闭；修复只覆盖后端与 account API，未覆盖 data-api/semantic 两个 host。',
    rootCause: 'integrations/dsh-workbench/src/data-api-host.mjs:402/:357、semantic-api-host.mjs:278/:171/:191/:265 以固定头重写响应，未复制 Retry-After。',
    evidence: [{ path: EV('probe-100-quota-import.json'), note: '导入与配额 429 的请求/响应/头' }, { path: EV('probe-100-layer.json'), note: '3103 与 3104 同限流对比（null vs 60）' }],
  },
  {
    id: 'R5-O102-SCOPE', area: '#102 semantic read scope', severity: 'P3', status: 'observation',
    title: '语义读不校验 typeId 是否属于所请求版本（返回 200 空页而非 404）',
    expected: '按语义服务契约，未在该版本定义的对象类型可返回 404/明确未找到。',
    observed: 'snapshot-6 独有的类型在 snapshot-5 下查询 → 200 items[] total 0。',
    impact: '调用方可能把「类型写错/版本不匹配」误读为「暂无数据」；catalog 仍为权威。',
    evidence: [{ path: EV('probe-101-102.json'), note: 'explicitVersionTypeIsolation 断言为 false 的原始响应' }],
  },
  {
    id: 'R5-N-ATTRIBUTION', area: 'environment', severity: 'P3', status: 'info',
    title: '运行版本归因：runningRevision 落后于实际内容',
    expected: 'instance.json 的 runningRevision 与运行内容一致。',
    observed: 'runningRevision=7da896c8，但实例重启（21:05:56–21:08:36Z）晚于修复文件写入（20:54–21:00Z）、早于 commit 081b2647（21:10:07Z）；运行内容等于 081b2647。',
    impact: '仅影响审计对账，不影响本次结论。',
    evidence: [{ path: EV('probe-98-app.json'), note: 'capability 可执行即运行含修复的证据' }],
  },
];

const report = {
  generatedAt: NOW, agent: 'verify5-cross', scope: ['#98', '#99', '#100', '#101', '#102'],
  environment: env, summary, items, findings,
  evidence: readdirSync(EVID).filter(f => f.endsWith('.json') || f.endsWith('.mjs')).sort().map(f => EV(f)),
  method: '真实 HTTP 会话（dev-login Cookie）；3103 工作台面 + 3104 后端直连（宿主 Bearer 令牌，仅内存使用，不落盘）。只读为主；#98 按任务要求执行一次幂等提案链路；#100 创建/发布/审批/退休测试服务各一次；未改代码、未重启、未提交。',
};
writeFileSync('agent-cross.json', JSON.stringify(report, null, 2));

const md = [];
md.push('# Round5 跨中心复测报告（#98 / #99 / #100 / #101 / #102）', '');
md.push(`- 生成时间：${NOW}`);
md.push(`- 执行者：verify5-cross（独立验收 agent，只读为主）`);
md.push(`- 入口：工作台 <${env.base}>，业务 API <${env.api}>，账号 ${env.account}`);
md.push(`- 代码版本：HEAD/currentRevision \`081b2647\`；实例 runningRevision \`7da896c8\`（见下方归因）`);
md.push(`- 运行模型：local-ontology workspaceActive=snapshot-5（revision 6，digest \`111e64f0…\`）`, '');
md.push('## 结论速览', '');
md.push('| Issue | 主题 | 结果 | 能否关闭 |');
md.push('| --- | --- | --- | --- |');
for (const i of items) md.push(`| ${i.issue} | ${i.title} | **${i.result === 'pass' ? 'pass' : i.result === 'fail' ? 'fail' : 'blocked'}** | ${i.close} |`);
md.push('', `合计：${summary.total} 项，pass ${summary.pass}，fail ${summary.fail}，blocked ${summary.blocked}。`, '');
md.push('## 环境与归因', '');
md.push(env.attribution, '', '实例：' + env.instances + '。', '');
md.push('## 逐项结果', '');
for (const i of items) {
  md.push(`### ${i.issue} ${i.title}`, '', `**结果：${i.result === 'pass' ? 'pass' : i.result === 'fail' ? 'fail' : 'blocked'}；关闭建议：${i.close}**`, '');
  md.push('| 步骤 | 观测 | 证据 |', '| --- | --- | --- |');
  for (const s of i.steps) md.push(`| ${s.label} | ${s.status}${s.note ? '（' + s.note + '）' : ''} | \`${s.evidence.replace('verification/prod-crosscheck-20261127/round5/', '')}\` |`);
  md.push('', i.detail, '');
  const assertLines = Object.entries(i.assertions).map(([k, v]) => `\`${k}\`=${v}`).join('，');
  md.push(`断言：${assertLines}。`, '');
  if (i.residual) md.push(`备注：${i.residual}`, '');
  if (i.observation) md.push(`观察：${i.observation}`, '');
  if (i.rootCause) md.push(`根因：${i.rootCause}`, '');
  if (i.impact) md.push(`影响：${i.impact}`, '');
}
md.push('## 残留问题与建议', '');
for (const f of findings) {
  md.push(`### ${f.id}（${f.severity}，${f.status}）${f.title}`, '');
  md.push(`- 期望：${f.expected}`, `- 实测：${f.observed}`, `- 影响：${f.impact}`, '');
  if (f.rootCause) md.push(`- 根因：${f.rootCause}`, '');
  md.push(`- 证据：${f.evidence.map(e => '`' + e.path + '`（' + e.note + '）').join('；')}`, '');
}
md.push('## 证据清单', '');
for (const e of report.evidence) md.push(`- \`${e}\``);
md.push('', '## 复现命令', '');
md.push('```bash', 'cd verification/prod-crosscheck-20261127/round5/evidence-cross5', 'node probe-98-app.mjs', 'node probe-99-published.mjs', 'node probe-100-quota-import.mjs', 'node probe-100-layer.mjs   # 需要本地私有配置里的宿主令牌，仅内存使用', 'node probe-101-102.mjs', '```', '');
md.push('> 探针均为真实 HTTP（dev-login Cookie）；3104 直连仅用于分层归因。#98 执行了一次幂等提案链路；#100 创建并退休了两个测试服务、产生 3 个导入资产；未改代码、未重启、未提交。', '');
writeFileSync('agent-cross.md', md.join('\n'));
console.log('written agent-cross.json / agent-cross.md', items.length, summary);
