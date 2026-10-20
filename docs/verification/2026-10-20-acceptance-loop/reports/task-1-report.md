# Task 1 — A1 binding recovery

Status: implementation complete; parent-managed independent review pending. Commit: `07124e7`.

Worktree: `C:/Users/houuu/.codex/worktrees/acceptance-loop-fixes/MetaPlatform-Ontology`.
Branch: `codex/acceptance-loop-fixes`; starting HEAD: `b42c933025c602e93aa29a8e6cb31a8c36660410`.
Scope: approved Task 1 only. No push, deployment, shared process restart, database writes, primary-checkout edits or official dsh package changes.

## Findings and implementation

- The old observer deduplicated by identity/session forever, stopped after eight fixed 300 ms waits (roughly 2.1 seconds), swallowed terminal auth responses, had no request/body timeout, and exposed only a terminal event. The actual client dispatched this event but had no visible consumer or retry action.
- The controller retains `update`/`dispose` and adds explicit `retry`. It emits idle/binding/bound/not-ready/login-required/forbidden/unavailable states with compatible `bound` and `sessionId` fields. Status includes safe code, HTTP status, attempt and retry eligibility when applicable.
- Automatic recovery is finite: at most eight attempts, 300 ms exponential waits capped at 4.8 seconds, and a five-second timeout covering each entire fetch/body operation. The normal fast-rejection wait window is approximately 18.9 seconds; the default worst-case request+wait budget is approximately 58.9 seconds plus event-loop scheduling. Exhaustion enables the same-session retry action. Test options can lower the finite budgets; caps prevent unbounded configuration.
- Only not-ready and transient unavailable responses auto-retry. 401, 403, binding conflict and other permanent HTTP errors stop immediately. Malformed/non-JSON auth responses still retain terminal HTTP classification. Unknown upstream messages/codes are not forwarded; public diagnostics use an explicit allowlist.
- Session/identity replacement, explicit retry and disposal abort active fetch/body/wait work. Completion guards check current identity/session and attempt controller, including same-session retry, so late responses cannot republish prior authorization. Logout immediately emits idle state. Client identity keys include the existing generation.
- Actual `client.tsx` mounts the binding status component through `shell.overlay`, consumes controller state via `useSyncExternalStore`, displays the safe diagnostic and retry button, and calls the live controller's retry method. A successful binding hides the banner. A terminal login-required state invokes the existing session-expired event; a forbidden response preserves login and shows the permission failure.
- Default server account verification now preserves session/accounts endpoint 401/403/503, and expiry/revocation during binding returns 401. Existing exact Agent/session checks, cookie conflict checks, revocation epoch, and every-tool live `require` checks remain. Tests verify a newly revoked account grant clears the stored binding and cannot silently recover when permission returns.
- Self-review found the personal runtime override independently flattened broker auth failures. Its actual adapter now preserves terminal status. The curated image allowlist includes the shared diagnostic module so the packaged host has its new import.

## RED evidence

All commands were run from the isolated worktree root unless noted.

1. `node --test integrations/dsh-workbench/test/recognition-navigation.test.mjs`
   - Initial regression run: exit 1; 12 tests, 4 pass / 8 fail. Expected failures: missing observable categories/retry API, stale bound state after logout, no timeout, no diagnostic filtering, no terminal auth handling. The cold fixture was subsequently lengthened from 90 ms to 220 ms to cross the original fixed-delay test window consistently on Windows.
2. `node --test integrations/dsh-workbench/test/recognition-binding-host.test.mjs`
   - Initial run: exit 1; 0/2 pass. Real account HTTP 401 was converted to 503; an unknown `COOKIE_SECRET` code was forwarded instead of the public fallback.
3. `node --test integrations/dsh-workbench/test/recognition-binding-client.test.mjs`
   - Initial run: exit 1; missing workbench status consumer. After the consumer was implemented, a new auth-expiry regression separately failed with expected login-gate notifications 1, actual 0; the production event wiring made it green.
4. `node --test integrations/dsh-workbench/test/recognition-binding-host.test.mjs`
   - Personal-adapter regression run: exit 1; 2/3 pass. The actual personal host's verifier threw a generic `Personal account binding unavailable` error rather than typed 401/403.
5. `node --test --test-name-pattern="runtime assembly" integrations/dsh-workbench/test/build-reproducibility.test.mjs`
   - Exit 1; curated runtime omitted the binding host's diagnostic dependency. Adding the exact approved source made the existing EOL/digest assembly regression green.
6. `node --test --test-name-pattern="binding checks" integrations/dsh-workbench/test/recognition-security.test.mjs`
   - Exit 1; binding invalidated during verification returned `BINDING_REVOKED` status 503 instead of terminal 401. Epoch protection was preserved and the status corrected.

## Final GREEN commands and results

```powershell
node --test integrations/dsh-workbench/test/recognition-navigation.test.mjs integrations/dsh-workbench/test/recognition-binding-host.test.mjs integrations/dsh-workbench/test/recognition-binding-client.test.mjs integrations/dsh-workbench/test/recognition-security.test.mjs integrations/dsh-workbench/test/recognition-runtime.test.mjs integrations/dsh-workbench/test/recognition-host-runtime.test.mjs integrations/dsh-workbench/test/recognition-proxy.test.mjs integrations/dsh-workbench/test/client-apply-hooks.test.mjs integrations/dsh-workbench/test/auth-client.test.mjs integrations/dsh-workbench/test/build-reproducibility.test.mjs integrations/dsh-workbench/test/employee-client-scope.test.mjs
```

Exit 0: 40 tests passed, 0 failed, 0 skipped. Includes real loopback account/binding HTTP, actual personal adapter invocation, installed native tool registry and durable session persistence, actual client entry/status/retry callbacks, actual full-client dependency bundling, EOL-reproducible client builds and curated runtime assembly.

From `integrations/dsh-workbench`: `npm run typecheck` — exit 0, no diagnostics.

`git diff --check` — exit 0.

## Changed files

- `integrations/dsh-workbench/src/recognition-navigation.mjs`: bounded cancellable controller and retry/status contract.
- `integrations/dsh-workbench/src/recognition-binding-state.mjs`: public diagnostic allowlist and failure categorization.
- `integrations/dsh-workbench/src/recognition-host.mjs`: safe typed HTTP error projection.
- `integrations/dsh-workbench/src/recognition-native.mjs`: accurate account/expiry/revocation statuses; retain authorization checks.
- `integrations/dsh-workbench/src/client.tsx`: actual status store/consumer, retry callback and login-gate notification.
- `integrations/dsh-workbench/src/framework/RecognitionBindingStatus.tsx`: accessible status/retry UI.
- `integrations/dsh-workbench/src/framework/recognition-binding.css`: responsive banner styling.
- `integrations/dsh-workbench/personal-runtime/host.mjs`: preserve broker auth status in the active personal path.
- `integrations/dsh-workbench/scripts/build-personal-runtime.mjs`: package the new shared host dependency.
- `integrations/dsh-workbench/test/recognition-navigation.test.mjs`: cold, exhaustion, retry, cancellation, stale response, auth and timeout regressions.
- `integrations/dsh-workbench/test/recognition-binding-host.test.mjs`: real HTTP status/projection, revocation readback and actual personal adapter regressions.
- `integrations/dsh-workbench/test/recognition-binding-client.test.mjs`: execute real client apply/controller/component/callbacks against an inert native shell boundary.
- `integrations/dsh-workbench/test/recognition-security.test.mjs`: terminal revocation status assertion on existing race test.
- `integrations/dsh-workbench/test/build-reproducibility.test.mjs`: packaged diagnostic dependency and EOL reproducibility.

## Self-review and limits

- Checked each requirement against producer, host, personal adapter, actual client consumption and image packaging. No caller-supplied account identity, new proxy capability, cookie/token log or tool authorization bypass was added.
- UI tests execute the actual client entry/controller/component and button/login callbacks with inert unrelated shell/services and controlled hooks. They are behavioral integration tests, not browser layout or screenshot acceptance. No cloud session, browser visual acceptance or image build/deploy is claimed.
- Cold recovery is deliberately finite. A service that remains unavailable after the budget requires user retry. This change does not claim to identify the original cloud cold-start root cause.
- Existing live account rechecks can revoke permission after a client success. The transient success state is not a durable authorization grant; actual tools remain authoritative.
- The task report is in the ignored SDD directory for parent review; only implementation/tests are committed.

## Commit

`07124e7` — `fix(dsh): recover account binding for delayed sessions`.

## Fix round 1 — distinguish account rejection from runtime admission

Review: `task-1-review.md`, Important P2. The initial personal adapter inferred account expiry directly from broker HTTP 401/403. The broker can reject its runtime capability before performing any account verification, so that inference could clear a valid browser identity. The review ruling is implemented: only account-authoritative rejection can produce login-required; ambiguous runtime rejection remains unavailable and fails closed.

Changes:

- `src/personal-runtime-broker.mjs` emits only two additional public diagnostic codes: `PERSONAL_ACCOUNT_UNAUTHORIZED` / `PERSONAL_ACCOUNT_FORBIDDEN`. They are assigned only after the cookie verifier returns an authoritative 401/403, or a verified session is already expired. Capability syntax/lookup/rotation, grant membership, suspension/closure and other runtime failures retain `PERSONAL_RUNTIME_UNAVAILABLE`.
- When a request explicitly names its already-admitted cookie, a proven account denial survives removal of that grant and capability retirement. Cleanup still completes and no business payload is returned. Without that preservation, cleanup's capability rotation masked the actual account failure as a runtime 403. Requests without an explicit cookie do not infer browser identity from another grant's rejection.
- `personal-runtime/host.mjs` requires a matching account diagnostic **and** HTTP status before mapping a broker denial to binding login-required/forbidden. Generic or legacy broker 401/403 maps to `BINDING_UNAVAILABLE` / 503, retaining browser identity. Successful verification still uses the validated session projection.
- Self-review identified the same ambiguity at native `ctx.connection.requestRejection`: its admission status is not an account assertion. `src/recognition-host.mjs` retains its denied HTTP status but emits `BINDING_UNAVAILABLE`.
- `src/recognition-binding-state.mjs` no longer treats an arbitrary/non-JSON 401 or `BINDING_REVOKED` epoch response as proof the account expired. These remain unavailable with terminal HTTP 401/403 and explicit retry, with no automatic retry loop. Known account-required/unauthorized/expired codes retain login-required. This supersedes the initial report's broader description of non-JSON 401 login classification.
- `test/helpers/personal-binding-verifier.mjs` reuses the actual adapter loader for host and client regressions; unrelated native startup services alone remain inert.
- `recognition-binding-client.test.mjs` now runs the real loopback account HTTP → real broker → actual personal adapter → real binding HTTP → actual client controller/component chain. Unknown capability 401 and foreign-grant membership 403 leave the existing Alice identity and unavailable banner intact, invoke zero session-expired events, and do not perform account verification. Actual session expiry and backend account revocation invoke the login flow; actual account 403 preserves login and shows forbidden. Previously admitted native bindings fail live tool requirements after each account rejection.
- `recognition-binding-host.test.mjs` checks that missing/mismatched broker evidence stays unavailable and only the two proven account diagnostics preserve auth categories. Navigation regressions cover ambiguous transport/non-JSON/epoch denials without login invalidation or automatic terminal retries.

RED command 1:

```powershell
node --test integrations/dsh-workbench/test/recognition-binding-host.test.mjs integrations/dsh-workbench/test/recognition-binding-client.test.mjs
```

Exit 1: 8 tests, 4 pass / 4 fail. The real stale-capability chain incorrectly invoked session-expired rather than unavailable; actual expiry/revocation were masked by capability cleanup; the old personal adapter mapped an unqualified 401 to BINDING_UNAUTHORIZED instead of unavailable.

RED command 2 (self-review boundary):

```powershell
node --test integrations/dsh-workbench/test/recognition-binding-host.test.mjs integrations/dsh-workbench/test/recognition-navigation.test.mjs
```

Exit 1: 20 tests, 15 pass / 5 fail. Native connection 403 still projected account-forbidden; ambiguous non-JSON/runtime/epoch 401/403 did not remain unavailable. These failures preceded the classifier/native-admission corrections.

Final GREEN:

```powershell
node --test integrations/dsh-workbench/test/recognition-binding-host.test.mjs integrations/dsh-workbench/test/recognition-binding-client.test.mjs integrations/dsh-workbench/test/personal-runtime-broker.test.mjs integrations/dsh-workbench/test/recognition-navigation.test.mjs integrations/dsh-workbench/test/recognition-security.test.mjs
```

Exit 0: **44 tests passed, 0 failed, 0 skipped**. The unchanged broker rotation, upload/response recheck, grant owner and live authorization tests remain green. From `integrations/dsh-workbench`, `npm run typecheck` exited 0 with no diagnostics. `git diff --check` exited 0. No broad suite was repeated for this fix round.

No business/proxy route policy was changed, including Task 2 paths. No credential/cookie/token contents were added to public diagnostics or logs. No deployment, shared-service restart, database write, official dsh dependency edit or primary-checkout change was performed. The earlier browser/image/cloud verification limits still apply.

Fix commit: `d731ec4` — `fix(dsh): distinguish runtime admission from account expiry`.
