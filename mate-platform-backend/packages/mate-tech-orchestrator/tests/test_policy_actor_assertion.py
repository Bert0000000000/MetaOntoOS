"""Pure policy actor assertion shape tests.

These tests cover the closed payload only. They do not exercise signature
verification, transport, persistence, or artifact reads.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta, timezone
from uuid import UUID

import pytest
from mate_tech_orchestrator.repositories.sql_store import PolicyActorAssertion1
from mate_tech_orchestrator.runtime.artifact_reader import PolicyReadPurpose
from pydantic import ValidationError

# Keep the fixture valid even when the full suite spends several minutes
# collecting unrelated integration tests before reaching this pure contract.
NOW = datetime.now(UTC).replace(microsecond=0) + timedelta(days=1)
TENANT = UUID("10000000-0000-0000-0000-000000000001")
HUMAN = UUID("10000000-0000-0000-0000-000000000002")
EMPLOYEE = UUID("10000000-0000-0000-0000-000000000003")
CORRELATION = UUID("10000000-0000-0000-0000-000000000004")
RUN = UUID("10000000-0000-0000-0000-000000000005")
LEASE = UUID("10000000-0000-0000-0000-000000000006")
HOST = UUID("10000000-0000-0000-0000-000000000007")
HOST_SESSION = UUID("10000000-0000-0000-0000-000000000008")
REF_ID = UUID("10000000-0000-0000-0000-000000000009")
DIGEST = "a" * 64


def _reference() -> dict[str, object]:
    return {"resource_id": REF_ID, "version": 1, "digest": DIGEST}


def _payload() -> dict[str, object]:
    return {
        "issuer_id": "policy-issuer",
        "key_id": "policy-key",
        "audience": "artifact-owner",
        "service_instance_id": "artifact-owner-1",
        "transport_binding_digest": DIGEST,
        "tenant_id": TENANT,
        "human_subject_id": HUMAN,
        "employee_subject_id": EMPLOYEE,
        "correlation_id": CORRELATION,
        "run_id": RUN,
        "lease_id": LEASE,
        "lease_epoch": 3,
        "host_id": HOST,
        "host_session_id": HOST_SESSION,
        "assignment_digest": DIGEST,
        "runtime_policy_digest": DIGEST,
        "authorization_digest": DIGEST,
        "source_digest": DIGEST,
        "policy_watermark": 11,
        "relationship_watermark": 12,
        "revocation_watermark": 13,
        "candidate_ref": _reference(),
        "profile_ref": _reference(),
        "selector_digest": DIGEST,
        "purpose": PolicyReadPurpose.TEST_DOCUMENT,
        "issued_at": NOW,
        "not_before": NOW + timedelta(seconds=1),
        "authentication_expires_at": NOW + timedelta(minutes=5),
        "expires_at": NOW + timedelta(minutes=1),
        "nonce": "nonce-1",
    }


def test_policy_actor_assertion_is_closed_frozen_and_exact() -> None:
    assertion = PolicyActorAssertion1.model_validate(_payload())

    assert assertion.audience == "artifact-owner"
    assert assertion.candidate_ref.version == 1
    assert assertion.model_config["extra"] == "forbid"
    assert assertion.model_config["frozen"] is True
    with pytest.raises(ValidationError):
        assertion.nonce = "changed"  # type: ignore[misc]
    with pytest.raises(ValidationError):
        PolicyActorAssertion1.model_validate({**_payload(), "unexpected": True})


@pytest.mark.parametrize(
    ("field", "value"),
    [
        ("audience", "runtime"),
        ("purpose", "DOWNLOAD"),
        ("lease_epoch", 0),
        ("policy_watermark", 2**53),
        ("candidate_ref", {"resource_id": REF_ID, "version": 0, "digest": DIGEST}),
        ("candidate_ref", {"resource_id": str(REF_ID), "version": 1, "digest": DIGEST}),
        ("transport_binding_digest", "A" * 64),
        ("nonce", ""),
    ],
)
def test_policy_actor_assertion_rejects_out_of_contract_values(
    field: str, value: object
) -> None:
    with pytest.raises(ValidationError):
        PolicyActorAssertion1.model_validate({**_payload(), field: value})


@pytest.mark.parametrize(
    "changes",
    [
        {"issued_at": datetime(2026, 1, 1)},  # noqa: DTZ001
        {"not_before": NOW + timedelta(minutes=2)},
        {"expires_at": NOW - timedelta(seconds=1)},
        {
            "expires_at": NOW + timedelta(minutes=6),
            "authentication_expires_at": NOW + timedelta(minutes=5),
        },
    ],
)
def test_policy_actor_assertion_rejects_invalid_deadline(
    changes: dict[str, object],
) -> None:
    with pytest.raises(ValidationError):
        PolicyActorAssertion1.model_validate({**_payload(), **changes})


def test_policy_actor_assertion_rejects_zero_identifiers() -> None:
    with pytest.raises(ValidationError):
        PolicyActorAssertion1.model_validate({**_payload(), "run_id": UUID(int=0)})


def test_policy_actor_assertion_rejects_non_utc_aware_timestamps() -> None:
    non_utc = timezone(timedelta(hours=8))
    with pytest.raises(ValidationError):
        PolicyActorAssertion1.model_validate(
            {
                **_payload(),
                "issued_at": NOW.astimezone(non_utc),
            }
        )


@pytest.mark.parametrize("field", ["candidate_ref", "profile_ref"])
def test_policy_actor_assertion_rejects_zero_reference_identifier(
    field: str,
) -> None:
    with pytest.raises(ValidationError):
        PolicyActorAssertion1.model_validate(
            {
                **_payload(),
                field: {"resource_id": UUID(int=0), "version": 1, "digest": DIGEST},
            }
        )
