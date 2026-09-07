"""PostgreSQL-backed minimum-intersection dynamic employee assembly."""

from __future__ import annotations

import json
from collections.abc import Mapping
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any, cast
from uuid import UUID, uuid4

import sqlalchemy as sa
from mate_kernel.artifact.contracts import canonical_content_digest
from mate_kernel.runtime.contracts import (
    AssemblyReceipt,
    DelegationEscalation,
    EmployeeAssemblyPlan,
    EphemeralEmployeeInstance,
    LeaseToken,
)

from mate_tech_orchestrator.repositories.sql_models import (
    EmployeeAssemblyPlanRecord,
    PersistedAssemblyReceipt,
)
from mate_tech_orchestrator.repositories.sql_store import PostgreSQLAuthorityStore
from mate_tech_orchestrator.runtime.repository import (
    RuntimeIdempotencyConflict,
    _run,
)


class EmployeeAssemblyNotFound(LookupError):
    """The assembly plan or temporary employee is not tenant-visible."""


class EphemeralEmployeeUnavailable(PermissionError):
    """The temporary employee is expired, revoked, cleaned, or absent."""


def _mapping(result: Any) -> Mapping[str, Any] | None:
    return result.mappings().one_or_none()  # type: ignore[attr-defined,no-any-return]


def _scope_set(value: Any) -> frozenset[str]:
    return frozenset(str(item) for item in value)  # type: ignore[union-attr]


def _utc_iso(value: datetime) -> str:
    """Normalize equivalent timezone representations before digest binding."""
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


_PLAN_COLUMNS = (
    "id, tenant_id, plan_key, state, state_version, run_id, action_plan_digest, "
    "assignment_digest, resource_policy_digest, employee_id, employee_version_id, "
    "employee_version_digest, capability_catalog_digest, knowledge_snapshot_digest, "
    "model_policy_digest, memory_policy_digest, authorization_digest, approval_digest, "
    "human_grants, employee_capabilities, resource_policy_scopes, plan_scopes, budget, expires_at"
)


def _plan(row: Mapping[str, Any]) -> EmployeeAssemblyPlanRecord:
    return EmployeeAssemblyPlanRecord(
        id=UUID(str(row["id"])),
        tenant_id=UUID(str(row["tenant_id"])),
        plan_key=str(row["plan_key"]),
        state=str(row["state"]),
        state_version=int(row["state_version"]),
        run_id=UUID(str(row["run_id"])),
        action_plan_digest=str(row["action_plan_digest"]),
        assignment_digest=str(row["assignment_digest"]),
        resource_policy_digest=str(row["resource_policy_digest"]),
        employee_id=str(row["employee_id"]),
        employee_version_id=UUID(str(row["employee_version_id"])),
        employee_version_digest=str(row["employee_version_digest"]),
        capability_catalog_digest=str(row["capability_catalog_digest"]),
        knowledge_snapshot_digest=str(row["knowledge_snapshot_digest"]),
        model_policy_digest=str(row["model_policy_digest"]),
        memory_policy_digest=str(row["memory_policy_digest"]),
        authorization_digest=str(row["authorization_digest"]),
        approval_digest=str(row["approval_digest"]),
        human_grants=_scope_set(row["human_grants"]),
        employee_capabilities=_scope_set(row["employee_capabilities"]),
        resource_policy_scopes=_scope_set(row["resource_policy_scopes"]),
        plan_scopes=_scope_set(row["plan_scopes"]),
        budget=Decimal(str(row["budget"])),
        expires_at=row["expires_at"],
    )


def _ephemeral(row: Mapping[str, Any]) -> EphemeralEmployeeInstance:
    return EphemeralEmployeeInstance(
        id=UUID(str(row["id"])),
        tenant_id=str(row["tenant_id"]),
        run_id=UUID(str(row["run_id"])),
        assembly_plan_id=UUID(str(row["assembly_plan_id"])),
        employee_id=str(row["employee_id"]),
        employee_version_digest=str(row["employee_version_digest"]),
        capability_catalog_digest=str(row["capability_catalog_digest"]),
        knowledge_snapshot_digest=str(row["knowledge_snapshot_digest"]),
        model_policy_digest=str(row["model_policy_digest"]),
        memory_policy_digest=str(row["memory_policy_digest"]),
        authorization_digest=str(row["authorization_digest"]),
        scopes=_scope_set(row["scopes"]),
        budget=Decimal(str(row["budget"])),
        created_at=row["created_at"],
        expires_at=row["expires_at"],
    )


def _receipt(row: Mapping[str, Any]) -> AssemblyReceipt:
    return AssemblyReceipt(
        receipt_kind=str(row["receipt_kind"]),  # type: ignore[arg-type]
        id=UUID(str(row["receipt_id"])),
        tenant_id=str(row["tenant_id"]),
        run_id=UUID(str(row["receipt_run_id"])),
        assembly_plan_id=UUID(str(row["receipt_plan_id"])),
        employee_instance_id=UUID(str(row["employee_instance_id"])),
        employee_version_digest=str(row["receipt_employee_version_digest"]),
        capability_catalog_digest=str(row["receipt_capability_catalog_digest"]),
        knowledge_snapshot_digest=str(row["receipt_knowledge_snapshot_digest"]),
        model_policy_digest=str(row["receipt_model_policy_digest"]),
        memory_policy_digest=str(row["receipt_memory_policy_digest"]),
        authorization_digest=str(row["receipt_authorization_digest"]),
        approval_digest=str(row["receipt_approval_digest"]),
        created_at=row["receipt_created_at"],
        expires_at=row["receipt_expires_at"],
        digest=str(row["receipt_digest"]),
    )


class EmployeeAssemblyService(PostgreSQLAuthorityStore):
    def create_plan(
        self,
        *,
        plan_key: str,
        state: str,
        employee_id: str,
        employee_version_id: UUID,
        employee_version_digest: str,
        capability_catalog_digest: str,
        knowledge_snapshot_digest: str,
        model_policy_digest: str,
        memory_policy_digest: str,
        authorization_digest: str,
        approval_digest: str,
        human_grants: frozenset[str],
        employee_capabilities: frozenset[str],
        resource_policy_scopes: frozenset[str],
        plan_scopes: frozenset[str],
        budget: Decimal | int,
        expires_at: datetime,
        idempotency_key: str,
        principal: object,
    ) -> EmployeeAssemblyPlanRecord:
        if state not in {"DRAFT", "APPROVED", "REVOKED", "EXPIRED"}:
            raise ValueError("assembly plan state is invalid")
        if any(
            not value
            for value in (
                human_grants,
                employee_capabilities,
                resource_policy_scopes,
                plan_scopes,
            )
        ):
            raise ValueError("every assembly authority set must be non-empty")
        if Decimal(str(budget)) <= 0:
            raise ValueError("assembly budget must be positive")
        with self.transaction(principal) as actor:
            authority = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT run.id AS run_id, run.employee_subject_id, run.employee_version_id, "
                        "run.employee_version_digest, run.assignment_digest, run.authorization_digest, "
                        "run.capability_catalog_digest, run.knowledge_policy_digest, "
                        "run.model_policy_digest, run.memory_policy_digest, run.scopes AS run_scopes, "
                        "run.budget AS run_budget, run.deadline AS run_deadline, "
                        "version.capabilities, assignment.granted_scopes, binding.binding_digest, "
                        "binding.allowed_scopes, action.digest AS action_plan_digest, action.parameters, "
                        "action.parameter_digest, action.evidence_digest, action.data_snapshot_digest, "
                        "action.expires_at AS action_expires_at, approval.expires_at AS approval_expires_at "
                        "FROM approval_records approval JOIN action_plans action "
                        "ON action.tenant_id = approval.tenant_id "
                        "AND action.digest = approval.action_plan_digest "
                        "JOIN employee_runs run ON run.tenant_id = action.tenant_id "
                        "AND run.id = action.run_id JOIN business_sessions session "
                        "ON session.tenant_id = run.tenant_id AND session.id = run.business_session_id "
                        "JOIN employee_versions version "
                        "ON version.tenant_id = run.tenant_id AND version.id = run.employee_version_id "
                        "AND version.digest = run.employee_version_digest "
                        "JOIN employee_assignments assignment ON assignment.tenant_id = run.tenant_id "
                        "AND assignment.id = run.assignment_id AND assignment.digest = run.assignment_digest "
                        "JOIN employee_policy_bindings binding ON binding.tenant_id = run.tenant_id "
                        "AND binding.employee_instance_id = run.employee_instance_id "
                        "AND binding.assignment_id = assignment.id "
                        "AND binding.assignment_digest = assignment.digest "
                        "AND binding.policy_version_digest = run.model_policy_digest "
                        "WHERE approval.tenant_id = :tenant_id AND approval.digest = :approval_digest "
                        "AND approval.approved_by = :human_id AND approval.allowed_uses > 0 "
                        "AND approval.expires_at > timezone('utc', now()) "
                        "AND approval.parameter_digest = action.parameter_digest "
                        "AND approval.evidence_digest = action.evidence_digest "
                        "AND approval.data_snapshot_digest = action.data_snapshot_digest "
                        "AND approval.policy_version_digest = run.model_policy_digest "
                        "AND action.expires_at > timezone('utc', now()) "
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
                        "AND version.state = 'PUBLISHED' AND assignment.state = 'ACTIVE' "
                        "AND (assignment.expires_at IS NULL OR assignment.expires_at > timezone('utc', now())) "
                        "AND public.runtime_assignment_authority_current(assignment.id) "
                        "AND binding.state = 'ACTIVE' AND binding.expires_at > timezone('utc', now()) "
                        "AND public.runtime_policy_binding_authority_current(binding.id)"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "approval_digest": approval_digest,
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
                raise ValueError(
                    "assembly approval or authoritative inputs are unavailable"
                )
            parameters = authority["parameters"]
            if not isinstance(parameters, Mapping):
                raise DelegationEscalation("approved assembly parameters are malformed")
            raw_expires = str(parameters.get("expires_at", ""))
            try:
                approved_expires = datetime.fromisoformat(raw_expires)
            except ValueError as error:
                raise DelegationEscalation(
                    "approved assembly expiry is malformed"
                ) from error
            approved_plan_scopes = _scope_set(parameters.get("plan_scopes", ()))
            derived = (
                str(authority["employee_subject_id"]),
                UUID(str(authority["employee_version_id"])),
                str(authority["employee_version_digest"]),
                str(authority["capability_catalog_digest"]),
                str(authority["knowledge_policy_digest"]),
                str(authority["model_policy_digest"]),
                str(authority["memory_policy_digest"]),
                str(authority["authorization_digest"]),
                _scope_set(authority["granted_scopes"]),
                _scope_set(authority["capabilities"]),
                _scope_set(authority["allowed_scopes"]),
                approved_plan_scopes,
                Decimal(str(parameters.get("budget"))),
                approved_expires,
            )
            claimed = (
                employee_id,
                employee_version_id,
                employee_version_digest,
                capability_catalog_digest,
                knowledge_snapshot_digest,
                model_policy_digest,
                memory_policy_digest,
                authorization_digest,
                human_grants,
                employee_capabilities,
                resource_policy_scopes,
                plan_scopes,
                Decimal(str(budget)),
                expires_at,
            )
            expected_parameters = {
                "operation": "assemble-employee",
                "plan_key": plan_key,
                "state": state,
                "run_id": str(authority["run_id"]),
                "employee_id": employee_id,
                "employee_version_id": str(employee_version_id),
                "employee_version_digest": employee_version_digest,
                "capability_catalog_digest": capability_catalog_digest,
                "knowledge_snapshot_digest": knowledge_snapshot_digest,
                "model_policy_digest": model_policy_digest,
                "memory_policy_digest": memory_policy_digest,
                "authorization_digest": authorization_digest,
                "policy_watermark": actor.policy_watermark,
                "relationship_watermark": actor.relationship_watermark,
                "revocation_watermark": actor.revocation_watermark,
                "assignment_digest": str(authority["assignment_digest"]),
                "resource_policy_digest": str(authority["binding_digest"]),
                "human_grants": sorted(human_grants),
                "employee_capabilities": sorted(employee_capabilities),
                "resource_policy_scopes": sorted(resource_policy_scopes),
                "plan_scopes": sorted(plan_scopes),
                "run_scopes": sorted(_scope_set(authority["run_scopes"])),
                "budget": str(budget),
                "run_deadline": _utc_iso(authority["run_deadline"]),
                "expires_at": _utc_iso(expires_at),
            }
            normalized_parameters = dict(parameters)
            for timestamp_key in ("run_deadline", "expires_at"):
                try:
                    normalized_parameters[timestamp_key] = _utc_iso(
                        datetime.fromisoformat(str(normalized_parameters[timestamp_key]))
                    )
                except (KeyError, TypeError, ValueError) as error:
                    raise DelegationEscalation(
                        f"approved assembly {timestamp_key} is malformed"
                    ) from error
            if derived != claimed or normalized_parameters != expected_parameters:
                raise DelegationEscalation(
                    "caller assembly claims do not match authoritative approved inputs"
                )
            if (
                expires_at > authority["approval_expires_at"]
                or expires_at > authority["action_expires_at"]
                or expires_at > authority["run_deadline"]
                or Decimal(str(budget)) > Decimal(str(authority["run_budget"]))
            ):
                raise DelegationEscalation(
                    "approved assembly exceeds Run, ActionPlan, or Approval bounds"
                )
            self.lock_idempotency(actor.tenant_id, "assembly-plan", idempotency_key)
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT {_PLAN_COLUMNS} FROM employee_assembly_plans "
                        "WHERE tenant_id = :tenant_id AND idempotency_operation = 'create' "
                        "AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                replay = _plan(existing)
                if (
                    replay.plan_key,
                    replay.run_id,
                    replay.action_plan_digest,
                    replay.approval_digest,
                    replay.human_grants,
                    replay.employee_capabilities,
                    replay.resource_policy_scopes,
                    replay.plan_scopes,
                    replay.budget,
                    replay.expires_at,
                ) != (
                    plan_key,
                    UUID(str(authority["run_id"])),
                    str(authority["action_plan_digest"]),
                    approval_digest,
                    human_grants,
                    employee_capabilities,
                    resource_policy_scopes,
                    plan_scopes,
                    Decimal(str(budget)),
                    expires_at,
                ):
                    raise RuntimeIdempotencyConflict(
                        "assembly plan key has different content"
                    )
                return replay
            identifier = uuid4()
            digest = canonical_content_digest(
                "employee-assembly-plan",
                "1.0",
                {
                    "id": str(identifier),
                    "run_id": str(authority["run_id"]),
                    "action_plan_digest": str(authority["action_plan_digest"]),
                    "assignment_digest": str(authority["assignment_digest"]),
                    "resource_policy_digest": str(authority["binding_digest"]),
                    "employee_id": employee_id,
                    "employee_version_digest": employee_version_digest,
                    "capability_catalog_digest": capability_catalog_digest,
                    "knowledge_snapshot_digest": knowledge_snapshot_digest,
                    "model_policy_digest": model_policy_digest,
                    "memory_policy_digest": memory_policy_digest,
                    "authorization_digest": authorization_digest,
                    "approval_digest": approval_digest,
                    "human_grants": sorted(human_grants),
                    "employee_capabilities": sorted(employee_capabilities),
                    "resource_policy_scopes": sorted(resource_policy_scopes),
                    "plan_scopes": sorted(plan_scopes),
                    "budget": str(budget),
                    "expires_at": expires_at,
                },
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO employee_assembly_plans "
                        "(id, tenant_id, natural_key, plan_key, state, state_version, employee_id, "
                        "run_id, action_plan_digest, assignment_digest, resource_policy_digest, "
                        "employee_version_id, employee_version_digest, capability_catalog_digest, "
                        "knowledge_snapshot_digest, model_policy_digest, memory_policy_digest, "
                        "authorization_digest, approval_digest, human_grants, employee_capabilities, "
                        "resource_policy_scopes, plan_scopes, budget, expires_at, idempotency_operation, "
                        "idempotency_key, fact_digest, created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :natural_key, :plan_key, :state, 0, :employee_id, "
                        ":run_id, :action_plan_digest, :assignment_digest, :resource_policy_digest, :version_id, "
                        ":version_digest, :catalog_digest, :knowledge_digest, :model_digest, :memory_digest, "
                        ":authorization_digest, :approval_digest, CAST(:human_grants AS jsonb), "
                        "CAST(:employee_capabilities AS jsonb), CAST(:resource_scopes AS jsonb), "
                        "CAST(:plan_scopes AS jsonb), :budget, :expires_at, 'create', :idempotency_key, "
                        ":digest, :actor, :actor) "
                        f"RETURNING {_PLAN_COLUMNS}"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": plan_key,
                        "plan_key": plan_key,
                        "state": state,
                        "employee_id": employee_id,
                        "run_id": authority["run_id"],
                        "action_plan_digest": authority["action_plan_digest"],
                        "assignment_digest": authority["assignment_digest"],
                        "resource_policy_digest": authority["binding_digest"],
                        "version_id": employee_version_id,
                        "version_digest": employee_version_digest,
                        "catalog_digest": capability_catalog_digest,
                        "knowledge_digest": knowledge_snapshot_digest,
                        "model_digest": model_policy_digest,
                        "memory_digest": memory_policy_digest,
                        "authorization_digest": authorization_digest,
                        "approval_digest": approval_digest,
                        "human_grants": json.dumps(sorted(human_grants)),
                        "employee_capabilities": json.dumps(
                            sorted(employee_capabilities)
                        ),
                        "resource_scopes": json.dumps(sorted(resource_policy_scopes)),
                        "plan_scopes": json.dumps(sorted(plan_scopes)),
                        "budget": budget,
                        "expires_at": expires_at,
                        "idempotency_key": idempotency_key,
                        "digest": digest,
                        "actor": actor.human_id,
                    },
                )
            )
            if row is None:
                raise EmployeeAssemblyNotFound("assembly plan was not persisted")
            return _plan(row)

    def assemble(
        self,
        *,
        plan_id: UUID,
        run_id: UUID,
        idempotency_key: str,
        principal: object,
    ) -> tuple[EphemeralEmployeeInstance, AssemblyReceipt]:
        with self.transaction(principal) as actor:
            plan_row = _mapping(
                self.session.execute(
                    sa.text(
                        f"SELECT {_PLAN_COLUMNS} FROM employee_assembly_plans "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {"tenant_id": actor.tenant_id, "id": plan_id},
                )
            )
            run_row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT run.* FROM employee_runs run "
                        "JOIN business_sessions session ON session.tenant_id = run.tenant_id "
                        "AND session.id = run.business_session_id "
                        "JOIN employee_assignments assignment ON assignment.tenant_id = run.tenant_id "
                        "AND assignment.id = run.assignment_id AND assignment.digest = run.assignment_digest "
                        "WHERE run.tenant_id = :tenant_id AND run.id = :id "
                        "AND session.state = 'OPEN' AND session.created_by_human_id = :human_id "
                        "AND session.user_context_projection_digest = assignment.user_context_projection_digest "
                        "AND session.authorization_digest = :authorization_digest "
                        "AND session.policy_watermark = :policy_watermark "
                        "AND session.relationship_watermark = :relationship_watermark "
                        "AND session.revocation_watermark = :revocation_watermark"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "id": run_id,
                        "human_id": actor.human_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if plan_row is None:
                raise EmployeeAssemblyNotFound("assembly plan or Run is not visible")
            if run_row is None:
                raise EphemeralEmployeeUnavailable(
                    "historical assembly replay cannot reconstruct an active contract"
                )
            plan = _plan(plan_row)
            run = _run(run_row)
            if plan.run_id != run_id:
                raise DelegationEscalation(
                    "assembly plan is not bound to the requested Run"
                )
            if plan.state != "APPROVED":
                raise DelegationEscalation(
                    "only an approved EmployeeAssemblyPlan may execute"
                )
            self.lock_idempotency(actor.tenant_id, "assemble", idempotency_key)
            replay = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT e.id, e.tenant_id, e.run_id, e.assembly_plan_id, e.employee_id, "
                        "e.employee_version_digest, e.capability_catalog_digest, e.knowledge_snapshot_digest, "
                        "e.model_policy_digest, e.memory_policy_digest, e.authorization_digest, e.scopes, "
                        "e.budget, e.created_at, e.expires_at, e.state AS instance_state, e.revoked_at, "
                        "(e.state = 'ACTIVE' AND e.revoked_at IS NULL "
                        "AND e.expires_at > clock_timestamp() AND EXISTS ("
                        "SELECT 1 FROM employee_runs current_run "
                        "JOIN business_sessions current_session "
                        "ON current_session.tenant_id = current_run.tenant_id "
                        "AND current_session.id = current_run.business_session_id "
                        "JOIN employee_assignments current_assignment "
                        "ON current_assignment.tenant_id = current_run.tenant_id "
                        "AND current_assignment.id = current_run.assignment_id "
                        "AND current_assignment.digest = current_run.assignment_digest "
                        "JOIN employee_policy_bindings current_binding "
                        "ON current_binding.tenant_id = current_run.tenant_id "
                        "AND current_binding.employee_instance_id = current_run.employee_instance_id "
                        "AND current_binding.assignment_id = current_assignment.id "
                        "AND current_binding.assignment_digest = current_assignment.digest "
                        "AND current_binding.policy_version_digest = current_run.model_policy_digest "
                        "WHERE current_run.id = e.run_id "
                        "AND current_run.human_subject_id = :human_id "
                        "AND current_run.employee_subject_id = :employee_id "
                        "AND current_run.authorization_digest = :authorization_digest "
                        "AND current_run.policy_watermark = :policy_watermark "
                        "AND current_run.relationship_watermark = :relationship_watermark "
                        "AND current_run.revocation_watermark = :revocation_watermark "
                        "AND current_session.state = 'OPEN' "
                        "AND current_session.created_by_human_id = :human_id "
                        "AND current_session.user_context_projection_digest = current_assignment.user_context_projection_digest "
                        "AND current_session.authorization_digest = :authorization_digest "
                        "AND current_session.policy_watermark = :policy_watermark "
                        "AND current_session.relationship_watermark = :relationship_watermark "
                        "AND current_session.revocation_watermark = :revocation_watermark "
                        "AND current_run.state NOT IN ('FAILED', 'SUCCEEDED', 'CANCELLED') "
                        "AND current_run.deadline > CURRENT_TIMESTAMP "
                        "AND public.runtime_assignment_authority_current(current_assignment.id) "
                        "AND public.runtime_policy_binding_authority_current(current_binding.id)"
                        ")) AS is_current, r.id AS receipt_id, "
                        "r.run_id AS receipt_run_id, r.assembly_plan_id AS receipt_plan_id, "
                        "r.employee_instance_id, r.receipt_kind, r.digest AS receipt_digest, "
                        "r.employee_version_digest AS receipt_employee_version_digest, "
                        "r.capability_catalog_digest AS receipt_capability_catalog_digest, "
                        "r.knowledge_snapshot_digest AS receipt_knowledge_snapshot_digest, "
                        "r.model_policy_digest AS receipt_model_policy_digest, "
                        "r.memory_policy_digest AS receipt_memory_policy_digest, "
                        "r.authorization_digest AS receipt_authorization_digest, "
                        "r.approval_digest AS receipt_approval_digest, "
                        "r.created_at AS receipt_created_at, r.expires_at AS receipt_expires_at "
                        "FROM assembly_receipts r JOIN ephemeral_employee_instances e "
                        "ON e.tenant_id = r.tenant_id AND e.id = r.employee_instance_id "
                        "WHERE r.tenant_id = :tenant_id AND r.idempotency_operation = 'assemble' "
                        "AND r.idempotency_key = :key"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "key": idempotency_key,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                    },
                )
            )
            if replay is not None:
                if (
                    UUID(str(replay["receipt_run_id"])) != run_id
                    or UUID(str(replay["receipt_plan_id"])) != plan_id
                ):
                    raise RuntimeIdempotencyConflict(
                        "assembly idempotency key has different Run or plan content"
                    )
                if not replay["is_current"]:
                    raise EphemeralEmployeeUnavailable(
                        "historical assembly replay cannot reconstruct an active contract"
                    )
                return _ephemeral(replay), _receipt(replay)

            self.lock_idempotency(
                actor.tenant_id, "assembly-approval-use", plan.approval_digest
            )
            approval = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT approval.allowed_uses, clock_timestamp() AS database_now "
                        "FROM approval_records approval JOIN action_plans action "
                        "ON action.tenant_id = approval.tenant_id "
                        "AND action.digest = approval.action_plan_digest "
                        "JOIN employee_runs run ON run.tenant_id = action.tenant_id "
                        "AND run.id = action.run_id JOIN business_sessions session "
                        "ON session.tenant_id = run.tenant_id AND session.id = run.business_session_id "
                        "JOIN employee_versions version "
                        "ON version.tenant_id = run.tenant_id AND version.id = run.employee_version_id "
                        "AND version.digest = run.employee_version_digest "
                        "JOIN employee_assignments assignment ON assignment.tenant_id = run.tenant_id "
                        "AND assignment.id = run.assignment_id AND assignment.digest = run.assignment_digest "
                        "JOIN employee_policy_bindings binding ON binding.tenant_id = run.tenant_id "
                        "AND binding.employee_instance_id = run.employee_instance_id "
                        "AND binding.assignment_id = assignment.id "
                        "AND binding.assignment_digest = assignment.digest "
                        "AND binding.policy_version_digest = run.model_policy_digest "
                        "WHERE approval.tenant_id = :tenant_id AND approval.digest = :approval_digest "
                        "AND approval.approved_by = :human_id "
                        "AND approval.expires_at > timezone('utc', now()) "
                        "AND approval.parameter_digest = action.parameter_digest "
                        "AND approval.evidence_digest = action.evidence_digest "
                        "AND approval.data_snapshot_digest = action.data_snapshot_digest "
                        "AND approval.policy_version_digest = run.model_policy_digest "
                        "AND action.expires_at > timezone('utc', now()) "
                        "AND action.run_id = :run_id AND action.digest = :action_digest "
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
                        "AND run.deadline > timezone('utc', now()) "
                        "AND version.state = 'PUBLISHED' AND version.digest = :version_digest "
                        "AND version.capabilities = CAST(:employee_capabilities AS jsonb) "
                        "AND assignment.state = 'ACTIVE' AND assignment.digest = :assignment_digest "
                        "AND assignment.granted_scopes = CAST(:human_grants AS jsonb) "
                        "AND (assignment.expires_at IS NULL OR assignment.expires_at > timezone('utc', now())) "
                        "AND public.runtime_assignment_authority_current(assignment.id) "
                        "AND binding.state = 'ACTIVE' AND binding.binding_digest = :binding_digest "
                        "AND binding.allowed_scopes = CAST(:resource_scopes AS jsonb) "
                        "AND binding.expires_at > timezone('utc', now()) "
                        "AND public.runtime_policy_binding_authority_current(binding.id)"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "approval_digest": plan.approval_digest,
                        "human_id": actor.human_id,
                        "run_id": run_id,
                        "action_digest": plan.action_plan_digest,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                        "version_digest": plan.employee_version_digest,
                        "employee_capabilities": json.dumps(
                            sorted(plan.employee_capabilities)
                        ),
                        "assignment_digest": plan.assignment_digest,
                        "human_grants": json.dumps(sorted(plan.human_grants)),
                        "binding_digest": plan.resource_policy_digest,
                        "resource_scopes": json.dumps(
                            sorted(plan.resource_policy_scopes)
                        ),
                    },
                )
            )
            if approval is None:
                raise DelegationEscalation(
                    "assembly requires a current approval bound to this Run"
                )
            used = self.session.execute(
                sa.text(
                    "SELECT count(*) FROM assembly_receipts WHERE tenant_id = :tenant_id "
                    "AND approval_digest = :approval_digest AND receipt_kind = 'ASSEMBLED'"
                ),
                {
                    "tenant_id": actor.tenant_id,
                    "approval_digest": plan.approval_digest,
                },
            ).scalar_one()  # type: ignore[attr-defined]
            if int(used) >= int(approval["allowed_uses"]):
                raise DelegationEscalation(
                    "assembly approval allowed uses are exhausted"
                )
            effective_scopes = (
                plan.human_grants
                & plan.employee_capabilities
                & plan.resource_policy_scopes
                & plan.plan_scopes
                & run.scopes
            )
            if not effective_scopes:
                raise DelegationEscalation("assembly authority intersection is empty")
            candidate_plan = EmployeeAssemblyPlan(
                id=plan.id,
                tenant_id=str(plan.tenant_id),
                state=cast(Any, plan.state),
                employee_id=plan.employee_id,
                employee_version_digest=plan.employee_version_digest,
                capability_catalog_digest=plan.capability_catalog_digest,
                knowledge_snapshot_digest=plan.knowledge_snapshot_digest,
                model_policy_digest=plan.model_policy_digest,
                memory_policy_digest=plan.memory_policy_digest,
                authorization_digest=plan.authorization_digest,
                approval_digest=plan.approval_digest,
                scopes=effective_scopes,
                budget=min(plan.budget, run.budget),
                expires_at=plan.expires_at,
            )
            created_at = approval["database_now"]
            if candidate_plan.expires_at <= created_at:
                raise DelegationEscalation("EmployeeAssemblyPlan has expired")
            expires_at = min(candidate_plan.expires_at, run.deadline)
            instance = EphemeralEmployeeInstance(
                id=uuid4(),
                tenant_id=run.tenant_id,
                run_id=run.id,
                assembly_plan_id=candidate_plan.id,
                employee_id=candidate_plan.employee_id,
                employee_version_digest=candidate_plan.employee_version_digest,
                capability_catalog_digest=candidate_plan.capability_catalog_digest,
                knowledge_snapshot_digest=candidate_plan.knowledge_snapshot_digest,
                model_policy_digest=candidate_plan.model_policy_digest,
                memory_policy_digest=candidate_plan.memory_policy_digest,
                authorization_digest=candidate_plan.authorization_digest,
                scopes=candidate_plan.scopes,
                budget=candidate_plan.budget,
                created_at=created_at,
                expires_at=expires_at,
            )
            receipt_id = uuid4()
            receipt_values: dict[str, object] = {
                "kind": "ASSEMBLY_RECEIPT",
                "receipt_kind": "ASSEMBLED",
                "id": str(receipt_id),
                "tenant_id": run.tenant_id,
                "run_id": str(run.id),
                "assembly_plan_id": str(candidate_plan.id),
                "employee_instance_id": str(instance.id),
                "employee_version_digest": candidate_plan.employee_version_digest,
                "capability_catalog_digest": candidate_plan.capability_catalog_digest,
                "knowledge_snapshot_digest": candidate_plan.knowledge_snapshot_digest,
                "model_policy_digest": candidate_plan.model_policy_digest,
                "memory_policy_digest": candidate_plan.memory_policy_digest,
                "authorization_digest": candidate_plan.authorization_digest,
                "approval_digest": candidate_plan.approval_digest,
                "created_at": created_at,
                "expires_at": expires_at,
            }
            receipt = AssemblyReceipt(
                receipt_kind="ASSEMBLED",
                id=receipt_id,
                tenant_id=run.tenant_id,
                run_id=run.id,
                assembly_plan_id=candidate_plan.id,
                employee_instance_id=instance.id,
                employee_version_digest=candidate_plan.employee_version_digest,
                capability_catalog_digest=candidate_plan.capability_catalog_digest,
                knowledge_snapshot_digest=candidate_plan.knowledge_snapshot_digest,
                model_policy_digest=candidate_plan.model_policy_digest,
                memory_policy_digest=candidate_plan.memory_policy_digest,
                authorization_digest=candidate_plan.authorization_digest,
                approval_digest=candidate_plan.approval_digest,
                created_at=created_at,
                expires_at=expires_at,
                digest=canonical_content_digest(
                    AssemblyReceipt.digest_object_type, "1.1", receipt_values
                ),
            )
            instance_digest = canonical_content_digest(
                "ephemeral-employee-instance", "1.0", instance.model_dump(mode="json")
            )
            self.session.execute(
                sa.text(
                    "INSERT INTO ephemeral_employee_instances "
                    "(id, tenant_id, natural_key, run_id, assembly_plan_id, employee_id, employee_version_id, "
                    "employee_version_digest, capability_catalog_digest, knowledge_snapshot_digest, "
                    "model_policy_digest, memory_policy_digest, authorization_digest, scopes, budget, state, "
                    "state_version, expires_at, idempotency_operation, idempotency_key, fact_digest, "
                    "created_at, created_by, updated_by) VALUES "
                    "(:id, :tenant_id, :natural_key, :run_id, :plan_id, :employee_id, :version_id, "
                    ":version_digest, :catalog_digest, :knowledge_digest, :model_digest, :memory_digest, "
                    ":authorization_digest, CAST(:scopes AS jsonb), :budget, 'ACTIVE', 0, :expires_at, "
                    "'assemble', :idempotency_key, :digest, :created_at, :actor, :actor)"
                ),
                {
                    "id": instance.id,
                    "tenant_id": actor.tenant_id,
                    "natural_key": f"{run_id}:{plan_id}",
                    "run_id": run_id,
                    "plan_id": plan_id,
                    "employee_id": instance.employee_id,
                    "version_id": plan.employee_version_id,
                    "version_digest": instance.employee_version_digest,
                    "catalog_digest": instance.capability_catalog_digest,
                    "knowledge_digest": instance.knowledge_snapshot_digest,
                    "model_digest": instance.model_policy_digest,
                    "memory_digest": instance.memory_policy_digest,
                    "authorization_digest": instance.authorization_digest,
                    "scopes": json.dumps(sorted(instance.scopes)),
                    "budget": instance.budget,
                    "expires_at": instance.expires_at,
                    "idempotency_key": idempotency_key,
                    "digest": instance_digest,
                    "created_at": instance.created_at,
                    "actor": actor.human_id,
                },
            )
            self.session.execute(
                sa.text(
                    "INSERT INTO assembly_receipts "
                    "(id, tenant_id, natural_key, run_id, assembly_plan_id, employee_instance_id, receipt_kind, "
                    "digest, employee_version_digest, capability_catalog_digest, knowledge_snapshot_digest, "
                    "model_policy_digest, memory_policy_digest, authorization_digest, approval_digest, "
                    "expires_at, idempotency_operation, idempotency_key, fact_digest, created_at, created_by, updated_by) "
                    "VALUES (:id, :tenant_id, :natural_key, :run_id, :plan_id, :instance_id, 'ASSEMBLED', "
                    ":digest, :version_digest, :catalog_digest, :knowledge_digest, :model_digest, :memory_digest, "
                    ":authorization_digest, :approval_digest, :expires_at, 'assemble', :key, :digest, "
                    ":created_at, :actor, :actor)"
                ),
                {
                    "id": receipt.id,
                    "tenant_id": actor.tenant_id,
                    "natural_key": f"{instance.id}:ASSEMBLED",
                    "run_id": run_id,
                    "plan_id": plan_id,
                    "instance_id": instance.id,
                    "digest": receipt.digest,
                    "version_digest": receipt.employee_version_digest,
                    "catalog_digest": receipt.capability_catalog_digest,
                    "knowledge_digest": receipt.knowledge_snapshot_digest,
                    "model_digest": receipt.model_policy_digest,
                    "memory_digest": receipt.memory_policy_digest,
                    "authorization_digest": receipt.authorization_digest,
                    "approval_digest": receipt.approval_digest,
                    "expires_at": receipt.expires_at,
                    "key": idempotency_key,
                    "created_at": receipt.created_at,
                    "actor": actor.human_id,
                },
            )
            return instance, receipt

    def get_active_instance(
        self,
        instance_id: UUID,
        *,
        lease: LeaseToken,
        principal: object,
    ) -> EphemeralEmployeeInstance:
        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT e.id, e.tenant_id, e.run_id, e.assembly_plan_id, e.employee_id, "
                        "e.employee_version_digest, e.capability_catalog_digest, "
                        "e.knowledge_snapshot_digest, e.model_policy_digest, "
                        "e.memory_policy_digest, e.authorization_digest, e.scopes, e.budget, "
                        "e.created_at, e.expires_at "
                        "FROM ephemeral_employee_instances e JOIN employee_runs run "
                        "ON run.tenant_id = e.tenant_id AND run.id = e.run_id "
                        "JOIN business_sessions session ON session.tenant_id = run.tenant_id "
                        "AND session.id = run.business_session_id "
                        "JOIN execution_leases lease ON lease.tenant_id = run.tenant_id "
                        "AND lease.run_id = run.id JOIN host_sessions host "
                        "ON host.tenant_id = lease.tenant_id AND host.id = lease.host_session_id "
                        "JOIN employee_assignments assignment ON assignment.tenant_id = run.tenant_id "
                        "AND assignment.id = run.assignment_id AND assignment.digest = run.assignment_digest "
                        "JOIN employee_policy_bindings binding ON binding.tenant_id = run.tenant_id "
                        "AND binding.employee_instance_id = run.employee_instance_id "
                        "AND binding.assignment_id = assignment.id "
                        "AND binding.assignment_digest = assignment.digest "
                        "AND binding.policy_version_digest = run.model_policy_digest "
                        "WHERE e.tenant_id = :tenant_id AND e.id = :id "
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
                        "AND run.deadline > CURRENT_TIMESTAMP "
                        "AND lease.id = :lease_id AND lease.host_session_id = :host_id "
                        "AND lease.epoch = :epoch AND lease.epoch = run.lease_epoch "
                        "AND lease.issued_at = :issued_at AND lease.expires_at = :expires_at "
                        "AND lease.revoked_at IS NULL AND lease.expires_at > CURRENT_TIMESTAMP "
                        "AND host.human_subject_id = :human_id AND host.employee_subject_id = :employee_id "
                        "AND host.authorization_digest = :authorization_digest "
                        "AND host.policy_watermark = :policy_watermark "
                        "AND host.relationship_watermark = :relationship_watermark "
                        "AND host.revocation_watermark = :revocation_watermark "
                        "AND host.state = 'ACTIVE' AND host.revoked_at IS NULL "
                        "AND host.expires_at > CURRENT_TIMESTAMP "
                        "AND public.runtime_assignment_authority_current(assignment.id) "
                        "AND public.runtime_policy_binding_authority_current(binding.id) "
                        "AND e.state = 'ACTIVE' AND e.revoked_at IS NULL "
                        "AND e.expires_at > clock_timestamp()"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "id": instance_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "policy_watermark": actor.policy_watermark,
                        "relationship_watermark": actor.relationship_watermark,
                        "revocation_watermark": actor.revocation_watermark,
                        "lease_id": lease.lease_id,
                        "host_id": lease.host_session_id,
                        "epoch": lease.epoch,
                        "issued_at": lease.issued_at,
                        "expires_at": lease.expires_at,
                    },
                )
            )
            if row is None:
                raise EphemeralEmployeeUnavailable(
                    "ephemeral employee is expired, revoked, cleaned, or absent"
                )
            return _ephemeral(row)

    def cleanup_expired(
        self,
        *,
        run_id: UUID,
        lease: LeaseToken,
        principal: object,
    ) -> tuple[PersistedAssemblyReceipt, ...]:
        results: list[PersistedAssemblyReceipt] = []
        with self.transaction(principal) as actor:
            authority = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT run.id, clock_timestamp() AS database_now FROM employee_runs run "
                        "JOIN business_sessions session ON session.tenant_id = run.tenant_id "
                        "AND session.id = run.business_session_id "
                        "JOIN execution_leases lease ON lease.tenant_id = run.tenant_id "
                        "AND lease.run_id = run.id JOIN host_sessions host "
                        "ON host.tenant_id = lease.tenant_id AND host.id = lease.host_session_id "
                        "JOIN employee_assignments assignment ON assignment.tenant_id = run.tenant_id "
                        "AND assignment.id = run.assignment_id AND assignment.digest = run.assignment_digest "
                        "JOIN employee_policy_bindings binding ON binding.tenant_id = run.tenant_id "
                        "AND binding.employee_instance_id = run.employee_instance_id "
                        "AND binding.assignment_id = assignment.id AND binding.assignment_digest = assignment.digest "
                        "AND binding.policy_version_digest = run.model_policy_digest "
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
                        "AND run.deadline > CURRENT_TIMESTAMP "
                        "AND lease.id = :lease_id AND lease.host_session_id = :host_id "
                        "AND lease.epoch = :epoch AND lease.epoch = run.lease_epoch "
                        "AND lease.issued_at = :issued_at AND lease.expires_at = :expires_at "
                        "AND lease.revoked_at IS NULL AND lease.expires_at > CURRENT_TIMESTAMP "
                        "AND host.human_subject_id = :human_id AND host.employee_subject_id = :employee_id "
                        "AND host.authorization_digest = :authorization_digest "
                        "AND host.policy_watermark = :policy_watermark "
                        "AND host.relationship_watermark = :relationship_watermark "
                        "AND host.revocation_watermark = :revocation_watermark "
                        "AND host.state = 'ACTIVE' AND host.revoked_at IS NULL "
                        "AND host.expires_at > CURRENT_TIMESTAMP "
                        "AND public.runtime_assignment_authority_current(assignment.id) "
                        "AND public.runtime_policy_binding_authority_current(binding.id)"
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
                        "lease_id": lease.lease_id,
                        "host_id": lease.host_session_id,
                        "epoch": lease.epoch,
                        "issued_at": lease.issued_at,
                        "expires_at": lease.expires_at,
                    },
                )
            )
            if authority is None:
                raise EphemeralEmployeeUnavailable(
                    "cleanup authority does not own the requested Run"
                )
            values = (
                self.session.execute(
                    sa.text(
                        "SELECT cleanup FROM public.runtime_cleanup_expired_run("
                        ":run_id, :lease_id, :host_id, :epoch) AS cleanup"
                    ),
                    {
                        "run_id": run_id,
                        "lease_id": lease.lease_id,
                        "host_id": lease.host_session_id,
                        "epoch": lease.epoch,
                    },
                )
                .scalars()
                .all()
            )  # type: ignore[attr-defined]
            for value in values:
                if not isinstance(value, Mapping):
                    raise EphemeralEmployeeUnavailable(
                        "cleanup receipt disappeared after terminal transition"
                    )
                created_at = value["created_at"]
                expires_at = value["expires_at"]
                if isinstance(created_at, str):
                    created_at = datetime.fromisoformat(created_at).astimezone(UTC)
                if isinstance(expires_at, str):
                    expires_at = datetime.fromisoformat(expires_at).astimezone(UTC)
                results.append(
                    PersistedAssemblyReceipt(
                        id=UUID(str(value["id"])),
                        tenant_id=UUID(str(value["tenant_id"])),
                        run_id=UUID(str(value["run_id"])),
                        assembly_plan_id=UUID(str(value["assembly_plan_id"])),
                        employee_instance_id=UUID(str(value["employee_instance_id"])),
                        receipt_kind="CLEANED",
                        digest=str(value["digest"]),
                        employee_version_digest=str(value["employee_version_digest"]),
                        capability_catalog_digest=str(
                            value["capability_catalog_digest"]
                        ),
                        knowledge_snapshot_digest=str(
                            value["knowledge_snapshot_digest"]
                        ),
                        model_policy_digest=str(value["model_policy_digest"]),
                        memory_policy_digest=str(value["memory_policy_digest"]),
                        authorization_digest=str(value["authorization_digest"]),
                        approval_digest=str(value["approval_digest"]),
                        created_at=created_at,
                        expires_at=expires_at,
                    )
                )
        return tuple(results)


__all__ = [
    "EmployeeAssemblyNotFound",
    "EmployeeAssemblyService",
    "EphemeralEmployeeUnavailable",
]
