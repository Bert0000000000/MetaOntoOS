# Task 1 scoped fix re-review

Reviewed base `07124e70cf94cad1265f5359a1231904fcb5ea31` through head `d731ec4b744a849a077390f8620093f4bfe6c3d2`. Verified the checkout is at that head and tracked working state is clean.

**Original Important P2: ADDRESSED. Spec verdict: PASS. Quality verdict: PASS.**

Scope is only the correction requested by `task-1-review.md`: runtime admission/capability rejection must not invalidate a valid browser login; account-authoritative rejection must continue to deny binding/tools and reach the appropriate client state.

## Findings

No remaining finding for the reviewed P2 and no new breakage identified in this fix.

- Broker capability syntax/lookup, capability rotation, closed/suspended state and grant-membership failures retain `PERSONAL_RUNTIME_UNAVAILABLE`. They do not acquire the new account-specific diagnostic codes.
- Only verifier 401/403 or a verified expired session produces `PERSONAL_ACCOUNT_UNAUTHORIZED` / `PERSONAL_ACCOUNT_FORBIDDEN`. The personal adapter requires the corresponding HTTP status and diagnostic together before producing account unauthorized/forbidden. An ambiguous or legacy broker 401/403 becomes binding unavailable, preserving browser identity.
- The explicit-cookie failure path preserves a proven account denial after grant deletion/capability retirement. It still deletes the failed grant, awaits cleanup and throws; it does not return identity or business data. The entry membership check runs before verification, and failures without an explicitly selected cookie do not acquire this preservation behavior.
- Native transport admission and ambiguous/non-JSON/epoch denials now remain unavailable. Terminal HTTP 401/403 still stops automatic retries and permits explicit retry. Known account unauthorized/expired results retain login-required; verified account 403 retains forbidden without clearing login.
- Actual account/capability checks remain fail-closed. Live tool `require` continues to validate the cookie and revoke stored bindings on verification failure. No credential contents, arbitrary upstream diagnostic strings or caller-selected identity were introduced.

## Evidence and limits

Read the task brief, original review, Fix round 1 report and supplied fix diff. The combined initial output was truncated; retrieved only the missing production portion afterward. Inspected unchanged broker grant selection/cleanup, account transport/session projection and native live binding checks to resolve the concrete risk that preserving denial across capability retirement could misattribute another grant or bypass authorization. No wider boundary audit was performed.

The supplied client regressions exercise real account HTTP -> broker -> actual personal adapter -> binding HTTP -> actual client controller/component. They assert unknown capability and foreign-grant rejection preserve Alice's identity without account verification or session-expired events; actual expiry/revocation triggers login flow and invalidates tool access; account 403 blocks tools while preserving login. Adapter/navigation regressions cover ambiguous diagnostics and terminal retry behavior.

The implementer records 44 focused tests passing, typecheck passing and `git diff --check` passing for this fix. These covered checks were not rerun; no additional execution was necessary to resolve an unanswered concern. This is a scoped source/evidence review, with no browser rendering, runtime-image, cloud-deployment or cold-start-root-cause acceptance claim.

No implementation, index, HEAD, primary checkout, shared service or external data was changed. This re-review file is the sole artifact written.
