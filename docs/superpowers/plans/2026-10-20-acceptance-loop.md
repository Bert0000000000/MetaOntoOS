# 验收闭环整改 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Execute continuously; user already authorized implementation and commits after each independent change.

**Goal:** 修复读取链路并完成五条订单的已有本体复用、准确查询和人工确认写回。
**Architecture:** 复用规范解析数据集及实时共享授权；本体解析来源，数据提供事实与维护字段，应用组织写动作，dsh 消费同一接口。所有状态持久化且版本和幂等证据可读回。
**Tech Stack:** React/TypeScript, official dsh plugin, NestJS/Fastify, Drizzle, Supabase PostgreSQL.
**Spec:** `docs/superpowers/specs/2026-10-20-acceptance-loop-design.md`

## Global Constraints

- Work only in the attached acceptance-loop-fixes worktree; preserve the primary checkout's concurrent WIP and existing services/data.
- Use real current actor/workspace authorization; never accept caller-supplied identities, arbitrary SQL, JavaScript execution or broad proxy wildcards.
- Keep one canonical persisted file dataset. No parser calls during reads, duplicate row copies, or mutation of original evidence for business updates.
- Preserve independent ontology publication/version pins and CAS. Definition saving does not authorize execution.
- Tests involving database writes must use generated UUID scopes and clean only their own rows; use existing private ignored config without exposing secrets.
- TDD for functional changes; verify relevant producer→consumer boundaries. Each task must commit only its own implementation and meaningful tests, with a conventional commit message.
- No cloud deploy, shared service restart, main-branch push or destructive cleanup as a shortcut.

### Task 1: A1 会话绑定恢复与实际状态入口

**Files:** `integrations/dsh-workbench/src/recognition-navigation.mjs`, `recognition-host.mjs`, `recognition-native.mjs`, `client.tsx`; personal runtime host adapter only if necessary; focused host/navigation/security tests; small binding-status UI module/tests as needed.
**Consumes:** official raw session source and platform identity key; existing same-origin binding endpoint.
**Produces:** backward compatible `bindRecognitionSession` controller with `update`, `retry`, `dispose`, observable binding status and categorized failure. Client consumes status and exposes retry for current session; auth denial remains enforced by tools.

- [ ] Write failing regressions for a cold session becoming ready after initial retries, explicit retry on the same session, identity/session replacement and stale completions. Also prove terminal 401/403 does not retry endlessly.
- [ ] Run focused node tests and capture intended RED evidence.
- [ ] Implement bounded automatic recovery plus explicit retry, request cancellation and actionable status in actual workbench; maintain existing revocation checks. Distinguish binding-not-ready, login-required, forbidden and unavailable; preserve safe diagnostic code/status without cookie/token logging.
- [ ] Run focused navigation/host/security and UI tests, relevant typecheck; inspect actual consumer wiring.
- [ ] Commit `fix(dsh): recover account binding for delayed sessions` and report test evidence.

### Task 2: A2 精确代理预览与未知行数

**Files:** `personal-runtime-broker.mjs`, `metaontoos-chart-host.mjs`, related broker/object-instances tests.
**Consumes:** existing `/api/ontology/modeling/preview` read-only POST and live account grant.
**Produces:** exact POST broker route with validated `{request}`; truthful nullable totalRows when unavailable. Existing successful object summary shape remains compatible.

- [ ] Write failing real HTTP broker→backend test for preview, body validation, rejected identity/unknown routes and invalid methods; tool test distinguishes unavailable from empty and propagates safe error categories.
- [ ] Run focused RED; implement exact path/method/body policy, preserve native capability and current account checks.
- [ ] Return unknown count on any incomplete/unavailable source; successful genuinely empty result is 0. Never silently replace a failure with data.
- [ ] Run broker, object-instance tool and proxy/security tests.
- [ ] Commit `fix(dsh): admit bounded data previews and preserve unknown counts`.

### Task 3: A3 同一规范数据集的绑定读取

**Files:** `backend/src/ontology/repository.ts`, `modeling.ts`, `file-bindings.ts`; new focused `bound-data.ts` resolver; data/file-store helpers; ontology modeling and real DB regressions.
**Consumes:** trusted source/entity/binding assetRef and persisted dataset aliases/rows, current data authorization and asset status.
**Produces:** exported bound-object reader usable within an existing ontology transaction; draft mappings have typed property-ID values, stable source record IDs and complete row counts; local/published modes retain existing DTO compatibility and frozen release references.

- [ ] Add failing five-row DB integration fixture: source entity has empty inline records, canonical dataset contains five, manual three-field binding belongs to existing object with platform-maintained review_status. Check draft/local/published and two publication revisions, repeated uploads, true empty sheet and disabled assets.
- [ ] Implement a single source/entity→dataset resolver with explicit range, SHA and workspace checks, alias canonicalization, mapped values and provenance; use stored rows only and enforce data permissions. Preserve legacy registered inline sources when no file provider exists.
- [ ] Ensure manual file bindings participate in local and formal source resolution; freeze asset references at publication rather than depending solely on recognition adoption receipts.
- [ ] Verify sum/count data not duplicated, existing local-source/publication/data regressions and backend typecheck.
- [ ] Commit `fix(ontology): read file bindings from canonical persisted datasets`.

### Task 4: B1 独立登记文件资产与本体来源

**Files:** data/recognition services and routes; protected host proxy; `DataPage.tsx` plus a focused registration panel/service contract; upload and data DB/UI tests.
**Consumes:** existing recognition parser/persistence and task protocol, data asset catalog, A3 source reader.
**Produces:** authenticated data registration command/UI that saves source metadata for parsed task files without adopting any ontology; both upload and conversation task files can be registered. Registered assets immediately appear in mapping source choices.

- [ ] Add failing real DB/API tests: register parsed five-row file, source visible before adoption, no ontology creation, duplicate request/content reuse and unauthorized denial.
- [ ] Implement registration as idempotent source metadata linkage to canonical persisted dataset; do not create duplicate records or synthetic recognition candidates. Reuse current parsed-task provenance and validations.
- [ ] Add actual data-center upload/parsed-task registration UI with saved/error/unknown states and refresh readback; preserve native conversation attachment entry.
- [ ] Test service/proxy/UI and restart readback; commit `feat(data): register parsed files without creating ontologies`.

### Task 5: B2 关联已有本体与字段差异审核

**Files:** recognition contracts/domain/repository/workflow; `RecognitionCandidates.tsx`, `review-state.ts`, reviewer confirmation UI and service tests.
**Consumes:** B1 registered file sources; existing candidate provenance and current ontology revision; A3 binding reader.
**Produces:** explicit adoption selection mode (`create` default or `link-existing` with targetObjectId and property mapping), saved/restorable review state and CAS confirmation; link-existing changes only file/source bindings, retains existing IDs/key/required/origin/type. Explicit property additions may be shown as a separate reviewed model change; unapproved model edits reject.

- [ ] Write failing five-row existing-object test preserving key/required/platform origin, no additional ontology, valid source-only mappings, stale model revision rejection and immutable source metadata validation.
- [ ] Implement explicit link-existing selection validated server-side; transform candidate source mappings to real target property IDs and preserve original task provenance. Reject unresolved targets, duplicate conflicting mappings and source mapping onto platform-maintained fields.
- [ ] UI shows new/link-existing mode, target object, per-field mapping and proposed differences before confirmation. Persist choices across reload and both entry paths.
- [ ] Run recognition domain/workflow/recovery/DB and UI regressions; commit `feat(ontology): link recognized files to existing objects`.

### Task 6: B3 受控对象明细及精确聚合

**Files:** new object-query contracts/domain/service/API; A3 bound-data reader; host/broker policies; dsh object-query tool and preset catalog; DB/HTTP/tool tests.
**Consumes:** current authorized object and frozen file binding definitions, canonical persisted rows and typed values.
**Produces:** `{objectId,mode,version?,filters?,page?,pageSize?,aggregates?}` query with property-ID whitelist and eq/gt/gte/lt/lte operators, at most 10 filters, pageSize<=100, finite bounded complete-scan limit of 50000 rows. Returns keyed mapped rows, full matching count, decimal sums as exact decimal strings, source/version/read evidence and explicit completeness. Reject unsupported/oversized queries before returning a purported total.

- [ ] RED tests for five rows, strict 100000 boundary, paid exclusion, total 550001 and matched 220001; assert aggregates independent of pageSize. Include decimal 0.1+0.2 = '0.3', type errors, duplicate sources, disabled/foreign assets, hidden fields and unauthorized filtering.
- [ ] Implement validated query and exact decimal arithmetic in a single authorized consistent-read transaction; no arbitrary expressions or original-file access.
- [ ] Register precise read query route and dsh tool, expose server evidence/limits in response; update allowed tool catalog and instructions.
- [ ] Run DB/API/proxy/tool tests and typechecks; commit `feat(ontology): query object rows with exact filtered aggregates`.

### Task 7: C1 平台维护字段持久化

**Files:** next numbered migration (inspect existing maximum first); data object-state repository/domain; query composition; data DB tests and migration wiring.
**Consumes:** published object identity and A3/B3 uniquely keyed facts; current actor authorization.
**Produces:** data-layer platform-property state keyed by workspace/object/business identity, revision, updated actor/time; default state only from explicit field rules or a reviewed initial import, no guessed defaults. Supports controlled transaction-level CAS update interface for application runtime; no direct unaudited public business write.

- [ ] RED tests for five distinct identities, explicit initial state, overlay reads, restart persistence, duplicate/ambiguous identity refusal, property ownership/type validation, RLS and stale revision.
- [ ] Implement workspace-scoped immutable source + mutable platform state composition with atomic CAS primitives and migrations; preserve canonical row counts and source values.
- [ ] Query returns state revisions needed by proposals and accurate platform values; test no source-row mutation.
- [ ] Commit `feat(data): persist platform-managed object state with revisions`.

### Task 8: C2 应用提案确认执行与审计

**Files:** application contracts/domain/repository/API; next numbered migration; shared application authorization; trusted provider registry and C1 primitives; exact host/broker routes; DB/API tests.
**Consumes:** published ontology action definition, B3 validated query/targets, C1 identity+revision state and current shared actor authorization/confirmation.
**Produces:** durable proposal/create/read/confirm/execute/result/audit APIs for registered platform-property-update provider and single action-step flow. Proposal fixes object/action version, structured predicate/targets, before/after values and revisions, expires; only actual human-account confirmation authorizes execution. AI can create/read proposals but cannot call confirm/execute through tools. Execution rechecks authority, predicate and CAS atomically; idempotency key ties exact request payload to durable result.

- [ ] RED real API/DB tests: proposal zero writes, authorized confirm then only 001/005 update, duplicate request same result, revoked role/stale revision/changed condition/expired confirmation rejection, no leaked cross-workspace proposal, audit attribution and restart recovery.
- [ ] Implement typed registered provider (no arbitrary JS/URL), application resource permissions and immutable audit, transactional C1 updates. Expose clear pending/confirmed/succeeded/failed/unknown result model; deterministic local SQL failures roll back and persist safe failure evidence.
- [ ] Honor publication and confirmation boundaries; reject unimplemented multi-step/external provider definitions with actionable capability status.
- [ ] Commit `feat(application): execute confirmed object updates with durable audit`.

### Task 9: C3 工作台与 Agent 的完整闭环验收

**Files:** application page/service/CSS and client integration, action capability labels; AI proposal/query tool bindings/preset; browser fixtures/acceptance script and delivery record.
**Consumes:** B3 query API and C2 application API.
**Produces:** formal application-center proposal detail/list, before/after diff, explicit human confirmation, execution progress/result and audit readback. AI queries/proposes through same service, provides trusted proposal link; no claim of success without service receipt.

- [ ] RED UI/service tests for loading/error/permission/expired/stale states, confirmation gated on current proposal, unknown-result recovery and identity switch cancellation.
- [ ] Add responsive formal React UI, wire actual services and tools; show actual per-action provider availability.
- [ ] Perform isolated real five-row browser→HTTP→DB acceptance including query, proposal, confirm, execution, fresh readback and duplicate request. Capture desktop/narrow screenshots and exact commit evidence; preserve existing runtime and data.
- [ ] Review whole branch and run required package checks once; fix material findings in separate commits as needed.
- [ ] Commit `feat(application): complete reviewed update workflow in workbench` with delivery evidence; report all commits and remaining deployment boundaries to user.
