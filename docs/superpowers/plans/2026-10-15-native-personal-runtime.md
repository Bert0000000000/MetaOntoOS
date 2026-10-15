# Official Models and Isolated Personal dsh Runtime

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans. Execute all tasks in this session; the user has authorized implementation and delivery on 3103.

**Goal:** Reuse the official Models page inside personal settings and route each verified account to its own isolated dsh container, keys, configuration and persistent conversations; demonstrate the delivered application on 3103.

**Architecture:** A trusted gateway serves the existing website and business proxies, validates the platform cookie, and proxies all native channels to an account-bound container. Each container has an independent home/work volume, sanitized environment, readonly application image, bounded resources and no host/admin/other-user mounts. An official CredentialProvider adapter resolves keys through a capability-bound broker and the account-owned encrypted backend store. Browser native tokens stay inside the gateway. Keep official dsh 0.2.1-alpha.2 unchanged.

**Spec:** `docs/superpowers/specs/2026-10-15-dsh-per-user-runtime-design.md`; the user's current instruction replaces the duplicate custom provider form with the official Models page and authorizes the 3103 delivery.

**Tech:** Existing Node/NestJS/PostgreSQL/React, official dsh, Docker Desktop Linux, native Playwright acceptance.

## Constraints

- Owner is verified workspace/account; no URL/header/body chooses the owner.
- No shared/admin/environment key fallback. No cloning legacy home. Preserve legacy data and parallel WIP.
- Never expose launch tokens, private native cookies, backend bearer, vault key or stored API Key to browser reads or evidence.
- API Key input uses official write-only credentials UI; model calls only after explicit user action.
- Native settings, credentials, session/RPC/events/attachments/fallback/upgrade all use the same account-bound instance.
- Each instance receives only its scoped broker token. Backend global material remains on the host.
- Revoked/expired/disabled identities fail closed; close affected streams and stop authorizing related background work.
- A container restart retains its home, keys and history. Unknown outcomes are read back rather than retried blindly.
- No privileged containers, Docker socket, host namespaces, arbitrary host directory mounts or unrelated container/service resets.
- Verify controlled provider consumption separately from any real external provider result.

## Task 1: Official credential backend

**Files:** create `backend/src/personal-ai/native-credentials.ts`, `backend/migrations/0007_native_credentials.sql`, `backend/tests/native-credentials.test.ts`; modify `backend/src/app.ts`, migration launchers.

**Interface:** `NativeCredentialRepository(config).execute(actor, input)` where input is `{operation:'resolve'|'describe'|'set'|'unset'|'get-record'|'set-record'|'delete-record', key:string, value?:unknown}`. Actor must have current validated session and account ownership; broker supplies an expected-account equality assertion. Return only the value required by the official adapter; never add a public secret-read proxy.

- [ ] Write failing tests for cross-account access, expired/revoked/disabled identities, unset, replacement and encrypted persistence.
- [ ] Create account-owned RLS storage with authenticated encryption AAD containing workspace/account/reference/version. Parameterize SQL and bound reference/value sizes.
- [ ] Register `POST /api/internal/personal-runtime/credentials` behind existing private transport AND current identity AND expected-account comparison. No public proxy route.
- [ ] Run focused tests/typecheck and real dedicated PostgreSQL persistence/readback. Commit and review.

```ts
await a.execute(actorA,{operation:'set',key:'PERSONAL_API_KEY',value:'fixture-a'});
assert.equal(await a.execute(actorA,{operation:'resolve',key:'PERSONAL_API_KEY'}),'fixture-a');
assert.equal(await a.execute(actorB,{operation:'resolve',key:'PERSONAL_API_KEY'}),undefined);
```

## Task 2: Container runtime and official adapter

**Files:** create `integrations/dsh-workbench/personal-runtime/{Dockerfile,package.json,entrypoint.mjs,host.mjs,credentials.mjs}`, `integrations/dsh-workbench/src/personal-runtime-pool.mjs`, `scripts/build-personal-runtime.mjs`, corresponding host tests.

**Interfaces:** `createPersonalRuntimePool({runtimeRoot,image,brokerOrigin,artifactRoot}).ensure({workspaceId,accountId,capability}) -> {id,origin,authority,cookie}`; `stop(owner)` and `close()` affect only owned containers. Return private fields only to gateway. Image/volumes are labelled and account names are derived hashes, not arbitrary paths.

- [ ] Tests first: one launch for concurrent same-owner access, distinct A/B homes, fixed safe mount/resource/label policy, failure never routes to another owner.
- [ ] Install pinned official runtime on Linux, add only first-party extensions and immutable frontend/prototype artifacts.
- [ ] Fresh per-account home/work volumes; readonly root, drop capabilities, no-new-privileges, bounded CPU/memory/PIDs/tmp.
- [ ] Explicit concrete native bind address; private launch-token exchange retained by gateway; no native authentication response escapes browser.
- [ ] Register exact official CredentialProvider contract using account capability; no environment/filesystem credential fallback. Mount llm-pi-ai and disable shared account/global auth.
- [ ] Preserve official model/editor/session APIs and tool sandbox. Prove file/Shell attempts cannot see another volume or host secrets.
- [ ] Run focused tests plus real container startup/model/config/history cold restore; commit and review.

## Task 3: Verified gateway and personal settings UI

**Files:** create `integrations/dsh-workbench/src/personal-runtime-gateway.mjs`, `personal-runtime-broker.mjs`, `scripts/start-personal-runtime.mjs`, matching tests; modify `src/client.tsx`, website route, canonical development launcher.

**Interfaces:** gateway uses existing `requestAccountApi(config,'/session',{cookie})` to resolve owner. Broker maps random per-instance capabilities to an immutable owner and currently valid platform grants, never a caller-selected account. Business proxies retain current backend authorization. The entire native HTTP/SSE/WebSocket/fallback proxy injects only the selected instance's private cookie and validates original browser Host/Origin before rewriting upstream Host/Origin.

- [ ] Tests first for unauthenticated, hostile origin/host, fabricated identity, A/B session/attachment access, native-token/cookie leakage, logout and session mutation races.
- [ ] Serve production website and existing business proxies. Keep platform config safe, provide exact empty `/auth/enter` handoff with no native launch token in URL.
- [ ] Own gateway-side account grant/stream lifecycle; recheck current sessions, revoke logout streams and block stale tabs after account change.
- [ ] Remove duplicate custom AI settings registration; retain official `models` settings section in personal settings, label navigation clearly. Restrict native host/plugin/raw-config administration using server-enforced allowlists, not menu hiding alone.
- [ ] Redirect deprecated personal-provider page to official personal settings entry. Persist browser state under account namespace or force safe full reload on account switch.
- [ ] Route recognition/background inference to the initiating account's native container; no shared default model fallback.
- [ ] Run focused tests/build/typechecks; commit and review.

## Task 4: End-to-end isolation and 3103 delivery

**Files:** create acceptance runner/report under `integrations/dsh-workbench/verification/personal-runtime`, update development documentation and CI.

- [ ] Dedicated real PostgreSQL/Auth users A/B, actual native runtime containers and controlled model endpoint. Configure keys and multiple providers using official UI, send concurrent chats, assert correct provider credentials and distinct outputs.
- [ ] Refresh/relogin/cold restart restore each own configuration/history; cross-owner guessed session/attachment/RPC/events fail; key revoke/missing/unreachable never invokes other credentials.
- [ ] Browser light/dark/mobile, settings placement, account change/expired login, native events and composer. Screenshots contain no secrets.
- [ ] Independent branch review; fix important findings and repeat affected tests.
- [ ] Integrate with canonical main while retaining concurrent source/WIP; snapshot current managed runtime receipts/data, build before stopping only receipt-owned 3103/3104 services. Run required additive migrations.
- [ ] Start new gateway on3103 with existing website/home/business UI; keep legacy administrator home intact. Verify running revision/build receipt and live browser entry. Open 3103 for user.
- [ ] If no user-configured external key exists, present functioning official page on3103 for user key entry; report controlled model proof accurately and leave external call confirmation pending explicit user input.
