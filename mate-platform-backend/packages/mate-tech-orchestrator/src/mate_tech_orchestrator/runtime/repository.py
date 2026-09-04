"""PostgreSQL implementation of the sole Employee Runtime ledger authority."""

from __future__ import annotations

import json
from collections.abc import Mapping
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
    HostSession,
    LeaseToken,
    RuntimeCommand,
    StaleLease,
    StateVersionConflict,
    SubRun,
    apply_runtime_command,
)
from mate_kernel.runtime.contracts import (
    create_subrun as validate_subrun,
)

from mate_tech_orchestrator.repositories.sql_models import WorkItemRecord
from mate_tech_orchestrator.repositories.sql_store import PostgreSQLAuthorityStore


class RuntimeResourceNotFound(LookupError):
    """The Runtime fact is absent or invisible to the current tenant."""


class RuntimeIdempotencyConflict(RuntimeError):
    """An idempotency key was reused for different command content."""


class HostSessionRevoked(PermissionError):
    """The host session is revoked, expired, or no longer lease-authorized."""


class ArtifactDependencyMismatch(ValueError):
    """An immutable Artifact dependency differs from its authoritative Run."""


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
    "id, tenant_id, business_session_id, work_item_id, human_subject_id, "
    "employee_subject_id, employee_version_digest, assignment_digest, ontology_digest, "
    "model_policy_digest, knowledge_policy_digest, memory_policy_digest, "
    "capability_catalog_digest, authorization_digest, configuration_digest, "
    "policy_watermark, relationship_watermark, revocation_watermark, state, "
    "state_version, lease_epoch, scopes, budget, deadline, delegation_chain, "
    "delegation_depth, max_delegation_depth, root_run_id"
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
                        "SELECT id, tenant_id, created_by_human_id, state, state_version, created_at "
                        "FROM business_sessions WHERE tenant_id = :tenant_id "
                        "AND idempotency_operation = 'create' AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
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
    ) -> WorkItemRecord:
        if not scopes or Decimal(str(budget)) <= 0:
            raise ValueError("work item scope and budget must be non-empty/positive")
        with self.transaction(principal) as actor:
            self.lock_idempotency(actor.tenant_id, "work-item", idempotency_key)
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
                },
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO work_items "
                        "(id, tenant_id, natural_key, business_session_id, work_item_key, scopes, "
                        "budget, deadline, state, state_version, idempotency_operation, idempotency_key, "
                        "fact_digest, created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :natural_key, :session_id, :work_key, CAST(:scopes AS jsonb), "
                        ":budget, :deadline, 'OPEN', 0, 'create', :idempotency_key, :digest, :actor, :actor) "
                        "RETURNING id, tenant_id, business_session_id, assigned_employee_instance_id, "
                        "state, state_version, deadline, scopes, budget"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": f"{business_session_id}:{work_item_key}",
                        "session_id": business_session_id,
                        "work_key": work_item_key,
                        "scopes": json.dumps(sorted(scopes)),
                        "budget": budget,
                        "deadline": deadline,
                        "idempotency_key": idempotency_key,
                        "digest": digest,
                        "actor": actor.human_id,
                    },
                )
            )
            if row is None:
                raise RuntimeResourceNotFound("work item was not persisted")
            return _work_item(row)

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
                        "AND a.id = :assignment_id AND a.digest = :assignment_digest "
                        "AND a.human_subject_id = :human_id AND a.state = 'ACTIVE' "
                        "AND a.authorization_digest = :authorization_digest "
                        "AND a.policy_watermark = :policy_watermark "
                        "AND a.relationship_watermark = :relationship_watermark "
                        "AND a.revocation_watermark = :revocation_watermark "
                        "AND (a.expires_at IS NULL OR a.expires_at > timezone('utc', now())) "
                        "AND s.id = :session_id AND s.created_by_human_id = :human_id "
                        "AND s.state = 'OPEN' AND w.state IN ('OPEN', 'IN_PROGRESS') "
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
                raise ArtifactDependencyMismatch(
                    "Run WorkItem, employee version, or assignment dependency is not current and exact"
                )
            self.lock_idempotency(actor.tenant_id, "employee-run", idempotency_key)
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
        now = datetime.now(UTC)
        expires_at = now + ttl
        with self.transaction(principal) as actor:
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
                        "(id, tenant_id, natural_key, business_session_id, host_session_key, host, "
                        "host_version, connector_instance_id, state, state_version, opened_at, expires_at, "
                        "idempotency_operation, idempotency_key, fact_digest, created_by, updated_by) "
                        "VALUES (:id, :tenant_id, :natural_key, :session_id, :host_key, :host, :host_version, "
                        ":connector_id, 'ACTIVE', 0, :opened_at, :expires_at, 'open', :idempotency_key, "
                        ":digest, :actor, :actor) RETURNING id, tenant_id, business_session_id, host, "
                        "host_version, connector_instance_id, opened_at, expires_at"
                    ),
                    {
                        "id": identifier,
                        "tenant_id": actor.tenant_id,
                        "natural_key": f"{connector_instance_id}:{idempotency_key}",
                        "session_id": business_session_id,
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
                        "WHERE r.tenant_id = :tenant_id AND r.id = :run_id "
                        "AND h.state = 'ACTIVE' AND h.revoked_at IS NULL "
                        "AND h.expires_at > timezone('utc', now()) FOR UPDATE OF r"
                    ),
                    {
                        "host_id": host_session_id,
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                    },
                )
            )
            if context is None:
                raise HostSessionRevoked("host session cannot acquire this Run")
            if int(context["lease_epoch"]) != expected_epoch:
                raise StaleLease("expected lease epoch is stale")
            now = datetime.now(UTC)
            expires_at = min(now + ttl, context["expires_at"])
            self.session.execute(
                sa.text(
                    "UPDATE execution_leases SET revoked_at = :now, updated_by = :actor "
                    "WHERE tenant_id = :tenant_id AND run_id = :run_id AND revoked_at IS NULL"
                ),
                {
                    "now": now,
                    "actor": actor.human_id,
                    "tenant_id": actor.tenant_id,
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
            return LeaseToken(
                lease_id=UUID(str(row["id"])),
                run_id=UUID(str(row["run_id"])),
                host_session_id=UUID(str(row["host_session_id"])),
                epoch=int(row["epoch"]),
                issued_at=row["issued_at"],
                expires_at=row["expires_at"],
            )

    def assert_current_lease(self, token: LeaseToken, principal: object) -> None:
        with self.transaction(principal) as actor:
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT l.epoch, l.expires_at, l.revoked_at, r.lease_epoch, "
                        "h.state AS host_state, h.revoked_at AS host_revoked_at, h.expires_at AS host_expires_at "
                        "FROM execution_leases l JOIN employee_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id "
                        "JOIN host_sessions h ON h.tenant_id = l.tenant_id AND h.id = l.host_session_id "
                        "WHERE l.tenant_id = :tenant_id AND l.id = :lease_id AND l.run_id = :run_id "
                        "AND l.host_session_id = :host_id"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "lease_id": token.lease_id,
                        "run_id": token.run_id,
                        "host_id": token.host_session_id,
                    },
                )
            )
            if (
                row is None
                or row["host_state"] != "ACTIVE"
                or row["host_revoked_at"] is not None
            ):
                raise HostSessionRevoked("lease host session is revoked")
            now = datetime.now(UTC)
            if row["revoked_at"] is not None or int(row["lease_epoch"]) != token.epoch:
                raise StaleLease("lease is not the current fencing epoch")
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
                        "AND h.expires_at > timezone('utc', now())"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "epoch": command.lease_epoch,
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
            candidate = validate_subrun(
                authoritative_parent, request, actor.as_contract()
            )
            version = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id FROM employee_versions WHERE tenant_id = :tenant_id "
                        "AND digest = :digest AND state = 'PUBLISHED'"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "digest": candidate.employee_version_digest,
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
        now = datetime.now(UTC)
        with self.transaction(principal) as actor:
            leases = (
                self.session.execute(
                    sa.text(
                        "SELECT run_id FROM execution_leases WHERE tenant_id = :tenant_id "
                        "AND host_session_id = :host_id AND revoked_at IS NULL FOR UPDATE"
                    ),
                    {"tenant_id": actor.tenant_id, "host_id": host_session_id},
                )
                .scalars()
                .all()
            )  # type: ignore[attr-defined]
            for run_id in leases:
                self.session.execute(
                    sa.text(
                        "UPDATE employee_runs SET lease_epoch = lease_epoch + 1, updated_by = :actor "
                        "WHERE tenant_id = :tenant_id AND id = :run_id"
                    ),
                    {
                        "actor": actor.human_id,
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                    },
                )
            self.session.execute(
                sa.text(
                    "UPDATE execution_leases SET revoked_at = :now, updated_by = :actor "
                    "WHERE tenant_id = :tenant_id AND host_session_id = :host_id AND revoked_at IS NULL"
                ),
                {
                    "now": now,
                    "actor": actor.human_id,
                    "tenant_id": actor.tenant_id,
                    "host_id": host_session_id,
                },
            )
            updated = _mapping(
                self.session.execute(
                    sa.text(
                        "UPDATE host_sessions SET state = 'REVOKED', state_version = state_version + 1, "
                        "revoked_at = :now, idempotency_operation = 'revoke', idempotency_key = :key, "
                        "updated_by = :actor WHERE tenant_id = :tenant_id AND id = :host_id "
                        "AND state = 'ACTIVE' RETURNING id"
                    ),
                    {
                        "now": now,
                        "key": idempotency_key,
                        "actor": actor.human_id,
                        "tenant_id": actor.tenant_id,
                        "host_id": host_session_id,
                    },
                )
            )
            if updated is None:
                raise HostSessionRevoked("host session is absent or already revoked")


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
        with self.transaction(principal) as actor:
            if receipt.tenant_id != str(actor.tenant_id):
                raise ArtifactDependencyMismatch(
                    "ExecutionReceipt tenant is not current"
                )
            self.session.execute(
                sa.text(
                    "INSERT INTO execution_receipts "
                    "(id, tenant_id, natural_key, digest, action_plan_digest, approval_digest, status, "
                    "effect_reference, occurred_at, idempotency_operation, idempotency_key, fact_digest, "
                    "created_at, created_by, updated_by) VALUES "
                    "(:id, :tenant_id, :natural_key, :digest, :plan_digest, :approval_digest, :status, "
                    ":effect_reference, :occurred_at, 'effect', :key, :digest, :occurred_at, :actor, :actor)"
                ),
                {
                    "id": receipt.receipt_id,
                    "tenant_id": actor.tenant_id,
                    "natural_key": receipt.idempotency_key,
                    "digest": receipt.digest,
                    "plan_digest": receipt.action_plan_digest,
                    "approval_digest": receipt.approval_digest,
                    "status": receipt.status,
                    "effect_reference": receipt.effect_reference,
                    "occurred_at": receipt.occurred_at,
                    "key": receipt.idempotency_key,
                    "actor": actor.human_id,
                },
            )
            return receipt


__all__ = [
    "ArtifactCoreRepository",
    "ArtifactDependencyMismatch",
    "HostSessionRevoked",
    "RuntimeIdempotencyConflict",
    "RuntimeRepository",
    "RuntimeResourceNotFound",
]
