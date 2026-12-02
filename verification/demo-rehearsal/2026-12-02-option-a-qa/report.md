# Option A 真库与浏览器验收报告

| 项目 | 内容 |
| --- | --- |
| 日期 | 2026-12-02 10:00–10:20 CST |
| 环境 | Option A worktree `.agents/worktrees/option-a-demo`（revision `9e3199fd`，dirty 未提交）；demo 栈 `http://127.0.0.1:3107`（API 3108） |
| 运行时镜像 | `sha256:fb299a9c…`；clientSha `8ea4334c…`（`instance.json` 记录 startedAt `01:51:55Z`，与 active-runtime 一致） |
| 数据基线 | active `demo-ontology@1.0`，物料 24 / 库存 48 / 供应商 8；MAT-1001 安全库存 500；INV-0003 可用 22 |
| 边界 | 只在 demo 栈执行；未提交/未 push；未碰主工作树、3103、生产；未打印任何口令 |
| 结论 | **有条件放行 dress v3**（第二轮复跑）：viewer 授权修复后 API 全过、发布记录独立复核真实、主线与 gate 全过、基线已复位。唯一未闭环：viewer 页面级浏览器复现被 workbench shell 的模型选择模态挡住，dress v3 现场必须实拍 viewer 幕；知识库已按 runbook v2.2 移出演示 |

## 0 结论摘要

1. **通过**：demo-gate 21/21 PASS；业务对象发布数据面物料 24 / 库存 48 / 供应商 8，预览 5/24；浏览器无 `INVALID_SEMANTIC_RESPONSE`；同一账号（warehouse）确认 + 执行 P1 后 `INV-0003` 读回 **25**（平台状态修订 2）；buyer 访问共享配置 403 且为业务文案；真库 PG/RLS/overlay 测试 5/5；guard/reader 单测 15/15；backend typecheck 0。
2. **阻断 P0（viewer）**：viewer 对**新发布数据面** `POST /ontology-api/objects/query` 返回 **403 `DATA_FULL_READ_REQUIRED`**（“此来源接口包含原始样本，需要完整数据读取权限”）；同账号对**旧语义面** `/semantic-data-api/objects` 返回 200。即：掩码后端逻辑通过，但 viewer 根本进不了新页面 → **viewer 幕（掩码、只读）无法按 runbook 演出**。属产品/授权口径问题，需 Keel/Atlas 决策，不是 QA 可修。
3. **阻断 P1（发布）**：`1.1-source` 草稿存在，但 QA 未独立复跑发布：legacy `/ontology-api/modeling/check` 不经宿主白名单（404），kernel `publishObjectRelease` 需要工作台捕获的完整 release 快照（不适合脚本伪造）。Forge 已有发布证据（snapshot-9、24/48/8、guard pass），dress v3 前须由 Forge 集成脚本或 UI 复跑并留证。
4. **阻断 P1（reset 后知识库）**：`reset.mjs` 会删除 demo 知识行，而 `load.mjs` 的 S8（身份+知识）**标注 NOT-IMPLEMENTED**；复位后 `/knowledge-api/documents` = **0 篇**。若 dress v3 保留知识幕，必须先补 seed 或把知识幕从 Plan A 移除。
5. **P2（既有缺陷）**：`object-poc-bom@1.0` 浏览器实测 422 `BOUND_FIELD_MISSING`（BOM 页签显示“来源缺少映射字段。技术详情”），已登记台账 `BOM-01`，不阻塞主线，演示不开 BOM。

## 1 环境与基线核对

| 项 | 结果 |
| --- | --- |
| 重启 | `node scripts/demo-development.mjs restart` → exit 0；“Reusing the demo website build from 2026-12-02T00:27:52Z”；3107/3108 监听 |
| `instance.json` | revision `9e3199fd`，dirty=true，image `sha256:fb299a9c…`，startedAt `2026-12-02T01:51:55Z` |
| `active-runtime.json` | imageId `sha256:fb299a9c…`，selectedAt `01:00:59Z` |
| clientSha | 容器内 `/opt/metaontoos/client.js` sha256 = `8ea4334c…`，与 Forge/Nova 记录一致；bundle 含 `releaseVersion`/`moo-release`（新页已进镜像） |
| 复位后基线 | active 1.0；24/48/8；MAT-1001=500；INV-0003=22；提案 pending / succeeded / compensated 各 1；gate 21/21；knowledge **0** |

## 2 真库 PG/RLS/overlay（新增，非 fake-only）

文件：`backend/tests/platform-state-read-db.test.ts`，已登记 `npm run test:db --prefix backend`。

运行方式：app 角色连接取运行时 `databaseUrl`（`metaontoos_ontology_app`）；`postgres` 管理员与 app 角色之间 `set_option=false`，不能用 `SET ROLE`，所以测试直接以受限角色连接，管理员只做造数与清理。

| 用例 | 结果 |
| --- | --- |
| 受限角色只读到合法行；指纹/版本不匹配行被 WHERE 过滤；脏十进制值跳过（skipped=1） | PASS |
| RLS：ws2 带 GUC 读不到 ws1 同一身份行；读自己工作区正常 | PASS |
| 未设置 `metaontoos.workspace_id` GUC 时读 0 行（fail closed） | PASS |
| 掩码：身份字段不可见仍能匹配；overlay 只返回可见平台字段；数值保持精确十进制、布尔保持 boolean | PASS |

```
ℹ tests 5
ℹ pass 5
ℹ fail 0
```

## 3 单元/守卫/类型

- `release-data-guard.test.ts` + `ontology-kernel-release-guard.test.ts` + `platform-state-read.test.ts`：**15/15 PASS**（含门禁截断 warning、不可读对象 warning 不冻结发布）。
- `tsc --noEmit`：**0 error**。

## 4 浏览器 E2E（Playwright，3107）

页面：数据中心 → 业务对象 → 「业务对象 · 对象发布数据面」（`data-testid=release-object-explorer`）。

| 页签 | 结果 |
| --- | --- |
| 物料 | 共 24 条匹配 · 扫描 24 行 · 14 字段；MAT-1001 安全库存 500 可见 |
| 库存情况 | 共 48 条匹配 · 扫描 48 行 · 12 字段 |
| 仓库 / 供应商 / 采购订单主体 / 采购订单明细 | 2 / 8 / 8 / 24 |
| BOM | `release-object-error`：“来源缺少映射字段。技术详情”（422） |

- 网络：`/objects/query` 200，`modelVersion=1.0`、`complete=true`；**无** `INVALID_SEMANTIC_RESPONSE`。
- 控制台：1 个 403（非业务资源）+ 1 个 422（BOM）；无业务契约错误。
- 截图：`screens/00-workbench.png`、`screens/01-release-objects.png`、`screens/tab-*.png`。

## 5 API E2E

| # | 检查 | 结果 |
| --- | --- | --- |
| 01 | 1.0 发布数据面 24/48/8 | PASS |
| 02 | 预览 pageSize=5 → rows 5 / total 24 / modelVersion 1.0 | PASS |
| 03 | 存在待确认提案（INV-0003 22→25） | PASS |
| 04 | 提案详情 before 22 / after 25、确认组 demo-operations | PASS |
| 05 | 同一账号（warehouse）确认 | PASS |
| 06 | 同一账号执行 | 首轮 409（QA 脚本携带确认前的旧 revision，非产品缺陷）；读取确认后 revision 重试 → **200**，回执 `d2dcdcb1-…` |
| 07 | 执行后读回 INV-0003 = 25，平台状态修订 2 | PASS（复位前实测；复位后已回 22） |
| 08 | viewer 掩码：admin 14 字段 vs viewer 少 1 且无安全库存 | **FAIL**：viewer 新数据面 403 `DATA_FULL_READ_REQUIRED`（旧语义面 200） |
| 09 | buyer 访问共享配置 403 + 中文业务文案 | PASS（`FORBIDDEN` / “当前身份没有此操作的完整权限。”） |
| 10 | 发布物料 1.1 → 24 条且无 409 | **未执行**：legacy `modeling/check` 宿主 404；kernel 发布需工作台快照（见 §0.3） |

## 6 复位（demo-only 守卫）

```bash
node tools/demo-seed/reset.mjs --execute --confirm=demo-ontology --config <demo-option-a/backend-config.json>
node tools/demo-seed/load.mjs --confirm-demo-only --config <…>
node backend/node_modules/tsx/dist/cli.mjs tools/demo-seed/seed-state.ts <…>   # 80 行
node tools/demo-seed/proposals.mjs --setup --config <…> --manifest <…>        # INV-0003=22 / INV-0004=10
node tools/demo-seed/reset.mjs --application-only --execute --confirm=demo-ontology
node tools/demo-seed/proposals.mjs --config <…> --manifest <…>                # pending/succeeded/compensated 各 1
```

结果：Neo4j demo namespace 1632 → 0 → 重灌；PG demo 行清理后重灌；active 1.0、24/48/8、500/22、3 提案、gate 21/21。
注意：`proposals.mjs` 必须用 option-a 的 `--manifest`，否则 `APPLICATION_APP_NOT_FOUND`；`seed-state.ts` 必须显式传 config（默认指向旧 demo 运行时）。

## 7 剩余阻塞与建议

| 优先级 | 事项 | 建议 owner |
| --- | --- | --- |
| P0 | viewer 新发布数据面 403（掩码幕） | Keel + Atlas（授权口径）/ Prism 确认演示是否保留 viewer |
| P1 | 1.1 发布独立复跑（dress v3 前） | Forge（集成脚本） |
| P1 | reset 后知识库 0 篇（S8 未实现） | Vector / Forge |
| P2 | BOM 1.0 422（台账 BOM-01） | Keel |

**dress v3 准入建议**：P0 解决 + 发布复跑留证后可进；知识幕要么补 seed、要么按 runbook 削减顺序移除。

## 8 证据

- `verification/demo-rehearsal/2026-12-02-option-a-qa/e2e-api.json`、`e2e-api.mjs`
- `verification/demo-rehearsal/2026-12-02-option-a-qa/screens/`
- `verification/demo-gate/2026-12-02T02-20-37/`（21/21）
- `audit/reset-execute-*.json`、`audit/reset-application-*.json`（demo-option-a runtime root）

## 9 第二轮复跑（Forge 修复后，2026-12-02 10:33–10:45 CST）

环境：demo 栈 02:30:29Z 重启，image `fb299a9c` / clientSha `8ea4334c` 未变。

| # | 检查 | 结果 |
| --- | --- | --- |
| R2-01 | active 1.0 发布数据面 24/48/8 | PASS |
| R2-02 | 物料预览 5/24，modelVersion 1.0 | PASS |
| R2-03 | viewer 发布数据面 200，24/48/8 | PASS |
| R2-04 | viewer 安全库存字段/行值均不可见（admin 14 ↔ viewer 13 字段） | PASS |
| R2-05 | viewer 用隐藏字段 filter → 403 `QUERY_FIELD_FORBIDDEN` | PASS |
| R2-06 | `snapshot-8` 发布记录真实：published、revision 3、物料 1.1、15 属性、补货策略 `origin=source` | PASS（不依赖 Forge 日志的独立复核） |
| R2-07 | active 回 1.0 后 1.1 数据面 404 `RELEASE_NOT_FOUND` | PASS（版本指针语义，符合设计） |
| R2-08 | 同一账号（warehouse）确认 revision 取自确认回执，再执行 | PASS（首轮 409 是 QA 脚本携带确认前旧 revision，非产品缺陷） |
| R2-09 | 执行后读回 `INV-0003` = 25，回执 `88387c88-…` | PASS |
| R2-10 | buyer 共享配置 403 + 中文业务文案 | PASS |
| R2-11 | BOM 1.0 仍为可解释 422 `BOUND_FIELD_MISSING`（不进演示） | PASS（台账 BOM-01） |

- 复跑后已执行完整复位：reset → load（S8 仍 NOT-IMPLEMENTED，知识库 0 篇，按 v2.2 不演示）→ seed-state 80 行 → proposals setup → application-only reset → proposals target。
- 复位验收：active 1.0、24/48/8、MAT-1001=500、INV-0003=22、提案 pending/succeeded/compensated 各 1；`demo-gate` **21/21 PASS**（`verification/demo-gate/2026-12-02T02-41-53/`）。
- 未闭环：viewer 的**页面级**浏览器复现没做成——workbench shell 弹出模型选择/遮罩层，自动化点击被拦截；API 层已全过，dress v3 现场须实拍 viewer 幕（release 页 24 条 + 安全库存不可见）。
- 证据：`e2e-v2.json`、`viewer-release-objects.png`（失败现场截图）、Forge 的 `publish-1.1-final.log` 与 `publish-1.1.json`（已独立用 snapshot-8 复核）。
