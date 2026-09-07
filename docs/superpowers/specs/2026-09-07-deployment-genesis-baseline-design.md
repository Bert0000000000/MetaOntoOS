# Deployment genesis baseline design

Status: Proposed; implementation and security review pending. No production
trust root, approval, baseline installation or successful bootstrap is asserted.

## Requirement and decision boundary

This fills the initial-trust gap named in the accepted
[current-authority ADR](../../adr/2026-09-05-control-plane-current-authority-contract.md)
and the [policy producer contract](2026-09-07-control-policy-producer-contract.md).
It supports STORY-1.2-01 and the existing M12 identity, relationship, permission
and policy Requirements; installation belongs to the deployment/foundation
owner, with CP owners retaining their existing object authority.

The current order Runtime positive test cannot initialize its authorization
graph: its legacy fixture inserts relationship tuples as the CP app role, whose
write grants were revoked by 0003b. Regranting app INSERT or treating a test seed
as a signed baseline would violate the current design.

Three approaches were considered: public first-user registration (cannot prove
deployment authority), using the ordinary policy-publication flow (circular when
no governing policy exists), and a deployment-owned single-use signed genesis
installation. The third follows the accepted ADR. It is not a general import,
policy override, operator SQL console or substitute for ordinary publication.

## Product workflow and immutable inputs

A deployment administrator prepares an offline manifest for one installation,
has it signed outside the application, and runs a least-privilege deployment
job. The job validates the complete input and prints a sanitized validation
report before requesting installation. A successful installation permanently
closes genesis for that installation. Subsequent policy changes use ordinary
CP/Artifact/Approval owners. A timeout is reconciled by the manifest Digest;
the operator does not retry with new identities or a different baseline.

Proposed `GenesisManifest1.0` is a closed object with: schema_version, manifest_id,
installation_id, environment_id, topology (CLOUD or CONNECTED_PRIVATE),
tenant_id, candidate_git_digest, migration_chain_digest, image_manifest_digest,
issued_at, not_before, expires_at, nonce, trust_policy_digest, foundation_facts,
control_facts, content_references, dependency_digest and digest. UUIDs are
nonzero lowercase strings; Digests are lowercase SHA256; timestamps are UTC.
No private key, credential, bearer token, SQL text or arbitrary executable is
allowed. Canonical bytes use the existing control-seam-json-1 profile with
domain `deployment-genesis-manifest` and schema version `1.0`; digest is excluded
from its own preimage. The signature envelope binds those exact bytes and has
only manifest_digest, key_id and signature (base64 Ed25519).

An out-of-band deployment trust policy pins allowed public keys, installation,
environment, topology, tenant, manifest Digest and a bounded validity interval.
It is mounted read-only by the deployment system and is not accepted from the
manifest, a request, database GUC, environment string or model output. The
verifier rereads current revocation/configuration before final installation.
Signature validity is necessary but does not grant generic database authority.
Test keys and trust policies are explicitly disposable fixtures.

## Closed object scope and dependency closure

Foundation facts identify only the initial tenant and already-verified human
identities. Identity verification uses the configured human identity authority;
the manifest cannot create passwords or bypass subject/tenant verification.
CP facts use the existing typed payload contracts, IDs, versions, lifecycle
states, references and canonical object Digests. An explicit owner-maintained
allowlist is required before implementation; it must not be inferred from all
tables present in the database or all current `RESOURCE_MAPPINGS` entries.

The complete reference graph must validate before any write. Every reference
must resolve inside this manifest or to an exact pre-existing foundation fact
named by the pinned installation state. Conflicting facts, duplicate natural
keys, cross-tenant edges, cycles and implicit defaults are rejected. Baseline
policies are deployment-authorized initial facts, not self-approved successor
policies. All later versions require the previous effective governing policy.

Content references must identify genuine immutable Artifact content with exact
bytes, Schema, storage-generation and owner provenance. A valid signature on the
manifest does not manufacture a SEALED Artifact, policy-test Evidence, Approval,
Decision or ExecutionReceipt. The circular prerequisite between initial policy
content and a content owner's normal Run/Lease/Approval requirements must be
resolved explicitly in an ADR and closed machine contracts before an installer
may accept content-dependent PolicyVersion2.0. No nullable Run/Lease fields or
admin escape path is authorized by this proposal.

Independent review also identifies the first employee, assignment, HostSession,
Run and Lease as unresolved prerequisites. The foundation human facts above do
not create that runtime context. The ADR must define their governed creation
order together with initial content and policy authority; pre-existing bytes or
additional content Schemas alone cannot close this cycle.

## Installation, retry and recovery invariants

The deployment entrypoint accepts manifest bytes and signature only. It derives
database roles and target connection from deployment configuration. Public CP,
MCP, host and order roles cannot execute it. It never changes Schema; migrations
remain signed Alembic jobs. Installation must use owner-specific narrow writes,
not a general superuser connection or new app DML grants.

Before writing, lock one installation identity and require pristine genesis
state plus the exact expected migration and target pins. In one database
transaction validate current trust, all facts and dependency closure, install
through the responsible owners, append audit/outbox references and an immutable
installation record, and close genesis. There is one winner under concurrent
attempts. Same manifest Digest retries return the recorded installation result;
different Digest or target facts reject. A replay is not reauthorization and
cannot renew validity, add grants or repeat external calls.

The installation result is a deployment audit record, not a fabricated Runtime
ExecutionReceipt. Uncertain commit requires reading that record through the
deployment owner. An external write must not be hidden in the database
transaction: the initial installer performs no external identity creation or
storage upload. Their verified prerequisites must already exist.

Failure before commit leaves no partial authority. After commit, rollback does
not delete facts, reset watermarks, reopen genesis or remove audit history.
Use normal governed revocation/successor operations; disaster recovery restores
the installation record, facts and trust-policy linkage together and verifies
closure before enabling consumers. Cloud and connected-private installations
have separate pins, records and evidence.

## Implementation gate and acceptance

This proposal is deliberately not an executable bootstrap API. Before RED-to-
implementation, its ADR must resolve the initial policy-content prerequisite,
name the exact owner-operation allowlist, define the installation-record owner
and migration revision without rewriting deployed history, and register the
closed manifest/trust-policy/record Schemas and internal interface consumers.
These are identified design gaps, not permission to choose a bypass in code.

Acceptance must prove valid signed genesis and order prepare/replay on the
current chain; wrong/missing/revoked key; untrusted trust-policy replacement;
tampered bytes; wrong deployment/topology/tenant; expired/not-yet-valid input;
duplicate/concurrent and changed-Digest retries; dependency/cycle rejection;
app-role denial; partial-write rollback; lost-response reconciliation; restored
installation closure; and both deployment topologies. Real key custody and
sign-off remain deployment evidence, never generated agent claims. Until these
dependencies close, the order Runtime readiness RED remains visible.
