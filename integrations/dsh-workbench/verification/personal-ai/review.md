# Module 1 — final whole-branch review

Reviewed range: `494823ee0ba0bdfad6a628ad2bc2e3558f2dbf24..2a50826dcdc07241f2984bde22f40f630a8db02b`.

Current HEAD was verified as the requested head; tracked worktree was clean. This is a whole-branch code and evidence review for personal per-account AI configuration persistence/UI, not an acceptance of the later multiuser runtime design.

## Strengths

- **Ownership remains server-authoritative.** `backend/src/app.ts:135-145` resolves the cookie identity before comparing the required expected-account assertion. `PersonalAiController` passes only that verified actor into the repository. The assertion cannot choose a workspace, principal or owner; missing, malformed and mismatched assertions fail before personal persistence. The proxy's fixed two-route allowlist and selected cookie/header forwarding preserve this boundary (`integrations/dsh-workbench/src/personal-ai-api-host.mjs:35-59`).
- **The persistence boundary checks current authorization and session state.** `backend/src/personal-ai/repository.ts:18-35` binds workspace/account transaction settings, locks shared policy and the exact session in the existing identity lock order, verifies immutable account/personnel binding, checks revocation/expiry and the active human, and evaluates current session policy. Inspection of the existing identity schema confirmed account bindings are SELECT/INSERT-only for the application role. Config row locking and revision predicates serialize concurrent changes without trusting a browser owner selector.
- **Secret and metadata writes are atomic and independently scoped.** `backend/src/personal-ai/repository.ts:39-61` keeps encrypted envelope insertion and metadata revision update in one transaction, uses AES-GCM AAD containing workspace/account/provider/version, avoids reusing historical secret versions after provider recreation, and exposes only an internal owner-checked resolver. The existing vault uses a random 96-bit IV and authenticated encryption. `backend/migrations/0005_personal_ai.sql:1-32` adds composite account foreign keys, FORCE RLS for both workspace and account, and narrow application privileges; it does not modify existing business/home data.
- **The API is explicitly configuration-only.** The repository snapshot always reports `not-connected` and `appliedRevision:null`. Domain validation bounds providers, models, URLs and commands, rejects owner/unknown fields, and implements explicit replacement/removal semantics. The changed settings code contains no model-provider network request or fallback to shared credentials. The UI communicates this delivery boundary instead of claiming application or inference.
- **The prior findings are resolved in the final branch.** The proxy's finite 2 MiB bound accommodates the documented maximum valid Unicode state, including escaped JSON; submitted-key substring filtering covers every accepted nonempty length. The before-POST account-switch fix binds client reads/writes to the previously verified account and compares that value against the actual cookie owner server-side. These conclusions follow the final code, not only the earlier reviewer verdicts.
- **UI failure handling and regressions address the consequential races.** `PersonalAiPage.tsx` uses generation/abort checks, clears submitted secrets on completion or uncertainty, preserves non-secret conflict drafts, waits for logout settlement before offering login, and performs post-write identity verification before repainting. The added browser race captures A's precheck, logs in B at the same revision, then releases A's response; it verifies unchanged A/B public state and actual config/ciphertext-row fingerprints. Existing delayed committed-response and lost-response cases exercise the real save path and do not fabricate a successful save.
- **Native admission remains separate.** The sole account-webserver change delegates the personal business prefix; fallback routes and upgrades retain `checkAccountManagement`. Ordinary-member access to personal settings therefore does not authorize shared native dsh access. Login only accepts the exact personal-settings return destination. Official dsh core, pinned package version and lockfiles are unchanged.

## Issues

### Critical (must fix)

None identified.

### Important (should fix)

None identified.

### Minor (nice to have)

None raised. There are no deferred or parked findings from this review.

## Plan alignment and deviations

The implementation meets the approved module 1 plan: account-owned providers/models/defaults and encrypted keys, strict bounded transport, ordinary-member website access, persistence/readback, responsive UI, lifecycle/failure tests, CI wiring and documented limits. It does not prematurely implement module 2.

Both recorded formal rulings are justified and correctly reflected in the final branch:

1. The dedicated database exception requires test mode, an exact explicitly selected receipt-shaped database name, and the existing loopback/port/restricted-role checks. Normal `/postgres` production validation remains intact. This supports isolated database evidence without redirecting the live service.
2. The expected-account header is a rejection precondition rather than an identity authority. It closes the otherwise unavoidable gap between the page's separate precheck and its POST while preserving verified-cookie ownership.

The independent personal website route and native sidebar link match the staged delivery plan. Runtime provisioning, sandbox/home/session/tool isolation, runtime configuration application, consumer ownership and external inference remain future work. Retaining the shared native administrator gate is required at this checkpoint, not an implementation omission.

## Validation and evidence assessment

Read the review package first, including commits/stat/full diff, then the approved design/plan, global constraints, progress ledger and task reports/re-reviews. Inspected the final changed source and necessary existing contracts: identity service/schema, actor-session policy, vault, HTTP auth client, native account gate, host registration and CI setup. Current source/HEAD checks were read-only.

The supplied recorded GREEN evidence is consistent with the final tests and code: frontend 228, backend 98, database 20, host integration 146, source/prototype 336, plus frontend/backend/host typechecks and builds. The final machine report contains 11 passing browser groups, 1440/390 viewports, no reported browser errors, `completed:true` and owned-workspace cleanup. The test runner uses the actual Nest API, PostgreSQL and production account/personal/website handlers on dynamic loopback ports, guards its disposable database target, and cleans only its UUID workspace.

No suites were repeated. No focused reproduction was necessary: the reviewed source and existing targeted race/Unicode/redaction/regression evidence resolved the relevant questions. These test results are inspected implementation evidence, not newly executed results from this review. No database connection, service operation, migration, Git mutation or source edit was performed; this report is the only written artifact.

Evidence limits remain explicit:

- Identity-provider traffic uses a controlled HTTP fixture, not a live GoTrue acceptance run.
- The new browser fixture directly hosts production handlers and does not launch a complete native per-user dsh runtime.
- There is no external inference or actual personal configuration application/readback.
- Remote exact-head CI has not run. The new browser step is wired into the existing PostgreSQL-backed platform-browser job and artifact upload without replacing existing coverage.

## Recommendations

- Present module 1 to the user for the required feedback checkpoint before starting runtime module 2.
- Before an actual merge/release, obtain the normal remote exact-head CI result and retain that SHA with its evidence. This review does not substitute local reports for remote CI or deployment acceptance.
- Keep the documented next-module acceptance boundaries: actual per-account runtime and filesystem/tool isolation, every model consumer using the initiating user's configuration with no fallback, live-provider proof, and upgrade/rollback validation. Continue preserving the existing shared runtime and data while those are developed.

## Assessment

**Ready to merge? Yes — for module 1, subject to the normal exact-head CI gate and the user's delivery checkpoint.**

The final branch has coherent account ownership, transactional secret persistence, bounded transport and UI handling, with targeted real database/browser evidence for the important failure modes and all prior review findings addressed. No new actionable code defect was identified. This verdict does not certify complete multiuser runtime delivery, production deployment, live GoTrue integration or external model inference.
