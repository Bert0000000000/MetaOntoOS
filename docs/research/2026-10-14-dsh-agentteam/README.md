# dsh 作为 AgentTeam 协作基础的源码评估

核验日期：2026-10-14。状态：源码评估与接入建议，尚未确认采用 Agent Teams 插件，未运行上游测试或 MetaOntoOS 接入验证。

## 结论与适用范围

建议优先验证 dsh 原生的实验性 Agent Teams 插件，作为 MetaOntoOS AgentTeam 的协作实现候选。它已具有成员、消息、任务依赖、任务归属、持久化和中断等协作机制，适用于单进程、共享工作目录的团队。

MetaOntoOS 的团队配置、知识与技能引用、业务授权、结果验收及平台运行契约需要通过适配器关联。是否采用该插件，以及是否需要扩展或其他组件，依据锁版后的实测确定。本建议不改变用户已确认的独立平台与 dsh 工具层关系。

## 官方仓库与许可证

| ⭐ Stars | 🍴 Forks | 📅 Last push | 💻 Language | License | Recommendation |
| --- | --- | --- | --- | --- | --- |
| 249,021 | 29,957 | 2026-10-09 10:04 UTC | TypeScript | MIT，已读取原始文件 | 优先验证单进程协作接入，生产采用尚未确定 |

以上为 GitHub API 的本次快照。源码固定在 `d743267388641bc76f17c45ce8b4c231aed1d32c`，与前次上游核验的提交一致。仓库根 package.json 和 Agent Teams profile 包的版本均为 `0.2.1-alpha.2`；这不表示所有包共享该版本，也不表示已选定生产版本。

[原始 LICENSE](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/LICENSE) 为 MIT，许可包含使用、修改、分发和销售软件，要求保留版权与许可声明。第三方依赖仍需按其[声明文件](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/THIRD_PARTY_NOTICES.md)核对。

## 五个关键入口

| 官方文件 | 核验内容 |
| --- | --- |
| [package.json](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/package.json) | TypeScript / Node 插件仓库、根版本与工作区结构 |
| [CLI bin.ts](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/apps/cli/src/bin.ts) | 通过 CLI 与 profile 启动和组合插件 |
| [TeamService](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/packages/experimental/agent-team/src/index.ts) | 成员、消息、任务、等待、中断和恢复的服务入口 |
| [TeamTaskBoard](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/packages/experimental/agent-team/src/task-board.ts) | 任务依赖、领取与指派、版本并发校验和状态转换 |
| [Agent Teams profile patch](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/packages/experimental/agent-team-profile/cordis.patch.yml) | 在 dsh-base 上组合 Team 服务、工具与 UI，使用 spawn / fork 提供者 |

## 已核验的协作机制

| 需求 | 上游机制 | 核验边界 |
| --- | --- | --- |
| 团队成员与任务委托 | Lead 创建具名 teammate，支持 fresh / fork 上下文 | 扁平成员结构，创建与中断由 Lead 发起 |
| 成员间协作 | 成员间或向 Lead 发送消息，目标可继续运行或从持久化状态恢复 | 返回消息进入目标收件箱的标识；仍需核对任务处理结果 |
| 共享任务与分工 | 创建、领取、释放、完成、重开、指派任务 | 状态改变由工具或服务调用发起；结果验收规则需由消费者定义 |
| 任务依赖 | 依赖图校验、依赖满足后才能领取任务 | 不应将任务看板解释为自动执行全部业务流程的证明 |
| 并发变更检查 | expectedRevision 校验，旧版本更新被拒绝 | 面向单进程 Team；跨进程协调不在该实现的支持范围 |
| 持久化与恢复 | 成员和任务写入 Lead 会话日志并 flush；重放形成视图；恢复时核对未完成的成员创建 | 需要持久化会话存储；消息使用目标 Agent 的普通持久化策略 |
| 等待与中断 | 等待变化，Lead 中断成员当前轮次并保留收件箱 | 中断不自动释放任务归属 |
| 结果汇总 | Lead 通过协作消息与成员执行结果组织汇总 | 输出质量、业务正确性与正式业务结果需要平台评测和验收 |

机制对应[Agent Teams 子系统](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/docs/subsystems/agent-team.md)、[Subagents 子系统](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/docs/subsystems/subagent.md)、[任务依赖校验](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/packages/experimental/agent-team/src/task-graph.ts)及[日志提交实现](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/packages/experimental/agent-team/src/journal.ts)。以上为源码核验结论。

## 对接前必须处理的当前限制

根据[Team 包说明](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/packages/experimental/agent-team/README.md)与[profile 包说明](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/packages/experimental/agent-team-profile/README.md)：

- 插件为实验性，默认关闭，profile 依赖 dsh-base 与持久化存储。
- Team 当前限于一个进程和共享工作目录，未支持远程成员、独立工作目录、文件锁或多进程 Team 协调。
- writeScopes 提供写入范围重叠提示；业务权限及并发写入约束需由实际工具与业务服务落实。
- 成员停止、失败或进程退出后，任务不会自动释放给其他成员。
- 新消息发送没有自动重试与显式重发去重保证；目标接受消息与完成处理分别核对。
- 上游 Web 投影会向连接的浏览器发布完整团队视图；平台接入需要核对用户可见范围与界面投影契约。

本次未验证 A2A 互通；Team 内部消息机制与跨进程、跨宿主 Agent 互通分别设计和验证。核心 Subagent 的外部执行提供者也不能直接解释为原生 Team 已支持远程协作。

逐成员资源配置需要单独对接。[SpawnTeammateRequest](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/packages/experimental/agent-team/src/types.ts)直接声明名称、描述、prompt、上下文模式、provider 和取消信号；[TeamRoster](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/packages/experimental/agent-team/src/roster.ts)创建子 Agent 时向 startActivation 传入 prompt 和 parent。逐成员模型、SKILL、方法、工具范围及输出 Schema 的配置映射仍需验证适配方式。核心 Subagent 暴露相关能力，并不代表 Team 创建接口已直接提供这些参数。

## 建议的 MetaOntoOS 职责关系

| 层次 | 建议职责 |
| --- | --- |
| AI 中心的 AgentTeam 产品能力 | 团队与角色配置、知识 / SKILL / 方法引用、任务输入输出、评测和运行投影 |
| dsh 协作适配器 | 锁定插件与接口版本，映射平台委托和宿主内部成员 / 任务引用，传递受约束上下文，接收进展与结果 |
| dsh Agent Teams | 成员创建、内部任务看板、协作消息、等待与中断、宿主内部状态持久化 |
| 本体、数据、应用及共享配置能力 | 提供已发布业务定义、资料与记录、经授权工具、业务任务和实际操作结果 |

平台业务任务通过明确的委托引用关联宿主内部协作任务；Team task 的 completed 表示看板状态，正式业务结果由对应业务能力核对。根据本会话提供的运行状态约束，接入设计还须明确 Employee Runtime 与宿主内部状态的映射，保持平台 Session、WorkItem、Run、Lease、Checkpoint、SubRun 的单一权威；适配方案需经规格或 ADR 明确后实施。

## 建议的验证顺序

1. 固定版本，验证两名 teammate 的创建、消息、依赖任务、等待、中断与汇总。
2. 验证不同成员的知识、SKILL、方法、语义版本与工具访问范围配置能够映射到实际能力。
3. 验证并发任务更新、重复消息处理、进程恢复后的任务归属与结果收集，以及用户可见范围。
4. 通过平台委托和受授权业务工具形成可追踪结果，核对宿主状态与平台运行权威的关联，再决定正式采用范围。

上游存在[双成员协作 E2E 测试](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/apps/cli/tests/agent-team-headless.e2e.ts)和[持久化测试](https://github.com/deepseek-ai/deepseek-harness/blob/d743267388641bc76f17c45ce8b4c231aed1d32c/packages/experimental/agent-team/tests/persistence.spec.ts)。前者使用模型 fixture；本次仅阅读测试源码，未执行测试，尚无 MetaOntoOS 接入或业务验收结果。

本地 sources 目录保存 GitHub API、完整仓库树与本次读取的原始文件，不纳入源码构建。当前平台中心草案见[中心架构评估](../../discussions/2026-10-14-centers-architecture.md)。
