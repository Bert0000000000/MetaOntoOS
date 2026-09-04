"""Verified, tenant-scoped repository boundary for immutable control-plane versions."""

from __future__ import annotations

import hashlib
import hmac
import json
from dataclasses import dataclass
from typing import Annotated, Literal, Mapping, Protocol
from uuid import UUID, uuid4

import sqlalchemy as sa
from pydantic import BaseModel, ConfigDict, Field

from mate_kernel.control_plane.contracts import LifecycleCommand, ResourceRef


class ControlPlanePayload(BaseModel):
    """Immutable versioned base for table-specific, allow-listed JSON payloads."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    schema_version: Literal["1.0"] = "1.0"


class VersionedReference(BaseModel):
    """A proposal pins an existing immutable fact, never a caller-owned scope."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    resource_id: UUID
    version: Annotated[int, Field(gt=0)]
    digest: Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]


class UserProfilePayload(ControlPlanePayload):
    display_name: str | None = None
    locale: str | None = None
    timezone: str | None = None


class UserPreferencePayload(ControlPlanePayload):
    value_text: str | None = None
    enabled: bool | None = None


class PreferenceCandidatePayload(ControlPlanePayload):
    candidate_value: str | None = None
    rationale: str | None = None


class UserConsentPayload(ControlPlanePayload):
    note: str | None = None


class ProjectionRevocationPayload(ControlPlanePayload):
    reason: str | None = None


class SavedViewPayload(ControlPlanePayload):
    title: str | None = None
    description: str | None = None


class MyWorkViewStatePayload(ControlPlanePayload):
    label: str | None = None


class IdentityLinkPayload(ControlPlanePayload):
    label: str | None = None


class OrganizationUnitPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class PositionGroupPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class DynamicRolePayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class RoleProposalPayload(BaseModel):
    """Versioned API proposal; persistence promotion needs current authorization."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    schema_version: Literal["1.1"] = "1.1"
    display_name: str | None = None
    description: str | None = None
    permission_refs: tuple[VersionedReference, ...] = ()
    inherited_role_refs: tuple[VersionedReference, ...] = ()


class PermissionDefinitionPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class PermissionPackagePayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class RelationshipTuplePayload(ControlPlanePayload):
    description: str | None = None


class PolicyVersionPayload(ControlPlanePayload):
    display_name: str | None = None
    document_digest: str | None = None


class RoleAssignmentPayload(ControlPlanePayload):
    note: str | None = None


class SodRulePayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class DelegationGrantPayload(ControlPlanePayload):
    note: str | None = None


class ServicePrincipalPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class AccessReviewCampaignPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class TenantDomainPayload(ControlPlanePayload):
    display_name: str | None = None


class ConfigSchemaPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class TenantConfigPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class ConfigReleasePayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class FeatureFlagPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class QuotaPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class DictionaryPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class NotificationChannelPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class NotificationTemplatePayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class ThemeLocalePayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


class RetentionPolicyPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None


PAYLOAD_MODELS: dict[str, type[ControlPlanePayload]] = {
    "user_profiles": UserProfilePayload,
    "user_preferences": UserPreferencePayload,
    "preference_candidates": PreferenceCandidatePayload,
    "user_consents": UserConsentPayload,
    "projection_revocations": ProjectionRevocationPayload,
    "saved_views": SavedViewPayload,
    "my_work_view_state": MyWorkViewStatePayload,
    "identity_links": IdentityLinkPayload,
    "organization_units": OrganizationUnitPayload,
    "positions_groups": PositionGroupPayload,
    "dynamic_roles": DynamicRolePayload,
    "permission_definitions": PermissionDefinitionPayload,
    "permission_packages": PermissionPackagePayload,
    "relationship_tuples": RelationshipTuplePayload,
    "policy_versions": PolicyVersionPayload,
    "role_assignments": RoleAssignmentPayload,
    "sod_rules": SodRulePayload,
    "delegation_grants": DelegationGrantPayload,
    "service_principals": ServicePrincipalPayload,
    "access_review_campaigns": AccessReviewCampaignPayload,
    "tenant_domains": TenantDomainPayload,
    "config_schemas": ConfigSchemaPayload,
    "tenant_configs": TenantConfigPayload,
    "config_releases": ConfigReleasePayload,
    "feature_flags": FeatureFlagPayload,
    "quotas": QuotaPayload,
    "dictionaries": DictionaryPayload,
    "notification_channels": NotificationChannelPayload,
    "notification_templates": NotificationTemplatePayload,
    "themes_locales": ThemeLocalePayload,
    "retention_policies": RetentionPolicyPayload,
}


@dataclass(frozen=True)
class ResourceMapping:
    table: str
    natural_columns: tuple[tuple[str, str], ...]
    payload_model: type[ControlPlanePayload]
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
        payload_model=PAYLOAD_MODELS[table],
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


class LifecycleConflict(RuntimeError):
    """The requested transition is invalid for the resource's current status."""

    def __init__(
        self,
        *,
        resource: ResourceRef,
        source_status: str,
        required_status: str,
        action: str,
    ) -> None:
        self.resource = resource
        self.source_status = source_status
        self.required_status = required_status
        self.action = action
        super().__init__(
            f"{action} requires {required_status}, but {resource.resource_type} "
            f"{resource.resource_id} is {source_status}"
        )


class PrincipalVerificationError(PermissionError):
    """The platform subject is absent, disabled, cross-tenant, or disallowed."""


class AuthenticationAssertionError(PermissionError):
    """The authentication assertion is invalid or intended for another trust boundary."""


@dataclass(frozen=True, slots=True)
class AuthenticationAssertion:
    """Signed server authentication assertion; UUID claims are never trusted alone."""

    issuer: str
    audience: str
    tenant_id: UUID
    principal_id: UUID
    correlation_id: UUID
    signature: bytes


_AUTHENTICATION_CONTEXT_SEAL = object()


@dataclass(frozen=True, init=False, slots=True)
class ValidatedAuthenticationContext:
    issuer: str
    audience: str
    tenant_id: UUID
    principal_id: UUID
    correlation_id: UUID
    _seal: object

    @classmethod
    def _issue(cls, assertion: AuthenticationAssertion) -> "ValidatedAuthenticationContext":
        context = object.__new__(cls)
        object.__setattr__(context, "issuer", assertion.issuer)
        object.__setattr__(context, "audience", assertion.audience)
        object.__setattr__(context, "tenant_id", assertion.tenant_id)
        object.__setattr__(context, "principal_id", assertion.principal_id)
        object.__setattr__(context, "correlation_id", assertion.correlation_id)
        object.__setattr__(context, "_seal", _AUTHENTICATION_CONTEXT_SEAL)
        return context


def _authentication_assertion_message(assertion: AuthenticationAssertion) -> bytes:
    return json.dumps(
        {
            "audience": assertion.audience,
            "correlation_id": str(assertion.correlation_id),
            "issuer": assertion.issuer,
            "principal_id": str(assertion.principal_id),
            "tenant_id": str(assertion.tenant_id),
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")


class AuthenticationAssertionValidator:
    """Validate assertion proof and its issuer/audience before exposing identity claims."""

    def __init__(
        self,
        *,
        trusted_issuer: str,
        trusted_audience: str,
        verification_key: bytes,
    ) -> None:
        if not isinstance(trusted_issuer, str) or not trusted_issuer:
            raise ValueError("trusted_issuer is required")
        if not isinstance(trusted_audience, str) or not trusted_audience:
            raise ValueError("trusted_audience is required")
        if not isinstance(verification_key, bytes) or len(verification_key) < 32:
            raise ValueError("verification_key must contain at least 32 bytes")
        self._trusted_issuer = trusted_issuer
        self._trusted_audience = trusted_audience
        self._verification_key = verification_key

    def validate(self, assertion: object) -> ValidatedAuthenticationContext:
        if not isinstance(assertion, AuthenticationAssertion):
            raise AuthenticationAssertionError("a signed authentication assertion is required")
        if assertion.issuer != self._trusted_issuer:
            raise AuthenticationAssertionError("authentication assertion issuer is not trusted")
        if assertion.audience != self._trusted_audience:
            raise AuthenticationAssertionError("authentication assertion audience is not trusted")
        if not all(
            isinstance(value, UUID)
            for value in (assertion.tenant_id, assertion.principal_id, assertion.correlation_id)
        ):
            raise AuthenticationAssertionError("authentication assertion UUID claims are malformed")
        if not isinstance(assertion.signature, bytes):
            raise AuthenticationAssertionError("authentication assertion proof is malformed")
        expected = hmac.digest(
            self._verification_key,
            _authentication_assertion_message(assertion),
            "sha256",
        )
        if not hmac.compare_digest(assertion.signature, expected):
            raise AuthenticationAssertionError("authentication assertion proof is invalid")
        return ValidatedAuthenticationContext._issue(assertion)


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


def _resolve_enabled_principal(
    session: SessionLike,
    *,
    tenant_id: UUID,
    principal_id: UUID,
) -> Mapping[str, object]:
    row = session.execute(
        sa.text(
            "SELECT tenant_id, principal_id, subject_type "
            "FROM public.verify_control_plane_principal(:tenant_id, :principal_id)"
        ),
        {"tenant_id": tenant_id, "principal_id": principal_id},
    ).mappings().one_or_none()
    if row is None:
        raise PrincipalVerificationError("platform subject is not enabled and allowed in the tenant")
    resolved_tenant = UUID(str(row["tenant_id"]))
    resolved_principal = UUID(str(row["principal_id"]))
    subject_type = str(row["subject_type"])
    if (
        resolved_tenant != tenant_id
        or resolved_principal != principal_id
        or subject_type not in {"human", "system"}
    ):
        raise PrincipalVerificationError("principal verifier returned an invalid subject binding")
    return row


class PrincipalVerifier:
    """Resolve a server-authenticated subject before any transaction GUC is written."""

    def __init__(
        self,
        session: SessionLike,
        assertion_validator: AuthenticationAssertionValidator,
    ) -> None:
        self._session = session
        if not isinstance(assertion_validator, AuthenticationAssertionValidator):
            raise TypeError("assertion_validator must validate the server authentication assertion")
        self._assertion_validator = assertion_validator

    def verify(self, assertion: AuthenticationAssertion) -> VerifiedPrincipal:
        context = self._assertion_validator.validate(assertion)
        row = _resolve_enabled_principal(
            self._session,
            tenant_id=context.tenant_id,
            principal_id=context.principal_id,
        )
        return VerifiedPrincipal._issue(
            tenant_id=UUID(str(row["tenant_id"])),
            principal_id=UUID(str(row["principal_id"])),
            correlation_id=context.correlation_id,
            subject_type=str(row["subject_type"]),
        )


def _json_payload(value: ControlPlanePayload) -> str:
    return value.model_dump_json(exclude_none=True, by_alias=False)


def _payload_values(value: ControlPlanePayload) -> dict[str, object]:
    return value.model_dump(mode="json", exclude_none=True, by_alias=False)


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
    payload: ControlPlanePayload
    idempotency_key: str

    def __post_init__(self) -> None:
        mapping = _resource_mapping(self.resource)
        mapping.validate_natural_values(self.natural_values)
        if type(self.payload) is not mapping.payload_model:
            raise TypeError(
                f"payload model for {mapping.table} must be {mapping.payload_model.__name__}"
            )
        if not isinstance(self.idempotency_key, str) or not self.idempotency_key:
            raise ValueError("idempotency_key is required")


@dataclass(frozen=True)
class RevisionCommand:
    resource: ResourceRef
    expected_version: int
    payload: ControlPlanePayload
    idempotency_key: str

    def __post_init__(self) -> None:
        mapping = _resource_mapping(self.resource)
        if not isinstance(self.expected_version, int) or self.expected_version < 1:
            raise ValueError("expected_version must be positive")
        if type(self.payload) is not mapping.payload_model:
            raise TypeError(
                f"payload model for {mapping.table} must be {mapping.payload_model.__name__}"
            )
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
        current = _resolve_enabled_principal(
            self._session,
            tenant_id=verified.tenant_id,
            principal_id=verified.principal_id,
        )
        current_tenant = UUID(str(current["tenant_id"]))
        current_principal = UUID(str(current["principal_id"]))
        self._session.execute(sa.text(f"SET LOCAL app.tenant_id = '{current_tenant}'"))
        self._session.execute(sa.text(f"SET LOCAL app.principal_id = '{current_principal}'"))
        self._session.execute(sa.text(f"SET LOCAL app.correlation_id = '{verified.correlation_id}'"))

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
                "payload": _payload_values(resource.payload),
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
        source_status = str(current["status"])
        if source_status != "DRAFT":
            raise LifecycleConflict(
                resource=command.resource,
                source_status=source_status,
                required_status="DRAFT",
                action="publish",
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
                "AND status = 'DRAFT' "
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
            raise LifecycleConflict(
                resource=command.resource,
                source_status="CHANGED",
                required_status="DRAFT",
                action="publish",
            )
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
                "payload": _payload_values(command.payload),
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
