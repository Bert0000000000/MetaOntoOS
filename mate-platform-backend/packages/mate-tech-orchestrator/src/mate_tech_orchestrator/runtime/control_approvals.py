"""Fail-closed boundary for Runtime-owned policy-test attestation links.

The actual owner is a planned Runtime/Artifact approval owner. This module only
validates the narrow command and requires an injected owner adapter; it never
constructs a link, writes SQL, or fabricates a Receipt.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Annotated, Literal, Protocol

from pydantic import BaseModel, ConfigDict, Field

if TYPE_CHECKING:
    from mate_kernel.artifact.control_approval_contracts import (
        PolicyTestAttestationLink1,
    )

type PolicyLinkDigest = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
type PolicyLinkIdempotencyKey = Annotated[str, Field(min_length=1, max_length=256)]


class PolicyTestAttestationLinkCommand1(BaseModel):
    """Closed command selector; callers cannot submit link or candidate data."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    evidence_digest: PolicyLinkDigest
    idempotency_key: PolicyLinkIdempotencyKey


class PolicyLinkUnavailable(RuntimeError):
    """The real owner/persistence boundary is not available in this deployment."""

    code: Literal["APPROVAL_OWNER_UNAVAILABLE"] = "APPROVAL_OWNER_UNAVAILABLE"

    def __init__(self) -> None:
        super().__init__(self.code)


class PolicyTestAttestationLinkOwner(Protocol):
    async def link_policy_test_attestation(
        self, command: PolicyTestAttestationLinkCommand1
    ) -> PolicyTestAttestationLink1:
        """Reauthorize and persist the link through the constrained owner."""


async def link_policy_test_attestation(
    evidence_digest: str,
    idempotency_key: str,
    *,
    owner: PolicyTestAttestationLinkOwner | None = None,
) -> PolicyTestAttestationLink1:
    """Validate the owner command and fail closed until a real owner is injected."""

    command = PolicyTestAttestationLinkCommand1.model_validate(
        {"evidence_digest": evidence_digest, "idempotency_key": idempotency_key}
    )
    if owner is None:
        raise PolicyLinkUnavailable
    return await owner.link_policy_test_attestation(command)
