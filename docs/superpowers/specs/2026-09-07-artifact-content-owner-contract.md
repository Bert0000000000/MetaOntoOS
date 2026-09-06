# Artifact content owner prerequisite contract

Status: Proposed / BLOCKED; docs, schema and RED only. BASE: `7633a53`.
Owner: Runtime/Artifact DRI, coordinated with CP and database release DRIs.
This refines architecture §11 PostgreSQL metadata + SeaweedFS binary authority
and the [producer prerequisite](2026-09-07-control-policy-producer-contract.md).
The independently reviewed content blocker is prerequisite evidence only. No
reader, content store, migration, policy runner, Feature or Gate is delivered.

## Scope and authority

REQ-M03-ARTIFACTENVELOPE-CREATE/READ/UPDATE/RETIRE and
REQ-M03-EVIDENCEBUNDLE-CREATE/READ cover this pulled-forward STORY-1.3-01 dependency
of Control Task3B.3b. IF-REST-M03-LIFECYCLE remains the public selector surface;
IF-REST-M12-LIFECYCLE and IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND consume verified
content through the producer. There is no new REST/MCP/A2A route, CloudEvent,
UI or Host Surface. Those consumers receive references/availability only.
Exactly three existing Interface records carry this content schema/Digest
annotation: IF-REST-M03-LIFECYCLE, IF-REST-M12-LIFECYCLE and
IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND. No interface is added; M01/M04 do not
receive this content-specific annotation. Existing producer annotations remain.
UPDATE means an append-only successor or lifecycle event, never byte replacement.
Planned0003b STORY-1.2-01 owns these additions; source0003 remains artifacts owner.
Source0005 must consume these facts, not create competing content/lifecycle tables.

PostgreSQL owns bindings, permissions, retention, legal hold and withdrawal.
SeaweedFS alone owns stored bytes. No policy document, input, expected output,
schema, archive or base64/encoded copy goes into JSONB, logs or a CP fact store.
The existing artifacts.payload contains only the closed descriptor below.
Supabase Storage is disabled unless its existing architecture admission proves
it is only a SeaweedFS facade. MinIO or a running generic S3 service is not evidence
of this interface. SeaweedFS version/image/config/security and S3 conditional
read/write/delete semantics need pinned acceptance in each target topology.

## Null-preserving content encoding and Digest graph

`policy-content-json-1` is a new explicit content profile: strict UTF-8 RFC8785
JSON, no BOM, duplicate keys, lone surrogates, non-finite numbers, unsafe integers,
implicit datetime/UUID conversion or undefined. Preserve every explicit null,
including object members, arrays, top-level values, schema `const:null`,
`output_document:null` and successful simulation `error_code:null`.
No Unicode normalization or legacy null-omission prepass is applied.
The existing policy content schema validates the decoded document; bytes must
equal its JCS encoding, not merely parse to an equivalent object. Schema bytes
are pinned with the same null-preserving profile. JSON size <= 8 MiB, nesting
<= 64, and decoded archive <= 64 MiB; the deployment may only tighten limits.
Duplicate keys and invalid encodings reject before schema validation. Remote
schema references reject. Schema and runner implementation/version Digests are
deployment/profile pins; schema validation alone is not authorization.

`content_bytes_digest = lowercase hex SHA256(exact stored bytes)` without a
domain prefix; `content_schema_digest = SHA256(exact approved schema bytes)`.
POLICY_BUNDLE primary content remains its JSON manifest; its BUNDLE_ARCHIVE slot
is exact original archive bytes, profile `opaque-bytes-1`, media type
`application/vnd.opa.bundle`. Its schema digest pins an approved archive validation
profile, including allowed paths, no traversal/symlinks and decompression limits.
Manifest `blob_digest` equals archive slot content_bytes_digest; document/schema/
manifest_revision/entrypoint still match the governing profile. Archive canonical
rewriting, SQL JSON serialization and ETag cannot substitute for SHA256.

The acyclic graph is bytes -> descriptor -> legacy Envelope -> content binding.
For new policy content only, ArtifactEnvelope1.0.payload is
`{content_profile:"artifact-content-reference-1", contents:[ContentDescriptor1...]}`.
Each descriptor has exactly `slot,content_kind,encoding_profile,content_bytes_digest,
content_schema_digest,content_length,media_type`; no null or raw content fields.
contents has a closed schema oneOf: one PRIMARY whose kind is a non-bundle policy
JSON kind, or exactly [BUNDLE_ARCHIVE, PRIMARY] in ascending ASCII slot order,
with kinds [POLICY_BUNDLE_ARCHIVE, POLICY_BUNDLE]. A POLICY_BUNDLE requires that
archive; duplicate slots, reverse order, archive with another PRIMARY kind and
archive alone all reject. PRIMARY descriptors never carry POLICY_BUNDLE_ARCHIVE;
BUNDLE_ARCHIVE descriptors carry only that archive kind with opaque-bytes-1.
These machine constraints supplement the unchanged owner/DB guards. The descriptor and kind are
owner verified, never authority because of a caller tag. The legacy Envelope
Digest algorithm and schema remain unchanged; it hashes these nonnull metadata
pins, not policy JSON. Its existing tenant/run/session/work-item metadata stays.
`ArtifactSelector1.0.artifact_digest` identifies that Envelope and its PRIMARY
descriptor; its kind/bytes/schema must all equal that descriptor.

After sealing the Envelope the owner creates `ArtifactContentBinding1.0` for
each descriptor. Its `artifact_digest` is exactly that Envelope Digest, and
`artifact_schema_version="1.0"`; binding.digest uses control-seam-json-1, domain
`artifact-content-binding`, excluding only schema_version and digest. Binding
Digest is not included in the Envelope or content bytes; no self-reference.
Binding fields are closed by [the schema](2026-09-07-artifact-content-binding.schema.json).
They include tenant/artifact/slot, descriptor pins, opaque locator, storage
generation and ETag, created_at, initial retention_until/legal_hold, creation
dual subjects, Run/Lease/epoch, host/session, authenticated_context_digest and
command_digest. Locator is a non-secret random owner identifier, never a URL,
credential or caller-selected path. It is an immutable location hint, not read
authority. Generation identifies the exact immutable object version; ETag is an
opaque additional conditional-read token and is never interpreted as a Digest.

Historical direct-payload Envelope1.0 bytes and Digests are unchanged. They remain
legacy-readable and cannot satisfy the new policy-content reader by fallback.
Any import requires authorized new bytes/descriptor/Envelope/binding and a new
selector; it cannot reconstruct lost nulls, backpatch old JSONB or repoint an old
selector. Legacy equivalence `{value:null}` == `{}` remains a legacy rule; new
content bytes and descriptor-envelope Digests must distinguish these documents.
The D1 -> E1 -> L1 -> publication contract remains unchanged and acyclic.

## Owner operations, authorization and storage failure

Proposed module `mate_tech_orchestrator.runtime.artifact_content` owns
`seal_policy_content`, `read_policy_content`, `read_policy_bundle`,
`transition_content_lifecycle`, `repair_content`, `delete_retained_content`.
Proposed `mate_kernel.artifact.content_contracts` owns ArtifactContentBinding1
and `canonical_policy_content_bytes`. These are absent RED targets, not source.
The existing proposed read_policy_artifact delegates to read_policy_content;
read_policy_bundle(selector,purpose,verified_context) resolves PRIMARY plus its
sole BUNDLE_ARCHIVE via the owner, returning ephemeral verified archive bytes.
Add TEST_BUNDLE_ARCHIVE purpose to the private PolicyReadPurpose mapping. Only
the exact candidate/profile bundle selector permits it. Both reads use the same
audience-bound PolicyActorAssertion and current CP/foundation/Runtime checks.
No attestor raw SQL, general download, caller locator or signed URL is accepted.

Creation authenticates deployment service AND tenant/human/employee/Run/current
Lease/epoch/host/session, idempotency and policy-required Approval. It stages bytes
with conditional create into the tenant/classification prefix, reads back exact
generation, bounded length and digest, then rechecks current authority before
atomically inserting Envelope, bindings, initial state/event and audit/outbox.
The owner rejects reserved descriptor variants through ordinary put_artifact;
additive guards require the content owner path for those variants. The content
owner receives column-scoped artifacts INSERT but existing immutable/projection
guards remain; no app/table tag can impersonate content issuance.
No distributed transaction is claimed: an interrupted upload is an inaccessible
orphan tracked by an owner job; no binding is readable before successful seal.
Retry uses the same verified command, bytes and generation; changed context/pins
with the same key is IDEMPOTENCY_CONFLICT. No replay extends retention or consent.

Reads lock in the parent ADR order: CP/foundation fences, Runtime rows, then
selected Artifact lifecycle rows ordered by artifact_digest/slot. Metadata is
read under the same transaction and checked against selector, binding Digest,
Envelope Digest and descriptor equality. Fetch only the bound exact generation,
validate ETag, length, SHA256, media type, canonical profile/schema and manifest
cross-pins. Buffer completely within limits before exposing bytes. Reauthorize
both subjects, CP selected profile/current watermarks, Run/Lease, signed expiry
and lifecycle at advancing wall-clock time immediately before protected return.
Hold lifecycle locks through that return authorization point. An already completed
return cannot be recalled; issuer/publication must recheck all input bindings and
current lifecycle versions immediately before issuance/use, so a subsequent
withdrawal never permits fresh Evidence/publication based on an earlier read.

Missing/cross-tenant/withdrawn/expired/purged content returns identical
ARTIFACT_NOT_AVAILABLE without metadata. An authorized selected corrupt object
returns ARTIFACT_PIN_MISMATCH; invalid canonical/schema content returns
CONTENT_SCHEMA_INVALID. Storage outage/partial read/changed generation fails
ARTIFACT_NOT_AVAILABLE. No cache, legacy JSONB, latest version, stale signed URL,
another replica generation or alternate provider fallback may satisfy a read.
Runtime derives UNAVAILABLE/ACTIONS_PAUSED from the owner result, never an
independent availability authority. Reads and evaluations create no Receipt.

## Lifecycle, retention, repair and deletion

Bytes, Envelope and binding never mutate. PostgreSQL append-only lifecycle events
are history; a single owner-maintained lifecycle_state row is their transactional
current projection, not another independently writable authority. Initial SEALED
and subsequent RETAINED remain readable while now < retention_until and current
authorization permits. WITHDRAWN is terminal for reads regardless of retention
or legal hold. RETENTION_EXPIRED is derived immediately from owner clock even if
the expiry job has not run. PURGED is terminal and keeps metadata/tombstones.
Created staging jobs are never readable. A withdrawal/expiry cannot be undone by
repair, replay, policy extension or new bytes at the old key. New approved content
requires a new Envelope/artifact_id/selector.

Lifecycle event.digest uses control-seam-json-1/domain artifact-content-lifecycle
with schema version1.0 supplied by the event contract; digest is excluded and all
other listed event fields, including explicit nullable approval_digest, are
included. Binding initial retention/hold remain immutable historical values;
reads consume current state checked against its latest event, not initial values.
Sealing requires retention_until > current owner time and approved hold policy.

Allowed events are SEALED, RETAINED, RETENTION_EXTENDED, HOLD_PLACED,
HOLD_RELEASED, WITHDRAWN, PURGED. SEALED is first only; RETAINED requires SEALED;
extension requires unexpired SEALED/RETAINED and a later deadline, policy/Approval;
hold operations preserve readability status; WITHDRAWN is monotonic from any
nonpurged state; PURGED requires WITHDRAWN or expired, hold=false and completed
conditional deletion. No event shortens retention or clears withdrawal. All
changes lock state, compare expected_state_version and append exactly one event
plus atomic state/audit/outbox update. Event version must be predecessor+1.
Hold release cannot reset expiry/withdrawal. Events bind actor/service, Run/Lease,
command, prior version, policy and any required Approval; no caller booleans prove
legal hold or authority. Current legal hold blocks physical deletion, not policy
reads after expiry or withdrawal. Failed CAS and mismatched replay reject.

Artifact owner alone requests storage jobs; a dedicated authenticated worker can
execute only a scoped job. Storage read principal has GetObject only; upload
principal has conditional Put/Get, no overwrite/delete; maintenance worker has
conditional Get/repair/Delete only for exact tenant locator/generation from the
owner job. Attestor/apps have no S3 credentials. Deployment validates those
policies and tenant bucket/key separation; SQL grants confer no S3 authority.

Repair restores the same byte digest/length at the same locator AND generation
from a verified SeaweedFS backup, then read-verifies all pins. If the pinned
storage cannot preserve identity/generation/ETag, repair fails closed; a separately
authorized successor Artifact may be created, never retarget the old binding.
Repair changes job status, not binding or readability. Backup/restore reconciles
PostgreSQL bindings/events/tombstones and SeaweedFS pinned versions before service
enablement. Legal hold or renewed authorization is not inferred from a backup.

Orphan cleanup uses a DELETE_ORPHAN job linked by the original stage command and
exact verified storage identity. Under the same owner fence it proves no binding
references that tenant locator/generation, stage is failed/abandoned and no seal
can still commit. It conditionally deletes only that staged version and records
the verified result; an in-flight binding or uncertain identity blocks cleanup.
No table row, history, committed binding or tombstone is removed.

Deletion locks lifecycle and records a fenced DELETE job only after withdrawal
or expiry and no hold. A claimed job prevents HOLD_PLACED until completion/failure
reconciliation (typed conflict, never false success); claim authority/Lease/deadline
is revalidated immediately before conditional DeleteObject. Keep this gate through
external deletion; use job lease/epoch and query exact version after uncertainty.
Mark PURGED only after verified absence of that exact generation. An uncertain
delete stays nonreadable and blocks hold/maintenance until reconciled. Do not
delete bytes shared by another binding; tenant locator/generation is unique to
one binding, no cross-tenant or hidden dedup sharing. Existing audit records
describe the actual result; no successful Receipt is fabricated for intent.

## Exact planned 0003b database ownership

Only future `0003b_control_approval_owner_v1.py`, down_revision0003a, may add this.
No file is created here. No columns change on existing source0003 artifacts;
additive0003b adds a reserved-descriptor INSERT guard and a unique
`(tenant_id,id,digest)` constraint for binding references. All new tables FORCE RLS,
tenant-filter with trusted installed context; PUBLIC/app/attestor DML is denied.
UUID IDs, text lowercase64 SHA256 pins, timestamptz UTC, bigint positive epochs/
versions/lengths (<= safe integer), JSONB metadata only, no raw bytes columns.

| Table | Exact additional columns and constraints |
| --- | --- |
| artifact_content_bindings | All schema fields as identically named typed columns; digest PK scoped by tenant; unique(tenant_id,artifact_digest,slot), unique(tenant_id,blob_locator,storage_generation); FK(tenant_id,artifact_id,artifact_digest)->artifacts(tenant_id,id,digest) RESTRICT; tenant+Run/Lease/host/session and subjects reference their existing owners RESTRICT. No payload column. All columns immutable; UPDATE/DELETE denied including owner. |
| artifact_content_lifecycle_events | tenant_id, event_id UUID, binding_digest, version bigint, previous_version bigint (0 for first), event_type text, retention_until timestamptz, legal_hold boolean, read_state text, occurred_at timestamptz, human_subject_id UUID, employee_subject_id UUID, run_id UUID, lease_id UUID, lease_epoch bigint, authenticated_context_digest text, policy_digest text, approval_digest text nullable, command_digest text, idempotency_key text, digest text; PK(tenant_id,event_id), unique(tenant_id,binding_digest,version), unique(tenant_id,binding_digest,idempotency_key); binding FK RESTRICT; approval FK to existing approval_records when required. Append-only including owner. |
| artifact_content_lifecycle_state | tenant_id, binding_digest, version bigint, event_digest text, read_state text, retention_until timestamptz, legal_hold boolean; PK(tenant_id,binding_digest); binding FK and composite FK(tenant_id,binding_digest,version,event_digest)->events matching unique key, RESTRICT; only owner INSERT/UPDATE, never DELETE. Deferred projection constraint checks exact latest event and fields at commit; events cannot exist without matching state. No independent status writes. |
| artifact_content_storage_jobs | tenant_id, job_id UUID, binding_digest text nullable (unsealed STAGE/DELETE_ORPHAN only), operation text STAGE/REPAIR/DELETE/DELETE_ORPHAN, blob_locator text, storage_generation text nullable (STAGE before upload only), storage_etag text nullable (STAGE before upload only), content_bytes_digest text, content_length bigint, state text PENDING/CLAIMED/VERIFIED/FAILED/INDETERMINATE, version bigint, worker_id text nullable, worker_lease_epoch bigint, expires_at timestamptz, run_id UUID, lease_id UUID, lease_epoch bigint, human_subject_id UUID, employee_subject_id UUID, authenticated_context_digest text, command_digest text, idempotency_key text, created_at timestamptz, updated_at timestamptz; PK(tenant_id,job_id), unique(tenant_id,idempotency_key), binding FK RESTRICT; owner-only INSERT/UPDATE; immutable target/command except one-time stage identity/binding assignment, CAS transitions, no DELETE. VERIFIED staging job must bind the inserted binding in the seal transaction. |

Jobs also support DELETE_ORPHAN with null binding_digest, tied to a failed stage
command and exact verified generation. For STAGE only, generation/ETag may be
null before upload; authenticated read-back fills them exactly once. These and
the seal-time binding assignment are the only mutable target fields; final
identity is thereafter immutable. Neither upload nor VERIFIED claims bypass
the owner read-back and authorization fence.

Each callable operation's command_digest uses control-seam-json-1 with explicit
domain artifact-content-command and schema1.0, over exact operation, tenant,
selector/job target, descriptor pins, expected version, requested lifecycle
metadata and verified actor/Run/Lease context. Exclude only the idempotency key;
no storage result flags enter request authority. Stage retry before generation is
known resolves its existing job; it cannot silently allocate another locator.
Job states allow PENDING -> CLAIMED -> VERIFIED|FAILED|INDETERMINATE; only owner
reconciliation can move INDETERMINATE -> VERIFIED|FAILED. An expired CLAIMED job
becomes INDETERMINATE before another attempt; no blind duplicate deletion/repair.
Initial worker epoch is0, each claim increments it, completion requires exact
epoch/version and unexpired current authority. Physical result uncertainty never
converts into a successful lifecycle event.

events additionally unique(tenant_id,binding_digest,version,digest); state read_state
is SEALED/RETAINED/WITHDRAWN/PURGED. Binding descriptor limits/profile/slot checks
and digest equality are checked by owner and DB metadata guards. Every actor FK
is tenant composite; existing Runtime owner validates their relational agreement,
current Lease/host assignment and both subjects, not merely FK existence.

New role `metaplatform_artifact_content_owner` owns only these tables/functions
and has no login, superuser, createdb, createrole, replication or bypassrls.
It is not granted to any login. Its RLS policies use verified owner-installed
tenant context and explicit authenticated service entry checks, never GUC alone.
It receives artifacts SELECT and INSERT on the exact source0003 common+artifact
columns, no UPDATE/DELETE; Runtime/foundation/CP SELECT and existing restricted
fence-helper EXECUTE exactly as the producer reader; no unrelated table access.
Existing audit/outbox append helpers retain their owners; this owner cannot
change source policies, Runtime state, Evidence, Approval or Receipt directly.

`metaplatform_artifact_content_writer` and `metaplatform_artifact_storage_worker`
are NOLOGIN roles with the same restricted flags and NOINHERIT. Only their pinned
authenticated deployment logins may SET LOCAL ROLE; no app/attestor/transitive
membership. They own no objects and get no direct table SELECT/DML. Existing
`metaplatform_artifact_policy_reader` adds SELECT on bindings, lifecycle_events
and lifecycle_state only (not jobs); retain the producer's frozen base allowlist.
Only content_owner can write these tables; storage workers call narrow helpers.

Exact new SECURITY DEFINER functions, all owned by content_owner:
`runtime_stage_policy_content(jsonb)`, `runtime_seal_policy_content(uuid,jsonb)`,
`runtime_transition_artifact_content(text,bigint,text,jsonb,text)`,
`runtime_get_artifact_content_binding(text,text)`,
`runtime_request_artifact_storage_job(text,text,text)`,
`runtime_claim_artifact_storage_job(uuid,bigint)`,
`runtime_complete_artifact_storage_job(uuid,bigint,jsonb)`,
`runtime_guard_artifact_content()` (trigger),
`runtime_guard_artifact_content_projection()` (deferred trigger).
JSON is closed typed metadata/owner observations, never authentication proof,
bytes, URI, SQL, arbitrary provider output or caller-set successful state.
Every callable helper verifies trusted SESSION_USER/deployment mapping, signed
service context, current dual subjects/Run/Lease/deadline and exact operation.
SQL cannot authenticate a JSON actor envelope: only the authenticated owner
transport enters these helpers with independently revalidated context/fences.

Writer EXECUTE: stage, seal, transition, request-job, get-binding. Reader EXECUTE:
get-binding only plus the existing runtime_lock_policy_artifact_context fence.
Worker EXECUTE: claim-job and complete-job only; returned jobs are exact scoped
metadata, not arbitrary enumeration. No PUBLIC/app/attestor EXECUTE. Trigger
functions have no explicit service EXECUTE. All functions set safe search_path
`pg_catalog,public`, row_security=on, schema-qualified object references and no
dynamic SQL; PUBLIC lacks CREATE in referenced schemas. Complete-job validates
authenticated pinned worker provenance and observed pins; a public JSON success
cannot seal/delete content. New routines call existing fences in the defined
order through content_owner grants, never grant app/worker UPDATE(id) lock rights.
Implementation enumerates the producer's existing 31 CP table allowlist and exact
helper identities; no ALL TABLES/FUNCTIONS or default future-object privileges.

The exact existing artifacts INSERT column list is tenant_id,id,natural_key,
idempotency_operation,idempotency_key,fact_digest,created_at,created_by,updated_at,
updated_by,audit_event_id,outbox_event_id,run_id,business_session_id,work_item_id,
artifact_type,digest,employee_version_digest,ontology_digest,payload,evidence_digests.
No INSERT grant extends to other source0003 tables; SELECT remains the explicit
base reader/fence allowlist above.

For writer/maintenance contexts add `runtime_lock_artifact_content_context(jsonb)`
under existing metaplatform_control_fence_owner (not content_owner), owned by0003b.
EXECUTE only for content_owner, no direct writer/worker/app/attestor grant. It
independently checks the exact original SESSION_USER deployment mapping, selected
operation, current signed dual-subject/Run/Lease context and allowed retention or
policy source, and takes the parent's exact foundation/CP/Runtime locks. It has
the existing fence owner's SELECT/UPDATE(id)-only lock grants and no data writes.
This is an explicit additional fence; it does not broaden the reader-only
runtime_lock_policy_artifact_context service-login allowlist. Reader remains on
that existing fence. Both fences retain safe settings, PUBLIC revocation and
source/Runtime rechecks; maintenance cannot use a policy selector to gain a
general read or mint an Approval.

Bindings/events/state/jobs, new constraints/guards/functions/roles/grants are
0003b owned. Any row, staging object/job, active consumer, storage operation,
reader/writer/worker login membership, dependency or unverified orphan prevents
populated downgrade atomically: head/facts/ACLs/guards remain. Operational rollback
disables consumers, preserves schema/head and all denial guards. Maintenance-only
empty down requires signed quiescence, no jobs/blobs/orphans/dependencies/logins,
verified storage inventory and backup reconciliation; drops only owned additions
in reverse dependency order, never alters legacy Artifact bytes. The producer's
retained all31 CP app INSERT denial ACLs remain in the signed manifest at0003a;
no intermediate release or legacy app authority restoration. Replay checks those
ACLs and reinstalls exact owner grants. No database or storage deletion is part
of this contract task; populated rollback, empty down/replay and both topologies
remain NOT_EXERCISED.

## Required RED and real acceptance

The ignored blocker probe retains its six legacy-boundary cases unchanged.
New contract vectors/checks distinguish null/omitted inputs and expected outputs,
schema const:null, simulation null, duplicate keys, noncanonical bytes, descriptor
or metadata/length/schema/generation mismatch, bundle substitution, tenant
collision, withdrawal/expiry/legal hold, repair and deletion races. Contract
schema checks can be GREEN while the named owner/encoder targets remain RED.
An absent owner is not a demonstrated live authorization denial.

Implementation must exercise actual SeaweedFS + constrained PostgreSQL owner
logins for successful seal/read/bundle retrieval and every independently varied
pin/context; real null input must reach the runner unaltered. Exercise revocation,
withdrawal, retention expiry and signed deadline across read/issuer/publication;
crash between upload/seal, hold/delete races, restore and wrong-generation repair;
deny direct app SQL/storage access, forged worker outcomes and replay conflict.
Do not replace these positives with mocks, admin SELECT, cache or a different S3
backend. Review and all protected owner/producer/rollback acceptance remain open.
