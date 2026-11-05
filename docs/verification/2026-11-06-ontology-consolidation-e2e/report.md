# Phase 1 退出补证：隔离环境本体中心端到端浏览器走查（2026-11-06）

分支 `feat/ontology-consolidation-p1`（本记录基于 HEAD `dcb2be41` 工作树）。**结论：Phase 1 退出条件「隔离环境完成 打开含 sections 模型 → 编辑对象/属性 → 校验 → 发布新版本 → 消费者读到新版本 → activateModel 回退」已用真实浏览器达成**（认证边界为 loopback 协议 fixture，见下标注）；另有服务层分级证据 `kernel-chain.json` 交叉印证。

> **本机等价验收**：认证边界为 loopback GoTrue **测试协议 fixture**（账号/会话只落一次性 PostgreSQL 库），不代表企业 SSO/生产 GoTrue；**本体链路全部真实**（真实隔离 PostgreSQL + 真实隔离 Neo4j namespace + 真实后端 + 真实 UI/Playwright）。固定实例 3103/3104、固定 Supabase/固定 PG、`metaontoos_local`/`local-ontology` 零重启零写入。

## 1 环境与命令（隔离，未触碰固定实例）

| 项 | 值 |
| --- | --- |
| 后端 | `http://127.0.0.1:3567`（临时 config `.local/phase3/e2e/api-config.json`；一次性库模式） |
| 平台宿主 | 官方 dsh 隔离实例 `http://127.0.0.1:3568`（`DSH_HOME=integrations/dsh-workbench/.local/phase3-e2e/home`；构建 `build.mjs --platform --client-only` → `.local/phase3-e2e/plugin`） |
| 认证 fixture | `http://127.0.0.1:3569`（`.local/phase3/e2e/fake-gotrue.mjs`，**测试协议桩，非产品代码**；账户 bootstrap 与 session 均落一次性库） |
| PostgreSQL | 一次性库 `metaontoos_personal_ai_b93ac3b613`（45 迁移；运行结束 drop） |
| Neo4j | 隔离 namespace `p1-e2e-b93ac3b613`（运行结束清空） |
| 模型种子 | `.local/phase0/kernel/active-definition.json`（Phase 0 只读导出）→ v22 published/active + v23 draft |

```bash
node .local/phase3/e2e/run-e2e.mjs            # 主证据：一次性库+隔离 namespace+fixture 认证+dsh+Playwright 全链路
node .local/phase3/e2e/run-kernel-chain.mjs   # 分级证据：服务层内核链路（真实 PG/Neo4j，仅认证边界 fake authorizer）
node .local/phase3/e2e/diagnose.mjs           # 早期认证边界诊断（503 IDENTITY_UNAVAILABLE / 401 UNAUTHORIZED）
node .local/phase3/e2e/cleanup-orphan.mjs     # 兜底：异常中断时 drop 一次性库与隔离 namespace
```

产物：`report.json`（浏览器主证据）、`e2e-summary.json`（编排/清理）、`kernel-chain.json`（服务层链路）、`browser-console.json`（console/network 记录）。

## 2 浏览器主链路证据（真实 Playwright，9/9 checks passed）

| # | 验收点 | 证据 | 截图 |
| --- | --- | --- | --- |
| 1 | 隔离平台经 fixture 登录进入 | account mode；`01-platform-home-signed-in.png` | ✓ |
| 2 | 唯一本体工作台目录：v22 已发布 active + v23 草稿 | 目录文本 `版本 22 · 修订 23 / 已发布 · 当前生效`、`版本 23 · 修订 1 / 草稿` | `02-ontology-landing-directory.png` |
| 3 | 打开 v22：六个业务页、对象九页签；sections 与 typed core 一致 | active v22 digest `1d08fce5…994c`，33 对象/38 关系/211 属性，sections `[source, snapshot]` | `03-workbench-v22-objects.png`、`03-page-*.png`、`04-releases-page-v22.png` |
| 4 | 编辑属性 → 经 UI `saveModel` 成功落盘 | 命令体 **235,418 B**（旧 64 KiB 上限下正是它被 413 挡下，见 §4）；HTTP **200**；v23 revision **1→2**；digest `a3e09e0b…9677`；sections 仍 `[source, snapshot]`；typed=section=**212** 属性；编辑说明在 sections 中回读一致 | `05-v23-property-saved.png` |
| 5 | 发布校验 | 内核 `checkModel`：`校验通过 绑定修订 2`，issues `[]` | `06-publication-check-passed.png` |
| 6 | 发布 v23：active 切换、sections 保留 | `publishModel` 命令体 154 B → 200；active v23 revision **3**，digest 与保存草稿一致 `a3e09e0b…9677`，212 属性 | `07-publish-confirm-dialog.png`、`08-published-v23.png` |
| 7 | 消费方读取新版本 | 星图首页 live source：`GET /models/active` → v23 rev3（33 对象/**212 属性**）；页面 stat 文本 `#stat-objects=33`、`#stat-properties=212` | `09-consumer-star-map-v23.png` |
| 8 | `activateModel` 回退 v22 | 命令体 141 B → 200 `state=committed` receipt revision **23**；active 回 v22 rev23 digest `1d08fce5…994c`（与种子一致）、**不新增修订**；消费方重新加载首页读 v22 rev23（211 属性） | `10-consumer-star-map-rollback-v22.png` |
| 9 | 可选：`#ontology-object=` 深链接 | 只设置对象选择；未先打开模型版本时仍停留在版本目录 → 记为 **Phase 3 深链接浏览器走查项**，非 Phase 1 门禁 | `11-object-deep-link-landing.png` |

网络/页面健康：`failedResponses: []`、`pageErrors: []`、`consoleErrors: []`；三条命令响应均 200。命令体大小：save 235,418 B / publish 154 B / activate 141 B。

已知测试边界（非产品失败）：星图 live snapshot 在首页加载时读取，**active 指针回退后没有 push 失效契约**，需重新加载首页才读回 v22——本证据以「回退后重新加载首页」记录。数据中心消费者影响分析接口为 Phase 1 预留契约，发布核对显示「尚未接入」，未伪造影响数字。

## 3 分级证据：服务层内核链路（`kernel-chain.json`）

独立一次性库 + 隔离 namespace（`p1-e2e-572585deec`，运行后已 drop/清空），真实 `PlatformKernelService`/`OntologyKernelService` + 真实 Neo4j 存储，仅认证边界为 fake authorizer（与后端单测同形）：

- 种子 v22 active：33/38/211，digest `f403e55f…9a41`；
- `saveModel` v23（`restoreWorkbenchModel`→`projectWorkbenchModel`，与 UI 保存同构）：committed rev1，sections 保留，属性 211→212；
- `checkModel` valid、`publishModel` committed rev2 → active v23；
- 消费方 `catalog` 读到 v23 active（typed=section=212）；
- `activateModel` v22：active digest 与种子一致、无新修订、同 operationId 幂等重放返回同一 receipt。
- 清理：`databaseDropped:true`、`namespaceDropped:true`、`fixedInstanceTouched:false`。

## 4 期间发现并修复的产品缺陷：宿主代理 64 KiB 命令体上限

- **现象**：Phase 1 前端 `prepareModelCommand` 上限 64 KiB→256 KiB（Task 1.1）、后端 `controller.ts semanticCommand` 接受 256 KiB，但平台宿主代理 `integrations/dsh-workbench/src/semantic-api-host.mjs:192-193` 仍以 **65536 B** 拦截 `command`/`model-check` 请求体。真实 sections 模型命令体 235,430 B → **413**，保存被挡在后端之前（修复前迭代实测：浏览器 console `413 Payload Too Large`、`/commands` 响应 413、请求体 235,430 B）。
- **修复**：Lead 提交 `dcb2be41 fix(host): allow the backend 256 KiB kernel command envelope`，命令体上限统一 256 KiB 并补 `test/semantic-api-host.test.mjs`（200 KiB 信封转发成功、>256 KiB 才 413，20/20 pass）。
- **修复后验证**：本次浏览器 UI 保存 235,418 B → **200**，v23 revision 1→2、sections/typed core 一致（§2 第 4 项）。

## 5 清理记录

- 自身进程：`browser-check`/`dsh`/`api`/`build-platform`/`seed-kernel`/`fake-gotrue` 全部结束；3567/3568/3569 已释放，无残留 node/chromium。
- 一次性 PostgreSQL 库：`databaseDropped: true`（`metaontoos_personal_ai_b93ac3b613`）。
- 隔离 Neo4j namespace：`namespaceDropped: true`（`p1-e2e-b93ac3b613`）。
- 固定实例：`fixedInstanceTouched: false`；固定 3103/3104、固定 PG、`metaontoos_local`/`local-ontology` 未重启、未写入。
- 早期中断运行留下的库/namespace 已由 `cleanup-orphan.mjs` 记录并删除（`orphan-cleanup.json`，私有 `.local`）。
- 本任务未 git 提交；工作树仅新增 `docs/verification/2026-11-06-ontology-consolidation-e2e/`（另有他成员未跟踪文件，未动）。已扫描本目录 JSON/MD：无 DB 密码、Neo4j 密码、apiToken、vaultKey、登录口令等 secret 字符串。

## 6 产物清单（全部在 `docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`01-platform-home-signed-in.png`、`02-ontology-landing-directory.png`、`03-workbench-v22-objects.png`、`03-page-语义与口径.png`、`03-page-动作与编排.png`、`03-page-数据源绑定.png`、`04-releases-page-v22.png`、`05-v23-property-saved.png`、`06-publication-check-passed.png`、`07-publish-confirm-dialog.png`、`08-published-v23.png`、`09-consumer-star-map-v23.png`、`10-consumer-star-map-rollback-v22.png`、`11-object-deep-link-landing.png`
- JSON：`report.json`（主证据）、`e2e-summary.json`（编排阶段+清理）、`kernel-chain.json`（服务层链路）、`browser-console.json`（console/network/consumer reads）
- 脚本（私有 `.local/phase3/e2e/`）：`fake-gotrue.mjs`、`kernel-admin.ts`（seed/seed-draft/drop）、`kernel-chain.ts`、`run-kernel-chain.mjs`、`run-e2e.mjs`、`browser-check.mjs`、`diagnose.mjs`、`cleanup-orphan.mjs`、`api-config.json`（含 tmp 凭据，仅本地私有）

## 7 未验证边界

- 企业 SSO/生产 GoTrue 与多租户登录：未验证（认证为协议 fixture，本机等价）。
- 数据中心消费者影响摘要接口（Phase 1 预留契约）未接入，发布核对显示明确未接入状态。
- `#ontology-object=` 深链接「自动打开对象所在模型版本」未完成 → Phase 3 深链接浏览器走查项。
- 星图 live snapshot 无 active 回退 push 失效（需重新加载首页），非 Phase 1 门禁，记录为已知行为。
- 本次仅覆盖本体中心模型链路的浏览器端到端；数据中心/应用中心消费方未做独立浏览器走查（读路径由 `report.json` 的 `/models/active` 消费读取与服务层 catalog 证据覆盖）。
