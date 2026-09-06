"""Private policy reader orchestration, without an owner or authentication server.

Deployment must inject authenticated identity/owner adapters and a pinned content
validator. None has a default. Python ports are trusted in-process dependencies;
they are not public request models or proof that signatures/SQL/storage exist.
REQ-M03-ARTIFACTENVELOPE-READ; STORY-1.3-01, Control Task 3B.3b prerequisite.
"""

from __future__ import annotations

import asyncio
import math
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from enum import StrEnum
from typing import Annotated, Literal, Protocol, get_args
from uuid import UUID

from mate_kernel.artifact.content_contracts import (
    ArtifactContentReference1,
    ContentDescriptor1,
)
from mate_kernel.artifact.contracts import ArtifactEnvelope, canonical_content_digest
from mate_kernel.artifact.control_seam_canonical import content_digest
from pydantic import BaseModel, ConfigDict, Field, model_validator

type Pin = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]
type Identifier = Annotated[UUID, Field(strict=True)]
type Text = Annotated[str, Field(min_length=1, max_length=1024)]
type Counter = Annotated[int, Field(ge=0, le=2**53 - 1)]
type PositiveCounter = Annotated[int, Field(ge=1, le=2**53 - 1)]


class PolicyReadPurpose(StrEnum):
    TEST_DOCUMENT = "TEST_DOCUMENT"
    TEST_SCHEMA = "TEST_SCHEMA"
    TEST_BUNDLE = "TEST_BUNDLE"
    TEST_CASE = "TEST_CASE"
    TEST_EXPECTED = "TEST_EXPECTED"
    SIMULATION_INPUT = "SIMULATION_INPUT"
    TEST_BUNDLE_ARCHIVE = "TEST_BUNDLE_ARCHIVE"


_PURPOSE_KINDS = {
    PolicyReadPurpose.TEST_DOCUMENT: {"POLICY_DOCUMENT"},
    PolicyReadPurpose.TEST_SCHEMA: {"POLICY_INPUT_SCHEMA"},
    PolicyReadPurpose.TEST_BUNDLE: {"POLICY_BUNDLE"},
    PolicyReadPurpose.TEST_CASE: {"POLICY_TEST_SET", "POLICY_CASE_INPUT"},
    PolicyReadPurpose.TEST_EXPECTED: {"POLICY_CASE_EXPECTED"},
    PolicyReadPurpose.SIMULATION_INPUT: {"POLICY_SIMULATION_INPUTS"},
    PolicyReadPurpose.TEST_BUNDLE_ARCHIVE: {"POLICY_BUNDLE"},
}

type ErrorCode = Literal[
    "AUTHENTICATION_INVALID",
    "AUTHENTICATION_EXPIRED",
    "AUTHORIZATION_DENIED",
    "RUNTIME_CONTEXT_STALE",
    "SOURCE_WATERMARK_STALE",
    "ARTIFACT_NOT_AVAILABLE",
    "ARTIFACT_PIN_MISMATCH",
    "CONTENT_SCHEMA_INVALID",
    "TEST_SELECTION_DENIED",
]


class PolicyReadError(Exception):
    def __init__(self, code: ErrorCode) -> None:
        self.code: ErrorCode = (
            code if code in get_args(ErrorCode.__value__) else "ARTIFACT_NOT_AVAILABLE"
        )
        super().__init__(self.code)


class _Closed(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)


class PolicyReference1(_Closed):
    resource_id: Identifier
    version: PositiveCounter
    digest: Pin


class ArtifactSelector1(_Closed):
    tenant_id: Identifier
    artifact_digest: Pin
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
    content_bytes_digest: Pin
    content_schema_digest: Pin

    @property
    def digest(self) -> str:
        return content_digest("artifact-selector", "1.0", self.model_dump(mode="json"))


class PolicyActorBindings1(_Closed):
    """Already signature-verified fields; parsing this shape is NOT authentication."""

    issuer_id: Text
    key_id: Text
    audience: Text
    service_instance_id: Text
    transport_binding_digest: Pin
    tenant_id: Identifier
    human_subject_id: Identifier
    employee_subject_id: Identifier
    correlation_id: Identifier
    run_id: Identifier
    lease_id: Identifier
    lease_epoch: PositiveCounter
    host_id: Identifier
    host_session_id: Identifier
    assignment_digest: Pin
    runtime_policy_digest: Pin
    authorization_digest: Pin
    source_digest: Pin
    policy_watermark: Counter
    relationship_watermark: Counter
    revocation_watermark: Counter
    candidate_ref: PolicyReference1
    profile_ref: PolicyReference1
    selector_digest: Pin
    purpose: PolicyReadPurpose
    issued_at: datetime
    not_before: datetime
    authentication_expires_at: datetime
    expires_at: datetime
    nonce: Text

    @model_validator(mode="after")
    def _dates(self) -> PolicyActorBindings1:
        dates = (
            self.issued_at,
            self.not_before,
            self.authentication_expires_at,
            self.expires_at,
        )
        if any(d.tzinfo is None or d.utcoffset() is None for d in dates):
            raise ValueError("signed timestamps must be timezone aware")
        if (
            not self.issued_at
            <= self.not_before
            < self.expires_at
            <= self.authentication_expires_at
        ):
            raise ValueError("invalid signed deadline order")
        if any(isinstance(v, UUID) and v.int == 0 for v in self.__dict__.values()):
            raise ValueError("zero identifier")
        return self


@dataclass(frozen=True, slots=True, init=False)
class VerifiedPolicyActor1:
    """Opaque in-process result; use verify_policy_actor with a trusted adapter."""

    bindings: PolicyActorBindings1
    digest: str

    def __init__(self) -> None:
        raise TypeError("verified actor requires trusted transport verification")


class PolicyIdentityVerifier(Protocol):
    async def verify(self, proof: object) -> PolicyActorBindings1:
        """Verify deployment-pinned Ed25519 key, CP identity composition, transport,
        issuer/key revocation and capped signed expiries. Never parse-and-return.
        Raw proof is private and must not be logged or persisted.
        """
        ...


def _utc_now() -> datetime:
    return datetime.now(UTC)


def _check_time(actor: PolicyActorBindings1, now: datetime, audience: str) -> None:
    if now.tzinfo is None or now.utcoffset() is None or actor.audience != audience:
        raise PolicyReadError("AUTHENTICATION_INVALID")
    if now < actor.not_before or now < actor.issued_at:
        raise PolicyReadError("AUTHENTICATION_INVALID")
    if now >= min(actor.expires_at, actor.authentication_expires_at):
        raise PolicyReadError("AUTHENTICATION_EXPIRED")


async def verify_policy_actor(
    proof: object,
    verifier: PolicyIdentityVerifier,
    *,
    audience: str,
    clock: Callable[[], datetime] = _utc_now,
) -> VerifiedPolicyActor1:
    try:
        received = await verifier.verify(proof)
        # Revalidate even models returned with unsafe model_construct/model_copy.
        actor = PolicyActorBindings1.model_validate(received.model_dump(warnings="error"))
        _check_time(actor, clock(), audience)
        result = object.__new__(VerifiedPolicyActor1)
        object.__setattr__(result, "bindings", actor)
        object.__setattr__(
            result,
            "digest",
            content_digest(
                "policy-actor-assertion", "1.0", actor.model_dump(mode="json")
            ),
        )
        return result
    except PolicyReadError as exc:
        raise PolicyReadError(exc.code) from None
    except Exception:  # noqa: BLE001 -- redact untrusted identity adapter failures
        raise PolicyReadError("AUTHENTICATION_INVALID") from None


@dataclass(frozen=True, slots=True)
class StoredPolicyContent1:
    descriptor: ContentDescriptor1
    content_bytes: bytes = field(repr=False)
    schema_bytes: bytes = field(repr=False)
    media_type: str


@dataclass(frozen=True, slots=True)
class OwnerArtifactMaterial1:
    envelope: ArtifactEnvelope
    contents: tuple[StoredPolicyContent1, ...]


@dataclass(frozen=True, slots=True)
class OwnerReadState1:
    actor: PolicyActorBindings1
    selector: ArtifactSelector1
    purpose: PolicyReadPurpose
    expires_at: datetime


class PolicyContentValidator(Protocol):
    async def validate(self, material: OwnerArtifactMaterial1) -> None:
        """Validate exact pinned canonical content AND schema/profile, all slots.

        Require null-preserving policy-content-json-1, duplicate/remote-ref/size/
        depth rejection, approved schema pins and schema conformance; for bundles
        enforce manifest/archive digest and profile cross-pins plus archive safety.
        This mandatory deployment dependency has no permissive default.
        """
        ...


class PolicyOwnerReadSession(Protocol):
    async def recheck(self, now: datetime) -> OwnerReadState1:
        """Current CP/foundation/Runtime facts, enabled dual subjects, FGA AND OPA,
        signed deployment/key validity and exact candidate/profile selection.
        Check binding/envelope digests, owner lifecycle/version and retention;
        return the minimum current deadline. Absent/inaccessible selectors produce
        ARTIFACT_NOT_AVAILABLE. No caller facts, cached booleans or SQL GUC proof.
        """
        ...

    async def read(self) -> OwnerArtifactMaterial1:
        """Resolve only bound slots using mate_clients.seaweedfs ObjectStore:
        exact immutable generation/ETag, bounded complete bytes, no fallback.
        Transport owns these private locators; none enters caller selectors.
        """
        ...


class PolicyArtifactOwner(Protocol):
    def fence(
        self,
        selector: ArtifactSelector1,
        purpose: PolicyReadPurpose,
        context: VerifiedPolicyActor1,
    ) -> AbstractAsyncContextManager[PolicyOwnerReadSession]:
        """Authenticated dedicated owner pool; CP/foundation then Runtime then
        sorted artifact lifecycle locks, READ COMMITTED, through final recheck.
        Restore role/context on all exits, discard poisoned connections, propagate
        errors. No runtime_app pool, raw attestor SQL, new authority or Receipt.
        """
        ...


@dataclass(frozen=True, slots=True)
class AuthorizedArtifactContent1:
    selector: ArtifactSelector1
    content_bytes: bytes = field(repr=False)
    verified_context_digest: str
    source_digest: str
    policy_watermark: int
    relationship_watermark: int
    revocation_watermark: int
    authorized_at: datetime
    expires_at: datetime


def _check_selection(
    selector: ArtifactSelector1, purpose: PolicyReadPurpose, actor: PolicyActorBindings1
) -> None:
    if selector.tenant_id != actor.tenant_id:
        raise PolicyReadError("ARTIFACT_NOT_AVAILABLE")
    if (
        type(purpose) is not PolicyReadPurpose
        or actor.purpose != purpose
        or actor.selector_digest != selector.digest
        or selector.content_kind not in _PURPOSE_KINDS[purpose]
    ):
        raise PolicyReadError("TEST_SELECTION_DENIED")


def _check_state(
    state: OwnerReadState1,
    context: VerifiedPolicyActor1,
    selector: ArtifactSelector1,
    purpose: PolicyReadPurpose,
    now: datetime,
) -> datetime:
    if state.actor != context.bindings:
        raise PolicyReadError("RUNTIME_CONTEXT_STALE")
    if state.selector != selector or state.purpose != purpose:
        raise PolicyReadError("TEST_SELECTION_DENIED")
    if state.expires_at.tzinfo is None or state.expires_at.utcoffset() is None:
        raise PolicyReadError("ARTIFACT_NOT_AVAILABLE")
    deadline = min(state.expires_at, context.bindings.expires_at)
    if now >= deadline:
        raise PolicyReadError("ARTIFACT_NOT_AVAILABLE")
    return deadline


def _verify_material(
    material: OwnerArtifactMaterial1, selector: ArtifactSelector1
) -> None:
    try:
        envelope = material.envelope
        if (
            envelope.tenant_id != str(selector.tenant_id)
            or envelope.schema_version != selector.artifact_schema_version
            or envelope.digest != selector.artifact_digest
            or canonical_content_digest(
                "artifact-envelope", "1.0", envelope.digest_payload()
            )
            != selector.artifact_digest
        ):
            raise ValueError("envelope mismatch")
        reference = ArtifactContentReference1.from_mapping(
            envelope.model_dump(mode="json")["payload"]
        )
        if (
            type(material.contents) is not tuple
            or tuple(item.descriptor for item in material.contents)
            != reference.contents
        ):
            raise ValueError("slot mismatch")
        primary = reference.contents[-1]
        if (
            primary.content_kind,
            primary.content_bytes_digest,
            primary.content_schema_digest,
        ) != (
            selector.content_kind,
            selector.content_bytes_digest,
            selector.content_schema_digest,
        ):
            raise ValueError("selector mismatch")
        for item in material.contents:
            item.descriptor.verify_pins(
                item.content_bytes,
                schema_bytes=item.schema_bytes,
                media_type=item.media_type,
            )
    except Exception:  # noqa: BLE001 -- redact malformed owner content and metadata
        raise PolicyReadError("ARTIFACT_PIN_MISMATCH") from None


async def read_policy_artifact(
    selector: ArtifactSelector1,
    purpose: PolicyReadPurpose,
    context: VerifiedPolicyActor1,
    *,
    owner: PolicyArtifactOwner,
    validator: PolicyContentValidator,
    audience: str,
    clock: Callable[[], datetime] = _utc_now,
    timeout_seconds: float = 30,
) -> AuthorizedArtifactContent1:
    """Buffer and validate content, then reauthorize under owner locks before return.

    Every call, including replay, reaches current owner authority. Returned bytes
    are ephemeral; evidence issuer/publication must independently recheck before use.
    """
    if not math.isfinite(timeout_seconds) or timeout_seconds <= 0:
        raise ValueError("invalid timeout")
    try:
        if type(context) is not VerifiedPolicyActor1:
            raise PolicyReadError("AUTHENTICATION_INVALID")
        selector = ArtifactSelector1.model_validate(selector.model_dump(warnings="error"))
        actor = context.bindings
        _check_time(actor, clock(), audience)
        _check_selection(selector, purpose, actor)
        async with asyncio.timeout(timeout_seconds):
            async with owner.fence(selector, purpose, context) as session:
                now = clock()
                state = await session.recheck(now)
                _check_time(actor, clock(), audience)
                _check_state(state, context, selector, purpose, clock())
                material = await session.read()
                _verify_material(material, selector)
                try:
                    await validator.validate(material)
                except Exception:  # noqa: BLE001 -- validators may expose private content
                    raise PolicyReadError("CONTENT_SCHEMA_INVALID") from None
                _check_time(actor, clock(), audience)
                final = await session.recheck(clock())
                now = clock()
                _check_time(actor, now, audience)
                deadline = _check_state(final, context, selector, purpose, now)
                slot = 0 if purpose == PolicyReadPurpose.TEST_BUNDLE_ARCHIVE else -1
                return AuthorizedArtifactContent1(
                    selector,
                    material.contents[slot].content_bytes,
                    context.digest,
                    actor.source_digest,
                    actor.policy_watermark,
                    actor.relationship_watermark,
                    actor.revocation_watermark,
                    now,
                    deadline,
                )
        # A broken owner context manager must not suppress failure into None.
        raise PolicyReadError("ARTIFACT_NOT_AVAILABLE")
    except PolicyReadError as exc:
        raise PolicyReadError(exc.code) from None
    except Exception:  # noqa: BLE001 -- redact transport/owner details at private boundary
        raise PolicyReadError("ARTIFACT_NOT_AVAILABLE") from None
