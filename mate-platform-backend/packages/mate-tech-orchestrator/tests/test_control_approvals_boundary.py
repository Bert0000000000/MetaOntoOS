"""Fail-closed boundary tests for policy-test attestation linking."""

from __future__ import annotations

import asyncio

import pytest
from mate_tech_orchestrator.runtime.control_approvals import (
    PolicyLinkUnavailable,
    link_policy_test_attestation,
)
from pydantic import ValidationError

DIGEST = "a" * 64


def test_link_boundary_fails_closed_without_approval_owner() -> None:
    with pytest.raises(PolicyLinkUnavailable) as raised:
        asyncio.run(link_policy_test_attestation(DIGEST, "link-1"))

    assert raised.value.code == "APPROVAL_OWNER_UNAVAILABLE"


@pytest.mark.parametrize(
    ("evidence_digest", "idempotency_key"),
    [
        ("not-a-digest", "link-1"),
        ("A" * 64, "link-1"),
        (DIGEST, ""),
        (DIGEST, "link-1" + "x" * 1024),
    ],
)
def test_link_boundary_rejects_malformed_command(
    evidence_digest: str, idempotency_key: str
) -> None:
    with pytest.raises(ValidationError):
        asyncio.run(link_policy_test_attestation(evidence_digest, idempotency_key))


def test_link_boundary_rejects_candidate_or_link_payload_inputs() -> None:
    with pytest.raises(TypeError):
        asyncio.run(
            link_policy_test_attestation(
            DIGEST,
            "link-1",
            candidate_payload={"tenant_id": "caller-controlled"},  # type: ignore[call-arg]
            )
        )
