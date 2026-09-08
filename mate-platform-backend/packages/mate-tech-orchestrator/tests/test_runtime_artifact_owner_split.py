"""TDD coverage for the explicit Runtime issuer/Artifact owner split."""

from __future__ import annotations

import asyncio
import importlib.util
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from uuid import UUID

import pytest
from mate_kernel.artifact.content_contracts import (
    ArtifactContentReference1,
    ContentDescriptor1,
)
from mate_kernel.artifact.contracts import ArtifactEnvelope
from mate_tech_orchestrator.runtime import artifact_reader

NOW = datetime(2026, 9, 8, tzinfo=UTC)
U = UUID("10000000-0000-0000-0000-000000000001")
DIGEST = "a" * 64
BODY = b'{"value":null}'
SCHEMA = b'{"type":"object"}'


def test_runtime_artifact_owner_split_contract_is_available() -> None:
    assert (
        importlib.util.find_spec(
            "mate_tech_orchestrator.runtime.owner_split"
        )
        is not None
    )


def _case():
    descriptor = ContentDescriptor1(
        "PRIMARY",
        "POLICY_DOCUMENT",
        "policy-content-json-1",
        sha256(BODY).hexdigest(),
        sha256(SCHEMA).hexdigest(),
        len(BODY),
        "application/json",
    )
    envelope = ArtifactEnvelope.issue(
        tenant_id=str(U),
        artifact_id=U,
        run_id=U,
        business_session_id=U,
        work_item_id=U,
        employee_version_digest=DIGEST,
        ontology_digest=DIGEST,
        payload=ArtifactContentReference1((descriptor,)).to_mapping(),
        evidence_digests=(),
        created_at=NOW,
    )
    selector = artifact_reader.ArtifactSelector1(
        tenant_id=U,
        artifact_digest=envelope.digest,
        artifact_schema_version="1.0",
        content_kind="POLICY_DOCUMENT",
        content_bytes_digest=descriptor.content_bytes_digest,
        content_schema_digest=descriptor.content_schema_digest,
    )
    ref = artifact_reader.PolicyReference1(resource_id=U, version=1, digest=DIGEST)
    actor = artifact_reader.PolicyActorBindings1(
        issuer_id="runtime-issuer",
        key_id="deployment-key",
        audience="artifact-owner",
        service_instance_id="runtime-1",
        transport_binding_digest=DIGEST,
        tenant_id=U,
        human_subject_id=U,
        employee_subject_id=U,
        correlation_id=U,
        run_id=U,
        lease_id=U,
        lease_epoch=1,
        host_id=U,
        host_session_id=U,
        assignment_digest=DIGEST,
        runtime_policy_digest=DIGEST,
        authorization_digest=DIGEST,
        source_digest=DIGEST,
        policy_watermark=1,
        relationship_watermark=1,
        revocation_watermark=1,
        candidate_ref=ref,
        profile_ref=ref,
        selector_digest=selector.digest,
        purpose=artifact_reader.PolicyReadPurpose.TEST_DOCUMENT,
        issued_at=NOW,
        not_before=NOW,
        authentication_expires_at=NOW + timedelta(minutes=5),
        expires_at=NOW + timedelta(minutes=1),
        nonce="nonce",
    )
    material = artifact_reader.OwnerArtifactMaterial1(
        envelope,
        (
            artifact_reader.StoredPolicyContent1(
                descriptor, BODY, SCHEMA, "application/json"
            ),
        ),
    )
    return selector, actor, material


def test_runtime_issuer_and_artifact_owner_are_separate() -> None:
    api = __import__(
        "mate_tech_orchestrator.runtime.owner_split",
        fromlist=["RuntimeArtifactContextRequest1"],
    )
    selector, actor, material = _case()
    request = api.RuntimeArtifactContextRequest1(
        selector=selector,
        purpose=artifact_reader.PolicyReadPurpose.TEST_DOCUMENT,
        idempotency_key="request-1",
    )
    events: list[str] = []
    proof = object()

    class Issuer:
        async def issue(self, received):
            assert received is request
            events.append("issue")
            return proof

    class Verifier:
        async def verify(self, received):
            assert received is proof
            events.append("verify")
            return actor

    class Session:
        async def recheck(self, now):
            events.append("recheck")
            return artifact_reader.OwnerReadState1(
                actor,
                selector,
                artifact_reader.PolicyReadPurpose.TEST_DOCUMENT,
                NOW + timedelta(seconds=45),
            )

        async def read(self):
            events.append("read")
            return material

    class Owner:
        @asynccontextmanager
        async def fence(self, received_selector, purpose, context):
            assert received_selector == selector
            assert purpose is artifact_reader.PolicyReadPurpose.TEST_DOCUMENT
            assert type(context) is artifact_reader.VerifiedPolicyActor1
            events.append("fence")
            yield Session()

    class Validator:
        async def validate(self, received):
            assert received is material
            events.append("validate")

    result = asyncio.run(
        api.read_runtime_artifact(
            request,
            issuer=Issuer(),
            verifier=Verifier(),
            owner=Owner(),
            validator=Validator(),
            audience="artifact-owner",
            clock=lambda: NOW,
        )
    )
    assert result.content_bytes == BODY
    assert events[:2] == ["issue", "verify"]
    assert "fence" in events and events[-1] == "recheck"


def test_issuer_failure_never_reaches_artifact_owner() -> None:
    api = __import__(
        "mate_tech_orchestrator.runtime.owner_split",
        fromlist=["RuntimeArtifactContextRequest1"],
    )
    selector, _actor, _material = _case()
    request = api.RuntimeArtifactContextRequest1(
        selector=selector,
        purpose=artifact_reader.PolicyReadPurpose.TEST_DOCUMENT,
        idempotency_key="request-1",
    )
    calls = 0

    class FailingIssuer:
        async def issue(self, received):
            raise RuntimeError("private issuer detail")

    class Owner:
        @asynccontextmanager
        async def fence(self, *args):
            nonlocal calls
            calls += 1
            yield None

    with pytest.raises(artifact_reader.PolicyReadError) as caught:
        asyncio.run(
            api.read_runtime_artifact(
                request,
                issuer=FailingIssuer(),
                verifier=object(),
                owner=Owner(),
                validator=object(),
                audience="artifact-owner",
                clock=lambda: NOW,
            )
        )
    assert caught.value.code == "AUTHENTICATION_INVALID"
    assert calls == 0


def test_caller_dictionary_cannot_bypass_the_issuer() -> None:
    api = __import__(
        "mate_tech_orchestrator.runtime.owner_split",
        fromlist=["read_runtime_artifact"],
    )
    calls = 0

    class Issuer:
        async def issue(self, received):
            nonlocal calls
            calls += 1
            return object()

    with pytest.raises(artifact_reader.PolicyReadError) as caught:
        asyncio.run(
            api.read_runtime_artifact(
                {},
                issuer=Issuer(),
                verifier=object(),
                owner=object(),
                validator=object(),
                audience="artifact-owner",
            )
        )
    assert caught.value.code == "AUTHENTICATION_INVALID"
    assert calls == 0
