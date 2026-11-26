# Round6 C1/C2/C3/C4/C10/F6 PostgreSQL retest — Phase B

- Instance: web `http://127.0.0.1:3103`, api `http://127.0.0.1:3104`; runtime revision `56bfd8f1` (lead restart for the temporary PG allowlist; instances were not restarted by this probe).
- Run finished: `2026-11-26T02:47:27.115Z` (stamp `1795661213750`).
- Isolated target: `127.0.0.1:56422/metaontoos_acceptance_c` (schema `round6_c`, table `round6_c.orders`, 3 seed rows). No product table/row was written.
- Approved targets at runtime: `[{"host":"127.0.0.1","port":56422}]`.
- Evidence: `result-b.json` in this directory; script `../../tools/round6-data-c-retest-b.mjs`.

## Identifiers

- Source: `2171c8d6-63f0-4a9d-884d-ac353792ed79` (`round6-b-source-1795661213750`, now `disabled`).
- Credential: `899992c2-beca-47ce-be0a-3c5776155bcd` (the credential was created with the real DB password only for the run, then revoked/deleted).
- Dataset: `3e71ebd268e416d419d2896b4e5e4f00ef27e38739ef90e3ccc273646aef0f4f`.
- Successful sync run: `5fbd5026-7e9b-442b-b562-7761771e1f44`.
- Failed sync run (renamed source table): `b2b8a4e4-217b-4146-bf8c-a10465f4a9f6`.
- Cancelled run: `e0171667-c627-4b28-a3e5-67527ec733e7`.
- Value-change run: `e6f73fd5-0ac4-44e7-823d-1854933f1b89`; recovery sync run: `2433ffb1-1cd4-4c82-ad19-fa736a0b25ef`.
- Mapping runs: initial `066fe606-5259-443c-8ade-ce6ed05dd802` (committed), stale/conflicting `232f4c76-8c68-44b3-ad97-8025903f5416` (conflict), recovery `c3638013-af4c-4166-b588-9dbcaa158a10` (committed).

## Verdicts

| Item | Verdict | Notes |
| --- | --- | --- |
| C1 | PASS | register 200, check/discover 200 (`orders`), masking audited, disable 200, post-disable 409; error classes 403/422/409 readable |
| C2 | PASS | dataset+mapping saved; two ready versions at same graph revision; stale apply `REVISION_CONFLICT`; unknown column/property/conversion 422; recovery committed |
| C3 | PASS | success, constructed failure, cancel and idempotent replay all observed; failure/cancel never replaced the last good version |
| C4 | PASS | run view exposes batchId, rowCount, pageCount, durationMs, error, sourceSnapshot, complete; evidence adds dataset snapshot + checkpoint |
| C10 | PASS | raw values, source/run/row/inputDigest/mappingRunId/planDigest retained; value-change rerun kept old run readable; conflict not overwritten |
| F6 | PASS | sync failure, credential denial, mapping revision conflict visible; failed-run rows 409; previous version readable; recovery succeeded; cleanup complete |

## C1 — source register / check / disable / masking

- `POST /integration/connectors/postgresql/sources` → 200, source `2171c8d6…`, revision 0, status active. Config has `host/port/database/user/schema/tls/auth{kind:'password',credentialRef}` only.
- `POST …/sources/:id/check` → 200, tables `["orders"]`; `discover` → 200, tables `["orders"]`.
- Masking: list item `config.auth` keys = `["kind","credentialRef"]`; `containsPasswordKey=false`; no secret material in payload.
- Error classification observed: missing/invalid credential reference → 403 `DATA_CREDENTIAL_UNAVAILABLE`; target not in allowlist (earlier B attempt with no `addresses`) → 422 `DATA_POSTGRES_TARGET_BLOCKED` (`数据库目标不在获准地址范围。`); check on disabled source → 409 `DATA_INTEGRATION_DISABLED`.
- `PUT …/sources/:id` status disabled → 200 revision 1; final list status `disabled`.

## C2 — technical mapping save / versioning / validation

- Dataset create 200: fields `/id,/code,/name,/amount`, `postgres {schema:round6_c, table:orders, keyColumns:["id"], pageSize:100}`.
- Plan A (code←column-2, name←column-3, cycle←column-4): check → body status `ready`, summary `{totalRows:3, validRows:3, issueCount:0, createCount:3, updateCount:0}`; apply revision 0 → `committed`, receipt `{kind:'materializeObjects', entityId:066fe606…, revision:1}`.
- Plan B (code←column-3, name←column-2): checked while plan A was still ready at the same `graphRevision` (57), then applied after A → 200 `{state:'conflict', code:'REVISION_CONFLICT'}`, run `232f4c76…` status `conflict`, outcome `REVISION_CONFLICT`. Object values remained those of run A (no half write).
- Recovery: re-check plan B with `previousRunId=066fe606…` → `ready`; apply → `committed`, `updateCount:3`, comparison `{resolved:0, remaining:0, unmatched:0, previousRunId:066fe606…}`, run `c3638013…` at graphRevision 58.
- Validation rejections: unknown source column `column-99` → 422 `UNKNOWN_COLUMN`; unknown property `property-round6-not-exists` → 422 `INVALID_MAPPING`; illegal conversion (string→number property) → 422 `INVALID_MAPPING`. All four-digit/HTTP statuses recorded in `result-b.json`.
- Version evidence: mapping run list/detail exposes `status/revision/graphRevision/summary/outcome/comparison/source.inputDigest`; `planDigest` is not a top-level run field — it is persisted on materialized object `source.planDigest` (`16128aa9ac2205084214e1ffe926ef611fff3b9ba972cf84a6a10d7dafa31c69` for the recovered plan B). `planDigest` is deterministic (same plan → same digest in both mapping rounds).

## C3 — success / failure / cancel / idempotency

- Success: `POST /integration/datasets/:id/runs {requestId, revision:0, kind:'sync'}` → run `5fbd5026…`, status `succeeded`, rowCount 3, pageCount 1, durationMs 1192, complete true, attempt 1.
- Idempotent replay: same requestId/revision/kind → 200, same run id (`sameRun=true`), no duplicate run.
- Constructed failure: source table renamed `round6_c.orders` → `round6_c.orders_off`, then sync → run `b2b8a4e4…`, status `failed`, rowCount 0, durationMs 584, complete false, error `CONTRACT_BREAKING_REQUIRES_APPROVAL` (`本次运行未读取数据…`). This is the contract-drift classifier (rename showed as dropped columns/PK), not a network error; Phase A covered the unreachable/approval class (`DATA_POSTGRES_TARGET_NOT_APPROVED`, `DATA_POSTGRES_TARGET_BLOCKED`). Dataset `currentRunId` stayed on the last good run; failed-run rows → 409 `DATA_RUN_UNAVAILABLE` (`所选运行没有可读取的完整结果。`).
- Recovery: rename back; sync → `2433ffb1…` succeeded; previous run rows readable again.
- Cancel: controlled `ACCESS EXCLUSIVE` lock on `round6_c.orders` while sync was `running`; `POST /integration/runs/:id/cancel {revision}` → 200, run `e0171667…` status `cancelled`, `error {code:'DATA_RUN_CANCELLED', message:'运行已取消，未更新可用版本。'}`, durationMs 0, rowCount 0, complete false, `batchId` = requestId. Dataset `currentRunId` unchanged.

## C4 — run record fields

Run view fields (22): `id, datasetId, requestId, revision, kind, status, attempt, batchId, sourceRevision, datasetRevision, credentialVersion, startedAt, finishedAt, pageCount, rowCount, durationMs, sourceSnapshot, complete, error, canResume, contract, datasetName`.

- Batch: `batchId` equals the requestId (`2aa67739-…` success, `e86d15e3-…` failure, `bfac9cea-…` cancel); `attempt` also present.
- Rows/time: `rowCount`, `pageCount`, `durationMs` (1192 / 584 / 0 ms in the three runs).
- Error: `error {code,message}` on failure/cancel; null on success.
- Source snapshot: `sourceSnapshot {sourceId, sourceRevision, datasetRevision, mode:'copy', digest:'5bb598decfd1921c84ab25f2b6b7da8843052764e6225251059fc86cd069ead5', fieldCount:4, columnCount:4}`.
- Evidence endpoint keys: `run,dataset,checkpoint,quality,slo,events,backfillId`; checkpoint has `{index,pageCount,rowCount,partitionKey,incrementalRows,contractResult,driftBlocking}`; dataset snapshot has `{id,name,revision,status,mode,currentRunId,rowCount,updatedAt}`.
- Gap: there is no separate `partial` boolean. Incomplete results are marked by `complete:false` plus empty checkpoint (`index:0/pageCount:0`) and, for failures, `error`; UI/consumer must treat `complete` as the marker. Evidence payload itself does not embed `sourceSnapshot` (the run view does).

## C10 — raw values / provenance / version / batch retention

- Raw rows via `GET /integration/datasets/:id/rows?page=1&pageSize=5` (columns `column-1..4`): `[["1","R6-1001","Alpha","100.00"],["2","R6-1002","Beta","200.00"],["3","R6-1003","Gamma","300.00"]]`; original strings preserved (amount `"100.00"`).
- Per-run read: `rows?runId=5fbd5026…` → 200, 3 rows; batch/run-level retention via `metaontoos_data.integration_run_rows`.
- Value change: SQL update `amount` of row 1 to `999.99` + re-sync → run `e6f73fd5…` succeeded; new version rows show `999.99`; old run `5fbd5026…` rows still returned the previous `100.00` (200) at the time of the probe — no silent overwrite.
- Object provenance (current dataset objects): `source {kind:'http-snapshot', datasetId, sourceId, runId, row, inputDigest:'0e890a4ec96b632d972ffc24a65f95816a9d3e95a678a9c9f095c45a955f0019', mappingRunId, planDigest}`; object revision increments on each applied mapping (2 after recovery).
- Gaps: (1) object value history is not queryable — `GET /objects/:id?revision=<n>` returns 200 with `null` for historical revisions; only the current object carries provenance. (2) After cleanup (source disabled + credential deleted) the rows API returns 409 `DATA_INTEGRATION_DISABLED` even for stored historical runs, so post-deactivation retention is only physically in PG, not readable through the API — retention evidence above was captured while source/credential were active. (3) Cross-dataset value conflict cannot be constructed: objectId is derived from `datasetId`, so the same business key in another dataset creates a distinct object rather than a conflict; `SOURCE_OWNERSHIP_CONFLICT` guards only objects owned by another writer.

## F6 — visible, recoverable, no half-success

1. Sync failure visible: run `b2b8a4e4…` status `failed`, `error.code=CONTRACT_BREAKING_REQUIRES_APPROVAL`, `complete=false`, attempt 1; evidence and run list both expose it.
2. Credential denial visible: creating a source with an unknown `credentialRef` → 403 `DATA_CREDENTIAL_UNAVAILABLE`; no source row created (list count unchanged).
3. Mapping revision conflict visible: stale apply → 200 `{state:'conflict', code:'REVISION_CONFLICT'}` and run status `conflict`; objects unchanged.
4. No half-success: failed run rows 409 `DATA_RUN_UNAVAILABLE`; dataset `currentRunId` remained the last successful run; cancelled run did not replace the version.
5. Recovery: rename table back → sync succeeded (`2433ffb1…`); re-check plan B with `previousRunId` + apply → committed (`c3638013…`); previous run rows readable.
6. Cleanup: credential revoke 200, delete 200; schema `round6_c` and database `metaontoos_acceptance_c` dropped (`schemaDropped=true`, `databaseDropped=true`, verified absent via `psql`); source disabled (200).

## Cleanup / residue

- Removed this round: acceptance DB `metaontoos_acceptance_c`, schema `round6_c`, 3 test rows, credential `899992c2…` (revoked+deleted), source `2171c8d6…` disabled.
- Removed Phase A residue: credential `9a6414d3-e15a-4105-a444-80746610284b` revoked+deleted; shared state now lists no `round6-*` credential.
- Remaining non-product residue: mapping materialized objects `src_*` of type `object-poc-finished-product` for test rows R6-* in model `local-ontology snapshot-5` (including objects from the earlier B2 round, dataset `a8fdb8e60bbf…`). The semantic objects API exposes no delete endpoint; these are test objects, not product data. Existing datasets/sources from C5 (e.g. `d73f0ef9…`, `fb74c705…`) were not modified.
- Post-cleanup rows read attempt (for retention re-check): reactivation blocked 403 `DATA_CREDENTIAL_UNAVAILABLE` (credential intentionally deleted); rows API 409 `DATA_INTEGRATION_DISABLED`; source re-disabled at revision 2. Recorded as a limitation, not a failed acceptance step (evidence captured before cleanup).

## Commands used

```bash
docker exec supabase_db_metaontoos psql -U supabase_admin -d postgres -c "CREATE DATABASE metaontoos_acceptance_c OWNER metaontoos_ontology_app"
node verification/2026-11-26-round1/tools/round6-data-c-retest-b.mjs
docker exec supabase_db_metaontoos psql -U supabase_admin -d postgres -tAc "select datname from pg_database where datname='metaontoos_acceptance_c'"
```

The script itself created/dropped `round6_c` schema and test table, ran all API steps, wrote `result-b.json`, and performed credential/schema/database cleanup.

## Notes / caveats

- Runtime was restarted by the lead to `56bfd8f1` only to enable the temporary `dataNetwork.allowedPostgresTargets` entry; this agent did not restart or reconfigure the instances, and never modified `D:/Hermes/Runtime/MetaOntoOS/development/backend-config.json`.
- Baseline `GET /integration/connectors/postgresql/sources` returned a transient 503 `DATA_BUSY` once; a retry returned 200. The final `result-b.json` is from a clean successful run.
- The earlier B2 run left mapping objects and a dataset (`a8fdb8e6…`) in the ontology; they are test data and were not deleted (no delete API), but no product dataset/source was touched.
