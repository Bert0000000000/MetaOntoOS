"""Explicit Runtime-issuer to Artifact-owner contract composition.

This module contains ports only.  The Runtime issuer, transport verifier and
Artifact owner are deployment-owned dependencies; this boundary has no
fallback authority, persistence, or public request route.
"""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from datetime import datetime
from typing import Annotated, Protocol

from pydantic import BaseModel, ConfigDict, Field

from .artifact_reader import (
    ArtifactSelector1,
    AuthorizedArtifactContent1,
    PolicyActorBindings1,
    PolicyArtifactOwner,
    PolicyContentValidator,
    PolicyReadError,
    PolicyReadPurpose,
    _utc_now,
    read_policy_artifact,
    verify_policy_actor,
)


class RuntimeArtifactContextRequest1(BaseModel):
    """Selector-only request; it contains no caller authority claims."""

    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)

    selector: ArtifactSelector1
    purpose: PolicyReadPurpose
    idempotency_key: Annotated[str, Field(min_length=1, max_length=256)]


class RuntimeContextIssuer(Protocol):
    async def issue(self, request: RuntimeArtifactContextRequest1) -> object:
        """Issue a transient proof from current Runtime/CP facts only."""


class ArtifactTransportVerifier(Protocol):
    async def verify(self, proof: object) -> PolicyActorBindings1:
        """Verify deployment-owned transport/signature/key evidence."""


async def read_runtime_artifact(
    request: RuntimeArtifactContextRequest1,
    *,
    issuer: RuntimeContextIssuer,
    verifier: ArtifactTransportVerifier,
    owner: PolicyArtifactOwner,
    validator: PolicyContentValidator,
    audience: str,
    clock: Callable[[], datetime] = _utc_now,
    timeout_seconds: float = 30,
) -> AuthorizedArtifactContent1:
    """Compose the Runtime issuer and Artifact owner without sharing authority.

    The issuer returns opaque proof material.  Only the independently injected
    transport verifier can turn it into a verified in-process context, which is
    then passed to the separately injected Artifact owner.  No dependency has
    a default implementation.
    """

    if type(request) is not RuntimeArtifactContextRequest1:
        raise PolicyReadError("AUTHENTICATION_INVALID")
    try:
        proof = await issuer.issue(request)
    except asyncio.CancelledError:
        raise
    except PolicyReadError:
        raise
    except Exception:  # noqa: BLE001 -- redact issuer details at the boundary
        raise PolicyReadError("AUTHENTICATION_INVALID") from None

    context = await verify_policy_actor(
        proof,
        verifier,
        audience=audience,
        clock=clock,
    )
    return await read_policy_artifact(
        request.selector,
        request.purpose,
        context,
        owner=owner,
        validator=validator,
        audience=audience,
        clock=clock,
        timeout_seconds=timeout_seconds,
    )
