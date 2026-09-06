# Task3B.3b Artifact content owner contract package

Date: 2026-09-07. BASE: `7633a531922bb617f542ff7839eaf6b7fb1d027f`.
Status: Proposed / BLOCKED; contract/schema/RED only. Independent review requested.

The prior blocker review accepted B1/B2 as prerequisites only. This package
selects their concrete contract correction. It does not claim the prior blocker
review has reviewed this correction or that a producer/content owner is delivered.

## Contract selected

- New authoritative spec `docs/superpowers/specs/2026-09-07-artifact-content-owner-contract.md`
  and closed `2026-09-07-artifact-content-binding.schema.json` define PostgreSQL
  bindings/lifecycle/permissions and SeaweedFS exact binary authority.
- `policy-content-json-1` preserves null-valued object fields and schema semantics.
  New legacy Envelope1.0 payloads contain only closed nonnull content descriptors.
  Bytes -> descriptor -> existing Envelope -> immutable binding is acyclic;
  binding is not fed back into Envelope. Legacy direct payloads, normalization,
  sources and persisted Digests are unchanged and cannot satisfy new reads.
- PRIMARY JSON and BUNDLE_ARCHIVE slots bind exact byte digest/length/media/schema,
  storage generation/ETag and opaque non-authoritative locator. Reader/issuer
  recheck current dual subjects, Run/Lease and signed context plus lifecycle.
- Withdrawal/expiry block reads independently of physical retention/legal hold.
  Owner-only lifecycle events/state and scoped stage/repair/delete/orphan jobs
  define races, failure and restore behavior without another authority.
- Planned0003b after0003a owns four tables, exact added constraints/guards/fences,
  functions and restricted roles/grants. Any populated facts/jobs/blobs/dependencies
  refuse downgrade; maintenance-only empty down/replay preserves CP app denial
  ACLs and requires signed storage quiescence. No migration file is added.
- Synchronized architecture §11, parent ADR, producer spec/content schema,
  docs index, Control/Runtime/Artifact/database plans, 10 existing Requirement
  annotations, migration and ownership registry. Correction from round1 review:
  BASE24a405b actually modified5 Interface records because the Digest annotations
  landed on unintended M01/M04 records; the original claim of3 was inaccurate.
  Round1 restores those two Digest fields and annotates the intended M03/M12
  fields. Final content scope is exactly3 existing records: M03, M12 and the
  Control lifecycle command, with no new Interface ID.
  No Requirement IDs, routes, Sprint assignments or Gate/Goal/PI states changed.

## Fresh local evidence

Command (repository root, existing venv; PYTHONPATH includes existing kernel and
orchestrator src):

```powershell
& mate-platform-backend/.venv/Scripts/python.exe -m pytest -q --tb=no .superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/artifact_content_owner_contract_checks.py .superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/artifact_content_owner_red.py .superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/policy_artifact_content_red.py
```

Fresh combined result: **25 failed / 18 passed in0.31s**, exit1, no skips/xfail
or setup errors. Exact compact stdout is retained in
`artifact-content-contract-pytest-output.txt`.

Evidence lanes must remain separate:

| Lane | Result | What it establishes |
| --- | --- | --- |
| New closed schema + real legacy Envelope descriptor compatibility | 17 passed | Fixed byte pins survive the actual old Envelope; null/omitted byte pins lead to distinct descriptor Envelope Digests; closed binding shapes reject structural invalidity. No new encoder, byte store or authorization executes. |
| New source-absence RED | 20 failed | 19 enumerated acceptance vectors are blocked by absent artifact_content owner; new content_contracts encoder module is also absent. This is not 19 live denial tests. Even future module presence cannot automatically pass unwired tests. |
| Unchanged original content blocker probe | 5 failed /1 passed | Direct legacy payload still loses required nulls/const:null and merges null/omitted semantics; nonnull control remains valid. This confirms legacy behavior is unchanged, not a regression introduced here. |

The initial new-files-only run gave20 failed/17 passed in0.38s. The combined run
above adds the unchanged original6-case probe. Ruff format changed only the two
new ignored test files; Ruff check reports All checks passed. No full backend,
provider, PostgreSQL or SeaweedFS suite was run for this documentation change;
previous reported 463/105 counts are not fresh evidence for this package.

`pwsh -NoProfile -File scripts/verify-release-plan.ps1` passed after registry
changes:745 Requirements,43 Interfaces,7 PIs/21 Sprints, no WriteReceipt.
`git diff --check` passes except the preexisting baseline CRLF notice. Tracked
backend diff remains empty; migrations remain0001/0002/0003/0003a.

## Preservation and limits

Read root governance/docs, architecture/producer/ADR/plans, blocker report/review,
actual Envelope and source0003 metadata, registry/Sprint/CI and Git/Docker status.
Memory search yielded unrelated historical DSH notes; no memory supports a claim.
Existing mate/kind/desktop services were inventoried read-only. No service was
started/stopped/restarted, no database/storage data was accessed or changed, and
no disposable resources were created. No secrets or runtime credentials read.

User WIP is excluded: acceptance/repository-baseline.json remains SHA256
`02645AE6CED1EDE6937B5AF01D821BD2E87FD6D17EB3BC0372226036C208C29C`;
both egg-info paths and uv.lock remain untracked. Old blocker reports/reviews and
probes are preserved. No push/deploy/freeze, Goal/PI/Gate promotion or Feature
Done claim. A focused docs/contract commit is requested by the controller; its
identifier is reported after creation, not embedded recursively in this report.

## Fresh independent review request

Review this contract/schema/registry package and ignored tests/report against
BASE7633a53. Check Digest graph and legacy compatibility, raw-bytes/JSONB boundary,
schema null/collision behavior, exact bundle selector/slot resolution, lifecycle
authority and read/issuer races, storage job fencing/repair/delete/hold behavior,
exact planned0003b roles/functions/grants and populated/empty rollback semantics.
Confirm schema GREEN/source-absence RED are not live owner acceptance. Prior
producer I1 acyclic attestation acceptance remains intact. The initial independent
review returned C0/I1/M1 at24a405b; the round1 fix report records the corrections
and requests a fresh independent rereview before any
implementation. Real constrained-owner/SeaweedFS positive and negative/race tests,
producer/issuer and dual-topology recovery/rollback remain NOT_EXERCISED.
