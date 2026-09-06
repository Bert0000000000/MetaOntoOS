"""Closed, immutable shapes for Control policy approval-owner facts.

This module intentionally owns only value validation.  It does not issue an
attestation, resolve authority, persist an artifact, or provide a SQL owner
function.  Those responsibilities remain with the later Runtime/Control
approval seam.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    AwareDatetime,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from mate_kernel.artifact.contracts import Digest, ImmutableContract

_MAX_SAFE_INTEGER = 9_007_199_254_740_991
type PolicyContractUuid = Annotated[
    str,
    Field(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"),
]
type PolicyContractVersion = Annotated[int, Field(ge=1, le=_MAX_SAFE_INTEGER)]
type Counter = Annotated[int, Field(ge=0, le=_MAX_SAFE_INTEGER)]
type NonEmptyText = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1)
]


class PolicyContractReference1(ImmutableContract):
    """The exact closed CP reference shape used by policy producer contracts."""

    model_config = ConfigDict(
        arbitrary_types_allowed=True,
        extra="forbid",
        frozen=True,
        strict=True,
    )

    resource_id: PolicyContractUuid
    version: PolicyContractVersion
    digest: Digest

    @model_validator(mode="after")
    def reject_zero_resource_id(self) -> Self:
        if UUID(self.resource_id).int == 0:
            raise ValueError("policy reference resource_id must not be zero")
        return self


class PolicyTestAttestationLink1(ImmutableContract):
    """Immutable Runtime/Artifact link to independently issued policy Evidence.

    The class is a strict closed value contract.  Its valid shape does not
    establish issuer identity, authorization, or persistence authority.
    """

    model_config = ConfigDict(
        arbitrary_types_allowed=True,
        extra="forbid",
        frozen=True,
        strict=True,
    )

    schema_version: Literal["1.0"]
    kind: Literal["POLICY_TEST_ATTESTATION_LINK"]
    digest: Digest
    link_id: PolicyContractUuid
    tenant_id: PolicyContractUuid
    purpose: Literal["POLICY_TEST"]
    policy_version_digest: Digest
    candidate_ref: PolicyContractReference1
    candidate_payload_digest: Digest
    profile_ref: PolicyContractReference1
    profile_digest: Digest
    selection_policy_ref: PolicyContractReference1
    evaluation_policy_ref: PolicyContractReference1
    evidence_digest: Digest
    source_digest: Digest
    attestation_source_digest: Digest
    candidate_document_digest: Digest
    input_schema_digest: Digest
    candidate_bundle_digest: Digest
    test_set_digest: Digest
    simulation_input_set_digest: Digest
    repository_impact_digest: Digest
    simulation_impact_digest: Digest
    issuer_id: NonEmptyText
    producer_id: NonEmptyText
    producer_implementation_digest: Digest
    authenticated_context_digest: Digest
    authenticated_human_id: PolicyContractUuid
    authenticated_employee_id: PolicyContractUuid
    actor_run_id: PolicyContractUuid
    actor_lease_id: PolicyContractUuid
    actor_lease_epoch: Counter
    actor_host_session_id: PolicyContractUuid
    authentication_expires_at: AwareDatetime
    policy_watermark: Counter
    relationship_watermark: Counter
    revocation_watermark: Counter
    issued_at: AwareDatetime
    expires_at: AwareDatetime
    idempotency_key: NonEmptyText
    command_digest: Digest

    @field_validator(
        "authentication_expires_at", "issued_at", "expires_at", mode="after"
    )
    @classmethod
    def normalize_utc(cls, value: AwareDatetime) -> AwareDatetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("attestation link timestamps must include a timezone")
        return value.astimezone(UTC)

    @field_validator(
        "link_id",
        "tenant_id",
        "authenticated_human_id",
        "authenticated_employee_id",
        "actor_run_id",
        "actor_lease_id",
        "actor_host_session_id",
    )
    @classmethod
    def reject_zero_id(cls, value: PolicyContractUuid) -> PolicyContractUuid:
        if UUID(value).int == 0:
            raise ValueError("attestation link identifiers must not be zero")
        return value

    @model_validator(mode="after")
    def validate_pins_and_deadlines(self) -> Self:
        if self.policy_version_digest != self.candidate_ref.digest:
            raise ValueError("policy_version_digest must equal candidate_ref.digest")
        if self.profile_ref != self.selection_policy_ref:
            raise ValueError("profile_ref must equal selection_policy_ref")
        now = datetime.now(UTC)
        if self.expires_at <= now:
            raise ValueError("expires_at must be in the future")
        if self.expires_at <= self.issued_at:
            raise ValueError("expires_at must be after issued_at")
        if self.expires_at > self.authentication_expires_at:
            raise ValueError("expires_at must not exceed authentication_expires_at")
        return self


__all__ = ["PolicyContractReference1", "PolicyTestAttestationLink1"]
