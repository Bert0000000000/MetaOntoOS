# MetaPlatform 目标模式与统一部署设计

> 日期：2026-09-01
>
> 状态：已获口头方向确认，待书面规格评审
>
> 变更类型：已冻结首发范围的交付治理变更；不新增、不移除或降级任何首发产品能力
>
> 上位权威：`AGENTS.md`、目标总体架构、产品模块设计、敏捷交付运行模型、PI/Sprint 合同、首发范围冻结记录

## 1. 决策

MetaPlatform 以 PI-0 至 PI-6 的已规划交付内容建立七个有状态的研发目标，而不是把 Docker 部署作为每个 PI 的退出条件。每个 PI 目标由该 PI 的三个 Sprint 子目标组成，仍消费既有 Requirement、Interface、Schema revision、Gate、恢复与回退记录；目标看板不得建立第二份范围、接口或运行状态权威。

每个 PI 达到 `DELIVERABLE`，表示其计划内实现和预部署证据已完整、可集成到全平台候选，但不表示 Feature Done、PI 已关闭、已部署或已上线。只有全部七个 PI 目标均为 `DELIVERABLE` 后，才可启动一个程序级 `UNIFIED_DEPLOY` 目标。该目标先运行全栈本地 Docker Compose 集成验证，再按既有 Cloud、Connected Private、Disconnected Cell 的推广、观察、回退与 `platform-ga` 流程执行。

## 2. 范围与不变量

### 2.1 纳入

- `GOAL-PI-0` 至 `GOAL-PI-6`：分别对应既有七份 PI 合同；每个目标恰好包含三个既有 Sprint ID。
- `GOAL-UNIFIED-DEPLOY`：程序级统一部署目标，不是 PI-7，也不改变 PI-6 的 GA 责任。
- 机器可读 Goal Board、目标状态验证器、目标事件/回执、统一部署候选与本地 Compose 验证入口。
- 在当前 PI/Sprint 文档中增加目标引用和 `DELIVERABLE` 的预部署定义；范围、接口、所有权和验收内容仍由既有注册表拥有。
- 对首发规划冻结的受控变更记录、重新计算冻结输入 Digest 与相同角色审批。

### 2.2 明确不纳入

- 不把 Docker Compose 成功、镜像可构建或健康检查当作 Feature Done、PI Exit 或 GA。
- 不为每个 PI 建立一套独立 Compose、独立数据库或独立权威环境。
- 不允许任何 PI 以 Feature Flag、`NOT_EXERCISED`、mock、未启用容器或“稍后部署”退出已承诺 Requirement。
- 不改变 Employee Runtime、审批、Artifact/Evidence、授权、本体或部署对象的权威归属。

## 3. 目标层级与状态机

```text
GOAL-PI-n
  ├─ GOAL-SPRINT-n.1
  ├─ GOAL-SPRINT-n.2
  └─ GOAL-SPRINT-n.3

GOAL-PI-0 … GOAL-PI-6 all DELIVERABLE
  → GOAL-UNIFIED-DEPLOY
  → local-compose verification
  → topology promotion and platform-ga
```

所有 PI 与 Sprint 目标使用下列状态：

| 状态 | 含义 | 允许进入条件 | 允许离开条件 |
|---|---|---|---|
| `PLANNED` | 已登记、尚未准入 | Goal Board 与既有计划一致 | 所有依赖、DoR、风险归属明确后进入 `READY` |
| `READY` | 可开始研发 | 父目标已允许，依赖目标满足，输入 Digest 固定 | 开始实现后进入 `ACTIVE` |
| `ACTIVE` | 正在研发 | 关联 Sprint 已开始 | 满足 `DELIVERABLE` 或进入 `BLOCKED` |
| `BLOCKED` | 受已登记阻塞约束 | 阻塞记录包含 owner、影响、恢复路径和目标状态 | 阻塞关闭后回到 `READY` 或 `ACTIVE` |
| `DELIVERABLE` | 预部署交付就绪 | 本节 4 的全部判定通过 | 输入或证据失效时进入 `INVALIDATED`；全平台部署后保留为交付历史 |
| `INVALIDATED` | 曾可交付但依据已失效 | 代码、接口、Schema、策略、依赖或证据 Digest 改变 | 重新验证后进入 `READY`、`ACTIVE` 或 `DELIVERABLE` |

`GOAL-UNIFIED-DEPLOY` 使用 `PLANNED`、`READY`、`ACTIVE`、`BLOCKED`、`PASSED`、`FAILED`。`PASSED` 只表示统一部署目标的本地 Compose 与既有推广链路完成；是否正式上线仍完全由 `platform-ga=PASSED` 决定。

## 4. `DELIVERABLE` 判定

一个 Sprint 子目标进入 `DELIVERABLE` 必须同时具有：

1. 所属 Story 的实现、迁移、接口、前端和文档与其 Requirement、Interface Registry、所有权和计划一致。
2. 单元、契约、集成、授权/租户隔离、失败路径、恢复和回退自动化验证通过；每项绑定代码、配置与依赖 Digest。
3. 该 Sprint 所需真实业务 E2E 已完成；不允许用 mock、健康检查或仅人工截图替代。
4. 如含副作用，Run、Lease、lease epoch、Approval、幂等键与不可变 Receipt 已验证；无副作用结论使用 DecisionRecord，不能伪造 Receipt。
5. 该 Sprint 的已知阻塞、风险、Carryover 和尚未执行的目标环境 Gate 已被显式记录。尚未执行的生产/拓扑 Gate 使目标保持“预部署交付就绪”，不得写成 Feature Done。

PI 目标进入 `DELIVERABLE` 必须同时满足：其三个 Sprint 子目标均为 `DELIVERABLE`；PI 文件所列 Schema revision 已经在可回放的开发/集成数据库链验证；PI 的接口消费者契约无悬空引用；所有本 PI 产生的容器镜像可构建并含 SBOM、版本与运行配置契约。容器镜像可构建不需要在该 PI 启动整个平台。

## 5. 统一部署目标

`GOAL-UNIFIED-DEPLOY` 只有在 `GOAL-PI-0` 至 `GOAL-PI-6` 均为 `DELIVERABLE`，且它们引用的代码、Schema、接口、镜像、策略和配置 Digest 汇集为一个 final candidate 后才能进入 `READY`。

执行顺序固定为：

1. 生成 final candidate，锁定提交、镜像、Schema head、接口与配置 Digest。
2. 在一套累积式 `docker compose` 本地环境执行 clean bootstrap、全部迁移、种子化最小演示数据、服务启动、健康/就绪、跨服务契约、四个 MVP 业务 E2E、故障注入、恢复和回退验证。
3. 本地 Compose 通过后，按现有推广计划进入 Cloud、Connected Private、Disconnected Cell 的独立目标环境验收；本地结果不能替代任一拓扑 Gate。
4. 所有推广、观察、恢复、回退和签字汇入既有 `platform-ga`，仅该 Gate 可以声明正式上线。

统一 Compose 只能使用显式版本的服务、配置和数据卷；不可读取来源仓库运行时、个人 Token、生产 Secret 或未审查镜像标签。数据库卷、seed、Artifact 存储和外部模拟器均需有销毁/重建与恢复说明，且不得成为生产证据来源。

## 6. 权威数据与接口

新增机器可读对象仅描述执行状态，字段如下：

| 对象 | 主键 | 必填字段 | 不能拥有的事实 |
|---|---|---|---|
| `DeliveryGoal` | `goal_id` | `kind`、`parent_goal_id`、`pi_id`、`sprint_id`、`status`、`dependency_goal_ids`、`requirement_ids`、`interface_ids`、`evidence_refs`、`input_digest`、`blockers`、`updated_at` | Requirement 定义、接口 Schema、运行状态、Gate 结论 |
| `DeliverableReceipt` | `receipt_id` | `goal_id`、`candidate_commit`、`input_digest`、`test_evidence`、`recovery_evidence`、`rollback_evidence`、`decision`、`issued_at` | 副作用 Receipt、生产批准、GA 结论 |
| `UnifiedDeployCandidate` | `candidate_id` | `goal_id`、`candidate_commit`、`image_digests`、`schema_head`、`interface_digests`、`config_digests`、`compose_digest`、`approvals` | 修改版本或授权事实 |
| `UnifiedDeployReceipt` | `receipt_id` | `candidate_id`、`local_compose_evidence`、`topology_evidence_refs`、`recovery_evidence`、`rollback_evidence`、`decision`、`issued_at` | 替代 `platform-ga` |

Goal Board 只保存引用和 Digest。Requirement、Interface、Migration、Design、Gate、Approval、Artifact、Evidence 和 Runtime 状态继续由既有权威对象与注册表保存。所有写入均需 tenant 以外的 program-governance subject，且不得被业务员工 Run 直接修改。

## 7. 验证、失效与回退

- Goal Board 验证器必须证明：7 个 PI 目标和 21 个 Sprint 子目标一一对应既有 Sprint Board；所有依赖有向无环；每个目标只引用已登记 Requirement/Interface；`DELIVERABLE` 没有缺少证据；`GOAL-UNIFIED-DEPLOY` 不早于全部 PI `DELIVERABLE`。
- 任一引用的代码、接口、Schema、配置、依赖、测试或证据 Digest 变化，验证器必须将对应目标标为 `INVALIDATED`，拒绝使用旧 `DeliverableReceipt`。
- State 与 Deliverable 收据中的候选提交，以及 Invalidation 收据所引用 State 收据中的候选提交，必须由 `refs/heads`、`refs/remotes` 或 `refs/tags` 中的持久 Git ref 可达；仅存在于对象库或 reflog 的提交不是可验证候选。历史候选 `2d58ea88f09ba5888052675ed7e9ac21c0d6e81c` 由本地注释 tag `evidence/goal-state-candidate-2d58ea8` 保留，以保持既有收据的不可变绑定可验证。
- 本地 Compose 验证必须支持：clean bootstrap、持久卷销毁重建、从备份恢复、Schema downgrade/upgrade、服务中断后的恢复和业务对账。
- 统一部署失败时，`GOAL-UNIFIED-DEPLOY=FAILED`，保留失败证据；各 PI 保持 `DELIVERABLE` 或因输入变化变为 `INVALIDATED`，不得倒灌为已上线。

## 8. 冻结变更治理

本设计不修改首发产品范围，但会改变 PI/Sprint 的交付治理语义并新增执行记录。因此实现前必须建立一个受控变更记录，列出受影响的敏捷运行模型、主计划、七份 PI、21 份 Sprint、Sprint Board、验证器、冻结输入和审批人。实现完成后须重新执行覆盖验证，更新冻结输入 Digest、aggregate Digest 和同一角色审批；旧冻结记录保留为历史，不得覆写或宣称仍覆盖新治理语义。

## 9. 验收标准

1. 可由机器验证七个 PI 目标、二十一 Sprint 子目标与已冻结 Requirement/Interface 的双向追踪。
2. `DELIVERABLE` 与 Feature Done、PI Exit、部署、GA 的状态在数据模型、命令输出和文档中明确区分。
3. 全部 PI `DELIVERABLE` 前，统一 Compose 与拓扑推广命令拒绝执行。
4. 全部 PI `DELIVERABLE` 后，统一 Compose 可在空本地环境从已锁定候选完成 bootstrap、演示、故障、恢复和回退验证。
5. 本地 Compose 成功不能使 `platform-ga` 变为 `PASSED`，任一目标拓扑 Gate 缺失或失败均阻止 GA。
6. 任何输入 Digest 漂移、缺少证据、循环依赖或未登记引用均使相关目标不可交付并产出稳定失败代码。
