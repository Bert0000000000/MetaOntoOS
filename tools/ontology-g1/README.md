# G1 Neo4j semantic kernel acceptance

From the isolated repository root, with backend dependencies installed:

```powershell
$env:METAONTOOS_G1 = '1'
node backend/node_modules/tsx/dist/cli.mjs tools/ontology-g1/verify.mjs
```

The script first verifies the existing dedicated `metaontoos-g0-neo4j-20261023` container, image, loopback port, data volume and resource quotas via G0 `inspectRuntime`. It creates a fresh synthetic namespace, refuses existing data, and leaves the namespace and evidence intact. It does not restart containers or touch platform config, Supabase, ports 3103/3104, or production data. Test credentials stay in memory. A temporary loopback proxy forwards only to this verified engine and closes its own sockets when finished.

Evidence is written to `.superpowers/sdd/2026-10-23-neo4j-semantic-kernel/g1-<namespace>.json`, including source SHA-256 fingerprints, container identity, independent graph readback, assertions and the actual committed-response-loss receipt. The source manifest distinguishes tested working-tree content from the parent Git revision; after commit, compare hashes before attributing evidence to that commit.

This batch provides first-class model/type/property/role definitions, immutable publication and revisions, stable instance identity, role participation pinned to object revisions, workspaces serialized by a database write lock, current authorization checks, property projection, idempotent operation markers and unknown commit reconciliation. All service instances must share a trusted authorizer with a consistent workspace authorization revision. The server supplies actor identity; the test authorizer is not platform authentication. `readOperation` is restricted to the original principal. The store and raw client are internal server adapters, not user-facing query APIs.

Replacing a relation authorizes both its previous and requested participants inside the transaction and rechecks them before commit. Idempotent replay derives the original removed fields/participants from the receipt's immutable previous revision and applies current permissions; later state cannot shrink that authorization scope. This internal derivation adds no authorization details to public operation records.

Focused verification (from `backend`):

```powershell
node --import tsx --test tests/ontology-kernel-*.test.ts
npm run typecheck
```

G0 tool regressions (from repository root): `node --test tools/ontology-g0/*.test.mjs`.

The adapter follows the [Neo4j Query API explicit transaction protocol](https://neo4j.com/docs/query-api/current/transactions/). HTTP 202 body errors are checked; failed commit transport, gateway responses or missing commit proof remain unknown and are never automatically retried. Workspace locking uses a separate dependent property update before semantic reads, as described in [Neo4j concurrent data access](https://neo4j.com/docs/operations-manual/current/database-internals/concurrent-data-access/).

Remaining gates: real platform identity/authorization integration, general graph/path/aggregate/search queries, production migration, native backup/restore, hard failures, cluster routing, upgrades and throughput. The current Query API adapter is single-instance only. Existing G0 evidence remains unchanged. Full backend regression currently needs private ignored runtime configuration and explicit account-mutation consent; missing prerequisites must be reported rather than copied from production or silently bypassed.
