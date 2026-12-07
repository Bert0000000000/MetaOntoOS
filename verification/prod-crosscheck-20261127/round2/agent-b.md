# MetaOntoOS 工作台 UI/E2E 巡查 · agent-b（独立结论）

- 时间：2026-11-30 01:00–01:25 CST（本地固定实例，未重启、未改代码）
- 环境：`http://127.0.0.1:3103`，一键登录 `/metaontoos-platform/auth/dev-login`（303 → `/workbench`，种 `metaontoos_session`，HttpOnly/SameSite=Strict）
- 生产：`https://192.144.136.178` 会话已过期，仅做匿名探测：`/metaontoos-platform/` → **401**，`/login` → 200。**未猜密码、未做任何写操作**。
- 采集：Playwright（`playwright-core@1.56.0`，仓外安装，仓库零改动）+ 系统 Chromium，1920×1080。
- 结果：**58 项**（pass 44 / fail 11 / blocked 3），截图 **79 张** 在 `screens-b/`，明细 `agent-b.json`。

## 0 结论摘要

| 判定 | 数量 | 说明 |
| --- | --- | --- |
| pass | 44 | 侧栏 9 入口、数据中心 7 个 tab + 目录全部交互、资产详情 5 标签、本体列表/工作台/草稿、应用中心两标签、共享配置 7 子页、AI 中心四区、自动化任务空态、官网首页 |
| fail | 11 | 3 类：宿主运行时 403/405（D1/D2/D4）、会话面无登录/登出入口（D6）、SPA 深链接 404（A09）、侧栏「更多」死入口（C23）、mapping/coverage 偶发 503（D3）、目录与详情口径不一致（D5） |
| blocked | 3 | 需人工复核：本体工作台「规则与取值/数据预览」标签是否条件渲染（C03）、上传识别的「识别候选审核」面板自动化未捕获（C04）、插件「已安装」列表渲染时序（C21） |

**没有发现**：白屏、页面崩溃、重复提交、控制台未捕获异常（`window.onerror`/unhandled rejection 全程 0）、表单静默提交成功、数据被误改。
**观察到但非缺陷**：`ws://127.0.0.1:9230/ingest` 403（遥测端点，环境限制）；数据接入页遗留验收数据「验收：C5质量来源-1795646013473」「本地初始化验收（临时来源）」——测试数据未清理，建议验收前清理。

## 1 缺陷清单（按严重度）

### D1（high）启动期宿主 API 403 + accountUi 服务未挂载
- 复现：打开 `/workbench` → Console/Network
- 现象：`403 POST /api/remoteConnection/status`、`403 POST /api/web/listProviders`；控制台 `[session-status] Reminders could not be synchronized… RemoteError: 该会话流未获准访问。`；`web boot: warning: 1 entry did not activate @deepseek-ai/dsh-client-ui-account-notifications: pending (waiting for service: accountUi)`
- 影响：每次加载必现；`accountUi` 缺失可解释 D6（无账户菜单/无登出入口）
- 证据：`screens-b/A01.png`、`agent-b.json#D1`

### D6（medium）无登录引导、无登出入口
- 无 Cookie 打开 `/workbench` → **静默落到官网营销页**（`HuntianOS`），无「会话已过期/请登录」提示（`A04-nosession.png`）
- 会话内页面无任何「退出/登出/注销」按钮；`GET /metaontoos-platform/auth/logout` → **405**，`/auth/signout` → **404**
- 验收项「登录/登出/会话过期」只有登录（dev-login）可用

### A09（medium）SPA 深链接 404
- `GET /workbench/zz-nonexistent-20261130` → **HTTP 404**（curl 复核），浏览器 `net::ERR_HTTP_RESPONSE_CODE_FAILURE`
- 影响：任何非 `/workbench` 的深链接/刷新都会拿到裸 404，无产品内错误页

### D4（medium）发布前影响摘要把内部 405 透传给用户
- 现象文案：`影响摘要读取失败：当前个人工作台请求无法完成，请重试。。发布前请到数据中心核对映射运行与应用动作。`
- 内部为 `PERSONAL_RUNTIME_UNAVAILABLE`（405）被直接翻译成「请重试」；且出现**双句号**
- 证据：`C05-new-ontology-validate.png`

### D3（medium）`mapping/coverage` 偶发 503，无降级提示
- 数据目录切换「状态=启用」时出现 `503 GET /metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=…`
- 连测 5 次均 200，**未复现**（confidence 0.5）；失败时「业务关联」列静默显示「—」，无重试/降级提示

### C23（medium）侧栏「更多」死入口
- `button[aria-label="更多"]` 点击后 H1 仍为「自动化任务」，`[role=menu]` 为空 —— 无菜单、无跳转、无反馈

### D2（medium）`/api/experimental-inspector/bootstrap` 405
- 每次加载必现 `405 GET`，开发态路由未注册仍被调用，常驻 4xx 噪音

### D5（low）目录「业务关联」列与详情口径不一致
- 「演示设备台账」目录行显示「—」，详情「业务关联」显示「影响分析 2 次映射 · 13 项消费者」，统计卡显示「本体引用 2 项来源绑定」
- 需产品确认列语义（对象映射 vs 来源绑定）；同义即为展示不一致

### A08（medium）无登出接口（见 D6）

## 2 分模块结果

### 2.1 工作台框架 / 登录（A01–A11）
| id | 结论 | 关键证据 |
| --- | --- | --- |
| A01 | pass | dev-login → `/workbench`（281ms），侧栏 6/6 中心入口渲染，`metaontoos_session` HttpOnly+SameSite=Strict |
| A02 | pass | `title=HuntianOS`，composer 占位「发消息或创建任务，/ 调用指令，@ 文件或对话」，模型 `DeepSeek-V4.1-Flash` |
| A03 | pass | 侧栏 280px → 收起 56px → 展开 280px（按钮 aria 从「收起侧边栏」变「打开侧边栏」） |
| A04 | pass(带缺陷) | 无 Cookie 落官网营销页，无过期提示 → 见 D6 |
| A05 | pass | dev-login `opaqueredirect`（CDP 不暴露 303），落地可用 |
| A06 | pass(设计边界) | 页面内直连宿主 API → 405 `PERSONAL_RUNTIME_UNAVAILABLE` / 403「该会话流未获准访问」，符合 ADR |
| A07 | pass | `/api/session*` 405，同样属宿主边界，不能据此判断登录态 |
| A08 | fail | 无登出入口 → 见 D6 |
| A09 | fail | 深链接 404 → 见 A09 |
| A10 | pass | 官网首页 6 个 H1/H2 区块、导航可点 |
| A11 | fail | 4xx 汇总 = D1+D2（无 5xx） |

### 2.2 数据中心（B01–B26，含修复后的复测）
- **B01 数据目录** pass：概览「138 份可访问的数据 / 114 个来源数据集 / 13,604 条已保存记录」，8 个入口，表头 6 列，首屏 26 行
- **B02 四个筛选** pass：`asset-status=启用` → 134 份（其余筛选计数不变，说明只有状态生效）
- **B03 搜索** pass：「设备」5 行（1/1 页）；`zz-no-such-0001` → 0 行 + 空态「没有符合条件的数据」+ 分页隐藏；清空回 138
- **B04 分页** pass（**首轮误判已纠正**）：1/6 → 2/6 首行 6 列内容均不同；6/6 时「下一页」disabled；6→5→6 正常
- **B05 刷新目录** pass：仍 1/6、25 行，无错误文案
- **B06 视角切换** pass：最近使用 8 / 我负责的 25 / 已收藏 0（空态）/ 全部数据 25，`aria-pressed` 同步
- **B07 收藏** pass：`aria-pressed` false→true，「已收藏」视角 1 行，取消后 false
- **B08 资产详情** pass：H1=演示设备台账，返回数据目录、保存新版本、编辑配置齐全，5 标签，记录表 4 行
- **B10 业务关联** pass：「影响分析 2 次映射 · 13 项消费者」，只读遍历说明清晰
- **B11 检查问题** pass：`object-excel-demo-workshop-1015 · 预检 · 2 项问题 · 2026/11/27 07:45:43 · 第 2 行 DUPLICAT…`
- **B12 更新记录** pass：首次保存 2026/10/16 13:15:11、配置修订 0
- **B13 来源与使用** pass：来源文件、工作表、资产类型、状态
- **B15 返回数据目录** pass：1/6、25 行
- **B16 关联业务对象** pass：整页「关联业务对象」，四步「1 来源版本 → 2 已发布类型 → 3 主键与字段转换 → 4 保存预检」，含「刷新映射依据」
- **B17 添加数据向导** pass：4 步（选择来源/预览内容/数据用途/核对保存），来源=Excel·CSV / 已授权业务接口，未选文件时「预览内容」**disabled**（4 个文件上限、单文件 8 MiB）
- **B18 查看待处理** pass：跳转后 `aria-current=待处理`
- **B20–B25 六个 tab** 全部 pass，`aria-current` 正确：
  - 数据接入：文件上传 / 添加业务连接 / 刷新；「当前数据网络尚未批准任何 HTTP 目标…需先获批」
  - 业务对象：本体权威存储·已就绪，已发布版本 `local-ontology · snapshot-5 · 当前生效`，对象关系分页 10/20/50
  - 待处理：「需要处理 2 / 已解决 14」，数据更新未完成（9 次来源更新失败，上一成功版本仍可查看），破坏性结构变更说明完整
  - 数据运算：创建快照 / 列式快照 5 / 计算定义 1；来源类型 资产·数据集·映射结果
  - 运行记录：通知收件箱 未读 5、定时同步计划、调度执行；`notifications.staleCheck.enabled=false` 明确说明不自动产生过期通知
  - 数据服务：已发布服务与契约 9、新建草稿、引擎状态；「F5 旧语义物料服务…已停用 · 修订 1」
- **B26** fail：4xx/5xx 汇总（见 D1/D2/D3）

### 2.3 本体中心（C01–C05）
- **C01 本体列表** pass：H1=本体列表，「生效版本 snapshot-5 · 修订 6 · 共 34 个本体对象」，工具 上传文档识别/新建本体/刷新/筛选本体
- **C02 只读发布态** pass：版本条「已发布 · 只读」，保存草稿/发布校验/发布版本 disabled；新建版本/返回本体列表 enabled（合理）
- **C03 blocked**：属性 1723 字、关联语义 1276、关系 1459、动作与编排 739、数据源绑定 4583、版本 1645；「规则与取值」「数据预览」未出现，待人工判定条件渲染
- **C04 blocked**：自动化未捕获「识别候选审核」面板（无 dialog、无 `input[type=file]`），此前人工探索可见该面板与已有识别任务，需人工复核
- **C05 pass**：「新建本体」→ 新建草稿工作区「版本 1 · 草稿 · 未保存 / 本体对象 0 / 创建第一个业务对象 / 查看草稿箱 0」；**未保存到服务端，未影响 active 模型**
- 另：发布链路出现 D4 文案

### 2.4 应用中心 / 共享配置 / AI 中心 / 其他
- **C06 应用中心** pass：H1「提案、人工确认与执行」，「业务提案」`aria-pressed=true` /「应用编排」false，两标签各约 375 字（内容偏薄）
- **C10–C16 共享配置 7 子页** 全 pass，H1/H2 正确：
  - 角色与授权（角色目录 / 资源登记 / 权限与执行条件试算，7 控件）
  - 执行策略（执行策略 / 权限与执行条件试算）
  - 凭据引用（凭据引用 / 引用范围检查）
  - 公共参数（平台公共默认值 / 中心覆盖草稿）
  - 品牌与外观（工作台品牌）
  - dsh 功能开关（版本与更新 / 实例应用状态 / 功能配置）
  - 变更记录（最近100条变更，4636 字）
  - 侧栏恒定 8 项 + 底部「当前具有管理权限」
- **C20 AI 中心** pass：数字员工 435 字、知识库 523 字、A2A / MCP 连接 77 字（近乎空态）、任务与测评可达；`nav.moo-employee-areas` 四区切换正常
- **C21 插件** blocked：发现 tab 空态「还没有插件索引 / 添加一个插件索引…/ 添加索引源」正常；已安装 tab 正文仅 28 字（疑渲染时序），需复测
- **C22 自动化任务** pass：空态「没有已开启的自动化任务」+ 推荐「每日简报（工作日 9:00）」「每周回顾」
- **C23「更多」** fail：死入口
- **C24** fail：4xx 汇总（D1/D2）

## 3 未覆盖 / 限制（如实标注）
1. **生产全量**未做：会话过期，`/metaontoos-platform/` 401。按指示不猜密码、不写生产。
2. **无权限页面**未做：本地只有一个账号（`0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e`），无第二身份可构造 403。
3. **上传识别真实流程**未跑：需要 `.xlsx/.csv` 素材与写入，超出「不导入数据」约束；只验证了入口与已有识别任务展示。
4. **发布/激活/删除/导入**全部未提交：所有写入类表单只到校验/只读态为止；本轮唯一副作用是一条**未保存**草稿（内存态，刷新即弃）。
5. 表单校验深度有限：共享配置各页只验证渲染与控件存在，未逐字段提交非法值（时间约束，父代理已要求收敛）。

## 4 复现命令（仓外工具，仓库零改动）
```powershell
cd D:\Hermes\Runtime\MetaOntoOS\pw-tools
node part1.mjs   # A+B 段：壳层 + 数据中心 26 项
node part2.mjs   # A 段：登录/会话/错误态 8 项
node part3.mjs   # C 段：本体/应用/共享/AI 18 项
node gen.mjs     # 合并 + 人工复判 → verification/prod-crosscheck-20261127/round2/agent-b.json
```
产物：`agent-b.json`（58 项，字段 id/severity/area/page/url/action/expected/actual/console/network/screenshot/repro/confidence/status/evidence/note）、`agent-b.md`（本文件）、`screens-b/`（79 张 PNG）。
