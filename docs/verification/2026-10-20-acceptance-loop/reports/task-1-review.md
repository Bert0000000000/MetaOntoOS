# Task 1 independent review

Reviewed base `b42c933025c602e93aa29a8e6cb31a8c36660410` through head `07124e70cf94cad1265f5359a1231904fcb5ea31`.

**Spec verdict: changes required. Quality verdict: changes required.**

## Important finding

### P2 — Broker capability failures incorrectly invalidate the browser login

Locations: `integrations/dsh-workbench/personal-runtime/host.mjs:33` and `integrations/dsh-workbench/src/client.tsx:170`.

The new personal adapter interprets every broker HTTP 401 as `BINDING_UNAUTHORIZED`. The new client then dispatches `metaontoos:session-expired` for that result. However, the broker's `/api/auth/session` endpoint authenticates two different things: the runtime capability and the user's login grant. In `src/personal-runtime-broker.mjs:66`, a missing/unrecognized capability or a closed broker returns 401 before checking the account. Capability rotation and grant-membership checks can also return 403 (`:52`, `:55`). All failures currently share `PERSONAL_RUNTIME_UNAVAILABLE` (`:97`), so the adapter does not have evidence that the browser login expired.

Consequently, an unavailable/stale runtime capability can cause a still-authenticated user to lose the workbench's local identity and see the login dialog: `framework/AccountAuthGate.tsx` handles the event by directly setting identity to null. This is a new behavior caused by the adapter/status-consumer changes, not merely an existing broker error. It violates the requested distinction between login-required and unavailable and removes the useful binding-retry UI in this case. It does not revoke the backend cookie or constitute an authorization bypass.

Narrow read-only HTTP reproduction used a fresh `createRuntimeBroker` with a valid account verifier, an unrecognized syntactically valid capability, and a still-valid account cookie. Observed:

```json
{"status":401,"payload":{"code":"PERSONAL_RUNTIME_UNAVAILABLE","message":"当前个人运行环境或登录授权不可用。"},"accountVerificationCalls":0,"accountStillValid":true}
```

The existing personal-adapter test supplies synthetic 401/403 responses and verifies their direct mapping, so it cannot establish which principal the real broker rejected.

Required correction: provide safe, distinct broker diagnostics for runtime-capability availability versus verified account-grant rejection, and map only confirmed account expiry/revocation to login-required. Alternatively, confirm the browser session through its authoritative account path before clearing identity. Keep runtime capability checks fail-closed. Add a broker-to-adapter/client regression showing that capability failure with a valid browser account remains unavailable, while actual account expiry/revocation still blocks tools and invokes the login flow appropriately.

## Other review conclusions

- The controller retains `update`/`dispose`, adds explicit same-session `retry`, caps automatic attempts and timeouts, and cancels fetch/body/wait work. Active-controller and current identity/session checks prevent stale completion publication, including after explicit retry.
- Client wiring actually mounts the status component, subscribes through `useSyncExternalStore`, and forwards its retry action to the live controller. Success hides the banner. This is more than an emitted event without a consumer.
- Safe diagnostic allowlisting prevents arbitrary upstream codes/messages from entering binding status. No added caller-controlled identity, proxy wildcard, credential logging or authorization bypass was identified.
- Existing exact live Agent/session checks, cookie conflict checks, revocation epoch and live tool authorization are retained. The tests cover permission revocation clearing stored bindings and requiring explicit rebind.
- The personal runtime source allowlist includes the new shared diagnostic dependency. No official dsh package files appear in the diff.
- No critical findings or additional minor findings.

## Evidence and verification limits

Reviewed the task brief, plan Global Constraints/Task 1, matching A1 specification, implementer report, and supplied diff. The diff output was truncated once; only the missing portion was subsequently retrieved. Inspected the unchanged broker/account-gate/account-transport boundaries to resolve the concrete error-classification concern.

The implementer reports 40 focused tests passing, relevant typecheck passing, and `git diff --check` passing. Those suites were not rerun. The only additional execution was the narrow broker HTTP reproduction above, which exercised an unanswered boundary and performed no database writes or shared-service changes.

Cannot verify from this review: real browser layout/accessibility rendering, a built/running personal runtime image, cloud deployment behavior, or the original cloud cold-start root cause. The report explicitly does not claim these. They are not additional blockers for this task-scoped source review.

No implementation, index, HEAD, primary checkout, shared services, or external data were changed. This review file is the sole review artifact written.
