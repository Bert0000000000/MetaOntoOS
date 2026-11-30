import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const raw = JSON.parse(fs.readFileSync(path.join(dir, 'raw-ui7.json'), 'utf8'));
const shot = (name) => `verification/prod-crosscheck-20261127/round7/screens-ui7/${name}`;
const evId = (kind, id) => `raw-ui7.json#${kind}[${id}]`;

const checks = [
  {
    id: 'auth-dev-login', route: '/metaontoos-platform/auth/dev-login', status: 'pass',
    short: '303 → /workbench，会话 Cookie HttpOnly/SameSite=Strict，浏览器 document 200',
    expected: 'dev 登录 303 下发会话并进入工作台（round6 回归项）',
    observed: 'HTTP 303 See Other，Location: http://127.0.0.1:3103/workbench；Set-Cookie: metaontoos_session=…; HttpOnly; SameSite=Strict; Max-Age=86400。浏览器落到 /workbench（document 200），后续 20 个页面均复用该已登录会话。',
    evidence: ['deep-link-headers.txt', 'raw-ui7.json#auth', shot('R7-00-login-landing.png')]
  },
  {
    id: 'home-route', route: '/workbench（无 panel）', status: 'fail', severity: 'P3',
    short: '主区为 dsh 空聊天壳（299 字符），非平台首页；平台首页只能经侧边栏进入',
    expected: '按任务口径 /workbench 首页应为平台首页、非聊天壳',
    observed: 'document 200，但主区 chatShell=true、body 仅 299 字符，显示「描述你想要构建的内容」空聊天输入框；无 [data-metaontoos-main]、无平台首页元素。round6 已把该默认行为记为基线（R6-04-baseline-plain-workbench.png），并非本轮回归；平台首页本身可用（见 home-panel）。',
    evidence: [evId('navCases', 'home-route'), shot('R7-01-workbench-root.png')]
  },
  {
    id: 'home-panel', route: '/workbench → 侧边栏「平台首页」', status: 'pass',
    short: '平台首页可见：34 本体对象 / 39 业务关系 / 212 本体属性，2D/3D、搜索、动效控制正常',
    expected: '平台首页非空白、展示本体概览、无错误条',
    observed: '点击 [aria-label="返回平台首页与账户"] 后 [data-metaontoos-main=HOME] 与 [data-testid=platform-home] 可见，activeNav=平台首页；渲染 34 本体对象 / 39 业务关系 / 212 本体属性、2D/切换 3D、搜索本体、动效已暂停、账户 工作台操作员。无 INVALID_*/加载失败。',
    evidence: [evId('navCases', 'home-panel'), shot('R7-02-platform-home.png')]
  },
  {
    id: 'deeplink-303', route: '/workbench/{ontology/model,data/catalog,ai/knowledge,ai/employees,application,shared}', status: 'pass',
    short: '6 条深链均 303 → panel/area 映射正确，浏览器最终 /workbench 且 query 已清空',
    expected: '深链 303 落对应中心（AI 带 area），最终 URL 去参',
    observed: 'curl 带 cookie：ONTO→?panel=metaontoos-center-ONTO、DATA→…-DATA、AI knowledge→…-AI&area=knowledge、AI employees→…-AI&area=employees、APP→…-APP、SHARED→…-SHARED；裸 /workbench 200。浏览器 6 条深链 document 均 200，最终路径 /workbench、search==""（客户端 replaceState 删除 panel/area）。',
    evidence: ['deep-link-headers.txt', evId('navCases', 'onto'), evId('navCases', 'ai-knowledge')]
  },
  {
    id: 'onto', route: '/workbench/ontology/model', status: 'pass',
    short: '本体列表：生效版本 snapshot-5 · 修订 6 · 34 个本体对象，首项 采购订单明细（9 属性 · 3 关系）',
    expected: '本体中心可见、列表与版本信息正确、无读取失败',
    observed: 'activeNav=本体中心；h1「本体列表」；生效版本 snapshot-5 · 修订 6 · 共 34 个本体对象；首项 采购订单明细 object-poc-purchase-order-line 9 个属性 · 3 条关系；约 4s 完成「正在读取生效版本」加载后稳定。',
    evidence: [evId('navCases', 'onto'), shot('R7-03-onto.png')]
  },
  {
    id: 'data-catalog', route: '/workbench/data/catalog', status: 'pass',
    short: '数据目录：145 份可访问数据 / 121 个来源数据集 / 13,618 条已保存记录，筛选与分类可选',
    expected: '数据目录内容可见、统计与分类正确、无报错',
    observed: 'activeNav=数据中心/数据目录；h1「数据目录」；统计 145 份可访问的数据、121 个来源数据集、13,618 条已保存记录；分类 全部数据/最近使用/我负责的/已收藏/已停用/分组/类型/关系/状态/版本；表格 25 行。',
    evidence: [evId('navCases', 'data-catalog'), shot('R7-04-data-catalog.png')]
  },
  {
    id: 'data-catalog-association', route: '/workbench/data/catalog', status: 'pass',
    short: '业务关联生效：演示设备台账 → object-excel-demo-workshop-1015 · 数据·可查看 · 2 项问题；BOM 等未登记',
    expected: '数据目录业务关联列展示对象绑定/权限/问题数（round6 修复项）',
    observed: '行 演示设备台账（设备台账-真实Excel演示.xlsx，维护人 local-operator）：业务关联 object-excel-demo-workshop-1015 · 数据·可查看 · 2 项问题；其余行如 BOM 显示「未登记」（尚未绑定对象），说明统计基于真实绑定关系。',
    evidence: [evId('navCases', 'data-catalog'), shot('R7-04-data-catalog.png')]
  },
  {
    id: 'data-access', route: '/workbench/data/catalog → tab 数据接入', status: 'pass',
    short: '数据接入：连接列表、文件上传入口、策略提示「尚未批准任何 HTTP 目标」为说明非错误',
    expected: '数据接入页可见连接与文件入口、无加载失败',
    observed: 'h1「数据接入」；copy「数据网络尚未批准任何 HTTP 目标…」为策略说明；连接列表 本地初始化验收（临时来源）已停用、C5 质量来源、round6-http-source、round6-pg-source 等；文件上传入口可见。',
    evidence: [evId('tabCases', 'data-access'), shot('R7-08-data-access.png')]
  },
  {
    id: 'data-objects', route: '/workbench/data/catalog → tab 业务对象', status: 'pass',
    short: '业务对象：已发布本体版本 snapshot-5 当前生效，对象/关系 20 行，数据修订 69 · 授权修订 366',
    expected: '业务对象页可见本体权威状态与对象表、无读取失败',
    observed: 'h1「业务对象」；「本体权威存储 · 已就绪」「已发布本体版本 local-ontology · snapshot-5 · 当前生效」；对象/关系切换、类型过滤、搜索、记录表 20 行；计数 数据修订 69 · 授权修订 366。',
    evidence: [evId('tabCases', 'data-objects'), shot('R7-09-data-objects.png')]
  },
  {
    id: 'data-issues', route: '/workbench/data/catalog → tab 待处理', status: 'pass',
    short: '待处理：需要处理 2 / 已解决 14；9 次来源更新失败含 删除列 id/code/name/amount/updated_at 契约详情',
    expected: '待处理页可见问题统计与失败证据、无报错',
    observed: 'h1「待处理」；需要处理 2、已解决 14；「数据更新未完成」列出 9 次来源更新失败的契约检测：删除列 id/code/name/amount/updated_at 与重试指引；行内徽标 已确认提交/预检阻断。',
    evidence: [evId('tabCases', 'data-issues'), shot('R7-10-data-issues.png')]
  },
  {
    id: 'data-runs', route: '/workbench/data/catalog → tab 运行记录', status: 'pass',
    short: '运行记录：通知收件箱空、过期扫描未启用提示、运行列表与失败/成功徽标可见',
    expected: '运行记录页可见运行与通知状态、无加载失败',
    observed: 'h1「运行记录」；通知收件箱「无未读消息」，提示 notifications.staleCheck.enabled=false（数据过期扫描 worker 未启用）；运行列表 已确认提交（确定性失败/成功）、预检阻断、调用与错配任务等，计数 0–3 条。',
    evidence: [evId('tabCases', 'data-runs'), shot('R7-11-data-runs.png')]
  },
  {
    id: 'data-service', route: '/workbench/data/catalog → tab 数据服务', status: 'pass',
    short: '数据服务：已发布服务与契约 13 / 调用证据 20 / 已发布本体版本 8，详情与调用、以旧定义重建可用',
    expected: '数据服务页可见契约列表与操作、无报错',
    observed: 'h1「数据服务」；已发布服务与契约 13、调用证据 20、已发布本体版本 8；服务行 r5c-配额验收服务-mx2cdh5b 已停用·修订 1·调用 2 次、r4c-幂等服务 20261129200805、F5 旧语文物料服务 等；操作 详情与调用 / 以旧定义重建。',
    evidence: [evId('tabCases', 'data-service'), shot('R7-12-data-service.png')]
  },
  {
    id: 'ai-knowledge', route: '/workbench/ai/knowledge', status: 'pass',
    short: '知识库区（area=knowledge）：来源下拉含 20+ 数据中心资产；文案「当前是子串检索」；无报错',
    expected: 'AI 知识库深链落 knowledge 子区、内容可见（round6 修复项）',
    observed: 'active=knowledge；h1「AI 中心」；「知识接入必须引用数据中心资产或数据集…当前是子串检索，向量检索待嵌入模型选定」；来源下拉 资产·演示设备台账 / 资产·BOM / 资产·MPS主体…。最终 URL 已去 area。',
    evidence: [evId('navCases', 'ai-knowledge'), shot('R7-05-ai-knowledge.png')]
  },
  {
    id: 'ai-employees', route: '/workbench/ai/knowledge → tab 数字员工', status: 'pass',
    short: '数字员工：内置 HuntianOS + 质量审阅员/研究分析员（已发布 v1）、ZZ-BLACKBOX 草稿、F4 验收员工',
    expected: '数字员工区可见内置/自定义员工与发布状态',
    observed: '「内置 HuntianOS 平台内置」卡（开始对话）；员工 质量审阅员 team-reviewer 已发布 v1、研究分析员 team-researcher 已发布 v1、ZZ-BLACKBOX-测试员工 草稿、F4 验收员工（snapshot-5 已发布）；右侧「选择员工查看配置」空态。',
    evidence: [evId('tabCases', 'ai-employees'), shot('R7-13-ai-employees.png')]
  },
  {
    id: 'ai-connections', route: '/workbench/ai/knowledge → tab A2A / MCP 连接', status: 'pass',
    short: 'A2A / MCP 连接：明确「暂未开放」占位（AiHubPage.tsx:16），非空白/报错 → 产品缺口 P3',
    expected: '连接 tab 打开非空白、非报错；未开放需有明确说明',
    observed: 'h1「AI 中心」；「A2A / MCP 连接」标题 + 「暂未开放」占位文案；无连接列表或管理入口，无错误条/控制台异常。',
    evidence: [evId('tabCases', 'ai-connections'), shot('R7-14-ai-connections.png')]
  },
  {
    id: 'ai-tasks', route: '/workbench/ai/knowledge → tab 任务与测评', status: 'pass',
    short: '任务与测评：空态「暂无真实运行记录」「运行详情 选择一条运行记录」，无报错',
    expected: '任务区非空白、空态文案明确',
    observed: '「任务与测评」；空态：暂无真实运行记录。完成一次 Team Lead 调度后，运行、重启、取消与试用测评…；运行详情 选择一条运行记录查看试运行与评测回执。',
    evidence: [evId('tabCases', 'ai-tasks'), shot('R7-15-ai-tasks.png')]
  },
  {
    id: 'app-proposals', route: '/workbench/application', status: 'pass',
    short: '业务提案：动作 业务伙伴 v1.0/v1.1，持久化提案含 执行成功/已补偿/待人工确认 回执',
    expected: '应用中心默认业务提案可见、回执状态正确、无报错',
    observed: 'activeNav=应用中心；h1「提案、人工确认与执行」；业务提案 tab 选中；正式动作下拉 业务伙伴 v1.0 / v1.1；持久化提案 执行成功（持久化回执）、已补偿（已回退业务值，持久化回执）、已确认，待显式执行、待人工确认（partner v1.1 3 条）。',
    evidence: [evId('navCases', 'app'), shot('R7-06-app-proposals.png')]
  },
  {
    id: 'app-authoring', route: '/workbench/application → tab 应用编排', status: 'pass',
    short: '应用编排：应用列表 验收应用-合作伙伴状态 已发布·修订 1（partner v1.1），新建应用草稿表单可见',
    expected: '应用编排 tab 可切换、列表与表单可见',
    observed: 'aria-pressed=应用编排；应用列表 验收应用-合作伙伴状态 已发布 · 修订 1（partner v1.1 · maintain-partner）；新建应用草稿（名称/说明/正式动作与流程/保存草稿/发布/退役）；无报错。',
    evidence: [evId('tabCases', 'app-authoring'), shot('R7-16-app-authoring.png')]
  },
  {
    id: 'shared-members', route: '/workbench/shared', status: 'pass',
    short: '成员与身份：36 行，工作台操作员/平台管理员 有效，C8 验收成员多条已停用；「当前具有管理权限」',
    expected: '共享配置默认成员与身份可见、表结构完整',
    observed: 'h1「成员与身份」；人员与执行身份 36 行（工作台操作员 local-operator · 人员 · 平台管理员 · 有效；C8 验收成员 已停用）；用户组/登录账号/身份接入与会话策略；「当前具有管理权限」。',
    evidence: [evId('navCases', 'shared'), shot('R7-07-shared-members.png')]
  },
  {
    id: 'shared-roles', route: '/workbench/shared → tab 角色与授权', status: 'pass',
    short: '角色与授权：角色目录 24 行，平台管理员 系统保护/1项草稿规则/v1 有效，含试算区',
    expected: '角色 tab 可切换、角色目录可见',
    observed: 'aria-current=page；「角色目录」24 行（平台管理员 系统保护 1项草稿规则 v1 有效；C8 字段掩码验收角色已停用）；资源登记、权限与执行条件试算可见。',
    evidence: [evId('tabCases', 'shared-roles'), shot('R7-17-shared-roles.png')]
  },
  {
    id: 'shared-policies', route: '/workbench/shared → tab 执行策略', status: 'pass',
    short: '执行策略：应用业务执行预授权 预授权 ≤ 10000、确认组 ZZ-BLACKBOX-用户组、v1 有效',
    expected: '执行策略 tab 可切换、预授权与试算可见',
    observed: '「应用业务执行预授权」行：预授权 ≤ 10000、确认组 ZZ-BLACKBOX-用户组、v1 有效；新建执行策略、权限与执行条件试算（检查身份/资源/动作/记录归属）。',
    evidence: [evId('tabCases', 'shared-policies'), shot('R7-18-shared-policies.png')]
  },
  {
    id: 'shared-dsh', route: '/workbench/shared → tab dsh 功能开关', status: 'pass',
    short: 'dsh 开关：运行版本 v0.2.3-alpha.2、已应用/已发布 v44、功能配置 11 行、回滚与核对发布可用',
    expected: 'dsh 功能开关 tab 可见版本/功能配置（round6 修复项）',
    observed: '当前运行版本 v0.2.3-alpha.2（官方同渠道最新 0.2.1-alpha.5）、实例应用状态 已应用/已发布 v44/实例应用 v44、功能配置 11 行、回滚全部功能与核对并发布按钮；开启后每 5 秒刷新运行状态。',
    evidence: [evId('tabCases', 'shared-dsh'), shot('R7-19-shared-dsh.png')]
  },
  {
    id: 'shared-history', route: '/workbench/shared → tab 变更记录', status: 'pass',
    short: '变更记录：最近 100 条，2026/11/30 04:24 状态变更/保存/dsh-rollback/发布 记录可见',
    expected: '变更记录 tab 可见审计表',
    observed: '「最近100条变更」表（时间/操作/目标/变更/操作身份），2026/11/30 04:24 起的 状态变更、保存、dsh-rollback、发布 等记录 100 行。',
    evidence: [evId('tabCases', 'shared-history'), shot('R7-20-shared-history.png')]
  },
  {
    id: 'deep-link-url-normalization', route: '6 条深链', status: 'pass',
    short: '最终 document 统一 /workbench、search==""，内部 panel/area 不残留',
    expected: '深链最终 URL 去参、状态由 panel/area 驱动',
    observed: '深链 6 条最终 state.url=http://127.0.0.1:3103/workbench、state.search==""；客户端在 client.tsx:313-331 读取 panel 后 replaceState 删除 panel/area，刷新不泄露内部 id。',
    evidence: ['deep-link-headers.txt', evId('navCases', 'onto'), 'integrations/dsh-workbench/src/client.tsx:313-331']
  },
  {
    id: 'console-clean', route: '全部 20 页', status: 'pass',
    short: 'console.error=0、Runtime.exceptionThrown=0、role=alert 空、无 INVALID_*/读取失败/加载失败',
    expected: '无 JS 运行时错误、无 pageerror、无页面错误条',
    observed: '20 个页面（7 nav + 13 tab）Runtime.consoleAPICalled(error)=0、Runtime.exceptionThrown=0；CSS [role=alert] 空；页面文本无 INVALID_*、读取失败、加载失败。',
    evidence: ['raw-ui7.json#console', 'raw-ui7.json#navCases[*].errors']
  },
  {
    id: 'network-noise', route: '全部 20 页', status: 'pass', severity: 'P3',
    short: '仅 manifest.webmanifest 401 与 /api/remoteConnection/loginUrl 403 的日志噪声（各 40 条）；无 loadingFailed',
    expected: '壳层资源 4xx 不阻断中心页渲染',
    observed: '日志 120 条全部为网络级：manifest.webmanifest 401 与 Manifest fetch 提示各 40 条、/api/remoteConnection/loginUrl 403 40 条；Network.loadingFailed=0。round6 agent-ui.md 已记录为登录后壳层噪声，基线聊天页同样出现。',
    evidence: ['raw-ui7.json#console', 'raw-ui7.json#network']
  },
  {
    id: 'layout-composer-overlap', route: '全部中心页（数据/业务对象/运行/服务/数字员工）', status: 'fail', severity: 'P2',
    short: 'dsh 聊天输入浮层固定覆盖中心页底部：数据目录第 4/5 行、业务对象表格、运行记录徽标、数据服务操作按钮被遮',
    expected: '中心页内容不被聊天浮层遮挡，底部留出浮层安全区',
    observed: '1440×900 下「发消息或创建任务…」输入浮层（约 y=750–890）覆盖内容：数据目录第 4/5 行统计与操作（R7-04）、业务对象记录表（R7-09）、运行记录 复检/已确认提交 徽标（R7-11）、数据服务第 6 行 详情与调用/以旧定义重建（R7-12）、数字员工列表底部（R7-13）。round6 R6-02-data.png 同样存在，属既有布局问题，非本轮回归。',
    evidence: [shot('R7-04-data-catalog.png'), shot('R7-09-data-objects.png'), shot('R7-11-data-runs.png'), shot('R7-12-data-service.png'), shot('R7-13-ai-employees.png'), 'verification/prod-crosscheck-20261127/round6/screens-ui6/R6-02-data.png']
  }
];

const findings = [
  {
    id: 'F1', severity: 'P3', title: '根路由默认落 dsh 空聊天壳，平台首页无 URL 深链',
    detail: 'GET /workbench 无 panel 时渲染 dsh 空聊天（299 字符），平台首页只能点侧边栏进入。workbench-deep-link.mjs 的 panelPattern 只接受 metaontoos-center-*，因此 ?panel=metaontoos-home 不被接受，刷新/分享无法直达首页。round6 已按设计基线接受该行为，本轮标记为 P3 设计缺口而非回归。',
    recommendation: '在 centerPanels 增加 home: metaontoos-home（或让无 panel 的 /workbench 默认 selectPanel(HOME)），使根路径与首页深链一致。',
    evidence: ['integrations/dsh-workbench/src/workbench-deep-link.mjs', shot('R7-01-workbench-root.png')]
  },
  {
    id: 'F2', severity: 'P2', title: 'dsh 聊天输入浮层遮挡中心页底部内容与操作',
    detail: '所有中心页底部内容滚到浮层下方时被遮挡，1440×900 下数据目录统计行、业务对象表格、运行记录徽标、数据服务与数字员工的底部行/按钮被覆盖；round6 截图同样存在，属既有布局缺陷，但会阻碍底部行的视觉核对与点击。',
    recommendation: '为中心页滚动容器补底部安全区（约浮层高度 + 间距），或让浮层在中心页可作为可收起态；至少在 900px 高度下保证表格最后一行与操作按钮可点。',
    evidence: [shot('R7-04-data-catalog.png'), shot('R7-12-data-service.png'), shot('R7-13-ai-employees.png')]
  },
  {
    id: 'F3', severity: 'P3', title: '壳层资源 4xx 日志噪声（manifest 401、remoteConnection 403）',
    detail: '每页约 6 条、共 120 条 Log 级别 error：manifest.webmanifest 401 / Manifest fetch 提示各 40 条，/api/remoteConnection/loginUrl 403 40 条；不阻断渲染（loadingFailed=0），基线页同样出现，round6 已记录。',
    recommendation: '为 /manifest.webmanifest 返回 204/200 或 302，登录后按需调用 remoteConnection；如为预期，可在 UI 侧静默该资源错误。',
    evidence: ['raw-ui7.json#console', 'raw-ui7.json#network']
  },
  {
    id: 'F4', severity: 'P3', title: 'AI 中心「A2A / MCP 连接」为未开放占位',
    detail: '连接 tab 只有「暂未开放」文案（AiHubPage.tsx:16 硬编码），无连接列表/状态/管理入口；非空白、非报错，属产品缺口。',
    recommendation: '后续迭代补连接注册与状态，或在导航中隐藏未开放入口直到有真实连接能力。',
    evidence: [evId('tabCases', 'ai-connections'), shot('R7-14-ai-connections.png')]
  }
];

const pass = checks.filter(c => c.status === 'pass').length;
const fail = checks.filter(c => c.status === 'fail').length;
const blocked = checks.filter(c => c.status === 'blocked').length;
const sev = (s) => findings.filter(f => f.severity === s).length;
const summary = { total: checks.length, pass, fail, blocked, p0: sev('P0'), p1: sev('P1'), p2: sev('P2'), p3: sev('P3') };

const keep = ['R7-00-login-landing', 'R7-01-workbench-root', 'R7-02-platform-home', 'R7-03-onto', 'R7-04-data-catalog', 'R7-05-ai-knowledge', 'R7-06-app-proposals', 'R7-07-shared-members', 'R7-08-data-access', 'R7-09-data-objects', 'R7-10-data-issues', 'R7-11-data-runs', 'R7-12-data-service', 'R7-13-ai-employees', 'R7-14-ai-connections', 'R7-15-ai-tasks', 'R7-16-app-authoring', 'R7-17-shared-roles', 'R7-18-shared-policies', 'R7-19-shared-dsh', 'R7-20-shared-history'];
const shotsDir = path.join(dir, 'screens-ui7');
for (const f of fs.readdirSync(shotsDir)) {
  if (f.endsWith('.png') && !keep.some(k => f === `${k}.png`)) fs.unlinkSync(path.join(shotsDir, f));
}
const present = fs.readdirSync(shotsDir).filter(f => f.endsWith('.png')).sort();

const out = {
  round: 'round7',
  agent: 'verify7-ui',
  generatedAt: new Date().toISOString(),
  target: {
    origin: 'http://127.0.0.1:3103',
    commit: 'c33a3314cf26bd60848adeeda570ccd5d51eb03f',
    commitShort: 'c33a3314',
    commitSubject: 'fix(data): scan all semantic pages for filtered services'
  },
  method: {
    browser: 'Chrome 158.0.8127.37 headless, CDP (Page/Runtime/Network), viewport 1440x900',
    auth: 'GET /metaontoos-platform/auth/dev-login → 303 + Set-Cookie metaontoos_session → /workbench',
    navigation: '每条深链重新导航（8s 超时容忍），等待 readyState complete + 正文稳定 + 加载态消失后取状态与截图；tab 用例均先回到父路由再点击',
    writePolicy: '只读：仅点击导航/tab 等可见元素，未提交任何表单、未发布/激活/执行'
  },
  checks,
  summary,
  findings,
  screenshots: present.map(f => ({ file: `screens-ui7/${f}`, path: shot(f) })),
  evidence: {
    raw: 'raw-ui7.json',
    extract: 'raw-ui7.extract.md（可读版）',
    headers: 'deep-link-headers.txt',
    probe: 'agent-ui-probe.mjs'
  },
  limitations: [
    '生产 401 禁止访问：仅验证 127.0.0.1:3103，未触碰生产。',
    '未执行任何写操作：发布/激活/提交/新建均未触发；在此约束下未发现需要写操作才能继续的页面。',
    '数据运算、插件、自动化任务、更多 等入口不在本轮任务清单内，未点检。',
    'headless 1440×900；首屏 Page.navigate 偶发 CDP 命令超时（页面仍完成加载），已改用 Runtime.evaluate 轮询确认 document 与状态。',
    '聊天浮层遮挡（P2）导致底部长表格行/按钮无法目视逐行核对，但 DOM 文本与行数仍已采集。'
  ]
};
fs.writeFileSync(path.join(dir, 'agent-ui.json'), JSON.stringify(out, null, 2) + '\n');

const row = (c) => `| ${c.id} | ${c.route} | ${c.status === 'fail' ? (c.severity ? `**fail · ${c.severity}**` : '**fail**') : c.status} | ${c.short.replace(/\|/g, '\\|')} |`;
const md = [];
md.push('# MetaOntoOS round7 · 浏览器 UI 复测（verify7-ui）', '');
md.push(`> 目标 \`http://127.0.0.1:3103\` · HEAD \`c33a3314\` · 生成于 ${out.generatedAt} · Chrome 158 headless 1440×900 · 全程只读`, '');
md.push(`**结论：${summary.total} 项检查 → ${summary.pass} 通过 / ${summary.fail} 失败 / ${summary.blocked} 阻塞；P0 ${summary.p0} · P1 ${summary.p1} · P2 ${summary.p2} · P3 ${summary.p3}。**`, '');
md.push('## 1 方法', '');
md.push('- 认证：`GET /metaontoos-platform/auth/dev-login` → `303` + `metaontoos_session`（HttpOnly/SameSite=Strict）→ `/workbench` 200。');
md.push('- 深链：curl 带 cookie 验证 `303 Location`；浏览器侧 6 条深链各导航一次，等待正文稳定与加载态消失后取 URL/正文/截图。');
md.push('- 页面状态：正文长度、`[data-metaontoos-main]`、active nav、错误条（`INVALID_*`/`读取失败`/`加载失败`/role=alert）、console.error、Runtime.exceptionThrown、Network.loadingFailed。');
md.push('- 只读点击导航与 tab；未提交表单、未发布/激活/执行。截图 21 张见第 5 节。', '');
md.push('## 2 逐项检查', '');
md.push('| 检查 | 路由 | 结果 | 观测摘要 |', '| --- | --- | --- | --- |');
for (const c of checks) md.push(row(c));
md.push('', '## 3 失败与发现', '');
for (const f of findings) {
  md.push(`### ${f.id} · ${f.severity} · ${f.title}`, '', f.detail, '', `**建议**：${f.recommendation}`, '', `**证据**：${f.evidence.map(e => `\`${e}\``).join('、')}`, '');
}
md.push('## 4 控制台与网络', '');
md.push('- 20 个页面 `console.error` / `Runtime.exceptionThrown` 均为 0；无 `INVALID_*`、`读取失败`、`加载失败`、`role=alert` 错误条。');
md.push('- 日志噪声：`manifest.webmanifest` 401 与 Manifest fetch 提示各 40 条、`/api/remoteConnection/loginUrl` 403 40 条（共 120 条），`Network.loadingFailed=0`，round6 已记录为登录后壳层噪声。');
md.push('- 深链服务端 303（见 `deep-link-headers.txt`），浏览器最终统一为 `/workbench`、query 为空；客户端 `client.tsx:313-331` 在读取后 replaceState 清除 `panel`/`area`。', '');
md.push('## 5 截图', '');
for (const s of present) md.push(`- [${s}](${shot(s)})`);
md.push('', '## 6 边界与未覆盖', '');
for (const l of out.limitations) md.push(`- ${l}`);
md.push('', '## 7 机器可读明细', '');
md.push('`checks[]`（id/route/status/observed/expected/evidence）、`summary`、`findings[]` 见 `agent-ui.json`；原始抓取见 `raw-ui7.json` 与 `raw-ui7.extract.md`。');
fs.writeFileSync(path.join(dir, 'agent-ui.md'), md.join('\n') + '\n');
console.log(JSON.stringify({ summary, screenshots: present.length, findings: findings.map(f => `${f.id} ${f.severity}`) }));
