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
$env:PERSONAL_RECOGNITION_RUNTIME_IMAGE = 'sha256:688dc030f0ecd840c8905b651c3ecc1703a328130af9a24fe42a920ff37bee01'
node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json backend/scripts/verify-personal-recognition.ts
```

The runner uses its own free ports, unique workspace and runtime root. It configures credentials/providers/defaults through official native RPC and waits for `session/modelCatalog.default` readback before inference. It compares returned execution metadata to twice-read container receipts and official persisted session history. Missing, revoked and invalid-actor cases must not consume another owner, administrator or secondary credential. The two successful JSON responses remain semantically empty, with distinct raw answer hashes proving their separate sources.

Both active and cold instances must report `dsh-runtime.status=applied` with equal backend published/applied versions. The read-only `native-policy-projection.mjs` emits only preset IDs, managed policy version/flags, dependency names, entry availability and the schema-resolved session-log boolean; provider configuration, headers, credentials and raw upstream errors are excluded.

Technical sessions have no GUI workspace address. `native-receipt-readback.mjs` therefore uses the official public `JsonlSessionPersistence.open(id, 'read')` inside the verified owner container and independently hashes the complete persisted event stream. Its terminal hash must equal the server evidence receipt, and the persisted answer fingerprint must equal the exact controlled owner response. A policy failure is retained as a mandatory failed gate while independent consumer checks continue; `completed` stays false until every required active/cold policy check also passes.

`report.json` starts with `completed:false` and `externalProviderConfirmed:false`; completion is set only after every check and owned-resource cleanup succeeds. Failure preserves a sanitized failure report. Cleanup addresses only the unique workspace rows and label-verified, unattached volumes/networks; the production pool removes its own containers. Ports 3103/3104 and shared Supabase resources are never modified.

The final controlled run on 2026-10-16 passed all eight gates with ten independently read-back durable recognition executions. Both owners reported `applied` at published/applied version 1 before and after cold restart, retained their own saved defaults/session selections, and rejected the management preset. Missing/revoked keys never fell back; absent, mismatched, invalid and expired initiating actors produced zero model requests. All four owned-resource cleanup flags are true. External provider confirmation and business CRUD authorization remain outside this evidence.

Final run: `personal-recognition-3a588a43-640e-4eed-970e-7ead60b8cf28`, source `d8e512010573cde2a917e276376c841c58ec59b9`, runner SHA-256 `e6ecd8c55587e521486063e547af6905c6471f46f4b0ef46e30b0801c8f8e82d`; the immutable image ID is pinned above. The [final report](report.json) has `completed:true`. Earlier [default-save failure](default-save-failure.json) and [consumer pass with policy pending](consumer-pass-policy-pending.json) retain the actual failing intermediate states and are explicitly incomplete.
