# Artifact content contract fix round1/5

BASE: `24a405bce7f4a3cbf9bf55da9bb4330efeeec4d1`. Date:2026-09-07.
Status: Proposed / BLOCKED; docs/schema/registry and contract probes only.
Addresses the independent `task-3b3b-artifact-content-contract-review.md` I1/M1.
No content owner, encoder, producer, migration or protected capability delivered.

## I1 exact Interface registration

Updated records by complete exact Interface ID, preserving their routes:
IF-REST-M03-LIFECYCLE and IF-REST-M12-LIFECYCLE now contain the content binding
schema and separate bytes/schema/Envelope/metadata Digest annotation. Restored
IF-REST-M01-LIFECYCLE and IF-REST-M04-LIFECYCLE digest_strategy to their prepackage
values. The already-correct IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND annotation
remains intact, as explicitly requested by the review.

The final content-specific annotation set is exactly3 existing Interface IDs:
M03, M12 and the Control lifecycle command. This correction modifies4 records
relative to24a405b (two removals, two additions); no new Interface IDs exist.
The prior report now explicitly corrects its historical5-versus-3 mistake.
Spec, README, ADR and four affected plans state the same final scope. Other
preexisting policy-producer annotations on M01 remain unchanged.

## M1 machine-enforced slot pairing

EnvelopePayload.contents now uses closed oneOf branches:

- Exactly one PRIMARY for a non-bundle policy JSON kind.
- Exactly [BUNDLE_ARCHIVE, PRIMARY] in ascending ASCII slot order, with kinds
  [POLICY_BUNDLE_ARCHIVE, POLICY_BUNDLE], respectively.

Both branches reuse the existing closed ContentDescriptor constraints, including
kind/profile/media/length restrictions. PRIMARY never carries the archive kind;
the archive slot never carries a PRIMARY policy kind. Duplicate slots, reversed
pair, nonbundle+archive, missing bundle archive, archive alone and extra items
reject. Owner/DB pin, authorization, lifecycle and storage guards are unchanged.
This makes existing local invariants machine-checkable, not an owner bypass.

## Fresh verification

Added11 checks:10 descriptor pairing/order/kind vectors and one exact-ID registry
matrix over digest_strategy/compatibility/contract_test/e2e. Before the fix:
**4 failed /24 passed in0.33s**. Failures reproduced wrong Interface IDs,
archive-with-nonbundle, reverse slot order and bundle-without-archive. No setup
errors, mocks, skips or xfail. After the fix: **28 passed in0.24s**.

Final combined command, with existing kernel and orchestrator src on PYTHONPATH:

```powershell
& mate-platform-backend/.venv/Scripts/python.exe -m pytest -q --tb=no .superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/artifact_content_owner_contract_checks.py .superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/artifact_content_owner_red.py
```

Final result: **20 failed /28 passed in0.30s**, exit1.28 are schema/legacy
descriptor/registry checks.20 are the unchanged absent-owner/encoder RED probes;
none demonstrates live storage or authorization denial. Exact compact stdout is
`artifact-content-round1-pytest-output.txt`. The original6-case legacy blocker
probe was not rerun or changed; its earlier result remains historical evidence.
Ruff format/check passes for the changed probe. Release-plan validation passes
without WriteReceipt (745 Requirements,43 Interfaces,7 PIs/21 Sprints).
Diff whitespace checks pass except the preexisting user baseline CRLF notice.
Backend tracked diff is empty; no migration source, service or database action.

User baseline SHA256 remains
`02645AE6CED1EDE6937B5AF01D821BD2E87FD6D17EB3BC0372226036C208C29C`.
Baseline/egg-info/uv.lock WIP is excluded. No push/deploy/freeze, Goal/PI/Gate or
Feature completion. Original review and prior raw output are preserved.

## Fresh rereview request

Review BASE24a405b through this correction commit for I1/M1 only: verify exact
three-ID final scope and4 corrected records, closed sorted descriptor branches,
complete negative vectors, unchanged owner/DB authority and honest evidence
classification. The retained `review-24a405b-artifact-content-round1.diff` is the
committed scope diff generated after commit; it excludes user WIP. This report
requests a fresh independent rereview; no C0/I0/M0 verdict is claimed here.
All real PostgreSQL/SeaweedFS owner/producer/recovery acceptance stays pending.
