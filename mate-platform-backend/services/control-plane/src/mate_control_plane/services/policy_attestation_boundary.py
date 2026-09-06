"""Fail-closed boundary for owner-produced policy attestation evaluation.

The caller supplies only the purpose and idempotency key.  The injected owner
must re-read current source, evaluate pinned providers and persist/return its
own evidence-bound result.  This boundary never accepts caller-supplied
allow/risk/source facts and never creates a fake evaluation or Receipt.
"""

from __future__ import annotations

from typing import Annotated, Literal, Protocol

from mate_control_plane.services.authorization import PolicyAuthorityEvaluation1
from pydantic import BaseModel, ConfigDict, Field

type PolicyAttestationPurpose = Literal[
    "OPERATION",
    "APPROVAL_REQUEST",
    "APPROVAL_VOTE",
    "APPROVAL_REVOKE",
    "APPROVAL_EXECUTION",
    "POLICY_TEST",
]
type IdempotencyKey = Annotated[str, Field(min_length=1, max_length=256)]


class PolicyAttestationEvaluationCommand1(BaseModel):
    """Closed request selector; authority facts are owner-produced only."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    purpose: PolicyAttestationPurpose
    idempotency_key: IdempotencyKey


class PolicyAttestationOwnerUnavailable(RuntimeError):
    """The deployment has not supplied the real attestation owner."""

    code: Literal["POLICY_ATTESTATION_OWNER_UNAVAILABLE"] = (
        "POLICY_ATTESTATION_OWNER_UNAVAILABLE"
    )

    def __init__(self) -> None:
        super().__init__(self.code)


class PolicyAttestationOwner(Protocol):
    async def evaluate_policy_attestation(
        self, command: PolicyAttestationEvaluationCommand1
    ) -> PolicyAuthorityEvaluation1:
        """Acquire current source/provider facts and persist owner evidence."""


async def evaluate_policy_attestation(
    purpose: PolicyAttestationPurpose,
    idempotency_key: str,
    *,
    owner: PolicyAttestationOwner | None,
) -> PolicyAuthorityEvaluation1:
    """Delegate a closed command to the real owner, failing closed if absent."""

    command = PolicyAttestationEvaluationCommand1.model_validate(
        {"purpose": purpose, "idempotency_key": idempotency_key}
    )
    if owner is None:
        raise PolicyAttestationOwnerUnavailable
    return await owner.evaluate_policy_attestation(command)


__all__ = [
    "PolicyAttestationEvaluationCommand1",
    "PolicyAttestationOwner",
    "PolicyAttestationOwnerUnavailable",
    "evaluate_policy_attestation",
]
