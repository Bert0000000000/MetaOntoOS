# dsh Administrator Settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Restore the unchanged official dsh settings/menu for each isolated account on 3103, and make the native model catalog the AI-center model source.

**Architecture:** Give each verified active account its own native runtime, settings, credential provider and conversations. Preserve the official settings UI. Platform business authorization remains live and separate from personal native management. Rotate private activation capabilities when login grants end; AI-center Models projects the current account's native catalog.

**Tech Stack:** NestJS, PostgreSQL/Drizzle, Node.js gateway, Docker, official dsh 0.2.1-alpha.2, React.

**Spec:** docs/superpowers/specs/2026-10-16-native-dsh-settings-and-model-source.md (earlier administrator-only design below is historical).

**Latest user correction:** docs/superpowers/specs/2026-10-16-native-dsh-settings-and-model-source.md supersedes administrator-only personal-settings presentation. Tasks 1–3 below record earlier implementation/evidence; final delivery follows Tasks 4–6.

## Global Constraints

- Reuse the pinned, unchanged official dsh 0.2.1-alpha.2 UI and APIs.
- Derive `capabilities.dshAdmin` in the existing authenticated session resolution transaction.
- Each active account manages its own existing isolated Docker runtime and volumes, independently of platform role.
- Keys remain write-only in the browser, including for administrators; credentials/resolve remains private.
- Platform privilege changes must take effect for business requests; personal settings do not change UI or runtime mode with that role.
- Preserve all unrelated WIP/services/databases and retained private diagnostic data.

### Task 1: Trusted live administration capability

**Files:** backend/src/identity/service.ts, backend/src/app.ts, backend/tests/identity.test.ts, backend/tests/account-api.test.ts; integrations/dsh-workbench/src/account-auth-host.mjs and its test.

**Interfaces:** `/api/auth/session` adds `capabilities:{dshAdmin:boolean}`; sessionProjection retains only this validated boolean when supplied, old sessions without a capability remain non-administrators. VerifiedIdentity internal `dshAdmin` is not implicitly serialized.

- [x] Add failing tests for administrator, ordinary member, role revocation, and malformed capability projection.
- [x] Observe RED, derive the capability from the live shared/manage decision without extra provider/API calls, and add the safe HTTP projection.
- [x] Run focused tests and backend typecheck; review and commit only owned files. Dedicated DB: metaontoos_personal_ai_928cde4c85, never canonical production mutations.

### Task 2: Role-aware official runtime and gateway

**Files:** integrations/dsh-workbench/src/personal-runtime-{broker,pool,policy,gateway}.mjs, personal-runtime/entrypoint.mjs, src/client.tsx, affected tests.

**Interfaces:** Consume verified `identity.capabilities.dshAdmin===true`; returned own-account owner has `administration:boolean`. Pass only a validated 0/1 `METAONTOOS_DSH_ADMINISTRATION` into the runtime. `permitNativeRpc(endpoint,payload,{administration})`, `filterNativeSettings(...,{administration})`, and bootstrap use a strictly boolean, trusted server context. Session ownership and role must match before proxying and after awaited boundaries. The role does not alter account-volume keys.

- [x] Add failing policy/pool/broker/gateway tests for administrative visibility/admission, malformed or forged flags, demotion/mode recreation and unchanged ordinary-member denials.
- [x] Inspect installed official small remote declarations to enumerate the needed administrative methods/streams/namespaces, including Agent read/select/default and official plugin pages/Creator. Keep credential reads private and sandbox policy fixed.
- [x] Restore administrative official modules and UI conditional suppression; keep member restrictions. Make role changes rebuild the same own-account runtime and close stale channels.
- [x] Run the affected integration tests and frontend typecheck; review and commit only owned files.

### Task 3: Real acceptance, review, and 3103 handoff

Historical scope: administrator fixture passed9gates, then the user superseded the role-specific UI before handoff. Final corrected acceptance and handoff are tracked in Task6.

**Files:** dedicated admin acceptance runner/report under integrations/dsh-workbench; development delivery docs and this checklist.

**Interfaces:** Consume Tasks 1-2. Use existing dedicated test config/provider fixture, actual Docker, official browser APIs, and current production launcher with receipt matching.

- [ ] Run controlled actual administrator/ordinary account acceptance: Agent config read, default write/readback, plugin settings read/write, role denial/revocation, and own configuration/chat isolation. Record honest Creator/provider coverage.
- [ ] Run relevant source/backend/type/build checks once, broad security review, and resolve load-bearing findings.
- [ ] Fast-forward the canonical checkout preserving the eight unrelated tracked WIP hashes, use ordinary dev:restart, check revision/image/health and real browser admin Agent settings on 3103.
- [ ] Record verification, mark tasks complete, and report concise results with any remaining limits.

### Task 4: Original native settings for each account

- [x] Remove native settings launcher/header/action/row/footer overrides and settings-specific CSS; retain official UI. Legacy links return to the workbench because the public SDK has no settings-open command.
- [x] Let each verified active account configure its own native instance independently of platform administrator role; preserve platform business authorization, credential privacy and account/volume boundaries.
- [x] Preserve stale private-request rejection across logout/relogin/activation, account switch and expiry; adjust covering tests for the user-corrected ownership semantics.
- [x] Run affected source tests/typecheck, commit owned files, and obtain task review.

### Task 5: Native model catalog in AI center

Historical catalog-page scope was completed before concurrent main `c8e1bc0` introduced the approved employee hub. Preserve that hub and its own native Remote model selector; current product/verification limits are recorded in the development document. Employee execution remains subsequent work.

- [x] Replace the AI-center's duplicate model configuration UI with a safe current-account native catalog view, refresh and guidance to the original settings menu.
- [x] Expose provider/model references for a future digital-employee selector; keep the unimplemented employee module honestly unavailable and preserve existing backend model records/APIs.
- [x] Verify safe projection, account/session lifetime and native UI readback; commit owned files and obtain task review.

### Task 6: Review and 3103 delivery

- [x] Run relevant checks and real owned-account acceptance for the final corrected behavior; retain earlier failures and actual coverage limits.
- [x] Obtain broad final review and resolve load-bearing findings.
- [x] Preserve canonical WIP hashes, fast-forward locally, perform managed restart and verify exact artifact/receipt/health and signed-in original settings UI at 3103.
- [x] Record final verification and report the corrected native UI/configuration boundary.
