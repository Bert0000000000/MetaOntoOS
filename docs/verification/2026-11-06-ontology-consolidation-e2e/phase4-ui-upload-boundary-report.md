# Phase 3：真实 UI 上传边界与上传中状态（隔离环境，2026-11-06）

代码基线：当前工作树 HEAD `fc5399cd`。**结论：合计 >16 MiB 拒绝（中文错误 + 零 create）、4 文件合法上限成功（create 200/parsed/files=4/列表选中）、上传中状态与恢复/不重复提交均 PASS；固定实例零写零重启。**

> **本机等价验收**：认证为 loopback GoTrue 协议 fixture、对象存储为 loopback Supabase Storage 协议 fixture；上传入口/校验/解析/持久化为真实后端链路。“上传中”用 Playwright route 延迟 create 请求构造（等价网络延迟控制，未改产品代码）。

## 1 环境与命令

| 项 | 值 |
| --- | --- |
| 后端 / 平台 / fixtures | `http://127.0.0.1:3567` / 官方 dsh 隔离 `http://127.0.0.1:3568` / GoTrue `3569` / Storage `3570` |
| PostgreSQL / Neo4j | 一次性库 `metaontoos_personal_ai_3e4f2e40b3`（drop）/ 隔离 namespace `p1-e2e-3e4f2e40b3`（清空） |
| 内核种子 | active published v22（33 对象，sections 保留） |
| 命令 | `$env:E2E_BROWSER_SCRIPT='phase4-ui-upload-boundary-browser.mjs'; node .local/phase3/e2e/run-e2e.mjs` |

真实入口同 task-43：本体工作台 → 识别候选审核面板「上传文档识别」区，真实 `input[type=file]` 使用 Playwright `setInputFiles`。

## 2 验收结果（5/5 PASS）

### 边界① 3×6 MiB 合计 >16 MiB（每文件 ≤8 MiB、文件数 3 ≤4）
- 选择 3 个各 6 MiB 合成 CSV → 同步校验错误：**“文件合计不能超过 16 MiB。”**（`role=alert`）。
- 已选状态被清空、上传按钮回到禁用、**create 请求数 = 0**。
- 截图：`phase4-ui-upload-boundary-02-total-too-large.png`。

### 边界② 4 个小 CSV（合法上限）
- 选择 4 个文件显示“已选择 4 个文件：phase4-b1.csv、…b4.csv”，点击上传 → **create 200**，任务 `eb1d3113…` `status=parsed`、**files.length=4**，四个文件各自 parsed、sha256/dataSetId 齐全（内容相同故 sha 相同：`492d5ea4…b7470`）。
- UI 任务列表出现该任务（含 b1/b4 文件名，已解析）且 **`aria-pressed=true` 自动选中**。
- 截图：`03-four-files-selected.png`、`04-four-files-created.png`。

### 边界③ create 延迟 1500 ms：上传中状态 + 恢复 + 不重复提交
- Playwright `page.route('**/recognition/tasks')` 对 POST **延迟 1500 ms** 后 continue（真实网络延迟等价控制）。
- 点击「上传并解析」后（响应到达前）断言：按钮 **disabled** 且文案 **“正在上传并解析…”**；文件输入 **disabled**。
- 响应完成后：按钮恢复文案 **“上传并解析”** 且保持 disabled（已选文件清空）；route 延迟 POST 计数 **1**；完成后静默 800 ms 再查，本阶段 create 请求仍 **1**（无自动重发/重复提交）。
- 任务 `6371f0e4…` parsed、单文件 `phase4-inflight.csv`（8 B、sha `492d5ea4…b7470`、dataSetId `bf359f51…`、sheet CSV、列 a,b、dataRowCount=1）；PG `data_sets` scope=original 且 sha 一致、`data_rows` **1 行**；原文件字节已写入 Storage fixture（8 B）。
- 全程 create 请求总数 **2**（4 文件一次 + 延迟一次），页面错误/失败响应为空。
- 截图：`05-uploading-state.png`、`06-completed.png`。

页面健康：`pageErrors=[]`、`consoleErrors=[]`、`failedResponses=[]`；内核未被隐式写入（`draftCount=0`、active 仍 v22）。

## 3 测试侧说明

- `page.route` 延迟期间请求尚未 continue，`page.on('request')` 不会触发；因此“上传中”断言只基于真实 UI 状态（按钮 disabled/文案/输入 disabled），请求计数在响应完成后核验（`routeDelayedPosts=1` 且请求数 +1 且无重复）。该限制非产品缺陷。
- 上一轮曾误在飞行中断言 request 计数导致失败，已修正。

## 4 清理记录

- 自身进程：`browser-check`/`real-upload-verify`/`dsh`/`api`/`build-platform`/`seed-kernel`/`seed-recognition`/`seed-phase4-extras`/`fake-gotrue`/`fake-storage` 全部结束；3567–3570 释放（listeners=0）。
- 一次性 PostgreSQL 库 `metaontoos_personal_ai_3e4f2e40b3`：`databaseDropped:true`；复查无 `metaontoos_personal_ai_*` 残留（leftover=0）。
- 隔离 namespace：`namespaceDropped:true`；Storage fixture 目录仅保留本次 workspace 记录（旧运行目录已清理）。
- 固定实例：`fixedInstanceTouched:false`；固定 3103/3104、固定 Supabase/PG/Storage、生产环境未重启未写入。
- 未 git 提交；产品代码未改（仅 `.local/phase3/e2e/` 私有脚本 + 本目录 `phase4-ui-upload-boundary-*` 证据文件）；证据 JSON 无 secret。

## 5 产物路径（`docs/verification/2026-11-06-ontology-consolidation-e2e/`）

- 截图：`phase4-ui-upload-boundary-01…06`
- 机读证据：`phase4-ui-upload-boundary-report.json`（checks/totalLimit/fourFiles/inFlight/task/请求计数）、`phase4-ui-upload-boundary-kernel.json`（PG/存储/kernel 校验）、`phase4-ui-upload-boundary-e2e-summary.json`
- 脚本：`.local/phase3/e2e/phase4-ui-upload-boundary-browser.mjs`（新增）、`real-upload-verify.ts`（多文件校验复用）、`run-e2e.mjs`（boundary 前缀参数化）

## 6 未验证边界

- 合计 >16 MiB 分支未检查服务端是否也存在同样上限（仅 UI 客户端拦截、零请求）；服务端 16 MiB 校验由其它证据/测试覆盖。
- 上传中状态为 route 延迟构造；真实慢网络/大文件长时间传输、取消/失败恢复未覆盖。
- 4 文件上限已验证；5 文件拒绝在 task-43 已覆盖（同 UI 校验）。
- 仅 CSV 边界文件；xlsx/docx/pdf 类型由 task-44 覆盖。
- 候选生成/采纳仍受服务端识别 Agent/模型推理配置限制（task-40 的 503 `INFERENCE_UNAVAILABLE`）。
- 认证/对象存储为 loopback 协议 fixture（本机等价，非企业 SSO/固定 Supabase Storage）。
