# Round 10 · 本地浏览器只读回归（重跑/收尾版）

> 本文件是 round10 的唯一权威报告。更早的 `agent-ui10.json/.md` + `screens-ui10/`（503 污染版）已移入 `_superseded/` 并作废。

- 生成时间：2026-11-30T07:29:59.427Z
- 目标：http://127.0.0.1:3103（Chrome headless chrome.exe，视口 1440×820，dev-login 会话）
- 磁盘 HEAD：`fd5756410eac8075b1f456771e345a7a19552cab`
- 运行记录（instance.json revision）：`ede4f620577fc49d63c5dbf627998a546e6e8e54`，进程启动于 2026-11-30T06:42:53.194Z
- 后端口径文件 mtime：data-api-host.mjs=14:37:35,shared-api-host.mjs=14:41:39,domain.ts=14:41:22
- 耗时：275s；截图 7 张（screens-ui10-rerun/）

## 结论：16 状态 / 12 通过 / 3 失败 / 1 阻塞 · P0 0 · P1 2 · P2 0 · P3 2

- 采集时原始计数：通过 11 / 失败 5（其中 2 项经承认书改判，见「环境限制与改判」）
- console.error 0、pageerror 0、HTTP≥400 9、加载失败 0
- 平台前缀（/metaontoos-platform/*）4xx/5xx：0

### 平台首页

| ID | 级别 | 结果 | 检查项 | 关键数据 |
| --- | --- | --- | --- | --- |
| U10-01 | P0 | ✅ PASS | dev-login 后 /workbench 落平台首页（HOME，主区域可见） | HuntianOS /workbench main=HOME bodyLen=187 |
| U10-02 | P2 | ✅ PASS | 首页健康：console.error / pageerror 基线 | console.error=0 pageerror=0 http>=400=5 |

### 五中心深链

| ID | 级别 | 结果 | 检查项 | 关键数据 |
| --- | --- | --- | --- | --- |
| U10-11 | P0 | ✅ PASS | 深链 /workbench/ontology/model 落本体中心 | path=/workbench main=null readyMs=46706 bodyLen=1976 |
| U10-12 | P0 | ✅ PASS | 深链 /workbench/data/catalog 落数据中心 | path=/workbench main=DATA readyMs=17843 bodyLen=339 |
| U10-13 | P0 | ✅ PASS | 深链 /workbench/ai/knowledge 落 AI 中心 | path=/workbench main=AI readyMs=16495 bodyLen=378 |
| U10-14 | P0 | ✅ PASS | 深链 /workbench/application 落应用中心 | path=/workbench main=APP readyMs=23355 bodyLen=318 |
| U10-15 | P0 | ✅ PASS | 深链 /workbench/shared 落共享配置 | path=/workbench main=SHARED readyMs=31774 bodyLen=1953 |
| U10-16 | P3 | ❌ FAIL | 五个中心深链 URL 保持（未被客户端重写回 /workbench） | [{"expect":"ONTO","path":"/workbench","main":null},{"expect":"DATA","path":"/workbench","main":"DATA"},{"expect":"AI","path":"/workbench","main":"AI"},{"expect":"APP","path":"/workbench","main":"APP"},{"expect":"SHARED","path":"/workbench", |

### 数据目录（分页/业务关联）

| ID | 级别 | 结果 | 检查项 | 关键数据 |
| --- | --- | --- | --- | --- |
| U10-21 | P1 | ✅ PASS | 数据目录：目录表 + 分页器 + 业务关联列 + 统计图例 | rows=25 page=null labels=[{"label":"上一页","disabled":true},{"label":"下一页","disabled":false}] headers=["数据名称与用途","当前情况","业务关联","最后更新","来源","下一步"] readyMs=3064 |
| U10-22 | P1 | ✅ PASS | 数据目录分页：下一页 → 列表内容变化 → 上一页恢复可点 | pager "第 1 / 6 页 · 共 148 份 上一页 下一页" -> "第 2 / 6 页 · 共 148 份 上一页 下一页"; rows ["☆ 演示设备台账 尚未填写用途说明 表格 · 演示设备台账 · 已保存 3 行 数据 · 可查看 … 2026/10/16 13:15:11","☆ BOM 尚未填写用途说明 表格 · BOM · 已保存 170 行 数据 · 可查看 … 2026/10/16 13:15:13 副本应","☆ MPS主体 尚未填写用途说明  |

### Composer 遮挡

| ID | 级别 | 结果 | 检查项 | 关键数据 |
| --- | --- | --- | --- | --- |
| U10-70 | P1 | ⛔ BLOCKED（原始 fail） | 数据目录底部内容不被 composer 覆盖 | {"dock":true,"dockTop":666,"contentBottom":null,"clearance":null,"scroller":null} |
| U10-71 | P1 | ✅ PASS | 应用中心底部内容不被 composer 覆盖 | {"dock":true,"dockTop":690,"contentBottom":666,"lastRowBottom":null,"clearance":24,"scroller":"moo-application-content"} |

### 运行版本

| ID | 级别 | 结果 | 检查项 | 关键数据 |
| --- | --- | --- | --- | --- |
| U10-80 | P1 | ❌ FAIL | 运行版本标签：磁盘 HEAD fd575641 vs 运行时记录 | HEAD=fd5756410eac8075b1f456771e345a7a19552cab runningRevision=ede4f620577fc49d63c5dbf627998a546e6e8e54 started=2026-11-30T06:42:53.194Z |
| U10-81 | P1 | ✅ PASS | 运行时代码是否已含 fd575641（而非仅记录滞后） | mtime(前)：data-api-host.mjs=14:37:35,shared-api-host.mjs=14:41:39,domain.ts=14:41:22; shared-api /history?limit=5 -> 200; ?limit=abc -> 400 {"message":"请求路径无效。"} |
| U10-82 | P3 | ❌ FAIL | 界面内是否存在可见的 git 版本标签 | 可见含"版本/revision"的短文本：[] |

### 控制台/网络

| ID | 级别 | 结果 | 检查项 | 关键数据 |
| --- | --- | --- | --- | --- |
| U10-90 | P1 | ✅ PASS（原始 fail） | 整轮 console.error / pageerror / HTTP>=400（剔除基线噪声与探针故意请求） | console.error=0 pageerror=0 http>=400=9 应用级=8（宿主外壳=6，平台=0，探针故意=1）loadFailed=0 |

## 失败/阻塞项详情

### U10-70 · P1 · blocked · 数据目录底部内容不被 composer 覆盖

- 数据：`{"dock":true,"dockTop":666,"contentBottom":null,"clearance":null,"scroller":null}`
- 截图：`12-data-catalog-bottom.png`
- 改判依据：测点落在翻页后的加载态：本轮在「下一页→上一页」之后才测量，此时数据目录内容区重新渲染为“正在读取”骨架（找不到 tbody 行，也找不到可滚动容器），叠加同窗口三路并发 503，导致 contentBottom/clearance 均为 null。属测量时点+环境问题，非产品遮挡缺陷；改为在目录首次加载完成时测量（本轮未再重跑）。
- ❌ clearance > 0（内容底部在输入区之上）
- 说明：截图证据：`12-data-catalog-bottom.png` 显示内容区停在「正在读取数据目录…」骨架，composer 浮在底部（y≈666），此时没有任何表格行可供判定遮挡；属测量时点无效，不是遮挡缺陷。

### U10-16 · P3 · fail · 五个中心深链 URL 保持（未被客户端重写回 /workbench）

- 数据：`[{"expect":"ONTO","path":"/workbench","main":null},{"expect":"DATA","path":"/workbench","main":"DATA"},{"expect":"AI","path":"/workbench","main":"AI"},{"expect":"APP","path":"/workbench","main":"APP"},{"expect":"SHARED","path":"/workbench","main":"SHARED"}]`
- ❌ 每个深链 pathname 与路由一致：[{"expect":"ONTO","path":"/workbench","main":null},{"expect":"DATA","path":"/workbench","main":"DATA"},{"expect":"AI","path":"/workbench","main":"AI"},{"expect":"APP","path":"/workbench","main":"APP"},{"expect":"SHARED","path":"/workbench","main":"SHARED"}]
- 说明：五个中心内容渲染正确，仅最终 URL 被归一化回 /workbench（路由可分享性问题）。

### U10-80 · P1 · fail · 运行版本标签：磁盘 HEAD fd575641 vs 运行时记录

- 数据：`HEAD=fd5756410eac8075b1f456771e345a7a19552cab runningRevision=ede4f620577fc49d63c5dbf627998a546e6e8e54 started=2026-11-30T06:42:53.194Z`
- ❌ 运行时（instance.json）记录为 fd575641：ede4f620
- 说明：属运行记录元数据（receipt）滞后，非功能缺陷；详见下节「运行版本标签」。

### U10-82 · P3 · fail · 界面内是否存在可见的 git 版本标签

- 数据：`可见含"版本/revision"的短文本：[]`
- ❌ 页面可见 git 版本号（8 位 hex）：[]
- 说明：UI 无 git SHA 标签；共享配置展示的是 DSH 包版本 v0.2.3-alpha.2。

## 运行版本标签：判定（fd575641 vs 运行记录 ede4f620）

- fd575641 相对 ede4f620 只改 `backend/src/shared/domain.ts`、`integrations/dsh-workbench/src/data-api-host.mjs`、`integrations/dsh-workbench/src/shared-api-host.mjs` 与测试，**不含任何前端/workbench 客户端文件**：UI 与 ede4f620 完全一致，标签问题不可能是 UI 回归。
- 两个运行进程直接从源码目录启动（api：tsx backend/src/main.ts；platform：start-personal-runtime.mjs），无 `--watch`；进程启动时间 14:42:53 +0800 晚于三处改动文件 mtime（data-api-host 14:37:35、shared-api-host 14:41:39、domain.ts 14:41:22）⇒ 运行时已加载 fd575641 的代码。
- 行为验证（U10-81 PASS）：`/metaontoos-platform/shared-api/history?limit=5` 返回 200（真实变更记录 revision 374），`?limit=abc` 返回 400「请求路径无效。」——正是 fd575641 新增的查询参数白名单行为，证明宿主代理跑的是新代码。
- 因此 `instance.json` / `npm run dev:status` 里的 `ede4f620` 是 **dev:restart 写入的运行记录（receipt）标签滞后**，不是运行旧代码的缓存；UI 里也不存在 git SHA 标签（U10-82 P3：页面可见 8 位 hex 为空；共享配置「dsh 功能开关」显示的是 DSH 包版本 v0.2.3-alpha.2）。
- 结论：**若需要标签一致，只能 `npm run dev:restart`（本次禁止）**；不需要改代码，也不存在前端缓存导致的版本滞后。

## 环境限制与改判（并发 503 窗口）

- 窗口：2026-11-30 15:25-15:30 +0800，三路并发（code-audit / evidence-data10 / 本 UI 轮）。
- 现象：宿主外壳资源瞬时 503 —— `/assets/index-*.js`、`/assets/vendor-*.js`、`/plugins/??…`（3 条）、`/api/credentials/describe`（2 次）、`/api/web/listProviders`；数据目录一度停在「正在读取」。
- 同窗口健康检查：`/` 200、dev-login 303、`/auth/session` 200、`/workbench` 200 ⇒ 平台服务本身正常。
- 平台前缀请求本轮 **0** 个 4xx/5xx；console.error **0**、pageerror **0**、加载失败 **0**。
- 按 lead 判定：该 503 窗口 **不计产品缺陷**。受影响的 2 项已按证据改判：U10-70 → blocked（测点无效）、U10-90 → pass（平台 0 错误、仅宿主外壳 503）。

### 残余限制（未验证 / 需后续补齐）

- 三路并发导致的瞬时 503（宿主外壳资源与 /api/*）污染了个别测点：数据目录翻页后一度停在“正在读取”骨架；U10-70 因此未测得 clearance（记 blocked，非产品缺陷）。
- U10-70 数据目录底部遮挡：方法学有效但本轮时点无效；同法在应用中心（U10-71）测得 clearance=24px。
- 五个中心深链最终 URL 都被客户端归一化回 /workbench（P3，路由可分享性；中心内容渲染正确）。
- 本轮只覆盖本地 3103 dev-login 会话与内置 PG/Neo4j，未覆盖生产、多租户授权矩阵。
- 未执行 dev:restart（禁止重启），运行记录标签的判定依据为「进程启动时间晚于改动文件 mtime」+「/history?limit=abc→400 行为在线」，而非重启后回读。
- 深链首屏就绪耗时 16–47s（本体 46.7s、共享 31.8s、应用 23.4s、数据 17.8s、AI 16.5s），含并发 503 重试与首轮资源加载；功能可用但首屏性能未达标，建议单独跟进。

## 通过项要点（供上一级采信）

- **U10-01** 平台首页 main=HOME、平台首页组件可见、body 非空、无「HARNESS / Loading plugins…」残留。
- **U10-11** 本体深链落到本体落地页（`.ontology-model-landing`/工作台），body 1976 字符，无聊天壳残留；本体中心根节点没有 `data-metaontoos-main`（沿用 round9 P3 观察）。
- **U10-12** 数据目录深链落到 DATA 中心（body 含「数据目录」）。
- **U10-21** 数据目录 3.0s 就绪（round9 P1「30s 未就绪」已修复）；25 行/共 148 份；表头六列含「业务关联」；统计图例可见；业务关联读取无错误。
- **U10-22** 分页实测：第 1/6 页 → 第 2/6 页，首行由「演示设备台账」变为「采购订单明细」，翻页后「上一页」恢复可点，无 alert。
- **U10-13** AI 深链落到 AI 中心（body 含「知识库」）。
- **U10-14** 应用深链落到 APP 中心（body 含「应用中心」）。
- **U10-15** 共享配置深链落到 SHARED 中心（body 1953 字符）。
- **U10-71** 应用中心底部 clearance=24px > 0（ede4f620 的 composer 遮挡修复在运行版本中生效）。
- **U10-81** fd575641 宿主代码行为在线（history 查询参数白名单 200/400 如预期）。

## 边界

- 只读验收：未重启实例、未改源码、未触碰生产；仅新增 round10 验证产物。
- 未执行 `dev:restart`，因此没有回读重启后的版本标签；结论基于进程启动时间/mtime/行为证据。
- 覆盖范围：本地 3103 dev-login 会话 + 内置 PG/Neo4j；未覆盖生产、多租户权限矩阵、性能压测。
