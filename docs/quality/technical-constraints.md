# MetaOntoOS 项目技术约束清单与合并质量门禁

> 本文档由三位技术架构师对仓库进行只读审计后相互审核校验得出（2026-11-19）。
> 审计范围：`CLAUDE.md`、`docs/adr/` 全部决策、领域代码、迁移清单、宿主代理与 CI 配置。
> 门禁实现：`scripts/quality-gate.mjs`，接入 `.github/workflows/ci.yml` 的 `quality-gate` job。PR（`pull_request[main]`）与直推 main（`push[main]`）都执行：push 事件由 CI 注入 `QUALITY_GATE_BASE=${{ github.event.before }}` 作为增量基线，避免 `origin/main` 已前移导致的门禁空跑。
> 目标：把曾经发生过的错误（迁移清单漂移导致生产缺表、宿主代理白名单漏配、出站调用绕过网络策略等）变成机械可查的失败项，防止再次发生。

## 1. 约束总表

### 1.1 数据权威与一致性（架构师 A）

| 编号 | 约束陈述 | 证据 | 可机械检查 |
| --- | --- | --- | --- |
| C-A1 | 模型/对象/关系的唯一写权威是语义内核（Neo4j），PostgreSQL 不保存第二份模型内容权威 | `docs/adr/0017-neo4j-ontology-authority.md:17-24`；`docs/adr/0019-kernel-first-model-change.md:22-31,150`；`docs/superpowers/specs/2026-10-21-ontology-first-database-design.md:63-74`；`backend/src/ontology-kernel/platform-authority.ts:34`；`backend/src/ontology/repository.ts:367-374` | 是（白名单 + 豁免登记） |
| C-A2 | 每张表只有一个写入模块；表 → 模块归属必须显式登记 | `docs/adr/0008*`；`docs/adr/0017*:17-24`；`backend/migrations/0004_recognition.sql:26-29` | 部分（需豁免清单） |
| C-A3 | 跨存储不做全局事务：发件箱 + 幂等 + 可核对回执 + 补偿 | spec `:86-88`；`docs/adr/0019*:22-31,68-81,122-150`；`backend/src/data/lineage-outbox.ts:12-18`；`backend/src/data/event-store.ts:14`（`EVENT_REPLAY_MAX=3`）；`backend/src/data/event-relay.ts:72-84`；`backend/src/ontology-kernel/service.ts:55-71,143-148` | 部分 |
| C-A4 | 失败不替换上一可用版本（指针推进与成功状态必须同事务） | `backend/src/data/integration-runs.ts:168-186`（:173 抛 `DATA_RUN_INCOMPLETE`，:181 同事务推进）；:212 fail；:226 cancel | 是 |
| C-A5 | 不把部分结果显示成完整结果 | `backend/src/ontology/object-query.ts:88`；`backend/src/ontology/bound-data.ts:162,168`（`DATA_INCOMPLETE`）；`backend/src/data/repository.ts:208,255,369`（`DATA_RUN_UNAVAILABLE`）；`backend/src/data/dataset-partition.ts:96-110`；`backend/src/data/impact-analysis.ts:168,334` | 是（错误码集合锚点） |
| C-A6 | 事实保留原始值、来源、版本、批次与运行证据；写用 CAS（乐观锁） | `docs/adr/0005*`、`docs/adr/0006*`（多来源冲突保留；业务记录层尚无实现证据）；`backend/src/data/object-state.ts:143-159`（`STATE_REVISION_CONFLICT`）；`backend/src/data/integration-runs.ts:160`；`backend/src/data/file-store.ts:81-85` | 部分 |
| C-A7 | 写幂等：稳定 requestId + UNIQUE + 冲突检测 | `docs/adr/0019*:33-38,68-71`；`backend/src/recognition/repository.ts:331-337`；`backend/migrations/0004*:15`、`0012*:2-4`、`0015*:5-8,22,34`；`backend/src/data/kernel-first-registration.ts:60-62,97-99` | 部分 |
| C-A8 | PG 中的模型投影只读派生（归档快照不得被误认为当前模型） | `docs/adr/0018*:38,67`；`docs/adr/0020*`；`backend/src/ontology/repository.ts:382-399`；`backend/src/ontology/query-routing.ts:10` | 是 |
| C-A9 | 模型变更跨进程并发须显式声明（advisory lock 或内核 CAS 至少其一） | `backend/src/ontology-kernel/model-change-lock.ts`；`docs/adr/0019*:166-168` | 部分 |
| C-A10 | 回滚前必须对账（`RECONCILIATION_REQUIRED` 须人工核对，禁止无条件重放） | `docs/adr/0019*:230-240`；`backend/src/recognition/repository.ts:316` | 部分 |
| C-A11 | 失败可见性契约：pending/conflict/failed/unknown/applied 不得显示为已生效 | `docs/adr/0019*:75-81` | 部分 |
| C-A12 | 多来源冲突保留并核对例外，禁止静默覆盖冲突值 | `docs/adr/0006*` | 部分 |
| C-A13 | DB 层写权限强制：新表 REVOKE ALL 后显式最小 GRANT；insert-only 表不得 GRANT UPDATE | `backend/migrations/0004_recognition.sql:26-29`；`backend/migrations/0033_service_calls.sql:28-29` | 是 |

### 1.2 网络与安全边界（架构师 B）

| 编号 | 约束陈述 | 证据 | 可机械检查 |
| --- | --- | --- | --- |
| C-B1 | 宿主令牌是唯一边界：后端全部请求走 `timingSafeEqual(sha256)` 全局守卫，豁免集合 = `GET /health` + `POST /api/internal/dsh/feature` + `POST /api/internal/dsh/version`（登记集合，`NET-03` 校验） | `backend/src/app.ts:353-357,365`；`docs/api/2026-10-30-semantic-service-contract.md:13-19,21`；`docs/operations/2026-11-02-production-runbook.md:150`；`integrations/dsh-workbench/src/ontology-api-host.mjs:45-50` | 是 |
| C-B2 | 出站调用必须经网络策略批准（allowedOrigins 精确批准 + 地址钉扎/公网校验 + DNS 数量限制） | `backend/src/ai/model-network.ts:20-29`；`backend/src/data/http-network.ts:41-57`（:49 屏蔽 metadata 主机）；`backend/src/config.ts:84-85` | 部分 |
| C-B3 | 外部 PG 只读连接器：连接级只读 + 连接后强制断言，调用方不得提供 SQL | `backend/src/data/postgres-transport.ts:63-67,122-125,150`（`DATA_POSTGRES_NOT_READ_ONLY`） | 是 |
| C-B4 | 不新增直连 Cypher/SQL 的对外入口 | 契约 `:186`；`docs/adr/0017*:39`；`backend/src/data/postgres-transport.ts:150`；`integrations/dsh-workbench/src/semantic-api-host.mjs:71-76` | 部分 |
| C-B5 | 秘密不落仓库（私有配置只在 `backend/.local/`、`shared/`，仓库只留 `.example`） | `backend/.gitignore:2`；`git ls-files shared/` 为空；`infra/tencent/embedding.env.example` | 是 |
| C-B6 | 无后门豁免面：守卫豁免集合 ⊆ 登记集合 | `backend/src/app.ts:355,307,365,375` | 是 |
| C-B7 | 业务授权必经 `evaluateAccess`（RLS + 字段掩码），不能只靠界面隐藏 | `backend/src/shared/domain.ts:82-101`；`backend/src/app.ts:92-97`；消费方 7 处（`backend/src/knowledge/repository.ts:75` 等） | 部分 |
| C-B8 | 身份边界：宿主只透传严格白名单 cookie/身份头 | `integrations/dsh-workbench/src/ontology-api-host.mjs:32-38`；`integrations/dsh-workbench/src/application-api-host.mjs:17,30`；`integrations/dsh-workbench/src/personal-runtime-gateway.mjs:52,198,211` | 是 |
| C-B9 | 模型出站收紧：DNS 一次解析 + pinnedLookup + 响应上限 + 密钥打码 | `backend/src/ai/model-transport.ts:61-62,66-71,81-82`；`backend/src/config.ts:104-107`；`backend/src/recognition/transport-config.ts` | 部分 |
| C-B10 | 生产 loopback 绑定（PG 仅 `127.0.0.1:56422`） | runbook `:17`；`backend/src/config.ts:119` | 是 |
| C-B11 | 个人运行时容器沙箱：`--cap-drop=ALL`、`no-new-privileges`、只读挂载、端口只发布 127.0.0.1、禁 token 查询参数 | `integrations/dsh-workbench/src/personal-runtime-pool.mjs`；`integrations/dsh-workbench/src/personal-runtime-gateway.mjs:154,206-209` | 部分 |
| C-B12 | 受限数据库角色权限漂移检测（nosuperuser/nocreatedb/nobypassrls） | `infra/tencent/migrate.mjs:13-18` | 是 |

### 1.3 交付与演进纪律（架构师 C）

| 编号 | 约束陈述 | 证据 | 可机械检查 |
| --- | --- | --- | --- |
| C-C1 | 迁移单一清单权威（所有入口读 `manifest.json`，不允许各自维护数组） | `backend/scripts/migration-manifest.mjs:2,6,17`（:6 事故注释：cloud 与 CI 清单都漏 0018/0019 → 生产缺表） | 是 |
| C-C2 | 已应用迁移不可变 + 可回滚（清单外已应用 → 拒绝；sha256 记账） | `infra/tencent/migrate.mjs:20,24-28`；completion-plan `:615,654`；delivery-status `:94` | 是 |
| C-C3 | 新后端路由必须同步宿主代理白名单 + 宿主测试 | `integrations/dsh-workbench/src/data-api-host.mjs:53-59,88-91,108-120`；`integrations/dsh-workbench/test/data-api-host.test.mjs:227-236,702-730` | 是 |
| C-C4 | 新路由配套前端契约 + 测试 | `frontend/packages/workbench/src/contracts/data.ts:280`；`frontend/packages/workbench/src/services/http-data-service.ts:1052-1070` | 部分 |
| C-C5 | CI 四门全绿 + 同 SHA 才允许发布 | `.github/workflows/ci.yml`；`infra/tencent/ci_gate.py:16-19,37-43`；`tencent-deploy.yml:42-46` | 是 |
| C-C6 | Conventional Commits（英文） | CLAUDE.md §7（实测 `--no-merges -40` 全合规） | 是 |
| C-C7 | 迭代必须同步更新实现 + 测试 + docs | completion-plan `:94,248,484,608`；`docs/adr/0016*:21`；`docs/adr/0014*:45` | 部分（警告级） |
| C-C8 | Lead 复核 | CLAUDE.md §7 | 否（人工） |
| C-C9 | 契约加性 + 同批次升级 | `docs/adr/0018*:61,79`；`docs/adr/0020*:67`；`docs/adr/0013*:21` | 否 |
| C-C10 | 正式产品路径不允许 mock 回退 | CLAUDE.md §1；completion-plan `:22,248` | 部分（告警） |
| C-C11 | 对外调用只经宿主转发（≡C-B1） | `integrations/dsh-workbench/src/account-webserver.mjs:13` | 是 |
| C-C12 | 多代理纪律：只提交自己的文件、不 `git add -A` | CLAUDE.md §7 | 否（人工） |
| C-C13 | 重大技术决策必须落 ADR/契约 | `docs/adr/` 惯例 | 部分 |
| C-C14 | 回填迁移按 `requiresOriginalBackfill` 两阶段执行 | `backend/migrations/manifest.json:200-206`；`infra/tencent/migrate.mjs:32-49` | 是 |
| C-C15 | 宿主测试必须断言转发目标 URL | `integrations/dsh-workbench/test/data-api-host.test.mjs:236` | 是 |

## 2. 风险登记

### 2.1 数据权威（A）

| 风险 | 说明 | 处置 |
| --- | --- | --- |
| R1 | legacy flush 绕内核命令层（`backend/src/ontology/repository.ts:140` 直调 `store.saveModel`，无 operationId/CAS） | 门禁禁止新增 legacy 写入；退役跟踪 |
| R2 | `recognition_tasks` 双写者（`recognition/repository.ts:83` 与 `data/registration.ts:120,203`） | 豁免登记 + 限期收敛 |
| R3 | `observability/service-calls.ts:32` 写 `metaontoos_data.service_calls`（模块-表归属漂移） | 表级归属登记而非 schema 级 |
| R4 | kernelMode 下 objects/drafts 仍 delete+insert 全量重写（`ontology/repository.ts:358-364`） | 退役时点跟踪 |
| R5 | `0029_restore_recognition_grants.sql` manifest group=ontology 却 GRANT recognition 表（组-表漂移） | 豁免登记 |
| R6 | legacy adopt 无单语句幂等（`ontology/repository.ts:260`） | 豁免登记 |
| R7 | `complete` 语义两义（`data/repository.ts:294` vs `bound-data.ts:115`） | 文档澄清 |

### 2.2 网络与安全（B）

| 风险 | 说明 | 处置 |
| --- | --- | --- |
| R-B1 | 🟠 `backend/src/knowledge/embedding.ts:15-23` 出站未收口（无 allowedOrigins/钉扎）——唯一实质性缺口 | 门禁登记豁免 + 关联跟踪单 |
| R-B2 | 🟡 object-store/provider/neo4j-client 三处受控例外应建「受控出站清单」 | 清单化 |
| R-B3 | 🟡 钉扎表运行态只能运行时验证 | CI 配置冒烟（后续） |
| R-B4 | 🟡 `personal-runtime-gateway.mjs:121` 裸 node:http | 精确豁免 |
| R-B5 | 🟢 `frontend/.../model-editor-model.ts:4` 默认 endpoint `https://api.deepseek.com` | 白名单 |
| R-B6 | 🟢 工作树他人改动（4 个 feature CSS + 未跟踪脚本） | 仅报告 |

### 2.3 交付与演进（C）

| 风险 | 说明 | 处置 |
| --- | --- | --- |
| C-风险 1 | 发布绕过 CI 两次先例（delivery-status `:67` 54142d4d、`:94` a2b0ea96） | 门禁 + ci_gate 收敛 |
| C-风险 2 | main 上 17 个既有环境守卫失败（completion-plan `:484`） | 门禁以「新增 diff」为语义，不全仓全绿 |
| C-风险 3 | 无 commitlint/husky | G7 门禁接管 |
| C-风险 4 | 迁移清单历史漂移事故 | G1/G2 门禁化 |
| C-风险 5 | 交付记录滞后 | 人工 |
| C-风险 6 | 手动 dispatch 已被 `ci_gate.py:37-43` 收敛 | 保持 |
| C-风险 7 | 回滚边界缺陷 | 跟踪 |
| C-风险 8 | 工作树他人改动佐证多代理纪律 | 人工 |

## 3. 门禁映射表

| 检查项 | 来源编号 | gate 检查 ID | 语义 |
| --- | --- | --- | --- |
| 迁移清单一致 + 登记 | C-C1/G1 + A-M10 | `MIG-01` | manifest 与目录一致，无重复 |
| 迁移不可变 + 回滚标记 | C-C2/G2/G3 | `MIG-02`/`MIG-03` | 已应用迁移被改即失败（含改名移出，`--no-renames` 捕获）；新增迁移须回滚标记 |
| backfill 两阶段标记 | C-C14 | 第二批 | `requiresOriginalBackfill` 检查未实现，如实登记 |
| 路由-宿主白名单 + 宿主测试 | C-C3/G4/G5 | `NET-05` | 新路由必须出现在宿主 METHODS 白名单与宿主测试（改名按新增处理） |
| 宿主上游令牌 + 测试断言转发 URL | C-B1/NET-12 + C-C15 | 第二批 | v1 未实现，如实登记 |
| 前端契约配套 | C-C4/G6 | 第二批 | `REL-03` 仅含文档同步与 mock 告警，无契约检查 |
| CI 四门自检 + 同 SHA | C-C5/G9 | `REL-02` | ci.yml 结构自检（无条件执行，含 needs 全量校验） |
| Conventional Commits | C-C6/G7 | `REL-01` | 提交信息正则 |
| 文档同步 | C-C7/G8 | `REL-03` | 警告级 |
| 缺陷关闭需回归检查 | 用户防复发要求（2026-12-02） | `QA-01` | 台账已修复/已关闭项必须有可执行回归命令，且引用测试文件存在 |
| mock 回退告警 | C-C10 | `REL-03` | 警告级：新增实现行含 mock/stub 关键词即告警 |
| 出站收口 | B-NET-01（C-B2/C-B9） | `NET-01` | 9 文件允许清单 + embedding 豁免（R-B1） |
| 秘密 + 私有配置 | B-NET-05/06（C-B5） | `NET-02` | 新增行秘密扫描 + 私有路径边界 |
| 守卫豁免面 | B-NET-09（C-B6） | `NET-03` | app.ts 变更时锚点校验 |
| PG 只读断言 | B-NET-07（C-B3） | `NET-04` | postgres-transport.ts 变更时锚点校验 |
| 授权消费链 | B-NET-08（C-B7） | 第二批 | 只读豁免路由清单先行 |
| 内核单写 | A-M1（C-A1） | `DA-01` | ontology/repository.ts 变更时锚点校验 |
| 表-模块单写 | A-M2（C-A2） | 第二批 | 归属登记先行 |
| 模型内容不入 PG | A-M3（C-A8） | 第二批 | 退役追踪先行 |
| 幂等插入 | A-M4（C-A7） | `DA-03` | recognition/repository.ts 变更时锚点校验 |
| 失败不推进 | A-M5（C-A4） | `DA-02` | integration-runs.ts 变更时锚点校验 |
| 完整性门 | A-M6（C-A5） | `DA-04` | 错误码集合锚点 |
| 发件箱同事务 | A-M7（C-A3） | 第二批 | — |
| 稳定 requestId | A-M8 | 第二批 | 禁 randomUUID（业务写路径） |
| 回执在 committed 之后 | A-M9 | 第二批 | — |
| 通道 fail-closed | A-M11 | `DA-05` | 通道配置非法必须抛错（adoption + registration 两处，锚点文件已按实际路径登记） |
| 知识库编码失效 | KB-001 | `LINT-01` | repository.ts 必须保留 U+FFFD 拒绝与 `INVALID_ENCODING` |
| 缺失版本契约 | ONT-001 | `LINT-02` | 缺失模型版本必须 404 `MODEL_NOT_FOUND`，不得 200 null |
| API 安全头 | aud-dsh-05 | `LINT-03` | 全局响应含 nosniff 与 no-store |
| 编辑器可退出 | A6 | `LINT-04` | 工作台状态含 `closeEditor()`，编辑器含返回按钮 |
| 宿主白名单漏项 | AI-001 | `LINT-05` | AI 员工 `/employees` 必须在宿主 methods 白名单 |
| 语义命令误拒数值 schema 版本 | R2-APP-01 | `LINT-06` | `execution`/`runtime` 的 `version: 1` 不得按公开 ID 校验 |
| 个人运行时健康检查地址错误 | R6-DSH-01 | `LINT-07` | 容器只监听桥接 IPv4，HEALTHCHECK 必须探测同一非 internal 地址，不能固定 127.0.0.1 |
| 包装后的数据库取消错误误报 500 | R6-CORE-01 | `LINT-08` | Drizzle 包装的 `57014`/`55P03` 必须沿 `cause` 链识别为可重试 503，不能只看外层错误 |
| 共享工作区授权读锁阻塞写事务导致 503 | R6-CORE-02 | `LOCK-01` | 共享 workspace 授权读使用 `FOR KEY SHARE`，写事务使用 `FOR NO KEY UPDATE`，不得回退为 `FOR SHARE` |
| 模型出站钉扎 + 策略接线 | B-NET-10 | 第二批 | `NET-01` 只检查出站原语位置；钉扎语义检查未实现，如实登记 |
| 前端同源 | B-NET-11 | 第二批 | 白名单先行 |
| ADR/契约登记 | C-C13 | 第二批 | — |

**第一批（P0，已实现于 v1 gate）**：`MIG-01`、`MIG-02`、`MIG-03`、`NET-01`、`NET-02`、`NET-03`、`NET-04`、`NET-05`、`DA-01`、`DA-02`、`DA-03`、`DA-04`、`DA-05`、`LINT-01`、`LINT-02`、`LINT-03`、`LINT-04a`、`LINT-04b`、`LINT-05`、`LINT-06`、`LINT-07`、`LINT-08`、`LOCK-01`、`REL-01`、`REL-02`、`REL-03`（警告，含 mock 关键词告警）。
**第二批（P1，需先建豁免清单/治理）**：表-模块归属登记（R2/R3 豁免）、授权豁免清单、模型内容退役追踪、发件箱同事务、稳定 requestId、回执时序、前端同源白名单、ADR 登记、backfill 两阶段标记（C-C14）、宿主上游令牌与转发 URL 断言（C-C15）、前端契约检查（C-C4）、模型出站钉扎语义（B-NET-10）。

## 4. 上线前提与边界

1. **diff 语义**：门禁以 `git merge-base(origin/main, HEAD)` 为基线，只检查本次 PR 的**新增改动**，不做全仓全绿（main 上 17 个既有环境守卫失败先例仍在处置中）。push 到 main 时由 CI 注入 `QUALITY_GATE_BASE=github.event.before` 作为基线（首次推送的 40 个 0 自动回退 merge-base）。
2. **现存违规豁免登记**：R-B1（`embedding.ts`）在 `NET-01` 的 `EGRESS_EXEMPT` 中登记豁免；R1/R2/R4/R5/R6 属表级归属与 legacy 治理范畴，v1 无对应检查可豁免，登记在本文档 §2 风险表、由第二批检查（A-M2 等）覆盖后限期处置。脚本内另有固定豁免：秘密扫描豁免 `tests/fixture/snapshots` 路径，守卫豁免集合 = `GET /health` + 2 个 `/api/internal/dsh/*`（镜像 `app.ts:355,365` 现状）。
3. **扫描域边界**：`NET-01` 只扫 `backend/src/**/*.ts`；`integrations/`、`frontend/`、`scripts/` 不在扫描域（R-B4/R-B5 的「豁免」因此不适用，改为登记跟踪）。锚点类检查（`NET-03/NET-04/DA-*`）在剥离行注释与块注释后匹配，注释里的锚点串不视为实现证据；但等价改写（加空格/换行）会触发误报，属已知代价。
4. **信任边界**：`quality-gate` job 执行的是 PR 合并引用内的脚本版本，PR 可篡改脚本自证清白；`.github/CODEOWNERS` 将工作流与门禁脚本纳入必需评审目录，分支保护（必需检查）仍需仓库管理员在 GitHub 侧启用。
5. **门禁自身演进**：新增/修改约束必须同步更新本文档与 `scripts/quality-gate.mjs`，并补 gate 自测（`node --test scripts/tests/quality-gate.test.mjs`）。
6. **不可机械化的约束**（C-C8 Lead 复核、C-C12 多代理纪律等）保留人工执行，不在 gate 中强做。

## 5. 交叉验证与修复记录（2026-11-19）

门禁上线后由两路只读交叉验证（DSH 子代理「文档↔实现一致性」+ Claude Code CLI「CI 集成与运维」）复核，发现并修复：

| 问题 | 严重度 | 修复 |
| --- | --- | --- |
| `DA-05b` 锚点文件路径登记错误（`recognition/kernel-first-registration.ts` 不存在，实际在 `data/`），死检查 | P0 | 改正路径；新增「ANCHOR_CHECKS 文件存在性」单测 |
| `push[main]` 下 `origin/main == HEAD` 使门禁空跑（16/18 项假绿） | P0 | CI 注入 `QUALITY_GATE_BASE=github.event.before`；脚本支持 env 覆盖并校验提交有效性 |
| `REL-02` 的 ci 聚合 job 切片失效（字面量 split + CRLF + 全文件回退），后续 job 的 needs 可冒充 | P1 | 重写为 `analyzeCiYaml` 纯函数：LF 归一、job 块解析、needs 全量校验（含块序列写法）、缺聚合 job 直接失败、无条件执行；补 4 组单测 |
| 锚点检查可被「注释保留锚点、删除实现」绕过 | P1 | 所有锚点/出站/秘密检查先剥离行注释与块注释 |
| 本地自测看不到工作树/暂存新增行；改名（R）绕过 NET-05、MIG-02 | P1 | `addedLines` 合并三个 diff 源；`collectChanged` 用 `--no-renames`；`NET-05` 把 R 按 A 处理 |
| `NET-01` 模式外原语（`http.get`/`dgram`/`WebSocket`/`globalThis.fetch` 等）漏检 | P2 | 扩充 `EGRESS_PATTERNS` |
| `REL-03` 无 mock 检测（文档声称已实现） | P2 | 新增 `checkMockKeywords` 警告级检测 |
| 文档与实现不符（C-C4/C-C10/C-C14/B-NET-10/NET-05 上游令牌、R1/R2/R4/R5 豁免、C-B1 豁免集合） | P2 | 本文档 §1/§3/§4 如实修订；未实现项降级为第二批 |
| 门禁脚本可被被测 PR 篡改 | P3 | 新增 `.github/CODEOWNERS`（工作流+门禁脚本+约束文档目录）；信任边界写入 §4.4 |
