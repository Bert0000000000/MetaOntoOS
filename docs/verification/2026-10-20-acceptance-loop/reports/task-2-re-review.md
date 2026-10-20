# Task 2 re-review — fix round 1

Reviewed BASE `0bdc033a3c818d7085cf7420c3f518c72fd98ef6` → HEAD `60f8f7a7b3da8c0ee0d56d1535d31c50dbaab0df`. HEAD matched; tracked worktree status was clean. Read the brief, original review, round-1 report, supplied two-file diff and changed source/tests. No source edits, commits, subagents, services/database changes or covered-suite reruns.

## Verdict

**Original P2: ADDRESSED. Spec: PASS. Quality: PASS.** No new actionable findings in this scoped fix.

- `metaontoos-chart-host.mjs:22-31,112-118` now uses current raw bindings and registered sources. Every binding must have an available file source/entity and matching local-file dataset (or upload identity), checksum and sheet. Inline, unresolved, disabled, mixed and unrepresented bindings therefore keep the object total unknown. Available preview sources cannot silently contribute no count unless their binding is already covered by complete file evidence.
- `metaontoos-chart-host.mjs:31-36` requires a nonempty file list plus the existing storage/file/sheet/count completeness checks before producing a number. A file-less `status:'empty'` response now returns `null`; an affirmatively matched persisted empty sheet still returns `0`. Explicit dataset mismatch cannot fall back to the same upload identity. Safe integer and original-scope count protections remain intact.
- `metaontoos-chart-host.test.mjs:126-157` adds actual tool/loopback-HTTP regressions for the original inline-record/file-less shape, unresolved file bindings, mixed sources, a missing second file, mismatched identity/checksum/dataset, disabled sources, canonical shared-dataset upload aliases, and genuine empty/populated persisted sheets. The earlier insufficient empty-file expectation is corrected.

The unchanged producer boundary was inspected only to check the newly introduced identity/sheet matching: `backend/src/ontology/file-bindings.ts` emits the expected source/entity/local-file references, and `backend/src/data/file-store.ts:91-122` emits canonical dataset IDs, checksums, sheet tables and original-scope pagination. Uncorrelated historical dataset aliases conservatively remain `null`, as the report states; this does not recreate a fabricated zero or partial total. Broker admission, authorization and public summary keys are unchanged by this round.

## Evidence limits

The supplied report records **100 passing focused tests** and a passing `git diff --check`; these were intentionally not rerun and are not claimed as independently reproduced. No full NestJS/PostgreSQL, browser, cloud or deployment acceptance was performed or claimed. No additional probe was necessary after source/test and producer-contract inspection.
