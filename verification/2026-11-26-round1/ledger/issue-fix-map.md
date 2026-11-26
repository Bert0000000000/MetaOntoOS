# Issue �?Fix / Evidence 映射（Round 1�?

更新时间�?026-11-26 04:25（Asia/Shanghai�?
分支：`audit/round1-2026-11-26`；提交：`fee3de9e`、`12762261`、`0b6bbb6d`、`a0f931e1`、`59b8d4cf`（Round 2 证据）�?

## 已关闭（审核缺陷�?

| Issue | 问题 | 修复 | 提交 | 验证 |
| --- | --- | --- | --- | --- |
| #43 | 知识�?U+FFFD 乱码、检�?0 命中 | `backend/src/knowledge/repository.ts` 拒绝 U+FFFD；旧演示数据备份并重�?| `12762261` | `knowledge-api.test.ts` 3/3�?103 搜索“设备�? 条无乱码；`fixes/kb/verification.json` |
| #45 | DSH 0.2.3 测试迁移 31/578 失败 | 8 个测试迁�?0.2.3 �?API（overlayPaths、PROFILE_TEMPLATES、execute 批接口等�?| `fee3de9e` | 580 tests / 579 pass / 0 fail / 1 win32 skip；typecheck 0 |
| #46 | digest 断言过期 | �?Dockerfile 解析 64 �?sha256，保留钉�?| `fee3de9e` | �?#45 全量通过 |
| #47 | 运行实例�?0.2.1-alpha.5 | 重启固定实例�?0.2.3-alpha.2 | `0b6bbb6d` | `dev:status`；运行态冒�?9/9 |
| #48 | 草稿工作台无返回路径 | `workspace-state.ts` 新增 `closeEditor()`；编辑器加“返回本体列表�?| `12762261` | 18/18 状态测试；3103 点击返回 34 对象列表 |
| #49 | 缺失模型版本 200 + null | `controller.ts` null �?404 `MODEL_NOT_FOUND` | `12762261` | targeted 5/5�?103 版本 999 �?404 |
| #52 | 3104 缺安全头 | onSend 全局 no-store / nosniff | `12762261` | `api.test.ts` 3/3�?104 实测 |
| #54 | 个人运行时无 HEALTHCHECK | Dockerfile TCP 3080 健康检�?| `fee3de9e` | 镜像测试 9 pass/1 skip |
| #56 | REL-03 + Neo4j 端口漂移 | 文档端口�?57443 并注明漂�?| `fee3de9e` | gate 24/24；REL-03 消除 |
| #57 | 测试未声明传递依�?| package.json/lock 显式声明 agent-team 0.2.3 | `fee3de9e` | 全量 dsh 测试通过 |
| #58 | 登录配置失败无提�?| 8s 超时 + 重新加载 + alert | `12762261` | frontend typecheck；运行�?8.36s alert |
| #59 | `/employees` 代理 404 | 白名单补 GET `/employees` | `12762261` | 1/1 测试�?103 实测 200 |

## 降级/保留

| Issue | 状�?| 说明 |
| --- | --- | --- |
| #44 | open，P2 | �?P1“卡 Loading plugins”主症状未复现；残留 `ws://127.0.0.1:9230/ingest` 403、Reminders 403 |
| #50 | open，P2 | 目录读取 4.8�?2.9s，未优化 |
| #51 | open，P2 | �?`.gitignore` 生成物，目录清理待定 |
| #53 | open，P2 | platform.log 无时间戳；改 pipe �?EPIPE 风险，未�?|
| #55 | open，P2 | 模型目录刷新失败静默降级，未�?|
| #60�?75 | open，设计缺�?| PM 5 P0 / 6 P1 / 5 P2；本轮未实现，不宣称完成 |
| #77 | fixed，closed | F3：数据服务新�?`semantic` 来源，固�?`modelVersion`+`typeId`，经 `PlatformKernelService.semanticTable` �?`object:read` 字段授权；补�?`page/pageSize`、越�?超服务上限拒绝、replay 冻结分页。独立复�?F3/C7 PASS，提�?`0ff7ce34`、`4da5141b` |
| #78 | open，P1（降为非阻断 PARTIAL�?| ACC-002：应用中心缺 action.execution、线�?flow、identity runtime 与对象正式发布；partner v1.1 环境纵切已可执行，但 authoring/补偿/AI 版本一致性未覆盖 |
| #79 | fixed，closed | `semanticCommand` �?execution/runtime 的数�?schema version 当公开 ID 拒绝；已�?`backend/src/ontology-kernel/controller.ts`�?/5 测试，提�?`08031bac`，LINT-06 |
| #80 | open，P1 | D4：生产真实外�?provider/安全�?防火�?代理未验证；本地 D4a �?PASS�?29/503/超时/未批�?origin、密钥不回显），不冒充生产就�?|

## 全链路验收阻�?

| �?| 证据 | 结论 |
| --- | --- | --- |
| ACC-001 | 语义服务 `32ce328b…`（`local-ontology@23.1`/`object-poc-material`）invoke 200/2 行、filter 1 行；分页 135 �?68 页不重不漏；pageSize 超限/越界 422；evidence digest `03f90059…`；证�?`acceptance/addendum-07-f3-pagination/` | **PASS，关闭为非阻�?*；字段权限仍�?C8 PARTIAL 的运行态第二身份缺�?|
| ACC-002 | partner v1.1 环境纵切：capability executable、proposal confirm/execute 200�? changes、UI 回执；证�?`acceptance/addendum-05-app-slice/` | **PARTIAL，非阻断**；应�?authoring、D2 补偿、F4 AI 版本一致性未验证，不能写 PASS |
| ACC-003 | 已把 BOM plan 重建�?v23.1 run `669e7554`：check ready/0 issues、apply committed/materializeObjects，objects total=135（仅 object-poc-material，relations=0�?| **PARTIAL，非阻断**；多类型/关系/批次未闭�?|
| ACC-004 | 专用�?`metaontoos_personal_ai_146ddc8ebf` 全量 backend 574/565/0 fail/9 skip；证�?`acceptance/addendum-04-13/` | **PASS，关�?*�? skip 为未设置 Neo4j 的集成用例，不是失败 |
| C5 / ACC-006 | dataset `d73f0ef9cd74eccddd4b386df2caedaa2c864a23dbde0700486eb8af96d7f87d` 配置 `missing(/note)`、`range(/amount,0..100)`；quality-check failed/2 issues，定�?`row:2,/note`、`row:3,/amount`，不回显原值；证据 `acceptance/addendum-09-c5-quality/` | **PASS，关闭为非阻�?*；临时本�?origin 已恢复，ACC-031 P3 记录环境边界 |
| C6 / ACC-007 | definition `c9d0a542-0e27-48f4-b950-77befbabfd85`：两次独�?run �?sha256 `c7a31c63…`，重放同 run id；rev1→rev2 后旧 run �?rev1、新 run �?rev2；证�?`acceptance/addendum-08-c6-compute/` | **PASS，关闭为非阻�?*；ACC-030 P3：run evidence 未单�?sourceRevision/sourceDigest |
| D4 / ACC-008 | 隔离 provider `127.0.0.1:3138`：正�?429/503/超时/未批�?origin 均返回明确码；密钥不回显；证�?`acceptance/addendum-10-d4-local/` | **D4a PASS、D4 PARTIAL，非阻断**；ACC-032 P2：生产安全组/防火�?代理与真实外�?provider 未验�?|

验收报告：`acceptance/report.md`；状态：**43 PASS / 10 PARTIAL / 0 BLOCKED / 0 FAIL**（Addendum 19/20），**不通过**；blocking findings = 0，但仍有 10 项设计能�?PARTIAL，不满足“所�?P0/P1 通过”。剩余：A9/A11/B6/C8/D1/D2/D3/D4/F4/F5；ACC-002/ACC-003 �?PARTIAL。映射复核见 `acceptance/addendum-11-round6/`、`addendum-12-round6-resign/`、`addendum-13-a3-republish/`、`addendum-19-c-group/` �?`b6-runtime-rollout/`�?
