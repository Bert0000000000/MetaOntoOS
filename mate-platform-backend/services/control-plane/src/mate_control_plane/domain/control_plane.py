"""Verified, tenant-scoped repository boundary for immutable control-plane versions."""

from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from typing import Mapping, Protocol
from uuid import UUID, uuid4

import sqlalchemy as sa

from mate_kernel.control_plane.contracts import LifecycleCommand, ResourceRef


@dataclass(frozen=True)
class ResourceMapping:
    table: str
    natural_columns: tuple[tuple[str, str], ...]
    resource_kinds: tuple[str, ...] = ()

    def validate_natural_values(self, values: Mapping[str, object]) -> None:
        expected = {name for name, _kind in self.natural_columns}
        if set(values) != expected:
            raise ValueError(
                f"natural values for {self.table} must be exactly {sorted(expected)}"
            )
        for name, kind in self.natural_columns:
            value = values[name]
            if kind == "uuid":
                if not isinstance(value, UUID):
                    raise ValueError(f"natural value {name} must be a UUID")
            elif not isinstance(value, str) or not value:
                raise ValueError(f"natural value {name} must be a non-empty string")
        if self.resource_kinds and values["resource_kind"] not in self.resource_kinds:
            raise ValueError(
                f"resource_kind for {self.table} must be one of {self.resource_kinds}"
            )


def _mapping(
    table: str,
    *natural_columns: tuple[str, str],
    resource_kinds: tuple[str, ...] = (),
) -> ResourceMapping:
    return ResourceMapping(
        table=table,
        natural_columns=tuple(natural_columns),
        resource_kinds=resource_kinds,
    )


RESOURCE_MAPPINGS: dict[str, ResourceMapping] = {
    "user_profiles": _mapping("user_profiles", ("subject_id", "uuid"), ("profile_key", "text")),
    "user_preferences": _mapping("user_preferences", ("subject_id", "uuid"), ("preference_key", "text")),
    "preference_candidates": _mapping("preference_candidates", ("subject_id", "uuid"), ("candidate_key", "text")),
    "user_consents": _mapping(
        "user_consents",
        ("subject_id", "uuid"),
        ("consent_scope", "text"),
        ("purpose", "text"),
        ("term", "text"),
    ),
    "projection_revocations": _mapping(
        "projection_revocations",
        ("audience", "text"),
        ("session_key", "text"),
        ("revocation_scope", "text"),
    ),
    "saved_views": _mapping("saved_views", ("owner_subject_id", "uuid"), ("view_key", "text")),
    "my_work_view_state": _mapping("my_work_view_state", ("subject_id", "uuid"), ("view_key", "text")),
    "identity_links": _mapping(
        "identity_links",
        ("subject_id", "uuid"),
        ("identity_provider", "text"),
        ("external_subject", "text"),
    ),
    "organization_units": _mapping("organization_units", ("org_unit_code", "text")),
    "positions_groups": _mapping(
        "positions_groups",
        ("resource_kind", "text"),
        ("position_group_key", "text"),
        resource_kinds=("Position", "Group"),
    ),
    "dynamic_roles": _mapping("dynamic_roles", ("role_code", "text")),
    "permission_definitions": _mapping("permission_definitions", ("permission_code", "text")),
    "permission_packages": _mapping("permission_packages", ("package_key", "text")),
    "relationship_tuples": _mapping("relationship_tuples", ("tuple_key", "text")),
    "policy_versions": _mapping(
        "policy_versions",
        ("resource_kind", "text"),
        ("policy_key", "text"),
        resource_kinds=("PolicyDefinition", "Version"),
    ),
    "role_assignments": _mapping("role_assignments", ("assignment_key", "text")),
    "sod_rules": _mapping("sod_rules", ("rule_key", "text")),
    "delegation_grants": _mapping("delegation_grants", ("grant_key", "text")),
    "service_principals": _mapping("service_principals", ("client_key", "text")),
    "access_review_campaigns": _mapping("access_review_campaigns", ("campaign_key", "text")),
    "tenant_domains": _mapping(
        "tenant_domains",
        ("resource_kind", "text"),
        ("domain_name", "text"),
        resource_kinds=("TenantDomain", "Brand"),
    ),
    "config_schemas": _mapping("config_schemas", ("schema_key", "text")),
    "tenant_configs": _mapping("tenant_configs", ("config_key", "text")),
    "config_releases": _mapping("config_releases", ("release_key", "text")),
    "feature_flags": _mapping("feature_flags", ("flag_key", "text")),
    "quotas": _mapping(
        "quotas",
        ("resource_kind", "text"),
        ("quota_key", "text"),
        resource_kinds=("Quota", "Budget"),
    ),
    "dictionaries": _mapping(
        "dictionaries",
        ("resource_kind", "text"),
        ("dictionary_key", "text"),
        resource_kinds=("Dictionary", "Taxonomy"),
    ),
    "notification_channels": _mapping(
        "notification_channels",
        ("resource_kind", "text"),
        ("channel_key", "text"),
        resource_kinds=("NotificationChannel", "Webhook"),
    ),
    "notification_templates": _mapping("notification_templates", ("template_key", "text")),
    "themes_locales": _mapping(
        "themes_locales",
        ("resource_kind", "text"),
        ("theme_locale_key", "text"),
        resource_kinds=("Theme", "Locale"),
    ),
    "retention_policies": _mapping("retention_policies", ("policy_key", "text")),
}
ALL_RESOURCE_TYPES = frozenset(RESOURCE_MAPPINGS)


class _MappingsResult(Protocol):
    def one_or_none(self) -> Mapping[str, object] | None: ...


class _Result(Protocol):
    def mappings(self) -> _MappingsResult: ...


class SessionLike(Protocol):
    def execute(
        self,
        statement: object,
        parameters: Mapping[str, object] | None = None,
    ) -> _Result: ...


class NotFound(LookupError):
    """The RLS-scoped resource does not exist for the current tenant."""


class PrincipalVerificationError(PermissionError):
    """The platform subject is absent, disabled, cross-tenant, or disallowed."""


_VERIFICATION_SEAL = object()


@dataclass(frozen=True, init=False, slots=True)
class VerifiedPrincipal:
    """Server-issued authority created only after an authoritative subject lookup."""

    tenant_id: UUID
    principal_id: UUID
    correlation_id: UUID
    subject_type: str
    _seal: object

    @classmethod
    def _issue(
        cls,
        *,
        tenant_id: UUID,
        principal_id: UUID,
        correlation_id: UUID,
        subject_type: str,
    ) -> "VerifiedPrincipal":
        principal = object.__new__(cls)
        object.__setattr__(principal, "tenant_id", tenant_id)
        object.__setattr__(principal, "principal_id", principal_id)
        object.__setattr__(principal, "correlation_id", correlation_id)
        object.__setattr__(principal, "subject_type", subject_type)
        object.__setattr__(principal, "_seal", _VERIFICATION_SEAL)
        return principal


def _require_uuid(name: str, value: object) -> UUID:
    if not isinstance(value, UUID):
        raise ValueError(f"{name} must be a UUID")
    return value


class PrincipalVerifier:
    """Resolve a server-authenticated subject before any transaction GUC is written."""

    def __init__(self, session: SessionLike) -> None:
        self._session = session

    def verify(
        self,
        *,
        tenant_id: UUID,
        principal_id: UUID,
        correlation_id: UUID,
    ) -> VerifiedPrincipal:
        verified_tenant = _require_uuid("tenant_id", tenant_id)
        verified_principal = _require_uuid("principal_id", principal_id)
        verified_correlation = _require_uuid("correlation_id", correlation_id)
        row = self._session.execute(
            sa.text(
                "SELECT tenant_id, principal_id, subject_type "
                "FROM public.verify_control_plane_principal(:tenant_id, :principal_id)"
            ),
            {"tenant_id": verified_tenant, "principal_id": verified_principal},
        ).mappings().one_or_none()
        if row is None:
            raise PrincipalVerificationError("platform subject is not enabled and allowed in the tenant")
        resolved_tenant = UUID(str(row["tenant_id"]))
        resolved_principal = UUID(str(row["principal_id"]))
        subject_type = str(row["subject_type"])
        if (
            resolved_tenant != verified_tenant
            or resolved_principal != verified_principal
            or subject_type not in {"human", "system"}
        ):
            raise PrincipalVerificationError("principal verifier returned an invalid subject binding")
        return VerifiedPrincipal._issue(
            tenant_id=resolved_tenant,
            principal_id=resolved_principal,
            correlation_id=verified_correlation,
            subject_type=subject_type,
        )


_CAMEL_BOUNDARY = re.compile(r"(?<=[a-z0-9])(?=[A-Z])")
_FORBIDDEN_KEY_TOKENS = {
    "token",
    "secret",
    "session",
    "runtime",
    "employee",
    "run",
    "lease",
    "checkpoint",
    "artifact",
    "approval",
    "projection",
}
_FORBIDDEN_AUTHORITY_KEYS = {
    "tenant_id",
    "principal_id",
    "authenticated_principal",
    "policy_watermark",
    "relationship_watermark",
    "config_watermark",
    "capability_catalog",
    "work_item",
    "sub_run",
}


def _normalized_key(value: object) -> str:
    separated = _CAMEL_BOUNDARY.sub("_", str(value))
    return re.sub(r"[^a-z0-9]+", "_", separated.lower()).strip("_")


def _validate_payload(value: object) -> None:
    if isinstance(value, Mapping):
        for raw_key, nested in value.items():
            normalized = _normalized_key(raw_key)
            tokens = set(normalized.split("_"))
            if normalized in _FORBIDDEN_AUTHORITY_KEYS or tokens & _FORBIDDEN_KEY_TOKENS:
                raise ValueError(f"forbidden payload field: {raw_key}")
            _validate_payload(nested)
    elif isinstance(value, (list, tuple)):
        for nested in value:
            _validate_payload(nested)


def _json_payload(value: Mapping[str, object]) -> str:
    _validate_payload(value)
    try:
        return json.dumps(value, allow_nan=False, sort_keys=True, separators=(",", ":"))
    except (TypeError, ValueError) as error:
        raise ValueError("payload must be JSON-compatible") from error


def _canonical_value(value: object) -> object:
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, Mapping):
        return {str(key): _canonical_value(nested) for key, nested in value.items()}
    if isinstance(value, (list, tuple)):
        return [_canonical_value(nested) for nested in value]
    return value


def _digest(value: Mapping[str, object]) -> str:
    try:
        payload = json.dumps(
            _canonical_value(value),
            allow_nan=False,
            sort_keys=True,
            separators=(",", ":"),
        )
    except (TypeError, ValueError) as error:
        raise ValueError("digest input must be JSON-compatible") from error
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


@dataclass(frozen=True)
class DraftResource:
    resource: ResourceRef
    natural_values: Mapping[str, object]
    payload: Mapping[str, object]
    idempotency_key: str

    def __post_init__(self) -> None:
        mapping = _resource_mapping(self.resource)
        mapping.validate_natural_values(self.natural_values)
        _json_payload(self.payload)
        if not isinstance(self.idempotency_key, str) or not self.idempotency_key:
            raise ValueError("idempotency_key is required")


@dataclass(frozen=True)
class RevisionCommand:
    resource: ResourceRef
    expected_version: int
    payload: Mapping[str, object]
    idempotency_key: str

    def __post_init__(self) -> None:
        _resource_mapping(self.resource)
        if not isinstance(self.expected_version, int) or self.expected_version < 1:
            raise ValueError("expected_version must be positive")
        _json_payload(self.payload)
        if not isinstance(self.idempotency_key, str) or not self.idempotency_key:
            raise ValueError("idempotency_key is required")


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


def _resource_mapping(resource: ResourceRef) -> ResourceMapping:
    if not isinstance(resource, ResourceRef):
        raise TypeError("resource must be a typed ResourceRef")
    try:
        return RESOURCE_MAPPINGS[resource.resource_type]
    except KeyError as error:
        raise ValueError("unsupported control-plane resource type") from error


class ControlPlaneRepository:
    """Use a caller-owned SQLAlchemy transaction; this class never creates schema."""

    def __init__(self, session: SessionLike) -> None:
        self._session = session

    @staticmethod
    def _verified(actor: object) -> VerifiedPrincipal:
        if not isinstance(actor, VerifiedPrincipal) or actor._seal is not _VERIFICATION_SEAL:
            raise TypeError("repository operations require a server-issued VerifiedPrincipal")
        return actor

    def set_transaction_context(self, actor: object) -> None:
        verified = self._verified(actor)
        current = PrincipalVerifier(self._session).verify(
            tenant_id=verified.tenant_id,
            principal_id=verified.principal_id,
            correlation_id=verified.correlation_id,
        )
        self._session.execute(sa.text(f"SET LOCAL app.tenant_id = '{current.tenant_id}'"))
        self._session.execute(sa.text(f"SET LOCAL app.principal_id = '{current.principal_id}'"))
        self._session.execute(sa.text(f"SET LOCAL app.correlation_id = '{current.correlation_id}'"))

    @staticmethod
    def _versioned(row: Mapping[str, object]) -> VersionedResource:
        return VersionedResource(
            id=UUID(str(row["id"])),
            tenant_id=UUID(str(row["tenant_id"])),
            resource_id=UUID(str(row["resource_id"])),
            version=int(row["version"]),
            status=str(row["status"]),
            digest=str(row["digest"]),
            natural_key=str(row["natural_key"]),
        )

    def _lock_idempotency(
        self,
        actor: VerifiedPrincipal,
        operation: str,
        idempotency_key: str,
    ) -> None:
        self._session.execute(
            sa.text("SELECT pg_advisory_xact_lock(hashtextextended(:lock_key, 0))"),
            {"lock_key": f"{actor.tenant_id}:{operation}:{idempotency_key}"},
        )

    def _idempotent_result(
        self,
        actor: VerifiedPrincipal,
        operation: str,
        idempotency_key: str,
    ) -> Mapping[str, object] | None:
        candidates = " UNION ALL ".join(
            f"SELECT id, tenant_id, resource_id, version, status, digest, natural_key "
            f"FROM {table} WHERE tenant_id = :tenant_id "
            "AND idempotency_operation = :idempotency_operation "
            "AND idempotency_key = :idempotency_key"
            for table in sorted(ALL_RESOURCE_TYPES)
        )
        return self._session.execute(
            sa.text(f"SELECT * FROM ({candidates}) AS idempotent_results LIMIT 1"),
            {
                "tenant_id": actor.tenant_id,
                "idempotency_operation": operation,
                "idempotency_key": idempotency_key,
            },
        ).mappings().one_or_none()

    def _begin_idempotent_write(
        self,
        actor: VerifiedPrincipal,
        operation: str,
        idempotency_key: str,
    ) -> VersionedResource | None:
        self._lock_idempotency(actor, operation, idempotency_key)
        existing = self._idempotent_result(actor, operation, idempotency_key)
        return self._versioned(existing) if existing is not None else None

    def _current(
        self,
        mapping: ResourceMapping,
        resource_id: UUID,
        expected_version: int,
        actor: VerifiedPrincipal,
    ) -> Mapping[str, object]:
        result = self._session.execute(
            sa.text(
                "SELECT id, tenant_id, resource_id, version, status, digest, natural_key "
                f"FROM {mapping.table} WHERE tenant_id = :tenant_id "
                "AND resource_id = :resource_id AND version = :expected_version"
            ),
            {
                "tenant_id": actor.tenant_id,
                "resource_id": resource_id,
                "expected_version": expected_version,
            },
        ).mappings().one_or_none()
        if result is None:
            raise NotFound("resource is not visible to the current tenant")
        return result

    def _latest(
        self,
        mapping: ResourceMapping,
        resource_id: UUID,
        actor: VerifiedPrincipal,
    ) -> Mapping[str, object]:
        result = self._session.execute(
            sa.text(
                "SELECT id, tenant_id, resource_id, version, status, digest, natural_key "
                f"FROM {mapping.table} WHERE tenant_id = :tenant_id "
                "AND resource_id = :resource_id ORDER BY version DESC LIMIT 1"
            ),
            {"tenant_id": actor.tenant_id, "resource_id": resource_id},
        ).mappings().one_or_none()
        if result is None:
            raise NotFound("resource is not visible to the current tenant")
        return result

    def create_draft(self, resource: DraftResource, actor: object) -> VersionedResource:
        verified = self._verified(actor)
        mapping = _resource_mapping(resource.resource)
        self.set_transaction_context(verified)
        replay = self._begin_idempotent_write(
            verified, "create_draft", resource.idempotency_key
        )
        if replay is not None:
            return replay

        natural_columns = [name for name, _kind in mapping.natural_columns]
        natural_key = ":".join(str(resource.natural_values[name]) for name in natural_columns)
        payload_json = _json_payload(resource.payload)
        digest = _digest(
            {
                "resource_type": resource.resource.resource_type,
                "resource_id": str(resource.resource.resource_id),
                "natural_values": dict(resource.natural_values),
                "payload": resource.payload,
            }
        )
        columns = ", ".join(natural_columns)
        placeholders = ", ".join(f":{name}" for name in natural_columns)
        row = self._session.execute(
            sa.text(
                f"INSERT INTO {mapping.table} "
                "(id, tenant_id, resource_id, version, status, created_by, updated_by, "
                "digest, natural_key, payload, idempotency_operation, idempotency_key, "
                f"{columns}) VALUES "
                "(:id, :tenant_id, :resource_id, 1, 'DRAFT', :principal_id, :principal_id, "
                ":digest, :natural_key, CAST(:payload AS jsonb), "
                f":idempotency_operation, :idempotency_key, {placeholders}) "
                "RETURNING id, tenant_id, resource_id, version, status, digest, natural_key"
            ),
            {
                "id": uuid4(),
                "tenant_id": verified.tenant_id,
                "resource_id": resource.resource.resource_id,
                "principal_id": verified.principal_id,
                "digest": digest,
                "natural_key": natural_key,
                "payload": payload_json,
                "idempotency_operation": "create_draft",
                "idempotency_key": resource.idempotency_key,
                **resource.natural_values,
            },
        ).mappings().one_or_none()
        if row is None:
            raise NotFound("resource draft was not written in the current tenant")
        return self._versioned(row)

    def impact(self, resource: ResourceRef, actor: object) -> ImpactReport:
        verified = self._verified(actor)
        mapping = _resource_mapping(resource)
        self.set_transaction_context(verified)
        row = self._latest(mapping, resource.resource_id, verified)
        report_digest = _digest(
            {
                "resource_id": str(resource.resource_id),
                "version": row["version"],
                "digest": row["digest"],
            }
        )
        return ImpactReport(resource=resource, digest=report_digest)

    def publish(self, command: LifecycleCommand, actor: object) -> VersionedResource:
        if command.action != "publish":
            raise ValueError("publish requires a publish action")
        verified = self._verified(actor)
        mapping = _resource_mapping(command.resource)
        self.set_transaction_context(verified)
        replay = self._begin_idempotent_write(
            verified, "publish", command.idempotency_key
        )
        if replay is not None:
            return replay

        current = self._current(
            mapping,
            command.resource.resource_id,
            command.expected_version,
            verified,
        )
        report_digest = _digest(
            {
                "resource_id": str(command.resource.resource_id),
                "version": current["version"],
                "digest": current["digest"],
            }
        )
        command.assert_current_impact_digest(report_digest)
        natural_columns = ", ".join(name for name, _kind in mapping.natural_columns)
        row = self._session.execute(
            sa.text(
                f"INSERT INTO {mapping.table} "
                "(id, tenant_id, resource_id, version, status, created_by, updated_by, "
                "digest, natural_key, previous_version_id, payload, "
                f"idempotency_operation, idempotency_key, {natural_columns}) "
                f"SELECT :id, tenant_id, resource_id, version + 1, 'PUBLISHED', "
                ":principal_id, :principal_id, digest, natural_key, id, payload, "
                f":idempotency_operation, :idempotency_key, {natural_columns} "
                f"FROM {mapping.table} WHERE tenant_id = :tenant_id "
                "AND resource_id = :resource_id AND version = :expected_version "
                "RETURNING id, tenant_id, resource_id, version, status, digest, natural_key"
            ),
            {
                "id": uuid4(),
                "tenant_id": verified.tenant_id,
                "resource_id": command.resource.resource_id,
                "expected_version": command.expected_version,
                "principal_id": verified.principal_id,
                "idempotency_operation": "publish",
                "idempotency_key": command.idempotency_key,
            },
        ).mappings().one_or_none()
        if row is None:
            raise NotFound("resource publish target is not visible to the current tenant")
        return self._versioned(row)

    def revise(self, command: RevisionCommand, actor: object) -> VersionedResource:
        verified = self._verified(actor)
        mapping = _resource_mapping(command.resource)
        self.set_transaction_context(verified)
        replay = self._begin_idempotent_write(
            verified, "revise", command.idempotency_key
        )
        if replay is not None:
            return replay

        self._current(
            mapping,
            command.resource.resource_id,
            command.expected_version,
            verified,
        )
        payload_json = _json_payload(command.payload)
        digest = _digest(
            {
                "resource_type": command.resource.resource_type,
                "resource_id": str(command.resource.resource_id),
                "payload": command.payload,
            }
        )
        natural_columns = ", ".join(name for name, _kind in mapping.natural_columns)
        row = self._session.execute(
            sa.text(
                f"INSERT INTO {mapping.table} "
                "(id, tenant_id, resource_id, version, status, created_by, updated_by, "
                "digest, natural_key, previous_version_id, payload, "
                f"idempotency_operation, idempotency_key, {natural_columns}) "
                f"SELECT :id, tenant_id, resource_id, version + 1, 'DRAFT', "
                ":principal_id, :principal_id, :digest, natural_key, id, "
                "CAST(:payload AS jsonb), :idempotency_operation, :idempotency_key, "
                f"{natural_columns} FROM {mapping.table} WHERE tenant_id = :tenant_id "
                "AND resource_id = :resource_id AND version = :expected_version "
                "RETURNING id, tenant_id, resource_id, version, status, digest, natural_key"
            ),
            {
                "id": uuid4(),
                "tenant_id": verified.tenant_id,
                "resource_id": command.resource.resource_id,
                "expected_version": command.expected_version,
                "principal_id": verified.principal_id,
                "digest": digest,
                "payload": payload_json,
                "idempotency_operation": "revise",
                "idempotency_key": command.idempotency_key,
            },
        ).mappings().one_or_none()
        if row is None:
            raise NotFound("resource revision target is not visible to the current tenant")
        return self._versioned(row)
