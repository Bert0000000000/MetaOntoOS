# Task 3B.3b bounded 0003b live PostgreSQL RED

Date: 2026-09-07. BASE: `23ae6426c7b7134ca6597242513b30749dac3a80`.
Status: executable prerequisite RED delivered; owner/migration implementation
remains Proposed / BLOCKED. No Feature, Sprint, PI, deployment or Gate promotion.

## Scope and execution

Added `owner_0003b_live_red.py` and `run-0003b-live-red.ps1` in this packet.
Existing static RED and prior reports remain unchanged. Explicit invocation:

```powershell
pwsh -NoProfile -File .superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/run-0003b-live-red.ps1
```

The runner resolves the local PostgreSQL16 image to its immutable image ID,
creates a randomly named task container with loopback dynamic port and tmpfs,
and marks the exact database. The fixture refuses ambient URLs, default port,
wrong names or a missing/mismatched database marker before migrations. It
provisions deployment-owned constrained roles only inside that disposable
database, runs the real existing migration chain through0003a, and would run
0003b if the repository supplied it. It neither creates a migration nor skips
when0003b is absent. Its head assertion fails against the actual database head.

Administrator access is limited to fixture role/marker/migration provisioning
and catalog inspection. The behavioral probe connects as a distinct LOGIN with
only CP app membership, NOINHERIT/NOSUPERUSER/NOBYPASSRLS/NOCREATEROLE, verifies
session_user and direct/transitive memberships, and uses SET LOCAL ROLE. No
trusted owner login, business fact, Evidence, Receipt or storage result is seeded.
The zero-row INSERT requires the real SQL privilege but inserts no authority
row; the entire test transaction is rolled back. Missing helpers assert RED
before invocation; SQLSTATE42883 cannot pass as authorization denial42501.

Read root governance and current docs/contracts, existing migration/runner
patterns, current Git/WIP and Docker inventory before changes. Used the TDD
skill to run the missing-capability tests first, and verification-before-completion
to validate the exact result and staged scope. This is an expressly requested
RED-only package: no implementation was added to force tests GREEN.

## Fresh results

Initial run: **68 failed / 1 passed in2.52s**, exit1, errors0/skips0. Strict Mypy
then identified two typing issues in a catalog-result dictionary; these were
fixed locally without changing the expected contract. The RLS test name was
made precise: catalog policy installation is not a tenant behavioral proof.

Final full run after that fix: **68 failed / 1 passed in1.98s**, exit1,
**69 tests /68 failures /0 errors /0 skips**, confirmed from retained JUnit XML.

| Lane | Result and meaning |
| --- | --- |
| Real baseline migration/canonical SQL and constrained-login setup | 1 passed; valid test prerequisites only. |
| Recorded migration head | 1 failed; database actually ends at0003a. |
| Nine owner tables and installed FORCE RLS/policies | 9 failed at missing table; policy behavior NOT_EXERCISED. |
| Four content table typed-column subsets | 4 failed at missing table. |
| Four selected uniqueness and two composite RESTRICT reference checks | 6 failed at missing table. |
| Deferred lifecycle projection trigger | 1 failed at missing table. |
| Twelve exact privileged helper signatures/owner/safe settings/PUBLIC revocation | 12 failed at missing function. |
| All31 CP app table/column INSERT privilege checks | 31 failed: actual catalog still grants INSERT. |
| Constrained CP app zero-row INSERT | 1 failed: actual INSERT was not privilege-denied. |
| Three app calls to owner-only helpers | 3 failed at missing function; actual EXECUTE denial remains NOT_EXERCISED. |

Thus 36 failures describe absent owner schema/helper/head prerequisites; 32
independently expose existing CP INSERT authority, including one executed SQL
statement. These are not 68 independently exercised owner/security vectors.
The missing-object checks deliberately block deeper assertions until real DDL
exists. Source text, comments, empty migration files or changed test counts
cannot satisfy the catalog/head/privilege assertions.

Ruff: all checks passed. Strict Mypy with `--follow-imports=silent`: no issues
in the one new Python file. No production source changed, so unrelated default
Control/Runtime suites were not rerun or claimed as fresh evidence.

## Retained evidence and resource preservation

Local image ID for both runs:
`sha256:f1c3376c26f2609ab9f29f71f824103fe2fcd8ee0346485cb6122a4f93df6f94`.

Initial task suffix: `3e45f77b523e4033a1ca4ef3c2fa76eb`, loopback53903;
container `1e73e718775abf93fae7d1ce94ad02f53c84ae144983e5031d4c1f8f8fbf4911`.
Final suffix: `88f4b9495e55420eab485775a6636b2f`, loopback54061;
container `5e21ad816bcb3a2e9da7444a3709fa71b8f71894094b37e90f13fb83c59e91ba`.
Both exact container names/labels/IDs were verified before removing those
task-created containers and anonymous volumes. Final label inventory is empty.
No existing service, database, source migration or user WIP was changed.

Each run retains `pytest-output.txt`, `results.xml` and pytest temporary files
under `C:/Users/houuu/AppData/Local/Temp/metaplatform-0003b-live-red-<suffix>/`.
Raw test output was not placed in the repository. Only the two new executable
files and this report belong to the commit. The preexisting baseline JSON
modification and untracked egg-info/uv.lock remain outside its scope.

## Deliberately uncovered boundaries and next work

This is a bounded subset, not the complete0003b acceptance specification.
It does not prove every column/check/FK/role-grant combination, immutable row
mutation, owner-issued positive facts, tenant RLS with real rows, safe worker
CAS/lifecycle transitions, archive validation, SeaweedFS, signature/transport
authentication, pinned provider/runner/issuer output, Approval aggregation or
atomic CP effect/use/Receipt. Populated downgrade refusal and empty signed
maintenance down/replay are not attempted: no owner fact or verified storage
inventory is fabricated, and deleting the disposable container is not rollback
evidence. Structural helper/constraint assertions after missing-object guards
have not been exercised against a future implementation.

Next, extend this same live suite while implementing actual owner adapters and
the single additive0003b: constrained positive seal/read and issuer/link first,
then Approval/effect integration, row/race/replay tests and both rollback lanes.
Keep the same PostgreSQL Artifact metadata / SeaweedFS binary authority and
current Requirement/interface mapping. No empty revision or permissive stub
can close these remaining obligations.
