# Round State — MetaOntoOS 全链路审核

更新：2026-11-26 23:10（北京时间）
分支：`audit/round1-2026-11-26`
基线：`fe794d58`
当前 HEAD：`5c014e88`（产品代码 `8fc68f69`）
运行态：3103/3104 运行 `8fc68f69`，healthy

## 结论

- 四中心（本体、数据、DSH、共享配置）已完成交叉审核与多轮产品验收。
- 53 项验收：**47 PASS / 6 PARTIAL / 0 BLOCKED / 0 FAIL**。
- 无 blocking finding，但仍有 6 项设计能力 PARTIAL，不满足“所有 P0/P1 通过”，因此 PR #76 保持 Draft，不合并 main。
- CI 仍因 GitHub Billing/spending limit 在 0 steps 失败，属外部阻塞；未伪造绿。

## 已独立复签 PASS（摘要）

- 本体：A1 读回、A3 重复发布幂等、A8 只读版本对比、A9 批次追溯、A10 影响分析（含数据服务消费者）、A11 对象级授权、F1 建模、F2 事实物化、F5 部分（数据服务 source/pagination）。
- 数据：C1 登记/检查、C2 计划冲突、C3 运行/取消/恢复、C4 运行证据（批次/耗时/来源快照/不完整标记）、C5 质量规则与字段定位、C6 运算可复现、C7 分页、C10 来源溯源、C8 字段掩码与对象/路径授权。
- 应用：ACC-002 环境纵切（非 authoring，PARTIAL 边界保留）。
- AI：D3 读取/越权防护、D4a 本地故障注入与密钥不回显。
- DSH/配置：B2 共享历史 before/after、B6 DSH 配置回滚、E4 bridge IPv4 healthcheck、G6 仓库卫生、G7 GitHub issue 映射。
- 数据服务：F3 语义数据服务（`local-ontology@23.1` / `object-poc-material`）2 行、分页 135 行/68 页不重不漏；缺失模型 404、数字版本/未知列/`limit` 混用/越界 422。

## 剩余 6 项 PARTIAL

| 项 | 缺口 |
| --- | --- |
| D1 | 应用/流程/表单/任务 authoring 端点缺失，只有 capability/proposal/confirm/execute |
| D2 | 应用执行只有单 provider，无失败补偿路径 |
| D3 | 知识接入仍允许 manual/file/http 直接 ingest，未强制经数据中心 |
| D4 | 生产安全组/防火墙/代理与真实外部 provider 未验证；本地 D4a 已 PASS |
| F4 | AI 员工配置无 ontologyVersion 绑定，AI repository 无 kernel 依赖 |
| F5 | 旧数据服务消费方跨版本过渡未演练；现有服务固定 23.1 |

## 关键提交

- `fee3de9e` DSH 0.2.3 迁移与测试修复
- `12762261` Round 1 缺陷修复与回归守卫
- `0b6bbb6d`、`8512bed7`、`07c74a0c`、`a42b2873` 证据与 CI 记录
- `e2ac63f9`、`b8eadde1` Round 2/3 证据
- `08031bac` ACC-002 内核版本修复
- `f4bce24c` Round 4 验收结论
- `a7ce914e`、`6bd85c1d`、`0ff7ce34`、`4da5141b`、`c55f7cfe` F3 与分页
- `7df2ee11` C5/C6 证据
- `7d2ab123`、`4d7c71df` D4 本地证据
- `b291e0e4`、`4ae0a76e`、`301046fd` Round 6 证据
- `04461757` A10 影响分析
- `5e455b8b` A8 版本对比
- `0a80bca0`、`77f95cf2` 数据库取消包装
- `6fb75a34` A10 1 MiB
- `f334d281` C4 运行证据
- `7e457ad5` B2 历史 before/after
- `bed84b76`、`98324c5d`、`27fbe189` B6 回滚
- `2f7f9a3b` C8 字段掩码
- `4ac0bbc3` 过滤预言机
- `01e4d38d` A3 宿主校验
- `6396a0ed`、`248eba04`、`98f4d48f` A11/C8 对象级授权与路径
- `20d63e17` C8 验收证据
- `2e72fad0` A9 批次追溯
- `ef1c645a` A9 独立验收；`fa0a5bd2` 内置 Chrome UI 冒烟

## 证据入口

- 主报告：`verification/2026-11-26-round1/acceptance/report.md`
- 覆盖与发现：`coverage.json`、`findings.json`
- C8/对象授权：`acceptance/c8-object-grant/`、`addendum-21-object-grant/`、`addendum-22-c8-object-grant/`
- B6：`acceptance/b6-rollback/result.json`、`addendum-20-b6-rollback/`
- C 组：`acceptance/round6-probes/data-c-retest/`、`addendum-19-c-group/`
- A8/A10：`acceptance/a8-compare/`、`acceptance/a10-impact/`
- A9：`acceptance/a9-batch/`、`addendum-23-a9-batch/`
- 内置 Chrome UI：`acceptance/builtin-browser/`（登录、工作台、数据目录、运行记录）
- F3：`acceptance/f3-semantic/`、`addendum-07-f3-pagination/`
- GitHub 映射：`ledger/github-issues.json`

## GitHub 同步

- `ledger/github-issues.json` 已按 `gh issue list` 重建：40 条，19 closed / 21 open；新增 #81（DSH 本体工具 broker 路由缺失）并关闭，#82（授权读锁与写事务冲突导致 503）已修并关闭，#53（日志时间戳/启动定序）已修并关闭。
- Round 6 收口关闭：#44（工作台 Loading plugins 竞态，3/3 全新会话复测通过）、#51（生成物忽略与脚本入库）。#54 的 HEALTHCHECK 子项已修并 E4 PASS，但明文 HTTP / inspector 日志卫生未处理，保持 open。
- 仍 open：#50/#54/#55、#78、#80、#60–#75；均为 P2 运维或产品设计缺口，不冒充已交付。
- 共享 workspace 锁修复：授权读 `FOR SHARE` → `FOR KEY SHARE`，写事务 `FOR UPDATE` → `FOR NO KEY UPDATE`；锁探针旧锁 2s 超时、新锁 25ms；backend 581/572/0/9；LOCK-01 接入 gate 28/28；提交 `8fc68f69`。

## 交付后修复：DSH 本体工具读取

- 用户反馈 DSH 会话“查询设备清单”时 `metaontoos_ontology_chart` / `metaontoos_object_instances` 全部报无 active 本体读取权限。
- 根因是 `personal-runtime-broker.mjs` 未放行 `/api/ontology/kernel/models` 与 `/api/data/semantic/objects`，且拒绝工具要求的 query；chart host 又把 broker 400 统一伪装成权限错误。
- 修复 commit `015651f3`：两条有界 GET 只读路径 + query 白名单/上限，转发保留 query，工具读取不发送账号匹配头；同一账号重新登录时按 `expiresAt` 自动重绑。
- 验证：DSH 584 tests / 583 pass / 1 skip；broker 46/46；quality gate 27/27；容器内两条接口 200；工作台 DSH 会话重新提问后成功列出 6 个设备相关对象、字段和实例数。证据 `acceptance/ai-ontology-tool-fix/`。
- 附带 UI 修复 `3ba7e0b1`：上传后提示“正在读取任务…”在任务载入后不再残留；workbench 741/741。
- 剩余数据问题不属于工具链：`Excel演示设备1015` 发布态来源绑定不可用（draft 3 行可读）、`设备信息` 为有效空表、4 个测试残留演示设备对象无来源绑定。

## 约束与边界

- 不把环境数据纵切写成产品 authoring；ACC-002 仍 PARTIAL。
- 不把本地等价验收写成生产就绪；D4 生产出网仍单列。
- 临时私有配置（`dataNetwork`/`modelNetwork`/PG 目标）与一次性库/schema 均已恢复或清理。
- 运行态与产品代码 `2e72fad0` 对齐；`ef1c645a`、`fa0a5bd2` 等验收/证据提交不改变产品代码。
- 17:00 停止或全部已发现 bug 修复后停止（m05011）；本轮未到 17:00。
