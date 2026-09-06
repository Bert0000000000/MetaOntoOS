"""Closed PolicyVersion2.0 and policy-test-profile wire contracts.

These models are data-shape validation only. They do not select authority,
issue Evidence, execute a provider, or persist an attestation.
"""

from __future__ import annotations

from typing import Annotated, Literal, Self
from uuid import UUID

from mate_control_plane.domain.payloads import VersionedReference
from pydantic import BaseModel, ConfigDict, Field, model_validator

Digest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
Entrypoint = Annotated[
    str, Field(pattern=r"^[a-zA-Z0-9_]+(?:/[a-zA-Z0-9_]+)*$")
]


class _Closed(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)


class PolicyArtifactSelector1(_Closed):
    """Closed selector for one owner-bound policy content artifact."""

    tenant_id: UUID
    artifact_digest: Digest
    artifact_schema_version: Literal["1.0"]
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


class PolicyTestProfile1(_Closed):
    """Exact test/simulation corpus selected for one policy candidate."""

    candidate_document: PolicyArtifactSelector1
    input_schema: PolicyArtifactSelector1
    candidate_bundle: PolicyArtifactSelector1
    approved_test_set: PolicyArtifactSelector1
    simulation_inputs: PolicyArtifactSelector1
    selection_policy_ref: VersionedReference
    evaluation_policy_ref: VersionedReference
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


class PolicyVersionPayload2(_Closed):
    """Version-2 policy payload with an explicit, separate test profile."""

    schema_version: Literal["2.0"]
    display_name: str | None
    document_digest: Digest
    entrypoint: Entrypoint
    input_schema_ref: VersionedReference | None
    test_evidence_refs: tuple[VersionedReference, ...]
    predecessor_ref: VersionedReference | None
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


__all__ = [
    "PolicyArtifactSelector1",
    "PolicyTestProfile1",
    "PolicyVersionPayload2",
]
