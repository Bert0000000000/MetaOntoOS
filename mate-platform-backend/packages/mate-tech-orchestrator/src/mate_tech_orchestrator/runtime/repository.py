"""PostgreSQL implementation of the sole Employee Runtime ledger authority."""

from __future__ import annotations

import json
from collections.abc import Mapping
from datetime import datetime, timedelta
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
    StaleLease,
    StateVersionConflict,
    SubRun,
    apply_runtime_command,
)
from mate_kernel.runtime.contracts import (
    create_subrun as validate_subrun,
)

from mate_tech_orchestrator.repositories.sql_models import WorkItemRecord
from mate_tech_orchestrator.repositories.sql_store import (
    PostgreSQLAuthorityStore,
    RuntimeRepositoryAuthorityError,
)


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
    ) -> WorkItemRecord:
        if not scopes or Decimal(str(budget)) <= 0:
            raise ValueError("work item scope and budget must be non-empty/positive")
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
            existing = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id, tenant_id, business_session_id, assigned_employee_instance_id, "
                        "state, state_version, deadline, scopes, budget, work_item_key FROM work_items "
                        "WHERE tenant_id = :tenant_id AND idempotency_operation = 'create' "
                        "AND idempotency_key = :key"
                    ),
                    {"tenant_id": actor.tenant_id, "key": idempotency_key},
                )
            )
            if existing is not None:
                replay = _work_item(existing)
                if (
                    str(existing["work_item_key"]),
                    replay.business_session_id,
                    replay.assigned_employee_instance_id,
                    replay.scopes,
                    replay.budget,
                    replay.deadline,
                ) != (
                    work_item_key,
                    business_session_id,
                    assigned_employee_instance_id,
                    scopes,
                    Decimal(str(budget)),
                    deadline,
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
                },
            )
            row = _mapping(
                self.session.execute(
                    sa.text(
                        "INSERT INTO work_items "
                        "(id, tenant_id, natural_key, business_session_id, work_item_key, assigned_employee_instance_id, scopes, "
                        "budget, deadline, state, state_version, idempotency_operation, idempotency_key, "
                        "fact_digest, created_by, updated_by) VALUES "
                        "(:id, :tenant_id, :natural_key, :session_id, :work_key, :assigned_instance_id, CAST(:scopes AS jsonb), "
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
                        "assigned_instance_id": assigned_employee_instance_id,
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
                        "AND v.capabilities @> CAST(:scopes AS jsonb) "
                        "AND a.id = :assignment_id AND a.digest = :assignment_digest "
                        "AND a.human_subject_id = :human_id AND a.state = 'ACTIVE' "
                        "AND a.authorization_digest = :authorization_digest "
                        "AND a.policy_watermark = :policy_watermark "
                        "AND a.relationship_watermark = :relationship_watermark "
                        "AND a.revocation_watermark = :revocation_watermark "
                        "AND (a.expires_at IS NULL OR a.expires_at > timezone('utc', now())) "
                        "AND s.id = :session_id AND s.created_by_human_id = :human_id "
                        "AND s.state = 'OPEN' AND w.state IN ('OPEN', 'IN_PROGRESS') "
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
                        "AND s.policy_watermark = :policy_watermark "
                        "AND s.relationship_watermark = :relationship_watermark "
                        "AND s.revocation_watermark = :revocation_watermark AND s.state = 'OPEN' "
                        "AND a.authorization_digest = :authorization_digest "
                        "AND a.policy_watermark = :policy_watermark "
                        "AND a.relationship_watermark = :relationship_watermark "
                        "AND a.revocation_watermark = :revocation_watermark "
                        "AND (a.expires_at IS NULL OR a.expires_at > timezone('utc', now())) LIMIT 1"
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
                        "AND r.human_subject_id = :human_id AND r.employee_subject_id = :employee_id "
                        "AND r.authorization_digest = :authorization_digest "
                        "AND r.policy_watermark = :policy_watermark "
                        "AND r.relationship_watermark = :relationship_watermark "
                        "AND r.revocation_watermark = :revocation_watermark "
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
                        "WHERE l.tenant_id = :tenant_id AND l.id = :lease_id AND l.run_id = :run_id "
                        "AND l.host_session_id = :host_id "
                        "AND r.human_subject_id = :human_id AND r.employee_subject_id = :employee_id "
                        "AND r.authorization_digest = :authorization_digest "
                        "AND r.policy_watermark = :policy_watermark "
                        "AND r.relationship_watermark = :relationship_watermark "
                        "AND r.revocation_watermark = :revocation_watermark "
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
                        "AND revocation_watermark = :revocation_watermark FOR UPDATE"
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
            now = self.session.execute(sa.text("SELECT CURRENT_TIMESTAMP")).scalar_one()  # type: ignore[attr-defined]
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
                        "revoked_at = :now, revoke_idempotency_key = :key, "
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
            ):
                raise RuntimeRepositoryAuthorityError(
                    "checkpoint authority does not match the current Run"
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
            authority = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT r.id FROM employee_runs r JOIN execution_leases l "
                        "ON l.tenant_id = r.tenant_id AND l.run_id = r.id "
                        "JOIN host_sessions h ON h.tenant_id = l.tenant_id AND h.id = l.host_session_id "
                        "WHERE r.tenant_id = :tenant_id AND r.id = :run_id "
                        "AND r.human_subject_id = :human_id AND r.employee_subject_id = :employee_id "
                        "AND r.authorization_digest = :authorization_digest "
                        "AND r.employee_version_digest = :version_digest "
                        "AND l.id = :lease_id AND l.epoch = r.lease_epoch AND l.epoch = :epoch "
                        "AND l.revoked_at IS NULL AND l.expires_at > timezone('utc', now()) "
                        "AND h.human_subject_id = :human_id AND h.employee_subject_id = :employee_id "
                        "AND h.state = 'ACTIVE' AND h.revoked_at IS NULL "
                        "AND h.expires_at > timezone('utc', now())"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": checkpoint.run_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": checkpoint.authorization_digest,
                        "version_digest": checkpoint.employee_version_digest,
                        "lease_id": lease.lease_id,
                        "epoch": lease.epoch,
                    },
                )
            )
            if authority is None:
                raise StaleLease("checkpoint requires the current owned Lease")
            digest = canonical_content_digest(
                "run-checkpoint", "1.0", checkpoint.model_dump(mode="json")
            )
            self.session.execute(
                sa.text(
                    "INSERT INTO checkpoints "
                    "(id, tenant_id, natural_key, run_id, sequence, state_ref, state_digest, "
                    "employee_version_digest, authorization_digest, idempotency_operation, "
                    "idempotency_key, fact_digest, created_at, created_by, updated_by) VALUES "
                    "(:id, :tenant_id, :natural_key, :run_id, :sequence, :state_ref, :state_digest, "
                    ":version_digest, :authorization_digest, 'checkpoint', :key, :digest, "
                    ":created_at, :actor, :actor)"
                ),
                {
                    "id": checkpoint.id,
                    "tenant_id": actor.tenant_id,
                    "natural_key": f"{checkpoint.run_id}:{checkpoint.sequence}",
                    "run_id": checkpoint.run_id,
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
            authority = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT id FROM host_sessions WHERE tenant_id = :tenant_id "
                        "AND human_subject_id = :human_id AND employee_subject_id = :employee_id "
                        "AND authorization_digest = :authorization_digest "
                        "AND host = :host AND host_version = :host_version "
                        "AND state = 'ACTIVE' AND revoked_at IS NULL "
                        "AND expires_at > timezone('utc', now()) LIMIT 1"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "host": contract.host,
                        "host_version": contract.host_version,
                    },
                )
            )
            if authority is None:
                raise RuntimeRepositoryAuthorityError(
                    "host capability contract requires an owned active HostSession"
                )
            captured_at = self.session.execute(
                sa.text("SELECT CURRENT_TIMESTAMP")
            ).scalar_one()  # type: ignore[attr-defined]
            self.session.execute(
                sa.text(
                    "INSERT INTO host_capability_contracts "
                    "(id, tenant_id, natural_key, host, host_version, connector_version, transport, "
                    "capabilities, digest, captured_at, idempotency_operation, idempotency_key, "
                    "fact_digest, created_at, created_by, updated_by) VALUES "
                    "(:id, :tenant_id, :natural_key, :host, :host_version, :connector_version, "
                    ":transport, CAST(:capabilities AS jsonb), :digest, :captured_at, 'capture', "
                    ":key, :digest, :captured_at, :actor, :actor)"
                ),
                {
                    "id": uuid4(),
                    "tenant_id": actor.tenant_id,
                    "natural_key": f"{contract.host}:{contract.host_version}:{contract.connector_version}",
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
        if status not in {"SUCCEEDED", "FAILED", "INDETERMINATE", "COMPENSATED"}:
            raise ValueError("execution outcome status is invalid")
        with self.transaction(principal) as actor:
            self.lock_idempotency(
                actor.tenant_id, "side-effect", run_id, idempotency_key
            )
            replay = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT receipt.id, receipt.digest, receipt.action_plan_digest, "
                        "receipt.approval_digest, receipt.idempotency_key, receipt.status, "
                        "receipt.effect_reference, receipt.occurred_at, ledger.executor_outcome_digest "
                        "FROM side_effect_ledger ledger JOIN execution_receipts receipt "
                        "ON receipt.tenant_id = ledger.tenant_id "
                        "AND receipt.digest = ledger.execution_receipt_digest "
                        "WHERE ledger.tenant_id = :tenant_id AND ledger.run_id = :run_id "
                        "AND ledger.idempotency_key = :key"
                    ),
                    {
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "key": idempotency_key,
                    },
                )
            )
            if replay is not None:
                if (
                    str(replay["action_plan_digest"]),
                    str(replay["approval_digest"]),
                    str(replay["status"]),
                    str(replay["effect_reference"]),
                    replay["occurred_at"],
                    str(replay["executor_outcome_digest"]),
                ) != (
                    action_plan_digest,
                    approval_digest,
                    status,
                    effect_reference,
                    occurred_at,
                    executor_outcome_digest,
                ):
                    raise RuntimeIdempotencyConflict(
                        "side-effect key has different outcome content"
                    )
                return ExecutionReceipt(
                    tenant_id=str(actor.tenant_id),
                    receipt_id=UUID(str(replay["id"])),
                    action_plan_digest=str(replay["action_plan_digest"]),
                    approval_digest=str(replay["approval_digest"]),
                    idempotency_key=str(replay["idempotency_key"]),
                    status=replay["status"],
                    effect_reference=str(replay["effect_reference"]),
                    occurred_at=replay["occurred_at"],
                    digest=str(replay["digest"]),
                )
            if lease.run_id != run_id:
                raise StaleLease("execution outcome Lease is for another Run")
            self.lock_idempotency(actor.tenant_id, "approval-use", approval_digest)
            dependencies = _mapping(
                self.session.execute(
                    sa.text(
                        "SELECT approval.allowed_uses FROM employee_runs run "
                        "JOIN execution_leases lease ON lease.tenant_id = run.tenant_id "
                        "AND lease.run_id = run.id AND lease.id = :lease_id "
                        "JOIN host_sessions host ON host.tenant_id = lease.tenant_id "
                        "AND host.id = lease.host_session_id "
                        "JOIN action_plans action ON action.tenant_id = run.tenant_id "
                        "AND action.run_id = run.id AND action.digest = :action_digest "
                        "JOIN approval_records approval ON approval.tenant_id = run.tenant_id "
                        "AND approval.digest = :approval_digest "
                        "AND approval.action_plan_digest = action.digest "
                        "AND approval.parameter_digest = action.parameter_digest "
                        "AND approval.evidence_digest = action.evidence_digest "
                        "AND approval.data_snapshot_digest = action.data_snapshot_digest "
                        "AND approval.policy_version_digest = run.model_policy_digest "
                        "WHERE run.tenant_id = :tenant_id AND run.id = :run_id "
                        "AND run.human_subject_id = :human_id AND run.employee_subject_id = :employee_id "
                        "AND run.authorization_digest = :authorization_digest "
                        "AND run.lease_epoch = :epoch AND lease.epoch = :epoch "
                        "AND lease.host_session_id = :host_id AND lease.revoked_at IS NULL "
                        "AND lease.issued_at = :issued_at AND lease.expires_at = :expires_at "
                        "AND lease.expires_at > timezone('utc', now()) "
                        "AND host.human_subject_id = :human_id AND host.employee_subject_id = :employee_id "
                        "AND host.state = 'ACTIVE' AND host.revoked_at IS NULL "
                        "AND host.expires_at > timezone('utc', now()) "
                        "AND action.expires_at > timezone('utc', now()) "
                        "AND approval.approved_by = :human_id "
                        "AND approval.expires_at > timezone('utc', now())"
                    ),
                    {
                        "lease_id": lease.lease_id,
                        "action_digest": action_plan_digest,
                        "approval_digest": approval_digest,
                        "tenant_id": actor.tenant_id,
                        "run_id": run_id,
                        "human_id": actor.human_id,
                        "employee_id": actor.employee_id,
                        "authorization_digest": actor.authorization_digest,
                        "epoch": lease.epoch,
                        "host_id": lease.host_session_id,
                        "issued_at": lease.issued_at,
                        "expires_at": lease.expires_at,
                    },
                )
            )
            if dependencies is None:
                raise StaleLease(
                    "execution outcome requires current Lease and exact ActionPlan/Approval"
                )
            used = self.session.execute(
                sa.text(
                    "SELECT count(*) FROM side_effect_ledger WHERE tenant_id = :tenant_id "
                    "AND approval_digest = :approval_digest AND state = 'SUCCEEDED'"
                ),
                {
                    "tenant_id": actor.tenant_id,
                    "approval_digest": approval_digest,
                },
            ).scalar_one()  # type: ignore[attr-defined]
            if status == "SUCCEEDED" and int(used) >= int(dependencies["allowed_uses"]):
                raise ArtifactDependencyMismatch("Approval allowed uses are exhausted")
            ledger_id = uuid4()
            ledger_digest = canonical_content_digest(
                "side-effect-ledger",
                "1.0",
                {
                    "id": str(ledger_id),
                    "run_id": str(run_id),
                    "action_plan_digest": action_plan_digest,
                    "approval_digest": approval_digest,
                    "lease_epoch": lease.epoch,
                    "executor_outcome_digest": executor_outcome_digest,
                    "idempotency_key": idempotency_key,
                },
            )
            self.session.execute(
                sa.text(
                    "INSERT INTO side_effect_ledger "
                    "(id, tenant_id, natural_key, run_id, action_plan_digest, approval_digest, "
                    "executor_outcome_digest, lease_epoch, state, state_version, "
                    "idempotency_operation, idempotency_key, fact_digest, created_by, updated_by) VALUES "
                    "(:id, :tenant_id, :natural_key, :run_id, :action_digest, :approval_digest, "
                    ":outcome_digest, :epoch, 'PENDING', 0, 'effect', :key, :digest, :actor, :actor)"
                ),
                {
                    "id": ledger_id,
                    "tenant_id": actor.tenant_id,
                    "natural_key": f"{run_id}:{idempotency_key}",
                    "run_id": run_id,
                    "action_digest": action_plan_digest,
                    "approval_digest": approval_digest,
                    "outcome_digest": executor_outcome_digest,
                    "epoch": lease.epoch,
                    "key": idempotency_key,
                    "digest": ledger_digest,
                    "actor": actor.human_id,
                },
            )
            receipt = ExecutionReceipt.issue(
                tenant_id=str(actor.tenant_id),
                receipt_id=uuid4(),
                action_plan_digest=action_plan_digest,
                approval_digest=approval_digest,
                idempotency_key=idempotency_key,
                status=status,  # type: ignore[arg-type]
                effect_reference=effect_reference,
                occurred_at=occurred_at,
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
                    "natural_key": idempotency_key,
                    "digest": receipt.digest,
                    "plan_digest": action_plan_digest,
                    "approval_digest": approval_digest,
                    "status": status,
                    "effect_reference": effect_reference,
                    "occurred_at": occurred_at,
                    "key": idempotency_key,
                    "actor": actor.human_id,
                },
            )
            updated = self.session.execute(
                sa.text(
                    "UPDATE side_effect_ledger SET state = :state, state_version = 1, "
                    "execution_receipt_digest = :receipt_digest, updated_by = :actor "
                    "WHERE tenant_id = :tenant_id AND id = :id AND state = 'PENDING' "
                    "AND state_version = 0"
                ),
                {
                    "state": status,
                    "receipt_digest": receipt.digest,
                    "actor": actor.human_id,
                    "tenant_id": actor.tenant_id,
                    "id": ledger_id,
                },
            )
            if updated.rowcount != 1:  # type: ignore[attr-defined]
                raise StateVersionConflict("side-effect ledger CAS failed")
            return receipt


__all__ = [
    "ArtifactCoreRepository",
    "ArtifactDependencyMismatch",
    "HostSessionRevoked",
    "RuntimeIdempotencyConflict",
    "RuntimeRepository",
    "RuntimeResourceNotFound",
]
