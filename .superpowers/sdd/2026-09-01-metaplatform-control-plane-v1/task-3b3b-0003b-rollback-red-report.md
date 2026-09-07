# Task 3B.3b 0003b rollback/replay RED

Date: 2026-09-07. This packet is RED evidence only; it does not close 3B.3b
or declare the migration, owner, release, or Gate complete.

## Scope

`owner_0003b_rollback_red.py` runs only against the exact disposable
PostgreSQL database created by `run-0003b-live-red.ps1 -Test rollback`. It
reuses the existing runner's loopback dynamic port, database marker, tmpfs and
exact-container cleanup. It does not use an ambient database, modify
0001/0002/0003/0003a, create a migration, insert a fabricated seam fact, or
pretend that deleting the disposable container is rollback evidence.

The suite asserts four boundaries:

1. The 0003b source and target head must exist; absent source/head is an
   explicit RED (`ROLLBACK_RED_SOURCE_ABSENT` / `ROLLBACK_RED_HEAD_ABSENT`),
   never a skipped or successful empty path.
2. A real active deployment LOGIN mapped to the planned Artifact reader role
   is a populated-consumer condition.  A downgrade must refuse with an
   explicit populated/active/quiescence refusal and leave the Alembic head,
   0003b object presence, and all 31 CP app INSERT ACLs unchanged.
3. An empty disposable maintenance down followed by replay must retain the
   31 CP app INSERT denials and restore the single 0003b head without restoring
   generic app INSERT authority.
4. An empty database without signed quiescence, storage inventory, release
   manifest, or maintenance attestation must still refuse downgrade and leave
   head and ACLs unchanged. The test supplies none of those proofs and does
   not fabricate a signature or GUC.

The populated case does not mint owner data. A future implementation must
exercise the real owner/provider path for committed seam facts in addition to
this active-consumer fence case.

## Execution

```powershell
pwsh -NoProfile -File .superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/run-0003b-live-red.ps1 -Test rollback
```

Latest disposable run: **5 passed, 0 failed, 0 errors, 1 skipped**.

The source/head prerequisite, populated refusal, missing-attestation refusal,
and forged GUC/environment attempts passed against the current migration. The
empty down/replay case is explicitly `NOT_EXERCISED` because no deployment-
owned verifier is wired:

- `alembic downgrade` now refuses before dropping any object unless a future
  deployment-owned verifier is connected. The migration deliberately does not
  accept a GUC, Alembic x-argument, environment variable, empty catalog, or
  direct JSON row as signed maintenance proof.
- Down/replay success remains `NOT_EXERCISED` until that verifier binds current
  database identity, head, storage inventory, backup reconciliation, retained
  ACL digest, expiry and nonce. No rollback success is claimed.

The fail-closed refusal is a migration safety correction, not a successful
rollback. The verifier-backed down/replay path remains outside this test
packet until its deployment authority and signed evidence contract are wired.

Ruff passes for the migration and Python test. The runner leaves only its exact temporary
test output under the system temp directory and removes the task-created
container and anonymous volumes. Existing services, databases, source
migrations and user WIP are not touched.
