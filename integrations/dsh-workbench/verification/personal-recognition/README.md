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
$env:PERSONAL_RECOGNITION_RUNTIME_IMAGE = 'sha256:3284777abb1d6e4d80fa8a96f07d75428cd4282ea31bef761a5c02f3a680b791'
& backend/node_modules/.bin/tsx --tsconfig backend/tsconfig.json backend/scripts/verify-personal-recognition.ts
```

The runner uses its own free ports, unique workspace and runtime root. It configures credentials/providers/defaults through official native RPC and waits for `session/modelCatalog.default` readback before inference. It compares returned execution metadata to twice-read container receipts and official persisted session history. Missing, revoked and invalid-actor cases must not consume another owner, administrator or secondary credential. The two successful JSON responses remain semantically empty, with distinct raw answer hashes proving their separate sources.

`report.json` starts with `completed:false` and `externalProviderConfirmed:false`; completion is set only after every check and owned-resource cleanup succeeds. Failure preserves a sanitized failure report. Cleanup addresses only the unique workspace rows and label-verified, unattached volumes/networks; the production pool removes its own containers. Ports 3103/3104 and shared Supabase resources are never modified.
