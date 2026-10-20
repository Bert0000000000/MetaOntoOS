# Task 2 review — spec and quality

Reviewed BASE `d731ec4b744a849a077390f8620093f4bfe6c3d2` → HEAD `0bdc033a3c818d7085cf7420c3f518c72fd98ef6` in the attached acceptance-loop-fixes worktree. HEAD matched; `git status --short` was empty before this ignored evidence file. Read the supplied diff once, Task 2 brief/report, A2 design and global constraints. Inspected unchanged producer boundaries only to answer the concrete question of what an empty local preview proves. No source edits, commits, service/database changes, subagents or covered-suite reruns.

## Verdict

**Spec: changes required. Quality: changes required.** Exact bounded preview admission and authorization preservation are satisfactory. One important completeness defect still permits a false zero, contrary to A2's unknown-versus-empty requirement.

## Strengths

- Exact preview path/method admission, raw-path alias rejection, strict allowlisted JSON fields, bounded request bytes and pagination prevent arbitrary proxy expansion and identity injection.
- New preview requests use the existing trusted backend transport and server-generated account-match header. Live grant and original capability checks surround body reading, forwarding and response buffering; the added HTTP tests cover suspend/revoke races.
- Task 1 account/runtime diagnostic distinctions remain intact. Object reads preserve only registered safe failure categories and suppress upstream failure message text.
- File counts use original-scope pagination or explicit safe nonnegative metadata; sampled row lengths, headers, omitted files/sheets and overflow no longer produce fabricated totals.

## Important finding

### [P2] File-less local preview does not prove that a bound object's total is zero

- **Changed code:** `integrations/dsh-workbench/src/metaontoos-chart-host.mjs:20-24`, especially the `files.length || data.status === 'empty'` branch at line 24; the existing `objectBindings` evidence is available at lines 101-106 but is not used to establish coverage.
- **Trigger and evidence:** An object has a registered non-file source containing persisted records, or a file binding whose dataset is not yet represented by an adoption receipt. The tool always requests `mode:'local'`. `backend/src/ontology/repository.ts:85,101` sends that through `readLocalSources` → `previewStoredData`; `local-sources.ts:50-54` derives files from adoption receipts. With no recognized files, `file-store.ts:100,121` returns `status:'empty', sources:[], localData:{storage:{status:'available',...}, omittedFiles:0, files:[]}`. That is evidence of no previewed files, not a complete empty read of the object's bindings. The changed summary returns `totalRows:0` for this shape. The new test at `metaontoos-chart-host.test.mjs:83` explicitly blesses this insufficient evidence.
- **Why it matters:** The Agent can still tell a user that a bound object has zero rows while its non-file source has records, or while its bound dataset was not covered. This is the exact false-empty failure A2 is intended to prevent. Resolving those datasets is Task 3; avoiding a fabricated zero is achievable within Task 2.
- **Fix:** Pass expected binding/source coverage into the summary, and require affirmative complete evidence for every relevant binding before returning an object total. Return `null` when local preview has no files but there are unresolved/other bindings (and when there is no affirmative read evidence). Retain `0` for a genuinely read, complete persisted sheet with zero rows. An `available` source status alone also does not establish that source's full count; do not sum file counts while ignoring such a source.
- **Focused regression:** Use an actual tool HTTP fixture with a model containing a registered source binding and records, followed by the real file-less local preview shape above; expect `null`. Add the same case for an unresolved file binding, and retain the already-covered true-empty persisted-sheet case. This does not require implementing Task 3's reader.

## Verification and limitations

- The supplied final evidence reports 92 passing tests across broker, chart host, recognition proxy and recognition security, plus `git diff --check`. These covered suites were not rerun, per review instructions.
- A narrow unanswered completeness probe evaluated the actual `instanceSummary` function from HEAD without editing source. An available registered source with rows but no count metadata plus a five-row file returned `totalRows:5`, confirming that source status alone does not ensure coverage. The file-less false-zero path follows directly from the inspected real producer and the explicit new test above.
- **Cannot verify:** Actual NestJS/PostgreSQL execution of broker → backend → database and cloud/browser acceptance; the implementation report correctly limits its evidence to loopback HTTP fixtures. No production/deployment acceptance is claimed.
- **Cannot verify independently:** The reported historical RED/GREEN runs were not repeated; their report and test changes were reviewed.

No critical issues or additional actionable quality findings were identified in this review.
