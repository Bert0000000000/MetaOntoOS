# Phase 3 单一入口浏览器回归：legacy tab 移除后（隔离环境，2026-11-06）

代码基线：`feat/ontology-consolidation-p1` HEAD `a004b5f4`（`refactor(ontology): remove the legacy ontology tab from the single entry`）**+ Lead 未提交的 `#ontology-archive` 面板路由修复**（见 §3）。**结论：7/7 验收点 PASS，真实浏览器 + 真实隔离后端/数据中心/归档，固定实例零写零重启。**

> **本机等价验收**：认证边界为 loopback GoTrue **测试协议 fixture**（账号/会话只落一次性 PostgreSQL 库），不代表企业 SSO/生产 GoTrue；本体/数据中心/归档链路与后端均为真实隔离实例（一次性 PG + 隔离 Neo4j namespace + 官方 dsh 隔离宿主 + Playwright）。构建快照含 Lead 未提交的 archive 路由修复与其他并行工作树改动（prototype digest `008ccafc…b1ed`）。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 | `http://127.0.0.1:3567`（临时 config `.local/phase3/e2e/api-config.json`，一次性库模式） |
| 平台宿主 | 官方 dsh 隔离实例 `http://127.0.0.1:3568`（`build.mjs --platform --client-only` → `integrations/dsh-workbench/.local/phase3-e2e/plugin`） |
| 认证 fixture | `http://127.0.0.1:3569`（`fake-gotrue.mjs`，测试协议桩，非产品代码） |
| PostgreSQL | 一次性库 `metaontoos_personal_ai_d7c339b0f2`（45 迁移，运行后 drop） |
| Neo4j | 隔离 namespace `p1-e2e-d7c339b0f2`（运行后清空） |

```bash
# 复用隔离 E2E 编排，只替换浏览器脚本（脚本仅改 .local，不改 tracked 文件）
$env:E2E_BROWSER_SCRIPT='phase3-single-browser.mjs'
node .local/phase3/e2e/run-e2e.mjs
```

## 2 PASS 清单（7/7，真实 Playwright）

| # | 验收点 | 断言摘要 | 截图 |
| --- | --- | --- | --- |
| 1 | 隔离平台可进入 | fixture 登录，平台首页可达 | `phase3-single-01-platform-home.png` |
| 2 | 本体中心默认唯一工作台 | 落地页“本体工作台”可见；**legacy tab 按钮 0、legacy 工作区 region 0、旧“本体中心入口”导航 0**；页面不含 legacy tab 文案 | `phase3-single-02-workbench-default.png` |
| 3 | `#ontology-object=partner` | 仍进唯一工作台（本体模型工作区容器可见，对象 partner 可见）；不落 legacy | `phase3-single-03-ontology-object.png` |
| 4 | `#ontology-recognition` | 工作台内识别面板（识别候选审核）出现，只读，**0 个写控件**；legacy tab/region 不出现 | `phase3-single-04-recognition.png` |
| 5 | `#data-object=partner` | 自动切数据中心“业务对象”页，明确空态 `OBJECT_NOT_READABLE` + 已发布模型/版本与类型列表；非空白、非旧页 | `phase3-single-05-data-object.png` |
| 6 | `#ontology-archive` + 返回 | 只读归档区出现（含“返回本体工作台”按钮与只读说明/归档摘要）；点击后回工作台且 **hash 清空（`""`）**；**刷新后 hash 仍空、归档不再出现** | `phase3-single-06-archive.png`、`phase3-single-07-archive-back.png`、`phase3-single-08-refresh-workbench.png` |
| 7 | 全程健康 | `pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]`、legacy 文本/工作区违规 0 | — |

关键机读值（`phase3-single-report.json`）：`steps.archiveReturn = { hashAfterBack: "", workbenchVisible: true }`；`steps.archiveRefresh = { hash: "", workbenchVisible: true, archiveVisible: false }`；`steps.defaultEntry.legacyButton=0 / legacyRegion=0 / oldCenterNav=0`。

## 3 失败根因与修复（Lead，工作树未提交）

- **根因**：宿主 `integrations/dsh-workbench/src/agent-chart-navigation.mjs` 的 hash→panel 路由只处理 `#ontology-object=`（ONTO）与 `#data-object=`（DATA），**未把 `#ontology-archive` 路由回 ONTO 面板**。E2E 顺序为 `#data-object=`（DATA 面板激活）→ `#ontology-archive`，此时没有 observer 选中 ONTO，归档区自然不出现（首轮运行的失败截图与 `phase3-single-failure-*.png` 已确认此路径，随后清理）。
- **修复**：新增 `legacyArchiveHash(hash)` 判定（`#ontology-archive` 及带 `?`/`#` 后缀）→ 选择 `metaontoos-center-ONTO`；并补 host 测试（1/1 pass）。
- **验证**：本次重建隔离平台（含该未提交修复）后，archive 步骤 PASS：归档区出现 → “返回本体工作台”回工作台且 `hash=""` → 刷新仍为工作台、归档不重开。

## 4 清理记录

- 自身进程：`browser-check`/`dsh`/`api`/`build-platform`/`seed-kernel`/`fake-gotrue` 全部结束；3567/3568/3569 已释放。
- 一次性 PostgreSQL 库：`databaseDropped: true`（`metaontoos_personal_ai_d7c339b0f2`）。
- 隔离 Neo4j namespace：`namespaceDropped: true`（`p1-e2e-d7c339b0f2`）。
- 固定实例：`fixedInstanceTouched: false`；固定 3103/3104、固定 Supabase/固定 PG、生产环境未重启未写入。
- 未 git 提交；产品代码/tracked 文件未改（仅新增 `.local/phase3/e2e/phase3-single-browser.mjs` 与 `run-e2e.mjs` summary 文件映射；`phase3-single-e2e-summary.json` 为独立摘要，不覆盖已提交的 Phase 1/Phase 3 摘要）。
- 已清理首轮失败截图（`phase3-single-failure-*.png`）；已扫描 `phase3-single-report.json`/`phase3-single-e2e-summary.json`：无 secret 字符串。

## 5 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase3-single-01-platform-home.png`、`phase3-single-02-workbench-default.png`、`phase3-single-03-ontology-object.png`、`phase3-single-04-recognition.png`、`phase3-single-05-data-object.png`、`phase3-single-06-archive.png`、`phase3-single-07-archive-back.png`、`phase3-single-08-refresh-workbench.png`
- 机读证据：`phase3-single-report.json`（checks/steps/legacyTextViolations/pageErrors）、`phase3-single-e2e-summary.json`（编排/清理）
- 脚本（私有 `.local/phase3/e2e/`）：`phase3-single-browser.mjs`、`run-e2e.mjs`（`E2E_BROWSER_SCRIPT` 参数化 + 摘要分文件）、`fake-gotrue.mjs`、`kernel-admin.ts`、`cleanup-orphan.mjs`

## 6 未验证边界

- 认证为 loopback GoTrue 协议 fixture（本机等价，不代表企业 SSO/生产 GoTrue）。
- `#ontology-object=` 验证到“进入唯一工作台且对象可见”，未展开对象级实例数据详情。
- `#data-object=partner` 使用隔离库中不可读对象，验证了明确空态/不可读态；真实可读对象的深层链接加载未验证。
- 识别任务为空（真实候选/证据详情未验证）；识别采纳为工作树并行开发中的新流程，本回归只断言面板只读、无写控件、不落 legacy。
- 构建快照含 HEAD `a004b5f4` 之外的未提交工作树改动（Lead archive 路由修复及他成员并行改动），不能代表未含这些改动的提交版本。
