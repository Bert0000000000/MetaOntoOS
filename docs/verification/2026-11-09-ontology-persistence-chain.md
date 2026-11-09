# 本体中心数据落库链路复核（2026-11-09）

## 1 结论

当前生产版本 `b3d6f78d9d229aaad12f374d3601c93470d1404c` 的写入链路以 **Neo4j 语义内核为唯一模型权威**：

| 写入动作 | 权威存储 | 关键不变量 |
| --- | --- | --- |
| 保存草稿 `saveModel` | Neo4j `OntoKernelModelRevision` | 不可变修订；`expectedRevision` CAS；`operationId` 幂等 |
| 发布 `publishModel` | Neo4j 新修订 + `OntoKernelActiveModel` 指针 | 发布修订后只读；active 指针按 `modelId` 记录 |
| 激活/回滚 `activateModel` | Neo4j active 指针 | 只移动指针，不改已发布修订；锁定当前 active revision |
| 对象/关系数据 `putObject`/`putRelation` | Neo4j 对象/关系修订节点 | 引用已发布模型与对象类型；历史修订只追加 |
| 识别采纳 `adoptRecognitionCandidates` | PG 识别任务 + `model_sync_intents` outbox → Neo4j `auto-*` draft | 采纳只写 draft，不自动发布；flush 失败保持 pending 可重试 |
| 旧建模/登记内部写入 | PG 事务 + 同事务 outbox | `writeModel` 写 PG 后由 `flushModelSync` 镜像到内核 draft |

读取侧（首页星图、本体中心首屏、对象目录、数据中心语义）应以 **工作区绑定模型** 为准：宿主 `models/active` 只接受 `modelId === workspaceId` 的已发布 active 模型；本轮已让本体中心自动首屏使用同一来源，版本目录仅对该模型显示“当前生效”。

## 2 本地实测读回（固定实例）

- `/api/ontology/model`（旧读接口，经内核投影）：33 个对象、38 条关系
- 内核 `models/active`：`local-ontology / 22 / revision 23 / digest d4c5652b...`，33/38
- 数据登记上下文：`revision 22`、`modelId local-ontology`、`version 22`、digest 一致，`source=active-published`，33/38
- 平台首页星图：33 个本体对象、38 条关系、211 个属性
- 本体中心首屏对象目录：33 个对象
- 识别采纳隔离 E2E：PG intent applied（digest `3a671b3b...`）→ 内核 `auto-1` draft（34 objects）→ 显式 publish committed

## 3 已知边界（不是当前 bug）

1. **PG workspace revision 与内核模型 revision 不是同一个计数器**：本地 PG revision 22、内核模型 revision 23。PG revision 只用于旧读/登记 CAS 与 outbox 通道；界面同时展示“版本 22 / 修订 23”时应理解为“模型版本标识 / 内核修订号”，不是两份数据。
2. **目录 `active` 是按 `modelId` 维护的指针**：同一工作区可以存在多个 modelId 各自 active；平台首页与语义服务只认工作区绑定模型。版本目录已改为只给工作区模型显示“当前生效”；其他消费方若直接使用目录 `active` 必须同时校验 `modelId === workspaceId`。
3. **识别采纳落库到 draft 而非 active**：这是产品规则，首页/对象目录在显式发布前不会改变；面板会提示“已写入内核 draft，不会发布”。
4. **`putObject`/`putRelation` 影响对象数据记录**，不会改变模型定义星图的对象类型数量。

## 4 后续建议

- 后端目录契约增加显式的 `workspaceActive`（或拆分 `activeInModel` / `workspaceActive`），避免其他消费方误用按 modelId 的 active。
- 为“首页 active 模型 == 本体中心首屏模型 == 登记上下文 head”增加契约级不变量测试；当前由同一宿主适配器保证，但目录仍可能被其他调用方直接使用。
- 生产排障时优先查看 `model_sync_intents(status<>'applied')` 与内核 active 指针是否一致；本次跨界面不一致的根因属于 active 选择，不是数据丢失。
