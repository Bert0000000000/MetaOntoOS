# Local platform API

Run from this directory with Node 26 (the current host runtime):

```powershell
npm ci
npm run configure:local
npm run migrate:local
npm run migrate:shared
npm run migrate:identity
npm run typecheck
npm test
npm run test:db
npm start
```

The server defaults to `127.0.0.1:3104`. Its private configuration binds the port, workspace and operator; separate local instances may choose another loopback port and workspace. Domain routes require the private bearer. `GET /health` returns readiness without credentials. Browsers use the protected host proxy; no private bearer or vault key enters the bundle.

The scripts verify the exact existing `supabase_db_metaontoos` container, project/workdir labels and loopback PostgreSQL port 56422. They only add `metaontoos_ontology` and its application role. Initialization inserts an empty schema2 model; it never loads example objects automatically. Import is allowed once at revision0 when the model and draft box are truly empty. Published semantic/release history remains immutable through normal model saves.

Ignored `backend/.local/runtime-config.json` contains `databaseUrl`, `apiToken`, `port`, `workspaceId`, and `operatorId`. `migration-admin.json` is needed only by local initialization and database acceptance tests; it is also ignored and access restricted. Do not copy either file into frontend bundles, Git, or user-visible logs.

`npm test` runs domain tests plus actual Nest/Fastify HTTP injection against disposable PostgreSQL workspaces. `npm run test:db` checks real readback, concurrent CAS, completion rollback/idempotence, mirror consistency, fixed semantic pins, immutable history permissions, and workspace/operator RLS. Tests clean only generated workspace IDs and compare pre/post existing-row counts. Run these before concurrent acceptance mutations so preservation assertions remain meaningful.

Workspace RLS uses transaction-local `metaontoos.workspace_id` and `metaontoos.operator_id`; these values are chosen by the trusted service, not request headers. In account mode this fixed RLS owner is distinct from the verified human principal used for business permissions and audit. Supabase Auth tokens remain encrypted on the server; the browser receives only an opaque HttpOnly session cookie. Every business transaction checks the current member, grants and effective session lifetime. Official dsh admission alone does not grant business access.

The fixed environment reads `METAONTOOS_API_CONFIG` from the external runtime directory. Root `npm run auth:configure -- admin@MetaOntoOS.com` verifies the existing provider and CA before writing private account configuration. Root `npm run auth:setup` opens the one-time initialization form; the human sets the password there. `/api/auth/config`, `/login`, `/initialize`, `/session`, `/logout` and `/accounts` require the private transport bearer, and writes additionally require the configured exact Origin. Account creation is limited to current shared managers and active human members; bound members cannot be deleted or repurposed. SMTP recovery, SSO and native dsh multi-user isolation are separate work. See the [account delivery record](../docs/development/2026-10-15-account-auth.md).

Shared configuration uses independent `metaontoos_shared.workspaces/history/secrets` tables, transaction CAS and immutable histories. `migrate:shared` verifies the existing Supabase target, preserves application-role credentials and generates `vaultKey` only for a workspace without existing encrypted materials. Preserve that key in private backups. `sharedReadOnly:true` rejects shared mutations server-side. Current bound operators cannot revoke their own management access before an actual identity handoff exists.

`/api/shared/state`, `/history`, `/parameters/:centre/:key`, `/commands`, `/evaluate` and `/credentials/check` expose metadata and decisions. Credentials are write-only at the browser boundary and encrypted with AES-256-GCM plus workspace/id/version associated data. Trusted providers may resolve them internally with current authorization; consumer propagation, enterprise SSO and dsh runtime configuration delivery remain separate integrations. Ontology routes now recheck shared authorization under a transaction-held lock. See the [delivery record](../docs/development/2026-10-15-shared-configuration.md).

GitHub CI uses a fresh `postgres:17` service mapped to loopback56422 and `scripts/configure-ci.mjs`; it rejects an existing ontology schema and writes only ignored ephemeral private configuration. It verifies the same domain path without Supabase Auth/Storage schemas. Local acceptance still uses the verified Supabase target and checks those real service inventories. Workflow configuration is not evidence that hosted CI has run.

## Ontology modeling

`POST /api/ontology/modeling/command` accepts `{command,revision}` for definitions, semantic drafts/status, independent semantic publication, formal model publication and checked restore. `POST /api/ontology/modeling/check` accepts `{target}`; `POST /api/ontology/modeling/preview` accepts `{request}`. Check/preview require read both in the resolved Nest handler guard and the repository transaction; commands require write. Transaction authorization locks the current shared workspace before the ontology workspace, including encoded routes and revocations after preflight. Scope/hidden-field fail-closed checks remain in force.

Publication checks bind target and saved revision; publication rechecks current dependencies and requires a review token. Published histories are server-generated and immutable. Browser-imported/simulated historical records retain provenance and cannot serve as formal previews or restore authority. Independent semantic publication never upgrades fixed object/property consumer pins automatically. Source-copy preview defaults to a formal model, with a separate explicit draft mode; source/record provenance, example labels and absent timestamps are retained. No enterprise action, expression or flow executes.

`node node_modules/tsx/dist/cli.mjs --test --test-concurrency=1 tests/modeling-repository.test.ts` covers real API/DB commands, persisted source copies, fixed pins, immutable history, CAS, read-POST permissions and revoked authorization. UUID tests remove only their exact ontology5/shared3-table scope and compare normal ontology/shared hashes plus table/Auth/Storage counts. `npm test`, `npm run test:db`, and canonical config/dev-runner tests remain enabled. Private API configuration can be selected by `METAONTOOS_API_CONFIG`; preserve existing vault keys and encrypted data. See the [current delivery record](../docs/development/2026-10-15-ontology-modeling-delivery.md).

## AI resource directory

`npm run migrate:ai` verifies the existing Supabase target, adds `metaontoos_ai.resources/changes/versions`, and explicitly registers the protected `ai` configuration resource for the configured local workspace. Like the API, it reads `METAONTOOS_API_CONFIG` when set and otherwise uses the ignored local runtime configuration. A missing workspace or mismatched operator fails before writes; registration and its history commit together. It preserves other workspaces, existing records, application credentials and vault keys. CI applies the same schemas to its disposable database. Repeated migration restores the immutable version table's SELECT/INSERT-only grants after the base schema migration.

`GET/POST /api/ai/resources` and `GET/PUT /api/ai/resources/:id` provide method drafts: description, goal, applicable situations, assumptions, ordered steps, input, output, judgment criteria, structured input/expected cases and restrictions. Older stored drafts normalize empty new fields on read without rewriting history; a known older client preserves populated newer fields when saving. The repository rechecks current actor/session/shared authorization under the transaction lock, then uses per-resource CAS and app-role workspace/operator RLS. Operation history is append-only. Unknown, partial or client-owned authority fields are rejected; unsupported scoped grants fail closed.

The same routes now accept explicitly discriminated `kind:'model'` drafts: description, external/internal mode, OpenAI-compatible Completions/Responses protocol, provider model ID, API base, credential reference and declared capabilities. URL validation rejects userinfo, query, fragment and malformed input; external mode requires HTTPS, internal mode permits HTTP/HTTPS. Registration performs no network request. `0007_ai_models.sql` extends the existing resource constraint and adds only a version-kind discriminator; previous method payloads and immutable snapshots are not rewritten. Model version DTOs carry `kind:'model'`; the legacy method version shape remains compatible.

`GET /api/ai/model-credentials` returns only currently allowed `{id,name,version}` references under AI read plus the actual actor's credential scope, including actors without broad Shared read. It never decrypts or returns material. Model create/save/publish recheck current credential scope/state inside the authorization transaction; revoked or foreign references cannot be used from an earlier option list. Availability, real calls, retries, usage and dsh consumption remain subsequent functions, so saved/published models display unchecked availability.

`POST /api/ai/resources/:id/publish` accepts `{revision}` and generates an immutable version from the complete saved draft under current `publish` authority. `POST /status` accepts `{revision,status}` under separate `manage` authority. Save, publish and status share one CAS; disabling blocks later saves/publication/resolution while authorized version history remains readable. The trusted version resolver checks current read authorization and active status, and does not itself grant execution authority.

Catalogue GET accepts `kind=method|model` (omission preserves the method-only default), `search` (name/key/description, at most200 characters) and signed `cursor`; versions GET returns `{versions,nextCursor}` and accepts `cursor`. Each serialized page is at most20 rows and8MiB, with continuation after the last included row. Cursor scope includes the workspace, actual principal, kind, query and version resource. UI search and load-more are explicit; restored pending operations authorize their retained resource by ID even beyond the first page. Both editors share one typed save/receipt/readback controller; conflict adoption and identity/type transitions retain their explicit guards. AI create/save request limit is8MiB and its proxy response limit9MiB; other domain limits remain unchanged. Full maximal Chinese and escaped-JSON contracts traverse the actual HTTP proxy in database regression tests.

AI database acceptance tests additionally require `METAONTOOS_ACCEPTANCE_MUTATIONS=true`; all writes stay in generated UUID workspaces and cleanup preserves existing records. Set it explicitly when running the backend test suite locally. Hosted CI sets it only in the step that creates and tests its disposable database.

The formal React AI page uses the protected same-origin host proxy. It never reads prototype state or substitutes sample records. Other AI capabilities are developed independently; execution is not implied by saving or publishing a method. See the [AI service delivery record](../docs/development/2026-10-15-ai-center-services.md).

From the repository root, `METAONTOOS_ACCEPTANCE_MUTATIONS=true node scripts/ai-acceptance.mjs --models` runs the isolated real model registry browser/DB path; CI runs it separately after method regression. `METAONTOOS_AI_MODEL_ACCEPTANCE=true` additionally selects real GoTrue model/account checks in `backend/scripts/verify-account-browser.mjs` with the same mutation opt-in. Provider credential fixtures are generated only for these UUID scopes and perform no external inference. Failed strict inventory windows retain complete table count/digest differences without rolling back concurrent work or weakening the preservation assertion.
