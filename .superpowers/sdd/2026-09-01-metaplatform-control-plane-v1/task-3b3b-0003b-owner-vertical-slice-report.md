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
71 passed, 0 errors, 0 skips
```

The stage path writes and replays a real storage-job row and the worker claim
uses version/lease CAS. `88d9f22` deliberately removed JSON-driven storage
completion: `runtime_complete_artifact_storage_job` now fails closed with
`STORAGE_PROVIDER_NOT_WIRED`, and the test verifies that the claimed row stays
claimed rather than becoming a fake VERIFIED result.

## Rollback evidence and open blockers

`e421416` adds the rollback RED for missing signed maintenance quiescence, and
`93cf623` adds the externally verified canonical-attestation fence, column-aware
ACL digest, and restricted migration assertion path.
storage inventory and release-manifest proof. The migration now fails closed
before destructive teardown until a deployment-owned attestation is verified;
the bounded verifier/projection path is now wired for disposable evidence.
Current disposable rollback results are:

```text
6 passed, 0 skipped
```

The empty no-attestation case and forged GUC/environment attempts pass their
refusal assertions. The verifier-backed empty down/replay path now passes with
the deployment login revoked before teardown; no GUC, environment variable,
empty catalog, or direct JSON row is accepted as a signed fence. The disposable
verifier binds the canonical payload, current head, retained ACL digest
(including column-level INSERT ACL), expiry and nonce through an immutable
projection; mismatched payload digests are rejected and the fence-owner
assertion is exercised through the restricted deployment session.
Production Cosign/SLSA trust-root wiring, real SeaweedFS/backup inventory and
the remaining producer/effect/Receipt boundaries remain open; the disposable
signer is not production or GA evidence.

### Provider compatibility follow-up (2026-09-08)

The exact SeaweedFS 4.45 index candidate is now pinned by the repository probe
runner and passed all eight real loopback compatibility cases, including the
previously failing named-generation conditional GET and deleted-generation
conditional HEAD. This removes the provider semantic blocker only; it does not
wire the authenticated Artifact owner, storage-job fence, seal/lifecycle,
backup inventory or production object-storage Gate.

SeaweedFS upload/read-back/ETag and recovery, seal→binding→lifecycle event/state,
Run/Lease/host/dual-subject authorization, independent policy producer and
Evidence/Approval issuance, CP database effect/Receipt, populated fact refusal,
two-topology E2E and GA evidence remain unimplemented or
`NOT_EXERCISED`. Independent review of `e96afaf` found no critical,
implementation or documentation issue in the earlier fail-closed boundary
(`C=0/I=0/M=0` for that commit). The new verifier/projection evidence remains
bounded disposable work; production trust-root, provider and effect/Receipt
boundaries are still open, so the slice remains Not accepted.

### Runtime context recheck (2026-09-09)

The current owner entrypoints still cannot be wired safely from the available
Runtime contract. `runtime_request_artifact_storage_job(operation, locator,
idempotency_key)` does not carry the trusted `tenant_id`, `run_id`, `lease_id`,
`lease_epoch`, dual subjects, authenticated-context digest or command digest
required by `artifact_content_storage_jobs`. Likewise,
`runtime_complete_artifact_storage_job(job_id, worker_epoch, observation)`
accepts an observation that cannot establish identity, lease authority or a
provider success fact. The existing `RuntimeAuthenticationAssertion` covers
tenant/subjects/correlation/watermarks but not Run, Lease or HostSession;
`runtime_context_authorized()` remains a GUC/enabled-human predicate, not a
signed owner context. The existing positive stage→claim fixture uses random
Run/Lease/subject UUIDs and therefore is not trusted-context evidence.

No production code or RED fixture was added for this recheck. The minimum next
slice is a registered Runtime-issued, transport-bound context contract that the
owner revalidates against current Run/Lease/HostSession and both subjects,
followed by real SeaweedFS generation/ETag read-back and CAS completion tests.
Until that contract and its authority seed exist, request/claim/complete must
remain fail-closed and Sprint 1.3 remains blocked.
