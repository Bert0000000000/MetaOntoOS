# Personal native runtime acceptance

This suite uses a real Nest API and PostgreSQL, two ordinary accounts from a controlled HTTP identity provider, the production personal gateway and Docker pool, the unmodified official dsh model editor and composer, and a controlled OpenAI Chat Completions SSE endpoint. A controlled answer proves provider/key/model consumption; it does not prove a real external provider call.

Each account configures two distinct channels (separate keys, models and answer markers), with equal provider/reference names across A/B and different values. Official composer selection is exercised for both channels, including after cold restore; saved native defaults and existing conversation selections are read back. A uploads a real PNG through the official file picker and reads its exact stored bytes twice before B attempts that same existing attachment reference. Fault tests keep missing/revoked/unreachable conditions active until the correlated request reaches a terminal error (or explicit pre-admission denial), assert no correlated alternate-channel/owner request, and recover with a separate successful request. A/B concurrency requires overlapping actual marked chat request intervals, excluding background title calls and same-owner overlap. Pure proof/fixture regressions are in `test/personal-runtime-proof.test.mjs`.

The first primary pair arms one bounded provider barrier for two distinct owners/channels and exact fresh non-null markers. Only matching actual in-flight requests release it; unrelated/title/old/secondary traffic cannot. A missing owner produces a fixture timeout; a held HTTP participant disconnect aborts the barrier, and shutdown disarms pending waits. It is permanently disarmed after that pair, allowing later single-owner cold turns. Barrier HTTP regressions live alongside the fixture in `model-fixture.test.mjs`.

Initial login settles the official conversation, bounded network idle and actual onboarding before advancing to the second owner. Logout/relogin and account switch assert old native socket closure and stale private capability rejection; relogin compares private capability fingerprints without exposing them. Native mobile evidence records the original 390px bounds and supported control reachability, including upstream overlapping model inputs; it makes no custom mobile-fit claim.

Run after building the website, platform client and final personal runtime image:

```powershell
$env:NODE_ENV='test'
$env:METAONTOOS_TEST_DATABASE_NAME='metaontoos_personal_ai_928cde4c85'
$env:METAONTOOS_ACCEPTANCE_MUTATIONS='true'
cd backend
node --import ../.local/admin-fetch-diagnostics.mjs --import tsx scripts/verify-personal-runtime.ts
```

The local runner checks that `backend/.local/runtime-config.json` and `migration-admin.json` target the same dedicated test database before connecting or mutating anything. It requires the additive native credentials migration to exist. CI instead requires its exact disposable `METAONTOOS_CI_DATABASE_URL`, creates the schema with `configure-ci.mjs`, and builds the image before the acceptance step. It keeps all backend and legacy domain tests; the obsolete custom personal form browser runner is no longer the CI acceptance entry.

`PERSONAL_RUNTIME_IMAGE` selects an already built image. `METAONTOOS_PLAYWRIGHT_PACKAGE` selects a package manifest that resolves Playwright. No real API key is read from environment or another dsh home. Fixture model credentials are randomly generated in memory. Evidence contains only hashes, presence checks and answer markers; screenshots are captured after saving/closing key editors and DOM/storage checks.

The suite allocates its own noncanonical port, unique workspace and `.local/native-acceptance-*` runtime root. It never uses 3103/3104, restarts shared services, mutates the canonical database, or builds an image itself. Teardown stops only its factory and deletes only its labelled, unattached volumes and exact workspace rows. A cleanup failure is recorded and fails the run. The production pool deliberately preserves volumes during cold restart; teardown removes them only after this test is complete.

`report.json` is fresh machine evidence and lists completed checks, the actual image ID, model request fingerprints, unexpected browser denials/errors, remaining external-provider status and cleanup. A failed check is a product or acceptance gate; there are no broad skips. `model-fixture.mjs` has an independent regression test under `test/personal-runtime-fixture.test.mjs`.

For a local failure investigation, set `METAONTOOS_PERSONAL_DIAGNOSE=true`. This keeps the original suite failed, captures only safe Docker/ensure timings and error codes, probes the same owner's private native read endpoints and public gateway, and can send an explicitly labelled diagnostic prompt through A's already saved model. It retains its owned processes for up to180 seconds. During that hold, a JSON file `diagnostic-command.json` in the printed private run directory accepts only `{"action":"snapshot"}`, `{"action":"probes"}` or `{"action":"release"}`. Snapshots contain accessible labels/title/text and input metadata, never input values. Diagnostics have no arbitrary command/eval surface and are disabled in CI. The image is resolved once and launched by immutable ID even when a tag was supplied.

Image/client inspection is cached by each frozen pool activation object, never by the reusable Docker name. Every recreated immutable container must receive its own image inspection and mounted-client hash; the report records activation numbers and immutable IDs. Passive runtime-generation milestones correlate only the production PERSONAL_RUNTIME_POOL_CLOSED branch after actual explicit close. Generic/serving pool failures remain acceptance failures; lifecycle and queue order are unchanged.

The current handoff report uses source `1738e7f`, immutable image `ced4b824...` and client `c58f2108...`, after the build-only portability/EOL fix. Fresh native 9/9 completed and cleaned before this ordinary 11/11 run; six distinct immutable activations each passed image/client inspection. Exact receipts, source/fixture fingerprints, run IDs, serial timings and independent cleanup are consolidated in `../native-settings/final-handoff-acceptance.json`; build-byte and untouched prototype proof is in `../native-settings/build-reproducibility.json`. Prior `19b2c464...` evidence was archived before replacement. No production fixture, admission cadence, deadline, retry, auth/policy or native UI behavior changed.
