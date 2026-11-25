# Issue → Fix / Evidence 映射（Round 1）

更新时间：2026-11-26 04:25（Asia/Shanghai）
分支：`audit/round1-2026-11-26`；提交：`fee3de9e`、`12762261`、`0b6bbb6d`、`a0f931e1`、`59b8d4cf`（Round 2 证据）。

## 已关闭（审核缺陷）

| Issue | 问题 | 修复 | 提交 | 验证 |
| --- | --- | --- | --- | --- |
| #43 | 知识库 U+FFFD 乱码、检索 0 命中 | `backend/src/knowledge/repository.ts` 拒绝 U+FFFD；旧演示数据备份并重建 | `12762261` | `knowledge-api.test.ts` 3/3；3103 搜索“设备”4 条无乱码；`fixes/kb/verification.json` |
| #45 | DSH 0.2.3 测试迁移 31/578 失败 | 8 个测试迁到 0.2.3 真 API（overlayPaths、PROFILE_TEMPLATES、execute 批接口等） | `fee3de9e` | 580 tests / 579 pass / 0 fail / 1 win32 skip；typecheck 0 |
| #46 | digest 断言过期 | 从 Dockerfile 解析 64 位 sha256，保留钉扎 | `fee3de9e` | 随 #45 全量通过 |
| #47 | 运行实例仍 0.2.1-alpha.5 | 重启固定实例到 0.2.3-alpha.2 | `0b6bbb6d` | `dev:status`；运行态冒烟 9/9 |
| #48 | 草稿工作台无返回路径 | `workspace-state.ts` 新增 `closeEditor()`；编辑器加“返回本体列表” | `12762261` | 18/18 状态测试；3103 点击返回 34 对象列表 |
| #49 | 缺失模型版本 200 + null | `controller.ts` null → 404 `MODEL_NOT_FOUND` | `12762261` | targeted 5/5；3103 版本 999 → 404 |
| #52 | 3104 缺安全头 | onSend 全局 no-store / nosniff | `12762261` | `api.test.ts` 3/3；3104 实测 |
| #54 | 个人运行时无 HEALTHCHECK | Dockerfile TCP 3080 健康检查 | `fee3de9e` | 镜像测试 9 pass/1 skip |
| #56 | REL-03 + Neo4j 端口漂移 | 文档端口改 57443 并注明漂移 | `fee3de9e` | gate 24/24；REL-03 消除 |
| #57 | 测试未声明传递依赖 | package.json/lock 显式声明 agent-team 0.2.3 | `fee3de9e` | 全量 dsh 测试通过 |
| #58 | 登录配置失败无提示 | 8s 超时 + 重新加载 + alert | `12762261` | frontend typecheck；运行态 8.36s alert |
| #59 | `/employees` 代理 404 | 白名单补 GET `/employees` | `12762261` | 1/1 测试；3103 实测 200 |

## 降级/保留

| Issue | 状态 | 说明 |
| --- | --- | --- |
| #44 | open，P2 | 原 P1“卡 Loading plugins”主症状未复现；残留 `ws://127.0.0.1:9230/ingest` 403、Reminders 403 |
| #50 | open，P2 | 目录读取 4.8–12.9s，未优化 |
| #51 | open，P2 | 已 `.gitignore` 生成物，目录清理待定 |
| #53 | open，P2 | platform.log 无时间戳；改 pipe 有 EPIPE 风险，未修 |
| #55 | open，P2 | 模型目录刷新失败静默降级，未修 |
| #60–#75 | open，设计缺口 | PM 5 P0 / 6 P1 / 5 P2；本轮未实现，不宣称完成 |
| #77 | open，P1 | F3：数据服务来源只支持 asset/dataset/metric/compute，不能按本体版本消费物化事实 |
| #78 | open，P1（降为非阻断 PARTIAL） | ACC-002：应用中心缺 action.execution、线性 flow、identity runtime 与对象正式发布；partner v1.1 环境纵切已可执行，但 authoring/补偿/AI 版本一致性未覆盖 |
| #79 | fixed，closed | `semanticCommand` 把 execution/runtime 的数值 schema version 当公开 ID 拒绝；已修 `backend/src/ontology-kernel/controller.ts`，5/5 测试，提交 `08031bac`，LINT-06 |

## 全链路验收阻断

| 项 | 证据 | 结论 |
| --- | --- | --- |
| ACC-001 | 已补演示服务 `d25a8606-717d-4b94-8cbc-09cd178eaf8f`，invoke 3 行、filter/limit/422/404 通过；F2 已物化 135 条事实，但服务 source 仍是 raw asset | **唯一阻断**：服务不能按 `local-ontology@23.1` 查询语义事实（F3） |
| ACC-002 | partner v1.1 环境纵切：capability executable、proposal confirm/execute 200、3 changes、UI 回执；证据 `acceptance/addendum-05-app-slice/` | **PARTIAL，非阻断**；应用 authoring、D2 补偿、F4 AI 版本一致性未验证，不能写 PASS |
| ACC-003 | 已把 BOM plan 重建为 v23.1 run `669e7554`：check ready/0 issues、apply committed/materializeObjects，objects total=135（仅 object-poc-material，relations=0） | **PARTIAL，非阻断**；多类型/关系/批次未闭环 |
| ACC-004 | 专用库 `metaontoos_personal_ai_146ddc8ebf` 全量 backend 574/565/0 fail/9 skip；证据 `acceptance/addendum-04-13/` | **PASS，关闭**；9 skip 为未设置 Neo4j 的集成用例，不是失败 |

验收报告：`acceptance/report.md`；状态：**24 PASS / 25 PARTIAL / 4 BLOCKED / 0 FAIL**（Addendum 05），**不通过**。唯一阻断：ACC-001/F3；ACC-002/ACC-003 已降为 PARTIAL。映射复核见 `acceptance/addendum-03-28.md` 与 `acceptance/addendum-05-app-slice/report.md`。
