# Personal recognition consumer acceptance

This independent acceptance exercises the real backend `createRecognitionAnalyzer(config, {cookie, accountId})`, private service token, production verified personal gateway, account container, technical recognition Agent, controlled HTTP provider, native tool invocation and durable execution receipts. A and B are ordinary HTTP Auth accounts with no business roles. This proves technical model consumption and isolation; it does not prove business CRUD authorization or an external provider call.

The fixture streams an OpenAI tool call to `ontology_recognition_load_skill`, verifies the subsequent tool result and its SHA-256, then streams an empty `{candidates:[],questions:[]}` response. Owners and channels use separate random in-memory keys, model IDs, raw JSON whitespace formats, answer fingerprints and request markers. Provider IDs and key reference IDs are deliberately identical between accounts. Evidence contains key fingerprints only.

Native harness followups may append user messages, so correlation reads the unique marker across the complete user-message list. Official tool-free first-prompt title requests are recognized by their exact system/input framing and recorded separately as `modelAuxiliary`; they never count as successful recognition proof and still undergo the same owner/key/model assertions.

Run the pure HTTP/SSE fixture tests from the repository root:

```powershell
node --test integrations/dsh-workbench/test/personal-recognition-fixture.test.mjs
```

The real acceptance requires the existing local dedicated PostgreSQL configuration and additive native credentials migration. It rejects every database except `metaontoos_personal_ai_928cde4c85`, requires matching admin database/host, and accepts an immutable Docker image ID. It never reads legacy dsh homes or external provider keys.

```powershell
$env:NODE_ENV = 'test'
$env:METAONTOOS_TEST_DATABASE_NAME = 'metaontoos_personal_ai_928cde4c85'
$env:PERSONAL_RUNTIME_IMAGE = 'sha256:34718d6e471445cce8afc58feb52fe532fa8610c150287efc619625012c6891e'
$env:PERSONAL_RECOGNITION_RUNTIME_IMAGE = $env:PERSONAL_RUNTIME_IMAGE
node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json backend/scripts/verify-personal-recognition.ts
```

The runner uses its own free ports, unique workspace and runtime root. It configures credentials/providers/defaults through official native RPC and waits for `session/modelCatalog.default` readback before inference. It compares returned execution metadata to twice-read container receipts and official persisted session history. Missing, revoked and invalid-actor cases must not consume another owner, administrator or secondary credential. The two successful JSON responses remain semantically empty, with distinct raw answer hashes proving their separate sources.

Both active and cold instances must report `dsh-runtime.status=applied` with equal backend published/applied versions. The read-only `native-policy-projection.mjs` emits only preset IDs, managed policy version/flags, dependency names, entry availability and the schema-resolved session-log boolean; provider configuration, headers, credentials and raw upstream errors are excluded.

Technical sessions have no GUI workspace address. `native-receipt-readback.mjs` therefore uses the official public `JsonlSessionPersistence.open(id, 'read')` inside the verified owner container and independently hashes the complete persisted event stream. Its terminal hash must equal the server evidence receipt, and the persisted answer fingerprint must equal the exact controlled owner response. A policy failure is retained as a mandatory failed gate while independent consumer checks continue; `completed` stays false until every required active/cold policy check also passes.

`report.json` starts with `completed:false` and `externalProviderConfirmed:false`; completion is set only after every check and owned-resource cleanup succeeds. Failure preserves a sanitized failure report. Cleanup addresses only the unique workspace rows and label-verified, unattached volumes/networks; the production pool removes its own containers. Ports 3103/3104 and shared Supabase resources are never modified.

The final controlled run against the actual canonical build on 2026-10-16 passed all eight gates with ten independently read-back durable recognition executions. Both owners reported `applied` at published/applied version 1 before and after cold restart, retained their own saved defaults/session selections, and rejected the management preset. Missing/revoked keys never fell back; absent, mismatched, invalid and expired initiating actors produced zero model requests. All four owned-resource cleanup flags are true. External provider confirmation and business CRUD authorization remain outside this evidence.

Final canonical run: `personal-recognition-9b39feac-8bc7-45b6-93d4-a4f7651b8401`, harness source `a4adc47af32fca2857f0ccfbb56b202f3efe8006`, runner SHA-256 `e6ecd8c55587e521486063e547af6905c6471f46f4b0ef46e30b0801c8f8e82d`; the actual immutable image ID is pinned above and recorded in the report. The canonical image build receipt was independently read back with curation digest `0d2cf77b3f31241b9547c105edb991fd1901002508976852e641264324e190ba` and client SHA-256 `9b0aa58fffea0d64617f95fcfb077584ba6f4fa3f846d020a785b0c0c71d6ce5`. The [final report](report.json) has `completed:true`. Earlier [default-save failure](default-save-failure.json) and [consumer pass with policy pending](consumer-pass-policy-pending.json) retain the actual failing intermediate states and are explicitly incomplete. The runner implementation and all eight gates remained unchanged for this canonical artifact rerun; the environment override selects the new image.
