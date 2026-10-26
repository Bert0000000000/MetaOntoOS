# Isolated official model workspace acceptance

These opt-in helpers exercise the official workbench against real GoTrue, PostgreSQL and Neo4j. They only accept the `ontology-g0` checkout, the existing dedicated test database `metaontoos_personal_ai_146ddc8ebf`, ordinary application role, fresh `g4_model_<10 hex>` identity and loopback ports UI56660/API56661/fixture56662. No migration is performed. Keep every existing preview, container, account and dataset.

Run in PowerShell at the checkout root:

```powershell
node --test tools/ontology-model-acceptance/safety.test.mjs
$env:METAONTOOS_MODEL_ACCEPTANCE='1'
node tools/ontology-model-acceptance/environment.mjs prepare
node tools/ontology-model-acceptance/runtime.mjs build
node tools/ontology-model-acceptance/runtime.mjs start
node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json tools/ontology-model-acceptance/live.mjs setup
node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json tools/ontology-model-acceptance/browser.mjs model
node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json tools/ontology-model-acceptance/live.mjs snapshots
node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json tools/ontology-model-acceptance/browser.mjs mapping
node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json tools/ontology-model-acceptance/boundaries.mjs boundaries
node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json tools/ontology-model-acceptance/browser.mjs version2
node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json tools/ontology-model-acceptance/boundaries.mjs version-history
node tools/ontology-model-acceptance/runtime.mjs restart backend
node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json tools/ontology-model-acceptance/boundaries.mjs durable
node backend/node_modules/tsx/dist/cli.mjs --tsconfig backend/tsconfig.json tools/ontology-model-acceptance/browser.mjs query
node tools/ontology-model-acceptance/preserve.mjs
```

This is a phase sequence, not a resettable seed script. `prepare` uses exclusive creation and preserves the controller prerequisite file; `start` requires no previous owned process receipt and an empty namespace. A failed phase keeps its report and actual persisted state. Inspect its receipt before resuming. Never delete the directory to rerun. Startup/build CLI output contains large metadata; redirect it to the private directory for review.

All credentials, configuration, browser logs, screenshots and raw receipts stay under ignored `.local/ontology-model-acceptance`. The independent artifact is built into `integrations/dsh-workbench/.local/ontology-model-live`. The browser compares the served `/plugins/` bytes to that exact artifact and asserts both `consoleErrors` and `pageErrors` separately. The version2 scenario performs mobile role edits, save/check/publish and history reads through actual controls, including scrolling.

The unknown case forwards one actual frozen save command and replaces only its delivered browser response with an unknown result. The official UI reconciles the same operation ID; independent Graph read counts exactly one model revision. This is a controlled browser transport fault, not a Neo4j commit-response fault.

Only `restart backend` is supported. It rechecks the environment, exact PID/executable/arguments and loopback listener ownership before terminating the owned API. No shared service restarts, schema changes or cleanup paths exist.
