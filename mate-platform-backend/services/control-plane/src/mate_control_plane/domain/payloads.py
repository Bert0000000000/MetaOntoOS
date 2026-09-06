"""Typed Control Plane proposals; effective authority is derived by the repository."""

from __future__ import annotations

from typing import Annotated, Literal, Self
from urllib.parse import urlsplit
from uuid import UUID

from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError
from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    JsonValue,
    model_validator,
)

Digest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
Text = Annotated[str, Field(min_length=1, max_length=4096)]


class ControlPlanePayload(BaseModel):
    """Immutable versioned base for table-specific, allow-listed JSON payloads."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    schema_version: Literal["1.0"] = "1.0"

    @model_validator(mode="after")
    def unique_references(self) -> Self:
        for name in type(self).model_fields:
            value = getattr(self, name)
            if name.endswith("_refs") and isinstance(value, tuple):
                ids = [item.resource_id for item in value]
                if len(ids) != len(set(ids)):
                    raise ValueError("duplicate immutable resource reference")
        return self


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
    language: Text | None = None
    timezone: Text | None = None
    verbosity: Literal["concise", "normal", "detailed"] | None = None
    tone: Literal["formal", "neutral", "friendly"] | None = None
    output_format: Literal["markdown", "html", "plain", "pdf", "docx"] | None = None
    reduced_motion: bool | None = None
    high_contrast: bool | None = None


class PreferenceCandidatePayload(ControlPlanePayload):
    candidate_value: str | None = None
    rationale: str | None = None
    preference: UserPreferencePayload | None = None
    confidence: Annotated[float, Field(ge=0, le=1)] | None = None
    source_digest: Digest | None = None
    disposition: Literal["pending", "confirmed", "rejected"] = "pending"


class UserConsentPayload(ControlPlanePayload):
    note: str | None = None
    purposes: tuple[Text, ...] = ()
    data_categories: tuple[Text, ...] = ()
    expires_at: AwareDatetime | None = None


class ProjectionRevocationPayload(ControlPlanePayload):
    reason: str | None = None
    host_instance_id: Text | None = None


class ViewFilter(ControlPlanePayload):
    field: Literal["status", "kind", "title", "updated_at"]
    operator: Literal["eq", "contains", "before", "after"]
    value: Text


class ViewSort(ControlPlanePayload):
    field: Literal["status", "kind", "title", "updated_at"]
    direction: Literal["asc", "desc"] = "asc"


class SavedViewPayload(ControlPlanePayload):
    title: str | None = None
    description: str | None = None
    target_refs: tuple[VersionedReference, ...] = ()
    filters: tuple[ViewFilter, ...] = ()
    sort: tuple[ViewSort, ...] = ()


class MyWorkViewStatePayload(ControlPlanePayload):
    label: str | None = None
    filters: tuple[ViewFilter, ...] = ()
    sort: tuple[ViewSort, ...] = ()
    read_refs: tuple[VersionedReference, ...] = ()
    clear_cache: bool = False


class IdentityLinkPayload(ControlPlanePayload):
    label: str | None = None
    link_intent: Literal["link", "unlink", "refresh"] | None = None


class OrganizationUnitPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    parent_ref: VersionedReference | None = None
    manager_subject_id: UUID | None = None
    member_subject_ids: tuple[UUID, ...] = ()


class PositionGroupPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    member_subject_ids: tuple[UUID, ...] = ()
    parent_refs: tuple[VersionedReference, ...] = ()


class DynamicRolePayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    permission_refs: tuple[VersionedReference, ...] = ()
    inherited_role_refs: tuple[VersionedReference, ...] = ()
    package_refs: tuple[VersionedReference, ...] = ()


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
    target_resource_type: Text | None = None
    action: Text | None = None
    scope_kind: Literal["self", "resource", "tenant"] | None = None
    target_refs: tuple[VersionedReference, ...] = ()
    risk: Literal["R0", "R1", "R2", "R3", "R4"] | None = None


class PermissionPackagePayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    permission_refs: tuple[VersionedReference, ...] = ()


class RelationshipTuplePayload(ControlPlanePayload):
    description: str | None = None
    subject_id: UUID | None = None
    relation: Literal["owner", "member", "approver", "assigned"] | None = None
    object_ref: VersionedReference | None = None
    expires_at: AwareDatetime | None = None


class PolicyVersionPayload(ControlPlanePayload):
    display_name: str | None = None
    document_digest: Digest | None = None
    entrypoint: Annotated[str, Field(pattern=r"^[a-zA-Z0-9_]+(?:/[a-zA-Z0-9_]+)*$")] | None = None
    input_schema_ref: VersionedReference | None = None
    test_evidence_refs: tuple[VersionedReference, ...] = ()
    predecessor_ref: VersionedReference | None = None


PolicyContractUuid = Annotated[
    str, Field(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
]
PolicyContractVersion = Annotated[int, Field(ge=1, le=9007199254740991)]
PolicyContractText = Annotated[str, Field(min_length=1)]


class PolicyContractReference1(BaseModel):
    """Wire reference with the policy-content schema's exact scalar bounds."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    resource_id: PolicyContractUuid
    version: PolicyContractVersion
    digest: Digest


class PolicyArtifactSelector1(BaseModel):
    """Closed selector for one owner-bound policy content artifact."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    tenant_id: PolicyContractUuid
    artifact_digest: Digest
    artifact_schema_version: PolicyContractText
    content_kind: Literal[
        "POLICY_DOCUMENT",
        "POLICY_INPUT_SCHEMA",
        "POLICY_BUNDLE",
        "POLICY_TEST_SET",
        "POLICY_SIMULATION_INPUTS",
        "POLICY_CASE_INPUT",
        "POLICY_CASE_EXPECTED",
        "POLICY_SIMULATION_RESULT",
        "POLICY_RUN_RESULT",
    ]
    content_bytes_digest: Digest
    content_schema_digest: Digest


class PolicyTestProfile1(BaseModel):
    """Exact test/simulation corpus selected for one policy candidate."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    candidate_document: PolicyArtifactSelector1
    input_schema: PolicyArtifactSelector1
    candidate_bundle: PolicyArtifactSelector1
    approved_test_set: PolicyArtifactSelector1
    simulation_inputs: PolicyArtifactSelector1
    selection_policy_ref: PolicyContractReference1
    evaluation_policy_ref: PolicyContractReference1
    runner_profile_digest: Digest
    predecessor_profile_digest: Digest | None
    digest: Digest

    @model_validator(mode="after")
    def same_tenant_selectors(self) -> Self:
        tenant_ids = {
            selector.tenant_id
            for selector in (
                self.candidate_document,
                self.input_schema,
                self.candidate_bundle,
                self.approved_test_set,
                self.simulation_inputs,
            )
        }
        if len(tenant_ids) != 1:
            raise ValueError("policy profile selectors must share one tenant")
        return self


class PolicyVersionPayload2(BaseModel):
    """Version-2 policy payload with a separate test profile."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    schema_version: Literal["2.0"]
    display_name: str | None
    document_digest: Digest
    entrypoint: Annotated[str, Field(pattern=r"^[a-zA-Z0-9_]+(?:/[a-zA-Z0-9_]+)*$")]
    input_schema_ref: PolicyContractReference1 | None
    test_evidence_refs: tuple[PolicyContractReference1, ...]
    predecessor_ref: PolicyContractReference1 | None
    test_profile: PolicyTestProfile1

    @model_validator(mode="after")
    def unique_evidence_refs(self) -> Self:
        identities = tuple(
            (item.resource_id, item.version, item.digest)
            for item in self.test_evidence_refs
        )
        if len(identities) != len(set(identities)):
            raise ValueError("duplicate policy evidence reference")
        return self


class HumanAssignmentTarget(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    kind: Literal["human"]
    subject_id: UUID


class ServiceAssignmentTarget(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    kind: Literal["service_principal"]
    subject_id: UUID
    service_ref: VersionedReference


class GroupAssignmentTarget(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    kind: Literal["group", "position"]
    group_ref: VersionedReference


AssignmentTarget = Annotated[
    HumanAssignmentTarget | ServiceAssignmentTarget | GroupAssignmentTarget,
    Field(discriminator="kind"),
]


class RoleAssignmentPayload(ControlPlanePayload):
    note: str | None = None
    # Legacy proposals remain parseable; current source publication requires a typed target.
    assignee_subject_id: UUID | None = None
    assignee_target: AssignmentTarget | None = None
    role_refs: tuple[VersionedReference, ...] = ()
    permission_refs: tuple[VersionedReference, ...] = ()
    delegable_permission_refs: tuple[VersionedReference, ...] = ()
    expires_at: AwareDatetime | None = None

    @model_validator(mode="after")
    def unambiguous_target(self) -> Self:
        if self.assignee_subject_id is not None and self.assignee_target is not None:
            raise ValueError("legacy and typed assignment targets cannot be combined")
        return self


class SodRulePayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    incompatible_role_refs: tuple[VersionedReference, ...] = ()
    separate_publisher: bool = True
    exception_expires_at: AwareDatetime | None = None


class DelegationGrantPayload(ControlPlanePayload):
    note: str | None = None
    delegatee_subject_id: UUID | None = None
    permission_refs: tuple[VersionedReference, ...] = ()
    expires_at: AwareDatetime | None = None


class ServicePrincipalPayload(ControlPlanePayload):
    subject_id: UUID | None = None
    display_name: str | None = None
    description: str | None = None
    purpose: Text | None = None
    environment: Text | None = None
    permission_refs: tuple[VersionedReference, ...] = ()


class AccessReviewCampaignPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    reviewer_subject_ids: tuple[UUID, ...] = ()
    assignment_refs: tuple[VersionedReference, ...] = ()
    due_at: AwareDatetime | None = None
    nonresponse: Literal["escalate", "revoke"] = "escalate"


class TenantDomainPayload(ControlPlanePayload):
    display_name: str | None = None
    hostname: Annotated[str, Field(pattern=r"^[a-z0-9]+(?:[.-][a-z0-9]+)*$")] | None = None
    brand_name: Text | None = None


class ConfigSchemaPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    value_schema: dict[str, JsonValue] | None = None
    allowed_layers: tuple[Literal["platform", "tenant", "environment", "application", "user"], ...] = ("tenant",)
    sensitive: bool = False
    compatibility: Literal["backward", "migration_required"] = "backward"
    migration_ref: VersionedReference | None = None
    rollback_ref: VersionedReference | None = None

    @model_validator(mode="after")
    def validate_schema(self) -> Self:
        if self.value_schema is not None:
            def inspect(value: JsonValue) -> None:
                if isinstance(value, dict):
                    if any(key in value for key in ("$ref", "$dynamicRef", "$id")):
                        raise ValueError("configuration schemas must be self-contained")
                    for nested in value.values():
                        inspect(nested)
                elif isinstance(value, list):
                    for nested in value:
                        inspect(nested)
            inspect(self.value_schema)
            try:
                Draft202012Validator.check_schema(self.value_schema)
            except SchemaError:
                raise ValueError("invalid configuration JSON schema") from None
        return self


class TenantConfigPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    schema_ref: VersionedReference | None = None
    layer: Literal["platform", "tenant", "environment", "application", "user"] = "tenant"
    target_ref: VersionedReference | None = None
    value: JsonValue = None

    def validate_value(self, schema: ConfigSchemaPayload) -> JsonValue:
        if schema.sensitive:
            raise ValueError("sensitive values require the server secret-binding owner")
        if schema.value_schema is None or self.schema_ref is None:
            raise ValueError("a published typed schema reference is required")
        if self.layer not in schema.allowed_layers:
            raise ValueError("configuration layer is not allowed by schema")
        if not Draft202012Validator(schema.value_schema).is_valid(self.value):
            raise ValueError("configuration value does not match schema")
        return self.value


class ConfigReleasePayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    config_refs: tuple[VersionedReference, ...] = ()
    target_environment: Text | None = None
    prior_release_ref: VersionedReference | None = None
    observation_ref: VersionedReference | None = None


class FeatureFlagPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    flag_type: Literal["boolean", "enum", "experiment"] = "boolean"
    value: bool | str = False
    variants: tuple[Text, ...] = ()
    rollout_percent: Annotated[int, Field(ge=0, le=100)] = 0
    gate_ref: VersionedReference | None = None
    expires_at: AwareDatetime | None = None


class QuotaPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    metric: Text | None = None
    limit: Annotated[int, Field(ge=0)] | None = None
    period: Literal["hour", "day", "month", "run"] | None = None
    exceeded_action: Literal["deny", "queue", "degrade", "approval"] = "deny"


class DictionaryEntry(ControlPlanePayload):
    code: Text
    label: Text
    parent_code: Text | None = None
    retired: bool = False


class DictionaryPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    entries: tuple[DictionaryEntry, ...] = ()


class NotificationChannelPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    endpoint: Text | None = None
    event_types: tuple[Text, ...] = ()
    allowed_hosts: tuple[Text, ...] = ()
    signature_required: Literal[True] = True
    replay_window_seconds: Annotated[int, Field(gt=0, le=300)] = 60
    max_attempts: Annotated[int, Field(gt=0, le=10)] = 3
    rate_per_minute: Annotated[int, Field(gt=0, le=10000)] = 60
    dead_letter_enabled: Literal[True] = True

    @model_validator(mode="after")
    def safe_endpoint(self) -> Self:
        if self.endpoint is not None:
            url = urlsplit(self.endpoint)
            if (url.scheme != "https" or not url.hostname or url.username or url.password
                    or url.query or url.fragment or url.hostname not in self.allowed_hosts):
                raise ValueError("notification endpoint must be credential-free HTTPS on an allowed host")
        return self


class NotificationTemplatePayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    channel: Literal["email", "sms", "im", "in_app"] | None = None
    locale: Text | None = None
    body: Text | None = None
    variables: tuple[Text, ...] = ()


class ThemeColor(ControlPlanePayload):
    name: Text
    value: Annotated[str, Field(pattern=r"^#[a-fA-F0-9]{6}$")]


class ThemeLocalePayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    locale: Text | None = None
    font_family: Text | None = None
    date_format: Text | None = None
    number_format: Text | None = None
    colors: tuple[ThemeColor, ...] = ()


class RetentionPolicyPayload(ControlPlanePayload):
    display_name: str | None = None
    description: str | None = None
    resource_types: tuple[Text, ...] = ()
    minimum_days: Annotated[int, Field(ge=0)] = 0
    legal_hold_refs: tuple[VersionedReference, ...] = ()
    allowed_regions: tuple[Text, ...] = ()
    cross_border_allowed: bool = False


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
