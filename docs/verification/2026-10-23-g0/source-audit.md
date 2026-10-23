# G0 official-source audit, 2026-10-23

No deployments or source changes were performed. Public response caches are adjacent.

## Version and license

- TypeDB CE 3.14.1, released 2026-10-22 04:58:55Z: https://api.github.com/repos/typedb/typedb/releases/tags/3.14.1 ; https://github.com/typedb/typedb/releases/tag/3.14.1 . Actual LICENSE: https://raw.githubusercontent.com/typedb/typedb/3.14.1/LICENSE = MPL-2.0. Sections 3.1-3.3 require covered-source availability and notices on distribution; Larger Work may use chosen terms while covered software retains MPL obligations. No noncommercial or hosted-service restriction in this LICENSE; trademarks are not granted. This is a factual license summary, not a legal guarantee for a specific distribution design.
- Neo4j CE 2026.10.0 exists as official Git tag: https://api.github.com/repos/neo4j/neo4j/git/ref/tags/2026.10.0 . Actual LICENSE: https://raw.githubusercontent.com/neo4j/neo4j/2026.10.0/LICENSE.txt = GPLv3. Commercial use is not prohibited; conveying binaries/modified covered works triggers GPL source, notices, and applicable copyleft duties. GPL section 0 says mere network interaction without transfer is not conveying. Do not assume a proprietary combined distribution is cleared merely because separate API use works; determine combined-work boundaries before product bundling. GitHub releases/tags/2026.10.0 returned 404, which does not negate the source tag.

## Operations and interface

| Item | TypeDB CE | Neo4j CE |
|---|---|---|
| Access | admin versus standard users; standard users can read/write all databases; no per-tenant row/database role boundary | Limited user administration; full roles and subgraph RBAC are Enterprise |
| Databases | database create/list/export/import available | Exactly one standard database plus system |
| Backup | Network schema+binary export while concurrent transactions continue consistently; disk snapshots; neither incremental | Offline dump/load in CE; online database backup is Enterprise |
| Restore | Import into a new nonexisting database; interrupted import requires handling; verify data/schema readback | Load dump into stopped database; preserve system user data separately |
| Model DDL | schema transaction excludes same-database write/schema transactions; default acquire timeout 10 sec; rollback retains lock; close/commit releases | Model versions usually represented with labels/properties; CE one-DB forces logical partitions or separate servers |
| HTTP | POST /v1/signin, Bearer token, POST /v1/transactions/open, explicit commit/close | POST /db/neo4j/query/v2 Basic Auth; 202 is not successful query proof; inspect body errors |

Sources:
- https://typedb.com/docs/core-concepts/typedb/users/
- https://typedb.com/docs/core-concepts/typedb/transactions/
- https://typedb.com/docs/maintenance-operation/database-export-import/
- https://typedb.com/docs/maintenance-operation/typedb-backups/
- https://typedb.com/docs/reference/typedb-http-api/
- https://typedb.com/docs/home/install/ce/
- https://typedb.com/docs/tools/console/ (3.4.0+ console/server compatibility; 2.x incompatible with 3.x)
- https://neo4j.com/docs/operations-manual/current/database-administration/
- https://neo4j.com/docs/operations-manual/current/backup-restore/
- https://neo4j.com/docs/operations-manual/current/authentication-authorization/
- https://neo4j.com/docs/query-api/current/query/
- https://neo4j.com/docs/query-api/current/endpoints/

## Deployment clues (not executed)

TypeDB image typedb/typedb:3.14.1; persisted data /var/lib/typedb/data; gRPC 1729, HTTP 8000. Use isolated G0 volume and loopback-only host bindings. Initial admin password must be changed; do not expose the internal database as an application authorization boundary. Explicitly choose read/write/schema transaction type. Query API auto or default choices must not silently make every query schema-locked.

Neo4j image neo4j:2026.10.0 per parent-verified Docker tags; HTTP 7474/Bolt 7687. Query API discovery GET / lists query_api/query_api_versions on new versions. Read statement errors even when status is 202; use application stable IDs instead of elementId across transactions.

## G0 acceptance experiments

1. Open write tx A; attempt schema tx B with 1000ms timeout; verify timeout and subsequent writes/schema resume. Reverse: hold schema, prove write/schema blocked while reads operate. Rollback alone must retain lock; close releases it. Repeat timeout cycles to detect starvation/queue leaks.
2. Put v1/v2 schemas and facts in same DB, migrate v2 while serving v1 read/write traffic; record p50/p95/max blocked latency. Repeat separate databases on TypeDB. Separate databases are lock isolation, not security isolation (standard user spans databases). Neo4j CE separate-instance cost must be included when comparing equivalent physical isolation.
3. Export during concurrent writes; restore new DB; count stable fixture IDs, type/relation cardinalities, referential closure, schema hash and golden queries; restart and read again. Restore is not proven by command exit status alone.
4. Upgrade only disposable copies. TypeDB export/import supports incompatible storage versions, but schema syntax compatibility still must be tested. Do not promise binary downgrade rollback: restore into old-version instance and run acceptance. For Neo4j pin the exact supported upgrade path before executing an upgrade; this audit did not establish a precise 2026.10 downgrade guarantee.
5. Verify wrong credentials, no token, standard user attempts database/user admin, and cross-database access. Both CE choices require platform authorization checks above database credentials.
6. TypeDB 3.14.1 regression targets from release notes: long strings (>16 bytes) exact equality, decimal/integer/double comparisons, uniqueness schema migration validation, lock timeout queue recovery, import checkpoint/restart memory. Relations with no roleplayers are rejected on import and are not a valid portable fact representation.

No product ranking is established by this source audit; model expressiveness, enforcement, concurrent migration and recoverability require the same workload and fixtures.
