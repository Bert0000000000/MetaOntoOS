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
    assemble_employee,
)

from mate_tech_orchestrator.repositories.sql_models import (
    EmployeeAssemblyPlanRecord,
    PersistedAssemblyReceipt,
)
from mate_tech_orchestrator.repositories.sql_store import PostgreSQLAuthorityStore
from mate_tech_orchestrator.runtime.repository import (
    _RUN_COLUMNS,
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


_PLAN_COLUMNS = (
    "id, tenant_id, plan_key, state, state_version, employee_id, employee_version_id, "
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
            if employee_id != str(actor.employee_id):
                raise ValueError(
                    "assembly employee must be the verified employee subject"
                )
            if authorization_digest != actor.authorization_digest:
                raise ValueError("assembly authorization must be server-derived")
            version = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id FROM employee_versions WHERE tenant_id = :tenant_id "
                        "AND id = :id AND digest = :digest AND state = 'PUBLISHED'"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "id": employee_version_id,
                        "digest": employee_version_digest,
                    },
                )
            )
            if version is None:
                raise ValueError("assembly employee version is not the published fact")
            approval = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT approved_by, expires_at FROM approval_records "
                        "WHERE tenant_id = :tenant_id AND digest = :digest "
                        "AND approved_by = :human_id AND allowed_uses > 0 "
                        "AND expires_at > timezone('utc', now())"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "digest": approval_digest,
                        "human_id": actor.human_id,
                    },
                )
            )
            if approval is None or expires_at > approval["expires_at"]:
                raise ValueError(
                    "assembly approval is absent, expired, or shorter than the plan"
                )
            identifier = uuid4()
            digest = canonical_content_digest(
                "employee-assembly-plan",
                "1.0",
                {
                    "id": str(identifier),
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
                        "employee_version_id, employee_version_digest, capability_catalog_digest, "
                        "knowledge_snapshot_digest, model_policy_digest, memory_policy_digest, "
                        "authorization_digest, approval_digest, human_grants, employee_capabilities, "
                        "resource_policy_scopes, plan_scopes, budget, expires_at, idempotency_operation, "
                        "idempotency_key, fact_digest, created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :natural_key, :plan_key, :state, 0, :employee_id, :version_id, "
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
                        f"SELECT {_RUN_COLUMNS} FROM employee_runs "
                        "WHERE tenant_id = :tenant_id AND id = :id"
                    ),
                    {"tenant_id": actor.tenant_id, "id": run_id},
                )
            )
            if plan_row is None or run_row is None:
                raise EmployeeAssemblyNotFound("assembly plan or Run is not visible")
            plan = _plan(plan_row)
            run = _run(run_row)
            self.lock_idempotency(actor.tenant_id, "assemble", idempotency_key)
            replay = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT e.id, e.tenant_id, e.run_id, e.assembly_plan_id, e.employee_id, "
                        "e.employee_version_digest, e.capability_catalog_digest, e.knowledge_snapshot_digest, "
                        "e.model_policy_digest, e.memory_policy_digest, e.authorization_digest, e.scopes, "
                        "e.budget, e.created_at, e.expires_at, r.id AS receipt_id, "
                        "r.run_id AS receipt_run_id, r.assembly_plan_id AS receipt_plan_id, "
                        "r.employee_instance_id, r.digest AS receipt_digest, "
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
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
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
                return _ephemeral(replay), _receipt(replay)

            self.lock_idempotency(
                actor.tenant_id, "assembly-approval-use", plan.approval_digest
            )
            approval = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT approval.allowed_uses FROM approval_records approval "
                        "JOIN action_plans action ON action.tenant_id = approval.tenant_id "
                        "AND action.digest = approval.action_plan_digest "
                        "WHERE approval.tenant_id = :tenant_id "
                        "AND approval.digest = :approval_digest "
                        "AND approval.approved_by = :human_id "
                        "AND approval.expires_at > timezone('utc', now()) "
                        "AND action.expires_at > timezone('utc', now()) "
                        "AND action.run_id = :run_id"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "approval_digest": plan.approval_digest,
                        "human_id": actor.human_id,
                        "run_id": run_id,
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
            instance, receipt = assemble_employee(
                candidate_plan, run, actor.as_contract()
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
        at: datetime,
        principal: object,
    ) -> EphemeralEmployeeInstance:
        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, run_id, assembly_plan_id, employee_id, employee_version_digest, "
                        "capability_catalog_digest, knowledge_snapshot_digest, model_policy_digest, "
                        "memory_policy_digest, authorization_digest, scopes, budget, created_at, expires_at "
                        "FROM ephemeral_employee_instances WHERE tenant_id = :tenant_id AND id = :id "
                        "AND state = 'ACTIVE' AND revoked_at IS NULL AND expires_at > :at"
                    ),
                    {"tenant_id": actor.tenant_id, "id": instance_id, "at": at},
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
        at: datetime,
        principal: object,
    ) -> tuple[PersistedAssemblyReceipt, ...]:
        if at.tzinfo is None or at.utcoffset() is None:
            raise ValueError("cleanup time must be timezone-aware")
        results: list[PersistedAssemblyReceipt] = []
        with self.transaction(principal) as actor:
            rows = (
                self.session.execute(
                    sa.text(
                        "SELECT e.id, e.run_id, e.assembly_plan_id, e.employee_version_digest, "
                        "e.capability_catalog_digest, e.knowledge_snapshot_digest, e.model_policy_digest, "
                        "e.memory_policy_digest, e.authorization_digest, e.expires_at, p.approval_digest "
                        "FROM ephemeral_employee_instances e JOIN employee_assembly_plans p "
                        "ON p.tenant_id = e.tenant_id AND p.id = e.assembly_plan_id "
                        "WHERE e.tenant_id = :tenant_id AND e.state = 'ACTIVE' "
                        "AND e.expires_at <= :at FOR UPDATE OF e"
                    ),
                    {"tenant_id": actor.tenant_id, "at": at},
                )
                .mappings()
                .all()
            )  # type: ignore[attr-defined]
            for row in rows:
                instance_id = UUID(str(row["id"]))
                receipt_id = uuid4()
                receipt_digest = canonical_content_digest(
                    "employee-assembly-cleanup-receipt",
                    "1.0",
                    {
                        "id": str(receipt_id),
                        "instance_id": str(instance_id),
                        "run_id": str(row["run_id"]),
                        "plan_id": str(row["assembly_plan_id"]),
                        "receipt_kind": "CLEANED",
                        "cleaned_at": at,
                    },
                )
                self.session.execute(
                    sa.text(
                        "UPDATE ephemeral_employee_instances SET state = 'CLEANED', "
                        "state_version = state_version + 1, revoked_at = :at, updated_by = :actor "
                        "WHERE tenant_id = :tenant_id AND id = :id AND state = 'ACTIVE'"
                    ),
                    {
                        "at": at,
                        "actor": actor.human_id,
                        "tenant_id": actor.tenant_id,
                        "id": instance_id,
                    },
                )
                self.session.execute(
                    sa.text(
                        "INSERT INTO assembly_receipts "
                        "(id, tenant_id, natural_key, run_id, assembly_plan_id, employee_instance_id, receipt_kind, "
                        "digest, employee_version_digest, capability_catalog_digest, knowledge_snapshot_digest, "
                        "model_policy_digest, memory_policy_digest, authorization_digest, approval_digest, expires_at, "
                        "idempotency_operation, idempotency_key, fact_digest, created_at, created_by, updated_by) "
                        "VALUES (:id, :tenant_id, :natural_key, :run_id, :plan_id, :instance_id, 'CLEANED', "
                        ":digest, :version_digest, :catalog_digest, :knowledge_digest, :model_digest, :memory_digest, "
                        ":authorization_digest, :approval_digest, :expires_at, 'cleanup', :key, :digest, :created_at, "
                        ":actor, :actor)"
                    ),
                    {
                        "id": receipt_id,
                        "tenant_id": actor.tenant_id,
                        "natural_key": f"{instance_id}:CLEANED",
                        "run_id": row["run_id"],
                        "plan_id": row["assembly_plan_id"],
                        "instance_id": instance_id,
                        "digest": receipt_digest,
                        "version_digest": row["employee_version_digest"],
                        "catalog_digest": row["capability_catalog_digest"],
                        "knowledge_digest": row["knowledge_snapshot_digest"],
                        "model_digest": row["model_policy_digest"],
                        "memory_digest": row["memory_policy_digest"],
                        "authorization_digest": row["authorization_digest"],
                        "approval_digest": row["approval_digest"],
                        "expires_at": row["expires_at"],
                        "key": f"cleanup:{instance_id}",
                        "created_at": at,
                        "actor": actor.human_id,
                    },
                )
                results.append(
                    PersistedAssemblyReceipt(
                        id=receipt_id,
                        tenant_id=actor.tenant_id,
                        run_id=UUID(str(row["run_id"])),
                        assembly_plan_id=UUID(str(row["assembly_plan_id"])),
                        employee_instance_id=instance_id,
                        receipt_kind="CLEANED",
                        digest=receipt_digest,
                        employee_version_digest=str(row["employee_version_digest"]),
                        capability_catalog_digest=str(row["capability_catalog_digest"]),
                        knowledge_snapshot_digest=str(row["knowledge_snapshot_digest"]),
                        model_policy_digest=str(row["model_policy_digest"]),
                        memory_policy_digest=str(row["memory_policy_digest"]),
                        authorization_digest=str(row["authorization_digest"]),
                        approval_digest=str(row["approval_digest"]),
                        created_at=at.astimezone(UTC),
                        expires_at=row["expires_at"],
                    )
                )
        return tuple(results)


__all__ = [
    "EmployeeAssemblyNotFound",
    "EmployeeAssemblyService",
    "EphemeralEmployeeUnavailable",
]
