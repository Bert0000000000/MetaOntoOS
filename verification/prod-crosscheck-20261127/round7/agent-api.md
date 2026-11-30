# Round 7 鈥?API re-verification (local 3103)

Generated 2026-11-30T00:23:38.913Z by `verify7-api`. HEAD `c33a3314cf26bd60848adeeda570ccd5d51eb03f`; base `http://127.0.0.1:3103`; read-only.

## Summary

| total | pass | fail | blocked | P0 | P1 | P2 | P3 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 37 | 36 | 0 | 1 | 0 | 1 | 0 | 0 |

## #85 conclusion

- **Single-page API path: PASS.** Filtering `object-poc-material@23.1` by type `鏉愭枡` returns `complete:true`, exact `total=29`, `totalPages=3`, `scanned=135`; pages 2/3 keep global row numbers 11鈥?9 and 29 unique ids. A filter on code `2000007250` (source row 133) returns exactly one row.
- **Revision pinning: PASS.** Page 1/2 with `dataRevision=71` return 200 with distinct rows; a stale `dataRevision=1` returns 409 `SEMANTIC_REVISION_CHANGED`.
- **Multi-page path (>1000 rows): BLOCKED, not passed.** The largest local semantic type has 135 rows; `scanFilteredSemanticPage` never runs. Unit tests cover 2500 rows, offset 1991鈥?000 and revision/schema drift (5/5), but they are supplementary, not API proof.
- No ontology definition was modified and no version was published to create data for this proof.

## Checks

| # | id | area | method | path | HTTP | status | expected | observed |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `session.dev-login` | session | GET | `/metaontoos-platform/auth/dev-login` | 303 | PASS | 303 to /workbench with metaontoos_session cookie (HttpOnly, SameSite=Strict, Path=/, 24h) | {"status":303,"location":"http://127.0.0.1:3103/workbench","cookiePresent":true,"cookieFlags":["HttpOnly","SameSite=Strict","Path=/","Max-Age=86400"]} |
| 2 | `session.workbench` | session | GET | `/workbench` | 200 | PASS | 200 text/html workbench shell with CSP frame-ancestors self, X-Frame-Options SAMEORIGIN, Referrer-Policy no-referrer | {"status":200,"contentType":"text/html; charset=utf-8","htmlBytes":49316,"hasRoot":true,"csp":"frame-ancestors 'self'","xFrameOptions":"SAMEORIGIN","r |
| 3 | `negative.anonymous-workbench` | session | GET | `/workbench` | 401 | PASS | 401 JSON error | {"status":401,"body":"{\"code\":\"UNAUTHORIZED\",\"message\":\"鐧诲綍鐘舵€佸凡杩囨湡锛岃閲嶆柊鐧诲綍鍚庣户缁€俓"}"} |
| 4 | `negative.anonymous-deeplink` | deeplink | GET | `/workbench/data/catalog?scope=all` | 303 | PASS | 303 Location /login?reason=session-expired | {"status":303,"location":"/login?reason=session-expired"} |
| 5 | `deeplink.onto` | deeplink | GET | `/workbench/ontology/model?scope=all` | 303 | PASS | 303 to /workbench?panel=metaontoos-center-ONTO&scope=all | {"status":303,"location":"/workbench?panel=metaontoos-center-ONTO&scope=all"} |
| 6 | `deeplink.data` | deeplink | GET | `/workbench/data/catalog?scope=all` | 303 | PASS | 303 to /workbench?panel=metaontoos-center-DATA&scope=all | {"status":303,"location":"/workbench?panel=metaontoos-center-DATA&scope=all"} |
| 7 | `deeplink.ai` | deeplink | GET | `/workbench/ai/knowledge?scope=all` | 303 | PASS | 303 to /workbench?panel=metaontoos-center-AI&area=knowledge&scope=all | {"status":303,"location":"/workbench?panel=metaontoos-center-AI&area=knowledge&scope=all"} |
| 8 | `deeplink.app` | deeplink | GET | `/workbench/application/proposals?scope=all` | 303 | PASS | 303 to /workbench?panel=metaontoos-center-APP&scope=all | {"status":303,"location":"/workbench?panel=metaontoos-center-APP&scope=all"} |
| 9 | `deeplink.shared` | deeplink | GET | `/workbench/shared/policies?scope=all` | 303 | PASS | 303 to /workbench?panel=metaontoos-center-SHARED&scope=all | {"status":303,"location":"/workbench?panel=metaontoos-center-SHARED&scope=all"} |
| 10 | `deeplink.panel-dedupe` | deeplink | GET | `/workbench/ontology/model?panel=bogus&scope=all` | 303 | PASS | 303 panel=metaontoos-center-ONTO, no bogus panel, scope preserved | {"status":303,"location":"/workbench?panel=metaontoos-center-ONTO&scope=all"} |
| 11 | `host.auth-config` | host | GET | `/metaontoos-platform/auth/config` | 200 | PASS | 200 JSON {mode:account,bootstrapRequired:false,bootstrapAuthorized:false,personalRuntime:true} without bootstrapEmail | {"status":200,"body":{"mode":"account","bootstrapRequired":false,"bootstrapAuthorized":false,"personalRuntime":true}} |
| 12 | `host.dsh-runtime-cookie-only` | host | GET | `/metaontoos-platform/dsh-runtime` | 200 | PASS | 200 status=applied with equal publishedVersion and appliedVersion; no account-match header required | {"status":200,"body":{"status":"applied","publishedVersion":44,"appliedVersion":44,"checkedAt":"2026-11-30T00:22:56.957Z","appliedAt":"2026-11-30T00:0 |
| 13 | `host.dsh-version-cookie-only` | host | GET | `/metaontoos-platform/dsh-version` | 200 | PASS | 200 current version from npm registry, status current, no account-match header required | {"status":200,"body":{"current":"0.2.3-alpha.2","packageName":"@deepseek-ai/dsh","registry":"npm","status":"current","checkedAt":"2026-10-17T13:52:16. |
| 14 | `negative.anonymous-dsh-runtime` | host | GET | `/metaontoos-platform/dsh-runtime` | 401 | PASS | 401 JSON error | {"status":401,"body":"{\"code\":\"UNAUTHORIZED\",\"message\":\"鐧诲綍鐘舵€佸凡杩囨湡锛岃閲嶆柊鐧诲綍鍚庣户缁€俓"}"} |
| 15 | `ontology.registration-context` | ontology | GET | `/metaontoos-platform/ontology-api/modeling/registration-context` | 200 | PASS | 200 revision-consistent registration context for local-ontology auto version with matching digest | {"status":200,"modelId":"local-ontology","version":"auto-23","revision":28,"workspaceRevision":28,"digestMatches":true} |
| 16 | `data.catalog` | data | GET | `/metaontoos-platform/semantic-data-api/catalog` | 200 | PASS | 200 engine=neo4j, 8 models, exactly 1 model with workspaceActive=true (local-ontology@snapshot-5), numeric dataRevision (string-encoded by the API) | {"status":200,"engine":"neo4j","models":8,"workspaceActive":1,"active":{"modelId":"local-ontology","version":"snapshot-5","workspaceActive":true},"dat |
| 17 | `objects.query` | ontology | POST | `/metaontoos-platform/ontology-api/objects/query` | 200 | PASS | 200 complete=true totalRows=3 matchingCount=3 rows=3 for partner@1.1 | {"status":200,"objectId":"partner","modelVersion":"1.1","complete":true,"totalRows":3,"matchingCount":3,"rows":3} |
| 18 | `negative.forged-account-match` | ontology | POST | `/metaontoos-platform/ontology-api/objects/query` | 409 | PASS | 409 ACCOUNT_CHANGED | {"status":409,"body":{"code":"ACCOUNT_CHANGED","message":"璐﹀彿宸插垏鎹紝璇烽噸鏂板姞杞戒釜浜哄伐浣滃彴銆?}} |
| 19 | `data.mapping-coverage` | data | GET | `/metaontoos-platform/semantic-data-api/mapping/coverage?assetIds=鈥 | 200 | PASS | 200 items[] with the requested assetId and issue contract fields | {"status":200,"items":1,"assetIdMatches":true,"statusOfItem":"blocked","issueCount":2} |
| 20 | `data.assets` | data | GET | `/metaontoos-platform/data-api/assets` | 200 | PASS | 200 25 items on page 1, pagination total consistent with summary, real asset id present | {"status":200,"items":25,"pagination":{"page":1,"pageSize":25,"total":148,"totalPages":6},"summary":{"datasets":124,"assets":148,"storedRows":14824}," |
| 21 | `data.services` | data | GET | `/metaontoos-platform/data-api/services` | 200 | PASS | 200 service listing containing both published and retired entries and the semantic material service | {"status":200,"items":14,"published":7,"retired":7,"semanticService":{"id":"f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed","status":"published"}} |
| 22 | `data.governance` | data | GET | `/metaontoos-platform/data-api/governance` | 200 | PASS | 200 kernel model source/revision, coverage object or documented reason, freshness items | {"status":200,"modelSource":"kernel","modelRevision":28,"coverage":null,"coverageReason":"KERNEL_MODEL_READER_PENDING","freshnessItems":5} |
| 23 | `data.operations` | data | GET | `/metaontoos-platform/data-api/operations` | 200 | PASS | 200 20 operations with source/status/label fields | {"status":200,"items":20,"first":{"source":"mapping","kind":"mapping","status":"committed"}} |
| 24 | `data-service.get` | semantic-data-service | GET | `/metaontoos-platform/data-api/services/f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed` | 200 | PASS | 200 published revision 1 semantic source local-ontology object-poc-material@23.1 maxRows=20 with 8 columns | {"status":200,"id":"f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed","statusOfService":"published","revision":1,"source":{"id":"local-ontology","kind":"semantic" |
| 25 | `negative.retired-service` | semantic-data-service | POST | `/metaontoos-platform/data-api/services/7499822b鈥?invoke` | 410 | PASS | 410 SERVICE_RETIRED | {"status":410,"body":{"message":"鏁版嵁鏈嶅姟宸查€€褰癸紝涓嶈兘璋冪敤銆?,"code":"SERVICE_RETIRED"}} |
| 26 | `semantic-service.unfiltered-complete` | semantic-data-service | POST | `/metaontoos-platform/data-api/services/f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed/invoke` | 200 | PASS | 200 succeeded 20 rows; total=135, totalPages=7, complete=true, scanned=135, rows numbered 1..20 | {"status":200,"invocation":{"status":"succeeded","rowCount":20},"pagination":{"page":1,"pageSize":20,"total":135,"totalPages":7,"complete":true,"scann |
| 27 | `semantic-service.page-window` | semantic-data-service | POST | `/metaontoos-platform/data-api/services/f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed/invoke` | 200 | PASS | 200 15 rows numbered 121..135, page 7 of 7, no overlap with page 1 | {"status":200,"rows":15,"firstRow":121,"lastRow":135,"page":7,"overlapWithPage1":0} |
| 28 | `semantic-service.idempotent-replay` | semantic-data-service | POST | `/metaontoos-platform/data-api/services/f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed/invoke` | 200 | PASS | first call replayed=false, second call replayed=true with the same invocation id and row count | {"firstStatus":200,"secondStatus":200,"firstReplayed":false,"secondReplayed":true,"sameInvocation":true,"invocationId":"3932b757-5249-48dd-b4ab-581776 |
| 29 | `#85.filter-exact-total` | semantic-data-service | POST | `/metaontoos-platform/data-api/services/f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed/invoke` | 200 | PASS | 200 complete=true total=29 totalPages=3 scanned=135, 10 rows numbered 1..10, all type=鏉愭枡 | {"status":200,"complete":true,"pagination":{"page":1,"pageSize":10,"total":29,"totalPages":3,"complete":true,"scanned":135},"rows":10,"firstRow":1,"la |
| 30 | `#85.filter-offset-window` | semantic-data-service | POST | `/metaontoos-platform/data-api/services/f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed/invoke` | 200 | PASS | page2 rows 11..20, page3 rows 21..29, 29 unique object ids, no duplicates, all 鏉愭枡 | {"page2":{"status":200,"rows":10,"firstRow":11,"lastRow":20},"page3":{"status":200,"rows":9,"firstRow":21,"lastRow":29},"uniqueIds":29,"totalIds":29} |
| 31 | `#85.filter-late-row` | semantic-data-service | POST | `/metaontoos-platform/data-api/services/f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed/invoke` | 200 | PASS | 200 total=1 complete=true scanned=135; source object sits at global row 133 (past any small prefix) | {"status":200,"total":1,"complete":true,"scanned":135,"rowCode":"2000007250","sourceRow":133} |
| 32 | `#85.revision-pinned` | semantic-data-service | GET | `/metaontoos-platform/semantic-data-api/objects?鈥?dataRevision=鈥 | 409 | PASS | same dataRevision => 200 for page 1/2 with distinct rows; stale dataRevision => 409 SEMANTIC_REVISION_CHANGED | {"pinnedStatuses":[200,200],"dataRevision":"71","firstIdsDiffer":true,"staleStatus":409,"staleCode":"SEMANTIC_REVISION_CHANGED"} |
| 33 | `negative.service-page-out-of-range` | semantic-data-service | POST | `/metaontoos-platform/data-api/services/f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed/invoke` | 422 | PASS | 422 SERVICE_PAGE_OUT_OF_RANGE | {"status":422,"body":{"message":"椤电爜瓒呭嚭褰撳墠鏁版嵁鑼冨洿銆?,"code":"SERVICE_PAGE_OUT_OF_RANGE"}} |
| 34 | `#85.multipage-filter` | semantic-data-service | GET | `backend/src/data/service.ts + live semantic data` | 200 | BLOCKED (P1) | a filtered invocation over a semantic type with >1000 rows returns complete=true, exact total, offset windows and pinned dataRevision while scanning m | {"maxLocalSemanticRows":135,"scanLimit":1000,"multiPageBranchReachable":false,"unitTestPass":5,"unitTestFail":0,"reason":"largest local semantic type  |
| 35 | `#85.scan-unit-test` | semantic-data-service | GET | `backend/tests/semantic-service-scan.test.ts` | 鈥?| PASS | 5 passing cases: match after the first kernel page, offset numbering, empty set, revision drift, schema drift | {"tests":5,"pass":5,"fail":0,"log":"round7/evidence/semantic-service-scan.log"} |
| 36 | `negative.unknown-ontology-route` | routing | GET | `/metaontoos-platform/ontology-api/definitely-not-a-route` | 404 | PASS | 404 {"message":"鏈綋鎺ュ彛涓嶅瓨鍦ㄣ€?} | {"status":404,"body":{"message":"鏈綋鎺ュ彛涓嶅瓨鍦ㄣ€?}} |
| 37 | `negative.unknown-host-route` | routing | GET | `/metaontoos-platform/nope` | 404 | PASS | 404 {"code":"NOT_FOUND","message":"骞冲彴鎺ュ彛璺緞涓嶅瓨鍦ㄣ€?} | {"status":404,"body":{"code":"NOT_FOUND","message":"骞冲彴鎺ュ彛璺緞涓嶅瓨鍦ㄣ€?}} |

## Findings

### R7-API-01 鈥?[P1] blocked: #85 multi-page filtered scan cannot be proven end-to-end locally: the largest semantic type has 135 rows vs a 1000-row scan limit

- **Area:** semantic-data-service
- **Observed:** Filtering object-poc-material@23.1 by type/code returns complete=true, exact totals (29 / 1), correct offset windows and scanned=135. The multi-page branch (scanFilteredSemanticPage) never runs because total <= SEMANTIC_SCAN_LIMIT=1000.
- **Expected:** A filtered service over a semantic type with >=2500 rows returns complete=true, an exact matched total, stable offset windows across pages, and a fixed dataRevision; a mid-scan revision change returns 409 SEMANTIC_REVISION_CHANGED.
- **Impact:** The #85 fix is exercised at API level only for the single-page path. Its multi-page loop, total exactness above 1000 rows, and revision-drift guard are backed by unit tests (5/5) but not by live data in this environment.
- **Blocked by:** No local semantic dataset with more than 1000 rows; creating one requires ontology writes that this read-only round forbids.
- **Recommendation:** In a disposable local workspace or test database, seed a semantic type with >=2500 rows, publish a read-only service over it, then invoke filtered pages 1..3 and assert total/complete/scanned plus a 409 when dataRevision changes mid-scan. Do not seed into the active local-ontology snapshots.
- **Evidence:** `backend/src/data/service.ts:45 (SEMANTIC_SCAN_LIMIT = SERVICE_LIMITS.maxRows)`; `backend/src/data/service.ts:391-425 (scanFilteredSemanticPage)`; `backend/src/data/repository.ts:1244 (single wired caller)`; `backend/tests/semantic-service-scan.test.ts (5 pass / 0 fail)`; `verification/prod-crosscheck-20261127/round7/evidence/semantic-service-scan.log`; `Live max semantic type total = 135 (object-poc-material@23.1); filtered invocation pagination.scanned = 135`
- **Reproduce:**
  - `curl -s -c c.txt http://127.0.0.1:3103/metaontoos-platform/auth/dev-login -o /dev/null`
  - `curl -s -b c.txt -H "Origin: http://127.0.0.1:3103" -H "x-metaontoos-account-match: 0c70afbb-ec57-4b6e-ae1a-ad77a12aec4e" -H "content-type: application/json" -X POST http://127.0.0.1:3103/metaontoos-platform/data-api/services/f20b2cd6-9efb-4d85-9d7a-e249e00cc0ed/invoke -d '{"requestId":"proof-1","page":1,"pageSize":10,"filters":[{"columnId":"property-poc-material-type","op":"eq","value":"鏉愭枡"}]}'`
  - `cd backend && npx tsx --test --test-concurrency=1 tests/semantic-service-scan.test.ts`

## Known limitations (not failures)

- `KL-1` (data.governance): coverage=null with coverageReason=KERNEL_MODEL_READER_PENDING (documented boundary: docs/superpowers/plans/2026-10-30-data-layer-target-iterations.md:1115,1208). Not a round7 regression.
- `KL-2` (data.mapping-coverage): Asset 9cf9aed86f8ddfcf4c817ca1f2ff7bc193b3dca5cd4580ae8a4977cdb96ad5ad.t.5ryU56S66K6-5aSH5Y-w6LSm maps to object-excel-demo-workshop-1015 with status=blocked and issueCount=2 (implementation gap remains outside this API sweep).
- `KL-3` (semantic-data-service): Local corpus is small: object-poc-material@23.1=135 rows, finished-product=15, excel demos=3+3, product=2; all other catalog types are empty.
- `KL-4` (host.dsh-version): dsh-version reports current=0.2.3-alpha.2 and dsh-runtime reports applied=published=44; both consistent for this HEAD.

## Evidence & buckets

- `verification/prod-crosscheck-20261127/round7/agent-api.json` 鈥?machine-readable checks/findings (37 checks).
- `verification/prod-crosscheck-20261127/round7/evidence/semantic-service-scan.log` 鈥?`backend/tests/semantic-service-scan.test.ts` output (5 pass / 0 fail).
- `verification/prod-crosscheck-20261127/round7/agent-api-probe.mjs` 鈥?reproduction probe for every check above.

### P0 / P1 / P2 / P3

- P0: 0 鈥?no product-down, auth bypass, data loss or production impact observed.
- P1: 1 鈥?R7-API-01 (blocked #85 multi-page proof).
- P2: 0 鈥?none.
- P3: 0 鈥?none; governance/mapping boundaries are recorded as known limitations instead.

## Safety boundary

- Production was not contacted; production remains at its 401 gate as reported.
- No `dev:restart`, `dev:stop`, migration, build or ontology publish was executed.
- Data-service invocations only ran read-only published services; consumer quota is 1000/hour for `local-operator`.
- Files written are confined to `verification/prod-crosscheck-20261127/round7/`; no source file was changed and nothing was committed.
