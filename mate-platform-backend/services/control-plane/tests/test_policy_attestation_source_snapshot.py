"""Closed PolicyAttestationSourceSnapshot1.0 domain shape."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from mate_control_plane.services.authorization import PolicyAttestationSourceSnapshot1
from pydantic import ValidationError

TENANT = "00000000-0000-0000-0000-000000000001"
OTHER_TENANT = "00000000-0000-0000-0000-000000000002"
CANDIDATE_ID = "10000000-0000-0000-0000-000000000001"
PROFILE_ID = "20000000-0000-0000-0000-000000000001"
EVALUATION_ID = "30000000-0000-0000-0000-000000000001"
DIGEST = "a" * 64
B_DIGEST = "b" * 64
C_DIGEST = "c" * 64


def reference(resource_id: str, digest: str = DIGEST) -> dict[str, object]:
    return {"resource_id": resource_id, "version": 1, "digest": digest}


def selector(kind: str, tenant_id: str = TENANT) -> dict[str, object]:
    return {
        "tenant_id": tenant_id,
        "artifact_digest": DIGEST,
        "artifact_schema_version": "1.0",
        "content_kind": kind,
        "content_bytes_digest": B_DIGEST,
        "content_schema_digest": C_DIGEST,
    }


def snapshot_payload() -> dict[str, object]:
    selection = reference(PROFILE_ID)
    return {
        "base_source_digest": DIGEST,
        "candidate_ref": reference(CANDIDATE_ID),
        "profile_ref": selection,
        "profile_digest": B_DIGEST,
        "selection_policy_ref": selection,
        "evaluation_policy_ref": reference(EVALUATION_ID, C_DIGEST),
        "candidate_document": selector("POLICY_DOCUMENT"),
        "input_schema": selector("POLICY_INPUT_SCHEMA"),
        "candidate_bundle": selector("POLICY_BUNDLE"),
        "approved_test_set": selector("POLICY_TEST_SET"),
        "simulation_inputs": selector("POLICY_SIMULATION_INPUTS"),
        "runner_profile_digest": C_DIGEST,
        "authenticated_context_digest": DIGEST,
        "expires_at": datetime.now(UTC) + timedelta(minutes=5),
        "digest": B_DIGEST,
    }


def test_snapshot_is_closed_frozen_and_preserves_all_pins() -> None:
    snapshot = PolicyAttestationSourceSnapshot1.model_validate(snapshot_payload())

    assert snapshot.candidate_ref.resource_id == CANDIDATE_ID
    assert snapshot.profile_ref == snapshot.selection_policy_ref
    assert snapshot.candidate_document.tenant_id == TENANT
    with pytest.raises(ValidationError):
        snapshot.digest = DIGEST


def test_snapshot_rejects_cross_tenant_selector() -> None:
    payload = snapshot_payload()
    payload["simulation_inputs"] = selector("POLICY_SIMULATION_INPUTS", OTHER_TENANT)

    with pytest.raises(ValidationError):
        PolicyAttestationSourceSnapshot1.model_validate(payload)


def test_snapshot_rejects_profile_selection_mismatch() -> None:
    payload = snapshot_payload()
    payload["selection_policy_ref"] = reference(PROFILE_ID, C_DIGEST)

    with pytest.raises(ValidationError):
        PolicyAttestationSourceSnapshot1.model_validate(payload)


@pytest.mark.parametrize(
    "field, value",
    [
        ("candidate_ref", None),
        ("profile_ref", None),
        ("evidence_digest", DIGEST),
        ("attestation_link_digest", DIGEST),
    ],
)
def test_snapshot_rejects_missing_refs_and_evidence_link_fields(
    field: str, value: object
) -> None:
    payload = snapshot_payload()
    if value is None:
        payload.pop(field)
    else:
        payload[field] = value

    with pytest.raises(ValidationError):
        PolicyAttestationSourceSnapshot1.model_validate(payload)


@pytest.mark.parametrize(
    "change",
    [
        {"base_source_digest": "A" * 64},
        {"candidate_ref": reference("{10000000-0000-0000-0000-000000000001}")},
        {"candidate_ref": reference(CANDIDATE_ID, "not-a-digest")},
        {"candidate_ref": reference(CANDIDATE_ID) | {"version": 9007199254740992}},
    ],
)
def test_snapshot_rejects_invalid_digest_uuid_and_safe_integer(change: dict[str, object]) -> None:
    payload = snapshot_payload()
    if "candidate_ref" in change:
        payload["candidate_ref"] = change["candidate_ref"]
    else:
        payload.update(change)

    with pytest.raises(ValidationError):
        PolicyAttestationSourceSnapshot1.model_validate(payload)


@pytest.mark.parametrize(
    "expires_at",
    [
        datetime.now(UTC) - timedelta(seconds=1),
        datetime.now(UTC).replace(tzinfo=None, microsecond=0),
    ],
)
def test_snapshot_requires_future_timezone_aware_expiry(expires_at: datetime) -> None:
    payload = snapshot_payload()
    payload["expires_at"] = expires_at

    with pytest.raises(ValidationError):
        PolicyAttestationSourceSnapshot1.model_validate(payload)


def test_snapshot_reference_types_use_closed_contracts() -> None:
    snapshot = PolicyAttestationSourceSnapshot1.model_validate(snapshot_payload())
    assert type(snapshot.candidate_ref.resource_id) is str
    assert type(snapshot.candidate_ref.version) is int
    assert type(snapshot.candidate_document.tenant_id) is str
    assert UUID(snapshot.candidate_ref.resource_id)
