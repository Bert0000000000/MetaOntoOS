"""Tenant-scoped repository boundary for immutable control-plane versions."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from typing import Any, Mapping, Protocol
from uuid import UUID, uuid4

import sqlalchemy as sa

from mate_kernel.control_plane.contracts import LifecycleCommand


ALL_RESOURCE_TYPES = frozenset({
    "user_profiles", "user_preferences", "preference_candidates", "saved_views", "identity_links",
    "user_consents", "projection_revocations", "my_work_view_state", "organization_units", "positions_groups",
    "dynamic_roles", "permission_definitions", "permission_packages", "relationship_tuples", "policy_versions",
    "role_assignments", "sod_rules", "delegation_grants", "service_principals", "access_review_campaigns",
    "tenant_domains", "config_schemas", "tenant_configs", "config_releases", "feature_flags", "quotas",
    "dictionaries", "notification_channels", "notification_templates", "themes_locales", "retention_policies",
})


class _MappingsResult(Protocol):
    def one_or_none(self) -> Mapping[str, object] | None: ...


class _Result(Protocol):
    def mappings(self) -> _MappingsResult: ...


class SessionLike(Protocol):
    def execute(self, statement: object, parameters: Mapping[str, object] | None = None) -> _Result: ...


class NotFound(LookupError):
    """The RLS-scoped resource does not exist for the current tenant."""


@dataclass(frozen=True)
class Principal:
    tenant_id: UUID
    principal_id: UUID
    correlation_id: UUID

    def __post_init__(self) -> None:
        for field_name in ("tenant_id", "principal_id", "correlation_id"):
            if not isinstance(getattr(self, field_name), UUID):
                raise ValueError(f"{field_name} must be a UUID")


@dataclass(frozen=True)
class DraftResource:
    resource_type: str
    resource_id: UUID
    natural_key: str
    payload: Mapping[str, object]
    idempotency_key: str

    def __post_init__(self) -> None:
        forbidden = {"run", "run_id", "lease", "lease_id", "artifact", "artifact_id", "approval", "token", "access_token", "employee_assignment"}
        if forbidden.intersection(self.payload):
            raise ValueError("forbidden payload field")
        if not self.idempotency_key:
            raise ValueError("idempotency_key is required")


@dataclass(frozen=True)
class ResourceRef:
    resource_type: str
    resource_id: UUID


@dataclass(frozen=True)
class VersionedResource:
    id: UUID
    tenant_id: UUID
    resource_id: UUID
    version: int
    status: str
    digest: str
    natural_key: str


@dataclass(frozen=True)
class ImpactReport:
    resource: ResourceRef
    digest: str
    blockers: tuple[str, ...] = ()


def _digest(value: Mapping[str, object]) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":")).encode("utf-8")).hexdigest()


class ControlPlaneRepository:
    """Use a caller-owned SQLAlchemy transaction; this class never creates schema."""

    def __init__(self, session: SessionLike) -> None:
        self._session = session

    @staticmethod
    def _table(resource_type: str) -> str:
        if resource_type not in ALL_RESOURCE_TYPES:
            raise ValueError("unsupported control-plane resource type")
        return resource_type

    def _set_local_context(self, actor: Principal) -> None:
        # UUID validation happens in Principal before any value can reach these PostgreSQL casts.
        self._session.execute(sa.text(f"SET LOCAL app.tenant_id = '{actor.tenant_id}'"))
        self._session.execute(sa.text(f"SET LOCAL app.principal_id = '{actor.principal_id}'"))
        self._session.execute(sa.text(f"SET LOCAL app.correlation_id = '{actor.correlation_id}'"))

    @staticmethod
    def _versioned(row: Mapping[str, object]) -> VersionedResource:
        return VersionedResource(
            id=UUID(str(row["id"])), tenant_id=UUID(str(row["tenant_id"])), resource_id=UUID(str(row["resource_id"])),
            version=int(row["version"]), status=str(row["status"]), digest=str(row["digest"]), natural_key=str(row["natural_key"]),
        )

    def _current(self, table: str, resource_id: UUID, expected_version: int, actor: Principal) -> Mapping[str, object]:
        result = self._session.execute(
            sa.text(
                f"SELECT id, tenant_id, resource_id, version, status, digest, natural_key "
                f"FROM {table} WHERE tenant_id = :tenant_id AND resource_id = :resource_id "
                "AND version = :expected_version"
            ),
            {"tenant_id": actor.tenant_id, "resource_id": resource_id, "expected_version": expected_version},
        ).mappings().one_or_none()
        if result is None:
            raise NotFound("resource is not visible to the current tenant")
        return result

    def _current_for_command(
        self, resource_id: UUID, expected_version: int, actor: Principal
    ) -> tuple[str, Mapping[str, object]]:
        candidates = " UNION ALL ".join(
            f"SELECT '{table}' AS resource_type, id, tenant_id, resource_id, version, status, digest, natural_key "
            f"FROM {table} WHERE tenant_id = :tenant_id AND resource_id = :resource_id "
            "AND version = :expected_version"
            for table in sorted(ALL_RESOURCE_TYPES)
        )
        result = self._session.execute(
            sa.text(f"SELECT * FROM ({candidates}) AS visible_resources LIMIT 1"),
            {"tenant_id": actor.tenant_id, "resource_id": resource_id, "expected_version": expected_version},
        ).mappings().one_or_none()
        if result is None:
            raise NotFound("resource is not visible to the current tenant")
        return self._table(str(result["resource_type"])), result

    def create_draft(self, resource: DraftResource, actor: Principal) -> VersionedResource:
        table = self._table(resource.resource_type)
        self._set_local_context(actor)
        version_id = uuid4()
        digest = _digest({"resource_id": str(resource.resource_id), "natural_key": resource.natural_key, "payload": resource.payload})
        row = self._session.execute(
            sa.text(
                f"INSERT INTO {table} (id, tenant_id, resource_id, version, status, created_by, updated_by, digest, natural_key, payload, idempotency_key) "
                "VALUES (:id, :tenant_id, :resource_id, 1, 'DRAFT', :principal_id, :principal_id, :digest, :natural_key, CAST(:payload AS jsonb), :idempotency_key) "
                "RETURNING id, tenant_id, resource_id, version, status, digest, natural_key"
            ),
            {"id": version_id, "tenant_id": actor.tenant_id, "resource_id": resource.resource_id, "principal_id": actor.principal_id,
             "digest": digest, "natural_key": resource.natural_key, "payload": json.dumps(resource.payload, sort_keys=True), "idempotency_key": resource.idempotency_key},
        ).mappings().one_or_none()
        if row is None:
            raise NotFound("resource draft was not written in the current tenant")
        return self._versioned(row)

    def impact(self, resource: ResourceRef, actor: Principal) -> ImpactReport:
        table = self._table(resource.resource_type)
        self._set_local_context(actor)
        row = self._current(table, resource.resource_id, 1, actor)
        report_digest = _digest({"resource_id": str(resource.resource_id), "version": row["version"], "digest": row["digest"]})
        return ImpactReport(resource=resource, digest=report_digest)

    def publish(self, command: LifecycleCommand, actor: Principal) -> VersionedResource:
        self._set_local_context(actor)
        table, current = self._current_for_command(command.resource_id, command.expected_version, actor)
        report_digest = _digest({"resource_id": str(command.resource_id), "version": current["version"], "digest": current["digest"]})
        command.assert_current_impact_digest(report_digest)
        row = self._session.execute(
            sa.text(
                f"INSERT INTO {table} (id, tenant_id, resource_id, version, status, created_by, updated_by, digest, natural_key, previous_version_id, payload) "
                f"SELECT :id, tenant_id, resource_id, version + 1, 'PUBLISHED', :principal_id, :principal_id, digest, natural_key, id, payload "
                f"FROM {table} WHERE tenant_id = :tenant_id AND resource_id = :resource_id AND version = :expected_version "
                "RETURNING id, tenant_id, resource_id, version, status, digest, natural_key"
            ),
            {"id": uuid4(), "tenant_id": actor.tenant_id, "resource_id": command.resource_id,
             "expected_version": command.expected_version, "principal_id": actor.principal_id},
        ).mappings().one_or_none()
        if row is None:
            raise NotFound("resource publish target is not visible to the current tenant")
        return self._versioned(row)
