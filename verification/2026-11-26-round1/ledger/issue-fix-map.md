# Issue → Fix / Evidence 映射（Round 1）

更新时间：2026-11-26 23:10（Asia/Shanghai）
分支：`audit/round1-2026-11-26`；当前 HEAD `5c014e88`；运行态 `8fc68f69`。验收 47 PASS / 6 PARTIAL / 0 BLOCKED；GitHub 40 条，19 closed / 21 open。

## 已关闭（审核缺陷）

| Issue | 问题 | 修复 | 提交 | 验证 |
| --- | --- | --- | --- | --- |
| #44 | 工作台卡 Loading plugins（插件/ws 403） | 当前构建连续 3 个全新会话均正常渲染五中心，未复现竞态 | 运行态验证 | `acceptance/builtin-browser/fresh-session-check.json` 3/3；Chrome UI 截图 |
| #43 | 知识库 U+FFFD 乱码、检索 0 命中 | `backend/src/knowledge/repository.ts` 拒绝 U+FFFD；旧演示数据备份并重建 | `12762261` | `knowledge-api.test.ts` 3/3；3103 搜索“设备”4 条无乱码；`fixes/kb/verification.json` |
| #45 | DSH 0.2.3 测试迁移 31/578 失败 | 8 个测试迁到 0.2.3 真 API（overlayPaths、PROFILE_TEMPLATES、execute 批接口等） | `fee3de9e` | 580 tests / 579 pass / 0 fail / 1 win32 skip；typecheck 0 |
| #46 | digest 断言过期 | 从 Dockerfile 解析 64 位 sha256，保留钉扎 | `fee3de9e` | 随 #45 全量通过 |
| #47 | 运行实例仍 0.2.1-alpha.5 | 重启固定实例到 0.2.3-alpha.2 | `0b6bbb6d` | `dev:status`；运行态冒烟 9/9 |
| #48 | 草稿工作台无返回路径 | `workspace-state.ts` 新增 `closeEditor()`；编辑器加“返回本体列表” | `12762261` | 18/18 状态测试；3103 点击返回 34 对象列表 |
| #49 | 缺失模型版本 200 + null | `controller.ts` null → 404 `MODEL_NOT_FOUND` | `12762261` | targeted 5/5；3103 版本 999 → 404 |
| #51 | 工作树夹带生成物/备用 lock | `.gitignore` 忽略 `.rsi/.archify/graphify-out/npmmirror lock`；历史脚本纳入仓库 | `301046fd` | `git status --porcelain` 干净；无 26MB 级未跟踪物 |
| #52 | 3104 缺安全头 | onSend 全局 no-store / nosniff | `12762261` | `api.test.ts` 3/3；3104 实测 |
| #53 | platform.log 无时间戳、启动异常无法定序 | 启动子进程统一经 `scripts/log-prefix.cjs` 给每行加 UTC ISO 时间戳 | `dbe48338` | 重启后新日志带时间戳；干净重启无新的 lease/ensure 异常；scripts 57/57；gate 27/27 |
| #56 | REL-03 + Neo4j 端口漂移 | 文档端口改 57443 并注明漂移 | `fee3de9e` | gate 24/24；REL-03 消除 |
| #57 | 测试未声明传递依赖 | package.json/lock 显式声明 agent-team 0.2.3 | `fee3de9e` | 全量 dsh 测试通过 |
| #58 | 登录配置失败无提示 | 8s 超时 + 重新加载 + alert | `12762261` | frontend typecheck；运行态 8.36s alert |
| #59 | `/employees` 代理 404 | 白名单补 GET `/employees` | `12762261` | 1/1 测试；3103 实测 200 |
| #81 | DSH AI 解析无法读取本体对象（broker 路由缺失） | broker 放行有界只读 kernel/semantic GET，保留 query，工具读取不发 account-match 头；binding key 纳入 expiresAt；识别面板残留提示清理 | `015651f3`、`3ba7e0b1` | broker 46/46；DSH 584/583/1 skip；Chrome 实际查询 6 个设备对象；gate 28/28 |
| #82 | 授权读 FOR SHARE 与共享写事务冲突导致 503 | 授权读改 FOR KEY SHARE，写事务改 NO KEY UPDATE；锁探针与 LOCK-01 | `8fc68f69` | 旧锁 2s 超时、新锁 25ms；backend 581/572/0/9；gate 28/28 |

## 降级/保留

| Issue | 状态 | 说明 |
| --- | --- | --- |
| #44 | closed，P2 | 当前构建 3/3 全新会话均渲染五中心；此前 DSH 会话/插件 403 竞态未复现 |
| #50 | open，P2 | 目录读取 4.8–12.9s，未优化 |
| #51 | closed，P2 | `.gitignore` + 历史脚本入库，工作树已清空 |
| #54 | open，P2（部分修复） | HEALTHCHECK 已修（`db484cdf`，容器 healthy，E4 PASS）；明文 HTTP / inspector 日志卫生未处理 |
| #55 | open，P2 | 模型目录刷新失败静默降级，未修 |
| #60–#75 | open，设计缺口 | PM 5 P0 / 6 P1 / 5 P2；本轮未实现，不宣称完成 |
| #77 | fixed，closed | F3：数据服务新增 `semantic` 来源，固定 `modelVersion`+`typeId`，经 `PlatformKernelService.semanticTable` 按 `object:read` 字段授权；补齐 `page/pageSize`、越界/超服务上限拒绝、replay 冻结分页。独立复签 F3/C7 PASS，提交 `0ff7ce34`、`4da5141b` |
| #78 | open，P1（降为非阻断 PARTIAL） | ACC-002：应用中心缺 action.execution、线性 flow、identity runtime 与对象正式发布；partner v1.1 环境纵切已可执行，但 authoring/补偿/AI 版本一致性未覆盖 |
| #79 | fixed，closed | `semanticCommand` 把 execution/runtime 的数值 schema version 当公开 ID 拒绝；已修 `backend/src/ontology-kernel/controller.ts`，5/5 测试，提交 `08031bac`，LINT-06 |
| #80 | open，D4 残余 | D4a 本地故障注入/密钥不回显/未批准 origin 已 PASS；真实外部 provider、生产出网策略无法本地验证，保持 open |

## 全链路验收阻断

| 项 | 证据 | 结论 |
| --- | --- | --- |
| ACC-001 | 语义服务 `32ce328b…`（`local-ontology@23.1`/`object-poc-material`）invoke 200/2 行、filter 1 行；分页 135 行/68 页不重不漏；pageSize 越界 422；evidence digest `03f90059…`；证据 `acceptance/addendum-07-f3-pagination/` | **PASS，关闭为非阻断**；字段权限由 C8 运行态第二身份正反例覆盖 |
| ACC-002 | partner v1.1 环境纵切：capability executable、proposal confirm/execute 200、3 changes、UI 回执；证据 `acceptance/addendum-05-app-slice/` | **PARTIAL，非阻断**；应用 authoring、D2 补偿、F4 AI 版本一致性未验证，不能写 PASS |
| ACC-003 | 已把 BOM plan 重建为 v23.1 run `669e7554`：check ready/0 issues、apply committed/materializeObjects，objects total=135（仅 object-poc-material，relations=0） | **PARTIAL，非阻断**；多类型/关系未闭环，批次追溯已由 ACC-005 单独 PASS |
| ACC-005 | A9 批次追溯：物化对象 `source.batchId` 稳定（5/5 为 `55fab8ca…`）；旧对象按 mappingRunId/planDigest/inputDigest 派生，新批次写入并在 source-import 校验一致；`acceptance/addendum-23-a9-batch/` | **PASS，关闭**；多类型/关系覆盖归 ACC-003 |
| ACC-004 | 专用库 `metaontoos_personal_ai_146ddc8ebf` 全量 backend 574/565/0 fail/9 skip；证据 `acceptance/addendum-04-13/` | **PASS，关闭**；9 skip 为未设置 Neo4j 的集成用例，不是失败 |
| C5 / ACC-006 | dataset `d73f0ef9cd74eccddd4b386df2caedaa2c864a23dbde0700486eb8af96d7f87d` 配置 `missing(/note)`、`range(/amount,0..100)`；quality-check failed/2 issues，定位 `row:2,/note`、`row:3,/amount`，不回显原值；证据 `acceptance/addendum-09-c5-quality/` | **PASS，关闭为非阻断**；临时本机 origin 已恢复，ACC-031 P3 记录环境边界 |
| C6 / ACC-007 | definition `c9d0a542-0e27-48f4-b950-77befbabfd85`：两次独立 run 同 sha256 `c7a31c63…`，重放同 run id；rev1→rev2 后旧 run 钉 rev1、新 run 钉 rev2；证据 `acceptance/addendum-08-c6-compute/` | **PASS，关闭为非阻断**；ACC-030 P3：run evidence 未单列 sourceRevision/sourceDigest |
| B6 / ACC-040 | `dsh-rollback` 以新版本恢复上一生效内容：v25→v26/v27 发布→回滚 v28 恢复 v26→二次回滚 v29→cleanup v30；runtime appliedVersion 与新会话读回一致，`matchesInitial=true`；证据 `acceptance/addendum-20-b6-rollback/` | **PASS，关闭为非阻断**；回滚以新发布版本实现，不把版本号倒退，兼容宿主单调版本检查 |
| D4 / ACC-008 | 隔离 provider `127.0.0.1:3138`：正常/429/503/超时/未批准 origin 均返回明确码；密钥不回显；证据 `acceptance/addendum-10-d4-local/` | **D4a PASS、D4 PARTIAL，非阻断**；ACC-032 P2：生产安全组/防火墙/代理与真实外部 provider 未验证 |

验收报告：`acceptance/report.md`；状态：**47 PASS / 6 PARTIAL / 0 BLOCKED / 0 FAIL**（Addendum 19–23），**不通过**；blocking findings = 0，但仍有 6 项设计能力 PARTIAL，不满足“所有 P0/P1 通过”。剩余：D1/D2/D3/D4/F4/F5；ACC-002/ACC-003 为 PARTIAL。A9 批次追溯已独立 PASS（物化对象 source 含稳定 `batchId`；旧对象读取派生，新批次持久化并校验一致），证据 `acceptance/addendum-23-a9-batch/`。A11/C8 对象级权限已独立 PASS（对象 A 允许/B 403、不存在对象同文案、字段掩码、真实 Neo4j 路径逐节点授权），证据 `acceptance/addendum-21-object-grant/`、`addendum-22-c8-object-grant/`、`c8-object-grant/`。B6 已独立 PASS，映射复核见 `acceptance/addendum-11-round6/`、`addendum-12-round6-resign/`、`addendum-13-a3-republish/`、`addendum-19-c-group/`、`addendum-20-b6-rollback/`。
