# Control policy producer prerequisite contract

Status: Proposed / BLOCKED pending independent contract review and implementation.
Date: 2026-09-07. Inspected source: `6848806`. This is a contract and RED package,
not an implemented producer, migration, feature, deployment or Gate.

This specification refines the [approval owner ADR](../../adr/2026-09-06-control-approval-owner-seam.md)
and the [current-authority ADR](../../adr/2026-09-05-control-plane-current-authority-contract.md).
The ADR remains authority for Approval2.0, lock order, finalization-time expiry,
canonical profiles and same-transaction effect/use/Receipt. This document defines
the previously absent reader, governed test selection and producer inputs. No
ordinary Artifact, authorization allow or caller assertion becomes Evidence.

## Requirement and ownership

| Requirement / existing interface | Provider / consumer / lifecycle |
| --- | --- |
| REQ-M03-ARTIFACTENVELOPE-READ; IF-REST-M03-LIFECYCLE | Runtime/Artifact owner reads exact authorized immutable content; independent policy producer consumes it. Internal owner interface, no new public route. |
| REQ-M12-POLICYDEFINITION-VERSION-CREATE/READ/UPDATE/RETIRE; IF-REST-M12-LIFECYCLE | CP policy source owner drafts, publishes, replaces and retires a version and its test profile; provider and issuer consume exact references. |
| REQ-M03-EVIDENCEBUNDLE-CREATE/READ; IF-REST-M03-LIFECYCLE | Runtime/Artifact issuer persists immutable independently evaluated Evidence; CP publication consumes it with current reauthorization. |
| REQ-M03-APPROVALREQUEST-*; REQ-M03-APPROVALRECORD-USAGE-*; IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND | Existing request/vote/Approval owner consumes risk/reviewer results; CP M01/M12/M13 mutations consume owner conclusions. |

Existing Requirement IDs, Sprint assignment and Gate states do not change.
Proposed Python symbols are `domain.payloads.PolicyVersionPayload2`,
`services.authorization.PolicyAttestationSourceSnapshot1` and
`services.authorization.PolicyAuthorityEvaluation1` in mate_control_plane;
`repositories.sql_store.PolicyActorAssertion1` and
`runtime.artifact_reader.read_policy_artifact` in mate_tech_orchestrator.
Version suffixes are explicit; old classes are not renamed. These named symbols
are the source-absence RED targets, not claims that they exist.
M03 work remains STORY-1.3-01; this bounded dependency is pulled forward for CP
Task3B.3b. Planned migration owner remains STORY-1.2-01 jointly coordinated by
Runtime/Artifact, CP and database release DRIs. No new policy authority store,
public REST/MCP/A2A route, event topic, UI or Host Surface is introduced here.
Existing public surfaces pass selectors, never authenticated owner envelopes.

## Version and Digest rules

All records below are closed shapes: required fields cannot be omitted, nullable
fields are explicit null, unknown fields reject, identifiers and bounded integers
follow the ADR. New metadata Digests use `control-seam-json-1` with the named
domain, excluding schema_version and digest exactly as in that ADR. Artifact
content continues to use the existing ArtifactEnvelope Digest domain; raw bytes
use SHA256 separately. A bytes digest, Artifact envelope digest, CP version
digest, schema digest and source snapshot digest are distinct and never aliases.
Arbitrary JSON input/expected/output is stored inside Artifact content; new seam
records reference its verified bytes/envelope digests, not SQL jsonb serialization.

`ArtifactSelector1.0`: `{tenant_id, artifact_digest, artifact_schema_version,
content_kind, content_bytes_digest, content_schema_digest}`. All are required.
The final three fields pin the actual content kind, bytes and validation schema.
There is no caller URI, filesystem path, object-store key, latest alias or SQL.
Policy content kinds are POLICY_DOCUMENT, POLICY_INPUT_SCHEMA, POLICY_BUNDLE,
POLICY_TEST_SET, POLICY_SIMULATION_INPUTS, POLICY_CASE_INPUT, POLICY_CASE_EXPECTED,
POLICY_SIMULATION_RESULT and POLICY_RUN_RESULT. Only non-secret, approved synthetic
or deidentified test data is allowed. Content from another tenant fails even when
its byte digest happens to match. Withdrawn/retention-inaccessible content fails.

## Authorized Artifact owner interface

Choose an authenticated Runtime/Artifact owner transport with a separate owner
connection pool; do not reuse `PostgreSQLAuthorityStore.transaction`, which assumes
`metaplatform_runtime_app`. Proposed Python boundary, in
`mate_tech_orchestrator/runtime/artifact_reader.py`:

`read_policy_artifact(selector: ArtifactSelector1, purpose: PolicyReadPurpose,
context: VerifiedPolicyActor1) -> AuthorizedArtifactContent1`.

The attestor calls a private deployment-authenticated transport adapter for this
interface. There is no public method accepting `VerifiedPolicyActor1` JSON as
proof. Purposes are TEST_DOCUMENT/TEST_SCHEMA/TEST_BUNDLE/TEST_CASE/
TEST_EXPECTED/SIMULATION_INPUT. Each purpose maps to an exact selector already
selected by the CP source owner for one candidate and test profile. No caller
corpus, selector union, subset, purpose downgrade or general Artifact download.

The transport verifier composes CP's current signed identity proof and a new
`PolicyActorAssertion1.0` (domain `policy-actor-assertion`) without changing legacy
RuntimeAuthenticationAssertion bytes. Its signed payload fields are:
`issuer_id, key_id, audience, service_instance_id, transport_binding_digest,
tenant_id, human_subject_id, employee_subject_id, correlation_id, run_id, lease_id, lease_epoch,
host_id, host_session_id, assignment_digest, runtime_policy_digest,
authorization_digest, source_digest, policy_watermark, relationship_watermark,
revocation_watermark, candidate_ref, profile_ref, selector_digest, purpose,
issued_at, not_before, authentication_expires_at, expires_at, nonce`.
candidate_ref/profile_ref are exact CP `{resource_id,version,digest}` references;
profile_ref equals selection_policy_ref, the governing profile's CP owner row.
audience is the fixed Artifact owner service. Signature/key and transport proofs
are verified by trusted identity adapters against signed deployment configuration;
the new assertion uses an explicitly pinned Ed25519 issuer key, with algorithm
selection fixed by deployment (no request-selected algorithm or key URL).
Key rotation/revocation invalidates affected assertions before further reads or
issuance. This is a new transport assertion profile, not a legacy-signature change.
they never enter Artifact/Evidence/logs or caller GUCs. The verified in-process
type cannot be constructed by parsing a request model. Independent issuer uses a
separately audience-bound assertion, not a reusable Artifact-reader assertion.

`authentication_expires_at` is authenticated by the composition issuer and is the
minimum of verified human and employee/connector authentication expiries. It is
not inferred from Run/Lease/session TTL. `expires_at` is further capped by
authentication, assignment, host session, Lease, source grants/profile and signed
service capability expiry. Missing signed expiry, issuer mapping, source watermark
or Runtime binding fails; no legacy-assertion fallback for this interface.

Before content access the owner verifies current tenant, both enabled subjects,
host instance/session/audience, assignment, Run and current Lease/epoch, all three
foundation watermarks, current authorization and both FGA/OPA read permissions.
It obtains current sources under the ADR's existing CP/foundation/Runtime fence
order, in READ COMMITTED. It verifies that selector is reachable through the
current approved profile and bound candidate. After reading bounded content it
recomputes both content and envelope pins and validates its schema; then rechecks
the same current authorization/context and advancing deadline immediately before
return. Locks last through the protected return authorization point. A caller
GUC is only a query filter and cannot establish any of these facts.

`AuthorizedArtifactContent1.0` is ephemeral, never authority Evidence: exact
selector, bytes, `verified_context_digest, source_digest, three watermarks,
authorized_at, expires_at`. The attestor checks its own context/deadline again
before use. Missing and cross-tenant selectors return identical
ARTIFACT_NOT_AVAILABLE without content metadata; no cached authorized-return
fallback during outage. Replay repeats authorization and selector verification.

### Database boundary and grants

Only the authenticated owner service deployment login is a member of new
`metaplatform_artifact_policy_reader`, a NOLOGIN/NOSUPERUSER/NOCREATEDB/
NOCREATEROLE/NOINHERIT/NOREPLICATION/NOBYPASSRLS role. Neither app nor attestor
inherits it, directly or transitively. It is not a table/schema/function owner.
Its dedicated pool may SET LOCAL ROLE only to this role after trusted transport
verification; it restores role/context on all exits and discards a poisoned
connection. No switch to runtime_app. All referenced tables retain FORCE RLS;
the reader installs verified tenant/dual-subject query context itself.

Exact SELECT allowlist: `artifacts`, `platform_tenants`, `platform_subjects`,
`policy_watermarks`, `employee_runs`, `business_sessions`, `employee_assignments`,
`employee_policy_bindings`, `host_sessions`, `execution_leases`. CP source/profile
selection uses its existing source owner adapter inside this same database
transaction, so a detached transport snapshot cannot replace the CP fence. The
adapter additionally requires SELECT on the frozen 31-table CP allowlist in the
parent ADR (source0002 RESOURCE_TABLES, no future tables), plus
control_plane_outbox; implementation enumerates those exact names in grants.
No CP source is copied into a second fact store. No INSERT/UPDATE/DELETE,
BYPASSRLS, general business SELECT,
secret access, Approval/Receipt write or runtime_app membership is granted.
Attestor itself retains zero Artifact content SELECT.

The reader receives EXECUTE only on `runtime_current_tenant()`,
`runtime_current_principal()`, `runtime_current_correlation()`,
`runtime_context_authorized()`, `control_plane_current_tenant()`,
`control_plane_current_principal()`, `control_plane_current_correlation()`,
`control_plane_context_authorized()` and the new
`runtime_lock_policy_artifact_context(jsonb)` fence. The existing
runtime_context_authorized definer remains a coarse tenant/enabled-human RLS
predicate, not the new authenticated reader authority.
That definer is owned by existing `metaplatform_control_fence_owner`, with safe
search_path/row_security/PUBLIC revocation as in the ADR. It validates the exact
trusted owner login and locks verified selected Runtime rows in the ADR order;
it returns only IDs/current deadlines/watermarks, never Artifact content. It
cannot authorize from JSON or GUCs alone: only the reader login may call it after
transport verification; owner context is independently revalidated at service
entry and after the fence. It gets the ADR's existing foundation/Runtime SELECT
and UPDATE(id)-only lock grants; no new Artifact UPDATE privilege or new bypass.
No wildcard EXECUTE is authorized. The fence calls the parent ADR's exact
foundation/CP source locks before Runtime locks; its existing owner receives
the required source lock helper EXECUTE, never the reader or attestor. All source
and context acquisition/rechecks share that transaction, not separate service
transactions whose locks have already been released.

## Governed policy source and selection

Add explicit `PolicyVersionPayload2.0` in the existing policy_versions owner.
It retains legacy fields and meanings (including document_digest's existing
loaded-bundle pin); there is no silent reinterpretation of input_schema_ref or
test_evidence_refs. New required `test_profile` contains:
`candidate_document, input_schema, candidate_bundle, approved_test_set,
simulation_inputs` (ArtifactSelector1.0 each), `selection_policy_ref,
evaluation_policy_ref, runner_profile_digest, predecessor_profile_digest` (last
nullable), and `digest`. Domain: `policy-test-profile`; external profile_digest
fields equal test_profile.digest, whose own digest field is excluded from its
canonical payload. A 2.0 policy
version may be evaluated only after its complete profile is validated. Existing
1.0 versions remain readable and ordinary authorization consumers keep their
current meaning; they cannot issue new POLICY_TEST evidence through defaults.
The preserved document_digest must equal the candidate bundle's manifest_revision
(a lowercase SHA256 pin); candidate_document.artifact_digest separately pins the
Rego source Artifact. These meanings cannot be interchanged. A new nullable draft
`policy_test_evidence_digest` references the Runtime issuer's actual Evidence;
publish requires the nonnull current-purpose matching owner fact. The legacy
test_evidence_refs remain CP references and cannot satisfy it. profile_digest
binds the candidate's complete test_profile, whereas profile_ref identifies the
independent governing publication that authorizes its selection.

Each candidate pins a separate current PUBLISHED governing PolicyVersion2.0
`selection_policy_ref`, whose approved test profile defines the exact mandatory
test-set/simulation selectors, allowed input schema, engine/runner profile and
minimum case coverage (the full exact selected corpus, not a caller threshold).
A candidate cannot select itself, another version of its
own resource, a cyclic reference or its candidate bundle as selection/evaluation
authority. `evaluation_policy_ref` identifies the independently published policy
that computes risk/reviewer rules and simulation acceptance. Selector equality
is exact against the governing profile; a caller cannot omit cases or choose a
different nonempty corpus. The current policy authorizes both authenticated
subjects for this candidate's test request and this exact selection.

Creating/replacing the governing profile uses the existing policy-version
draft/revise/publish/retire lifecycle with current FGA/OPA, impact confirmation,
Run/Lease, owner Evidence and policy-required independent Approval. The previous
effective governing policy authorizes its successor; self-approval is forbidden.
Initial trust bootstrap is a deployment-owned approved signed policy baseline,
outside this package. If there is no approved baseline/reference, evaluation
returns TEST_PROFILE_UNAVAILABLE; tests may not seed a caller-created allow as
production bootstrap. This package does not claim to implement that bootstrap.
Revocation/replacement advances existing foundation watermarks; a newer draft
alone preserves the last effective publication. Any profile change requires new
candidate version, impact and independent simulation Evidence. Old facts remain.

`PolicyAttestationSourceSnapshot1.0` wraps (does not rewrite)
`PolicySourceSnapshot`: `base_source_digest, candidate_ref, profile_ref,
profile_digest, selection_policy_ref, evaluation_policy_ref,
candidate_document, input_schema, candidate_bundle, approved_test_set,
simulation_inputs, runner_profile_digest, authenticated_context_digest,
expires_at, digest`. All pins are resolved by the CP owner under current fences.
The original snapshot/facts/watermarks are retained and included through their
exact digest; changing any added pin invalidates the new snapshot Digest.
Neither a public VersionedReference nor caller supplied SourceSnapshot is proof
that the owner selected a corpus. Impact traversal follows both typed CP refs
and owner-verified Artifact selectors; generic CP `_references` is not reused to
look up an Artifact. Cross-owner availability and withdrawal are rechecked.

## Policy test and simulation content

These are immutable Artifact payload schemas, not new tables or public resources.
The [closed content JSON Schema](2026-09-07-control-policy-content.schema.json)
defines their wire shapes. Authorization, current publication, same-tenant pins,
unique/sorted case IDs, schema references and Digest recomputation are additional
semantic checks; JSON Schema validation alone never approves a test corpus.
Each payload includes `schema_version="1.0", kind, tenant_id` and rejects extra
fields. They are sealed through Artifact owner lifecycle; publication approval
belongs to the governing CP profile, not a caller-set approved flag.

| Content kind | Required fields and invariants |
| --- | --- |
| POLICY_DOCUMENT | `language="rego", source_utf8, entrypoint`; UTF-8 source bytes are pinned independently of compiled/bundled bytes. Entrypoint must match profile. |
| POLICY_INPUT_SCHEMA | `dialect="https://json-schema.org/draft/2020-12/schema", schema_document`; closed input shape, no remote refs, only same-document refs, prevalidated by pinned validator. |
| POLICY_BUNDLE | `media_type="application/vnd.opa.bundle", blob_digest, manifest_revision, entrypoint, document_digest, input_schema_digest`; exact blob resolved through Artifact storage, never caller path. Manifest revision binds candidate document/profile; blob digest binds archive bytes. |
| POLICY_TEST_SET | `input_schema_digest, entrypoint, cases`; sorted unique nonempty cases of `{case_id,input:ArtifactSelector1,expected:ArtifactSelector1}`. All input/expected selectors have same tenant; whole-set digest pins the complete list. Missing, duplicate or unexecuted cases fail. |
| POLICY_SIMULATION_INPUTS | `input_schema_digest, baseline_policy_ref, cases`; sorted unique nonempty `{case_id,input:ArtifactSelector1}`. The current governing policy selects this exact corpus and baseline, not the candidate. |
| POLICY_CASE_INPUT | `input_document` (JSON object conforming to pinned input schema). |
| POLICY_CASE_EXPECTED | `output_document` (JSON value); equality uses pinned canonical JSON bytes, never a caller pass flag or wildcard matcher. |
| POLICY_RUN_RESULT | `profile_digest, engine_image_digest, runner_implementation_digest, bundle_digest, test_set_digest, case_results, case_count, passed_count, failed_count`; case_results use the ADR's exact input/expected/actual/passed fields. Only independent runner produces these values; storing them is not issuance. |
| POLICY_SIMULATION_RESULT | `profile_digest, engine_image_digest, runner_implementation_digest, baseline_bundle_digest, candidate_bundle_digest, simulation_input_set_digest, case_results`; exact case result fields below. Partial/error execution returns typed failure without this completed result artifact. |

Candidate and baseline run over the identical simulation inputs. Each actual
result is recorded as `{case_id,input_digest,baseline_output_digest,
candidate_output_digest,changed,error_code}`; error_code is explicit null only
on successful execution. The result set contains every case exactly once in
sorted order. Its `simulation_result_digest` pins those results and both engine
and policy bundles. `impact_digest` pins the repository's current candidate
impact plus simulation_result_digest and the evaluation rule digest; a CP impact
Digest alone is not silently relabeled as this composite simulation impact.
The operation binding retains its own CP impact Digest; producer evidence must
carry and verify both through explicit `repository_impact_digest` and
`simulation_impact_digest` fields in policy_test. Existing draft ADR `impact_digest`
in policy_test means repository_impact_digest and is replaced by these two
explicit fields before implementation; the operation binding field is unchanged.

## Pinned provider and isolated runner

Keep ordinary `ProviderEvaluation` unchanged. Introduce
`PolicyAuthorityEvaluation1.0` for the independent attestor, in proposed
`services/control-plane/src/mate_control_plane/services/policy_attestation.py`.
It consumes owner-selected snapshot and authenticated actor. Output uses the ADR
PolicyEvaluationEvidence fields, but is not persistable by an ordinary app.

Actual FGA Check uses the existing pinned model validation, tenant/source-derived
fresh decision namespace, graph cap and HIGHER_CONSISTENCY. Evaluate human and
employee applicable permissions; each selected reviewer gets a separate current
Check. `fga_result_digest` binds model id/content digest, exact source/snapshot,
query identity/relation/object, consistency mode and actual allowed result for
each required subject. Missing check or model mismatch is failure, not default
allow. FGA authorizes request/selection/reviewer action; it is not a policy-test
pass or effect approval.

Pinned OPA governing bundle must return a closed decision shape:
`allow:boolean, deny:boolean, source_digest, attestation_source_digest,
risk:R0|R1|R2|R3|R4, risk_basis, risk_basis_digest, reviewer_rule` with the ADR's exact reviewer
fields. Its output and `data.system.bundles` are read in the same query evaluation.
`risk_basis` is exactly `{rule_ref:CP-version-ref,input_digest,result_digest}`;
its domain is `policy-risk-basis`, and result_digest pins the actual risk and
reviewer_rule values. The input digest binds the full attestation input; rule_ref
must equal the current governing evaluation policy. Only its digest enters the
Evidence field. Both risk basis and reviewer eligibility derive from current owner facts and
the independently selected governing bundle. risk_basis_digest binds the actual
rule identifier/version, input and result; producer recomputes it. The candidate
bundle does not compute its own operation approval/risk. No PermissionDefinition
caller metadata substitutes. Any deny wins; missing/invalid risk or reviewer
fields fails. R0/R4 cannot mutate; R1 requires full Runtime binding and NONE/0;
R2/R3 follow the existing ADR cardinality and exclusions without dilution.

`PolicyRunnerProfile1.0` is a signed deployment-configured profile pinned by
Digest: `{engine_image_digest, engine_version, runner_implementation_digest,
validator_implementation_digest, capabilities_digest, entrypoint,
max_cases, max_input_bytes, max_bundle_bytes, cpu_millis_per_case,
memory_bytes, wall_millis_total, network="DENY", filesystem="READ_ONLY"}`.
All maxima are positive bounded integers; total test/simulation case count must
not exceed max_cases, never truncate. Profile includes the exact OPA capabilities
JSON through capabilities_digest. Disallow http.send, network/DNS, external data
loading, time.now_ns and nondeterministic random/UUID builtins; use declared
deterministic case input for time. Reject capabilities that allow them. Sandbox
has no credentials, mounts only verified content read-only, denies outbound
network and writes except task-owned bounded scratch, and is never the active
governing OPA process. Missing isolation is RUNNER_UNAVAILABLE, not fallback.

Runner verifies engine image/version and implementation pin before evaluation,
loads the exact candidate bundle, and obtains actual loaded manifest metadata
with each evaluated output. It validates each input before execution; compiles
with pinned capabilities; evaluates every approved case, compares exact expected
canonical output, and runs the full baseline/candidate simulation. Independent
governing evaluation decides whether changes satisfy its pinned acceptance rule.
Candidate flags, zero cases, failed cases, undefined result, invalid output,
partial corpus, timeout, OOM or changed engine/bundle cannot be reported PASSED.
Fresh isolated runs must reproduce normalized result Digests excluding timing;
timestamps remain independent evidence fields, not the deterministic result.

Extend the still-Proposed policy_test closed shape in the ADR with
`profile_digest, attestation_source_digest, governing_policy_digest,
runner_profile_digest, runner_implementation_digest,
baseline_bundle_digest, simulation_case_count, simulation_passed,
repository_impact_digest, simulation_impact_digest` plus its existing exact
document/schema/bundle/test-set/engine/case-result/count/input/result/time fields.
case_count > 0, simulation_case_count > 0; passed+failed=case_count; publish
requires failed=0, passed=case_count, simulation_passed=true and exact full case
coverage. This output version is a refinement of an unimplemented proposal,
not a rewrite of persisted legacy Evidence.

## Independent issuer, errors and lifecycle

Trusted issuer is the existing proposed Runtime/Artifact
`runtime_issue_policy_evidence`, supplied only by `metaplatform_policy_attestor`.
The service identity, implementation/image/config pins and key id come from
authenticated signed deployment mapping; caller producer_id/pin rejects. Issuer
verifies that the candidate proposer and the policy evaluator cannot impersonate
the independent producer, and binds the transport audience, actor, Run/Lease,
purpose, source, profile and every input/result digest. It locks and rechecks
both Runtime and source contexts in the ADR's order and checks wall-clock expiry
before persistence. It does not trust a producer's earlier read as current.

Lifecycle is selected -> authorized-read -> evaluated -> issuer-revalidated ->
immutable Evidence. Failed execution returns typed failure, with no passing
Evidence. An actual completed denial may persist allow=false/deny=true Evidence
under independent issuance; malformed/partial execution never masquerades as a
completed denial evaluation. Expiry/revocation is checked from current facts;
sealed Evidence is not edited. Retry reevaluates current authority and pins.
Same idempotency key + different actor/candidate/profile/purpose is conflict;
exact replay returns prior references only after current reauthorization and
deadline checks, and never extends validity or creates a second Evidence.

Errors are closed codes: AUTHENTICATION_INVALID, AUTHENTICATION_EXPIRED,
AUTHORIZATION_DENIED, RUNTIME_CONTEXT_STALE, SOURCE_WATERMARK_STALE,
ARTIFACT_NOT_AVAILABLE, ARTIFACT_PIN_MISMATCH, CONTENT_SCHEMA_INVALID,
TEST_PROFILE_UNAVAILABLE, TEST_SELECTION_DENIED, TEST_SET_EMPTY,
PROVIDER_UNAVAILABLE, PROVIDER_OUTPUT_INVALID, PROVIDER_PIN_MISMATCH,
RUNNER_UNAVAILABLE, RUNNER_LIMIT_EXCEEDED, POLICY_COMPILE_FAILED,
POLICY_TEST_FAILED, SIMULATION_FAILED, PRODUCER_IDENTITY_INVALID,
EVIDENCE_EXPIRED, IDEMPOTENCY_CONFLICT. Errors expose only code, correlation id
and retryability; no content, tokens or cross-tenant existence. Unavailable/stale
results disable this protected capability. Runtime may show read-only availability
but cannot issue evidence or execute a mutation via downgrade.

Audit uses existing foundation immutable audit/outbox owners, with tenant,
correlation, actor/service identifiers, purpose, reference Digests, timing and
failure code only. No raw authentication envelope, reusable signature, test input
or policy document is logged. Ephemeral evaluations and authorized reads produce
no ExecutionReceipt. Persisted Evidence is still not execution; only the ADR's
actual atomic CONTROL_DATABASE effect/use/Receipt transition emits a Receipt.

## Additive 0003b and rollback contract

Only future file `mate-platform-backend/alembic/versions/0003b_control_approval_owner_v1.py`
may implement these additions; down_revision is `0003a_control_seam_canonical_v1`.
No source file is added here. All existing 0001/0002/0003/0003a source and legacy
bytes remain unchanged. New policy profile is an explicit payload version in
existing policy_versions; test/simulation content remains existing artifacts.
0003b owns its reader/fence grants, new helper and the already planned seam
tables/columns/constraints. 0004 follows 0003b; there is one head, no side branch.

Select a refusal-based fail-closed downgrade, superseding the earlier unresolved
retained-guard sketch: **0003b downgrade refuses and rolls back atomically** if
any seam fact, typed2.0 policy version, reserved/consumed use, outstanding owner
consumer, reader/attestor deployment login or dependent schema exists. It does
not decrement Alembic head and does not partially remove grants. Operational
rollback disables protected consumers and restores a compatible service release
while retaining schema/head and all 0003b denial guards. Their lifetime and owner
remain exactly 0003b until a separately reviewed successor migration takes over.
There is no successful populated database downgrade to 0003a in this contract.

A source-only disposable empty-database downgrade is allowed only after signed
maintenance quiescence, no deployment login membership and proven absence of the
above facts/dependencies. It drops only 0003b objects in reverse dependency order
and restores captured legacy definitions, **but never restores CP app INSERT**.
The revoked 31 INSERT grants are intentional retained denial ACL changes owned
by the release record for 0003b (not a hidden trigger/function left at 0003a).
The stopped pre-0003b app is incompatible with protected writes and must remain
disabled. Later source0002/0003 downgrade is disallowed outside disposable full
teardown. Replay from this maintenance-only 0003a state reapplies 0003b,
reconciles already-denied ACLs and restores only approved reader/owner grants;
it never infers grants from a legacy snapshot. Signed release manifest records
the retained ACL set/digest and target schema head; deployment must verify both,
not Alembic head alone. No release at this intermediate maintenance state.

Required real PG evidence: rejected populated downgrade leaves head/facts/ACLs
unchanged; empty maintenance down/replay preserves all31 app denials; readers
lose access when stopped; runtime_app cannot issue Evidence; new variants never
route to legacy handlers; original legacy bytes/functions remain compatible.
No rollback success is claimed until those tests and independent review exist.

## Contract RED and implementation acceptance

Ignored packet `.superpowers/sdd/2026-09-01-metaplatform-control-plane-v1/`
retains `policy_producer_contract_red.py`, existing provider/provenance probes,
their actual runner outputs and the contract report. Tests assert missing owner
contracts without mocks, skips, xfail or producer substitutes. Real provider
RED demonstrates missing current risk/reviewer outputs only; it cannot exercise
an absent candidate runner. Source-contract RED is likewise absence evidence,
not live authorization enforcement. Existing Control/Runtime compatibility is
reported separately. These RED files are deliberately outside default tests.

Implementation must add real positive constrained-owner reads and governed
nonempty full test/simulation runs, then deny every independently varied tenant,
human, employee, Run, Lease/epoch, host/session, issuer/audience, signed expiry,
watermark, selector/schema/document/bundle/profile/engine pin, withdrawn content,
empty/subset corpus, self-approved selection, forged result, reviewer conflict,
timeout/partial output and changed replay. Add revocation-during-read, expiry
after evaluation, source-change-before-issuance and service-pin-change races.
No admin SELECT or hand-issued Evidence may stand in for these positives.
Full owner atomicity, legacy consumers, recovery, both deployment topologies and
business E2E remain the parent ADR/plan acceptance obligations, all pending.
