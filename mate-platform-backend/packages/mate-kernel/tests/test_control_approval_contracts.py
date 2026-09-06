"""Pure shape tests for the immutable policy attestation link contract."""

from __future__ import annotations

import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from mate_kernel.artifact.control_approval_contracts import (
    PolicyTestAttestationLink1,
)

TENANT = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
LINK = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
ISSUER = "issuer-service"
PRODUCER = "policy-attestor"
HUMAN = "cccccccc-cccc-cccc-cccc-cccccccccccc"
EMPLOYEE = "dddddddd-dddd-dddd-dddd-dddddddddddd"
RUN = "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee"
LEASE = "ffffffff-ffff-ffff-ffff-ffffffffffff"
HOST = "11111111-1111-1111-1111-111111111111"
DIGEST = "a" * 64
OTHER_DIGEST = "b" * 64


def ref(
    resource_id: str = "22222222-2222-2222-2222-222222222222", digest: str = DIGEST
) -> dict[str, object]:
    return {"resource_id": resource_id, "version": 1, "digest": digest}


def payload() -> dict[str, object]:
    now = datetime.now(UTC)
    return {
        "schema_version": "1.0",
        "kind": "POLICY_TEST_ATTESTATION_LINK",
        "digest": DIGEST,
        "link_id": LINK,
        "tenant_id": TENANT,
        "purpose": "POLICY_TEST",
        "policy_version_digest": DIGEST,
        "candidate_ref": ref(digest=DIGEST),
        "candidate_payload_digest": OTHER_DIGEST,
        "profile_ref": ref("33333333-3333-3333-3333-333333333333", OTHER_DIGEST),
        "profile_digest": OTHER_DIGEST,
        "selection_policy_ref": ref(
            "33333333-3333-3333-3333-333333333333", OTHER_DIGEST
        ),
        "evaluation_policy_ref": ref("44444444-4444-4444-4444-444444444444", DIGEST),
        "evidence_digest": DIGEST,
        "source_digest": OTHER_DIGEST,
        "attestation_source_digest": DIGEST,
        "candidate_document_digest": OTHER_DIGEST,
        "input_schema_digest": DIGEST,
        "candidate_bundle_digest": OTHER_DIGEST,
        "test_set_digest": DIGEST,
        "simulation_input_set_digest": OTHER_DIGEST,
        "repository_impact_digest": DIGEST,
        "simulation_impact_digest": OTHER_DIGEST,
        "issuer_id": ISSUER,
        "producer_id": PRODUCER,
        "producer_implementation_digest": DIGEST,
        "authenticated_context_digest": OTHER_DIGEST,
        "authenticated_human_id": HUMAN,
        "authenticated_employee_id": EMPLOYEE,
        "actor_run_id": RUN,
        "actor_lease_id": LEASE,
        "actor_lease_epoch": 0,
        "actor_host_session_id": HOST,
        "authentication_expires_at": now + timedelta(minutes=10),
        "policy_watermark": 0,
        "relationship_watermark": 1,
        "revocation_watermark": 2,
        "issued_at": now,
        "expires_at": now + timedelta(minutes=5),
        "idempotency_key": "idem-1",
        "command_digest": DIGEST,
    }


def test_link_is_closed_frozen_and_preserves_exact_contract_fields() -> None:
    link = PolicyTestAttestationLink1.model_validate(payload())

    assert set(PolicyTestAttestationLink1.model_fields) == set(payload())
    assert link.expires_at.tzinfo is not None
    assert link.expires_at.tzinfo == UTC
    with pytest.raises(ValidationError):
        PolicyTestAttestationLink1.model_validate({**payload(), "unexpected": 1})
    with pytest.raises(ValidationError):
        link.digest = OTHER_DIGEST  # type: ignore[misc]
    with pytest.raises(TypeError, match="immutable"):
        link.model_copy(update={"digest": OTHER_DIGEST})


@pytest.mark.parametrize("field", list(payload()))
@pytest.mark.parametrize("mode", ["missing", "null"])
def test_every_field_is_required_and_nonnull(field: str, mode: str) -> None:
    values = payload()
    if mode == "missing":
        del values[field]
    else:
        values[field] = None
    with pytest.raises(ValidationError):
        PolicyTestAttestationLink1.model_validate(values)


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("schema_version", "2.0"),
        ("kind", "POLICY_TEST"),
        ("purpose", "OPERATION"),
        ("digest", "A" * 64),
        ("issuer_id", ""),
        ("producer_id", " "),
        ("idempotency_key", ""),
        ("actor_lease_epoch", True),
        ("policy_watermark", -1),
        ("relationship_watermark", 9_007_199_254_740_992),
        ("revocation_watermark", 1.0),
        ("actor_lease_epoch", "0"),
        ("policy_watermark", 0.0),
    ],
)
def test_scalar_bounds_and_literals_are_strict(field: str, value: object) -> None:
    with pytest.raises(ValidationError):
        PolicyTestAttestationLink1.model_validate({**payload(), field: value})


@pytest.mark.parametrize(
    "field",
    [
        "candidate_payload_digest",
        "evidence_digest",
        "source_digest",
        "producer_implementation_digest",
        "command_digest",
    ],
)
def test_digest_fields_require_lowercase_sha256_shape(field: str) -> None:
    with pytest.raises(ValidationError):
        PolicyTestAttestationLink1.model_validate({**payload(), field: "z" * 64})


def test_policy_and_profile_reference_relationships_are_pinned() -> None:
    with pytest.raises(ValidationError, match="policy_version_digest"):
        PolicyTestAttestationLink1.model_validate(
            {**payload(), "policy_version_digest": OTHER_DIGEST}
        )
    with pytest.raises(ValidationError, match="profile_ref"):
        PolicyTestAttestationLink1.model_validate(
            {
                **payload(),
                "profile_ref": ref(
                    "55555555-5555-5555-5555-555555555555", OTHER_DIGEST
                ),
            }
        )


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("link_id", "00000000-0000-0000-0000-000000000000"),
        ("tenant_id", "00000000-0000-0000-0000-000000000000"),
        ("authenticated_human_id", "00000000-0000-0000-0000-000000000000"),
        ("actor_run_id", "00000000-0000-0000-0000-000000000000"),
        (
            "candidate_ref",
            {
                "resource_id": "00000000-0000-0000-0000-000000000000",
                "version": 1,
                "digest": DIGEST,
            },
        ),
    ],
)
def test_zero_uuid_values_are_rejected(field: str, value: object) -> None:
    with pytest.raises(ValidationError):
        PolicyTestAttestationLink1.model_validate({**payload(), field: value})


def test_expiry_and_timestamps_are_utc_ordered_and_future() -> None:
    values = payload()
    values["expires_at"] = values["issued_at"]
    with pytest.raises(ValidationError, match="expires_at"):
        PolicyTestAttestationLink1.model_validate(values)

    values = payload()
    values["authentication_expires_at"] = values["expires_at"] - timedelta(seconds=1)  # type: ignore[operator]
    with pytest.raises(ValidationError, match="authentication_expires_at"):
        PolicyTestAttestationLink1.model_validate(values)

    values = payload()
    values["expires_at"] = datetime.now(UTC) - timedelta(seconds=1)
    with pytest.raises(ValidationError, match="future"):
        PolicyTestAttestationLink1.model_validate(values)

    values = payload()
    values["issued_at"] = datetime(2026, 1, 1)  # noqa: DTZ001
    with pytest.raises(ValidationError, match="timezone"):
        PolicyTestAttestationLink1.model_validate(values)


def test_reference_shape_is_exact_and_canonical() -> None:
    values = payload()
    values["candidate_ref"] = {**ref(), "extra": 1}
    with pytest.raises(ValidationError):
        PolicyTestAttestationLink1.model_validate(values)

    values = payload()
    values["candidate_ref"] = {**ref(), "version": 9_007_199_254_740_992}
    with pytest.raises(ValidationError):
        PolicyTestAttestationLink1.model_validate(values)

    values = payload()
    values["candidate_ref"] = {
        **ref(),
        "resource_id": "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA",
    }
    with pytest.raises(ValidationError):
        PolicyTestAttestationLink1.model_validate(values)


def test_contract_is_owned_by_kernel_artifact_boundary() -> None:
    assert (
        PolicyTestAttestationLink1.__module__
        == "mate_kernel.artifact.control_approval_contracts"
    )
