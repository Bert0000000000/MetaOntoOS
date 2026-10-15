# 本体对象目录、四步创建及草稿箱实施计划

> **For agentic workers:** Use subagent-driven-development to execute and review the tasks in this session. Checkboxes record actual delivery evidence.

**Goal:** 按已批准的原型完整还原对象目录、四步创建与草稿箱，并通过业务 API 持久化到现有 Supabase PostgreSQL。

**Architecture:** 正式 React 页面复用官方 dsh 的组件、主题与单一输入。受官方宿主认证保护的同源代理调用 NestJS/Fastify 领域 API，Drizzle 在受限数据库角色与事务中保存定义和创建草稿。当前开发实例配置一个明确的本地操作员与工作区；不把此接入表述为企业身份或多租户认证完成。

**Tech Stack:** React/TypeScript, NestJS/Fastify, Drizzle/PostgreSQL, existing self-hosted Supabase, Node >=24.

**Spec:** 用户2026-10-15明确批准“按原型完整还原对象目录、四步创建和草稿箱，前后端一起开发，接入 Supabase 保证数据持久化。完成后展示给我”。原型依据 `docs/prototypes/assets/ontology-object-creation.js`、`ontology-object-drafts.js`、`ontology-workbench.js` 及其 CSS；技术依据 `docs/architecture/technology-stack.md`。

## Global Constraints

- 沿用独立工作区 `codex/ontology-object-modeling-20261015`，不修改原工作区、不合并、不推送。
- 现有 Supabase 为唯一业务主数据库；不得重置容器、删除卷、停用其他服务或复用54321/54322上的其他资源。
- 数据库目标 `supabase_db_metaontoos`、工作目录 `D:\Hermes\Runtime\MetaOntoOS\desktop`、PostgreSQL loopback56422；变更前核对标签。新增领域 schema `metaontoos_ontology` 与受限应用角色，保留已有 Auth/Storage/public 内容。
- UI 直接挂载 React；对象目录、四步全屏创建及草稿箱的布局、名称和交互以原型为准；父子归属不继承属性与动作。
- 工作区定义与创建草稿分别持久化；草稿有独立修订，状态 draft/removed/completed；恢复与完成不能复制已完成对象。
- 第三步关联已发布语义的固定 ID/version，可选；不自动新建语义或升级引用。
- 未保存输入失败时保留；不得宣称自动保存成功直到服务器读回一致。关闭和换步骤需等待本次输入保存。
- 完成创建必须在同一事务中增加对象、修订模型并标记草稿completed；服务端重复校验、冲突CAS、幂等完成与回滚必需。
- 浏览器不持有数据库/内部API秘密。宿主代理验证官方认证、Origin和本地配置的操作员授权；API仅loopback3104，私有凭据仅受信服务持有。
- 页面说明当前“本地开发工作区 · Supabase持久化”；企业认证与其他本体模块不借此宣称完成。
- 必须真实数据库读回、独立浏览器续填、重启业务服务后读回、未经授权拒绝、并发/重复创建及失败保留验收。

## Interfaces

`frontend/packages/workbench/src/contracts/object-drafts.ts` is shared by UI, HTTP adapter and API.

```ts
// same-origin prefix /metaontoos-platform/ontology-api maps to backend /api/ontology
GET /model -> OntologySnapshot
PUT /model {model, revision} -> OntologySnapshot
POST /import {model, revision} -> OntologySnapshot // only truly empty initial revision 0
GET /drafts -> ObjectCreationDraft[]
POST /drafts {parentId?} -> ObjectCreationDraft
PUT /drafts/:id {data, revision, step?} -> ObjectCreationDraft
POST /drafts/copy {data} -> ObjectCreationDraft
POST /drafts/:id/remove {revision} -> ObjectCreationDraft
POST /drafts/:id/restore {revision} -> ObjectCreationDraft
POST /drafts/:id/complete {revision} -> DraftCompletion
// errors JSON {message:string, code?:string}; conflict409, validation422, unauth401/403
```

### Task 1: Persistent domain API

**Files:** Create `backend/package.json`, lockfile, `tsconfig.json`, `src/{main,app,config}.ts`, `src/ontology/{schema,repository,domain}.ts`, `migrations/0001_ontology.sql`, `scripts/{configure-local,migrate-local}.mjs`, and meaningful `tests/*.test.ts`.

**Consumes:** Shared contracts and existing `validateOntologyModel`, `checkTransition`; original draft workflow as specification. **Produces:** Protected NestJS/Fastify API, Drizzle repository with transactions/CAS, private local configuration and idempotent migration.

- [ ] Write failing tests for partial draft readback and valid sequential advance; missing name, parent and semantic pin block advance.
- [ ] Write concurrency/transaction tests for two revisions, atomic completion rollback, repeat completion, remove/restore and immutable IDs; use real PostgreSQL for repository acceptance.
- [ ] Implement empty initial model with no automatic example inserts, model save/import and complete API from Interfaces. Preserve full schema2 histories; mirror core object fields with workspace/key uniqueness.
- [ ] Configure-local checks project ownership and targets; secrets stay in backend/.local. Migration configures NOSUPERUSER/NOBYPASSRLS role and workspace RLS, then checks restricted-role read/write.
- [ ] Run domain/API tests, strict types, migration and real repository tests; commit only owned backend files. Return written evidence report.

### Task 2: Faithful directory, creation and inbox UI

**Files:** `frontend/packages/workbench/src/features/ontology/{OntologyPage,ObjectCreation,ObjectDraftInbox,use-object-creation,object-creation,ontology}.tsx/ts/css` as appropriate; tests for save queue/restore edge cases. Preserve object/property edits and conflict recovery.

**Consumes:** `OntologyService`, `ObjectDraftService`; HTTP runtime provided by Task3. **Produces:** Native React UI with prototype directory styling, same full-screen four-step wizard, full draft inbox and persistent feedback.

- [ ] Compare original directory/header/tree/connectors and four-step/full-screen/inbox reference before writing UI. Write failing state tests for save-before-navigation, failure retention and competing revisions.
- [ ] Match first-step name/key/description, second-step parent/identifier, third-step lifecycle/published references, fourth-step complete review; render visited/current/inaccessible steps as prototype.
- [ ] Autosave serialized current inputs. No lost edits during in-flight responses; explicit pending/failure and copy-as-new fallback. Closing waits for save, or retains the visible failed input. No localStorage authoritative model or drafts.
- [ ] Inbox tabs/search/count/time/continue/remove/restore, plus empty/loading/read-only/error/retry. Complete removes draft from active inbox and selects created object; repeat completion cannot duplicate it.
- [ ] Maintain no inheritance, mobile390px, dark/light theme and host official composer draft through full-screen flow. Run types/state tests, report evidence, commit only owned UI files.

### Task 3: Host/API integration and acceptance

**Files:** `frontend/packages/workbench/src/services/http-ontology-service.ts`, `integrations/dsh-workbench/src/{ontology-api-host,host,client,platform-host,website-host}.mjs/tsx`, scripts/runtime configuration, and `scripts/test-ontology-persistence-browser.mjs`. Home counts obtain current backend model, while untouched centers remain explicitly prototype.

- [ ] Write proxy/HTTP adapter failures for absent auth, hostile Origin, limits, private header withholding and unavailable backend.
- [ ] Install private runtime configuration into the owned3103 host; restart only that owned process. Preserve3102/5175/Supabase and user drafts.
- [ ] Actual UI -> same-origin proxy -> API -> Drizzle -> target PostgreSQL: draft save and fresh browser read; remove/restore; final object+property save; clear browser caches and query; backend restart then readback.
- [ ] Database concurrency/rollback/auth tests and browser error preservation; screenshot directory, four steps, inbox, mobile and theme. No fake HTTP persistence or model requests.
- [ ] Run changed-source suite, frontend/plugin/backend types and builds, composer regression, focused final branch review; repair material findings and save evidence.
- [ ] Show running3103 result and concise scope/evidence to user. Preserve active worktree/services for feedback.
