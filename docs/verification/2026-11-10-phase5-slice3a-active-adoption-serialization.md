# Phase 5 Slice 3A：active-published 并发采纳串行化（验证记录）

日期：2026-11-10。分支：`feat/ontology-platform-phase5`（基于 Slice 2C 提交 `8e7750ae`；未推送、未合并 main）。
本轮修复 Slice 2C 确认的“两个不同 operationId 同时从 active-published 新建 draft”双赢家问题；
**默认通道仍是 legacy，未启用固定实例/生产，未发布**。

## 1 本轮结论

- 新增 `backend/src/ontology-kernel/model-change-lock.ts`：基于 PostgreSQL **session advisory lock**
  的 `(workspaceId, modelId)` 级串行化，锁客户端与 `OntologyRepository` 的识别读写连接池分开。
- `KernelFirstRecognitionAdoption` 将“读取 head → 只读计划 → 二次 head 复核 → `saveInternalDraft`
  → PG applied”放入该锁；已 applied 重放与内核 operation marker 恢复仍在锁外作为快速路径，锁内再次
  查询 PG applied 以覆盖“等待期间同 operationId 已完成”的重复。
- 隔离 Neo4j + 一次性 PostgreSQL E2E **6/6 pass**。从 active 同时开始的两个不同 operationId
  **都提交**，但只产生**一个** `auto-kf-*` draft（revision 1→2），不再出现
  `INTERNAL_DRAFT_AMBIGUOUS`。
- `npm run typecheck --prefix backend` **0 error**；legacy 采纳 + Slice 2B 单测 + 内部写入器 +
  新增锁单测 **38/38**；kernel platform **67/67**。

## 2 并发语义（设计）

| 场景 | Slice 2C（修复前） | Slice 3A（现在） |
| --- | --- | --- |
| 两个不同 operationId 从 active-published 同时开始 | 两个 `auto-kf-*` draft，head 后续 `INTERNAL_DRAFT_AMBIGUOUS` | 串行：先到者新建 draft（revision 1），后到者读到该 draft 后追加（revision 2）；两者都 `committed`，一个 draft |
| 两个不同 operationId 从唯一 `auto-*` draft 同时开始 | 一个提交、一个 `REVISION_CONFLICT` | 串行：两者都提交，各追加一个修订（1→2→3） |
| 同一 operationId 的并发重复 | 内核 marker 返回原 receipt | 锁内复查 PG applied，命中直接返回原 receipt；不走 planning/写内核 |
| 与 `publishModel`/`activateModel` 并发 | `REVISION_CONFLICT`，active 不被采纳移动 | 不变（发布/激活不取锁，head 复核返回冲突） |
| 锁等待超时 | 无（无锁） | `rejected` + `MODEL_CHANGE_LOCK_TIMEOUT`，不写内核/PG receipt |

锁只保证**接入该锁的内部采纳**之间串行。legacy `flushModelSync`、用户 `saveModel`、数据登记等
未接入的写入者不受该锁约束，竞争仍由内核 CAS / head 复核显式暴露；本锁不是“内核唯一 writer”的证明。

## 3 实现要点

`backend/src/ontology-kernel/model-change-lock.ts`

- 锁键：`SHA-256("metaontoos:model-change\0" + workspaceId + "\0" + modelId)` 前 8 字节拆成两个
  int4，供 `pg_try_advisory_lock(int4,int4)`；跨进程/重启稳定。
- 会话：独立 `postgres` 客户端（默认 `max=4`）`reserve()` 一条连接；与识别 PG 读写事务不共享连接池。
- 获取：reserve 与 `pg_try_advisory_lock` 轮询共享一个总 deadline（默认 15s，轮询 50ms）。
- 释放：`finally` 中 `pg_advisory_unlock` + `release()`；正常、异常、冲突、超时都释放。
  reserve 在超时后才完成时会显式 `release()`，避免连接泄漏。
- 错误：超时抛 `KernelError('MODEL_CHANGE_LOCK_TIMEOUT', ...)`，由 `OntologyKernelService` 映射为
  `{state:'rejected', code:'MODEL_CHANGE_LOCK_TIMEOUT'}`。
- 锁内不做外部 AI/解析/网络长任务；只有 PG 读、内核读/写与 PG applied 写。

`backend/src/recognition/kernel-first-adoption.ts`

- 快速路径（锁外）：PG applied 重放 → 内核 operation marker 恢复。
- 临界区（锁内）：再次 PG applied 复查 → active 校验 → head → 只读计划 → 二次 head 复核 →
  `saveInternalDraft` → PG applied。
- legacy 执行器与默认通道未改。

## 4 真实命令与环境

工作目录：仓库根。Neo4j 连接值从私有配置
`D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json` 的 `ontologyKernel` 读取，不打印、
不落仓库；namespace 强制非固定 `p5-kf-slice3a`。一次性库由 `.local/scratch-db2.mjs` 在
`127.0.0.1:56422` 创建并删除；未执行 `dev:restart`/`migrate:*`，未写固定实例/生产库。

```bash
node -e "
const {spawnSync}=require('node:child_process');
const k=require('D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json').ontologyKernel;
const command='npx --prefix backend tsx --test --test-concurrency=1 backend/tests/recognition-kernel-first-adoption-channel.test.ts';
const r=spawnSync(process.execPath,['.local/scratch-db2.mjs',command],{stdio:'inherit',env:{...process.env,
  METAONTOOS_NEO4J_ORIGIN:k.origin,METAONTOOS_NEO4J_USER:k.username,METAONTOOS_NEO4J_PASSWORD:k.password,
  METAONTOOS_NEO4J_NAMESPACE:'p5-kf-slice3a'}});
process.exit(r.status??1);
"
```

## 5 真实执行结果

| 命令 | 结果 |
| --- | --- |
| `npm run typecheck --prefix backend` | **0 error** |
| `.local/scratch-db2.mjs` + `recognition-kernel-first-adoption-channel.test.ts` | **6/6 pass**（17.7s，隔离 Neo4j + 一次性 PG） |
| `npx --prefix backend tsx --test --test-concurrency=1 backend/tests/recognition-kernel-adoption.test.ts backend/tests/recognition-kernel-first-adoption.test.ts backend/tests/ontology-kernel-platform-internal-writer.test.ts backend/tests/model-change-lock.test.ts` | **38/38 pass** |
| `npm run test:ontology-kernel-platform --prefix backend` | **67/67 pass** |

### 5.1 E2E 场景

| 场景 | 断言 | 结果 |
| --- | --- | --- |
| 主采纳 | 一个 `auto-kf-*` draft；active v22 不变；PG 无快照/intents/objects；receipt 含 kernel 指针；同 operationId 重放无第二修订；不同 payload `OPERATION_CONFLICT` | ✅ |
| 唯一 draft head 并发不同 operationId | 通过 `beforeLock` 屏障让两者同时到达锁；串行后两者都 `committed`，draft 1→2→3；两条 receipt、两个任务完成；`sections.source` 含三个对象 | ✅ |
| **active-published 并发不同 operationId（本轮新增）** | 两者都到锁；恰好**一个** `auto-*` draft（revision 2），版本等于其中一个 operationId 派生值；两个 `committed`；无 `INTERNAL_DRAFT_AMBIGUOUS`；active v22；两个对象都进入 `sections.source`；两条 receipt、两个任务、两个 operation marker | ✅ |
| publish 插入 | 计划窗口内真实 `publishModel` → 采纳 `REVISION_CONFLICT`，active 只由发布移动 | ✅ |
| activate 插入 | 计划窗口内真实 `activateModel` → `REVISION_CONFLICT`（`actualRevision=21`），不写 operation/receipt | ✅ |
| PG applied 失败恢复 | 内核 1 个修订、命令 `unknown`；同 operationId 从 marker 恢复并补写 receipt，不二次写内核；`sections.source` 无损 | ✅ |

### 5.2 锁单测

`backend/tests/model-change-lock.test.ts`（fake client，无数据库）：

- 锁键稳定、区分 workspace/model、int4 范围合法；
- 成功路径顺序为 `try → callback → unlock → release`；
- 回调抛错仍解锁并释放；
- 竞争时轮询并在 deadline 内获取；
- 永不授予 → `MODEL_CHANGE_LOCK_TIMEOUT`，回调不执行，连接释放；
- reserve 错过 deadline → 超时；随后完成的 reserve 被显式 release，不泄漏。

### 5.3 执行器单测

- 正常路径事件顺序加入 `lock-enter/lock-exit`，临界区确在锁内；
- 新增“等待锁期间同 operationId 已完成” → 锁内 applied 复查返回原 receipt，零内核写入；
- 既有 applied 重放、marker 恢复、冲突、拒绝、unknown、head 变化、sections 保真断言全部保留。

## 6 失败与回滚

- 关闭/移除 `METAONTOOS_RECOGNITION_ADOPTION_CHANNEL`（或设为 `legacy`）即回到 legacy；无数据迁移。
- advisory lock 是会话级协调状态，不是持久数据；进程退出/会话结束自动释放，显式路径在 `finally`
  解锁并归还连接，无需清理。
- 已写入的 `auto-*` draft、内核 operation marker、`recognition_adoptions` receipt 不删除、不发布。
- 锁超时是显式拒绝（`MODEL_CHANGE_LOCK_TIMEOUT`），可重试；不会把未完成的采纳显示成已生效。

## 7 边界与未验证

- 锁只覆盖 kernel-first 采纳临界区；legacy flush、用户 `saveModel`、数据登记等未接入。
- 锁键不包含内核 namespace：不同 namespace 的相同 workspaceId 会多串行（安全，但非最优）。
- 未做 OS 级随机时序压测；并发窗口用确定性 `beforeLock` 屏障复现。
- 数据登记尚未接入 kernel-first writer；未在固定实例/生产启用新通道；默认仍 legacy。
- 未推送、未合并 main、未发布。
