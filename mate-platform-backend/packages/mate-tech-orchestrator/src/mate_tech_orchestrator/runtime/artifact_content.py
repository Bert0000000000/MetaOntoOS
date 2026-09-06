"""Fail-closed Artifact content boundary over the injected owner reader.

This module supplies the pure content validator to the existing authenticated
reader.  It never creates an Artifact, writes SQL, talks to SeaweedFS, or
turns an absent owner into a successful result.  The owner, identity proof and
deployment-specific storage transports remain mandatory injected dependencies.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from typing import Literal

from mate_kernel.artifact.policy_content import PolicyContentError
from mate_kernel.artifact.policy_content_validation import (
    validate_bundle_archive_bytes,
    validate_policy_content_bytes,
)

from .artifact_reader import (
    ArtifactSelector1,
    AuthorizedArtifactContent1,
    OwnerArtifactMaterial1,
    PolicyArtifactOwner,
    PolicyContentValidator,
    PolicyReadError,
    PolicyReadPurpose,
    VerifiedPolicyActor1,
    read_policy_artifact,
)


def _utc_now() -> datetime:
    return datetime.now(UTC)


class ArtifactContentOwnerUnavailable(RuntimeError):
    """The deployed Artifact owner transport is absent."""

    code: Literal["ARTIFACT_OWNER_UNAVAILABLE"] = "ARTIFACT_OWNER_UNAVAILABLE"

    def __init__(self) -> None:
        super().__init__(self.code)


class PinnedPolicyContentValidator1(PolicyContentValidator):
    """Validate every returned slot without making storage or auth decisions."""

    async def validate(self, material: OwnerArtifactMaterial1) -> None:
        bundle_manifest: object | None = None
        bundle_archive_digest: str | None = None
        bundle_manifest_count = 0
        bundle_archive_count = 0
        for stored in material.contents:
            descriptor = stored.descriptor
            if descriptor.encoding_profile == "policy-content-json-1":
                decoded = validate_policy_content_bytes(
                    stored.content_bytes, expected_kind=descriptor.content_kind
                )
                if decoded.schema_digest != descriptor.content_schema_digest:
                    raise PolicyContentError("SCHEMA_PIN_MISMATCH")
                if descriptor.content_kind == "POLICY_BUNDLE":
                    bundle_manifest_count += 1
                    bundle_manifest = decoded.document
            elif descriptor.encoding_profile == "opaque-bytes-1":
                if descriptor.content_kind != "POLICY_BUNDLE_ARCHIVE":
                    raise PolicyContentError("SCHEMA_INVALID")
                validate_bundle_archive_bytes(stored.content_bytes)
                bundle_archive_count += 1
                bundle_archive_digest = descriptor.content_bytes_digest
            else:
                raise PolicyContentError("UNSUPPORTED_ENCODING_PROFILE")
        if bundle_manifest_count:
            if bundle_manifest_count != 1 or bundle_archive_count != 1:
                raise PolicyContentError("BUNDLE_ARCHIVE_REQUIRED")
            if not isinstance(bundle_manifest, Mapping):
                raise PolicyContentError("SCHEMA_INVALID")
            if bundle_manifest.get("blob_digest") != bundle_archive_digest:
                raise PolicyContentError("BUNDLE_ARCHIVE_PIN_MISMATCH")


async def read_policy_content(
    selector: ArtifactSelector1,
    purpose: PolicyReadPurpose,
    context: VerifiedPolicyActor1,
    *,
    owner: PolicyArtifactOwner | None,
    audience: str,
    clock: Callable[[], datetime] = _utc_now,
    timeout_seconds: float = 30,
) -> AuthorizedArtifactContent1:
    """Read one policy slot through the real owner and pinned validator."""

    if owner is None:
        raise ArtifactContentOwnerUnavailable
    if purpose == PolicyReadPurpose.TEST_BUNDLE_ARCHIVE:
        # Archive reads use the explicit bundle helper below; this keeps the
        # ordinary policy-content entrypoint from widening its selection set.
        raise PolicyReadError("TEST_SELECTION_DENIED")
    return await read_policy_artifact(
        selector,
        purpose,
        context,
        owner=owner,
        validator=PinnedPolicyContentValidator1(),
        audience=audience,
        clock=clock,
        timeout_seconds=timeout_seconds,
    )


async def read_policy_bundle(
    selector: ArtifactSelector1,
    purpose: Literal[PolicyReadPurpose.TEST_BUNDLE, PolicyReadPurpose.TEST_BUNDLE_ARCHIVE],
    context: VerifiedPolicyActor1,
    *,
    owner: PolicyArtifactOwner | None,
    audience: str,
    clock: Callable[[], datetime] = _utc_now,
    timeout_seconds: float = 30,
) -> AuthorizedArtifactContent1:
    """Read the exact primary or archive bundle slot through the owner."""

    if owner is None:
        raise ArtifactContentOwnerUnavailable
    return await read_policy_artifact(
        selector,
        purpose,
        context,
        owner=owner,
        validator=PinnedPolicyContentValidator1(),
        audience=audience,
        clock=clock,
        timeout_seconds=timeout_seconds,
    )


__all__ = [
    "ArtifactContentOwnerUnavailable",
    "PinnedPolicyContentValidator1",
    "read_policy_bundle",
    "read_policy_content",
]
