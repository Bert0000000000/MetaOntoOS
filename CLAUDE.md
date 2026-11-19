# MetaOntoOS · 数据中心开发工作约定（给 Claude Code）

本仓库是本体驱动企业平台 **MetaOntoOS** 的研发主线。当前阶段目标：**把数据中心能力补完，并推进到可生产**。
本文件是开发约定与工作入口，不是需求文档；需求以 `docs/` 下的方案、计划、契约为准。

## 1 五个中心与职责边界（不可越界）

| 中心 | 职责 | 边界 |
| --- | --- | --- |
| 本体中心 | 业务语义、对象/属性/关系、建模、发布、统一身份与来源绑定 | 不直接存取实际业务事实 |
| 数据中心 | 数据源/连接器、同步与按需查询、技术映射、质量、运算、运行、数据服务、平台记录与源操作实施 | 不编辑业务语义、不组织业务写动作 |
| 应用中心 | 流程/表单/任务、业务写动作的组织与确认、结果核对 | 不直接写数据存储 |
| AI 中心 | 模型/方法、数字员工、知识库组织与检索、评测 | 知识接入的来源连接归数据中心 |
| 共享配置 | 身份、授权策略、凭据、公共参数 | 不承载业务事实 |

硬约束（见 `docs/adr/`）：每个数据域**只有一个写入权威**；跨存储不做全局事务（用发件箱/意图+幂等+可核对回执）；正式产品路径**不允许 mock 回退**；对外调用**只经宿主转发**（宿主令牌是唯一边界）。

## 2 必读文档（按顺序）

1. `docs/superpowers/specs/2026-10-21-ontology-first-database-design.md` — 目标数据库与数据中心架构（T1–T6）
2. `docs/superpowers/plans/2026-10-30-data-layer-target-iterations.md` — I0–I8 迭代实录（含实测与边界，别重复已否定的做法）
3. `docs/operations/2026-11-02-delivery-status.md` — D1–D8 交付状态与遗留风险
4. `docs/superpowers/plans/2026-11-03-data-center-production-p0.md` — 生产 P0 输入清单（E1–E12）与 P2–P5 门槛
5. `docs/api/2026-10-30-semantic-service-contract.md` — 语义服务契约
6. `docs/operations/2026-11-02-production-runbook.md` — 生产拓扑、发布、回滚、备份
7. `docs/superpowers/plans/2026-11-03-data-center-completion-plan.md` — **当前迭代计划（本次工作以此为准）**
8. `docs/discussions/2026-11-03-data-center-gap-analysis.md` — 目标差距分析（为什么做这些）
9. `docs/superpowers/plans/2026-11-05-ontology-consolidation-phase1-4.md` — 本体中心收敛 Phase 1–4（单工作台/内核唯一模型权威/退役与回滚；记录见 `docs/development/2026-11-0*-ontology-consolidation-phase*.md`）

## 3 仓库结构与技术栈

```
backend/            NestJS + Fastify，领域模块化单体（src/<domain>）
backend/migrations/ PostgreSQL 迁移 + manifest.json（唯一清单）
backend/tests/      tsx --test 测试（单元、真库）
frontend/           官网（apps/website）+ 工作台业务包（packages/workbench）
integrations/dsh-workbench/  官方 dsh 宿主、插件、宿主代理（data-api/knowledge-api/semantic-api）
engines/reverse-ontology/    Python 反向本体引擎
infra/tencent/      腾讯云生产发布控制器与 Compose
tools/local-embedding/      本地验收用嵌入服务（非生产）
docs/               架构、ADR、计划、开发记录、运维、验证证据
```

- 后端：NestJS 12 + Fastify、Drizzle ORM、PostgreSQL 17（Supabase 自托管）+ pgvector、Neo4j（本体权威）
- 前端：React 18 + TypeScript 5.9 + Vite 6；工作台为官方 dsh 插件
- Node ≥ 24（CI 24，本机 26）；Windows 本机开发

## 4 本地固定实例（默认不要重启）

固定环境见 `docs/development/local-environment.md`：

| 入口 | 地址 |
| --- | --- |
| 官网/工作台 | http://127.0.0.1:3103 |
| 业务 API | http://127.0.0.1:3104 |
| Supabase PostgreSQL | 127.0.0.1:56422 |
| Neo4j | 127.0.0.1:56643 |
| 私有运行配置 | `D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json` |

常用命令（在仓库根执行）：

```bash
npm run dev:status                 # 查看实例与版本
npm run dev:restart                # 构建后重启固定实例（会改变运行版本，谨慎）
npm run dev:test                   # 启动脚本自身测试（35 项）
node --test scripts/tests/*.test.mjs
```

**不要**在没有明确任务时执行 `dev:restart`、`migrate:*`、`dev:stop`；它们影响正在运行的实例与数据库。

## 5 质量门禁（提交前必须逐项自查）

```bash
npm run typecheck --prefix backend            # 必须 0 error
npm test --prefix backend                     # 单元/集成（真实库需配置）
npm run test:db --prefix backend              # 真库用例（需要一次性库或本地库）
node --test frontend/packages/workbench/tests/*.test.mjs   # 前端测试
npm run typecheck --prefix integrations/dsh-workbench
npm run build --prefix frontend
node scripts/quality-gate.mjs                 # 合并质量门禁（本地自测，任一 FAIL 即退出 1）
node --test scripts/tests/quality-gate.test.mjs   # 门禁自身单测
```

CI（`.github/workflows/ci.yml`）共五个门：`Source tests and builds`、`Browser (prototype-*)`、`Browser (website and official dsh)`、`Workflow validation`、`Merge quality gate`（`scripts/quality-gate.mjs`，检查技术约束清单，见 `docs/quality/technical-constraints.md`）。
**main 必须全绿才允许发布**；Tencent 部署工作流会核对「当前 main + 同 SHA 成功的 CI」。

已知约定：
- 迁移只能改 `backend/migrations/manifest.json` 清单里的文件顺序，新增迁移必须登记、必须可回滚、不得修改已应用迁移（云端按 sha256 记账）。
- 前端功能页挂在 `frontend/packages/workbench/src/features/<domain>/`，数据中页面入口在 `DataCenterPage.tsx`；宿主代理白名单在 `integrations/dsh-workbench/src/*-host.mjs`，新增后端路由必须同步加白名单并补宿主测试。
- 新的后端路由需配套前端契约（`frontend/packages/workbench/src/contracts/`）与测试。
- 权限：后端请求都要求宿主令牌；业务授权由共享配置的 `evaluateAccess`（RLS + 字段掩码）判断，不能只靠界面隐藏。

## 6 数据中心的实现约定

- 六个能力域：数据资产、数据集成、数据治理、数据运算、运行中心、数据服务。当前 UI 是任务式入口（数据目录/数据接入/业务对象/待处理/运行记录/数据服务），新增能力优先复用既有入口，不重开一套与资产脱节的目录。
- 事实与来源：保留原始值、来源、版本、批次与运行证据；失败不替换上一可用版本；不把「部分结果」显示成完整结果。
- 读写分离权威：模型/对象/关系只经语义内核（Neo4j）；事实/文件/向量按领域；PG 只保留审批、审计、版本引用与交易。
- 对外契约：`docs/api/2026-10-30-semantic-service-contract.md` 是唯一外部边界；不新增直连 Cypher/SQL 的对外入口。
- 没有真实来源、真实数据、真实消费方时，明确标注「未验证」，不要把本地等价验收写成生产就绪。

## 7 提交与记录

- 提交信息用 Conventional Commits（英文），例：`feat(data): add database connector registry`。
- 每个迭代必须同时更新：实现、测试、`docs/` 下的计划/交付记录（含实测证据与边界）。
- 未经确认不得：推送到 `origin/main` 之外的分支策略以任务说明为准；不得执行生产发布、生产数据库操作、删除数据卷、`docker down -v`、重置角色密码。
- 秘密不落仓库：凭据只在 `shared/` 私有文件或环境变量，仓库只留 `.example`。
- **多代理约定：** 本工作区可能同时有多个 Agent 会话在写文件（2026-11-03 已发生一次并发切换分支/合并）。默认只在任务分支提交；不要 checkout/merge 他人分支；不要 `git add -A`；提交前用 `git status` 核对只包含自己的文件；发现工作树出现非自己产出的改动时停下报告，不要回滚。

