# Task 3B.3b 0003b owner vertical slice

Date: 2026-09-07. Status: implemented bounded slice; full 3B.3b remains
Proposed / BLOCKED. This report does not claim Feature, Sprint, PI, deployment
or Gate completion.

## Delivered boundary

Commits `7e62d40` and `fa66034` add the single additive
`0003b_control_approval_owner_v1` revision after `0003a_control_seam_canonical_v1`.
It adds the owner tables, typed content metadata, FORCE RLS tenant policies,
composite references/uniqueness, owner/writer/reader/worker/fence ACLs, owner
SECURITY DEFINER boundaries and the 31 Control Plane app INSERT denials. No
existing `0001`–`0003a` source was edited.

The disposable runner provisions only its exact task roles/database and uses
the pinned local PostgreSQL 16 image on a loopback dynamic port. The owner
catalog suite plus the bounded stage→claim slice ran as:

```text
70 passed, 0 errors, 0 skips
```

The stage path writes and replays a real storage-job row and the worker claim
uses version/lease CAS. `88d9f22` deliberately removed JSON-driven storage
completion: `runtime_complete_artifact_storage_job` now fails closed with
`STORAGE_PROVIDER_NOT_WIRED`, and the test verifies that the claimed row stays
claimed rather than becoming a fake VERIFIED result.

## Rollback evidence and open blockers

`e421416` adds the rollback RED for missing signed maintenance quiescence,
storage inventory and release-manifest proof. The migration now fails closed
before destructive teardown until a deployment-owned verifier is wired.
Current disposable rollback results are:

```text
5 passed, 1 skipped
```

The empty no-attestation case and forged GUC/environment attempts pass their
refusal assertions. The down/replay success case is explicitly skipped as
`NOT_EXERCISED`; no GUC, environment variable, empty catalog, or direct JSON
row is accepted as a signed fence.
The deployment-owned verifier and its binding to storage inventory, backup
reconciliation, retained ACL digest, current head, expiry and nonce remain a
real blocker.

SeaweedFS upload/read-back/ETag and recovery, seal→binding→lifecycle event/state,
Run/Lease/host/dual-subject authorization, independent policy producer and
Evidence/Approval issuance, CP database effect/Receipt, populated fact refusal,
signed empty rollback, two-topology E2E and GA evidence remain unimplemented or
`NOT_EXERCISED`. Independent review of `e96afaf` found no critical,
implementation or documentation issue in the new fail-closed boundary
(`C=0/I=0/M=0` for the commit); the overall slice remains Not accepted with
one integration blocker until the deployment verifier and provider boundaries
are closed.
