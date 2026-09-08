"""PostgreSQL implementation of the sole Employee Runtime ledger authority."""

from __future__ import annotations

import json
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID, uuid4

import sqlalchemy as sa
from mate_kernel.artifact.contracts import (
    ActionPlan,
    ApprovalRecord,
    ArtifactEnvelope,
    DecisionRecord,
    ExecutionReceipt,
    canonical_content_digest,
)
from mate_kernel.runtime.contracts import (
    BusinessSession,
    DelegationRequest,
    EmployeeRun,
    HostCapabilityContract,
    HostSession,
    LeaseToken,
    RunCheckpoint,
    RuntimeCommand,
    RuntimeContractError,
    StaleLease,
    StateVersionConflict,
    SubRun,
    WorkItemDependency,
    WorkItemPriority,
    apply_runtime_command,
)
from mate_kernel.runtime.contracts import (
    create_subrun as validate_subrun,
)

from mate_tech_orchestrator.repositories.sql_models import (
    PersistedAssemblyReceipt,
    SideEffectReservationRecord,
    WorkItemImpactReport,
    WorkItemRecord,
)
from mate_tech_orchestrator.repositories.sql_store import (
    PostgreSQLAuthorityStore,
    RuntimeRepositoryAuthorityError,
    require_validated_executor_outcome,
)


class RuntimeResourceNotFound(LookupError):
    """The Runtime fact is absent or invisible to the current tenant."""


class RuntimeIdempotencyConflict(RuntimeError):
    """An idempotency key was reused for different command content."""


class HostSessionRevoked(PermissionError):
    """The host session is revoked, expired, or no longer lease-authorized."""


class ArtifactDependencyMismatch(ValueError):
    """An immutable Artifact dependency differs from its authoritative Run."""


class UnsupportedWorkItemMutation(ValueError):
    """A WorkItem mutation is outside the immutable dependency slice."""


class InvalidWorkItemUpdate(RuntimeContractError):
    """A WorkItem draft update fails a field or lifecycle invariant."""

    code = "INVALID_WORK_ITEM_UPDATE"


class WorkItemLifecycleConflict(RuntimeContractError):
    """Stable typed conflict returned by a WorkItem lifecycle command."""

    def __init__(self, code: str) -> None:
        self.code = code
        super().__init__(code)


_UNSET = object()


def _mapping(result: Any) -> Mapping[str, Any] | None:
    return result.mappings().one_or_none()  # type: ignore[attr-defined,no-any-return]


def _business_session(row: Mapping[str, Any]) -> BusinessSession:
    return BusinessSession(
        id=UUID(str(row["id"])),
        tenant_id=str(row["tenant_id"]),
        created_by_human_id=str(row["created_by_human_id"]),
        state=row["state"],
        state_version=int(row["state_version"]),
        created_at=row["created_at"],
    )


def _work_item(row: Mapping[str, Any]) -> WorkItemRecord:
    assigned = row.get("assigned_employee_instance_id")
    dependencies = tuple(row.get("dependencies") or ())
    return WorkItemRecord(
        id=UUID(str(row["id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        business_session_id=UUID(str(row["business_session_id"])),
        state=row["state"],
        state_version=int(row["state_version"]),
        assigned_employee_instance_id=None if assigned is None else UUID(str(assigned)),
        scopes=frozenset(str(value) for value in row["scopes"]),
        budget=Decimal(str(row["budget"])),
        deadline=row["deadline"],
        priority=str(row.get("priority") or "NORMAL"),  # type: ignore[arg-type]
        dependencies=dependencies,
        fact_digest=row.get("fact_digest"),
    )


def _work_item_impact_report(row: Mapping[str, Any]) -> WorkItemImpactReport:
    """Materialize the closed impact projection and bind it to a canonical digest."""

    dependency_digests = tuple(
        sorted(str(value) for value in (row.get("dependency_digests") or ()))
    )
    reverse_dependency_digests = tuple(
        sorted(str(value) for value in (row.get("reverse_dependency_digests") or ()))
    )
    active_run_count = int(row.get("active_run_count") or 0)
    blockers = tuple(str(value) for value in (row.get("blockers") or ()))
    retention_implications = tuple(
        str(value) for value in (row.get("retention_implications") or ())
    )
    recovery_implications = tuple(
        str(value) for value in (row.get("recovery_implications") or ())
    )
    payload = {
        "work_item_id": str(row["id"]),
        "tenant_id": str(row["tenant_id"]),
        "business_session_id": str(row["business_session_id"]),
        "state": str(row["state"]),
        "state_version": int(row["state_version"]),
        "fact_digest": row.get("fact_digest"),
        "active_run_count": active_run_count,
        "dependency_digests": dependency_digests,
        "reverse_dependency_digests": reverse_dependency_digests,
        "blockers": blockers,
        "retention_implications": retention_implications,
        "recovery_implications": recovery_implications,
    }
    return WorkItemImpactReport(
        work_item_id=UUID(str(row["id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        business_session_id=UUID(str(row["business_session_id"])),
        state=str(row["state"]),
        state_version=int(row["state_version"]),
        fact_digest=None if row.get("fact_digest") is None else str(row["fact_digest"]),
        active_run_count=active_run_count,
        dependency_digests=dependency_digests,
        reverse_dependency_digests=reverse_dependency_digests,
        blockers=blockers,
        retention_implications=retention_implications,
        recovery_implications=recovery_implications,
        impact_report_digest=canonical_content_digest(
            "work-item-impact-report", "1.0", payload
        ),
    )


def _work_item_dependency(row: Mapping[str, Any]) -> WorkItemDependency:
    return WorkItemDependency(
        id=UUID(str(row["id"])),
        tenant_id=str(row["tenant_id"]),
        business_session_id=UUID(str(row["business_session_id"])),
        work_item_id=UUID(str(row["work_item_id"])),
        depends_on_work_item_id=UUID(str(row["depends_on_work_item_id"])),
        state=row["state"],
        satisfied=bool(row["satisfied"]),
        fact_digest=str(row["fact_digest"]),
    )


def _host_session(row: Mapping[str, Any]) -> HostSession:
    return HostSession(
        id=UUID(str(row["id"])),
        tenant_id=str(row["tenant_id"]),
        business_session_id=UUID(str(row["business_session_id"])),
        host=row["host"],
        host_version=str(row["host_version"]),
        connector_instance_id=UUID(str(row["connector_instance_id"])),
        opened_at=row["opened_at"],
        expires_at=row["expires_at"],
    )


def _lease(row: Mapping[str, Any]) -> LeaseToken:
    return LeaseToken(
        lease_id=UUID(str(row["id"])),
        run_id=UUID(str(row["run_id"])),
        host_session_id=UUID(str(row["host_session_id"])),
        epoch=int(row["epoch"]),
        issued_at=row["issued_at"],
        expires_at=row["expires_at"],
    )


def _checkpoint(row: Mapping[str, Any]) -> RunCheckpoint:
    return RunCheckpoint(
        id=UUID(str(row["id"])),
        tenant_id=str(row["tenant_id"]),
        run_id=UUID(str(row["run_id"])),
        sequence=int(row["sequence"]),
        state_ref=str(row["state_ref"]),
        state_digest=str(row["state_digest"]),
        employee_version_digest=str(row["employee_version_digest"]),
        authorization_digest=str(row["authorization_digest"]),
        created_at=row["created_at"],
    )


def _subrun(row: Mapping[str, Any]) -> SubRun:
    return SubRun(
        id=UUID(str(row["id"])),
        tenant_id=str(row["tenant_id"]),
        root_run_id=UUID(str(row["root_run_id"])),
        parent_run_id=UUID(str(row["parent_run_id"])),
        employee_id=str(row["employee_id"]),
        employee_version_digest=str(row["employee_version_digest"]),
        scopes=frozenset(str(value) for value in row["scopes"]),
        budget=Decimal(str(row["budget"])),
        deadline=row["deadline"],
        delegation_chain=tuple(str(value) for value in row["delegation_chain"]),
        delegation_depth=int(row["delegation_depth"]),
        idempotency_key=str(row["idempotency_key"]),
    )


def _side_effect_reservation(
    row: Mapping[str, Any], *, acquired: bool = False
) -> SideEffectReservationRecord:
    return SideEffectReservationRecord(
        id=UUID(str(row["id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        run_id=UUID(str(row["run_id"])),
        lease_id=UUID(str(row["execution_lease_id"])),
        host_session_id=UUID(str(row["host_session_id"])),
        lease_epoch=int(row["lease_epoch"]),
        action_plan_digest=str(row["action_plan_digest"]),
        approval_digest=str(row["approval_digest"]),
        idempotency_key=str(row["idempotency_key"]),
        reservation_digest=str(row["reservation_digest"]),
        state=str(row["state"]),
        state_version=int(row["state_version"]),
        reserved_at=row["reserved_at"],
        expires_at=row["reservation_expires_at"],
        acquired=acquired,
    )


_SIDE_EFFECT_COLUMNS = (
    "id, tenant_id, run_id, execution_lease_id, host_session_id, lease_epoch, "
    "action_plan_digest, approval_digest, idempotency_key, reservation_digest, "
    "state, state_version, reserved_at, reservation_expires_at, "
    "executor_outcome_digest, executor_id, outcome_issuer, outcome_audience, "
    "outcome_status, effect_reference, outcome_occurred_at, "
    "execution_receipt_digest"
)

_EXECUTION_AUTHORITY_SQL = (
    "SELECT approval.allowed_uses, CURRENT_TIMESTAMP AS database_now, "
    "LEAST(run.deadline, lease.expires_at, host.expires_at, action.expires_at, "
    "approval.expires_at) AS authority_expires_at, host.connector_instance_id "
    "FROM employee_runs run JOIN execution_leases lease "
    "ON lease.tenant_id = run.tenant_id AND lease.run_id = run.id "
    "JOIN host_sessions host ON host.tenant_id = lease.tenant_id "
    "AND host.id = lease.host_session_id "
    "JOIN business_sessions session ON session.tenant_id = run.tenant_id "
    "AND session.id = run.business_session_id "
    "JOIN employee_assignments assignment ON assignment.tenant_id = run.tenant_id "
    "AND assignment.id = run.assignment_id AND assignment.digest = run.assignment_digest "
    "JOIN employee_policy_bindings binding ON binding.tenant_id = run.tenant_id "
    "AND binding.employee_instance_id = run.employee_instance_id "
    "AND binding.assignment_id = assignment.id AND binding.assignment_digest = assignment.digest "
    "AND binding.policy_version_digest = run.model_policy_digest "
    "JOIN action_plans action ON action.tenant_id = run.tenant_id "
    "AND action.run_id = run.id AND action.digest = :action_digest "
    "JOIN approval_records approval ON approval.tenant_id = run.tenant_id "
    "AND approval.digest = :approval_digest AND approval.action_plan_digest = action.digest "
    "AND approval.parameter_digest = action.parameter_digest "
    "AND approval.evidence_digest = action.evidence_digest "
    "AND approval.data_snapshot_digest = action.data_snapshot_digest "
    "AND approval.policy_version_digest = run.model_policy_digest "
    "WHERE run.tenant_id = :tenant_id AND run.id = :run_id "
    "AND run.human_subject_id = :human_id AND run.employee_subject_id = :employee_id "
    "AND run.authorization_digest = :authorization_digest "
    "AND run.policy_watermark = :policy_watermark "
    "AND run.relationship_watermark = :relationship_watermark "
    "AND run.revocation_watermark = :revocation_watermark "
    "AND session.state = 'OPEN' AND session.created_by_human_id = :human_id "
    "AND session.user_context_projection_digest = assignment.user_context_projection_digest "
    "AND session.authorization_digest = :authorization_digest "
    "AND session.policy_watermark = :policy_watermark "
    "AND session.relationship_watermark = :relationship_watermark "
    "AND session.revocation_watermark = :revocation_watermark "
    "AND run.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED') "
    "AND run.deadline > CURRENT_TIMESTAMP AND run.lease_epoch = :epoch "
    "AND lease.id = :lease_id AND lease.epoch = :epoch "
    "AND lease.host_session_id = :host_id AND lease.revoked_at IS NULL "
    "AND lease.issued_at = :issued_at AND lease.expires_at = :expires_at "
    "AND lease.expires_at > CURRENT_TIMESTAMP "
    "AND host.human_subject_id = :human_id AND host.employee_subject_id = :employee_id "
    "AND host.authorization_digest = :authorization_digest "
    "AND host.policy_watermark = :policy_watermark "
    "AND host.relationship_watermark = :relationship_watermark "
    "AND host.revocation_watermark = :revocation_watermark "
    "AND host.state = 'ACTIVE' AND host.revoked_at IS NULL "
    "AND host.expires_at > CURRENT_TIMESTAMP "
    "AND assignment.state = 'ACTIVE' "
    "AND public.runtime_assignment_authority_current(assignment.id) "
    "AND binding.state = 'ACTIVE' "
    "AND public.runtime_policy_binding_authority_current(binding.id) "
    "AND action.expires_at > CURRENT_TIMESTAMP "
    "AND approval.approved_by = :human_id AND approval.expires_at > CURRENT_TIMESTAMP"
)


def _run(row: Mapping[str, Any]) -> EmployeeRun:
    root = row.get("root_run_id")
    return EmployeeRun(
        id=UUID(str(row["id"])),
        tenant_id=str(row["tenant_id"]),
        business_session_id=UUID(str(row["business_session_id"])),
        work_item_id=UUID(str(row["work_item_id"])),
        human_id=str(row["human_subject_id"]),
        employee_id=str(row["employee_subject_id"]),
        employee_version_digest=str(row["employee_version_digest"]),
        assignment_digest=str(row["assignment_digest"]),
        ontology_digest=str(row["ontology_digest"]),
        model_policy_digest=str(row["model_policy_digest"]),
        knowledge_policy_digest=str(row["knowledge_policy_digest"]),
        memory_policy_digest=str(row["memory_policy_digest"]),
        capability_catalog_digest=str(row["capability_catalog_digest"]),
        authorization_digest=str(row["authorization_digest"]),
        configuration_digest=str(row["configuration_digest"]),
        policy_watermark=str(row["policy_watermark"]),
        relationship_watermark=str(row["relationship_watermark"]),
        revocation_watermark=str(row["revocation_watermark"]),
        state=row["state"],
        state_version=int(row["state_version"]),
        lease_epoch=int(row["lease_epoch"]),
        scopes=frozenset(str(value) for value in row["scopes"]),
        budget=Decimal(str(row["budget"])),
        deadline=row["deadline"],
        delegation_chain=tuple(str(value) for value in row["delegation_chain"]),
        delegation_depth=int(row["delegation_depth"]),
        max_delegation_depth=int(row["max_delegation_depth"]),
        root_run_id=None if root is None else UUID(str(root)),
    )


_RUN_COLUMNS = (
    "id, tenant_id, run_key, business_session_id, work_item_id, human_subject_id, "
    "employee_subject_id, employee_instance_id, employee_version_id, assignment_id, "
    "employee_version_digest, assignment_digest, ontology_digest, "
    "model_policy_digest, knowledge_policy_digest, memory_policy_digest, "
    "capability_catalog_digest, authorization_digest, configuration_digest, "
    "policy_watermark, relationship_watermark, revocation_watermark, state, "
    "state_version, lease_epoch, scopes, budget, deadline, delegation_chain, "
    "delegation_depth, max_delegation_depth, root_run_id"
)


@dataclass(frozen=True, slots=True)
class DeadLetterQueueRecord:
    """Redacted DLQ fact visible only through current Runtime authority."""

    dlq_event_id: UUID
    tenant_id: UUID
    inbox_event_id: UUID
    event_id: UUID
    event_type: str
    run_id: UUID
    causation_id: UUID | None
    correlation_id: UUID | None
    lease_id: UUID | None
    lease_epoch: int | None
    stream: str
    stream_sequence: int
    redacted_payload: Mapping[str, object]
    failure_code: str
    diagnostic_metadata: Mapping[str, object]
    attempt_count: int
    status: str
    replay_count: int
    last_replay_id: UUID | None
    created_at: datetime
    replayed_at: datetime | None
    acknowledged_at: datetime | None


@dataclass(frozen=True, slots=True)
class RuntimeCommandRecord:
    """Immutable command fact exposed after the Run dual-subject fence."""

    id: UUID
    tenant_id: UUID
    run_id: UUID
    kind: str
    expected_state_version: int
    result_state_version: int
    result_state: str
    lease_epoch: int
    command_digest: str
    idempotency_key: str
    executor_human_id: UUID
    executor_employee_id: UUID
    created_at: datetime


def _runtime_command_record(row: Mapping[str, Any]) -> RuntimeCommandRecord:
    return RuntimeCommandRecord(
        id=UUID(str(row["id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        run_id=UUID(str(row["run_id"])),
        kind=str(row["kind"]),
        expected_state_version=int(row["expected_state_version"]),
        result_state_version=int(row["result_state_version"]),
        result_state=str(row["result_state"]),
        lease_epoch=int(row["lease_epoch"]),
        command_digest=str(row["command_digest"]),
        idempotency_key=str(row["idempotency_key"]),
        executor_human_id=UUID(str(row["executor_human_id"])),
        executor_employee_id=UUID(str(row["executor_employee_id"])),
        created_at=row["created_at"],
    )


def _dead_letter_queue_record(row: Mapping[str, Any]) -> DeadLetterQueueRecord:
    return DeadLetterQueueRecord(
        dlq_event_id=UUID(str(row["dlq_event_id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        inbox_event_id=UUID(str(row["inbox_event_id"])),
        event_id=UUID(str(row["event_id"])),
        event_type=str(row["event_type"]),
        run_id=UUID(str(row["run_id"])),
        causation_id=None
        if row["causation_id"] is None
        else UUID(str(row["causation_id"])),
        correlation_id=None
        if row["correlation_id"] is None
        else UUID(str(row["correlation_id"])),
        lease_id=None if row["lease_id"] is None else UUID(str(row["lease_id"])),
        lease_epoch=None if row["lease_epoch"] is None else int(row["lease_epoch"]),
        stream=str(row["stream"]),
        stream_sequence=int(row["stream_sequence"]),
        redacted_payload=dict(row["redacted_payload"] or {}),
        failure_code=str(row["failure_code"]),
        diagnostic_metadata=dict(row["diagnostic_metadata"] or {}),
        attempt_count=int(row["attempt_count"]),
        status=str(row["status"]),
        replay_count=int(row["replay_count"]),
        last_replay_id=None
        if row["last_replay_id"] is None
        else UUID(str(row["last_replay_id"])),
        created_at=row["created_at"],
        replayed_at=row["replayed_at"],
        acknowledged_at=row["acknowledged_at"],
    )


class RuntimeRepository(PostgreSQLAuthorityStore):
    def create_business_session(
        self,
        *,
        session_key: str,
        user_context_projection_digest: str,
        idempotency_key: str,
        principal: object,
    ) -> BusinessSession:
        with self.transaction(principal) as actor:
            self.lock_idempotency(actor.tenant_id, "business-session", idempotency_key)
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, created_by_human_id, state, state_version, created_at, "
                        "session_key, user_context_projection_digest, authorization_digest, "
                        "policy_watermark, relationship_watermark, revocation_watermark "
                        "FROM business_sessions WHERE tenant_id = :tenant_id "
                        "AND idempotency_operation = 'create' AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                if (
                    str(existing["session_key"]),
                    str(existing["user_context_projection_digest"]),
                    UUID(str(existing["created_by_human_id"])),
                    str(existing["authorization_digest"]),
                    str(existing["policy_watermark"]),
                    str(existing["relationship_watermark"]),
                    str(existing["revocation_watermark"]),
                ) != (
                    session_key,
                    user_context_projection_digest,
                    actor.human_id,
                    actor.authorization_digest,
                    actor.policy_watermark,
                    actor.relationship_watermark,
                    actor.revocation_watermark,
                ):
                    raise RuntimeIdempotencyConflict(
                        "business session key has different content"
                    )
                return _business_session(existing)
            identifier = uuid4()
            digest = canonical_content_digest(
                "business-session",
                "1.0",
                {
                    "id": str(identifier),
                    "session_key": session_key,
                    "human_id": str(actor.human_id),
                    "user_context_projection_digest": user_context_projection_digest,
                    "authorization_digest": actor.authorization_digest,
                    "policy_watermark": actor.policy_watermark,
                    "relationship_watermark": actor.relationship_watermark,
                    "revocation_watermark": actor.revocation_watermark,
                },
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO business_sessions "
                        "(id, tenant_id, natural_key, session_key, created_by_human_id, "
                        "user_context_projection_digest, authorization_digest, policy_watermark, "
                        "relationship_watermark, revocation_watermark, state, state_version, "
                        "idempotency_operation, idempotency_key, fact_digest, created_by, updated_by) "
                        "VALUES (:id, :tenant_id, :natural_key, :session_key, :human_id, "
                        ":projection_digest, :authorization_digest, :policy_watermark, "
                        ":relationship_watermark, :revocation_watermark, 'OPEN', 0, 'create', "
                        ":idempotency_key, :digest, :human_id, :human_id) "
                        "RETURNING id, tenant_id, created_by_human_id, state, state_version, created_at"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": session_key,
                        "session_key": session_key,
                        "human_id": actor.human_id,
                        "projection_digest": user_context_projection_digest,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                        "idempotency_key": idempotency_key,
                        "digest": digest,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("business session was not persisted")
            return _business_session(row)

    def create_work_item(
        self,
        *,
        business_session_id: UUID,
        work_item_key: str,
        scopes: frozenset[str],
        budget: Decimal | int,
        deadline: datetime,
        idempotency_key: str,
        principal: object,
        assigned_employee_instance_id: UUID | None = None,
        priority: WorkItemPriority = "NORMAL",
        dependency_ids: tuple[UUID, ...] = (),
    ) -> WorkItemRecord:
        if not scopes or Decimal(str(budget)) <= 0:
            raise ValueError("work item scope and budget must be non-empty/positive")
        if priority not in {"LOW", "NORMAL", "HIGH", "URGENT"}:
            raise ValueError("work item priority must be LOW, NORMAL, HIGH, or URGENT")
        dependency_ids = tuple(dependency_ids)
        if len(set(dependency_ids)) != len(dependency_ids):
            raise ValueError("work item dependency IDs must be unique")
        # The dependency set is unordered at the API boundary.  Canonicalize
        # it only after rejecting duplicates so idempotency and fact Digests
        # do not depend on caller ordering.
        dependency_ids = tuple(sorted(dependency_ids, key=str))
        with self.transaction(principal) as actor:
            self.lock_idempotency(actor.tenant_id, "work-item", idempotency_key)
            owner = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id FROM business_sessions WHERE tenant_id = :tenant_id AND id = :id "
                        "AND created_by_human_id = :human_id AND authorization_digest = :authorization_digest "
                        "AND policy_watermark = :policy_watermark "
                        "AND relationship_watermark = :relationship_watermark "
                        "AND revocation_watermark = :revocation_watermark AND state = 'OPEN'"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "id": business_session_id,
                        "human_id": actor.human_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if owner is None:
                raise RuntimeRepositoryAuthorityError(
                    "work item authority does not own the BusinessSession"
                )
            for dependency_id in dependency_ids:
                visible_dependency = _mapping(
                    self.session.execute(
                        sa.text(
                            "SELECT prerequisite.id FROM work_items AS prerequisite "
                            "JOIN business_sessions AS dependency_session "
                            "ON dependency_session.tenant_id = prerequisite.tenant_id "
                            "AND dependency_session.id = prerequisite.business_session_id "
                            "JOIN employee_instances AS instance "
                            "ON instance.tenant_id = dependency_session.tenant_id "
                            "AND instance.employee_subject_id = :employee_id "
                            "AND instance.state = 'ACTIVE' "
                            "JOIN employee_assignments AS assignment "
                            "ON assignment.tenant_id = instance.tenant_id "
                            "AND assignment.employee_instance_id = instance.id "
                            "AND assignment.human_subject_id = :human_id "
                            "AND assignment.state = 'ACTIVE' "
                            "WHERE prerequisite.tenant_id = :tenant_id "
                            "AND prerequisite.business_session_id = :session_id "
                            "AND prerequisite.id = :dependency_id "
                            "AND dependency_session.created_by_human_id = :human_id "
                            "AND dependency_session.authorization_digest = :authorization_digest "
                            "AND dependency_session.policy_watermark = :policy_watermark "
                            "AND dependency_session.relationship_watermark = :relationship_watermark "
                            "AND dependency_session.revocation_watermark = :revocation_watermark "
                            "AND dependency_session.state = 'OPEN' "
                            "AND assignment.authorization_digest = :authorization_digest "
                            "AND assignment.policy_watermark = :policy_watermark "
                            "AND assignment.relationship_watermark = :relationship_watermark "
                            "AND assignment.revocation_watermark = :revocation_watermark "
                            "AND (assignment.expires_at IS NULL OR assignment.expires_at > CURRENT_TIMESTAMP) "
                            "AND public.runtime_assignment_authority_current(assignment.id) "
                            "AND (prerequisite.assigned_employee_instance_id IS NULL "
                            "OR prerequisite.assigned_employee_instance_id = instance.id)"
                        ),
                        {
                            "tenant_id": actor.tenant_id,
                            "session_id": business_session_id,
                            "dependency_id": dependency_id,
                            "human_id": actor.human_id,
                            "employee_id": actor.employee_id,
                            "authorization_digest": actor.authorization_digest,
                            "policy_watermark": actor.policy_watermark,
                            "relationship_watermark": actor.relationship_watermark,
                            "revocation_watermark": actor.revocation_watermark,
                        },
                    )
                )
                if visible_dependency is None:
                    raise RuntimeResourceNotFound("work item dependency is not visible")
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, business_session_id, assigned_employee_instance_id, "
                        "state, state_version, deadline, scopes, budget, work_item_key, priority, fact_digest "
                        "FROM work_items "
                        "WHERE tenant_id = :tenant_id AND idempotency_operation = 'create' "
                        "AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                replay = _work_item(
                    {
                        **existing,
                        "dependencies": self._load_work_item_dependencies(
                            actor, UUID(str(existing["id"]))
                        ),
                    }
                )
                if (
                    str(existing["work_item_key"]),
                    replay.business_session_id,
                    replay.assigned_employee_instance_id,
                    replay.scopes,
                    replay.budget,
                    replay.deadline,
                    replay.priority,
                    tuple(dep.depends_on_work_item_id for dep in replay.dependencies),
                ) != (
                    work_item_key,
                    business_session_id,
                    assigned_employee_instance_id,
                    scopes,
                    Decimal(str(budget)),
                    deadline,
                    priority,
                    dependency_ids,
                ):
                    raise RuntimeIdempotencyConflict(
                        "work item key has different content"
                    )
                return replay
            identifier = uuid4()
            digest = canonical_content_digest(
                "work-item",
                "1.0",
                {
                    "id": str(identifier),
                    "business_session_id": str(business_session_id),
                    "work_item_key": work_item_key,
                    "scopes": sorted(scopes),
                    "budget": str(budget),
                    "deadline": deadline,
                    "assigned_employee_instance_id": (
                        None
                        if assigned_employee_instance_id is None
                        else str(assigned_employee_instance_id)
                    ),
                    "priority": priority,
                    "dependencies": [str(value) for value in dependency_ids],
                },
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO work_items "
                        "(id, tenant_id, natural_key, business_session_id, work_item_key, assigned_employee_instance_id, scopes, "
                        "budget, deadline, priority, state, state_version, idempotency_operation, idempotency_key, "
                        "fact_digest, created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :natural_key, :session_id, :work_key, :assigned_instance_id, CAST(:scopes AS jsonb), "
                        ":budget, :deadline, :priority, 'OPEN', 0, 'create', :idempotency_key, :digest, :actor, :actor) "
                        "RETURNING id, tenant_id, business_session_id, assigned_employee_instance_id, "
                        "state, state_version, deadline, scopes, budget, priority, fact_digest"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": f"{business_session_id}:{work_item_key}",
                        "session_id": business_session_id,
                        "work_key": work_item_key,
                        "assigned_instance_id": assigned_employee_instance_id,
                        "scopes": json.dumps(sorted(scopes)),
                        "budget": budget,
                        "deadline": deadline,
                        "priority": priority,
                        "idempotency_key": idempotency_key,
                        "digest": digest,
                        "actor": actor.human_id,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("work item was not persisted")
            self._insert_work_item_dependencies(
                actor,
                business_session_id=business_session_id,
                work_item_id=UUID(str(row["id"])),
                dependency_ids=dependency_ids,
            )
            return _work_item(
                {
                    **row,
                    "dependencies": self._load_work_item_dependencies(
                        actor, UUID(str(row["id"]))
                    ),
                }
            )

    def get_work_item_impact(
        self, work_item_id: UUID, principal: object
    ) -> WorkItemImpactReport:
        """Build the tenant/session-fenced ImpactReport projection in one read lock."""

        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT item.id, item.tenant_id, item.business_session_id, "
                        "item.state, item.state_version, item.fact_digest, "
                        "item.assigned_employee_instance_id, item.scopes, item.budget, "
                        "item.deadline, item.priority, "
                        "(SELECT count(*) FROM employee_runs active_run "
                        "WHERE active_run.tenant_id = item.tenant_id "
                        "AND active_run.work_item_id = item.id "
                        "AND active_run.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED')) "
                        "AS active_run_count, "
                        "COALESCE((SELECT array_agg(edge.fact_digest ORDER BY edge.depends_on_work_item_id) "
                        "FROM work_item_dependencies edge WHERE edge.tenant_id = item.tenant_id "
                        "AND edge.business_session_id = item.business_session_id "
                        "AND edge.work_item_id = item.id), ARRAY[]::text[]) AS dependency_digests, "
                        "COALESCE((SELECT array_agg(edge.fact_digest ORDER BY edge.work_item_id) "
                        "FROM work_item_dependencies edge WHERE edge.tenant_id = item.tenant_id "
                        "AND edge.business_session_id = item.business_session_id "
                        "AND edge.depends_on_work_item_id = item.id), ARRAY[]::text[]) "
                        "AS reverse_dependency_digests, "
                        "ARRAY_REMOVE(ARRAY["
                        "CASE WHEN EXISTS (SELECT 1 FROM employee_runs active_run "
                        "WHERE active_run.tenant_id = item.tenant_id AND active_run.work_item_id = item.id "
                        "AND active_run.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED')) "
                        "OR EXISTS (SELECT 1 FROM execution_leases active_lease "
                        "JOIN employee_runs leased_run ON leased_run.tenant_id = active_lease.tenant_id "
                        "AND leased_run.id = active_lease.run_id "
                        "WHERE active_lease.tenant_id = item.tenant_id AND leased_run.work_item_id = item.id "
                        "AND active_lease.revoked_at IS NULL AND active_lease.expires_at > CURRENT_TIMESTAMP "
                        ") "
                        "THEN 'ACTIVE_RUN' END, "
                        "CASE WHEN EXISTS (SELECT 1 FROM work_item_dependencies edge "
                        "JOIN work_items prerequisite ON prerequisite.tenant_id = edge.tenant_id "
                        "AND prerequisite.business_session_id = edge.business_session_id "
                        "AND prerequisite.id = edge.depends_on_work_item_id "
                        "WHERE edge.tenant_id = item.tenant_id AND edge.business_session_id = item.business_session_id "
                        "AND edge.work_item_id = item.id AND prerequisite.state <> 'CLOSED') "
                        "THEN 'UNSATISFIED_DEPENDENCY' END], NULL) AS blockers, "
                        "ARRAY['WORK_ITEM_FACT_RETAINED']::text[] AS retention_implications, "
                        "ARRAY['REPLAY_FROM_LIFECYCLE_COMMAND_LEDGER']::text[] AS recovery_implications "
                        "FROM work_items AS item "
                        "JOIN business_sessions AS session ON session.tenant_id = item.tenant_id "
                        "AND session.id = item.business_session_id "
                        "JOIN employee_instances AS instance ON instance.tenant_id = session.tenant_id "
                        "AND instance.employee_subject_id = :employee_id AND instance.state = 'ACTIVE' "
                        "JOIN employee_assignments AS assignment ON assignment.tenant_id = instance.tenant_id "
                        "AND assignment.employee_instance_id = instance.id "
                        "AND assignment.human_subject_id = :human_id AND assignment.state = 'ACTIVE' "
                        "WHERE item.tenant_id = :tenant_id AND item.id = :work_item_id "
                        "AND session.created_by_human_id = :human_id AND session.state = 'OPEN' "
                        "AND session.authorization_digest = :authorization_digest "
                        "AND session.policy_watermark = :policy_watermark "
                        "AND session.relationship_watermark = :relationship_watermark "
                        "AND session.revocation_watermark = :revocation_watermark "
                        "AND session.user_context_projection_digest = assignment.user_context_projection_digest "
                        "AND assignment.authorization_digest = :authorization_digest "
                        "AND assignment.policy_watermark = :policy_watermark "
                        "AND assignment.relationship_watermark = :relationship_watermark "
                        "AND assignment.revocation_watermark = :revocation_watermark "
                        "AND (assignment.expires_at IS NULL OR assignment.expires_at > CURRENT_TIMESTAMP) "
                        "AND public.runtime_assignment_authority_current(assignment.id) "
                        "AND (item.assigned_employee_instance_id IS NULL OR item.assigned_employee_instance_id = instance.id) "
                        "FOR UPDATE OF item, session, instance, assignment"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "work_item_id": work_item_id,
                        "employee_id": actor.employee_id,
                        "human_id": actor.human_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("work item is not visible")
            dependencies = self._load_work_item_dependencies(actor, work_item_id)
            row = {
                **row,
                "dependency_digests": [dependency.fact_digest for dependency in dependencies],
                "reverse_dependency_digests": list(
                    self._load_visible_reverse_dependency_digests(actor, work_item_id)
                ),
                "blockers": [
                    "ACTIVE_RUN"
                    for _ in range(1)
                    if any(value == "ACTIVE_RUN" for value in (row.get("blockers") or ()))
                ]
                + [
                    "UNSATISFIED_DEPENDENCY"
                    for _ in range(1)
                    if any(not dependency.satisfied for dependency in dependencies)
                ],
            }
            return _work_item_impact_report(row)

    def get_work_item(self, work_item_id: UUID, principal: object) -> WorkItemRecord:
        """Read a WorkItem only through its current owning BusinessSession."""

        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT item.id, item.tenant_id, item.business_session_id, "
                        "item.assigned_employee_instance_id, item.state, "
                        "item.state_version, item.deadline, item.scopes, item.budget, "
                        "item.priority, item.fact_digest "
                        "FROM work_items AS item "
                        "JOIN business_sessions AS session "
                        "ON session.tenant_id = item.tenant_id "
                        "AND session.id = item.business_session_id "
                        "JOIN employee_instances AS instance "
                        "ON instance.tenant_id = session.tenant_id "
                        "AND instance.employee_subject_id = :employee_id "
                        "AND instance.state = 'ACTIVE' "
                        "JOIN employee_assignments AS assignment "
                        "ON assignment.tenant_id = instance.tenant_id "
                        "AND assignment.employee_instance_id = instance.id "
                        "AND assignment.human_subject_id = :human_id "
                        "AND assignment.state = 'ACTIVE' "
                        "WHERE item.tenant_id = :tenant_id AND item.id = :work_item_id "
                        "AND session.created_by_human_id = :human_id "
                        "AND session.authorization_digest = :authorization_digest "
                        "AND session.policy_watermark = :policy_watermark "
                        "AND session.relationship_watermark = :relationship_watermark "
                        "AND session.revocation_watermark = :revocation_watermark "
                        "AND session.user_context_projection_digest = "
                        "assignment.user_context_projection_digest "
                        "AND session.state = 'OPEN' "
                        "AND assignment.authorization_digest = :authorization_digest "
                        "AND assignment.policy_watermark = :policy_watermark "
                        "AND assignment.relationship_watermark = :relationship_watermark "
                        "AND assignment.revocation_watermark = :revocation_watermark "
                        "AND (assignment.expires_at IS NULL "
                        "OR assignment.expires_at > CURRENT_TIMESTAMP) "
                        "AND public.runtime_assignment_authority_current(assignment.id) "
                        "AND (item.assigned_employee_instance_id IS NULL "
                        "OR item.assigned_employee_instance_id = instance.id)"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "work_item_id": work_item_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("work item is not visible")
            work_item = UUID(str(row["id"]))
            return _work_item(
                {
                    **row,
                    "dependencies": self._load_work_item_dependencies(actor, work_item),
                }
            )

    def retire_work_item(
        self,
        *,
        action: str,
        work_item_id: UUID,
        expected_state_version: int,
        impact_report_digest: str,
        idempotency_key: str,
        principal: object,
    ) -> WorkItemRecord:
        """Apply a locked, append-only WorkItem lifecycle command."""

        if action not in {"cancel", "close", "archive"}:
            raise ValueError("unsupported WorkItem retire action")
        if expected_state_version < 0:
            raise ValueError("expected WorkItem state version must be non-negative")
        with self.transaction(principal) as actor:
            self.lock_idempotency(
                actor.tenant_id, "work-item-retire", work_item_id, idempotency_key
            )
            existing_command = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT command_digest, action, expected_state, expected_state_version, "
                        "result_state, result_state_version, impact_report_digest, "
                        "human_subject_id, employee_subject_id, policy_watermark, "
                        "relationship_watermark, revocation_watermark, result_fact_digest "
                        "FROM work_item_lifecycle_commands "
                        "WHERE tenant_id = :tenant_id AND work_item_id = :work_item_id "
                        "AND idempotency_key = :idempotency_key"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "work_item_id": work_item_id,
                        "idempotency_key": idempotency_key,
                    },
                )
            )
            command_payload = {
                "tenant_id": str(actor.tenant_id),
                "work_item_id": str(work_item_id),
                "action": action,
                "expected_state_version": expected_state_version,
                "impact_report_digest": impact_report_digest,
                "human_subject_id": str(actor.human_id),
                "employee_subject_id": str(actor.employee_id),
                "policy_watermark": actor.policy_watermark,
                "relationship_watermark": actor.relationship_watermark,
                "revocation_watermark": actor.revocation_watermark,
                "idempotency_key": idempotency_key,
            }
            command_digest = canonical_content_digest(
                "work-item-lifecycle-command", "1.0", command_payload
            )
            if existing_command is not None:
                if str(existing_command["command_digest"]) != command_digest:
                    raise RuntimeIdempotencyConflict(
                        "WorkItem lifecycle idempotency key has different content"
                    )
                replay_authority = _mapping(
                    self.session.execute(
                        sa.text(
                            "SELECT item.id FROM work_items AS item "
                            "JOIN business_sessions AS session "
                            "ON session.tenant_id = item.tenant_id AND session.id = item.business_session_id "
                            "JOIN employee_instances AS instance "
                            "ON instance.tenant_id = session.tenant_id "
                            "AND instance.employee_subject_id = :employee_id AND instance.state = 'ACTIVE' "
                            "JOIN employee_assignments AS assignment "
                            "ON assignment.tenant_id = instance.tenant_id "
                            "AND assignment.employee_instance_id = instance.id "
                            "AND assignment.human_subject_id = :human_id AND assignment.state = 'ACTIVE' "
                            "WHERE item.tenant_id = :tenant_id AND item.id = :work_item_id "
                            "AND session.created_by_human_id = :human_id AND session.state = 'OPEN' "
                            "AND session.authorization_digest = :authorization_digest "
                            "AND session.policy_watermark = :policy_watermark "
                            "AND session.relationship_watermark = :relationship_watermark "
                            "AND session.revocation_watermark = :revocation_watermark "
                            "AND session.user_context_projection_digest = assignment.user_context_projection_digest "
                            "AND assignment.authorization_digest = :authorization_digest "
                            "AND assignment.policy_watermark = :policy_watermark "
                            "AND assignment.relationship_watermark = :relationship_watermark "
                            "AND assignment.revocation_watermark = :revocation_watermark "
                            "AND (assignment.expires_at IS NULL OR assignment.expires_at > CURRENT_TIMESTAMP) "
                            "AND public.runtime_assignment_authority_current(assignment.id) "
                            "AND (item.assigned_employee_instance_id IS NULL OR item.assigned_employee_instance_id = instance.id) "
                            "FOR UPDATE OF item, session, instance, assignment"
                        ),
                        {
                            "tenant_id": actor.tenant_id,
                            "work_item_id": work_item_id,
                            "employee_id": actor.employee_id,
                            "human_id": actor.human_id,
                            "authorization_digest": actor.authorization_digest,
                            "policy_watermark": actor.policy_watermark,
                            "relationship_watermark": actor.relationship_watermark,
                            "revocation_watermark": actor.revocation_watermark,
                        },
                    )
                )
                if replay_authority is None:
                    raise RuntimeRepositoryAuthorityError(
                        "WorkItem lifecycle replay is not authorized by the current session and assignment"
                    )
                current = _mapping(
                    self.session.execute(
                        sa.text(
                            "SELECT id, tenant_id, business_session_id, assigned_employee_instance_id, "
                            "state, state_version, deadline, scopes, budget, priority, fact_digest "
                            "FROM work_items WHERE tenant_id = :tenant_id AND id = :work_item_id"
                        ),
                        {
                            "tenant_id": actor.tenant_id,
                            "work_item_id": work_item_id,
                        },
                    )
                )
                if current is None:
                    raise RuntimeResourceNotFound("WorkItem lifecycle result is unavailable")
                return _work_item(
                    {
                        **current,
                        "state": existing_command["result_state"],
                        "state_version": existing_command["result_state_version"],
                        "fact_digest": existing_command["result_fact_digest"],
                        "dependencies": self._load_work_item_dependencies(
                            actor, work_item_id
                        ),
                    }
                )

            # The WorkItem row is the sole state authority.  It is locked before
            # the ImpactReport is recomputed; no cached projection can authorize it.
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT item.id, item.tenant_id, item.business_session_id, item.assigned_employee_instance_id, "
                        "item.state, item.state_version, item.deadline, item.scopes, item.budget, item.priority, item.fact_digest "
                        "FROM work_items AS item JOIN business_sessions AS session "
                        "ON session.tenant_id = item.tenant_id AND session.id = item.business_session_id "
                        "JOIN employee_instances AS instance ON instance.tenant_id = session.tenant_id "
                        "AND instance.employee_subject_id = :employee_id AND instance.state = 'ACTIVE' "
                        "JOIN employee_assignments AS assignment ON assignment.tenant_id = instance.tenant_id "
                        "AND assignment.employee_instance_id = instance.id AND assignment.human_subject_id = :human_id "
                        "AND assignment.state = 'ACTIVE' "
                        "WHERE item.tenant_id = :tenant_id AND item.id = :work_item_id "
                        "AND session.created_by_human_id = :human_id AND session.state = 'OPEN' "
                        "AND session.authorization_digest = :authorization_digest "
                        "AND session.policy_watermark = :policy_watermark "
                        "AND session.relationship_watermark = :relationship_watermark "
                        "AND session.revocation_watermark = :revocation_watermark "
                        "AND session.user_context_projection_digest = assignment.user_context_projection_digest "
                        "AND assignment.authorization_digest = :authorization_digest "
                        "AND assignment.policy_watermark = :policy_watermark "
                        "AND assignment.relationship_watermark = :relationship_watermark "
                        "AND assignment.revocation_watermark = :revocation_watermark "
                        "AND (assignment.expires_at IS NULL OR assignment.expires_at > CURRENT_TIMESTAMP) "
                        "AND public.runtime_assignment_authority_current(assignment.id) "
                        "AND (item.assigned_employee_instance_id IS NULL OR item.assigned_employee_instance_id = instance.id) "
                        "FOR UPDATE OF item, session, instance, assignment"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "work_item_id": work_item_id,
                        "employee_id": actor.employee_id,
                        "human_id": actor.human_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if row is None:
                raise RuntimeRepositoryAuthorityError(
                    "WorkItem is not owned by the current tenant/session/dual subject"
                )
            self._lock_work_item_prerequisites(
                actor,
                business_session_id=UUID(str(row["business_session_id"])),
                work_item_id=work_item_id,
            )
            report_row = dict(row)
            active_run_rows = self.session.execute(
                sa.text(
                    "SELECT run.id FROM employee_runs AS run "
                    "WHERE run.tenant_id = :tenant_id AND run.work_item_id = :work_item_id "
                    "AND run.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED') "
                    "FOR UPDATE OF run"
                ),
                {"tenant_id": actor.tenant_id, "work_item_id": work_item_id},
            ).all()
            active_lease_rows = self.session.execute(
                sa.text(
                    "SELECT execution_leases.id FROM execution_leases "
                    "JOIN employee_runs leased_run ON leased_run.tenant_id = execution_leases.tenant_id "
                        "AND leased_run.id = execution_leases.run_id "
                        "WHERE execution_leases.tenant_id = :tenant_id "
                        "AND leased_run.work_item_id = :work_item_id "
                        "AND execution_leases.revoked_at IS NULL "
                        "AND execution_leases.expires_at > CURRENT_TIMESTAMP"
                ),
                {"tenant_id": actor.tenant_id, "work_item_id": work_item_id},
            ).all()
            active_runs = len(active_run_rows)
            active_leases = len(active_lease_rows)
            report_row["active_run_count"] = active_runs
            dependencies = self._load_work_item_dependencies(actor, work_item_id)
            report_row["dependency_digests"] = [
                dependency.fact_digest for dependency in dependencies
            ]
            report_row["reverse_dependency_digests"] = list(
                self._load_visible_reverse_dependency_digests(actor, work_item_id)
            )
            report_row["blockers"] = []
            if active_runs > 0 or active_leases > 0:
                report_row["blockers"].append("ACTIVE_RUN")
            if any(not dependency.satisfied for dependency in dependencies):
                report_row["blockers"].append("UNSATISFIED_DEPENDENCY")
            report_row["retention_implications"] = ["WORK_ITEM_FACT_RETAINED"]
            report_row["recovery_implications"] = [
                "REPLAY_FROM_LIFECYCLE_COMMAND_LEDGER"
            ]
            report = _work_item_impact_report(report_row)
            if report.impact_report_digest != impact_report_digest:
                raise WorkItemLifecycleConflict("WORK_ITEM_IMPACT_REPORT_STALE")
            if int(row["state_version"]) != expected_state_version:
                raise StateVersionConflict("expected WorkItem state version is stale")
            expected_state = str(row["state"])
            result_state: str
            if action == "cancel":
                if expected_state not in {"OPEN", "BLOCKED"}:
                    raise WorkItemLifecycleConflict("WORK_ITEM_ACTIVE_RUN" if active_runs or active_leases else "WORK_ITEM_STATE_INVALID")
                if active_runs or active_leases:
                    raise WorkItemLifecycleConflict("WORK_ITEM_ACTIVE_RUN")
                result_state = "CANCELLED"
            elif action == "close":
                if expected_state not in {"OPEN", "BLOCKED"}:
                    raise WorkItemLifecycleConflict("WORK_ITEM_STATE_INVALID")
                if active_runs or active_leases:
                    raise WorkItemLifecycleConflict("WORK_ITEM_ACTIVE_RUN")
                if "UNSATISFIED_DEPENDENCY" in report.blockers:
                    raise WorkItemLifecycleConflict("WORK_ITEM_DEPENDENCY_UNMET")
                result_state = "CLOSED"
            else:
                if expected_state not in {"CANCELLED", "CLOSED"}:
                    raise WorkItemLifecycleConflict("WORK_ITEM_STATE_INVALID")
                if active_runs or active_leases or report.blockers:
                    raise WorkItemLifecycleConflict("WORK_ITEM_ACTIVE_RUN" if active_runs or active_leases else "WORK_ITEM_DEPENDENCY_UNMET")
                result_state = "ARCHIVED"
            result_version = expected_state_version + 1
            result_fact_digest = canonical_content_digest(
                "work-item-lifecycle-result", "1.0", {**command_payload, "result_state": result_state, "result_state_version": result_version}
            )
            updated = _mapping(
                self.session.execute(
                    sa.text(
                        "UPDATE work_items SET state = :result_state, state_version = state_version + 1, "
                        "idempotency_operation = 'retire', idempotency_key = :idempotency_key, "
                        "fact_digest = :result_fact_digest, updated_by = :updated_by, updated_at = timezone('utc', now()) "
                        "WHERE tenant_id = :tenant_id AND id = :work_item_id "
                        "AND state = :expected_state AND state_version = :expected_state_version "
                        "RETURNING id, tenant_id, business_session_id, assigned_employee_instance_id, state, state_version, "
                        "deadline, scopes, budget, priority, fact_digest"
                    ),
                    {
                        "result_state": result_state,
                        "idempotency_key": idempotency_key,
                        "result_fact_digest": result_fact_digest,
                        "updated_by": actor.human_id,
                        "tenant_id": actor.tenant_id,
                        "work_item_id": work_item_id,
                        "expected_state": expected_state,
                        "expected_state_version": expected_state_version,
                    },
                )
            )
            if updated is None:
                raise StateVersionConflict("expected WorkItem state version is stale")
            self.session.execute(
                sa.text(
                    "INSERT INTO work_item_lifecycle_commands "
                    "(tenant_id, business_session_id, work_item_id, action, command_digest, idempotency_key, "
                    "expected_state, expected_state_version, result_state, result_state_version, impact_report_digest, "
                    "human_subject_id, employee_subject_id, policy_watermark, relationship_watermark, revocation_watermark, result_fact_digest) "
                    "VALUES (:tenant_id, :session_id, :work_item_id, :action, :command_digest, :idempotency_key, "
                    ":expected_state, :expected_state_version, :result_state, :result_state_version, :impact_report_digest, "
                    ":human_id, :employee_id, :policy_watermark, :relationship_watermark, :revocation_watermark, :result_fact_digest)"
                ),
                {
                    "tenant_id": actor.tenant_id,
                    "session_id": row["business_session_id"],
                    "work_item_id": work_item_id,
                    "action": action,
                    "command_digest": command_digest,
                    "idempotency_key": idempotency_key,
                    "expected_state": expected_state,
                    "expected_state_version": expected_state_version,
                    "result_state": result_state,
                    "result_state_version": result_version,
                    "impact_report_digest": impact_report_digest,
                    "human_id": actor.human_id,
                    "employee_id": actor.employee_id,
                    "policy_watermark": actor.policy_watermark,
                    "relationship_watermark": actor.relationship_watermark,
                    "revocation_watermark": actor.revocation_watermark,
                    "result_fact_digest": result_fact_digest,
                },
            )
            if updated is None:
                raise RuntimeResourceNotFound("WorkItem retire result was not persisted")
            return _work_item(
                {
                    **updated,
                    "dependencies": self._load_work_item_dependencies(actor, work_item_id),
                }
            )

    def _load_work_item_dependencies(
        self, actor: object, work_item_id: UUID
    ) -> tuple[WorkItemDependency, ...]:
        """Load all dependency facts through the same dual-subject visibility fence."""

        principal = actor
        total = int(
            self.session.execute(
                sa.text(
                    "SELECT count(*) FROM work_item_dependencies "
                    "WHERE tenant_id = :tenant_id AND work_item_id = :work_item_id"
                ),
                {"tenant_id": principal.tenant_id, "work_item_id": work_item_id},
            ).scalar_one()
        )
        rows = self.session.execute(
            sa.text(
                "SELECT dependency.id, dependency.tenant_id, dependency.business_session_id, "
                "dependency.work_item_id, dependency.depends_on_work_item_id, "
      "prerequisite.state, (prerequisite.state = 'CLOSED') AS satisfied, "
                "dependency.fact_digest "
                "FROM work_item_dependencies AS dependency "
                "JOIN work_items AS prerequisite "
                "ON prerequisite.tenant_id = dependency.tenant_id "
                "AND prerequisite.business_session_id = dependency.business_session_id "
                "AND prerequisite.id = dependency.depends_on_work_item_id "
                "JOIN business_sessions AS dependency_session "
                "ON dependency_session.tenant_id = dependency.tenant_id "
                "AND dependency_session.id = dependency.business_session_id "
                "JOIN employee_instances AS instance "
                "ON instance.tenant_id = dependency_session.tenant_id "
                "AND instance.employee_subject_id = :employee_id "
                "AND instance.state = 'ACTIVE' "
                "JOIN employee_assignments AS assignment "
                "ON assignment.tenant_id = instance.tenant_id "
                "AND assignment.employee_instance_id = instance.id "
                "AND assignment.human_subject_id = :human_id "
                "AND assignment.state = 'ACTIVE' "
                "WHERE dependency.tenant_id = :tenant_id "
                "AND dependency.work_item_id = :work_item_id "
                "AND dependency_session.created_by_human_id = :human_id "
                "AND dependency_session.authorization_digest = :authorization_digest "
                "AND dependency_session.policy_watermark = :policy_watermark "
                "AND dependency_session.relationship_watermark = :relationship_watermark "
                "AND dependency_session.revocation_watermark = :revocation_watermark "
                "AND dependency_session.user_context_projection_digest = assignment.user_context_projection_digest "
                "AND dependency_session.state = 'OPEN' "
                "AND assignment.authorization_digest = :authorization_digest "
                "AND assignment.policy_watermark = :policy_watermark "
                "AND assignment.relationship_watermark = :relationship_watermark "
                "AND assignment.revocation_watermark = :revocation_watermark "
                "AND (assignment.expires_at IS NULL OR assignment.expires_at > CURRENT_TIMESTAMP) "
                "AND public.runtime_assignment_authority_current(assignment.id) "
                "AND (prerequisite.assigned_employee_instance_id IS NULL "
                "OR prerequisite.assigned_employee_instance_id = instance.id) "
                "ORDER BY dependency.depends_on_work_item_id"
            ),
            {
                "tenant_id": principal.tenant_id,
                "work_item_id": work_item_id,
                "human_id": principal.human_id,
                "employee_id": principal.employee_id,
                "authorization_digest": principal.authorization_digest,
                "policy_watermark": principal.policy_watermark,
                "relationship_watermark": principal.relationship_watermark,
                "revocation_watermark": principal.revocation_watermark,
            },
        ).mappings().all()
        if len(rows) != total:
            raise RuntimeResourceNotFound("work item dependency is not visible")
        return tuple(_work_item_dependency(row) for row in rows)

    def _load_visible_reverse_dependency_digests(
        self, actor: object, work_item_id: UUID
    ) -> tuple[str, ...]:
        """Read reverse edges only when every dependent WorkItem is visible."""

        total = int(
            self.session.execute(
                sa.text(
                    "SELECT count(*) FROM work_item_dependencies "
                    "WHERE tenant_id = :tenant_id AND depends_on_work_item_id = :work_item_id"
                ),
                {"tenant_id": actor.tenant_id, "work_item_id": work_item_id},
            ).scalar_one()
        )
        rows = self.session.execute(
            sa.text(
                "SELECT dependency.fact_digest "
                "FROM work_item_dependencies AS dependency "
                "JOIN work_items AS dependent "
                "ON dependent.tenant_id = dependency.tenant_id "
                "AND dependent.business_session_id = dependency.business_session_id "
                "AND dependent.id = dependency.work_item_id "
                "JOIN business_sessions AS dependency_session "
                "ON dependency_session.tenant_id = dependency.tenant_id "
                "AND dependency_session.id = dependency.business_session_id "
                "JOIN employee_instances AS instance "
                "ON instance.tenant_id = dependency_session.tenant_id "
                "AND instance.employee_subject_id = :employee_id AND instance.state = 'ACTIVE' "
                "JOIN employee_assignments AS assignment "
                "ON assignment.tenant_id = instance.tenant_id "
                "AND assignment.employee_instance_id = instance.id "
                "AND assignment.human_subject_id = :human_id AND assignment.state = 'ACTIVE' "
                "WHERE dependency.tenant_id = :tenant_id "
                "AND dependency.depends_on_work_item_id = :work_item_id "
                "AND dependency_session.created_by_human_id = :human_id "
                "AND dependency_session.state = 'OPEN' "
                "AND dependency_session.authorization_digest = :authorization_digest "
                "AND dependency_session.policy_watermark = :policy_watermark "
                "AND dependency_session.relationship_watermark = :relationship_watermark "
                "AND dependency_session.revocation_watermark = :revocation_watermark "
                "AND dependency_session.user_context_projection_digest = assignment.user_context_projection_digest "
                "AND assignment.authorization_digest = :authorization_digest "
                "AND assignment.policy_watermark = :policy_watermark "
                "AND assignment.relationship_watermark = :relationship_watermark "
                "AND assignment.revocation_watermark = :revocation_watermark "
                "AND (assignment.expires_at IS NULL OR assignment.expires_at > CURRENT_TIMESTAMP) "
                "AND public.runtime_assignment_authority_current(assignment.id) "
                "AND (dependent.assigned_employee_instance_id IS NULL "
                "OR dependent.assigned_employee_instance_id = instance.id) "
                "ORDER BY dependency.work_item_id"
            ),
            {
                "tenant_id": actor.tenant_id,
                "work_item_id": work_item_id,
                "human_id": actor.human_id,
                "employee_id": actor.employee_id,
                "authorization_digest": actor.authorization_digest,
                "policy_watermark": actor.policy_watermark,
                "relationship_watermark": actor.relationship_watermark,
                "revocation_watermark": actor.revocation_watermark,
            },
        ).scalars().all()
        if len(rows) != total:
            raise RuntimeResourceNotFound("reverse WorkItem dependency is not visible")
        return tuple(str(value) for value in rows)

    def _lock_work_item_prerequisites(
        self, actor: object, *, business_session_id: UUID, work_item_id: UUID
    ) -> None:
        """Serialize prerequisite state with Run creation and retire commands."""

        self.session.execute(
            sa.text(
                "SELECT prerequisite.id FROM work_item_dependencies dependency "
                "JOIN work_items prerequisite "
                "ON prerequisite.tenant_id = dependency.tenant_id "
                "AND prerequisite.business_session_id = dependency.business_session_id "
                "AND prerequisite.id = dependency.depends_on_work_item_id "
                "WHERE dependency.tenant_id = :tenant_id "
                "AND dependency.business_session_id = :business_session_id "
                "AND dependency.work_item_id = :work_item_id "
                "FOR UPDATE OF prerequisite"
            ),
            {
                "tenant_id": actor.tenant_id,
                "business_session_id": business_session_id,
                "work_item_id": work_item_id,
            },
        ).all()

    def _insert_work_item_dependencies(
        self,
        actor: object,
        *,
        business_session_id: UUID,
        work_item_id: UUID,
        dependency_ids: tuple[UUID, ...],
    ) -> None:
        for dependency_id in dependency_ids:
            digest = canonical_content_digest(
                "work-item-dependency",
                "1.0",
                {
                    "tenant_id": str(actor.tenant_id),
                    "business_session_id": str(business_session_id),
                    "work_item_id": str(work_item_id),
                    "depends_on_work_item_id": str(dependency_id),
                    "created_by": str(actor.human_id),
                },
            )
            self.session.execute(
                sa.text(
                    "INSERT INTO work_item_dependencies "
                    "(tenant_id, business_session_id, work_item_id, depends_on_work_item_id, created_by, fact_digest) "
                    "VALUES (:tenant_id, :business_session_id, :work_item_id, :dependency_id, :created_by, :fact_digest)"
                ),
                {
                    "tenant_id": actor.tenant_id,
                    "business_session_id": business_session_id,
                    "work_item_id": work_item_id,
                    "dependency_id": dependency_id,
                    "created_by": actor.human_id,
                    "fact_digest": digest,
                },
            )

    def update_work_item(
        self,
        *,
        work_item_id: UUID,
        expected_state_version: int,
        priority: WorkItemPriority | object = _UNSET,
        scopes: frozenset[str] | object = _UNSET,
        budget: Decimal | object = _UNSET,
        assigned_employee_instance_id: UUID | None | object = _UNSET,
        deadline: datetime | object = _UNSET,
        idempotency_key: str,
        principal: object,
        dependency_ids: tuple[UUID, ...] | None = None,
    ) -> WorkItemRecord:
        """Update an unstarted editable WorkItem draft with CAS and replay fencing."""

        if all(value is _UNSET for value in (priority, scopes, budget, assigned_employee_instance_id, deadline)):
            raise InvalidWorkItemUpdate("at least one editable WorkItem field is required")
        if priority is not _UNSET and (priority is None or priority not in {"LOW", "NORMAL", "HIGH", "URGENT"}):
            raise InvalidWorkItemUpdate("work item priority must be LOW, NORMAL, HIGH, or URGENT")
        if scopes is not _UNSET and (scopes is None or not scopes or any(not str(value).strip() for value in scopes)):
            raise InvalidWorkItemUpdate("work item scopes must be non-empty")
        if budget is not _UNSET:
            if budget is None:
                raise InvalidWorkItemUpdate("work item budget must be positive")
            try:
                if Decimal(str(budget)) <= 0:
                    raise InvalidWorkItemUpdate("work item budget must be positive")
            except (ArithmeticError, ValueError) as error:
                raise InvalidWorkItemUpdate("work item budget must be a positive decimal") from error
        if deadline is not _UNSET:
            if deadline is None or not isinstance(deadline, datetime) or deadline.tzinfo is None or deadline.utcoffset() is None:
                raise InvalidWorkItemUpdate("work item deadline must be timezone-aware UTC")
            deadline = deadline.astimezone(UTC)
            if deadline <= datetime.now(UTC):
                raise InvalidWorkItemUpdate("work item deadline must be in the future")
        if dependency_ids is not None:
            raise UnsupportedWorkItemMutation(
                "dependency replacement/removal requires a versioned relation ADR"
            )
        with self.transaction(principal) as actor:
            self.lock_idempotency(actor.tenant_id, "work-item-update", idempotency_key)
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT item.id, item.tenant_id, item.business_session_id, "
                        "item.assigned_employee_instance_id, item.state, item.state_version, "
                        "item.deadline, item.scopes, item.budget, item.priority, item.fact_digest, "
                        "item.work_item_key, item.idempotency_operation, item.idempotency_key "
                        "FROM work_items AS item "
                        "JOIN business_sessions AS session ON session.tenant_id = item.tenant_id "
                        "AND session.id = item.business_session_id "
                        "JOIN employee_instances AS instance ON instance.tenant_id = session.tenant_id "
                        "AND instance.employee_subject_id = :employee_id AND instance.state = 'ACTIVE' "
                        "JOIN employee_assignments AS assignment ON assignment.tenant_id = instance.tenant_id "
                        "AND assignment.employee_instance_id = instance.id "
                        "AND assignment.human_subject_id = :human_id AND assignment.state = 'ACTIVE' "
                        "WHERE item.tenant_id = :tenant_id AND item.id = :work_item_id "
                        "AND session.created_by_human_id = :human_id AND session.state = 'OPEN' "
                        "AND session.authorization_digest = :authorization_digest "
                        "AND session.policy_watermark = :policy_watermark "
                        "AND session.relationship_watermark = :relationship_watermark "
                        "AND session.revocation_watermark = :revocation_watermark "
                        "AND session.user_context_projection_digest = assignment.user_context_projection_digest "
                        "AND assignment.authorization_digest = :authorization_digest "
                        "AND assignment.policy_watermark = :policy_watermark "
                        "AND assignment.relationship_watermark = :relationship_watermark "
                        "AND assignment.revocation_watermark = :revocation_watermark "
                        "AND (assignment.expires_at IS NULL OR assignment.expires_at > CURRENT_TIMESTAMP) "
                        "AND public.runtime_assignment_authority_current(assignment.id) "
                        "AND (:assignment_change OR item.assigned_employee_instance_id IS NULL "
                        "OR item.assigned_employee_instance_id = instance.id) "
                        "FOR UPDATE"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "work_item_id": work_item_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                        "assignment_change": assigned_employee_instance_id is not _UNSET,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("work item is not visible")
            if row["idempotency_operation"] == "update" and row["idempotency_key"] == idempotency_key:
                requested_values = {
                    "priority": priority,
                    "scopes": scopes,
                    "budget": budget,
                    "assigned_employee_instance_id": assigned_employee_instance_id,
                    "deadline": deadline,
                }
                current_values = {
                    "priority": row["priority"],
                    "scopes": frozenset(str(value) for value in row["scopes"]),
                    "budget": Decimal(str(row["budget"])),
                    "assigned_employee_instance_id": row["assigned_employee_instance_id"],
                    "deadline": row["deadline"].astimezone(UTC),
                }
                if any(
                    requested is not _UNSET
                    and (requested if key != "assigned_employee_instance_id" else (None if requested is None else str(requested)))
                    != (current if key != "assigned_employee_instance_id" else (None if current is None else str(current)))
                    for key, requested in requested_values.items()
                    for current in [current_values[key]]
                ):
                    raise RuntimeIdempotencyConflict("work item update key has different content")
                return _work_item(
                    {
                        **row,
                        "dependencies": self._load_work_item_dependencies(actor, work_item_id),
                    }
                )
            if _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT 1 FROM employee_runs AS existing_run "
                        "WHERE existing_run.tenant_id = :tenant_id "
                        "AND existing_run.work_item_id = :work_item_id LIMIT 1"
                    ),
                    {"tenant_id": actor.tenant_id, "work_item_id": work_item_id},
                )
            ) is not None:
                raise InvalidWorkItemUpdate("WorkItem cannot be edited after a Run exists")
            if row["state"] != "OPEN":
                raise RuntimeRepositoryAuthorityError("only OPEN WorkItems may be updated")
            if int(row["state_version"]) != expected_state_version:
                raise StateVersionConflict("expected WorkItem state version is stale")
            next_priority = row["priority"] if priority is _UNSET else priority
            next_scopes = frozenset(str(value) for value in row["scopes"]) if scopes is _UNSET else frozenset(str(value) for value in scopes)
            next_budget = Decimal(str(row["budget"])) if budget is _UNSET else Decimal(str(budget))
            next_assignee = row["assigned_employee_instance_id"] if assigned_employee_instance_id is _UNSET else assigned_employee_instance_id
            next_deadline = row["deadline"].astimezone(UTC) if deadline is _UNSET else deadline
            if next_deadline <= datetime.now(UTC):
                raise InvalidWorkItemUpdate("work item deadline must be in the future")
            if assigned_employee_instance_id is not _UNSET and assigned_employee_instance_id is not None:
                target = _mapping(
                    self.session.execute(
                        sa.text(
                            "SELECT instance.id FROM employee_instances AS instance "
                            "JOIN employee_assignments AS target_assignment "
                            "ON target_assignment.tenant_id = instance.tenant_id "
                            "AND target_assignment.employee_instance_id = instance.id "
                            "AND target_assignment.human_subject_id = :human_id "
                            "AND target_assignment.state = 'ACTIVE' "
                            "AND target_assignment.authorization_digest = :authorization_digest "
                            "AND target_assignment.policy_watermark = :policy_watermark "
                            "AND target_assignment.relationship_watermark = :relationship_watermark "
                            "AND target_assignment.revocation_watermark = :revocation_watermark "
                            "AND (target_assignment.expires_at IS NULL OR target_assignment.expires_at > CURRENT_TIMESTAMP) "
                            "AND public.runtime_assignment_authority_current(target_assignment.id) "
                            "WHERE instance.tenant_id = :tenant_id AND instance.id = :assignee "
                            "AND instance.state = 'ACTIVE'"
                        ),
                        {
                            "tenant_id": actor.tenant_id,
                            "assignee": assigned_employee_instance_id,
                            "human_id": actor.human_id,
                            "authorization_digest": actor.authorization_digest,
                            "policy_watermark": actor.policy_watermark,
                            "relationship_watermark": actor.relationship_watermark,
                            "revocation_watermark": actor.revocation_watermark,
                        },
                    )
                )
                if target is None:
                    raise RuntimeRepositoryAuthorityError("target assignee is not currently authorized")
            dependency_ids_for_digest = tuple(
                str(dep.depends_on_work_item_id)
                for dep in self._load_work_item_dependencies(actor, work_item_id)
            )
            digest = canonical_content_digest(
                "work-item",
                "1.1",
                {
                    "id": str(work_item_id),
                    "business_session_id": str(row["business_session_id"]),
                    "work_item_key": str(row["work_item_key"]),
                    "scopes": sorted(next_scopes),
                    "budget": str(next_budget),
                    "deadline": next_deadline,
                    "assigned_employee_instance_id": None if next_assignee is None else str(next_assignee),
                    "priority": next_priority,
                    "dependencies": dependency_ids_for_digest,
                },
            )
            updated = _mapping(
                self.session.execute(
                    sa.text(
                        "UPDATE work_items SET scopes = CAST(:scopes AS jsonb), budget = :budget, "
                        "assigned_employee_instance_id = :assigned_employee_instance_id, deadline = :deadline, "
                        "priority = :priority, state_version = state_version + 1, "
                        "idempotency_operation = 'update', idempotency_key = :idempotency_key, "
                        "fact_digest = :fact_digest, updated_by = :updated_by, updated_at = timezone('utc', now()) "
                        "WHERE tenant_id = :tenant_id AND id = :work_item_id "
                        "AND state = 'OPEN' AND state_version = :expected_state_version "
                        "AND :deadline > timezone('utc', now()) "
                        "AND NOT EXISTS ("
                        "SELECT 1 FROM employee_runs AS existing_run "
                        "WHERE existing_run.tenant_id = work_items.tenant_id "
                        "AND existing_run.work_item_id = work_items.id"
                        ") "
                        "RETURNING id, tenant_id, business_session_id, assigned_employee_instance_id, "
                        "state, state_version, deadline, scopes, budget, priority, fact_digest"
                    ),
                    {
                        "scopes": json.dumps(sorted(next_scopes)),
                        "budget": next_budget,
                        "assigned_employee_instance_id": next_assignee,
                        "deadline": next_deadline,
                        "priority": next_priority,
                        "idempotency_key": idempotency_key,
                        "fact_digest": digest,
                        "updated_by": actor.human_id,
                        "tenant_id": actor.tenant_id,
                        "work_item_id": work_item_id,
                        "expected_state_version": expected_state_version,
                    },
                )
            )
            if updated is None:
                current = _mapping(
                    self.session.execute(
                        sa.text(
                            "SELECT item.state, item.state_version, item.deadline, "
                            "EXISTS (SELECT 1 FROM employee_runs AS existing_run "
                            "WHERE existing_run.tenant_id = item.tenant_id "
                            "AND existing_run.work_item_id = item.id) AS has_run "
                            "FROM work_items AS item "
                            "WHERE item.tenant_id = :tenant_id AND item.id = :work_item_id"
                        ),
                        {
                            "tenant_id": actor.tenant_id,
                            "work_item_id": work_item_id,
                        },
                    )
                )
                if current is not None and bool(current["has_run"]):
                    raise InvalidWorkItemUpdate("WorkItem cannot be edited after a Run exists")
                if current is not None and current["deadline"].astimezone(UTC) <= datetime.now(UTC):
                    raise InvalidWorkItemUpdate("work item deadline must be in the future")
                raise StateVersionConflict("expected WorkItem state version is stale")
            return _work_item(
                {
                    **updated,
                    "dependencies": self._load_work_item_dependencies(actor, work_item_id),
                }
            )

    def create_run(
        self,
        *,
        run_key: str,
        business_session_id: UUID,
        work_item_id: UUID,
        employee_instance_id: UUID,
        employee_version_id: UUID,
        employee_version_digest: str,
        assignment_id: UUID,
        assignment_digest: str,
        ontology_digest: str,
        model_policy_digest: str,
        knowledge_policy_digest: str,
        memory_policy_digest: str,
        capability_catalog_digest: str,
        configuration_digest: str,
        scopes: frozenset[str],
        budget: Decimal | int,
        deadline: datetime,
        idempotency_key: str,
        principal: object,
    ) -> EmployeeRun:
        if not scopes or Decimal(str(budget)) <= 0:
            raise ValueError("Run scope and budget must be non-empty/positive")
        with self.transaction(principal) as actor:
            self._lock_work_item_prerequisites(
                actor,
                business_session_id=business_session_id,
                work_item_id=work_item_id,
            )
            dependencies = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT i.employee_subject_id, i.employee_id, v.id AS version_id, "
                        "v.digest AS version_digest, a.id AS assignment_id, a.digest AS assignment_digest "
                        "FROM employee_instances i "
                        "JOIN employee_versions v ON v.tenant_id = i.tenant_id "
                        " AND v.id = i.employee_version_id AND v.digest = i.employee_version_digest "
                        "JOIN employee_assignments a ON a.tenant_id = i.tenant_id "
                        " AND a.employee_instance_id = i.id "
                        "JOIN work_items w ON w.tenant_id = i.tenant_id AND w.id = :work_item_id "
                        "JOIN business_sessions s ON s.tenant_id = w.tenant_id "
                        " AND s.id = w.business_session_id "
                        "WHERE i.tenant_id = :tenant_id AND i.id = :instance_id "
                        "AND i.employee_subject_id = :employee_subject_id AND i.state = 'ACTIVE' "
                        "AND v.id = :version_id AND v.digest = :version_digest AND v.state = 'PUBLISHED' "
                        "AND v.model_policy_digest = :model_digest "
                        "AND v.knowledge_policy_digest = :knowledge_digest "
                        "AND v.memory_policy_digest = :memory_digest "
                        "AND v.capability_catalog_digest = :catalog_digest "
                        "AND v.capabilities @> CAST(:scopes AS jsonb) "
                        "AND a.id = :assignment_id AND a.digest = :assignment_digest "
                        "AND a.human_subject_id = :human_id AND a.state = 'ACTIVE' "
                        "AND a.authorization_digest = :authorization_digest "
                        "AND a.policy_watermark = :policy_watermark "
                        "AND a.relationship_watermark = :relationship_watermark "
                        "AND a.revocation_watermark = :revocation_watermark "
                        "AND (a.expires_at IS NULL OR a.expires_at > timezone('utc', now())) "
                        "AND public.runtime_assignment_authority_current(a.id) "
                        "AND s.id = :session_id AND s.created_by_human_id = :human_id "
                        "AND s.user_context_projection_digest = a.user_context_projection_digest "
                        "AND s.authorization_digest = :authorization_digest "
                        "AND s.policy_watermark = :policy_watermark "
                        "AND s.relationship_watermark = :relationship_watermark "
                        "AND s.revocation_watermark = :revocation_watermark "
                        "AND s.state = 'OPEN' AND w.state IN ('OPEN', 'IN_PROGRESS') "
                        "AND NOT EXISTS ("
                        "SELECT 1 FROM work_item_dependencies dependency "
                        "JOIN work_items prerequisite "
                        "ON prerequisite.tenant_id = dependency.tenant_id "
                        "AND prerequisite.business_session_id = dependency.business_session_id "
                        "AND prerequisite.id = dependency.depends_on_work_item_id "
                        "WHERE dependency.tenant_id = w.tenant_id "
                        "AND dependency.business_session_id = w.business_session_id "
                        "AND dependency.work_item_id = w.id "
                        "AND prerequisite.state <> 'CLOSED'"
                        ") "
                        "AND w.assigned_employee_instance_id = i.id "
                        "AND w.scopes @> CAST(:scopes AS jsonb) AND w.budget >= :budget "
                        "AND w.deadline >= :deadline"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "session_id": business_session_id,
                        "work_item_id": work_item_id,
                        "instance_id": employee_instance_id,
                        "employee_subject_id": actor.employee_id,
                        "version_id": employee_version_id,
                        "version_digest": employee_version_digest,
                        "model_digest": model_policy_digest,
                        "knowledge_digest": knowledge_policy_digest,
                        "memory_digest": memory_policy_digest,
                        "catalog_digest": capability_catalog_digest,
                        "assignment_id": assignment_id,
                        "assignment_digest": assignment_digest,
                        "human_id": actor.human_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                        "scopes": json.dumps(sorted(scopes)),
                        "budget": budget,
                        "deadline": deadline,
                    },
                )
            )
            if dependencies is None:
                unmet_dependency = self.session.execute(
                    sa.text(
                        "SELECT 1 FROM work_item_dependencies dependency "
                        "JOIN work_items prerequisite ON prerequisite.tenant_id = dependency.tenant_id "
                        "AND prerequisite.business_session_id = dependency.business_session_id "
                        "AND prerequisite.id = dependency.depends_on_work_item_id "
                        "WHERE dependency.tenant_id = :tenant_id "
                        "AND dependency.business_session_id = :session_id "
                        "AND dependency.work_item_id = :work_item_id "
                        "AND prerequisite.state <> 'CLOSED' LIMIT 1"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "session_id": business_session_id,
                        "work_item_id": work_item_id,
                    },
                ).first()
                if unmet_dependency is not None:
                    raise WorkItemLifecycleConflict("WORK_ITEM_DEPENDENCY_UNMET")
                raise ArtifactDependencyMismatch(
                    "Run WorkItem assigned instance, employee version capability, or assignment dependency is not current and exact"
                )
            self.lock_idempotency(actor.tenant_id, "employee-run", idempotency_key)
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT {_RUN_COLUMNS} FROM employee_runs WHERE tenant_id = :tenant_id "
                        "AND idempotency_operation = 'create' AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                replay = _run(existing)
                if (
                    str(existing["run_key"]),
                    replay.business_session_id,
                    replay.work_item_id,
                    UUID(str(existing["employee_instance_id"])),
                    UUID(str(existing["employee_version_id"])),
                    replay.employee_version_digest,
                    UUID(str(existing["assignment_id"])),
                    replay.assignment_digest,
                    replay.ontology_digest,
                    replay.model_policy_digest,
                    replay.knowledge_policy_digest,
                    replay.memory_policy_digest,
                    replay.capability_catalog_digest,
                    replay.configuration_digest,
                    replay.scopes,
                    replay.budget,
                    replay.deadline,
                ) != (
                    run_key,
                    business_session_id,
                    work_item_id,
                    employee_instance_id,
                    employee_version_id,
                    employee_version_digest,
                    assignment_id,
                    assignment_digest,
                    ontology_digest,
                    model_policy_digest,
                    knowledge_policy_digest,
                    memory_policy_digest,
                    capability_catalog_digest,
                    configuration_digest,
                    scopes,
                    Decimal(str(budget)),
                    deadline,
                ):
                    raise RuntimeIdempotencyConflict(
                        "employee run key has different content"
                    )
                return replay
            identifier = uuid4()
            fact_digest = canonical_content_digest(
                "employee-run-dependencies",
                "1.0",
                {
                    "run_id": str(identifier),
                    "employee_version_digest": employee_version_digest,
                    "assignment_digest": assignment_digest,
                    "ontology_digest": ontology_digest,
                    "model_policy_digest": model_policy_digest,
                    "knowledge_policy_digest": knowledge_policy_digest,
                    "memory_policy_digest": memory_policy_digest,
                    "capability_catalog_digest": capability_catalog_digest,
                    "authorization_digest": actor.authorization_digest,
                    "configuration_digest": configuration_digest,
                    "policy_watermark": actor.policy_watermark,
                    "relationship_watermark": actor.relationship_watermark,
                    "revocation_watermark": actor.revocation_watermark,
                },
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO employee_runs "
                        "(id, tenant_id, natural_key, run_key, business_session_id, work_item_id, "
                        "human_subject_id, employee_subject_id, employee_instance_id, employee_version_id, "
                        "employee_version_digest, assignment_id, assignment_digest, ontology_digest, "
                        "model_policy_digest, knowledge_policy_digest, memory_policy_digest, "
                        "capability_catalog_digest, authorization_digest, configuration_digest, "
                        "policy_watermark, relationship_watermark, revocation_watermark, state, state_version, "
                        "lease_epoch, scopes, budget, deadline, delegation_chain, delegation_depth, "
                        "max_delegation_depth, idempotency_operation, idempotency_key, fact_digest, "
                        "created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :natural_key, :run_key, :session_id, :work_item_id, :human_id, "
                        ":employee_subject_id, :instance_id, :version_id, :version_digest, :assignment_id, "
                        ":assignment_digest, :ontology_digest, :model_digest, :knowledge_digest, :memory_digest, "
                        ":catalog_digest, :authorization_digest, :configuration_digest, :policy_watermark, "
                        ":relationship_watermark, :revocation_watermark, 'PENDING', 0, 0, CAST(:scopes AS jsonb), "
                        ":budget, :deadline, '[]'::jsonb, 0, 4, 'create', :idempotency_key, :fact_digest, "
                        ":human_id, :human_id) "
                        f"RETURNING {_RUN_COLUMNS}"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": run_key,
                        "run_key": run_key,
                        "session_id": business_session_id,
                        "work_item_id": work_item_id,
                        "human_id": actor.human_id,
                        "employee_subject_id": actor.employee_id,
                        "instance_id": employee_instance_id,
                        "version_id": employee_version_id,
                        "version_digest": employee_version_digest,
                        "assignment_id": assignment_id,
                        "assignment_digest": assignment_digest,
                        "ontology_digest": ontology_digest,
                        "model_digest": model_policy_digest,
                        "knowledge_digest": knowledge_policy_digest,
                        "memory_digest": memory_policy_digest,
                        "catalog_digest": capability_catalog_digest,
                        "authorization_digest": actor.authorization_digest,
                        "configuration_digest": configuration_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                        "scopes": json.dumps(sorted(scopes)),
                        "budget": budget,
                        "deadline": deadline,
                        "idempotency_key": idempotency_key,
                        "fact_digest": fact_digest,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("employee run was not persisted")
            return _run(row)

    def get_run(self, run_id: UUID, principal: object) -> EmployeeRun:
        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT {_RUN_COLUMNS} FROM employee_runs "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {"tenant_id": actor.tenant_id, "id": run_id},
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("employee run is not visible")
            return _run(row)

    def get_runtime_command(
        self, run_id: UUID, idempotency_key: str, principal: object
    ) -> RuntimeCommandRecord:
        """Read one immutable command under the owning Run's dual-subject fence."""

        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT command.id, command.tenant_id, command.run_id, "
                        "command.kind, command.expected_state_version, "
                        "command.result_state_version, command.result_state, "
                        "command.lease_epoch, command.command_digest, "
                        "command.idempotency_key, command.created_by AS executor_human_id, "
                        "run.employee_subject_id AS executor_employee_id, command.created_at "
                        "FROM runtime_commands AS command "
                        "JOIN employee_runs AS run ON run.tenant_id = command.tenant_id "
                        "AND run.id = command.run_id "
                        "WHERE command.tenant_id = :tenant_id "
                        "AND command.run_id = :run_id "
                        "AND command.idempotency_key = :idempotency_key "
                        "AND run.human_subject_id = :human_id "
                        "AND run.employee_subject_id = :employee_id "
                        "AND run.authorization_digest = :authorization_digest "
                        "AND run.policy_watermark = :policy_watermark "
                        "AND run.relationship_watermark = :relationship_watermark "
                        "AND run.revocation_watermark = :revocation_watermark"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "idempotency_key": idempotency_key,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("runtime command is not visible")
            return _runtime_command_record(row)

    def list_dead_letter_queue(
        self, *, principal: object, limit: int = 100
    ) -> tuple[DeadLetterQueueRecord, ...]:
        """Read redacted DLQ facts through the current Run dual-subject fence.

        DLQ rows do not carry human/employee subjects themselves.  The inner
        joins to the Inbox's Run and the current Runtime dependency digests
        make the Run the authorization owner; orphaned or non-Run events are
        intentionally invisible rather than falling back to tenant-only reads.
        """

        if not 1 <= limit <= 100:
            raise ValueError("DLQ limit must be between 1 and 100")
        with self.transaction(principal) as actor:
            rows = self.session.execute(
                sa.text(
                    "SELECT dlq.dlq_event_id, dlq.tenant_id, dlq.inbox_event_id, "
                    "dlq.event_id, dlq.event_type, inbox.run_id, inbox.causation_id, "
                    "inbox.correlation_id, inbox.lease_id, inbox.lease_epoch, "
                    "inbox.stream, inbox.stream_sequence, dlq.redacted_payload, "
                    "dlq.failure_code, dlq.diagnostic_metadata, dlq.attempt_count, "
                    "dlq.status, dlq.replay_count, dlq.last_replay_id, dlq.created_at, "
                    "dlq.replayed_at, dlq.acknowledged_at "
                    "FROM event_dead_letter_queue AS dlq "
                    "JOIN event_inbox AS inbox ON inbox.tenant_id = dlq.tenant_id "
                    "AND inbox.inbox_event_id = dlq.inbox_event_id "
                    "JOIN employee_runs AS run ON run.tenant_id = inbox.tenant_id "
                    "AND run.id = inbox.run_id "
                    "WHERE dlq.tenant_id = :tenant_id "
                    "AND run.human_subject_id = :human_id "
                    "AND run.employee_subject_id = :employee_id "
                    "AND run.authorization_digest = :authorization_digest "
                    "AND run.policy_watermark = :policy_watermark "
                    "AND run.relationship_watermark = :relationship_watermark "
                    "AND run.revocation_watermark = :revocation_watermark "
                    "ORDER BY dlq.created_at DESC, dlq.dlq_event_id DESC LIMIT :limit"
                ),
                {
                    "tenant_id": actor.tenant_id,
                    "human_id": actor.human_id,
                    "employee_id": actor.employee_id,
                    "authorization_digest": actor.authorization_digest,
                    "policy_watermark": actor.policy_watermark,
                    "relationship_watermark": actor.relationship_watermark,
                    "revocation_watermark": actor.revocation_watermark,
                    "limit": limit,
                },
            ).mappings().all()
            return tuple(_dead_letter_queue_record(row) for row in rows)

    def open_host_session(
        self,
        *,
        business_session_id: UUID,
        host: str,
        host_version: str,
        connector_instance_id: UUID,
        ttl: timedelta,
        idempotency_key: str,
        principal: object,
    ) -> HostSession:
        if ttl <= timedelta(0):
            raise ValueError("host session TTL must be positive")
        with self.transaction(principal) as actor:
            self.lock_idempotency(actor.tenant_id, "host-session", idempotency_key)
            authority = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT s.id FROM business_sessions s JOIN employee_instances i "
                        "ON i.tenant_id = s.tenant_id AND i.employee_subject_id = :employee_id "
                        "AND i.state = 'ACTIVE' JOIN employee_assignments a ON a.tenant_id = i.tenant_id "
                        "AND a.employee_instance_id = i.id AND a.human_subject_id = :human_id "
                        "AND a.state = 'ACTIVE' WHERE s.tenant_id = :tenant_id AND s.id = :session_id "
                        "AND s.created_by_human_id = :human_id AND s.authorization_digest = :authorization_digest "
                        "AND s.user_context_projection_digest = a.user_context_projection_digest "
                        "AND s.policy_watermark = :policy_watermark "
                        "AND s.relationship_watermark = :relationship_watermark "
                        "AND s.revocation_watermark = :revocation_watermark AND s.state = 'OPEN' "
                        "AND a.authorization_digest = :authorization_digest "
                        "AND a.policy_watermark = :policy_watermark "
                        "AND a.relationship_watermark = :relationship_watermark "
                        "AND a.revocation_watermark = :revocation_watermark "
                        "AND (a.expires_at IS NULL OR a.expires_at > timezone('utc', now())) "
                        "AND public.runtime_assignment_authority_current(a.id) LIMIT 1"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "session_id": business_session_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if authority is None:
                raise RuntimeRepositoryAuthorityError(
                    "host authority does not own the BusinessSession"
                )
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, business_session_id, host, host_version, "
                        "connector_instance_id, opened_at, expires_at FROM host_sessions "
                        "WHERE tenant_id = :tenant_id AND idempotency_operation = 'open' "
                        "AND idempotency_key = :key AND human_subject_id = :human_id "
                        "AND employee_subject_id = :employee_id"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "key": idempotency_key,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                    },
                )
            )
            if existing is not None:
                replay = _host_session(existing)
                if (
                    replay.business_session_id,
                    replay.host,
                    replay.host_version,
                    replay.connector_instance_id,
                    replay.expires_at - replay.opened_at,
                ) != (
                    business_session_id,
                    host,
                    host_version,
                    connector_instance_id,
                    ttl,
                ):
                    raise RuntimeIdempotencyConflict(
                        "host session key has different content"
                    )
                return replay
            now = self.session.execute(sa.text("SELECT CURRENT_TIMESTAMP")).scalar_one()  # type: ignore[attr-defined]
            expires_at = now + ttl
            identifier = uuid4()
            fact_digest = canonical_content_digest(
                "host-session",
                "1.0",
                {
                    "id": str(identifier),
                    "business_session_id": str(business_session_id),
                    "host": host,
                    "host_version": host_version,
                    "connector_instance_id": str(connector_instance_id),
                    "expires_at": expires_at,
                },
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO host_sessions "
                        "(id, tenant_id, natural_key, business_session_id, human_subject_id, employee_subject_id, "
                        "authorization_digest, policy_watermark, relationship_watermark, revocation_watermark, "
                        "host_session_key, host, "
                        "host_version, connector_instance_id, state, state_version, opened_at, expires_at, "
                        "idempotency_operation, idempotency_key, fact_digest, created_by, updated_by) "
                        "VALUES (:id, :tenant_id, :natural_key, :session_id, :human_id, :employee_id, "
                        ":authorization_digest, :policy_watermark, :relationship_watermark, :revocation_watermark, "
                        ":host_key, :host, :host_version, "
                        ":connector_id, 'ACTIVE', 0, :opened_at, :expires_at, 'open', :idempotency_key, "
                        ":digest, :actor, :actor) RETURNING id, tenant_id, business_session_id, host, "
                        "host_version, connector_instance_id, opened_at, expires_at"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": f"{connector_instance_id}:{idempotency_key}",
                        "session_id": business_session_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                        "host_key": idempotency_key,
                        "host": host,
                        "host_version": host_version,
                        "connector_id": connector_instance_id,
                        "opened_at": now,
                        "expires_at": expires_at,
                        "idempotency_key": idempotency_key,
                        "digest": fact_digest,
                        "actor": actor.human_id,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("host session was not persisted")
            return _host_session(row)

    def get_host_session(self, host_session_id: UUID, principal: object) -> HostSession:
        """Read one HostSession after tenant and dual-subject re-authorization."""

        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, business_session_id, host, host_version, "
                        "connector_instance_id, opened_at, expires_at "
                        "FROM host_sessions WHERE tenant_id = :tenant_id AND id = :id "
                        "AND human_subject_id = :human_id AND employee_subject_id = :employee_id "
                        "AND authorization_digest = :authorization_digest "
                        "AND policy_watermark = :policy_watermark "
                        "AND relationship_watermark = :relationship_watermark "
                        "AND revocation_watermark = :revocation_watermark"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "id": host_session_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("host session is not visible")
            return _host_session(row)

    def get_lease(self, run_id: UUID, principal: object) -> LeaseToken:
        """Read the current lease only through the Run's dual-subject authority."""

        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT lease.id, lease.run_id, lease.host_session_id, lease.epoch, "
                        "lease.issued_at, lease.expires_at "
                        "FROM execution_leases AS lease "
                        "JOIN employee_runs AS run ON run.tenant_id = lease.tenant_id "
                        "AND run.id = lease.run_id "
                        "JOIN host_sessions AS host ON host.tenant_id = lease.tenant_id "
                        "AND host.id = lease.host_session_id "
                        "JOIN business_sessions AS session ON session.tenant_id = run.tenant_id "
                        "AND session.id = run.business_session_id "
                        "JOIN employee_assignments AS assignment ON assignment.tenant_id = run.tenant_id "
                        "AND assignment.id = run.assignment_id "
                        "AND assignment.digest = run.assignment_digest "
                        "WHERE lease.tenant_id = :tenant_id AND lease.run_id = :run_id "
                        "AND lease.revoked_at IS NULL AND lease.epoch = run.lease_epoch "
                        "AND run.human_subject_id = :human_id "
                        "AND run.employee_subject_id = :employee_id "
                        "AND run.authorization_digest = :authorization_digest "
                        "AND run.policy_watermark = :policy_watermark "
                        "AND run.relationship_watermark = :relationship_watermark "
                        "AND run.revocation_watermark = :revocation_watermark "
                        "AND host.human_subject_id = :human_id "
                        "AND host.employee_subject_id = :employee_id "
                        "AND host.authorization_digest = :authorization_digest "
                        "AND host.policy_watermark = :policy_watermark "
                        "AND host.relationship_watermark = :relationship_watermark "
                        "AND host.revocation_watermark = :revocation_watermark "
                        "AND session.state = 'OPEN' "
                        "AND session.created_by_human_id = :human_id "
                        "AND session.user_context_projection_digest = assignment.user_context_projection_digest "
                        "AND session.authorization_digest = :authorization_digest "
                        "AND session.policy_watermark = :policy_watermark "
                        "AND session.relationship_watermark = :relationship_watermark "
                        "AND session.revocation_watermark = :revocation_watermark "
                        "AND public.runtime_assignment_authority_current(assignment.id)"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("execution lease is not visible")
            return _lease(row)

    def list_leases(
        self, run_id: UUID, principal: object
    ) -> tuple[LeaseToken, ...]:
        """Read immutable lease history under the same current authority fence."""

        with self.transaction(principal) as actor:
            rows = self.session.execute(
                sa.text(
                    "SELECT lease.id, lease.run_id, lease.host_session_id, lease.epoch, "
                    "lease.issued_at, lease.expires_at "
                    "FROM execution_leases AS lease "
                    "JOIN employee_runs AS run ON run.tenant_id = lease.tenant_id "
                    "AND run.id = lease.run_id "
                    "JOIN host_sessions AS host ON host.tenant_id = lease.tenant_id "
                    "AND host.id = lease.host_session_id "
                    "JOIN business_sessions AS session ON session.tenant_id = run.tenant_id "
                    "AND session.id = run.business_session_id "
                    "JOIN employee_assignments AS assignment ON assignment.tenant_id = run.tenant_id "
                    "AND assignment.id = run.assignment_id "
                    "AND assignment.digest = run.assignment_digest "
                    "WHERE lease.tenant_id = :tenant_id AND lease.run_id = :run_id "
                    "AND run.human_subject_id = :human_id "
                    "AND run.employee_subject_id = :employee_id "
                    "AND run.authorization_digest = :authorization_digest "
                    "AND run.policy_watermark = :policy_watermark "
                    "AND run.relationship_watermark = :relationship_watermark "
                    "AND run.revocation_watermark = :revocation_watermark "
                    "AND host.human_subject_id = :human_id "
                    "AND host.employee_subject_id = :employee_id "
                    "AND host.authorization_digest = :authorization_digest "
                    "AND host.policy_watermark = :policy_watermark "
                    "AND host.relationship_watermark = :relationship_watermark "
                    "AND host.revocation_watermark = :revocation_watermark "
                    "AND session.state = 'OPEN' "
                    "AND session.created_by_human_id = :human_id "
                    "AND session.user_context_projection_digest = assignment.user_context_projection_digest "
                    "AND session.authorization_digest = :authorization_digest "
                    "AND session.policy_watermark = :policy_watermark "
                    "AND session.relationship_watermark = :relationship_watermark "
                    "AND session.revocation_watermark = :revocation_watermark "
                    "AND public.runtime_assignment_authority_current(assignment.id) "
                    "ORDER BY lease.epoch ASC"
                ),
                {
                    "tenant_id": actor.tenant_id,
                    "run_id": run_id,
                    "human_id": actor.human_id,
                    "employee_id": actor.employee_id,
                    "authorization_digest": actor.authorization_digest,
                    "policy_watermark": actor.policy_watermark,
                    "relationship_watermark": actor.relationship_watermark,
                    "revocation_watermark": actor.revocation_watermark,
                },
            ).mappings().all()
            if not rows:
                raise RuntimeResourceNotFound("execution lease history is not visible")
            return tuple(_lease(row) for row in rows)

    def get_checkpoint(
        self, run_id: UUID, sequence: int, principal: object
    ) -> RunCheckpoint:
        """Read one immutable checkpoint through the owning Run authority."""

        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT checkpoint.id, checkpoint.tenant_id, checkpoint.run_id, "
                        "checkpoint.sequence, checkpoint.state_ref, checkpoint.state_digest, "
                        "checkpoint.employee_version_digest, checkpoint.authorization_digest, "
                        "checkpoint.created_at FROM checkpoints AS checkpoint "
                        "JOIN employee_runs AS run ON run.tenant_id = checkpoint.tenant_id "
                        "AND run.id = checkpoint.run_id "
                        "WHERE checkpoint.tenant_id = :tenant_id "
                        "AND checkpoint.run_id = :run_id AND checkpoint.sequence = :sequence "
                        "AND run.human_subject_id = :human_id "
                        "AND run.employee_subject_id = :employee_id "
                        "AND run.authorization_digest = :authorization_digest "
                        "AND run.policy_watermark = :policy_watermark "
                        "AND run.relationship_watermark = :relationship_watermark "
                        "AND run.revocation_watermark = :revocation_watermark"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "sequence": sequence,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("run checkpoint is not visible")
            return _checkpoint(row)

    def list_checkpoints(
        self, run_id: UUID, principal: object
    ) -> tuple[RunCheckpoint, ...]:
        """List immutable checkpoint references after Run visibility is rechecked."""

        with self.transaction(principal) as actor:
            rows = self.session.execute(
                sa.text(
                    "SELECT checkpoint.id, checkpoint.tenant_id, checkpoint.run_id, "
                    "checkpoint.sequence, checkpoint.state_ref, checkpoint.state_digest, "
                    "checkpoint.employee_version_digest, checkpoint.authorization_digest, "
                    "checkpoint.created_at FROM employee_runs AS run "
                    "LEFT JOIN checkpoints AS checkpoint ON checkpoint.tenant_id = run.tenant_id "
                    "AND checkpoint.run_id = run.id "
                    "WHERE run.tenant_id = :tenant_id AND run.id = :run_id "
                    "AND run.human_subject_id = :human_id "
                    "AND run.employee_subject_id = :employee_id "
                    "AND run.authorization_digest = :authorization_digest "
                    "AND run.policy_watermark = :policy_watermark "
                    "AND run.relationship_watermark = :relationship_watermark "
                    "AND run.revocation_watermark = :revocation_watermark "
                    "ORDER BY checkpoint.sequence ASC"
                ),
                {
                    "tenant_id": actor.tenant_id,
                    "run_id": run_id,
                    "human_id": actor.human_id,
                    "employee_id": actor.employee_id,
                    "authorization_digest": actor.authorization_digest,
                    "policy_watermark": actor.policy_watermark,
                    "relationship_watermark": actor.relationship_watermark,
                    "revocation_watermark": actor.revocation_watermark,
                },
            ).mappings().all()
            if not rows:
                raise RuntimeResourceNotFound("employee run is not visible")
            return tuple(_checkpoint(row) for row in rows if row["id"] is not None)

    def get_subrun(self, run_id: UUID, subrun_id: UUID, principal: object) -> SubRun:
        """Read one immutable SubRun through its re-authorized parent Run."""

        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT subrun.id, subrun.tenant_id, subrun.root_run_id, "
                        "subrun.parent_run_id, subrun.employee_id, "
                        "subrun.employee_version_digest, subrun.scopes, subrun.budget, "
                        "subrun.deadline, subrun.delegation_chain, subrun.delegation_depth, "
                        "subrun.idempotency_key FROM sub_runs AS subrun "
                        "JOIN employee_runs AS run ON run.tenant_id = subrun.tenant_id "
                        "AND run.id = subrun.parent_run_id "
                        "WHERE subrun.tenant_id = :tenant_id "
                        "AND subrun.parent_run_id = :run_id AND subrun.id = :subrun_id "
                        "AND run.human_subject_id = :human_id "
                        "AND run.employee_subject_id = :employee_id "
                        "AND run.authorization_digest = :authorization_digest "
                        "AND run.policy_watermark = :policy_watermark "
                        "AND run.relationship_watermark = :relationship_watermark "
                        "AND run.revocation_watermark = :revocation_watermark"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "subrun_id": subrun_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("subrun is not visible")
            return _subrun(row)

    def list_subruns(self, run_id: UUID, principal: object) -> tuple[SubRun, ...]:
        """List immutable SubRuns after the parent Run authority is rechecked."""

        with self.transaction(principal) as actor:
            rows = self.session.execute(
                sa.text(
                    "SELECT subrun.id, subrun.tenant_id, subrun.root_run_id, "
                    "subrun.parent_run_id, subrun.employee_id, "
                    "subrun.employee_version_digest, subrun.scopes, subrun.budget, "
                    "subrun.deadline, subrun.delegation_chain, subrun.delegation_depth, "
                    "subrun.idempotency_key FROM employee_runs AS run "
                    "LEFT JOIN sub_runs AS subrun ON subrun.tenant_id = run.tenant_id "
                    "AND subrun.parent_run_id = run.id "
                    "WHERE run.tenant_id = :tenant_id AND run.id = :run_id "
                    "AND run.human_subject_id = :human_id "
                    "AND run.employee_subject_id = :employee_id "
                    "AND run.authorization_digest = :authorization_digest "
                    "AND run.policy_watermark = :policy_watermark "
                    "AND run.relationship_watermark = :relationship_watermark "
                    "AND run.revocation_watermark = :revocation_watermark "
                    "ORDER BY subrun.delegation_depth ASC, subrun.created_at ASC, subrun.id ASC"
                ),
                {
                    "tenant_id": actor.tenant_id,
                    "run_id": run_id,
                    "human_id": actor.human_id,
                    "employee_id": actor.employee_id,
                    "authorization_digest": actor.authorization_digest,
                    "policy_watermark": actor.policy_watermark,
                    "relationship_watermark": actor.relationship_watermark,
                    "revocation_watermark": actor.revocation_watermark,
                },
            ).mappings().all()
            if not rows:
                raise RuntimeResourceNotFound("employee run is not visible")
            return tuple(_subrun(row) for row in rows if row["id"] is not None)

    def acquire_lease(
        self,
        run_id: UUID,
        host_session_id: UUID,
        expected_epoch: int,
        ttl: timedelta,
        principal: object,
    ) -> LeaseToken:
        if ttl <= timedelta(0):
            raise ValueError("lease TTL must be positive")
        with self.transaction(principal) as actor:
            self.lock_idempotency(actor.tenant_id, "lease", run_id, expected_epoch)
            context = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT r.lease_epoch, r.business_session_id, h.expires_at "
                        "FROM employee_runs r JOIN host_sessions h ON h.tenant_id = r.tenant_id "
                        "AND h.id = :host_id AND h.business_session_id = r.business_session_id "
                        "JOIN business_sessions s ON s.tenant_id = r.tenant_id "
                        "AND s.id = r.business_session_id "
                        "JOIN employee_assignments a ON a.tenant_id = r.tenant_id "
                        "AND a.id = r.assignment_id AND a.digest = r.assignment_digest "
                        "WHERE r.tenant_id = :tenant_id AND r.id = :run_id "
                        "AND r.human_subject_id = :human_id AND r.employee_subject_id = :employee_id "
                        "AND r.authorization_digest = :authorization_digest "
                        "AND r.policy_watermark = :policy_watermark "
                        "AND r.relationship_watermark = :relationship_watermark "
                        "AND r.revocation_watermark = :revocation_watermark "
                        "AND s.state = 'OPEN' AND s.created_by_human_id = :human_id "
                        "AND s.user_context_projection_digest = a.user_context_projection_digest "
                        "AND s.authorization_digest = :authorization_digest "
                        "AND s.policy_watermark = :policy_watermark "
                        "AND s.relationship_watermark = :relationship_watermark "
                        "AND s.revocation_watermark = :revocation_watermark "
                        "AND public.runtime_assignment_authority_current(a.id) "
                        "AND h.human_subject_id = :human_id AND h.employee_subject_id = :employee_id "
                        "AND h.authorization_digest = :authorization_digest "
                        "AND h.policy_watermark = :policy_watermark "
                        "AND h.relationship_watermark = :relationship_watermark "
                        "AND h.revocation_watermark = :revocation_watermark "
                        "AND h.state = 'ACTIVE' AND h.revoked_at IS NULL "
                        "AND h.expires_at > timezone('utc', now()) FOR UPDATE OF r"
                    ),
                    {
                        "host_id": host_session_id,
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if context is None:
                raise RuntimeRepositoryAuthorityError(
                    "lease authority does not own both Run and HostSession"
                )
            replay = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, run_id, host_session_id, epoch, issued_at, expires_at "
                        "FROM execution_leases WHERE tenant_id = :tenant_id AND run_id = :run_id "
                        "AND epoch = :epoch"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "epoch": expected_epoch + 1,
                    },
                )
            )
            if replay is not None:
                if UUID(str(replay["host_session_id"])) != host_session_id:
                    raise RuntimeIdempotencyConflict(
                        "lease epoch replay has different HostSession"
                    )
                return _lease(replay)
            if int(context["lease_epoch"]) != expected_epoch:
                raise StaleLease("expected lease epoch is stale")
            now = self.session.execute(sa.text("SELECT CURRENT_TIMESTAMP")).scalar_one()  # type: ignore[attr-defined]
            expires_at = min(now + ttl, context["expires_at"])
            self.session.execute(
                sa.text("SELECT public.runtime_revoke_run_leases(:run_id, :now)"),
                {
                    "now": now,
                    "run_id": run_id,
                },
            )
            updated = _mapping(
                self.session.execute(
                    sa.text(
                        "UPDATE employee_runs SET lease_epoch = lease_epoch + 1, updated_by = :actor "
                        "WHERE tenant_id = :tenant_id AND id = :run_id AND lease_epoch = :expected "
                        "RETURNING lease_epoch"
                    ),
                    {
                        "actor": actor.human_id,
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "expected": expected_epoch,
                    },
                )
            )
            if updated is None:
                raise StaleLease("lease epoch changed concurrently")
            epoch = int(updated["lease_epoch"])
            identifier = uuid4()
            fact_digest = canonical_content_digest(
                "execution-lease",
                "1.0",
                {
                    "lease_id": str(identifier),
                    "run_id": str(run_id),
                    "host_session_id": str(host_session_id),
                    "epoch": epoch,
                    "issued_at": now,
                    "expires_at": expires_at,
                },
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO execution_leases "
                        "(id, tenant_id, natural_key, run_id, host_session_id, epoch, issued_at, expires_at, "
                        "idempotency_operation, idempotency_key, fact_digest, created_by, updated_by) "
                        "VALUES (:id, :tenant_id, :natural_key, :run_id, :host_id, :epoch, :issued_at, "
                        ":expires_at, 'acquire', :idempotency_key, :digest, :actor, :actor) "
                        "RETURNING id, run_id, host_session_id, epoch, issued_at, expires_at"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": f"{run_id}:{epoch}",
                        "run_id": run_id,
                        "host_id": host_session_id,
                        "epoch": epoch,
                        "issued_at": now,
                        "expires_at": expires_at,
                        "idempotency_key": f"{run_id}:{epoch}",
                        "digest": fact_digest,
                        "actor": actor.human_id,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("execution lease was not persisted")
            return _lease(row)

    def assert_current_lease(self, token: LeaseToken, principal: object) -> None:
        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT l.epoch, l.issued_at, l.expires_at, l.revoked_at, r.lease_epoch, "
                        "h.state AS host_state, h.revoked_at AS host_revoked_at, h.expires_at AS host_expires_at "
                        "FROM execution_leases l JOIN employee_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id "
                        "JOIN host_sessions h ON h.tenant_id = l.tenant_id AND h.id = l.host_session_id "
                        "JOIN business_sessions s ON s.tenant_id = r.tenant_id "
                        "AND s.id = r.business_session_id "
                        "JOIN employee_assignments a ON a.tenant_id = r.tenant_id "
                        "AND a.id = r.assignment_id AND a.digest = r.assignment_digest "
                        "WHERE l.tenant_id = :tenant_id AND l.id = :lease_id AND l.run_id = :run_id "
                        "AND l.host_session_id = :host_id "
                        "AND r.human_subject_id = :human_id AND r.employee_subject_id = :employee_id "
                        "AND r.authorization_digest = :authorization_digest "
                        "AND r.policy_watermark = :policy_watermark "
                        "AND r.relationship_watermark = :relationship_watermark "
                        "AND r.revocation_watermark = :revocation_watermark "
                        "AND s.state = 'OPEN' AND s.created_by_human_id = :human_id "
                        "AND s.user_context_projection_digest = a.user_context_projection_digest "
                        "AND s.authorization_digest = :authorization_digest "
                        "AND s.policy_watermark = :policy_watermark "
                        "AND s.relationship_watermark = :relationship_watermark "
                        "AND s.revocation_watermark = :revocation_watermark "
                        "AND public.runtime_assignment_authority_current(a.id) "
                        "AND h.human_subject_id = :human_id AND h.employee_subject_id = :employee_id "
                        "AND h.authorization_digest = :authorization_digest "
                        "AND h.policy_watermark = :policy_watermark "
                        "AND h.relationship_watermark = :relationship_watermark "
                        "AND h.revocation_watermark = :revocation_watermark"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "lease_id": token.lease_id,
                        "run_id": token.run_id,
                        "host_id": token.host_session_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if row is None:
                raise RuntimeRepositoryAuthorityError(
                    "lease assertion authority does not own Run and HostSession"
                )
            if row["host_state"] != "ACTIVE" or row["host_revoked_at"] is not None:
                raise HostSessionRevoked("lease host session is revoked")
            now = self.session.execute(sa.text("SELECT CURRENT_TIMESTAMP")).scalar_one()  # type: ignore[attr-defined]
            if row["revoked_at"] is not None or int(row["lease_epoch"]) != token.epoch:
                raise StaleLease("lease is not the current fencing epoch")
            if (
                row["issued_at"] != token.issued_at
                or row["expires_at"] != token.expires_at
            ):
                raise StaleLease("lease token does not match the persisted Lease fact")
            token.assert_current(
                run_id=token.run_id, current_epoch=int(row["lease_epoch"]), at=now
            )
            if now >= row["host_expires_at"]:
                raise HostSessionRevoked("lease host session has expired")

    def transition_run(
        self,
        run_id: UUID,
        expected_state_version: int,
        command: RuntimeCommand,
        principal: object,
    ) -> EmployeeRun:
        command_digest = canonical_content_digest(
            "runtime-command",
            "1.0",
            {
                "run_id": str(run_id),
                "expected_state_version": expected_state_version,
                "kind": command.kind,
                "idempotency_key": command.idempotency_key,
                "lease_epoch": command.lease_epoch,
            },
        )
        with self.transaction(principal) as actor:
            self.lock_idempotency(actor.tenant_id, run_id, command.idempotency_key)
            replay = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT command_digest, result_state, result_state_version FROM runtime_commands "
                        "WHERE tenant_id = :tenant_id AND run_id = :run_id AND idempotency_key = :key"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "key": command.idempotency_key,
                    },
                )
            )
            current_row = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT {_RUN_COLUMNS} FROM employee_runs WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {"tenant_id": actor.tenant_id, "id": run_id},
                )
            )
            if current_row is None:
                raise RuntimeResourceNotFound("employee run is not visible")
            current = _run(current_row)
            if replay is not None:
                if str(replay["command_digest"]) != command_digest:
                    raise RuntimeIdempotencyConflict(
                        "runtime command key has different content"
                    )
                values = current.model_dump()
                values.update(
                    state=str(replay["result_state"]),
                    state_version=int(replay["result_state_version"]),
                )
                return EmployeeRun.model_validate(values)
            lease_row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT l.id FROM execution_leases l JOIN host_sessions h "
                        "ON h.tenant_id = l.tenant_id AND h.id = l.host_session_id "
                        "WHERE l.tenant_id = :tenant_id AND l.run_id = :run_id AND l.epoch = :epoch "
                        "AND l.revoked_at IS NULL AND l.expires_at > timezone('utc', now()) "
                        "AND h.state = 'ACTIVE' AND h.revoked_at IS NULL "
                        "AND h.expires_at > timezone('utc', now()) "
                        "AND h.human_subject_id = :human_id AND h.employee_subject_id = :employee_id "
                        "AND h.authorization_digest = :authorization_digest "
                        "AND h.policy_watermark = :policy_watermark "
                        "AND h.relationship_watermark = :relationship_watermark "
                        "AND h.revocation_watermark = :revocation_watermark"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "epoch": command.lease_epoch,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if lease_row is None:
                raise StaleLease("command lease is not active")
            candidate = apply_runtime_command(
                current, expected_state_version, command, actor.as_contract()
            )
            updated = _mapping(
                self.session.execute(
                    sa.text(
                        "UPDATE employee_runs SET state = :state, state_version = :next_version, "
                        "updated_by = :actor WHERE tenant_id = :tenant_id AND id = :run_id "
                        "AND state_version = :expected AND lease_epoch = :epoch RETURNING id"
                    ),
                    {
                        "state": candidate.state,
                        "next_version": candidate.state_version,
                        "actor": actor.human_id,
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "expected": expected_state_version,
                        "epoch": command.lease_epoch,
                    },
                )
            )
            if updated is None:
                raise StateVersionConflict("run state version changed concurrently")
            self.session.execute(
                sa.text(
                    "INSERT INTO runtime_commands "
                    "(id, tenant_id, natural_key, run_id, kind, expected_state_version, result_state_version, "
                    "result_state, lease_epoch, command_digest, idempotency_operation, idempotency_key, "
                    "fact_digest, created_by, updated_by) VALUES "
                    "(:id, :tenant_id, :natural_key, :run_id, :kind, :expected, :result_version, :result_state, "
                    ":epoch, :command_digest, 'transition', :idempotency_key, :command_digest, :actor, :actor)"
                ),
                {
                    "id": uuid4(),
                    "tenant_id": actor.tenant_id,
                    "natural_key": f"{run_id}:{command.idempotency_key}",
                    "run_id": run_id,
                    "kind": command.kind,
                    "expected": expected_state_version,
                    "result_version": candidate.state_version,
                    "result_state": candidate.state,
                    "epoch": command.lease_epoch,
                    "command_digest": command_digest,
                    "idempotency_key": command.idempotency_key,
                    "actor": actor.human_id,
                },
            )
            return candidate

    def create_subrun(
        self,
        parent: EmployeeRun,
        request: DelegationRequest,
        principal: object,
    ) -> SubRun:
        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT {_RUN_COLUMNS} FROM employee_runs WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {"tenant_id": actor.tenant_id, "id": parent.id},
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("parent run is not visible")
            authoritative_parent = _run(row)
            self.lock_idempotency(
                actor.tenant_id,
                "sub-run",
                authoritative_parent.id,
                request.idempotency_key,
            )
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, root_run_id, parent_run_id, employee_id, "
                        "employee_version_digest, scopes, budget, deadline, delegation_chain, "
                        "delegation_depth, idempotency_key FROM sub_runs WHERE tenant_id = :tenant_id "
                        "AND parent_run_id = :parent_id AND idempotency_key = :key"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "parent_id": authoritative_parent.id,
                        "key": request.idempotency_key,
                    },
                )
            )
            if existing is not None:
                replay = SubRun(
                    id=UUID(str(existing["id"])),
                    tenant_id=str(existing["tenant_id"]),
                    root_run_id=UUID(str(existing["root_run_id"])),
                    parent_run_id=UUID(str(existing["parent_run_id"])),
                    employee_id=str(existing["employee_id"]),
                    employee_version_digest=str(existing["employee_version_digest"]),
                    scopes=frozenset(str(value) for value in existing["scopes"]),
                    budget=Decimal(str(existing["budget"])),
                    deadline=existing["deadline"],
                    delegation_chain=tuple(
                        str(value) for value in existing["delegation_chain"]
                    ),
                    delegation_depth=int(existing["delegation_depth"]),
                    idempotency_key=str(existing["idempotency_key"]),
                )
                if (
                    replay.employee_id,
                    replay.employee_version_digest,
                    replay.scopes,
                    replay.budget,
                    replay.deadline,
                ) != (
                    request.employee_id,
                    request.employee_version_digest,
                    request.scopes,
                    request.budget,
                    request.deadline,
                ):
                    raise RuntimeIdempotencyConflict(
                        "SubRun key has different delegation content"
                    )
                return replay
            candidate = validate_subrun(
                authoritative_parent, request, actor.as_contract()
            )
            version = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id FROM employee_versions WHERE tenant_id = :tenant_id "
                        "AND digest = :digest AND state = 'PUBLISHED' "
                        "AND capabilities @> CAST(:scopes AS jsonb)"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "digest": candidate.employee_version_digest,
                        "scopes": json.dumps(sorted(candidate.scopes)),
                    },
                )
            )
            if version is None:
                raise ArtifactDependencyMismatch(
                    "SubRun employee version is not published"
                )
            fact_digest = canonical_content_digest(
                "sub-run",
                "1.0",
                {
                    "id": str(candidate.id),
                    "root_run_id": str(candidate.root_run_id),
                    "parent_run_id": str(candidate.parent_run_id),
                    "employee_id": candidate.employee_id,
                    "employee_version_digest": candidate.employee_version_digest,
                    "scopes": sorted(candidate.scopes),
                    "budget": str(candidate.budget),
                    "deadline": candidate.deadline,
                    "delegation_chain": list(candidate.delegation_chain),
                    "delegation_depth": candidate.delegation_depth,
                },
            )
            self.session.execute(
                sa.text(
                    "INSERT INTO sub_runs "
                    "(id, tenant_id, natural_key, root_run_id, parent_run_id, employee_id, employee_version_id, "
                    "employee_version_digest, scopes, budget, deadline, delegation_chain, delegation_depth, "
                    "idempotency_operation, idempotency_key, fact_digest, created_by, updated_by) VALUES "
                    "(:id, :tenant_id, :natural_key, :root_id, :parent_id, :employee_id, :version_id, "
                    ":version_digest, CAST(:scopes AS jsonb), :budget, :deadline, CAST(:chain AS jsonb), :depth, "
                    "'delegate', :idempotency_key, :digest, :actor, :actor)"
                ),
                {
                    "id": candidate.id,
                    "tenant_id": actor.tenant_id,
                    "natural_key": f"{candidate.parent_run_id}:{candidate.idempotency_key}",
                    "root_id": candidate.root_run_id,
                    "parent_id": candidate.parent_run_id,
                    "employee_id": candidate.employee_id,
                    "version_id": version["id"],
                    "version_digest": candidate.employee_version_digest,
                    "scopes": json.dumps(sorted(candidate.scopes)),
                    "budget": candidate.budget,
                    "deadline": candidate.deadline,
                    "chain": json.dumps(candidate.delegation_chain),
                    "depth": candidate.delegation_depth,
                    "idempotency_key": candidate.idempotency_key,
                    "digest": fact_digest,
                    "actor": actor.human_id,
                },
            )
            return candidate

    def revoke_host_session(
        self,
        *,
        host_session_id: UUID,
        idempotency_key: str,
        principal: object,
    ) -> None:
        with self.transaction(principal) as actor:
            host = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT state, revoke_idempotency_key FROM host_sessions "
                        "WHERE tenant_id = :tenant_id AND id = :host_id "
                        "AND human_subject_id = :human_id AND employee_subject_id = :employee_id "
                        "AND authorization_digest = :authorization_digest "
                        "AND policy_watermark = :policy_watermark "
                        "AND relationship_watermark = :relationship_watermark "
                        "AND revocation_watermark = :revocation_watermark"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "host_id": host_session_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if host is None:
                raise RuntimeRepositoryAuthorityError(
                    "host revocation authority does not own HostSession"
                )
            if host["state"] == "REVOKED":
                if host["revoke_idempotency_key"] == idempotency_key:
                    return
                raise HostSessionRevoked("host session is already revoked")
            updated = self.session.execute(
                sa.text("SELECT public.runtime_revoke_host_session(:host_id, :key)"),
                {"host_id": host_session_id, "key": idempotency_key},
            ).scalar_one()  # type: ignore[attr-defined]
            if not updated:
                raise HostSessionRevoked("host session is absent or already revoked")

    def put_checkpoint(
        self,
        checkpoint: RunCheckpoint,
        *,
        lease: LeaseToken,
        idempotency_key: str,
        principal: object,
    ) -> RunCheckpoint:
        with self.transaction(principal) as actor:
            if (
                checkpoint.tenant_id != str(actor.tenant_id)
                or checkpoint.run_id != lease.run_id
                or checkpoint.authorization_digest != actor.authorization_digest
            ):
                raise RuntimeRepositoryAuthorityError(
                    "checkpoint authority does not match the current Run"
                )
            authority = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT r.id FROM employee_runs r JOIN execution_leases l "
                        "ON l.tenant_id = r.tenant_id AND l.run_id = r.id "
                        "JOIN host_sessions h ON h.tenant_id = l.tenant_id AND h.id = l.host_session_id "
                        "JOIN business_sessions s ON s.tenant_id = r.tenant_id "
                        "AND s.id = r.business_session_id "
                        "JOIN employee_assignments a ON a.tenant_id = r.tenant_id "
                        "AND a.id = r.assignment_id AND a.digest = r.assignment_digest "
                        "JOIN employee_policy_bindings b ON b.tenant_id = r.tenant_id "
                        "AND b.employee_instance_id = r.employee_instance_id "
                        "AND b.assignment_id = a.id AND b.assignment_digest = a.digest "
                        "AND b.policy_version_digest = r.model_policy_digest "
                        "WHERE r.tenant_id = :tenant_id AND r.id = :run_id "
                        "AND r.human_subject_id = :human_id AND r.employee_subject_id = :employee_id "
                        "AND r.authorization_digest = :authorization_digest "
                        "AND r.policy_watermark = :policy_watermark "
                        "AND r.relationship_watermark = :relationship_watermark "
                        "AND r.revocation_watermark = :revocation_watermark "
                        "AND s.state = 'OPEN' AND s.created_by_human_id = :human_id "
                        "AND s.user_context_projection_digest = a.user_context_projection_digest "
                        "AND s.authorization_digest = :authorization_digest "
                        "AND s.policy_watermark = :policy_watermark "
                        "AND s.relationship_watermark = :relationship_watermark "
                        "AND s.revocation_watermark = :revocation_watermark "
                        "AND r.employee_version_digest = :version_digest "
                        "AND r.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED') "
                        "AND r.deadline > CURRENT_TIMESTAMP "
                        "AND l.id = :lease_id AND l.epoch = r.lease_epoch AND l.epoch = :epoch "
                        "AND l.host_session_id = :host_id AND l.issued_at = :issued_at "
                        "AND l.expires_at = :expires_at AND l.revoked_at IS NULL "
                        "AND l.expires_at > CURRENT_TIMESTAMP "
                        "AND h.human_subject_id = :human_id AND h.employee_subject_id = :employee_id "
                        "AND h.authorization_digest = :authorization_digest "
                        "AND h.policy_watermark = :policy_watermark "
                        "AND h.relationship_watermark = :relationship_watermark "
                        "AND h.revocation_watermark = :revocation_watermark "
                        "AND h.state = 'ACTIVE' AND h.revoked_at IS NULL "
                        "AND h.expires_at > CURRENT_TIMESTAMP "
                        "AND public.runtime_assignment_authority_current(a.id) "
                        "AND public.runtime_policy_binding_authority_current(b.id)"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": checkpoint.run_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                        "version_digest": checkpoint.employee_version_digest,
                        "lease_id": lease.lease_id,
                        "epoch": lease.epoch,
                        "host_id": lease.host_session_id,
                        "issued_at": lease.issued_at,
                        "expires_at": lease.expires_at,
                    },
                )
            )
            if authority is None:
                raise StaleLease(
                    "checkpoint requires current Run, Lease, HostSession, assignment, and policy"
                )
            self.lock_idempotency(actor.tenant_id, "checkpoint", idempotency_key)
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, run_id, sequence, state_ref, state_digest, "
                        "employee_version_digest, authorization_digest, created_at FROM checkpoints "
                        "WHERE tenant_id = :tenant_id AND idempotency_operation = 'checkpoint' "
                        "AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                replay = RunCheckpoint(
                    id=UUID(str(existing["id"])),
                    tenant_id=str(existing["tenant_id"]),
                    run_id=UUID(str(existing["run_id"])),
                    sequence=int(existing["sequence"]),
                    state_ref=str(existing["state_ref"]),
                    state_digest=str(existing["state_digest"]),
                    employee_version_digest=str(existing["employee_version_digest"]),
                    authorization_digest=str(existing["authorization_digest"]),
                    created_at=existing["created_at"],
                )
                if replay != checkpoint:
                    raise RuntimeIdempotencyConflict(
                        "checkpoint key has different content"
                    )
                return replay
            digest = canonical_content_digest(
                "run-checkpoint", "1.0", checkpoint.model_dump(mode="json")
            )
            self.session.execute(
                sa.text(
                    "INSERT INTO checkpoints "
                    "(id, tenant_id, natural_key, run_id, execution_lease_id, host_session_id, "
                    "lease_epoch, sequence, state_ref, state_digest, "
                    "employee_version_digest, authorization_digest, idempotency_operation, "
                    "idempotency_key, fact_digest, created_at, created_by, updated_by) VALUES "
                    "(:id, :tenant_id, :natural_key, :run_id, :lease_id, :host_id, :epoch, "
                    ":sequence, :state_ref, :state_digest, "
                    ":version_digest, :authorization_digest, 'checkpoint', :key, :digest, "
                    ":created_at, :actor, :actor)"
                ),
                {
                    "id": checkpoint.id,
                    "tenant_id": actor.tenant_id,
                    "natural_key": f"{checkpoint.run_id}:{checkpoint.sequence}",
                    "run_id": checkpoint.run_id,
                    "lease_id": lease.lease_id,
                    "host_id": lease.host_session_id,
                    "epoch": lease.epoch,
                    "sequence": checkpoint.sequence,
                    "state_ref": checkpoint.state_ref,
                    "state_digest": checkpoint.state_digest,
                    "version_digest": checkpoint.employee_version_digest,
                    "authorization_digest": checkpoint.authorization_digest,
                    "key": idempotency_key,
                    "digest": digest,
                    "created_at": checkpoint.created_at,
                    "actor": actor.human_id,
                },
            )
            return checkpoint

    def put_host_capability_contract(
        self,
        contract: HostCapabilityContract,
        *,
        host_session_id: UUID,
        contract_digest: str,
        idempotency_key: str,
        principal: object,
    ) -> str:
        expected_digest = canonical_content_digest(
            "host-capability-contract", "1.0", contract.model_dump(mode="json")
        )
        if contract_digest != expected_digest:
            raise ArtifactDependencyMismatch(
                "HostCapabilityContract digest does not match canonical content"
            )
        with self.transaction(principal) as actor:
            authority = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT host.id, host.connector_instance_id FROM host_sessions host "
                        "JOIN business_sessions session ON session.tenant_id = host.tenant_id "
                        "AND session.id = host.business_session_id "
                        "JOIN employee_instances instance ON instance.tenant_id = host.tenant_id "
                        "AND instance.employee_subject_id = host.employee_subject_id "
                        "JOIN employee_assignments assignment ON assignment.tenant_id = instance.tenant_id "
                        "AND assignment.employee_instance_id = instance.id "
                        "AND assignment.human_subject_id = host.human_subject_id "
                        "JOIN employee_policy_bindings binding ON binding.tenant_id = assignment.tenant_id "
                        "AND binding.employee_instance_id = instance.id "
                        "AND binding.assignment_id = assignment.id "
                        "AND binding.assignment_digest = assignment.digest "
                        "WHERE host.tenant_id = :tenant_id AND host.id = :host_id "
                        "AND host.human_subject_id = :human_id AND host.employee_subject_id = :employee_id "
                        "AND host.authorization_digest = :authorization_digest "
                        "AND host.policy_watermark = :policy_watermark "
                        "AND host.relationship_watermark = :relationship_watermark "
                        "AND host.revocation_watermark = :revocation_watermark "
                        "AND host.host = :host AND host.host_version = :host_version "
                        "AND host.state = 'ACTIVE' AND host.revoked_at IS NULL "
                        "AND host.expires_at > CURRENT_TIMESTAMP AND session.state = 'OPEN' "
                        "AND session.created_by_human_id = :human_id "
                        "AND session.user_context_projection_digest = assignment.user_context_projection_digest "
                        "AND session.authorization_digest = :authorization_digest "
                        "AND session.policy_watermark = :policy_watermark "
                        "AND session.relationship_watermark = :relationship_watermark "
                        "AND session.revocation_watermark = :revocation_watermark "
                        "AND instance.state = 'ACTIVE' "
                        "AND public.runtime_assignment_authority_current(assignment.id) "
                        "AND public.runtime_policy_binding_authority_current(binding.id)"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "host_id": host_session_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                        "host": contract.host,
                        "host_version": contract.host_version,
                    },
                )
            )
            if authority is None:
                raise RuntimeRepositoryAuthorityError(
                    "host capability contract requires an exact current HostSession and authority"
                )
            self.lock_idempotency(
                actor.tenant_id, "host-capability-contract", idempotency_key
            )
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT digest FROM host_capability_contracts WHERE tenant_id = :tenant_id "
                        "AND idempotency_operation = 'capture' AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                if str(existing["digest"]) != contract_digest:
                    raise RuntimeIdempotencyConflict(
                        "host capability key has different content"
                    )
                return contract_digest
            captured_at = self.session.execute(
                sa.text("SELECT CURRENT_TIMESTAMP")
            ).scalar_one()  # type: ignore[attr-defined]
            self.session.execute(
                sa.text(
                    "INSERT INTO host_capability_contracts "
                    "(id, tenant_id, natural_key, host_session_id, connector_instance_id, "
                    "host, host_version, connector_version, transport, "
                    "capabilities, digest, captured_at, idempotency_operation, idempotency_key, "
                    "fact_digest, created_at, created_by, updated_by) VALUES "
                    "(:id, :tenant_id, :natural_key, :host_id, :connector_id, :host, :host_version, :connector_version, "
                    ":transport, CAST(:capabilities AS jsonb), :digest, :captured_at, 'capture', "
                    ":key, :digest, :captured_at, :actor, :actor)"
                ),
                {
                    "id": uuid4(),
                    "tenant_id": actor.tenant_id,
                    "natural_key": f"{host_session_id}:{contract.connector_version}",
                    "host_id": host_session_id,
                    "connector_id": authority["connector_instance_id"],
                    "host": contract.host,
                    "host_version": contract.host_version,
                    "connector_version": contract.connector_version,
                    "transport": contract.transport,
                    "capabilities": json.dumps(dict(contract.capabilities)),
                    "digest": contract_digest,
                    "captured_at": captured_at,
                    "key": idempotency_key,
                    "actor": actor.human_id,
                },
            )
            return contract_digest


class ArtifactCoreRepository(PostgreSQLAuthorityStore):
    """Persist shared immutable conclusion/effect facts; later plans only reference them."""

    def put_artifact(
        self,
        artifact: ArtifactEnvelope,
        *,
        idempotency_key: str,
        principal: object,
    ) -> ArtifactEnvelope:
        with self.transaction(principal) as actor:
            if artifact.tenant_id != str(actor.tenant_id):
                raise ArtifactDependencyMismatch("Artifact tenant is not current")
            run = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT employee_version_digest, ontology_digest, business_session_id, work_item_id "
                        "FROM employee_runs WHERE tenant_id = :tenant_id AND id = :run_id"
                    ),
                    {"tenant_id": actor.tenant_id, "run_id": artifact.run_id},
                )
            )
            if run is None or (
                str(run["employee_version_digest"]),
                str(run["ontology_digest"]),
                UUID(str(run["business_session_id"])),
                UUID(str(run["work_item_id"])),
            ) != (
                artifact.employee_version_digest,
                artifact.ontology_digest,
                artifact.business_session_id,
                artifact.work_item_id,
            ):
                raise ArtifactDependencyMismatch(
                    "Artifact dependencies do not match the Run"
                )
            self.lock_idempotency(actor.tenant_id, "artifact", idempotency_key)
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT digest FROM artifacts WHERE tenant_id = :tenant_id AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                if existing["digest"] != artifact.digest:
                    raise RuntimeIdempotencyConflict(
                        "Artifact key has different digest"
                    )
                return artifact
            self.session.execute(
                sa.text(
                    "INSERT INTO artifacts "
                    "(id, tenant_id, natural_key, run_id, business_session_id, work_item_id, artifact_type, "
                    "digest, employee_version_digest, ontology_digest, payload, evidence_digests, "
                    "idempotency_operation, idempotency_key, fact_digest, created_at, created_by, updated_by) "
                    "VALUES (:id, :tenant_id, :natural_key, :run_id, :session_id, :work_id, :artifact_type, "
                    ":digest, :employee_digest, :ontology_digest, CAST(:payload AS jsonb), "
                    "CAST(:evidence AS jsonb), 'persist', :idempotency_key, :digest, :created_at, :actor, :actor)"
                ),
                {
                    "id": artifact.artifact_id,
                    "tenant_id": actor.tenant_id,
                    "natural_key": str(artifact.artifact_id),
                    "run_id": artifact.run_id,
                    "session_id": artifact.business_session_id,
                    "work_id": artifact.work_item_id,
                    "artifact_type": artifact.artifact_type,
                    "digest": artifact.digest,
                    "employee_digest": artifact.employee_version_digest,
                    "ontology_digest": artifact.ontology_digest,
                    "payload": json.dumps(artifact.model_dump(mode="json")["payload"]),
                    "evidence": json.dumps(list(artifact.evidence_digests)),
                    "idempotency_key": idempotency_key,
                    "created_at": artifact.created_at,
                    "actor": actor.human_id,
                },
            )
            return artifact

    def put_action_plan(
        self, plan: ActionPlan, *, idempotency_key: str, principal: object
    ) -> ActionPlan:
        with self.transaction(principal) as actor:
            if plan.tenant_id != str(actor.tenant_id):
                raise ArtifactDependencyMismatch("ActionPlan tenant is not current")
            dependency = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id FROM employee_runs WHERE tenant_id = :tenant_id AND id = :run_id "
                        "AND human_subject_id = :human_id AND employee_subject_id = :employee_id "
                        "AND authorization_digest = :authorization_digest "
                        "AND employee_version_digest = :action_digest "
                        "AND ontology_digest = :evidence_digest "
                        "AND configuration_digest = :data_digest"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": plan.run_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "action_digest": plan.action_version_digest,
                        "evidence_digest": plan.evidence_digest,
                        "data_digest": plan.data_snapshot_digest,
                    },
                )
            )
            if dependency is None:
                raise ArtifactDependencyMismatch(
                    "ActionPlan dependencies do not match its authoritative Run"
                )
            self.lock_idempotency(actor.tenant_id, "action-plan", idempotency_key)
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT digest FROM action_plans WHERE tenant_id = :tenant_id "
                        "AND idempotency_operation = 'persist' AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                if str(existing["digest"]) != plan.digest:
                    raise RuntimeIdempotencyConflict(
                        "ActionPlan key has different immutable content"
                    )
                return plan
            self.session.execute(
                sa.text(
                    "INSERT INTO action_plans "
                    "(id, tenant_id, natural_key, run_id, digest, action_version_digest, parameters, "
                    "parameter_digest, evidence_digest, data_snapshot_digest, expires_at, "
                    "idempotency_operation, idempotency_key, fact_digest, created_at, created_by, updated_by) "
                    "VALUES (:id, :tenant_id, :natural_key, :run_id, :digest, :action_digest, "
                    "CAST(:parameters AS jsonb), :parameter_digest, :evidence_digest, :data_digest, :expires_at, "
                    "'persist', :key, :digest, :created_at, :actor, :actor)"
                ),
                {
                    "id": plan.action_plan_id,
                    "tenant_id": actor.tenant_id,
                    "natural_key": str(plan.action_plan_id),
                    "run_id": plan.run_id,
                    "digest": plan.digest,
                    "action_digest": plan.action_version_digest,
                    "parameters": json.dumps(
                        plan.model_dump(mode="json")["parameters"]
                    ),
                    "parameter_digest": plan.parameter_digest,
                    "evidence_digest": plan.evidence_digest,
                    "data_digest": plan.data_snapshot_digest,
                    "expires_at": plan.expires_at,
                    "key": idempotency_key,
                    "created_at": plan.created_at,
                    "actor": actor.human_id,
                },
            )
            return plan

    def put_approval(
        self, approval: ApprovalRecord, *, idempotency_key: str, principal: object
    ) -> ApprovalRecord:
        with self.transaction(principal) as actor:
            if approval.tenant_id != str(
                actor.tenant_id
            ) or approval.approved_by != str(actor.human_id):
                raise ArtifactDependencyMismatch(
                    "Approval authority is not the current human"
                )
            self.lock_idempotency(actor.tenant_id, "approval", idempotency_key)
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT digest FROM approval_records WHERE tenant_id = :tenant_id "
                        "AND idempotency_operation = 'persist' AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                if str(existing["digest"]) != approval.digest:
                    raise RuntimeIdempotencyConflict(
                        "Approval key has different immutable content"
                    )
                binding = _mapping(
                    self.session.execute(
                        sa.text(
                            "SELECT run.human_subject_id, run.employee_subject_id "
                            "FROM approval_records existing "
                            "JOIN action_plans action ON action.tenant_id = existing.tenant_id "
                            "AND action.digest = existing.action_plan_digest "
                            "JOIN employee_runs run ON run.tenant_id = action.tenant_id "
                            "AND run.id = action.run_id "
                            "WHERE existing.tenant_id = :tenant_id "
                            "AND existing.digest = :digest"
                        ),
                        {
                            "tenant_id": actor.tenant_id,
                            "digest": approval.digest,
                        },
                    )
                )
                if binding is None or str(binding["human_subject_id"]) != str(
                    actor.human_id
                ) or str(binding["employee_subject_id"]) != str(actor.employee_id):
                    raise ArtifactDependencyMismatch(
                        "Approval replay is not bound to the current dual subject"
                    )
                return approval
            dependency = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT action.digest FROM action_plans action JOIN employee_runs run "
                        "ON run.tenant_id = action.tenant_id AND run.id = action.run_id "
                        "WHERE action.tenant_id = :tenant_id AND action.digest = :action_digest "
                        "AND action.parameter_digest = :parameter_digest "
                        "AND action.evidence_digest = :evidence_digest "
                        "AND action.data_snapshot_digest = :data_digest "
                        "AND run.model_policy_digest = :policy_digest "
                        "AND run.human_subject_id = :human_id "
                        "AND run.employee_subject_id = :employee_id "
                        "AND action.expires_at >= :approval_expiry "
                        "AND :approval_expiry > timezone('utc', now())"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "action_digest": approval.action_plan_digest,
                        "parameter_digest": approval.parameter_digest,
                        "evidence_digest": approval.evidence_digest,
                        "data_digest": approval.data_snapshot_digest,
                        "policy_digest": approval.policy_version_digest,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "approval_expiry": approval.expires_at,
                    },
                )
            )
            if dependency is None:
                raise ArtifactDependencyMismatch(
                    "Approval does not exactly match its ActionPlan and Run"
                )
            self.session.execute(
                sa.text(
                    "INSERT INTO approval_records "
                    "(id, tenant_id, natural_key, digest, action_plan_digest, parameter_digest, "
                    "evidence_digest, data_snapshot_digest, policy_version_digest, approved_by, allowed_uses, "
                    "expires_at, idempotency_operation, idempotency_key, fact_digest, created_at, created_by, updated_by) "
                    "VALUES (:id, :tenant_id, :natural_key, :digest, :plan_digest, :parameter_digest, "
                    ":evidence_digest, :data_digest, :policy_digest, :approved_by, :allowed_uses, :expires_at, "
                    "'persist', :key, :digest, :created_at, :approved_by, :approved_by)"
                ),
                {
                    "id": approval.approval_id,
                    "tenant_id": actor.tenant_id,
                    "natural_key": str(approval.approval_id),
                    "digest": approval.digest,
                    "plan_digest": approval.action_plan_digest,
                    "parameter_digest": approval.parameter_digest,
                    "evidence_digest": approval.evidence_digest,
                    "data_digest": approval.data_snapshot_digest,
                    "policy_digest": approval.policy_version_digest,
                    "approved_by": actor.human_id,
                    "allowed_uses": approval.allowed_uses,
                    "expires_at": approval.expires_at,
                    "key": idempotency_key,
                    "created_at": approval.created_at,
                },
            )
            return approval

    def put_decision(
        self, decision: DecisionRecord, *, idempotency_key: str, principal: object
    ) -> DecisionRecord:
        with self.transaction(principal) as actor:
            if decision.tenant_id != str(actor.tenant_id) or decision.decided_by != str(
                actor.human_id
            ):
                raise ArtifactDependencyMismatch(
                    "Decision authority is not the current human"
                )
            self.lock_idempotency(actor.tenant_id, "decision", idempotency_key)
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT digest FROM decision_records WHERE tenant_id = :tenant_id "
                        "AND idempotency_operation = 'persist' AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                if str(existing["digest"]) != decision.digest:
                    raise RuntimeIdempotencyConflict(
                        "Decision key has different immutable content"
                    )
                return decision
            artifact = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT evidence_digests FROM artifacts "
                        "WHERE tenant_id = :tenant_id AND digest = :artifact_digest"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "artifact_digest": decision.artifact_digest,
                    },
                )
            )
            if artifact is None:
                raise ArtifactDependencyMismatch(
                    "Decision Artifact is not visible to the current tenant"
                )
            artifact_evidence = {
                str(value) for value in (artifact["evidence_digests"] or ())
            }
            if any(
                evidence_digest not in artifact_evidence
                for evidence_digest in decision.evidence_digests
            ):
                raise ArtifactDependencyMismatch(
                    "Decision evidence is not bound to Artifact"
                )
            self.session.execute(
                sa.text(
                    "INSERT INTO decision_records "
                    "(id, tenant_id, natural_key, digest, artifact_digest, decision, decided_by, evidence_digests, "
                    "idempotency_operation, idempotency_key, fact_digest, created_at, created_by, updated_by) "
                    "VALUES (:id, :tenant_id, :natural_key, :digest, :artifact_digest, :decision, :decided_by, "
                    "CAST(:evidence AS jsonb), 'persist', :key, :digest, :created_at, :decided_by, :decided_by)"
                ),
                {
                    "id": decision.decision_id,
                    "tenant_id": actor.tenant_id,
                    "natural_key": str(decision.decision_id),
                    "digest": decision.digest,
                    "artifact_digest": decision.artifact_digest,
                    "decision": decision.decision,
                    "decided_by": actor.human_id,
                    "evidence": json.dumps(list(decision.evidence_digests)),
                    "key": idempotency_key,
                    "created_at": decision.created_at,
                },
            )
            return decision

    def put_execution_receipt(
        self, receipt: ExecutionReceipt, *, principal: object
    ) -> ExecutionReceipt:
        del receipt, principal
        raise RuntimeRepositoryAuthorityError(
            "ExecutionReceipt can only be minted by a fenced side-effect transition"
        )

    def record_execution_outcome(
        self,
        *,
        run_id: UUID,
        lease: LeaseToken,
        action_plan_digest: str,
        approval_digest: str,
        status: str,
        effect_reference: str,
        occurred_at: datetime,
        executor_outcome_digest: str,
        idempotency_key: str,
        principal: object,
    ) -> ExecutionReceipt:
        del (
            run_id,
            lease,
            action_plan_digest,
            approval_digest,
            status,
            effect_reference,
            occurred_at,
            executor_outcome_digest,
            idempotency_key,
            principal,
        )
        raise RuntimeRepositoryAuthorityError(
            "raw executor outcomes are not accepted; reserve, authenticate, and complete"
        )

    def _execution_authority(
        self,
        *,
        actor: Any,
        run_id: UUID,
        lease: LeaseToken,
        action_plan_digest: str,
        approval_digest: str,
    ) -> Mapping[str, Any] | None:
        return _mapping(
            self.session.execute(
                sa.text(_EXECUTION_AUTHORITY_SQL),
                {
                    "tenant_id": actor.tenant_id,
                    "run_id": run_id,
                    "human_id": actor.human_id,
                    "employee_id": actor.employee_id,
                    "authorization_digest": actor.authorization_digest,
                    "policy_watermark": actor.policy_watermark,
                    "relationship_watermark": actor.relationship_watermark,
                    "revocation_watermark": actor.revocation_watermark,
                    "epoch": lease.epoch,
                    "lease_id": lease.lease_id,
                    "host_id": lease.host_session_id,
                    "issued_at": lease.issued_at,
                    "expires_at": lease.expires_at,
                    "action_digest": action_plan_digest,
                    "approval_digest": approval_digest,
                },
            )
        )

    def reserve_execution(
        self,
        *,
        run_id: UUID,
        lease: LeaseToken,
        action_plan_digest: str,
        approval_digest: str,
        ttl: timedelta,
        idempotency_key: str,
        principal: object,
    ) -> SideEffectReservationRecord:
        if ttl.total_seconds() <= 0:
            raise ValueError("side-effect reservation ttl must be positive")
        if lease.run_id != run_id:
            raise StaleLease("side-effect reservation Lease is for another Run")
        with self.transaction(principal) as actor:
            self.lock_idempotency(
                actor.tenant_id, "side-effect", run_id, idempotency_key
            )
            self.lock_idempotency(
                actor.tenant_id, "side-effect-approval-use", approval_digest
            )
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT {_SIDE_EFFECT_COLUMNS} FROM side_effect_ledger "
                        "WHERE tenant_id = :tenant_id AND run_id = :run_id "
                        "AND idempotency_key = :key"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "key": idempotency_key,
                    },
                )
            )
            if existing is not None:
                replay = _side_effect_reservation(existing)
                if (
                    replay.lease_id,
                    replay.host_session_id,
                    replay.lease_epoch,
                    replay.action_plan_digest,
                    replay.approval_digest,
                ) != (
                    lease.lease_id,
                    lease.host_session_id,
                    lease.epoch,
                    action_plan_digest,
                    approval_digest,
                ):
                    raise RuntimeIdempotencyConflict(
                        "side-effect reservation key has different dependencies"
                    )
                return replay
            authority = self._execution_authority(
                actor=actor,
                run_id=run_id,
                lease=lease,
                action_plan_digest=action_plan_digest,
                approval_digest=approval_digest,
            )
            if authority is None:
                raise StaleLease(
                    "side-effect reservation requires current Lease, Run, assignment, policy, and approval"
                )
            used = self.session.execute(
                sa.text(
                    "SELECT count(*) FROM side_effect_ledger WHERE tenant_id = :tenant_id "
                    "AND approval_digest = :approval_digest"
                ),
                {
                    "tenant_id": actor.tenant_id,
                    "approval_digest": approval_digest,
                },
            ).scalar_one()  # type: ignore[attr-defined]
            if int(used) >= int(authority["allowed_uses"]):
                raise ArtifactDependencyMismatch("Approval allowed uses are exhausted")
            reserved_at = authority["database_now"]
            expires_at = min(reserved_at + ttl, authority["authority_expires_at"])
            identifier = uuid4()
            reservation_digest = canonical_content_digest(
                "side-effect-reservation",
                "1.0",
                {
                    "id": str(identifier),
                    "tenant_id": str(actor.tenant_id),
                    "run_id": str(run_id),
                    "lease_id": str(lease.lease_id),
                    "host_session_id": str(lease.host_session_id),
                    "lease_epoch": lease.epoch,
                    "action_plan_digest": action_plan_digest,
                    "approval_digest": approval_digest,
                    "idempotency_key": idempotency_key,
                    "reserved_at": reserved_at,
                    "expires_at": expires_at,
                },
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO side_effect_ledger "
                        "(id, tenant_id, natural_key, run_id, execution_lease_id, host_session_id, "
                        "action_plan_digest, approval_digest, reservation_digest, lease_epoch, state, "
                        "state_version, reserved_at, reservation_expires_at, idempotency_operation, "
                        "idempotency_key, fact_digest, created_at, created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :natural_key, :run_id, :lease_id, :host_id, "
                        ":action_digest, :approval_digest, :reservation_digest, :epoch, 'RESERVED', 0, "
                        ":reserved_at, :expires_at, 'reserve', :key, :reservation_digest, "
                        ":reserved_at, :actor, :actor) "
                        f"RETURNING {_SIDE_EFFECT_COLUMNS}"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": f"{run_id}:{idempotency_key}",
                        "run_id": run_id,
                        "lease_id": lease.lease_id,
                        "host_id": lease.host_session_id,
                        "action_digest": action_plan_digest,
                        "approval_digest": approval_digest,
                        "reservation_digest": reservation_digest,
                        "epoch": lease.epoch,
                        "reserved_at": reserved_at,
                        "expires_at": expires_at,
                        "key": idempotency_key,
                        "actor": actor.human_id,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound(
                    "side-effect reservation was not persisted"
                )
            return _side_effect_reservation(row, acquired=True)

    def record_executor_outcome(
        self, *, outcome: object, principal: object
    ) -> SideEffectReservationRecord:
        raise RuntimeRepositoryAuthorityError(
            "executor outcomes must cross the separate executor database-role boundary"
        )

    def complete_execution(
        self, *, reservation_id: UUID, principal: object
    ) -> ExecutionReceipt:
        with self.transaction(principal) as actor:
            self.lock_idempotency(
                actor.tenant_id, "side-effect-reservation", reservation_id
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT ledger.{_SIDE_EFFECT_COLUMNS.replace(', ', ', ledger.')}, "
                        "lease.issued_at AS lease_issued_at, lease.expires_at AS lease_expires_at, "
                        "receipt.id AS receipt_id, receipt.digest AS receipt_digest, "
                        "receipt.status AS receipt_status, receipt.effect_reference AS receipt_effect_reference, "
                        "receipt.occurred_at AS receipt_occurred_at "
                        "FROM side_effect_ledger ledger "
                        "JOIN execution_leases lease ON lease.tenant_id = ledger.tenant_id "
                        "AND lease.id = ledger.execution_lease_id "
                        "LEFT JOIN execution_receipts receipt ON receipt.tenant_id = ledger.tenant_id "
                        "AND receipt.digest = ledger.execution_receipt_digest "
                        "WHERE ledger.tenant_id = :tenant_id AND ledger.id = :id"
                    ),
                    {"tenant_id": actor.tenant_id, "id": reservation_id},
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("side-effect reservation is not visible")
            reservation = _side_effect_reservation(row)
            if reservation.state in {
                "SUCCEEDED",
                "FAILED",
                "INDETERMINATE",
                "COMPENSATED",
            }:
                if row.get("receipt_id") is None:
                    raise ArtifactDependencyMismatch(
                        "completed side effect has no immutable receipt"
                    )
                return ExecutionReceipt(
                    tenant_id=str(actor.tenant_id),
                    receipt_id=UUID(str(row["receipt_id"])),
                    action_plan_digest=reservation.action_plan_digest,
                    approval_digest=reservation.approval_digest,
                    idempotency_key=reservation.idempotency_key,
                    status=row["receipt_status"],
                    effect_reference=str(row["receipt_effect_reference"]),
                    occurred_at=row["receipt_occurred_at"],
                    digest=str(row["receipt_digest"]),
                )
            if reservation.state != "OUTCOME_RECORDED":
                raise ArtifactDependencyMismatch(
                    "side-effect completion requires an authenticated executor outcome"
                )
            lease = LeaseToken(
                lease_id=reservation.lease_id,
                run_id=reservation.run_id,
                host_session_id=reservation.host_session_id,
                epoch=reservation.lease_epoch,
                issued_at=row["lease_issued_at"],
                expires_at=row["lease_expires_at"],
            )
            authority = self._execution_authority(
                actor=actor,
                run_id=reservation.run_id,
                lease=lease,
                action_plan_digest=reservation.action_plan_digest,
                approval_digest=reservation.approval_digest,
            )
            if authority is None or reservation.expires_at <= authority["database_now"]:
                raise StaleLease(
                    "receipt completion requires current Run, Lease, assignment, policy, and watermarks"
                )
            persisted = self.session.execute(
                sa.text("SELECT public.runtime_complete_execution(:reservation_id)"),
                {
                    "reservation_id": reservation.id,
                },
            ).scalar_one()  # type: ignore[attr-defined]
            if not isinstance(persisted, Mapping):
                raise RuntimeResourceNotFound("execution receipt was not persisted")
            occurred_at = persisted["occurred_at"]
            if isinstance(occurred_at, str):
                occurred_at = datetime.fromisoformat(occurred_at)
            return ExecutionReceipt(
                tenant_id=str(persisted["tenant_id"]),
                receipt_id=UUID(str(persisted["id"])),
                action_plan_digest=str(persisted["action_plan_digest"]),
                approval_digest=str(persisted["approval_digest"]),
                idempotency_key=str(persisted["idempotency_key"]),
                status=persisted["status"],
                effect_reference=str(persisted["effect_reference"]),
                occurred_at=occurred_at,
                digest=str(persisted["digest"]),
            )


class ExecutorOutcomeRepository:
    """Separate database-role boundary for authenticated executor outcomes."""

    def __init__(self, session: Any) -> None:
        self.session = session

    def _clear_executor_context(self) -> None:
        """Clear the transaction-local executor role and Runtime identity."""

        self.session.exec_driver_sql("RESET ROLE")
        for setting in (
            "app.correlation_id",
            "app.principal_id",
            "app.tenant_id",
        ):
            self.session.execute(
                sa.text("SELECT set_config(:setting, '', true)"),
                {"setting": setting},
            )

    def record(self, *, outcome: object) -> SideEffectReservationRecord:
        verified = require_validated_executor_outcome(outcome)
        self.session.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_executor")
        try:
            row = self.session.execute(
                sa.text(
                    "SELECT public.runtime_record_executor_outcome("
                    ":reservation_id, :reservation_digest, :tenant_id, :run_id, :lease_id, "
                    ":host_id, :epoch, :status, :effect_reference, :occurred_at, "
                    ":outcome_digest)"
                ),
                {
                    "reservation_id": verified.reservation_id,
                    "reservation_digest": verified.reservation_digest,
                    "tenant_id": verified.tenant_id,
                    "run_id": verified.run_id,
                    "lease_id": verified.lease_id,
                    "host_id": verified.host_session_id,
                    "epoch": verified.lease_epoch,
                    "status": verified.status,
                    "effect_reference": verified.effect_reference,
                    "occurred_at": verified.occurred_at,
                    "outcome_digest": verified.outcome_digest,
                },
            ).scalar_one()  # type: ignore[attr-defined]
            if not isinstance(row, Mapping):
                raise RuntimeResourceNotFound("recorded executor outcome disappeared")
            decoded = dict(row)
            for key in ("reserved_at", "reservation_expires_at"):
                value = decoded[key]
                if isinstance(value, str):
                    decoded[key] = datetime.fromisoformat(value)
            result = _side_effect_reservation(decoded)
        except BaseException as error:
            # A failed PostgreSQL statement aborts the transaction, so cleanup
            # may itself fail. Preserve the original database/authority error;
            # the transaction owner must roll back the aborted transaction.
            try:
                self._clear_executor_context()
            except Exception as cleanup_error:  # noqa: BLE001 -- preserve the original authority error
                error.add_note(
                    f"executor context cleanup deferred to transaction rollback: {cleanup_error}"
                )
            raise
        else:
            self._clear_executor_context()
            return result


class RuntimeMaintenanceRepository:
    """Least-privilege terminal cleanup and fencing database-role boundary."""

    def __init__(self, session: Any) -> None:
        self.session = session

    def _finish(self) -> None:
        self.session.exec_driver_sql("RESET ROLE")
        for setting in (
            "app.correlation_id",
            "app.principal_id",
            "app.tenant_id",
        ):
            self.session.execute(
                sa.text("SELECT set_config(:setting, '', true)"),
                {"setting": setting},
            )

    def fence_host_session(self, *, host_session_id: UUID) -> None:
        self.session.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_maintenance")
        fenced = self.session.execute(
            sa.text("SELECT public.runtime_maintenance_fence_host_session(:host_id)"),
            {"host_id": host_session_id},
        ).scalar_one()  # type: ignore[attr-defined]
        self._finish()
        if not fenced:
            raise HostSessionRevoked(
                "maintenance fencing did not reach a terminal state"
            )

    def cleanup_run(self, *, run_id: UUID) -> tuple[PersistedAssemblyReceipt, ...]:
        self.session.exec_driver_sql("SET LOCAL ROLE metaplatform_runtime_maintenance")
        values = (
            self.session.execute(
                sa.text(
                    "SELECT cleanup FROM public.runtime_maintenance_cleanup_run(:run_id) AS cleanup"
                ),
                {"run_id": run_id},
            )
            .scalars()
            .all()
        )  # type: ignore[attr-defined]
        self._finish()
        receipts: list[PersistedAssemblyReceipt] = []
        for value in values:
            if not isinstance(value, Mapping):
                raise RuntimeResourceNotFound("maintenance cleanup receipt disappeared")
            created_at = value["created_at"]
            expires_at = value["expires_at"]
            if isinstance(created_at, str):
                created_at = datetime.fromisoformat(created_at).astimezone(UTC)
            if isinstance(expires_at, str):
                expires_at = datetime.fromisoformat(expires_at).astimezone(UTC)
            receipts.append(
                PersistedAssemblyReceipt(
                    id=UUID(str(value["id"])),
                    tenant_id=UUID(str(value["tenant_id"])),
                    run_id=UUID(str(value["run_id"])),
                    assembly_plan_id=UUID(str(value["assembly_plan_id"])),
                    employee_instance_id=UUID(str(value["employee_instance_id"])),
                    receipt_kind="CLEANED",
                    digest=str(value["digest"]),
                    employee_version_digest=str(value["employee_version_digest"]),
                    capability_catalog_digest=str(value["capability_catalog_digest"]),
                    knowledge_snapshot_digest=str(value["knowledge_snapshot_digest"]),
                    model_policy_digest=str(value["model_policy_digest"]),
                    memory_policy_digest=str(value["memory_policy_digest"]),
                    authorization_digest=str(value["authorization_digest"]),
                    approval_digest=str(value["approval_digest"]),
                    created_at=created_at,
                    expires_at=expires_at,
                )
            )
        return tuple(receipts)


__all__ = [
    "ArtifactCoreRepository",
    "ArtifactDependencyMismatch",
    "DeadLetterQueueRecord",
    "ExecutorOutcomeRepository",
    "HostSessionRevoked",
    "RuntimeCommandRecord",
    "RuntimeIdempotencyConflict",
    "RuntimeMaintenanceRepository",
    "RuntimeRepository",
    "RuntimeResourceNotFound",
]
