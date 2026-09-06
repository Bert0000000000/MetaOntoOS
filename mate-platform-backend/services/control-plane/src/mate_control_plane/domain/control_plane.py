"""Verified, tenant-scoped repository boundary for immutable control-plane versions."""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Protocol
from uuid import UUID, uuid4, uuid5

import sqlalchemy as sa
from mate_control_plane.domain.payloads import (
    PAYLOAD_MODELS,
    AccessReviewCampaignPayload,
    ConfigReleasePayload,
    ConfigSchemaPayload,
    ControlPlanePayload,
    DelegationGrantPayload,
    DictionaryPayload,
    DynamicRolePayload,
    FeatureFlagPayload,
    IdentityLinkPayload,
    MyWorkViewStatePayload,
    NotificationChannelPayload,
    NotificationTemplatePayload,
    OrganizationUnitPayload,
    PermissionDefinitionPayload,
    PermissionPackagePayload,
    PolicyVersionPayload,
    PositionGroupPayload,
    PreferenceCandidatePayload,
    ProjectionRevocationPayload,
    QuotaPayload,
    RelationshipTuplePayload,
    RetentionPolicyPayload,
    RoleAssignmentPayload,
    RoleProposalPayload,
    SavedViewPayload,
    ServicePrincipalPayload,
    SodRulePayload,
    TenantConfigPayload,
    TenantDomainPayload,
    ThemeLocalePayload,
    UserConsentPayload,
    UserPreferencePayload,
    UserProfilePayload,
    VersionedReference,
)
from mate_kernel.control_plane.contracts import (
    ImpactReportChanged,
    LifecycleCommand,
    ResourceRef,
)
from pydantic import BaseModel, TypeAdapter

if TYPE_CHECKING:
    from mate_control_plane.services.policy_sources import CurrentPolicyAuthority

__all__ = [
    "PAYLOAD_MODELS",
    "AccessReviewCampaignPayload",
    "ConfigReleasePayload",
    "ConfigSchemaPayload",
    "ControlPlanePayload",
    "ControlPlaneRepository",
    "DelegationGrantPayload",
    "DependencyConflict",
    "DictionaryPayload",
    "DraftResource",
    "DynamicRolePayload",
    "FeatureFlagPayload",
    "IdempotencyConflict",
    "IdentityLinkPayload",
    "ImpactReport",
    "LifecycleConflict",
    "MyWorkViewStatePayload",
    "NotFound",
    "NotificationChannelPayload",
    "NotificationTemplatePayload",
    "OrganizationUnitPayload",
    "PermissionDefinitionPayload",
    "PermissionPackagePayload",
    "PolicyVersionPayload",
    "PositionGroupPayload",
    "PreferenceCandidatePayload",
    "ProjectionRevocationPayload",
    "QuotaPayload",
    "RelationshipTuplePayload",
    "ResourceConflict",
    "ResourcePage",
    "RetentionPolicyPayload",
    "RevisionCommand",
    "RoleAssignmentPayload",
    "RoleProposalPayload",
    "SavedViewPayload",
    "ServicePrincipalPayload",
    "SodRulePayload",
    "TenantConfigPayload",
    "TenantDomainPayload",
    "ThemeLocalePayload",
    "TransactionIsolationError",
    "UserConsentPayload",
    "UserPreferencePayload",
    "UserProfilePayload",
    "VerifiedPrincipal",
    "VersionMismatch",
    "VersionedReference",
    "VersionedResource",
]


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
    "user_profiles": _mapping(
        "user_profiles", ("subject_id", "uuid"), ("profile_key", "text")
    ),
    "user_preferences": _mapping(
        "user_preferences", ("subject_id", "uuid"), ("preference_key", "text")
    ),
    "preference_candidates": _mapping(
        "preference_candidates", ("subject_id", "uuid"), ("candidate_key", "text")
    ),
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
    "saved_views": _mapping(
        "saved_views", ("owner_subject_id", "uuid"), ("view_key", "text")
    ),
    "my_work_view_state": _mapping(
        "my_work_view_state", ("subject_id", "uuid"), ("view_key", "text")
    ),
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
    "permission_definitions": _mapping(
        "permission_definitions", ("permission_code", "text")
    ),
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
    "access_review_campaigns": _mapping(
        "access_review_campaigns", ("campaign_key", "text")
    ),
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
    "notification_templates": _mapping(
        "notification_templates", ("template_key", "text")
    ),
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

    def all(self) -> Sequence[Mapping[str, object]]: ...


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


class VersionMismatch(RuntimeError):
    code = "VERSION_MISMATCH"


class TransactionIsolationError(RuntimeError):
    code = "UNSUPPORTED_TRANSACTION_ISOLATION"


class IdempotencyConflict(RuntimeError):
    code = "IDEMPOTENCY_CONFLICT"


class ResourceConflict(RuntimeError):
    code = "RESOURCE_CONFLICT"


class DependencyConflict(RuntimeError):
    code = "DEPENDENCY_CONFLICT"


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


@dataclass(frozen=True, slots=True)
class AuthenticationAssertionV2(AuthenticationAssertion):
    """Signed current request assertion; expiry must originate from verified identity."""

    expires_at: datetime
    schema_version: str = "2.0"


_AUTHENTICATION_CONTEXT_SEAL = object()


@dataclass(frozen=True, init=False, slots=True)
class ValidatedAuthenticationContext:
    issuer: str
    audience: str
    tenant_id: UUID
    principal_id: UUID
    correlation_id: UUID
    expires_at: datetime | None
    _seal: object

    @classmethod
    def _issue(
        cls, assertion: AuthenticationAssertion
    ) -> ValidatedAuthenticationContext:
        context = object.__new__(cls)
        object.__setattr__(context, "issuer", assertion.issuer)
        object.__setattr__(context, "audience", assertion.audience)
        object.__setattr__(context, "tenant_id", assertion.tenant_id)
        object.__setattr__(context, "principal_id", assertion.principal_id)
        object.__setattr__(context, "correlation_id", assertion.correlation_id)
        object.__setattr__(context, "expires_at", (
            assertion.expires_at if isinstance(assertion, AuthenticationAssertionV2) else None
        ))
        object.__setattr__(context, "_seal", _AUTHENTICATION_CONTEXT_SEAL)
        return context


def _authentication_assertion_message(assertion: AuthenticationAssertion) -> bytes:
    lifetime = {}
    if isinstance(assertion, AuthenticationAssertionV2):
        lifetime = {"schema_version": assertion.schema_version,
                    "expires_at": assertion.expires_at.isoformat()}
    return json.dumps(
        {
            **lifetime,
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
            raise AuthenticationAssertionError(
                "a signed authentication assertion is required"
            )
        if assertion.issuer != self._trusted_issuer:
            raise AuthenticationAssertionError(
                "authentication assertion issuer is not trusted"
            )
        if assertion.audience != self._trusted_audience:
            raise AuthenticationAssertionError(
                "authentication assertion audience is not trusted"
            )
        if not all(
            isinstance(value, UUID)
            for value in (
                assertion.tenant_id,
                assertion.principal_id,
                assertion.correlation_id,
            )
        ):
            raise AuthenticationAssertionError(
                "authentication assertion UUID claims are malformed"
            )
        if not isinstance(assertion.signature, bytes):
            raise AuthenticationAssertionError(
                "authentication assertion proof is malformed"
            )
        if isinstance(assertion, AuthenticationAssertionV2) and (
            assertion.schema_version != "2.0"
            or not isinstance(assertion.expires_at, datetime)
            or assertion.expires_at.utcoffset() is None
            or assertion.expires_at <= datetime.now(UTC)
        ):
            raise AuthenticationAssertionError("current authentication lifetime is invalid")
        expected = hmac.digest(
            self._verification_key,
            _authentication_assertion_message(assertion),
            "sha256",
        )
        if not hmac.compare_digest(assertion.signature, expected):
            raise AuthenticationAssertionError(
                "authentication assertion proof is invalid"
            )
        return ValidatedAuthenticationContext._issue(assertion)


_VERIFICATION_SEAL = object()


@dataclass(frozen=True, init=False, slots=True)
class VerifiedPrincipal:
    """Server-issued authority created only after an authoritative subject lookup."""

    tenant_id: UUID
    principal_id: UUID
    correlation_id: UUID
    subject_type: str
    expires_at: datetime | None
    _seal: object

    @classmethod
    def _issue(
        cls,
        *,
        tenant_id: UUID,
        principal_id: UUID,
        correlation_id: UUID,
        subject_type: str,
        expires_at: datetime | None = None,
    ) -> VerifiedPrincipal:
        principal = object.__new__(cls)
        object.__setattr__(principal, "tenant_id", tenant_id)
        object.__setattr__(principal, "principal_id", principal_id)
        object.__setattr__(principal, "correlation_id", correlation_id)
        object.__setattr__(principal, "subject_type", subject_type)
        object.__setattr__(principal, "expires_at", expires_at)
        object.__setattr__(principal, "_seal", _VERIFICATION_SEAL)
        return principal


def _resolve_enabled_principal(
    session: SessionLike,
    *,
    tenant_id: UUID,
    principal_id: UUID,
) -> Mapping[str, object]:
    # Every principal check (including history/list reads) needs a fresh command snapshot.
    isolation = (
        session.execute(
            sa.text("SELECT current_setting('transaction_isolation') AS isolation")
        )
        .mappings()
        .one_or_none()
    )
    if isolation is None or isolation["isolation"] != "read committed":
        raise TransactionIsolationError(
            "control-plane current principal verification requires READ COMMITTED"
        )
    row = (
        session.execute(
            sa.text(
                "SELECT tenant_id, principal_id, subject_type "
                "FROM public.verify_control_plane_principal(:tenant_id, :principal_id)"
            ),
            {"tenant_id": tenant_id, "principal_id": principal_id},
        )
        .mappings()
        .one_or_none()
    )
    if row is None:
        raise PrincipalVerificationError(
            "platform subject is not enabled and allowed in the tenant"
        )
    resolved_tenant = UUID(str(row["tenant_id"]))
    resolved_principal = UUID(str(row["principal_id"]))
    subject_type = str(row["subject_type"])
    if (
        resolved_tenant != tenant_id
        or resolved_principal != principal_id
        or subject_type not in {"human", "system"}
    ):
        raise PrincipalVerificationError(
            "principal verifier returned an invalid subject binding"
        )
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
            raise TypeError(
                "assertion_validator must validate the server authentication assertion"
            )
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
            expires_at=context.expires_at,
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
    audit_event_id: UUID | None
    outbox_event_id: UUID | None
    resource_type: str
    payload_json: str

    @property
    def payload(self) -> ControlPlanePayload:
        """Parse public stored payloads; trusted Runtime variants require their owner type."""
        return PAYLOAD_MODELS[self.resource_type].model_validate_json(self.payload_json)


@dataclass(frozen=True)
class ResourcePage:
    items: tuple[VersionedResource, ...]
    next_cursor: str | None


@dataclass(frozen=True)
class ImpactReport:
    resource: ResourceRef
    digest: str
    blockers: tuple[str, ...] = ()
    dependency_digest: str = ""


def _resource_mapping(resource: ResourceRef) -> ResourceMapping:
    if not isinstance(resource, ResourceRef):
        raise TypeError("resource must be a typed ResourceRef")
    try:
        return RESOURCE_MAPPINGS[resource.resource_type]
    except KeyError as error:
        raise ValueError("unsupported control-plane resource type") from error


_PERSISTENCE_OWNER_SEAL = object()


class ControlPlaneRepository:
    """Use a caller-owned SQLAlchemy transaction; this class never creates schema."""

    _ownership: object
    _authorization_deadline: datetime

    def __init__(self, session: SessionLike, *, policy: CurrentPolicyAuthority) -> None:
        from mate_control_plane.services.policy_sources import CurrentPolicyAuthority
        if type(policy) is not CurrentPolicyAuthority:
            raise TypeError("repository requires trusted current policy composition")
        self._session = session
        self._policy = policy

    @classmethod
    def _for_persistence_owner(cls, session: SessionLike) -> ControlPlaneRepository:
        """Private storage-owner composition, not exported by API dependencies.

        Existing migration/Runtime storage consumers have their independent authority
        boundaries. This factory does not issue public authorization or accept a flag.
        """
        result = object.__new__(cls)
        result._session = session
        result._ownership = _PERSISTENCE_OWNER_SEAL
        return result

    def _authorize(
        self, actor: VerifiedPrincipal, resource: ResourceRef, action: str,
        *, collection: bool = False, selected_row: Mapping[str, object] | None = None,
    ) -> None:
        if getattr(self, "_ownership", None) is _PERSISTENCE_OWNER_SEAL:
            return  # Only the explicit private storage-owner factory constructs this shape.
        from mate_control_plane.services.policy_sources import _PolicySourceLoader
        from mate_control_plane.services.security import ControlPlaneError

        if actor.expires_at is None or actor.expires_at <= datetime.now(UTC):
            raise ControlPlaneError(403, "POLICY_DENIED")
        self._lock_tenant(actor)
        self.set_transaction_context(actor)
        mapping = _resource_mapping(resource)
        row = selected_row
        if row is None:
            try:
                row = self._latest(mapping, resource.resource_id, actor)
            except NotFound:
                row = None
        reference = VersionedReference(
            resource_id=resource.resource_id, version=int(str(row["version"])) if row else 1,
            digest=str(row["digest"]) if row else _digest(resource.model_dump(mode="json")),
        )
        owner_value = None if row is None else row.get("subject_id", row.get("owner_subject_id"))
        owner = UUID(str(owner_value)) if owner_value is not None else None
        loader = _PolicySourceLoader(self._session, self._policy)
        source = loader.acquire(actor, reference, resource.resource_type, action,
                                owner_subject_id=owner, collection=collection)
        result = self._policy.evaluator.evaluate(source)
        loader.validate_evaluation(source, result)
        # Reacquisition catches own-transaction changes as well as malformed adapter bindings.
        refreshed = loader.acquire(actor, reference, resource.resource_type, action,
                                   owner_subject_id=owner, collection=collection)
        if refreshed != source:
            raise ControlPlaneError(403, "POLICY_DENIED")
        self.set_transaction_context(actor)
        self._authorization_deadline = source.expires_at

    def _check_authorization_lifetime(self) -> None:
        if getattr(self, "_ownership", None) is _PERSISTENCE_OWNER_SEAL:
            return
        from mate_control_plane.services.security import ControlPlaneError
        if self._authorization_deadline <= datetime.now(UTC):
            raise ControlPlaneError(403, "POLICY_DENIED")

    @staticmethod
    def _verified(actor: object) -> VerifiedPrincipal:
        if (
            not isinstance(actor, VerifiedPrincipal)
            or actor._seal is not _VERIFICATION_SEAL
        ):
            raise TypeError(
                "repository operations require a server-issued VerifiedPrincipal"
            )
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
        self._session.execute(
            sa.text(f"SET LOCAL app.principal_id = '{current_principal}'")
        )
        self._session.execute(
            sa.text(f"SET LOCAL app.correlation_id = '{verified.correlation_id}'")
        )

    @staticmethod
    def _versioned(row: Mapping[str, object], resource_type: str) -> VersionedResource:
        return VersionedResource(
            id=UUID(str(row["id"])),
            tenant_id=UUID(str(row["tenant_id"])),
            resource_id=UUID(str(row["resource_id"])),
            version=int(str(row["version"])),
            status=str(row["status"]),
            digest=str(row["digest"]),
            natural_key=str(row["natural_key"]),
            audit_event_id=UUID(str(row["audit_event_id"]))
            if row["audit_event_id"]
            else None,
            outbox_event_id=UUID(str(row["outbox_event_id"]))
            if row["outbox_event_id"]
            else None,
            resource_type=resource_type,
            payload_json=json.dumps(
                row["payload"], sort_keys=True, separators=(",", ":")
            ),
        )

    def _lock(self, key: str) -> None:
        self._session.execute(
            sa.text("SELECT pg_advisory_xact_lock(hashtextextended(:lock_key, 0))"),
            {"lock_key": key},
        )

    def _lock_tenant(self, actor: VerifiedPrincipal) -> None:
        # Identical to 0002 append_control_plane_change BEFORE INSERT.
        # CP writes only; foundation subject/provider graph locking belongs to 3B.3.
        self._lock(f"control-plane:tenant:{actor.tenant_id}")

    def _begin_idempotent_write(
        self,
        actor: VerifiedPrincipal,
        operation: str,
        idempotency_key: str,
        resource: ResourceRef,
        request_digest: str,
    ) -> VersionedResource | None:
        # A tenant fence also serializes natural-key ownership and reverse-reference phantoms.
        self._lock_tenant(actor)
        self._authorize(actor, resource, {"create_draft": "create", "revise": "update"}.get(operation, operation),
                        collection=operation == "create_draft")
        self._lock(
            f"control-plane:operation:{actor.tenant_id}:{operation}:{idempotency_key}"
        )
        self._lock(
            f"control-plane:resource:{actor.tenant_id}:{resource.resource_type}:{resource.resource_id}"
        )
        # Current identity is checked again after waiting on locks, including for exact retry.
        self.set_transaction_context(actor)
        candidates = " UNION ALL ".join(
            f"SELECT '{table}' AS resource_type, id, tenant_id, resource_id, version, status, "
            "digest, natural_key, audit_event_id, outbox_event_id, payload, request_digest, created_by "
            f"FROM {table} WHERE tenant_id = :tenant_id "
            "AND idempotency_operation = :operation AND idempotency_key = :key"
            for table in sorted(ALL_RESOURCE_TYPES)
        )
        row = (
            self._session.execute(
                sa.text(f"SELECT * FROM ({candidates}) AS retries LIMIT 1"),
                {
                    "tenant_id": actor.tenant_id,
                    "operation": operation,
                    "key": idempotency_key,
                },
            )
            .mappings()
            .one_or_none()
        )
        if row is None:
            return None
        if (
            row["request_digest"] != request_digest
            or str(row["created_by"]) != str(actor.principal_id)
            or row["resource_type"] != resource.resource_type
            or str(row["resource_id"]) != str(resource.resource_id)
        ):
            raise IdempotencyConflict(
                "idempotency identity is already bound to another request"
            )
        result = self._versioned(row, resource.resource_type)
        self._check_authorization_lifetime()
        return result

    @staticmethod
    def _request_digest(
        actor: VerifiedPrincipal, operation: str, values: Mapping[str, object]
    ) -> str:
        return _digest(
            {
                "tenant_id": actor.tenant_id,
                "principal_id": actor.principal_id,
                "operation": operation,
                "request": values,
            }
        )

    def _latest(
        self,
        mapping: ResourceMapping,
        resource_id: UUID,
        actor: VerifiedPrincipal,
    ) -> Mapping[str, object]:
        row = (
            self._session.execute(
                sa.text(
                    f"SELECT * FROM {mapping.table} WHERE tenant_id = :tenant_id "
                    "AND resource_id = :resource_id ORDER BY version DESC LIMIT 1"
                ),
                {"tenant_id": actor.tenant_id, "resource_id": resource_id},
            )
            .mappings()
            .one_or_none()
        )
        if row is None:
            raise NotFound("resource is not visible to the current tenant")
        return row

    def _current(
        self,
        mapping: ResourceMapping,
        resource_id: UUID,
        expected_version: int,
        actor: VerifiedPrincipal,
    ) -> Mapping[str, object]:
        row = self._latest(mapping, resource_id, actor)
        if row["version"] != expected_version:
            raise VersionMismatch(
                "expected_version does not match the latest visible version"
            )
        return row

    def get(
        self,
        resource: ResourceRef,
        actor: object,
        *,
        version: int | None = None,
        effective: bool = False,
    ) -> VersionedResource:
        mapping = _resource_mapping(resource)
        if not isinstance(effective, bool) or (
            version is not None
            and (type(version) is not int or version < 1 or effective)
        ):
            raise ValueError(
                "version must be positive and cannot be combined with effective"
            )
        verified = self._verified(actor)
        self.set_transaction_context(verified)
        # Read selection and policy must bind the same immutable row. In particular,
        # a newer DRAFT is not the target of an effective-publication/history read.
        self._lock_tenant(verified)
        self.set_transaction_context(verified)
        predicate = " AND version = :version" if version is not None else ""
        if effective:
            predicate = " AND status <> 'DRAFT'"
        row = (
            self._session.execute(
                sa.text(
                    f"SELECT * FROM {mapping.table} WHERE tenant_id = :tenant_id "
                    f"AND resource_id = :resource_id{predicate} ORDER BY version DESC LIMIT 1"
                ),
                {
                    "tenant_id": verified.tenant_id,
                    "resource_id": resource.resource_id,
                    "version": version,
                },
            )
            .mappings()
            .one_or_none()
        )
        if row is None or (effective and row["status"] != "PUBLISHED"):
            raise NotFound("resource is not visible to the current tenant")
        self._authorize(verified, resource, "read", selected_row=row)
        self._check_authorization_lifetime()
        return self._versioned(row, resource.resource_type)

    def list_resources(
        self,
        resource_type: str,
        actor: object,
        *,
        cursor: str | None = None,
        limit: int = 50,
        status: str | None = None,
    ) -> ResourcePage:
        if resource_type not in ALL_RESOURCE_TYPES:
            raise ValueError("unsupported control-plane resource type")
        if type(limit) is not int or not 1 <= limit <= 100:
            raise ValueError("limit must be between 1 and 100")
        if status is not None and status not in {
            "DRAFT",
            "PUBLISHED",
            "RETIRED",
            "REVOKED",
            "ARCHIVED",
        }:
            raise ValueError("unsupported lifecycle status")
        verified = self._verified(actor)
        self.set_transaction_context(verified)
        self._authorize(verified, ResourceRef(resource_type=resource_type,
            resource_id=uuid5(verified.tenant_id, "control-plane:collection:" + resource_type)),
            "list", collection=True)
        binding = {
            "tenant": str(verified.tenant_id),
            "type": resource_type,
            "status": status,
            "limit": limit,
            "v": 1,
        }
        after = None
        if cursor is not None:
            try:
                if not isinstance(cursor, str) or len(cursor) > 2048:
                    raise ValueError("invalid cursor")
                decoded = json.loads(
                    base64.b64decode(cursor, altchars=b"-_", validate=True)
                )
                if not isinstance(decoded, dict) or set(decoded) != {*binding, "after"}:
                    raise ValueError("invalid cursor")
                after_value = decoded.pop("after")
                if not isinstance(after_value, str):
                    raise TypeError("cursor after must be a UUID string")
                after = UUID(after_value)
                if decoded != binding:
                    raise ValueError("cursor query binding mismatch")
            except (ValueError, TypeError, binascii.Error, UnicodeDecodeError) as error:
                raise ValueError("invalid or mismatched cursor") from error
        # Cursor is data only. Every query reapplies tenant/RLS and fixed sort/filter SQL.
        rows = (
            self._session.execute(
                sa.text(
                    f"SELECT * FROM (SELECT DISTINCT ON (resource_id) * FROM {resource_type} "
                    "WHERE tenant_id = :tenant_id ORDER BY resource_id, version DESC) AS latest "
                    "WHERE (CAST(:after AS uuid) IS NULL OR resource_id > CAST(:after AS uuid)) "
                    "AND (CAST(:status AS text) IS NULL OR status = :status) "
                    "ORDER BY resource_id LIMIT :page_size"
                ),
                {
                    "tenant_id": verified.tenant_id,
                    "after": after,
                    "status": status,
                    "page_size": limit + 1,
                },
            )
            .mappings()
            .all()
        )
        items = tuple(self._versioned(row, resource_type) for row in rows[:limit])
        next_cursor = None
        if len(rows) > limit:
            next_cursor = base64.urlsafe_b64encode(
                json.dumps(
                    {**binding, "after": str(items[-1].resource_id)}, sort_keys=True
                ).encode()
            ).decode()
        self._check_authorization_lifetime()
        return ResourcePage(items=items, next_cursor=next_cursor)

    def create_draft(self, resource: DraftResource, actor: object) -> VersionedResource:
        verified = self._verified(actor)
        mapping = _resource_mapping(resource.resource)
        self.set_transaction_context(verified)
        values = {
            "resource": resource.resource.model_dump(mode="json"),
            "natural_values": dict(resource.natural_values),
            "payload": _payload_values(resource.payload),
        }
        request_digest = self._request_digest(verified, "create_draft", values)
        replay = self._begin_idempotent_write(
            verified,
            "create_draft",
            resource.idempotency_key,
            resource.resource,
            request_digest,
        )
        if replay is not None:
            return replay
        natural_columns = [name for name, _ in mapping.natural_columns]
        natural_key = ":".join(
            str(resource.natural_values[name]) for name in natural_columns
        )
        natural_predicate = " AND ".join(
            f"{name} = :{name}" for name in natural_columns
        )
        existing = (
            self._session.execute(
                sa.text(
                    f"SELECT id FROM {mapping.table} WHERE tenant_id = :tenant_id "
                    f"AND (resource_id = :resource_id OR ({natural_predicate})) LIMIT 1"
                ),
                {
                    "tenant_id": verified.tenant_id,
                    "resource_id": resource.resource.resource_id,
                    **resource.natural_values,
                },
            )
            .mappings()
            .one_or_none()
        )
        if existing:
            raise ResourceConflict("resource identity or natural key is already in use")
        columns = ", ".join(natural_columns)
        placeholders = ", ".join(f":{name}" for name in natural_columns)
        digest = _digest(
            {
                "resource_type": resource.resource.resource_type,
                "resource_id": resource.resource.resource_id,
                "natural_values": resource.natural_values,
                "payload": _payload_values(resource.payload),
            }
        )
        self._check_authorization_lifetime()
        row = (
            self._session.execute(
                sa.text(
                    f"INSERT INTO {mapping.table} "
                    "(id, tenant_id, resource_id, version, status, created_by, updated_by, digest, "
                    "natural_key, payload, idempotency_operation, idempotency_key, request_digest, "
                    f"{columns}) VALUES (:id, :tenant_id, :resource_id, 1, 'DRAFT', "
                    ":principal_id, :principal_id, :digest, :natural_key, CAST(:payload AS jsonb), "
                    f":idempotency_operation, :idempotency_key, :request_digest, {placeholders}) RETURNING *"
                ),
                {
                    "id": uuid4(),
                    "tenant_id": verified.tenant_id,
                    "resource_id": resource.resource.resource_id,
                    "principal_id": verified.principal_id,
                    "digest": digest,
                    "natural_key": natural_key,
                    "payload": _json_payload(resource.payload),
                    "idempotency_operation": "create_draft",
                    "idempotency_key": resource.idempotency_key,
                    "request_digest": request_digest,
                    **resource.natural_values,
                },
            )
            .mappings()
            .one_or_none()
        )
        if row is None:
            raise NotFound("resource draft was not written in the current tenant")
        return self._versioned(row, mapping.table)

    @staticmethod
    def _references(
        resource_type: str, payload: object
    ) -> tuple[VersionedReference, ...]:
        # Inspect only schema-declared typed reference fields, never arbitrary JSON values.
        if not isinstance(payload, dict):
            raise DependencyConflict("stored payload is malformed")
        found: list[VersionedReference] = []

        def visit(value: object) -> None:
            if isinstance(value, VersionedReference):
                found.append(value)
            elif isinstance(value, BaseModel):
                for field in type(value).model_fields:
                    visit(getattr(value, field))
            elif isinstance(value, tuple):
                for nested in value:
                    visit(nested)

        model = PAYLOAD_MODELS[resource_type]
        for name, field in model.model_fields.items():
            if name.endswith(("_ref", "_refs")) and payload.get(name) is not None:
                visit(
                    TypeAdapter(field.annotation).validate_json(
                        json.dumps(payload[name])
                    )
                )
        return tuple(found)

    def _impact(
        self, resource: ResourceRef, actor: VerifiedPrincipal, row: Mapping[str, object]
    ) -> ImpactReport:
        # A single RLS-bound statement snapshots historical pins plus latest/effective dependents.
        candidates = " UNION ALL ".join(
            f"SELECT '{table}' AS resource_type, resource_id, version, status, digest, payload "
            f"FROM {table} WHERE tenant_id = :tenant_id"
            for table in sorted(ALL_RESOURCE_TYPES)
        )
        rows = (
            self._session.execute(sa.text(candidates), {"tenant_id": actor.tenant_id})
            .mappings()
            .all()
        )
        versions: dict[tuple[str, str], list[Mapping[str, object]]] = {}
        for candidate in rows:
            versions.setdefault(
                (str(candidate["resource_type"]), str(candidate["resource_id"])), []
            ).append(candidate)
        for history in versions.values():
            history.sort(key=lambda item: int(str(item["version"])), reverse=True)

        def fact(item: Mapping[str, object]) -> dict[str, object]:
            return {
                key: item[key]
                for key in (
                    "resource_type",
                    "resource_id",
                    "version",
                    "status",
                    "digest",
                )
            }

        forward: list[dict[str, object]] = []
        for pin in self._references(resource.resource_type, row["payload"]):
            histories = [
                history
                for (kind, rid), history in versions.items()
                if rid == str(pin.resource_id)
            ]
            if len(histories) != 1:
                raise DependencyConflict(
                    "dependency is missing or ambiguous in the current tenant"
                )
            history = histories[0]
            pinned = next(
                (
                    item
                    for item in history
                    if item["version"] == pin.version and item["digest"] == pin.digest
                ),
                None,
            )
            if pinned is None:
                raise DependencyConflict("immutable dependency pin is not visible")
            effective = next(
                (item for item in history if item["status"] != "DRAFT"), None
            )
            forward.append(
                {
                    "pin": fact(pinned),
                    "latest": fact(history[0]),
                    "effective": fact(effective) if effective else None,
                }
            )
        reverse: list[dict[str, object]] = []
        for history in versions.values():
            latest = history[0]
            effective = next(
                (item for item in history if item["status"] != "DRAFT"), None
            )
            # A current draft removing an edge does not hide an effective published dependent.
            considered = [latest]
            if (
                effective is not None
                and effective["status"] == "PUBLISHED"
                and effective is not latest
            ):
                considered.append(effective)
            for dependent in considered:
                if any(
                    pin.resource_id == resource.resource_id
                    for pin in self._references(
                        str(dependent["resource_type"]), dependent["payload"]
                    )
                ):
                    reverse.append(fact(dependent))
        key = lambda item: json.dumps(_canonical_value(item), sort_keys=True)
        dependencies = {
            "forward": sorted(forward, key=key),
            "reverse": sorted(reverse, key=key),
        }
        dependency_digest = _digest(dependencies)
        report_digest = _digest(
            {
                "resource_type": resource.resource_type,
                "resource_id": resource.resource_id,
                "version": row["version"],
                "status": row["status"],
                "digest": row["digest"],
                "dependency_digest": dependency_digest,
            }
        )
        return ImpactReport(
            resource=resource, digest=report_digest, dependency_digest=dependency_digest
        )

    def impact(self, resource: ResourceRef, actor: object) -> ImpactReport:
        verified = self._verified(actor)
        mapping = _resource_mapping(resource)
        self.set_transaction_context(verified)
        self._lock_tenant(verified)
        self.set_transaction_context(verified)
        self._authorize(verified, resource, "read")
        report = self._impact(
            resource, verified, self._latest(mapping, resource.resource_id, verified)
        )
        self._check_authorization_lifetime()
        return report

    def _append(
        self,
        resource: ResourceRef,
        expected_version: int,
        actor: VerifiedPrincipal,
        *,
        operation: str,
        status: str,
        key: str,
        request_digest: str,
        payload: ControlPlanePayload | None = None,
    ) -> VersionedResource:
        mapping = _resource_mapping(resource)
        columns = ", ".join(name for name, _ in mapping.natural_columns)
        payload_sql = "payload" if payload is None else "CAST(:payload AS jsonb)"
        digest_sql = "digest" if payload is None else ":digest"
        self._check_authorization_lifetime()
        row = (
            self._session.execute(
                sa.text(
                    f"INSERT INTO {mapping.table} "
                    "(id, tenant_id, resource_id, version, status, created_by, updated_by, digest, "
                    "natural_key, previous_version_id, payload, idempotency_operation, idempotency_key, "
                    f"request_digest, {columns}) SELECT :id, tenant_id, resource_id, version + 1, "
                    f":status, :principal_id, :principal_id, {digest_sql}, natural_key, id, {payload_sql}, "
                    f":idempotency_operation, :idempotency_key, :request_digest, {columns} "
                    f"FROM {mapping.table} WHERE tenant_id = :tenant_id AND resource_id = :resource_id "
                    "AND version = :expected_version RETURNING *"
                ),
                {
                    "id": uuid4(),
                    "tenant_id": actor.tenant_id,
                    "principal_id": actor.principal_id,
                    "resource_id": resource.resource_id,
                    "expected_version": expected_version,
                    "status": status,
                    "idempotency_operation": operation,
                    "idempotency_key": key,
                    "request_digest": request_digest,
                    "payload": _json_payload(payload) if payload else None,
                    "digest": _digest(
                        {
                            "resource_type": resource.resource_type,
                            "resource_id": resource.resource_id,
                            "payload": _payload_values(payload),
                        }
                    )
                    if payload
                    else None,
                },
            )
            .mappings()
            .one_or_none()
        )
        if row is None:
            raise NotFound("resource is not visible to the current tenant")
        return self._versioned(row, resource.resource_type)

    def _transition(
        self, command: LifecycleCommand, actor: object, action: str
    ) -> VersionedResource:
        if command.action != action:
            raise ValueError(f"{action} requires a {action} action")
        mapping = _resource_mapping(command.resource)
        verified = self._verified(actor)
        self.set_transaction_context(verified)
        digest = self._request_digest(verified, action, command.model_dump(mode="json"))
        replay = self._begin_idempotent_write(
            verified, action, command.idempotency_key, command.resource, digest
        )
        if replay is not None:
            return replay
        current = self._current(
            mapping, command.resource.resource_id, command.expected_version, verified
        )
        allowed = {
            "publish": ("DRAFT",),
            "retire": ("DRAFT", "PUBLISHED"),
            "revoke": ("DRAFT", "PUBLISHED"),
            "archive": ("DRAFT", "PUBLISHED", "RETIRED", "REVOKED"),
        }[action]
        if current["status"] not in allowed:
            raise LifecycleConflict(
                resource=command.resource,
                source_status=str(current["status"]),
                required_status=" or ".join(allowed),
                action=action,
            )
        report = self._impact(command.resource, verified, current)
        if command.impact_digest is None or not hmac.compare_digest(
            command.impact_digest, report.digest
        ):
            raise ImpactReportChanged("lifecycle confirmation is stale")
        if action == "publish" and getattr(self, "_ownership", None) is not _PERSISTENCE_OWNER_SEAL:
            from mate_control_plane.domain.governance import PublicationGovernance

            payload = self._versioned(current, command.resource.resource_type).payload
            deadline = self._authorization_deadline
            governance = PublicationGovernance(
                self._session, verified.tenant_id, command.resource.resource_type, command.resource.resource_id,
            )
            questions = governance.grant_questions(payload)
            review_deadline = governance.review_campaign_deadline(payload)
            if review_deadline is not None:
                deadline = min(deadline, review_deadline)
            for reference, row in questions:
                resource = ResourceRef(resource_type="permission_definitions", resource_id=reference.resource_id)
                self._authorize(verified, resource, "delegate", selected_row=row)
                deadline = min(deadline, self._authorization_deadline)
            self._authorization_deadline = deadline
        return self._append(
            command.resource,
            command.expected_version,
            verified,
            operation=action,
            status={
                "publish": "PUBLISHED",
                "retire": "RETIRED",
                "revoke": "REVOKED",
                "archive": "ARCHIVED",
            }[action],
            key=command.idempotency_key,
            request_digest=digest,
        )

    def publish(self, command: LifecycleCommand, actor: object) -> VersionedResource:
        return self._transition(command, actor, "publish")

    def retire(self, command: LifecycleCommand, actor: object) -> VersionedResource:
        return self._transition(command, actor, "retire")

    def revoke(self, command: LifecycleCommand, actor: object) -> VersionedResource:
        return self._transition(command, actor, "revoke")

    def archive(self, command: LifecycleCommand, actor: object) -> VersionedResource:
        return self._transition(command, actor, "archive")

    def revise(self, command: RevisionCommand, actor: object) -> VersionedResource:
        verified = self._verified(actor)
        mapping = _resource_mapping(command.resource)
        self.set_transaction_context(verified)
        digest = self._request_digest(
            verified,
            "revise",
            {
                "resource": command.resource.model_dump(mode="json"),
                "expected_version": command.expected_version,
                "payload": _payload_values(command.payload),
            },
        )
        replay = self._begin_idempotent_write(
            verified, "revise", command.idempotency_key, command.resource, digest
        )
        if replay is not None:
            return replay
        current = self._current(
            mapping, command.resource.resource_id, command.expected_version, verified
        )
        if current["status"] not in {"DRAFT", "PUBLISHED"}:
            raise LifecycleConflict(
                resource=command.resource,
                source_status=str(current["status"]),
                required_status="DRAFT or PUBLISHED",
                action="revise",
            )
        return self._append(
            command.resource,
            command.expected_version,
            verified,
            operation="revise",
            status="DRAFT",
            key=command.idempotency_key,
            request_digest=digest,
            payload=command.payload,
        )
