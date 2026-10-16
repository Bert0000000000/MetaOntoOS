# dsh Administrator Settings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Restore official administrator dsh configuration, especially Agent presets, on 3103 while retaining per-account isolation.

**Architecture:** Compute a trusted capability in the existing live identity transaction and propagate it through the broker into the own-account runtime, gateway policy, and UI. Pin the official runtime; gate administrative namespaces/RPCs and rebuild an account runtime when its privilege changes.

**Tech Stack:** NestJS, PostgreSQL/Drizzle, Node.js gateway, Docker, official dsh 0.2.1-alpha.2, React.

**Spec:** docs/superpowers/specs/2026-10-16-dsh-administrator-settings.md

## Global Constraints

- Reuse the pinned, unchanged official dsh 0.2.1-alpha.2 UI and APIs.
- Derive `capabilities.dshAdmin` in the existing authenticated session resolution transaction.
- Administration operates within the administrator account's existing isolated Docker runtime and volumes.
- Keys remain write-only in the browser, including for administrators; credentials/resolve remains private.
- Privilege changes must take effect for subsequent requests.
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

**Files:** dedicated admin acceptance runner/report under integrations/dsh-workbench; development delivery docs and this checklist.

**Interfaces:** Consume Tasks 1-2. Use existing dedicated test config/provider fixture, actual Docker, official browser APIs, and current production launcher with receipt matching.

- [ ] Run controlled actual administrator/ordinary account acceptance: Agent config read, default write/readback, plugin settings read/write, role denial/revocation, and own configuration/chat isolation. Record honest Creator/provider coverage.
- [ ] Run relevant source/backend/type/build checks once, broad security review, and resolve load-bearing findings.
- [ ] Fast-forward the canonical checkout preserving the eight unrelated tracked WIP hashes, use ordinary dev:restart, check revision/image/health and real browser admin Agent settings on 3103.
- [ ] Record verification, mark tasks complete, and report concise results with any remaining limits.
