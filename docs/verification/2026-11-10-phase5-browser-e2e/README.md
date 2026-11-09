# Phase 5 隔离浏览器 E2E 证据（2026-11-10）

分支：`feat/ontology-platform-phase5`（HEAD 运行时 `2c131892`）
环境：`.local/phase3/e2e/run-e2e.mjs` 隔离 API + 一次性 PostgreSQL + 隔离 Neo4j namespace + loopback auth fixture；固定实例/生产库零写入。

命令：

```bash
E2E_BROWSER_SCRIPT=phase4-final-browser.mjs node .local/phase3/e2e/run-e2e.mjs
```

结果：**8/8 浏览器检查通过**，`pageErrors` 为空。

覆盖：

- 隔离平台可进入（loopback fixture 登录）；
- 单一入口：唯一工作台，无 legacy tab/工作区；
- 深链接：#ontology-object、#ontology-recognition、#data-object、#ontology-archive；
- 归档页只读并返回清 hash；
- 识别采纳 create：勾选 → 核对 → 确认 → 内核 draft 成功提示；
- link-existing UI 控件与合法计划确认；
- 发布影响摘要（scope/breaking）；
- 页面健康。

关键观察（Slice 4 后）：

- E2E bootstrap 改为 `GET /api/ontology/modeling/registration-context`（普通 `/model` 已 410），该调用同时创建 PG workspace 行；
- registration context 实测 `workspaceRevision:0`、`modelRevision:23`，证明 PG workspace revision 与内核 model revision 是两个计数器；
- 采纳验证仍显示 legacy outbox `model_sync_intents applied` + `auto-1` draft（本轮 E2E 运行在默认 legacy 通道，未启用 kernel-first flag）；
- 固定实例与生产未触碰，cleanup 显示 `fixedInstanceTouched:false`、一次性 DB/namespace 已删除。

证据文件为本次隔离运行复制的 `phase4-final-*.png/json`；原始 Phase 4 证据目录未修改。
