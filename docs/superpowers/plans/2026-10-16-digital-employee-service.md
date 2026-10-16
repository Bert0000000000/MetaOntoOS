# Digital Employee Service Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the revised three-area AI UI and persistent digital employee configurations, then let native dsh AgentTeam consume the published member configuration using each task initiator's personal Provider.

**Architecture:** Extend the existing authorized AI resource/version service with employee configuration; keep the old method/model data and APIs compatible while replacing the main AI navigation. Read model choices through the current personal dsh Remote catalog. A dsh extension supplies employee configuration and scoped skills/policies to native member creation; dsh remains the Team and execution owner.

**Tech Stack:** React/TypeScript, official dsh0.2.1-alpha.2 extension APIs, NestJS/Fastify, Drizzle, existing Supabase PostgreSQL.

**Spec:** `docs/superpowers/specs/2026-10-16-agent-centered-ai-center-design.md`; full-goal coverage stays in `docs/development/2026-10-16-agent-centered-ai-center.md`.

## Global Constraints

- AI 中心围绕 Agent，分为数字员工、A2A/MCP 连接、任务与测评三个核心区域。
- 每次执行使用任务发起人的个人 dsh Provider 配置。Provider 的端点、模型渠道和密钥由 dsh 配置管理；AI 中心选择、引用并展示允许公开的配置元数据。
- 统一记录所有 Agent 调度，包括在 dsh 对话里触发的 Agent / AgentTeam 调度。
- 成员配置信息来自 MetaOntoOS AI 中心的数字员工；AgentTeam 的创建动作由 dsh 负责。
- 草稿、发布及运行快照分别持久化；新任务固定发布版本，当前停用/撤权阻止后续调用，保留历史。
- 当前账号不能通过恢复使用其他人的个人 Provider、会话或文件。
- No real provider keys in employee DTOs, prompt contexts, browser responses, logs, tests or reports. No duplicate Provider configuration form.
- Preserve primary data/vault/accounts/dsh homes and concurrent WIP. Parent owns migration/global inventory/main/CI/fixed-service actions; implementers only their source/tests and generated-scope DB writes after parent releases the DB window.
- Reuse the existing linked feature worktree; no parallel implementers. Existing parent old-model harness/proof WIP is excluded from staging. Never `git add .`.
- Additive migration0009 only expands resource/version kind checks; no row rewrite, role broadening, new database, primary bootstrap or old-version editing. Existing app-role/RLS/immutable-version privileges stay intact.
- Re-running the migration runner with employee rows already present must succeed without reapplying0007's narrower method/model check. Guard that historical step using the verified current schema state; cover fresh bootstrap and repeat-after-employee cases. Do not edit published0007 just to widen its historic meaning.
- AI HTTP8MiB, response9MiB,20-row/8MiB pages and identity/query-bound cursors stay bounded. Employee config itself is at most256KiB UTF-8 JSON,20 skills maximum. Known strings and canonical arrays must be validated before persistence.
- First release must visibly replace the old eight-resource primary navigation. Other two areas can honestly say暂未开放 until their own real services land; no fake empty data, counts, save or execution.
- Each task ends with focused meaningful tests, types/build, fresh independent review and parent real browser/account/preservation proof; then normal main/CI/fixed delivery. No task or source review alone completes the whole goal.

## File and interface map

| Unit | Responsibility |
| --- | --- |
| `contracts/employee-config.ts` | Exact employee DTO/parser, defaults and bounded validation, no dsh/runtime import |
| Existing AI contracts/domain/schema/repository | Add employee discriminator, current authorization, CAS/publish/status/version resolution; preserve model/method behavior |
| `features/ai/AiHubPage.tsx`, `features/ai/employees/` | Three primary areas and employee list/editor/detail/history; separate edit buffers per service identity |
| `services/dsh-employee-runtime.ts` + integration client adapter | Native personal model catalog metadata, settings entry and generation/abort fences |
| `src/employee-*.mjs` + native host integration | Task2 config resolution, native provider registration, scoped role/SKILL/tool policy and durable binding |
| Parent scripts/CI/proof | New employee UI and actual native Team acceptance, full source/target/carrier/current-main/fixed evidence |

### Task 1: Employee management with revised UI and personal Provider selection

**Files:**
- Create: `frontend/packages/workbench/src/contracts/employee-config.ts`, `frontend/packages/workbench/src/contracts/employee-runtime.ts`.
- Modify: existing `contracts/ai.ts`, `services/http-ai-service.ts`, `backend/src/ai/{domain,schema,repository,pagination,controller}.ts`, `backend/scripts/ai-migration.mjs`, `integrations/dsh-workbench/src/ai-api-host.mjs`.
- Create: `backend/migrations/0009_ai_employees.sql`.
- Create: `frontend/packages/workbench/src/features/ai/AiHubPage.tsx`, `features/ai/employees/{EmployeeCatalog,EmployeeEditor,EmployeeDetail,employee-edit-session}.tsx` (store may be `.ts`), and `employee.css`.
- Modify: `integrations/dsh-workbench/src/client.tsx` to mount the new hub, read actual native catalog and open existing settings through its public launcher callback.
- Tests: new employee contract/repository/API/UI service tests; extend current migration/proxy/auth/version tests only where behavior changes. Include the known baseline parser fix in `backend/src/ai/model-transport.ts` and its test.

**Interfaces:**
Consumes existing `AiRepository`, `AiService`, Shared `ai` read/write/publish/manage, trusted `VerifiedIdentity`, `assertPersistedCurrentSession`, current identity-aware fetch and public `ctx.remote.session.modelCatalog()`.

Produces these exact shared types (extra files and focused helpers are allowed; keep this contract stable):

```ts
export type EmployeeProviderSelection =
 | {mode:'initiator-default'}
 | {mode:'named';providerId:string;modelId:string};
export interface EmployeeSkill {
 id:string; name:string; description:string; content:string;
}
export interface EmployeeConfig {
 description:string; role:string; responsibilities:string[];
 instructions:string; useCases:string[]; boundaries:string[];
 inputRequirements:string; outputRequirements:string;
 provider:EmployeeProviderSelection; skills:EmployeeSkill[];
 allowedTools:string[];
}
export function parseEmployeeConfig(input:unknown):EmployeeConfig|null;
export function emptyEmployeeConfig():EmployeeConfig;
export interface EmployeeModelCatalog {
 default:{providerId:string;modelId:string}|null;
 groups:{id:string;name:string;models:{id:string;name:string}[]}[];
 unavailableProviders:{id:string;name:string}[];
}
export interface EmployeeRuntimeDirectory {
 models(signal?:AbortSignal):Promise<EmployeeModelCatalog>;
 openWorkbench():void;
}
```

Add `AiEmployeeResource` / `AiEmployeeVersion` / create union `kind:'employee'`; preserve existing two discriminators and method-version compatibility. Employee defaults contain empty strings/arrays and `{mode:'initiator-default'}`. Resource name/key/CAS retain existing rules. Employee draft text may be incomplete; publish requires role and at least one nonempty responsibility, named Provider+model when named, and complete name/description/content for each selected skill. Return422/INCOMPLETE_EMPLOYEE before version/revision/change effects.

Known limits: description2000, role100, instructions32768, input/output requirements4000 each; responsibilities/useCases/boundaries at most50 entries of1000 characters; skills20, stable unique kebab-case id max64, display name100, description2000, content32768; allowedTools100 unique nonempty names max200. Reject NUL, unexpected keys, duplicate IDs/names, sparse/noncanonical arrays and config total>256KiB; no stripping unknown fields or secret-shaped Provider DTO keys. Use actual UTF-8 JSON budget rather than claiming JS character count is bytes. Provider IDs are opaque bounded metadata strings, never endpoint/key/credential material.

Expose `GET /api/ai/resources/:id/versions/:version` as the current-authorized active fixed-version resolver; add its proxy whitelist and strict client decoder. History `versions()` remains readable after disable, but resolving a disabled employee for a new operation fails. Mutations and resolution carry trusted current session evidence into the Shared-first transaction; reuse the factored persisted-session validator, no provider network under locks. Explicit no-auth preview remains supported. No identity/session evidence comes from request JSON.

- [ ] **Step 1: Add failing tests for the functional boundaries.**

```ts
const config={...emptyEmployeeConfig(),role:'资料分析员',
 responsibilities:['核对资料并标注出处'],
 skills:[{id:'source-review',name:'资料核对',description:'核对来源',content:'返回原文出处并区分推断。'}]};
assert.deepEqual(parseEmployeeConfig(config),config);
assert.equal(parseEmployeeConfig({...config,provider:{mode:'named',providerId:'p',modelId:'m',apiKey:'forbidden'}}),null);
const created=await actor.create({kind:'employee',key:'analyst',name:'资料分析员',config});
const published=await actor.publish(created.id,{revision:created.revision});
const fixed=await actor.resolvePublishedVersion(created.id,1);
await actor.save(created.id,{revision:published.revision,name:created.name,config:{...config,role:'新草稿'}});
assert.equal((fixed.config as EmployeeConfig).role,'资料分析员');
```

Use current real UUID workspace/provider-fixture helpers to test duplicate key/CAS/current logout and role revoke, immutable version/publish failure rollback, old kind/paging/cross-kind cursors, disabled resolver vs readable history and256KiB boundary. DB tests wait for parent migration. Add SSR plus event-model tests that the actual new root has exactly3 primary entries and no old model/method resource navigation, defaults to employee, preserves dirty/in-flight editor state and rejects late identity/catalog responses.

```ts
const employeeService=createHttpAiService({fetch:async()=>{throw Error('SSR must not send requests');}});
const directory:EmployeeRuntimeDirectory={models:async()=>({default:null,groups:[],unavailableProviders:[]}),openWorkbench(){}};
const text=renderToStaticMarkup(<AiHubPage service={employeeService} runtime={directory}/>);
for(const label of ['数字员工','A2A / MCP 连接','任务与测评'])assert.ok(text.includes(label));
assert.equal(text.includes('智能资源类型'),false);
```

Known baseline regression must first be RED with successful completed Chat fixtures containing absent, null and empty `tool_calls` plus null `function_call`. Repair only absence/null/empty no-action handling; retain rejection of actual calls/malformed types, strict finish/roles, Responses action rejection and metadata preservation. This repairs reuse of the already-reviewed security baseline; do not reopen its old final review loop or expand the old model UI.

- [ ] **Step 2: Run meaningful RED tests.**

Run new pure employee/UI tests and focused backend model transport tests. Record actual missing discriminator/config/UI failure and baseline null/empty regression separately from setup errors. Write migration0009 and runner changes, then notify parent that DDL is ready; no local schema changes from implementer. Parent performs exact-target/all53-table/private-config preservation proof before releasing generated UUID tests.

- [ ] **Step 3: Implement the smallest complete employee service and UI.**

```sql
ALTER TABLE metaontoos_ai.resources DROP CONSTRAINT IF EXISTS resources_kind_check;
ALTER TABLE metaontoos_ai.resources ADD CONSTRAINT resources_kind_check
 CHECK(kind IN ('method','model','employee'));
ALTER TABLE metaontoos_ai.versions DROP CONSTRAINT IF EXISTS versions_kind_check;
ALTER TABLE metaontoos_ai.versions ADD CONSTRAINT versions_kind_check
 CHECK(kind IN ('method','model','employee'));
```

Route employee through the existing generic authorized resource operations. New UI header isAI中心, primary areas exactly the3 labels above. Employee directory lists actual saved records, search/pages from server, status as草稿/已发布vN/已停用. Editor groups角色职责、技能、执行配置; other free-text/allowed-tool controls can use an advanced section. Skill bodies are actual saved content, no fake catalog rows. Preserve name/key, role/responsibility edits, add/remove/reorder skills and immutable publish review/history/status controls with distinct permissions.

Migration runner must inspect the current employee-capable resource/version constraints under its existing verified-target transaction before deciding whether to replay0007. When employee-capable schema is present, retain it and skip only the superseded narrowing step; otherwise perform the historic setup then0009. Inconsistent schema state fails explicitly. Test a real employee row surviving a second run with unchanged row/history/private data, in addition to fresh schema setup.

Native directory adapter whitelists actual `ModelCatalog.groups`, `default` and failed provider IDs/names; never return raw provider failure strings or configuration. Ignore responses after service identity generation changes and after AbortSignal. Empty/error directory is explicit; saving a draft does not require copying keys or inventing an available model. Preserve the original native settings menu: the pinned public Shortcuts service has no settings-open invocation API. The truthful action 前往工作台配置模型 calls `openWorkbench()` through public `layout.selectPanel(HOME)` and guides the user to the original left-sidebar 设置; retain unsaved employee inputs across that trip. No private invocation, synthetic click or integration settings override. Named choices persist provider/model references; explicit initiator-default stays distinct from unavailable implicit fallback.

Use current native UI primitives/theme/icons and main input bounds. Desktop list/detail layout; at390px stack or drill into details with a clear back control, keep all fields/actions reachable above the conversation dock. Add functional area navigation; connection/task panels state暂未开放 until those services land, with no invented records/counts/actions. Keep legacy components/source for compatibility tests if useful, but the actual client must mount the new hub; no alternate old AI primary route to satisfy stale browser assertions.

- [ ] **Step 4: Verify covering behavior and prepare the review freeze.**

Run focused contract/HTTP/repository/session/paging/transport/UI tests, all three typechecks, frontend and canonical client build. Parent owns the final canonical freeze; do not rebuild while parent acceptance runs. Record exact source/client hashes and real generated workspace cleanup. Preserve no-secret assertions and old method/model API behavior. Parent adds actual desktop/390px/theme/dirty/conflict/restart/real-account/native-catalog browser acceptance plus exact migration proof; update CI UI gates to the new design, retaining backend legacy contracts and personal native isolation gates. Old uncommitted model harness/proof is historical and excluded from your commit.

- [ ] **Step 5: Commit owned source and covering tests.**

Use explicit file paths and `git diff --cached --check`; commit message `feat(ai): manage digital employees in the agent-centered workbench`. Report DONE/DONE_WITH_CONCERNS, all owned commits, RED/GREEN commands/counts, migration status, exact cleanup/DB STOP and pending real dsh consumption. Parent performs independent review, current source/preservation/browser/account proof, normal main push/exact CI/fixed UI, then marksUI-01/EMP-01/02 delivered. Do not claimEMP-03/04.

### Task 2: Native dsh reads employee versions and applies member configuration

**Files:** Create focused `integrations/dsh-workbench/src/employee-{config-client,native,skills,policy,bindings}.mjs` with matching host tests; extend personal runtime host/broker allowlists and curated image inputs; add bounded native binding/event persistence to the existing AI backend only when needed by this functional integration. Extend employee skill assets as text-only relative resources with backward-compatible empty default. Parent owns new native browser/CI/proof.

**Interfaces:** Consumes Task1 `EmployeeConfig`, active fixed-version resolver and personal model metadata. Produces native `employeeId+version -> child SessionId` bindings, actual applied role/skill/model/tool-policy receipts and scoped lifecycle events for the later task-record service. A receiver's transport can persist these initial records without implementing a second scheduler; the full task UI/evaluation/recovery remains the subsequent task subsystem plan.

- [ ] **Step 1: Write RED integration coverage on public dsh seams.**

```js
const member=await nativeTeams.spawnTeammate(parent,{
 name:'source-reviewer',description:'资料核对',prompt:[{type:'text',text:'核对给定资料'}],
 context:'fresh',provider:employeeBackendFor(employeeId,1),signal:abort.signal
});
assert.equal(member.member.provider,employeeBackendFor(employeeId,1));
assert.equal(applied(member.member.id).employeeVersion,1);
assert.equal(actualRequests(member.member.id)[0].provider,'owner-a-provider');
assert.equal(await scopedSkillBody(member.member.id,'source-review'),'返回原文出处并区分推断。');
assert.equal(await forbiddenToolInvocations(member.member.id),0);
```

`employeeBackendFor`, `applied`, request/skill readers are named test fixtures for the public native integration, implemented in this task's test support; they are not browser-authority inputs or a replacement Team API. Include two simultaneous native members with distinct roles/full skill bodies, initiatorA/B Provider isolation, same skill name different scoped bodies, unavailable Provider fail closed, stale profile/CAS/current disable/revoke before later request/load/tool, cold child resume and no hidden inheritance of forbidden tools. No provider/header mutation is accepted solely from model prompt text.

- [ ] **Step 2: Validate the actual creation seam before keeping implementation.**

Use the installed native `agentTeams.spawnTeammate` and `subagents.registerProvider`. Native manager remains the identity/Agent creation/activation/lifecycle owner. A continuable provider's `prepareContinuable` can bind the reserved child session to a fixed employee; it does not itself create/drive the child. Use awaited public `agent/created` for scoped composition before queued input is released, `agent/request` waterfall for the exact native personal Provider route, and public SKILL/tool/systemPrompt APIs for per-child behavior. Preserve native durable events and prove actual request configuration, rather than equating persisted descriptor defaults with applied configuration. If a documented seam cannot implement a required guarantee, report the exact gap and choose a minimal extension against the spec before proceeding; do not fork core or use monkeypatch/private fields.

- [ ] **Step 3: Implement owner-bound config access, native scoped behavior and durable bindings.**

```js
child.ctx.on('agent/request',async(payload,next)=>{
 const current=await employeeAccess.assertCurrent(binding,payload.signal);
 const base=await next();
 return {...base,...resolveInitiatorRoute(current.provider,await personalCatalog())};
});
```

The illustrated `employeeAccess`, `personalCatalog`, and route resolver are new internal interfaces owned by this task, with owner/session binding derived from the existing personal broker; define them explicitly in the task brief when dispatched. No arbitrary browser owner/account header selects identity. Revalidate current config state/access at each model/tool/skill use without holding DB locks over native/provider network. Persist a non-secret fixed binding in the native child log so resume reconstructs the same published employee version, not its latest draft. Expose actual application evidence separately from publication.

Register SKILL providers in exact child scopes: discovery returns permitted summaries, loading returns full saved content, relative text assets reject absolute/parent/encoded traversal and stay within a version. Tool names must be actual native capabilities; both discovery and execution obey the intersection of current caller/platform/employee/task scopes. Unknown tool names fail before member use, no permissive prompt-only restriction. User-uploaded code is not executed.

Synchronize all actual Agent/subagent/Team events with stable native IDs and sequence/cursor, including native calls not initiated in AI UI. Keep a bounded durable outbox/cursor and explicit待同步 state on receiver failure; full lifecycle/artifact/evaluation/restoration follows the task subsystem plan. Connection capabilities remain unavailable until their provider is actually implemented.

- [ ] **Step 4: Verify real native execution and delivery.**

Use a generated real GoTrueA/B workspace and isolated Docker native runtimes, actual official composer/Team APIs, owned HTTP provider fixture first, actual configured personal Provider separately. Assert native Team service created both members, different complete SKILL bodies were actually loaded, actual model requests use each initiator's own key without reading it back, forbidden tools send no requests, current revoke stops later use, and cold child resume retains version and no replay. Source-only receipts or manually inserted event rows do not satisfy this gate. Parent handles exact53-table preservation, native volumes/cleanup, exact mainCI/current image digest/fixed entry.

- [ ] **Step 5: Commit owned integration and covering tests.**

Commit explicit files with `feat(ai): load digital employee profiles in native dsh teams`. Fresh independent task review and covering evidence precede normal main/CI/fixed delivery. MarkEMP-03/04 only when proved; continue the remaining connector and task/evaluation rows in the master coverage file. This plan finishing does not complete the full goal.
