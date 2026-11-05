# 数据中心新功能浏览器验收（2026-11-06）

## 环境与基线

- 运行版本：`main` = `7b920100`（含 R6d 通知/运行中心、R3e 元数据变更、元数据查询 422 修复），固定实例 `dev:restart` 后 `currentRevision == runningRevision`。
- 入口：工作台 <http://127.0.0.1:3103/>，API `127.0.0.1:3104`（`/health` 200）。
- 数据库：本地开发库已应用迁移 0036–0044（含 `notifications`、`metadata_change_proposals/log/projection`）；升级前备份 `backend/.local/backups/metaontoos-pre-upgrade-20261106-071235.dump`。
- 语义内核：Neo4j 因 Windows 保留端口占用，临时发布 `127.0.0.1:56896`（运行配置/回执已同步，数据卷未变）。
- 登录：使用真实 `admin@metaontoos.com` 账号的临时会话（Playwright magic-link + 服务端 session，验证结束即删除），浏览器 1440×900 headless Chromium；控制台除 dsh inspector 405 外无产品错误。

## 验收范围（T5.4 / R6d / R3e）

| 页面 | 结果 | 证据 |
| --- | --- | --- |
| 数据中心 · 数据目录 | 128 份可访问数据、分页/筛选正常 | `data-catalog.png` |
| 数据中心 · 运行记录 | 通知收件箱（未读/全部/全部标记已读，stale worker 未启用提示）、调度执行（worker 未启用提示）、事件出口（relay 未启用提示、重放入口）、数据获取运行（查看证据/打开数据集）、回填请求（空态提示）、统一运行视图时间线 | `run-center.png` |
| 运行证据详情 | 分区/质量/契约/事件/回填关联区块正常渲染，空态明确 | `run-evidence.png` |
| 数据集详情 | 数据契约、数据质量、资产级 SLO、元数据变更、分区与回填全部可见并可交互 | `dataset-detail-panels.png`、`metadata-changes.png` |
| 元数据变更 | 提案（字段化表单/保存草稿/提交审批）、变更日志、投影索引（重建范围/校验重建）正常；无 422 | `metadata-changes.png` |
| 本体中心回归 | 本体模型（内核 v22）与既有建模（33 个对象）均可正常打开，无历史 TypeError | 见 2026-11-05 热修记录；本轮升级后复测通过 |

## 验收中发现并修复的缺陷

**元数据变更查询全部 422**（R3e 面板在真实实例上首次暴露）：

- 现象：`GET /api/data/metadata-changes/{proposals,projects,log}?targetKind=dataset&targetId=…` 全部返回 422 `INVALID_METADATA_CHANGE`（“提案/变更日志/投影查询格式无效”），无查询参数时 200；面板显示“投影查询格式无效”。
- 根因：`metadata-changes.ts` 的严格对象校验要求原型为 `Object.prototype` 或 `null`，而 HTTP 适配器传入的 `@Query()` 对象原型不属于二者；查询参数一存在就被误判。
- 修复：新增 `queryObject()` 仅在 query 入口复制自身可枚举字符串键为普通记录，再走严格校验；JSON body 校验保持严格；新增回归测试（非 Object 原型 query 对象可用、非法参数仍拒绝）。
- PR #42 → merge `7b920100`；修复后复跑本验收，面板无 422 且三个区块正常渲染。

## 边界与未覆盖

- 本地仅有一个**已停用**的测试数据集，因此元数据变更/质量/SLO/分区面板以空态为主；提案创建→审批→应用、分区回填创建、通知触发（运行失败/质量失败/过期）等**写入链路**由一次性库真库用例覆盖，未在本实例制造业务失败数据。
- 通知收件箱为空（实例近期无失败运行/质量失败/过期事件）；stale 扫描 worker、调度 worker、事件 relay 默认关闭，页面如实显示未启用提示，未在浏览器验收中启用。
- 浏览器走查为 headless Chromium 主流程；未覆盖真实人工交互的缩放/移动端、长时间会话、通知点击跳转细节。
- 未做生产环境验证；CI 仍因 GitHub Actions 账单停摆未运行。

## 复现方式

本地诊断脚本未入库（位于 `.local/acceptance-*.cjs`，gitignore）：通过 admin 账号 magic-link 获取真实会话并注入服务端 session，Playwright 打开 3103 工作台，按“数据中心 → 运行记录/数据目录 → 打开数据集”导航并截图；会话在 finally 中删除。
