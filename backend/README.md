# Local ontology API

Run from this directory with Node 26 (the current host runtime):

```powershell
npm ci
npm run configure:local
npm run migrate:local
npm run typecheck
npm test
npm run test:db
npm start
```

The server listens only on `127.0.0.1:3104`. Domain routes require the private server bearer and bind it to the configured `local-ontology` workspace and `local-operator`. `GET /health` returns readiness without credentials. The browser calls the protected host proxy, never this API directly with secrets.

The scripts verify the exact existing `supabase_db_metaontoos` container, project/workdir labels and loopback PostgreSQL port 56422. They only add `metaontoos_ontology` and its application role. Initialization inserts an empty schema2 model; it never loads example objects automatically. Import is allowed once at revision0 when the model and draft box are truly empty. Published semantic/release history remains immutable through normal model saves.

Ignored `backend/.local/runtime-config.json` contains `databaseUrl`, `apiToken`, `port`, `workspaceId`, and `operatorId`. `migration-admin.json` is needed only by local initialization and database acceptance tests; it is also ignored and access restricted. Do not copy either file into frontend bundles, Git, or user-visible logs.

`npm test` runs domain tests plus actual Nest/Fastify HTTP injection against disposable PostgreSQL workspaces. `npm run test:db` checks real readback, concurrent CAS, completion rollback/idempotence, mirror consistency, fixed semantic pins, immutable history permissions, and workspace/operator RLS. Tests clean only generated workspace IDs and compare pre/post existing-row counts. Run these before concurrent acceptance mutations so preservation assertions remain meaningful.

This is an explicitly configured local development operator. Workspace RLS uses transaction-local `metaontoos.workspace_id` and `metaontoos.operator_id`; these values are chosen by the trusted service, not request headers. This does not claim enterprise authentication or tenant administration. The host owns official authentication, Origin checks and local operator authorization.

GitHub CI uses a fresh `postgres:17` service mapped to loopback56422 and `scripts/configure-ci.mjs`; it rejects an existing ontology schema and writes only ignored ephemeral private configuration. It verifies the same domain path without Supabase Auth/Storage schemas. Local acceptance still uses the verified Supabase target and checks those real service inventories. Workflow configuration is not evidence that hosted CI has run.
