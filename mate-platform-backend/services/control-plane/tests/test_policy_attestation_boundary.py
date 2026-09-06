"""TDD tests for the fail-closed policy attestation producer boundary."""

from __future__ import annotations

import asyncio

import pytest
from pydantic import ValidationError


def test_attestation_command_is_closed_and_has_no_caller_evaluation_fields() -> None:
    from mate_control_plane.services.policy_attestation_boundary import (
        PolicyAttestationEvaluationCommand1,
    )

    command = PolicyAttestationEvaluationCommand1(
        purpose="POLICY_TEST", idempotency_key="test-key"
    )
    assert command.purpose == "POLICY_TEST"
    with pytest.raises(ValidationError):
        PolicyAttestationEvaluationCommand1(
            purpose="POLICY_TEST",
            idempotency_key="test-key",
            allow=True,
            source_digest="a" * 64,
        )


def test_attestation_evaluation_fails_closed_without_owner() -> None:
    from mate_control_plane.services.policy_attestation_boundary import (
        PolicyAttestationOwnerUnavailable,
        evaluate_policy_attestation,
    )

    with pytest.raises(PolicyAttestationOwnerUnavailable) as caught:
        asyncio.run(
            evaluate_policy_attestation(
                "POLICY_TEST", "test-key", owner=None
            )
        )
    assert caught.value.code == "POLICY_ATTESTATION_OWNER_UNAVAILABLE"


def test_attestation_evaluation_delegates_only_closed_command_to_owner() -> None:
    from mate_control_plane.services.policy_attestation_boundary import (
        evaluate_policy_attestation,
    )

    seen: list[object] = []
    sentinel = object()

    class Owner:
        async def evaluate_policy_attestation(self, command: object) -> object:
            seen.append(command)
            return sentinel

    result = asyncio.run(
        evaluate_policy_attestation("POLICY_TEST", "test-key", owner=Owner())
    )

    assert result is sentinel
    assert len(seen) == 1
    assert seen[0].__class__.__name__ == "PolicyAttestationEvaluationCommand1"
    assert seen[0].purpose == "POLICY_TEST"
    assert seen[0].idempotency_key == "test-key"
    assert not hasattr(seen[0], "allow")
    assert not hasattr(seen[0], "source_digest")


def test_attestation_owner_error_is_not_converted_to_success() -> None:
    from mate_control_plane.services.policy_attestation_boundary import (
        evaluate_policy_attestation,
    )

    class Owner:
        async def evaluate_policy_attestation(self, command: object) -> object:
            del command
            raise RuntimeError("owner failure")

    with pytest.raises(RuntimeError, match="owner failure"):
        asyncio.run(
            evaluate_policy_attestation("POLICY_TEST", "test-key", owner=Owner())
        )
