# MetaOntoOS 本体全生命周期 · 安全与治理架构复核

- **角色**：安全与治理架构师（多角色审视，支持 `tasks=multi-role-review`）
- **审查对象**：本体类型草稿 / 校验 / 发布 / 采纳 / 实例维护（平台记录）及生产发布路径
- **代码基线**：`main` `ce0ef4cc12138dda2158a6c9cd7f7f1b9d467a8e`；文中行号以该提交为准。审查期间工作树出现其他角色的并发改动（ontology-kernel、recognition、PlatformRecordsPanel、semantic-type-selection 等），本报告**未纳入、未验证**这些未提交改动。
- **线上基线（来自验收文档，不来自本机探测）**：`3fffd750`（`docs/development/2026-12-14-prod-lifecycle-user-acceptance.md:3-4,35-41`）
- **方式与边界**：只读审查源码、迁移、部署脚本、工作流、历史提交与本机已有验收证据；**未连接生产、未调用线上接口、未做端口/漏洞扫描、未执行任何生产或数据库写入、未运行测试**。报告只写本文件；所有凭据/口令/Cookie 值均未读取转录，仅记录文件位置与风险。
- **结论**：**权限与路由控制面基本成立，但全生命周期治理不闭环，不建议以“可上线”签收。** 最紧急的是生产基线仍携带可自动重设管理员口令的硬编码回退明文（SG-01）及工作区残留的生产明文口令/会话（SG-05）；其次是存在绕过同 SHA CI 的手动发布路径（SG-02）、缺少四眼审批与独立回滚授权（SG-03）、发布/实例写入审计不足以支撑追责（SG-04）。

## 1. 风险清单（按风险等级排序）

| ID | 等级 | 判定 | 问题概要 | 最小修复 |
| --- | --- | --- | --- | --- |
| SG-01 | **严重** | 确认缺陷（基线/历史）；有效性**待线上验证** | 生产基线 `3fffd750` 在源码树中带 `RESET_ADMIN` 等标记与 `reset-admin.ts`，含**硬编码回退管理员口令**，且发布脚本会自动执行 | 升级到含 `7cdd919a` 清理的版本；视为已泄露并轮换管理员口令、撤销会话；移除旧 release/回滚目标；CI 增加秘密扫描 |
| SG-02 | **高** | 确认缺陷（门禁绕过路径）；保护规则**待线上验证** | `tencent-manual-deploy.yml` 不调用 `ci_gate.py`，仅凭 main+手动确认即可部署未验证 CI 的提交 | 在手动发布前强制 `ci_gate.py`，或停用该工作流；`tencent` Environment 配置 required reviewers + 仅 main |
| SG-03 | **高** | 确认缺陷（治理能力缺失）；成员数**待线上验证** | 发布与回滚都只要求单个 `ontology:publish`，无审批、无 maker-checker、回滚与发布同权且无理由；生产默认只有一名管理员 | 两阶段发布审批（提交人≠批准人）；拆出独立 `model:rollback` 权限；增加 reviewer 人类成员 |
| SG-04 | **高** | 确认缺陷（审计可追溯性不足） | 发布/实例写入无发布人、时间、原因、前后差异的完整审计；operation 记录仅本人可读且无时间；`service_calls` 尽力而为且会把 401 归到 operator 名下 | 增加追加式 `audit_events`（谁/何时/对何对象/何动作/何修订/digest/原因），同提交边界写入；提供管理员/审计员列表；修正身份回退 |
| SG-05 | **高** | 确认缺陷（工作区卫生；值未转录） | 仓库工作树 `.local/` 留有生产管理员明文口令 JSON 与含 `metaontoos_session` 的 Cookie 文件；虽被 git 忽略，但仍可被备份/同步/其他代理读走 | 立即清除这些文件、轮换生产管理员口令并撤销全部会话；禁止脚本把生产凭据写入仓库目录；启用秘密扫描 |
| SG-06 | **中** | 确认缺陷（遗留调试工作流）；线上密钥**待线上验证** | 遗留 `tencent-maintenance-probe.yml` 使用部署私钥探测生产；验收文档记录曾手工向 `metaontoos-ci` 追加临时公钥，未见移除证据 | 删除探针工作流；线上核验 `authorized_keys` 仅保留受控部署公钥并清理 `/root/authorized_keys.bak` |
| SG-07 | **中** | 确认缺陷（实现与 ADR 不一致） | 已退役语义的 `publishObjectRelease` 仍被宿主白名单和内核接受，并会移动 active 指针，形成第二条发布路径；数据校验针对的是旧工作区级 active 指针 | 宿主和内核均以 410/403 下线该命令；保留只读历史；补“宿主拒绝”回归测试 |
| SG-08 | **中** | 设计建议 + **待线上验证** | 个人运行网关以 `personalRuntime:true` 暴露 `/dev-login`，“仅回环”检查在 nginx 本地反代后失效；安全性完全依赖生产私密配置不含 `auth.devLogin` | 生产账号模式移除/显式禁用 dev-login；不依赖 `remoteAddress` 判本地；核验生产配置无 `devLogin` |
| SG-09 | **低—中** | 设计建议 | `service_role` JWT 有效期 5 年；全局共享宿主令牌是唯一传输门禁且无轮换周期/分路由凭据 | 缩短 service_role 生命周期并轮换 `JWT_SECRET`；宿主内部凭据按面拆分或本地 socket/mTLS；纳入配置轮换演练 |
| SG-10 | **低** | 设计建议 + **待线上验证** | 公网 `/_metaontoos/release.json` 展示“黑名单过滤后”的失败日志尾部与 `failing_command`，可能误漏 Cookie/DSN/其他密钥 | 公网只暴露结构化错误码/修订号；日志正文仅 root 可读；核对当前公网标记无敏感内容 |

---

## 2. 详细发现与证据

### SG-01（严重）生产基线 `3fffd750` 仍带硬编码回退管理员口令与自动执行钩子

**判定**：确认缺陷（生产基线源码树与 git 历史）；“旧回退口令当前是否仍可登录、线上是否已升级”属**待线上验证**。

**证据**（旧脚本本身已在 `7cdd919a` 从 main 删除，以下为 `3fffd750` 版本的内容）：

- 验收文档记录线上验收版本为 `3fffd750`，并给出控制器发布回执 revision `3fffd750…`：`docs/development/2026-12-14-prod-lifecycle-user-acceptance.md:3-4,35-41`。
- `3fffd750:infra/tencent/reset-admin.ts:24-25`：管理员邮箱有默认值 `admin@metaontoos.com`；口令表达式为 `process.env.ACCEPTANCE_ADMIN_PASSWORD ?? <硬编码回退值>`（**值已脱敏，不在本报告复述**）。
- `3fffd750:infra/tencent/reset-admin.ts:69-75`：对已存在的该邮箱账号调用 GoTrue admin 接口把密码改为上述回退值；`:78-84`：不存在则创建管理员并写入 `metaontoos_identity.accounts`。也就是说每次执行都会把已存在账号重设为该已知值。
- `git ls-tree --name-only 3fffd750 -- infra/tencent/` 显示 `infra/tencent/RESET_ADMIN`、`RESET_WORKSPACE`、`reset-admin.ts`、`reset-workspace.ts` 均在基线树内。
- `3fffd750:infra/tencent/release.sh:169-176`：部署时 `prepare_data` 之后，只要目标 release 树内存在 `infra/tencent/RESET_ADMIN`，就以 root 通过 tsx 自动执行 `reset-admin.ts`。`RESET_WORKSPACE` 同样在 `:177-185` 自动执行。
- 当前 `main` 历史：`7cdd919a`（2026-12-14 23:51）才删除这些文件、marker 和 release.sh 内的钩子；`ce0ef4cc` 仅追加验收文档与证据。`git merge-base --is-ancestor 3fffd750 HEAD` 成立；`git log 3fffd750..HEAD` 仅 `cbc8f6a4`、`7cdd919a`、`ce0ef4cc`。**没有任何仓库内证据表明线上已经升级到 `7cdd919a` 或更晚版本**；验收文档仍以 `3fffd750` 为验收版本。
- 验收文档 `docs/development/2026-12-14-prod-lifecycle-user-acceptance.md:67` 声称“管理员密码已重置为新的强密码，旧临时密码已失效（登录 401）”。本审查只读未验证登录，不能确认该口令当前不可用；但即使已轮换，**该回退口令永久留在 git 历史与线上旧 release 目录（若保留）中**，且重放旧版本发布会再次把管理员口令重设回该值。

**影响**：任何可读取 git 历史/旧发布目录的人都能得到生产管理员口令候选；一旦旧口令仍有效或被重设为该值，即取得唯一管理员账号，进而拥有全部本体、数据、角色与宿主内操作权限（`shared/domain.ts:70-71` 管理员授权 `*` 全部动作；`infra/tencent/cloud_config.py:199` 该账号绑定 `cloud-administrator` 操作员）。

**最小修复**：
1. 确认线上实际运行 revision 并部署包含 `7cdd919a`（或更新）的版本；将 `3fffd750` 的旧 release 移出可部署/可回滚目标，清理 `/srv/metaontoos/releases/3fffd750/infra/tencent/` 下的 `RESET_ADMIN`、`RESET_WORKSPACE`、`reset-*.ts`（运维审批后执行，本报告不操作）。
2. 用从未出现在仓库、聊天或命令历史中的新口令重置管理员；撤销其全部会话/刷新令牌；核对 GoTrue 与自定义 `metaontoos_identity.sessions` 的活跃会话及近期登录来源。
3. 把该回退口令视为已泄露：重写 git 历史只能降低继续扩散，不能替代轮换（历史副本、旧 release 可能仍存在）。在 CI/预提交加入秘密扫描；禁止将一次性口令写入部署代码。
4. 以后的临时运维动作不得以“源码内硬编码凭据 + marker 随 release 自动执行”的方式交付；改为带外一次性秘密 + 明确审批开关 + 执行回执。

**待线上验证**：线上实际版本与 `/_metaontoos/release.json`；旧 release 是否仍存在；旧回退口令是否仍可登录；管理员新旧口令、最近登录与活跃会话；旧 `reset-admin.ts` 是否在 `3fffd750` 验收期间确实执行过（其日志可能在部署日志中）。

---

### SG-02（高）`tencent-manual-deploy.yml` 绕过同 SHA CI 门禁

**判定**：确认缺陷（仓库里的发布路径绕开硬约束）；实际可利用性取决于 GitHub Environment `tencent` 的保护规则与仓库权限，属**待线上验证**。

**证据**：

- `CLAUDE.md:85`：“**main 必须全绿才允许发布**；Tencent 部署工作流会核对「当前 main + 同 SHA 成功的 CI」。”
- 正常路径 `.github/workflows/tencent-deploy.yml:42-46,62-63` 调用 `ci_gate.py --operation` 两次校验。
- `.github/workflows/tencent-manual-deploy.yml:1-12` 自述是“正常 CI gate 不可用时”的紧急/手动发布路径；`:20` 条件仅为 `github.ref == 'refs/heads/main' && inputs.confirm == 'DEPLOY'`；`:32-49` 只运行 `test_cicd.py`、打包当前 main、直接调用 `ci_client.py --operation deploy`。**没有调用 `ci_gate.py`，也没有查询同一 SHA 的 CI 结论**。
- 两条工作流都使用 `environment: tencent`（`tencent-deploy.yml:32`、`tencent-manual-deploy.yml:23`）；环境是否要求人工审批、是否限定仅 main 分支，仓库内无法验证。

**影响**：一旦 Environment 未配置 required reviewers（或允许触发者自批），任何拥有 `workflow_dispatch` 权限的仓库协作者可把未通过测试/未审阅的 main 直接部署到生产；这与 README/CLAUDE 宣称的“同 SHA CI 成功才可发布”门禁相冲突。

**最小修复**：在 `tencent-manual-deploy.yml` 的打包前补 `python3 infra/tencent/ci_gate.py --operation deploy`（需要 `GITHUB_TOKEN`/`actions:read`），使手动路径与标准路径共同校验当前 main 与同 SHA 成功 CI；若不打算保留，直接删除该工作流。为 GitHub Environment `tencent` 配置 required reviewers（至少 2 人）与 deployment branch 仅 main；在分支保护中限制谁可触发 `workflow_dispatch`。

**待线上验证**：Environment 保护规则截图/配置、manual workflow 最近运行记录、生产部署是否都能对应到同 SHA 成功 CI。

---

### SG-03（高）无四眼审批、无独立回滚授权

**判定**：确认缺陷（治理能力缺失）；“线上是否只有一个可发布主体”属**待线上验证**。

**证据**：

- 命令到授权动作的映射：`backend/src/ontology-kernel/platform-service.ts:306-312`。`publishModel`、`activateModel`、`publishObjectRelease` 全部映射为 `model:publish`。其中 `activateModel` 就是回滚/切换 active 指针的动作（`backend/src/ontology-kernel/service.ts:84-95`）。
- `backend/src/ontology-kernel/platform-authority.ts:21-33`：`model:publish` 只要求 `ontology` 的 `publish` 授权；没有审批状态、没有第二个主体校验。
- `backend/src/ontology-kernel/service.ts:79-95`：`publishModel` 与 `activateModel` 在一个 CAS 事务内立即提交状态/指针；`backend/src/ontology-kernel/contracts.ts:87-92` 的命令信封只有 `workspaceId/operationId/expectedRevision/kind/payload`，**没有 approvalId、proposal、changeReason 等字段**。`activateModel` 只要求目标 `status==='published'`（`service.ts:89-95`），可将 active 指针切到任一历史发布版本；`platform-authority.ts:30` 对发布和回滚一视同仁。
- 共享配置的“确认策略”不能用于本体：`backend/src/shared/domain.ts:107-115` 只在 `execution=true && action==='write' && 资源.kind==='business'` 且有 `amount` 时返回 `confirm`；`ontology` 资源是 `configuration`（`backend/src/shared/domain.ts:69`），且内核授权调用 `evaluateAccess(..., false)`（`platform-authority.ts:32`），不进入 confirm 分支。
- 默认只有一个全权管理员角色：`backend/src/shared/domain.ts:70-71`（`administrator` 对 `*` 拥有 `read/write/publish/manage`）；`infra/tencent/cloud_config.py:199-200` 只生成一个工作区/操作员；`backend/src/identity/service.ts:97-105` 首次初始化只绑定该 operator 为管理员账号。生产验收状态页也只见“工作台操作员”一个身份（`verification/prod-lifecycle-20261211/agent-b/state-probe.json:7`），但这不是完整成员清单，不能据此断言没有第二个账号。
- 相邻的“审批”流程同样没有 maker-checker：数据元数据提案创建人可批准自己的提案（`backend/src/data/metadata-change-store.ts:100-110,112-125`，`proposed_by` 与 `reviewed_by` 之间无“不相等”校验）；数据服务消费方只有创建者本人可批准（`backend/src/data/repository.ts:1014-1025`，`:1019`）；应用确认组未排除发起人（`docs/discussions/2026-12-02-demo-authorization-matrix.md:30,310`）。

**影响**：一个误操作或被冒用的 `ontology:publish` 会话可使未评审的类型版本生效，或静默回滚生产类型；无法满足“发布/回滚须复核”的治理预期。即使配置了多个人类成员，也只是多人共享同一把发布权，不是四眼控制。

**最小修复**：
1. 为发布/回滚增加审批实体或命令前置：`publishRequest`（草稿状态，记录 requester、目标 modelId/version/digest、理由）→ `publishApprove`（必须由**不同 principal 的不同会话**批准，且属于指定 reviewer 角色）→ 生效；内核在提交时校验 `requester !== approver` 与审批目标 digest 一致。若复用共享 `ExecutionPolicy`，需新增面向 `configuration` 资源的“变更审批策略”，而不是仅 `business` 写入的金额确认。
2. 拆分回滚授权：新增 `model:rollback` / `ontology:rollback` 动作及对应角色授权，`ontology:publish` 不再自动包含回滚；回滚要求填写原因并可要求第二人审批；保留目标版本必须已发布、rev 指针 CAS 的现有约束。
3. 生产增加第二个人类成员并仅授予 reviewer 角色；管理员不得批准自己发起的发布。

**待线上验证**：以只读方式人工查看生产 `/api/shared/state` 的成员/角色/授权（尤其持有 `ontology publish` 的人员数）；是否存在验收遗留账号。本审查未调用线上接口。

---

### SG-04（高）发布与实例写入审计不足以支撑治理追责

**判定**：确认缺陷（技术审计可追溯性不足）。

**发布审计（现状）**：

- 内核每条成功命令在同一 Neo4j 事务里写 `OperationRecord {operationId, principalId, digest, result}`：`backend/src/ontology-kernel/service.ts:146-148`；`backend/src/ontology-kernel/contracts.ts:97`；`backend/src/ontology-kernel/neo4j/store.ts:223-225` 仅存 `operationId/principalId/digest/resultJson`。**没有时间戳、没有命令原因/备注、没有变更前后差异**（`digest` 只能证明“请求内容一致”，不能直接展示改了什么）。`getOperation` 也只返回这些字段（`store.ts:219-222`）。
- 没有操作列表/审计查询 API：`backend/src/ontology-kernel/controller.ts:118` 只有 `GET /operations/:id`；`service.ts:181-184` 的 `readOperation` 要求 `result.principalId===principal.principalId`，否则 `FORBIDDEN`。因此另一个管理员/审计员无法通过 API 查看他人发布/回滚记录。
- `ModelRecord` 本身只有 `definition/revision/status/digest`（`contracts.ts:26`），没有 `publishedBy/publishedAt`；`model` 记录与 active 指针也不记录操作者/时间。

**实例写入审计（现状）**：

- 平台记录写入走 `putObject` 命令（`backend/src/data/platform-records.ts:144-162`）；对象修订 `ObjectRecord` 只有 `objectId/revision/typeId/model/values/source`（`contracts.ts:69-71`），Neo4j 的 `appendObjects` 也只写这些字段（`store.ts:183-189`）。**没有写入人、写入时间、operationId**。
- 历史读取 API 由修订号重建，只返回 `revision/typeId/model/values/source`（`platform-records.ts:172-191`；契约 `frontend/packages/workbench/src/contracts/platform-records.ts:31-37` 的 `PlatformRecordRevision` 无 actor/time）；历史最多 20 条（`platform-records.ts:174`）。
- 唯一带 `publishedBy/publishedAt` 的是已退役的对象级 release（`contracts.ts:76-81`、`service.ts:118-125`），不覆盖正常的 `publishModel` 发布。

**`service_calls` 只是调用遥测，不是完整审计**：

- 仅在 HTTP 响应完成后记录：`backend/src/app.ts:398-402`；仅匹配 `/api/data/semantic` 或 `/api/ontology/kernel` 路由前缀（`backend/src/observability/service-calls.ts:18-21`）。因此通过 `/api/ontology/model/publish`（旧发布路由）等路径的调用不会被记录。
- 字段只有 `principal_id/surface/method/path/status/duration_ms/operation_id`（`backend/migrations/0033_service_calls.sql:5-17`），没有命令 kind、目标 modelId/objectId、digest、审批人、结果摘要；`path` 是路由模板。
- 写入是 fire-and-forget，异常仅可选用 `METAONTOOS_DEBUG_SERVICE_CALLS` 打印后被吞掉（`service-calls.ts:28-35`），不能保证审计完整性。
- **身份归属缺陷**：`app.ts:401` 使用 `request.identity?.principalId ?? config.operatorId`。当全局 guard 在解析身份前就以 401 拒绝请求时，`service_calls` 会把匿名/未认证调用记到绑定的操作员 `config.operatorId` 名下，污染审计。
- `GET /api/data/service-calls` 对任何具备 `data:read` 的主体返回整个工作区的调用记录（`backend/src/data/repository.ts:327-335`，SQL 只按 `workspace_id` 过滤），会向普通只读角色暴露其他人的 principalId/operationId。

**正向对照**：共享配置变更具备较好的审计——`shared.history` 存 `revision/at/actorId/action/targetId/snapshot`，并通过 diff 输出变更（`backend/src/shared/repository.ts:103,125`，控制器 `GET /api/shared/history`）；可借鉴到本体发布/回滚/实例写入。

**最小修复**：
1. 新增追加式、仅 INSERT 的审计表/事件流（例如 `metaontoos_data.audit_events` 或专门 schema），字段至少包含：`workspace_id`、`at`、`actor_principal_id`、`actor_account_id`、`session_id`、`action`（`model.draft.save`/`model.publish`/`model.rollback`/`object.put`/`relation.put`/`recognition.adopt`）、`resource_type/id`、`model_version`、`revision`、`digest_before/after` 或差异摘要、`operation_id`、`reason`、`request_id`、`approval_id`。与业务写入同一提交边界落库（跨存储用 outbox + 幂等，不要只靠 HTTP 日志）。
2. `publishModel`/`activateModel`/`publishObjectRelease`/`putObject`/`putRelation`/`adoptRecognitionCandidates` 成功提交时必写审计；失败/拒绝可按安全策略记录但不冒充成功。
3. 提供分页审计查询 API，仅授予 `audit`/管理员角色；将 `service_calls` 的管理读取限制到管理角色，且修正 `principalId` 缺省回退为 `null`/匿名，不记到操作员名下。
4. 给模型版本/对象修订补 `publishedBy/publishedAt`（或审计投影）并在历史 UI 中展示“谁在何时改了什么”。

**验收建议**：A 发布 → B 回滚 → C 写平台记录 → 审计员查询能读到三方身份、时间、目标、修订/digest、原因；另一普通角色不能读取审计；401 未认证调用不被记到 operator。

---

### SG-05（高）工作区 `.local/` 留有生产管理员明文口令与活动会话 Cookie

**判定**：确认缺陷（工作区卫生；本审查仅检查文件存在与字段名，**未读取/未转录任何值**）。

**证据**（本机工作目录，均被 `.gitignore:6` 的 `/.local/` 忽略，所以 `git status` 不显示）：

- `.local/prod-admin.json` 存在，JSON 字段名为 `email,password`（生产管理员明文口令）。
- `.local/prod-admin.json` 之外还有 `.local/prod-cookie-refresh.json`（字段 `cookie,accountId`）、`.local/prod-cookies.txt`（4 行非空，包含 `metaontoos_session` 名称的会话 Cookie）、`.local/prod-login-body.json`（存在，内容未转录）。文件时间戳为 2026-12-14 深夜，与验收取证同一时段。
- `backend/.local/dev-login.json`（字段 `account,password,note`）及 `backend/.local/runtime-config.json` 是本地开发私密配置，也位于仓库工作树内；不适合与生产凭据混放于同一机。

**影响**：虽然 git 不跟踪，但这些文件仍在项目工作目录内，任何工作区备份、打包、同步工具、其他代理进程或误执行 `git add -f` 都可能把它们带入下游；文件里是**可立即登录生产管理员**的明文口令或活动会话 Cookie，等同于管理员凭据泄露。验收脚本把生产凭据写到项目目录本身也不符合“凭据只在 shared 私有文件或环境变量”的约定。

**最小修复**：
1. 由授权运维读取使用后，立即清除 `.local/prod-admin.json`、`.local/prod-cookie-refresh.json`、`.local/prod-cookies.txt`、`.local/prod-login-body.json` 及回收站/备份/临时目录中的副本；不要把这些值写入报告、工单或聊天。
2. 轮换生产管理员口令并撤销全部现有会话（包括 Cookie 对应的会话）；随后确认旧 Cookie 返回 401、旧口令登录失败并记录登录审计。
3. 修改验收/调试脚本：生产凭据改由一次性环境变量/受控秘密库注入，绝不落盘到仓库目录；对 `.local` 做打包/同步排除并在 CI 增加秘密扫描；不要在同一工作树混用生产与开发凭据。

---

### SG-06（中）遗留的“生产维护探针”工作流与验收临时 SSH 公钥

**判定**：工作流存在属确认缺陷；线上 `authorized_keys` 是否已清理属**待线上验证**。

**证据**：

- `.github/workflows/tencent-maintenance-probe.yml:1-5`：自述“One-off diagnostic”；`:22` 只检查 `github.ref == 'refs/heads/main' && inputs.confirm == 'PROBE'`；`:25` 使用 `environment: tencent`；`:29-30` 读取 `secrets.TENCENT_SSH_KEY` 并写入 runner 的 `~/.ssh/deploy_key`；`:39-40` 用部署密钥 ssh 到生产执行 `status ${{ inputs.sha }}`。`:13-15` 的 `sha` 输入未做 `^[0-9a-f]{40}$` 正则校验且直接插值进 shell 命令字符串（触发者需有写权限+环境访问，但这是不必要的注入面）。该工作流是验收期遗留的调试入口，不应留在生产仓库。
- `docs/development/2026-12-14-prod-lifecycle-user-acceptance.md:31-33`：验收手动发布时把一次性公钥追加到 `metaontoos-ci` 的 `authorized_keys`，并备份原文件到 `/root/authorized_keys.bak`。仓库中没有该临时公钥被移除的任何证据；若它仍在线上，就是额外可长期触发 `ci_server.py dispatch` 的部署权限（持有私钥者可发布/回滚，发布权限等同生产代码执行）。

**最小修复**：删除 `tencent-maintenance-probe.yml`（保留其历史运行记录备查）；若部署密钥曾测试登录其他主机账号，按泄露流程轮换。线上由授权运维检查 `~metaontoos-ci/.ssh/authorized_keys` 仅剩受控的 `restrict,command=...` 条目（与 `infra/tencent/install_ci.py:16-21` 一致），移除验收临时公钥；核对 `/root/authorized_keys.bak` 仅 root 可读并尽快按保留策略处理；检查 `/root/.ssh` 与 `ubuntu` 的 `authorized_keys` 无验收期间新增条目。

**待线上验证**：`authorized_keys` 内容与属主/权限、备份文件状态、GitHub 部署密钥 / Environment 访问者清单、probe 与 manual workflow 的历史运行记录。

---

### SG-07（中）`publishObjectRelease` 仍可从宿主调用并移动 active，形成第二条发布路径

**判定**：确认缺陷（实现与 ADR 0022/0024 的边界不一致，且数据发布校验可能失效）。

**证据**：

- 宿主内核代理的命令 allowlist 包含 `publishObjectRelease`：`integrations/dsh-workbench/src/semantic-api-host.mjs:109-114`（`validCommand`）。
- 后端命令信封同样接受：`backend/src/ontology-kernel/controller.ts:65-91`（`:70` 的 kind 列表）；映射为 `model:publish`：`backend/src/ontology-kernel/platform-service.ts:306-312`。
- `backend/src/ontology-kernel/service.ts:96-132` 的 `publishObjectRelease` 分支会在 `:129-131` `saveModel` 新发布版本并 `setActiveModel`，即**移动 active 指针**；这与 `docs/adr/0022-ontology-version-authority-and-data-summary.md:32`“对象级 release 降为内容审批记录：不得移动 active、不得生成快照版本”直接冲突；`docs/adr/0024-object-type-only-versioning.md:19-21,44-46` 已确立“唯一发布物是对象类型版本”，并将旧 `publishObjectRelease` 列为退役语义。
- `PlatformKernelService.command` 对 `publishObjectRelease` 做的发布后数据校验/回滚依赖 `activePublication()` 读取工作区级 `getActiveModel(config.workspaceId)`（`platform-service.ts:272-304`）。在 ADR 0024 按类型 active 指针模式下，该工作区指针通常不存在，校验/回滚不会覆盖被该命令移动的类型 active 指针。
- 前端状态类仍保留 `publishObjectRelease` 方法（`frontend/packages/workbench/src/features/ontology/kernel/workspace-state.ts:273-286`），即使当前界面没有暴露按钮，也可以从宿主 API 直接提交。

**影响**：任何具备 `ontology:publish` 的主体可以绕开标准“类型版本发布”语义，借对象级 release 生成新的 active 快照；既破坏版本治理口径，也绕过针对按类型 active 的发布后数据守卫/回滚。审计只留下旧 `sections.releases` 的 `publishedBy/publishedAt`，与正常发布审计不统一。

**最小修复**：宿主 `semantic-api-host.mjs` 的 `validCommand` 移除 `publishObjectRelease`（或显式返回 410）；后端 `semanticCommand`/`actions`/`execute` 同步拒绝该命令并返回明确错误码；保留读取 `sections.releases` 历史；删除或隔离前端残留方法；补宿主与内核两层“该命令被拒绝且 active 不变”的回归测试。若业务确需对象级审批记录，应按 ADR 0022 作为独立审批记录写入，不触碰 active/快照版本。

---

### SG-08（中）`/dev-login` 的“仅回环”保护在本地反向代理后失效，生产安全依赖未配置 `auth.devLogin`

**判定**：设计建议 + **待线上验证**。

**证据**：

- 个人运行网关创建账号处理器时传 `personalRuntime: true`：`integrations/dsh-workbench/src/personal-runtime-gateway.mjs:73`；账号路由表注册 `/dev-login` 与 `/dev-login/starting`：`integrations/dsh-workbench/src/account-auth-host.mjs:6`。
- `/dev-login` 的“本机”判断仅检查 `req.socket.remoteAddress` 是否 loopback：`account-auth-host.mjs:169-173`；随后调用后端 `/api/auth/dev-session`（`:191-192`），成功后直接发会话 Cookie（`:193-200` 区域）。生产公网 nginx 把 `/` 反代到 `http://127.0.0.1:3103`（`infra/tencent/install_runtime.py:50-58`，无 TLS 时 `:40-42`），因此对网关而言来自公网经 nginx 的连接源地址也是 `127.0.0.1`，该检查不能区分公网客户端。
- 后端 `devSession()` 只有在 `config.auth.devLogin` 不存在时返回 404：`backend/src/identity/service.ts:138-141`；`backend/src/config.ts:118-119` 只校验 `devLogin` 字段形状。`cloud_config.py:199` 生成的生产 `auth` 对象**不含** `devLogin`——这是当前生产的实际防线。

**影响**：当前生成配置下不可利用；但若运维误把本地 `auth.devLogin` 配置复制进生产/预发，公网任何人访问 `/metaontoos-platform/auth/dev-login` 即可以配置的管理员身份免密登录。个人运行网关已把 `personalRuntime` 设为 true，使该路由在账号模式下可见，放大了配置失误的后果。

**最小修复**：在 `personalRuntime`/account 模式默认不注册 `/dev-login`、`/dev-login/starting`；后端 `dev-session` 仅在显式 `METAONTOOS_ENABLE_DEV_LOGIN=true` 且 `NODE_ENV!=='production'` 时生效；不要依赖反向代理后的 socket 地址做安全判断。核验生产 `backend-config.json` 无 `auth.devLogin`，并确认公网请求 `/metaontoos-platform/auth/dev-login` 或 `/api/auth/dev-session` 返回 404/403 且不发放会话（仅由授权运维在验证窗口人工只读核对，本审查未请求）。

---

### SG-09（低—中）长有效期 `service_role` JWT 与全局宿主令牌的爆炸半径

**判定**：设计建议（默认生成强度足够，问题在生命周期与共享方式）。

**证据**：

- `infra/tencent/cloud_config.py:175-178` 的 `jwt(role, secret)` 固定 `exp = now + 5*365*86400`；`:199` 把 `anonKey` 与 **`serviceRoleKey`** 存进 `backend-config.json`，`:200` 把 `JWT_SECRET` 写进 `infrastructure.env`；`infra/tencent/compose.yml:30-44` GoTrue 使用同一 `JWT_SECRET`。`service_role` 可调用认证管理接口（旧 `reset-admin.ts` 即如此）。
- `backend-config.json` 的 `apiToken` 是所有业务 API 的唯一传输门禁（`backend/src/app.ts:444-448`），也是网关所有业务前缀 handler 共享的 Bearer（如 `integrations/dsh-workbench/src/ontology-api-host.mjs:94-95`、`data-api-host.mjs:396-401`、`semantic-api-host.mjs:335`）。它没有过期时间、无按路由/按用户的子令牌、联调/验收/生产若复制同一配置则无隔离标记。
- 正面事实：生成使用 `secrets.token_hex(32)` / `token_urlsafe(32)`（`cloud_config.py:190-200`），文件以 0600 写入并保证私有目录 0700（`:30-33,190`）；`vaultKey` 校验 32 字节 base64url（`backend/src/config.ts:117,121`）；未发现仓库跟踪的生产密钥（只存在 demo 示例，且 `apiToken`/`vaultKey` 不满足 `config.ts:121` 的运行时校验）。

**最小修复**：将 `service_role` 令牌改为短有效期（如小时/天级）或只在受控管理时签发并轮换 `JWT_SECRET`/`serviceRoleKey`；宿主内部凭据按面拆分（ontology/data/shared/internal）或改用仅本机可用的 Unix socket/mTLS，配轮换演练；将 `backend-config.json`、`infrastructure.env`、`ontology.env` 纳入秘密存储/访问审计（当前为 `/srv/metaontoos/shared` 0600，属主 ubuntu；见 `bootstrap.sh:10-13`、`cloud_config.py:190`）。

---

### SG-10（低）公网 `/_metaontoos/release.json` 的失败诊断用黑名单脱敏

**判定**：设计建议 + **待线上验证**。

**证据**：`infra/tencent/install_runtime.py:41,56` 将 `/srv/metaontoos/state/current-release.json` 以只读别名暴露在公网 `/_metaontoos/release.json`；`infra/tencent/release.sh:103-131` 在失败时把 `failing_command` 与经 `grep -aivE 'token|password|secret|api[_-]?key|authorization|bearer'` 截取的日志尾部写入该公开 JSON（并保留最多 2400 字符）。黑名单过滤可能漏掉 Cookie、连接串、其他命名凭据或业务数据。该文件是匿名可读的公开面。

**最小修复**：公开标记只保留 `{revision,status,error_code,finished_at}` 等枚举/结构化字段；失败细节仅 root 可读的 `state/release-result.json` 与 systemd journal；若必须公开摘要，使用白名单字段而不是 grep 黑名单。人工核验当前公网 release 标记不含敏感串。

---

## 3. 已核对成立的控制面（非缺陷，供放行依据）

以下为本次只读核对中**成立**的安全边界；它们降低了“越权/跨工作区”的主要风险，但不能替代上面的治理缺口。

### 3.1 宿主令牌与新路由覆盖

- **全局宿主令牌**：`backend/src/app.ts:444-448` 除 `GET /health` 外所有路由强制 `Authorization: Bearer`，对 token 做 SHA-256 后 `timingSafeEqual`；内部 `main.ts:5` 仅监听 `127.0.0.1`，不直接公网暴露。宿主各代理在服务端注入 Bearer（`ontology-api-host.mjs:94-95`、`data-api-host.mjs:401`、`semantic-api-host.mjs:230,335`、`shared-api-host.mjs:12-15` 复用 `ontology-api-host` 的转发实现）；前端没有拿到 token 的路径。
- **新内核路由覆盖**：`integrations/dsh-workbench/src/semantic-api-host.mjs:27-38` 逐条白名单 `/models`、`/models/active`、`/models/:id/versions/:ver(/check)`、`/commands`、`/operations/:id`；`:204-218` 校验授权、账号模式、同源、调用方身份头；`:283-345` 走严格 body/query/command 校验后再转发。`registerSemanticApiHost` 同时注册 `/metaontoos-platform/ontology-kernel-api` 与 `/metaontoos-platform/semantic-data-api` 前缀（`:348-351`）。
- **平台记录路由覆盖**：`integrations/dsh-workbench/src/data-api-host.mjs:79-86` 覆盖 `POST /records/:typeId`、`GET /records/:typeId/:objectId`、`GET .../history`、`DELETE ...`；`:373-401` 经授权、同源、身份头检查后转发；后端对应路由在 `backend/src/data/controller.ts:173-186`。
- **语义数据与识别路由**：`semantic-api-host.mjs:36,78-108` 覆盖 `/status /catalog /table /objects /relations /paths /objects/:id /relations/:id`；`ontology-api-host.mjs:11-23` 白名单只保留对象/度量查询、识别任务与只读归档，旧建模写路由已移除；旧模型读 `/model` 返回 410（`ontology-api-host.mjs:62-64`）。识别写路由的旧 `adopt` 被后端 `assertLegacyWritable()`（默认 `retired`）拦为 410（`app.ts:491-500`；`config.ts:77`），真正采纳走内核命令。
- **后端有但宿主未暴露的路由**：`/api/ontology/kernel/projection`、`/projection/rebuild`（`controller.ts:119-120`）、旧 `/api/ontology/model/publish`（`app.ts:321-333`）、`/api/internal/dsh/*`（`app.ts:276-283`）不在宿主业务代理白名单；它们仍需宿主 Bearer 才能直连 127.0.0.1:3104，不能从公网 nginx（只反代 `/` 到网关 3103，`install_runtime.py:50-58`）直达。**运维约束**：保持 3104/56643/56422/59000/56420 只绑回环，不要把这些路径加入任何公网反代。

### 3.2 工作区隔离

- 后端每个 `PlatformKernelService` 授权租约由 `PlatformAuthority.withLease` 读取服务端 `config.workspaceId` 的共享状态，并强制 `request.workspaceId===workspaceId && request.principalId===identity.principalId`：`backend/src/ontology-kernel/platform-authority.ts:20`。
- `semanticCommand` 只接受 `operationId/expectedRevision/kind/payload` 四个键，拒绝客户端带 `workspaceId`：`backend/src/ontology-kernel/controller.ts:70`；`PlatformKernelService.command` 用 `{...input, workspaceId:lease.workspaceId}` 覆盖：`platform-service.ts:309`。`semanticRequest`/全局 guard 拒绝 `x-*-identity/workspace/account/operator/...` 调用方声明头（`controller.ts:30`，`app.ts:452-456,457-460`）；数据 API 同样拒绝身份/工作区头并仅从验证会话/配置取 scope：`app.ts:457`、`data-api-host.mjs:367-368`、`data/repository.ts:135-143`。
- 宿主层：`account-webserver.mjs`/`personal-runtime-gateway.mjs` 只把已验证会话绑定到账号；网关 `trust()` 要求 Host/Origin 同源并拒绝调用方身份头（`personal-runtime-gateway.mjs:64-71`）；业务 handler 在网关进程内运行，个人运行时容器只拿到 `METAONTOOS_BROKER_ORIGIN/CAPABILITY/PUBLIC_ORIGIN/...`，**不传递后端 `apiToken` 或 `backend-config.json`**（`integrations/dsh-workbench/src/personal-runtime-pool.mjs:149-151`）。
- PostgreSQL：应用角色 `metaontoos_ontology_app` 为非超级用户、`NOINHERIT NOBYPASSRLS`（`infra/tencent/migrate.mjs:13-18`、`backend/scripts/configure-ci.mjs:13`）；共享/身份/核心本体/数据等表 `ENABLE + FORCE ROW LEVEL SECURITY` 且策略绑定 `current_setting('metaontoos.workspace_id')`（如 `backend/migrations/0002_shared.sql:17-28`、`0003_identity.sql:27-30`、`0033_service_calls.sql:19-27`）；所有仓储事务都先 `set_config` 工作区/操作员（`data/repository.ts:137-142`、`platform-authority.ts:56-64`）。
- Neo4j：`Neo4jKernelStore.transaction` 以 `namespace + workspaceId` 作为所有查询参数并写入 key；查询均带 `{namespace,workspaceId}` 过滤（`backend/src/ontology-kernel/neo4j/store.ts:12-31,157-190,219-225`）；`identifier` 校验命名空间/工作区；`config.ts:91-95` 限制 kernel 配置形状；生产只有一个 namespace `metaontoos_cloud`/workspace `cloud-platform`（`infra/tencent/ontology_cloud.py:80-81,166-167`）。
- 个人运行时容器以只读 rootfs、drop capabilities、内存/CPU/pid 限制运行，且仅发布 `127.0.0.1` 随机端口（`personal-runtime-pool.mjs:151`）。

### 3.3 权限边界与新路由的实际主体

| 动作 | 所需授权（默认路径） | 证据 |
| --- | --- | --- |
| 保存类型草稿 `saveModel` | `ontology:write` + 同一工作区/主体；`model:write` | `platform-service.ts:306`；`platform-authority.ts:30`；`service.ts:74-78` |
| 采纳识别候选 `adoptRecognitionCandidates` | `model:write`（仅 ontology write；不要求 publish） | `service.ts:35-52`；`platform-service.ts:306`；`ontology-kernel-adoption.test.ts:51-54` |
| 发布类型 `publishModel` / 回滚 `activateModel` / 旧 `publishObjectRelease` | `ontology:publish`（三者同权） | `platform-service.ts:306`；`platform-authority.ts:30` |
| 写实例 `putObject`（含平台记录 API） | 无对象级 grant 时：`ontology:write` + `data:write` + `data:manage`；逐字段 `object:write`、隐藏字段拒绝；已有对象删字段也校验旧字段 | `backend/src/data/platform-records.ts:144-162`；`platform-authority.ts:24-38`；`service.ts:40-42,133-137`；`tests/ontology-kernel-platform-authority.test.ts:13-39` |
| 写关系 `putRelation` | 同上写权限 + 每个参与对象 `object:read`（含旧参与者） | `service.ts:42,138-144`；`platform-authority.ts:29-38` |
| 读对象 / 读关系 | 对象级 grant（仅 read/write + hiddenFields 检查）或 `ontology:read`+`data:read`；读关系逐参与对象读检查 | `platform-authority.ts:24-29`；`service.ts:164-180` |
| 平台记录历史 | `object:read` + 逐字段掩码；最多 20 条 | `platform-records.ts:172-191` |
| 删除平台记录 | 需 `object:write`，但固定返回 501（内核无删除命令） | `platform-records.ts:193-205` |
| 角色/成员/shared 配置变更 | `shared:manage`（初始仅内置 administrator） | `shared/domain.ts:157-158`；`shared/repository.ts:79-104`；`identity/service.ts:70-78,271-277` |
| 识别任务读取/创建 | `ontology:read` + `data:read`；create/prepare 另需 `data:write` | `app.ts:491-500` |

- 对象级字段掩码/隐藏字段确实在内核侧实施：`platform-authority.ts:24-27,33`；`service.ts:164-175`（逐 field 授权，未授权字段省略）；`platform-authority.test.ts:20-39,41-56` 覆盖。
- 共享配置读取/变更历史有完整审计（见 SG-04 正向对照）。

---

## 4. 待线上验证清单（本审查未执行，不构成扫描/写入）

1. **版本与清理**：线上当前 revision 是否为包含 `7cdd919a` 清理的版本；`/srv/metaontoos/releases/3fffd750/infra/tencent/` 是否还存在 `RESET_ADMIN`/`RESET_WORKSPACE`/`reset-admin.ts`/`reset-workspace.ts`；旧 release 是否仍可作为部署/回滚目标。
2. **管理员凭据**：旧硬编码回退口令是否可登录（应由运维在受控窗口核对后立即作废，不在此报告给出值）；管理员口令最后更新时间、活跃会话列表、近期登录来源是否异常。
3. **私密配置**：`/srv/metaontoos/shared/backend-config.json` 是否**不含** `auth.devLogin`、`legacyModeling`（或为 `retired`）、`sharedReadOnly` 为 `false`/缺省；`webOrigin` 为正式 HTTPS 域名；`apiToken`/`vaultKey`/数据库密码均为随机长值且不与测试/本地配置复用（只读键名与长度属性，不输出值）。
4. **准入与部署审计**：GitHub Environment `tencent` 是否有 required reviewers 与仅 main 的部署分支限制；`tencent-manual-deploy.yml`/`tencent-maintenance-probe.yml` 是否已停用或加门禁；最近 manual 部署是否有同 SHA 成功 CI；Environment secrets 访问记录。
5. **SSH**：`~metaontoos-ci/.ssh/authorized_keys` 是否仅保留受控 `restrict,command=...` 部署公钥；验收临时公钥是否已移除；`/root/authorized_keys.bak`、`/root/.ssh/authorized_keys`、`/home/ubuntu/.ssh/authorized_keys` 是否有验收期遗留条目及备份权限。
6. **成员与授权**：以管理员身份只读查看生产 `/api/shared/state`（或受控 DB 只读查询）确认人类成员数、`administrator`/具备 `ontology publish` 的角色分配、是否残留验收账号；确认唯一操作员账号的绑定。
7. **网络与调试面**：防火墙/监听仅公网开放 80/443（及受控 SSH）；3103/3104/56420/56421/56422/56643/59000 仅回环；公网访问 `/metaontoos-platform/auth/dev-login`、`/api/auth/dev-session`、`/api/internal/dsh/*`、`/metrics` 不返回业务数据或会话；`/_metaontoos/release.json` 当前无敏感诊断内容。
8. **审计取数**：确认生产是否已有可查询的发布/回滚/实例写入审计（本基线代码看没有）；若没有，记录为正式上线阻断项或补偿性人工变更单/只读证据留存制度。

---

## 5. 审查边界与未覆盖事项

- 本报告为**只读静态审查**：没有运行 `npm test`、类型检查、浏览器或数据库测试；没有访问 `/srv/metaontoos/shared`、生产主机或线上 API；所有“生产运行版本/配置”只依据仓库验收文档与提交历史，不能替代线上核实。
- 未审查：AI/应用/知识库的完整授权链、数据源网络策略、凭据加密算法细节、Neo4j/PostgreSQL 容器逃逸、供应链依赖漏洞、前端 XSS/依赖供应链、DSh 原生插件执行沙箱的完整攻击面；仅在涉及本体生命周期与上述路由/令牌/隔离时引用相关代码。
- 审查期间其他角色在工作树的并发改动未纳入；本报告不修改它们，也不对其正确性背书。
