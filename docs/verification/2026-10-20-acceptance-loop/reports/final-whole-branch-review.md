# Final whole-branch review

Date: 2026-10-20. Review base: `5bc73f542635a782477c886c9daba85019de82c9`. Reviewed head: `2d4cdb3b5f339dca1f6cc742f4ed15f7fb818d4b`.

**Ready for local delivery: No — fix the two Important findings below in the final fix wave.** There is no Critical finding. The architecture and approved scope are substantially implemented; the remaining defects are concrete producer/consumer integration failures.

## Strengths

- Canonical persisted file reads are shared by registration, explicit linking, previews, queries and application scans. The implementation resolves aliases, checks SHA/ranges and completeness, refuses ambiguous overlap, and freezes publication pins separately from user definitions. Explicit link receipts preserve selected source scopes and reviewed property IDs instead of re-inferring mappings during repair.
- Exact decimal comparison/summation consumes the complete bounded scan; pagination does not determine totals. Missing fields, incomplete sources, invalid numeric values and limits fail explicitly. Source facts remain separate from platform state.
- C1 defaults and identity rules are explicit published annotations. The state writer requires admission before the first state read, verifies READ COMMITTED, and holds an object-wide advisory lock through the transaction. Default sessions cannot upgrade themselves into writers. Schema fingerprints refuse incompatible changes, and state has no foreign key to the rebuildable ontology object projection.
- C2 freezes the full target set, predicates, before/after values, revisions, definition/source/provider/policy pins and actual proposer. Execution rechecks current authorization and the complete population under the writer protocol. Savepoint handling covers state, success receipt and audit together, while admitted deterministic failures become durable failed attempts. Mismatched decisions cannot terminalize another attempt. Agent ingress cannot confirm or execute, even with a human cookie.
- The formal React application page separates confirmation from execution; service disposal, workflow generations and list pagination reject stale completions. Immutable receipts do not retain current execution authority. Terminal status survives TTL, and an uncertain execution cannot invite a new proposal merely because its displayed confirmation expired.
- Additive migrations enable FORCE RLS and give the application role append-only receipt/audit privileges. Local, CI and Tencent migration lists include the new schemas in order. Evidence and cleanup records preserve exact revision and environment boundaries.

## Issues

### Critical (Must Fix)

None found.

### Important (Should Fix)

1. **[P1] Align the registered application tools with the personal broker ingress contract.**

   - Primary location: `integrations/dsh-workbench/src/metaontoos-application-host.mjs:20`.
   - Conflicting receiver: `integrations/dsh-workbench/src/personal-runtime-broker.mjs:108`.
   - The registered `metaontoos_propose_action` and `metaontoos_get_proposal` tools always send `x-metaontoos-application-ingress: agent`. In the personal runtime, `personal-runtime/host.mjs:22` configures these same tools with `config.origin = brokerOrigin`. The broker rejects **any** caller-supplied ingress header at line 108, before forwarding to the backend. Consequently both registered application tools fail with HTTP 403 `PERSONAL_RUNTIME_UNAVAILABLE` in the supported personal host, despite valid capability and account binding.
   - Existing coverage tests the tool against a mocked direct backend and the broker with hand-built requests lacking this header. The real eleven-check run used the normal official workbench host; it does not cover this personal producer/receiver combination.
   - Pure focused reproduction: registered the actual application tool, issued its actual `execute` call, intercepted only `fetch`, normalized its outgoing header names as HTTP does, and passed that request directly to the production `broker.handler` with an in-memory valid owner/binding. No socket, service or database was opened. Observed `broker_response 403 ... PERSONAL_RUNTIME_UNAVAILABLE`, followed by the same tool rejection.
   - Fix: explicitly distinguish the trusted direct-backend transport from the personal-broker transport, so the latter sends no ingress assertion and the broker remains the sole producer of `agent` ingress. An equivalent narrow contract alignment is acceptable, but do not permit a private runtime to assert `human`, forward arbitrary caller identity, or acquire confirmation/execution routes. Add a production registered-tool → production broker HTTP regression for both propose and read in the authorized fix validation, including forged-human/header and confirmation/execution denials.

2. **[P2] Accept the C1 merged state receipt while preserving exact target/assignment validation.**

   - Primary location: `frontend/packages/workbench/src/contracts/application-response.mjs:45`.
   - Producer contract: `backend/src/data/object-state.ts:150` merges existing `platform_values` with the requested assignments, and `:156` returns those complete persisted values. `backend/src/application/repository.ts` stores those returned changes in the durable result and audit.
   - The successful-result validator requires `same(c.values, t.after)`, where `t.after` contains only this action's assignments. For a supported object with two platform fields, first write both fields, then execute an action that updates only one. C1 correctly preserves the other field and returns both; this validator rejects the successful committed result because of the retained field. The HTTP execute consumer converts that rejection to `APPLICATION_COMMIT_UNKNOWN`; a fresh read and Agent read then reject the same durable result as `INVALID_APPLICATION_RESPONSE`, so ordinary reconciliation cannot recover.
   - Pure focused reproduction: a valid succeeded fixture passed validation with exact assignment values. Keeping all target identities/revisions/status/receipt structure valid and adding one retained platform field to the returned complete state caused `INVALID_APPLICATION_RESPONSE`. Through the actual HTTP application service with an in-memory response and an existing target revision of 2/result revision of 3, observed `execute APPLICATION_COMMIT_UNKNOWN` and `read INVALID_APPLICATION_RESPONSE`. No database or network was used.
   - Fix: retain C1's existing full persisted-state contract. Correlate every target exactly once, retain target count/business identity/revision/result/error validation, and require every assigned property to exist and equal the frozen `after` value while allowing independently validated retained state fields. Alternatively define and consistently project an explicit application-level change DTO, including audit and immutable receipt semantics, without changing C1's merge behavior. Add a regression for sequential actions over multiple platform fields through actual producer-shaped results and HTTP/tool consumers, plus negative controls for wrong assigned value, missing assignment, wrong identity and wrong revision.

### Minor (Nice to Have)

None requiring a separate change. The previously deferred SVG title and SSR localStorage warnings are resolved in source: titles now receive a single string, and `OntologySchemaGraph.readPositions` returns before accessing `window.localStorage` during SSR.

## Plan alignment and integration assessment

The review used the binding design, approved implementation plan, final brief and all 23 retained rulings. The work preserves fixed-upload and conversation-attachment entry paths, independent file registration, explicit existing-object linking and publication CAS. The supported execution scope remains one registered platform-property-update action in a linear flow; scripts, external providers, multiple action steps and incompatible state-schema migrations remain intentionally unavailable. Draft deletion is distinct from formal withdrawal; the latest formally deleted release blocks old executions.

Reviewed the supplied packet/index in bounded module passes: backend API/admission and application/state transactions; registration/link/source resolution and publication; exact query contracts; React workflow/services/editors; normal/personal hosts, broker, tool catalog and curated package imports; migrations/guards/CI wiring; relevant DB/API/consumer regressions and final evidence. Tests already independently gated per task were read as supporting evidence rather than rerun or treated as proof that every integrated boundary worked. Historical screenshots and copied task prose were treated as archives, not new runtime code.

The concrete public-origin concern was checked against the actual supported path. `infra/tencent/start.mjs` starts `start-personal-runtime.mjs`; the latter passes the configured HTTPS `raw.webOrigin` to `startPersonalRuntime`. `personal-runtime-server.mjs` validates/selects that origin and supplies it to `createPersonalGateway`, whose exact Host/Origin trust handling precedes the new application handler. The Tencent nginx configuration preserves the browser Origin and supplies the configured Host. The new personal application handler uses that canonical origin. The ordinary host's loopback registration mirrors its existing local-host policy; that fact alone is **not** a new cloud bug. No cloud compatibility or deployment was empirically claimed.

## Verification evidence and limitations

- Verified current HEAD equals the reviewed head and `git status --short` was empty before writing this report.
- Read the retained README, Task 9 report, checks, source receipt, cleanup receipt, final resource check, scoped re-review and focused-green log. The log records **32/32**, no failure/skip; all six current delta product/test file hashes match `reviewedUiDeltas.changedFileSha256`. The isolated build artifact matches `fe9c9b1ee622fb20132e0b2bd17d8470df9d682aa33cee2b77edb327aae034d3`.
- Historical real GoTrue / production API / official workbench acceptance remains **11/11 at `6b4f9c2`**, served client `10d1eda92be7ca15302e29f5003fd1980019603ac33d707811d81156ad06eb62`. It proves actual registered native `ctx.tools.execute` with deterministic arguments and verified binding, not a live external-model conversation or a personal-container application-tool chain.
- Backend source **256/256** predates the guard delta. Final DB regression is **122/122 at `4b21e3b`**. Full source evidence is **1229 pass / 1 existing Windows skip**, followed by relevant consumer **14/14**, guard **6/6**, and the separately labeled React/DB browser check. Python evidence is **170 plus 6 subtests**; Tencent tests are **27 pass / 10 existing Windows skips**. Those skips are disclosed environment limits, not concealed failures.
- The last UI/client delta has **32 focused tests, typechecks and a build-only client**. It was not served in a repeated real eleven-check acceptance. This is a reasonable relevant-delta strategy; no unchanged backend/full DB/full browser rerun is required merely because documentation or UI changes followed the earlier runs.
- Cleanup records show exact private-config restoration and the owned DB dropped without FORCE. The controller's retained independent checks show the owned DB absent, restricted role intact, original connection functional, protected workspace/Auth/storage state unchanged and shared PID/start times preserved. These are retained/controller observations, not fresh DB queries performed by this reviewer.
- This review ran only the named pure in-memory reproductions and read-only source/evidence/hash/Git inspection. It did not run suites, open a listener, access a database, migrate, change config, start/restart services, change source/index/HEAD, push or deploy. Only this scratch review report was written.

## Recommendations and verdict

Address both integration defects together, then perform one scoped re-review of the fixes and their producer/consumer regressions. Preserve the current authority fences and C1 state merge contract. Keep any new verification evidence separately attributed to its exact source and client build; do not overwrite the historical real eleven-check receipt.

**Plan compliance: substantially aligned, incomplete at the two integration boundaries above.**

**Ready for local delivery: No, pending these fixes.** The core persistence, authorization and transaction design is sound within the approved scope, but the personal Agent application path currently cannot operate and a legitimate partial state update can leave every result consumer unable to read a committed success.
