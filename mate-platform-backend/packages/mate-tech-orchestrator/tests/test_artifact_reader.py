"""Reader boundary tests; owner/identity/content-validator ports are fixtures.

These are not live owner, signature, schema-engine, storage or DB acceptance.
"""

from __future__ import annotations

import asyncio
import importlib
import importlib.util
import warnings
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from uuid import UUID

import pytest
from mate_kernel.artifact.content_contracts import (
    ArtifactContentReference1,
    ContentDescriptor1,
)
from mate_kernel.artifact.contracts import ArtifactEnvelope

NOW = datetime(2026, 9, 7, tzinfo=UTC)
U = UUID("10000000-0000-0000-0000-000000000001")
D = "a" * 64
BODY = b'{"value":null}'
SCHEMA = b'{"type":"object"}'


def test_reader_boundary_is_available():
    assert (
        importlib.util.find_spec("mate_tech_orchestrator.runtime.artifact_reader")
        is not None
    )


@pytest.fixture
def api():
    name = "mate_tech_orchestrator.runtime.artifact_reader"
    assert importlib.util.find_spec(name) is not None, (
        "authorized reader boundary missing"
    )
    return importlib.import_module(name)


@pytest.fixture
def case(api):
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
        employee_version_digest=D,
        ontology_digest=D,
        payload=ArtifactContentReference1((descriptor,)).to_mapping(),
        evidence_digests=(),
        created_at=NOW,
    )
    selector = api.ArtifactSelector1(
        tenant_id=U,
        artifact_digest=envelope.digest,
        artifact_schema_version="1.0",
        content_kind="POLICY_DOCUMENT",
        content_bytes_digest=descriptor.content_bytes_digest,
        content_schema_digest=descriptor.content_schema_digest,
    )
    ref = api.PolicyReference1(resource_id=U, version=1, digest=D)
    actor = api.PolicyActorBindings1(
        issuer_id="issuer",
        key_id="key",
        audience="artifact-owner",
        service_instance_id="attestor",
        transport_binding_digest=D,
        tenant_id=U,
        human_subject_id=U,
        employee_subject_id=U,
        correlation_id=U,
        run_id=U,
        lease_id=U,
        lease_epoch=1,
        host_id=U,
        host_session_id=U,
        assignment_digest=D,
        runtime_policy_digest=D,
        authorization_digest=D,
        source_digest=D,
        policy_watermark=1,
        relationship_watermark=2,
        revocation_watermark=3,
        candidate_ref=ref,
        profile_ref=ref,
        selector_digest=selector.digest,
        purpose=api.PolicyReadPurpose.TEST_DOCUMENT,
        issued_at=NOW,
        not_before=NOW,
        authentication_expires_at=NOW + timedelta(minutes=5),
        expires_at=NOW + timedelta(minutes=1),
        nonce="nonce",
    )

    class Identity:
        async def verify(self, proof):
            assert proof is proof_handle
            return actor

    proof_handle = object()
    context = asyncio.run(
        api.verify_policy_actor(
            proof_handle, Identity(), audience="artifact-owner", clock=lambda: NOW
        )
    )

    class Session:
        snapshots = 0
        released = False
        failure = None
        now = NOW
        current = actor
        material = api.OwnerArtifactMaterial1(
            envelope,
            (api.StoredPolicyContent1(descriptor, BODY, SCHEMA, "application/json"),),
        )

        async def recheck(self, at):
            self.snapshots += 1
            assert not self.released
            if self.failure:
                raise self.failure
            return api.OwnerReadState1(
                self.current,
                selector,
                api.PolicyReadPurpose.TEST_DOCUMENT,
                NOW + timedelta(seconds=45),
            )

        async def read(self):
            return self.material

    session = Session()

    class Owner:
        @asynccontextmanager
        async def fence(self, selected, purpose, verified):
            assert selected == selector and verified is context
            try:
                yield session
            finally:
                session.released = True

    class Validator:
        async def validate(self, material):
            assert material is session.material

    return api, selector, context, session, Owner(), Validator()


def read(case):
    api, selector, context, session, owner, validator = case
    return asyncio.run(
        api.read_policy_artifact(
            selector,
            api.PolicyReadPurpose.TEST_DOCUMENT,
            context,
            owner=owner,
            validator=validator,
            audience="artifact-owner",
            clock=lambda: session.now,
        )
    )


def test_returns_exact_bytes_only_after_owner_recheck(case):
    result = read(case)
    assert result.content_bytes == BODY
    assert result.authorized_at == NOW and result.expires_at == NOW + timedelta(
        seconds=45
    )
    assert case[3].snapshots == 2 and case[3].released


@pytest.mark.parametrize(
    "field,value",
    [
        ("tenant_id", UUID(int=2)),
        ("human_subject_id", UUID(int=2)),
        ("employee_subject_id", UUID(int=2)),
        ("run_id", UUID(int=2)),
        ("lease_id", UUID(int=2)),
        ("lease_epoch", 2),
        ("host_id", UUID(int=2)),
        ("host_session_id", UUID(int=2)),
        ("audience", "other-owner"),
        ("issuer_id", "other-issuer"),
        ("key_id", "other-key"),
        ("service_instance_id", "other-service"),
        ("transport_binding_digest", "b" * 64),
        ("assignment_digest", "b" * 64),
        ("runtime_policy_digest", "b" * 64),
        ("authorization_digest", "b" * 64),
        ("source_digest", "b" * 64),
        ("policy_watermark", 2),
        ("relationship_watermark", 3),
        ("revocation_watermark", 4),
        ("selector_digest", "b" * 64),
        ("nonce", "other-nonce"),
    ],
)
def test_rejects_each_changed_current_actor_fence(case, field, value):
    actor = case[3].current
    case[3].current = type(actor).model_validate({**actor.model_dump(), field: value})
    with pytest.raises(case[0].PolicyReadError):
        read(case)


@pytest.mark.parametrize("change", ["bytes", "schema", "media", "envelope", "legacy"])
def test_rejects_content_or_envelope_pin_change(case, change):
    api, _, _, session, _, _ = case
    material = session.material
    content = material.contents[0]
    if change == "bytes":
        content = replace(content, content_bytes=b"{}")
    if change == "schema":
        content = replace(content, schema_bytes=b"{}")
    if change == "media":
        content = replace(content, media_type="text/plain")
    envelope = material.envelope
    if change in {"envelope", "legacy"}:
        envelope = ArtifactEnvelope.issue(
            tenant_id=str(U),
            artifact_id=UUID(int=2),
            run_id=U,
            business_session_id=U,
            work_item_id=U,
            employee_version_digest=D,
            ontology_digest=D,
            payload={} if change == "legacy" else envelope.payload,
            evidence_digests=(),
            created_at=NOW,
        )
    session.material = api.OwnerArtifactMaterial1(envelope, (content,))
    with pytest.raises(api.PolicyReadError) as caught:
        read(case)
    assert caught.value.code == "ARTIFACT_PIN_MISMATCH"


def test_revocation_during_validation_prevents_return(case):
    api, selector, context, session, owner, _ = case

    class Validator:
        async def validate(self, material):
            session.failure = api.PolicyReadError("AUTHORIZATION_DENIED")

    with pytest.raises(api.PolicyReadError) as caught:
        read((api, selector, context, session, owner, Validator()))
    assert caught.value.code == "AUTHORIZATION_DENIED"


def test_expiry_during_validation_prevents_return(case):
    api, selector, context, session, owner, _ = case

    class Validator:
        async def validate(self, material):
            session.now = NOW + timedelta(minutes=1)

    with pytest.raises(api.PolicyReadError) as caught:
        read((api, selector, context, session, owner, Validator()))
    assert caught.value.code == "AUTHENTICATION_EXPIRED"


def test_untrusted_transport_error_is_sanitized(case):
    case[3].failure = RuntimeError("secret locator")
    with pytest.raises(case[0].PolicyReadError) as caught:
        read(case)
    assert str(caught.value) == "ARTIFACT_NOT_AVAILABLE"
    assert caught.value.__cause__ is None


def test_missing_and_cross_tenant_have_same_error(case):
    api, selector, context, session, owner, validator = case
    selector = type(selector).model_validate(
        {**selector.model_dump(), "tenant_id": UUID(int=2)}
    )
    with pytest.raises(api.PolicyReadError) as caught:
        read((api, selector, context, session, owner, validator))
    assert caught.value.code == "ARTIFACT_NOT_AVAILABLE" and session.snapshots == 0


def test_purpose_downgrade_rejects_before_transport(case):
    api, selector, context, session, owner, validator = case
    with pytest.raises(api.PolicyReadError) as caught:
        asyncio.run(
            api.read_policy_artifact(
                selector,
                api.PolicyReadPurpose.TEST_CASE,
                context,
                owner=owner,
                validator=validator,
                audience="artifact-owner",
                clock=lambda: NOW,
            )
        )
    assert caught.value.code == "TEST_SELECTION_DENIED" and session.snapshots == 0


def test_verified_context_has_no_public_constructor(case):
    with pytest.raises(TypeError):
        case[0].VerifiedPolicyActor1(case[3].current)


def test_content_validator_failure_does_not_return(case):
    api, selector, context, session, owner, _ = case

    class Validator:
        async def validate(self, material):
            raise ValueError("private content")

    with pytest.raises(api.PolicyReadError) as caught:
        read((api, selector, context, session, owner, Validator()))
    assert caught.value.code == "CONTENT_SCHEMA_INVALID"


def test_selector_rejects_caller_locator(case):
    selector = case[1]
    with pytest.raises(ValueError):
        type(selector).model_validate(
            {**selector.model_dump(), "locator": "chosen/key"}
        )


def test_unknown_owner_error_code_cannot_leak_details(case):
    case[3].failure = case[0].PolicyReadError("secret storage response")
    with pytest.raises(case[0].PolicyReadError) as caught:
        read(case)
    assert str(caught.value) == "ARTIFACT_NOT_AVAILABLE"


def test_owner_cannot_suppress_a_validation_failure(case):
    api, selector, context, session, _, validator = case

    class SuppressingOwner:
        @asynccontextmanager
        async def fence(self, *args):
            try:
                yield session
            except api.PolicyReadError:
                pass

    session.material = replace(session.material, contents=())
    with pytest.raises(api.PolicyReadError):
        read((api, selector, context, session, SuppressingOwner(), validator))


def test_private_content_is_not_in_dataclass_repr(case):
    assert "value" not in repr(case[3].material)
    assert "value" not in repr(read(case))


def test_owner_expiry_after_final_recheck_denies(case):
    api, _selector, _context, session, _owner, _validator = case
    original = session.recheck

    async def recheck(at):
        result = await original(at)
        if session.snapshots == 2:
            session.now = NOW + timedelta(seconds=45)
        return result

    session.recheck = recheck
    with pytest.raises(api.PolicyReadError) as caught:
        read(case)
    assert caught.value.code == "ARTIFACT_NOT_AVAILABLE"


def test_revocation_after_final_recheck_wait_denies(case):
    api, _selector, _context, session, _owner, _validator = case
    original = session.recheck

    async def recheck(at):
        result = await original(at)
        if session.snapshots == 2:
            session.now = NOW + timedelta(minutes=1)
        return result

    session.recheck = recheck
    with pytest.raises(api.PolicyReadError) as caught:
        read(case)
    assert caught.value.code == "AUTHENTICATION_EXPIRED"


@pytest.mark.parametrize("field", ["candidate_ref", "profile_ref"])
def test_changed_candidate_or_profile_denies(case, field):
    actor = case[3].current
    data = actor.model_dump()
    data[field]["version"] = 2
    case[3].current = type(actor).model_validate(data)
    with pytest.raises(case[0].PolicyReadError):
        read(case)


def test_retry_is_not_cached_after_owner_revocation(case):
    read(case)
    case[3].released = False
    case[3].failure = case[0].PolicyReadError("ARTIFACT_NOT_AVAILABLE")
    with pytest.raises(case[0].PolicyReadError):
        read(case)


def test_future_signed_actor_rejects_before_owner_read(case):
    api, _selector, _context, session, _owner, _validator = case
    session.now = NOW - timedelta(seconds=1)
    with pytest.raises(api.PolicyReadError) as caught:
        read(case)
    assert caught.value.code == "AUTHENTICATION_INVALID" and session.snapshots == 0


def test_request_dictionary_is_not_a_verified_actor(case):
    api, selector, context, session, owner, validator = case
    with pytest.raises(api.PolicyReadError) as caught:
        read((api, selector, context.bindings.model_dump(), session, owner, validator))
    assert caught.value.code == "AUTHENTICATION_INVALID"


def test_cancellation_propagates_and_releases_fence(case):
    api, selector, context, session, owner, _ = case

    class Validator:
        async def validate(self, material):
            raise asyncio.CancelledError()

    with pytest.raises(asyncio.CancelledError):
        read((api, selector, context, session, owner, Validator()))
    assert session.released


def test_timeout_returns_no_partial_bytes(case):
    api, selector, context, session, owner, _ = case

    class Validator:
        async def validate(self, material):
            await asyncio.Event().wait()

    with pytest.raises(api.PolicyReadError) as caught:
        asyncio.run(
            api.read_policy_artifact(
                selector,
                api.PolicyReadPurpose.TEST_DOCUMENT,
                context,
                owner=owner,
                validator=Validator(),
                audience="artifact-owner",
                clock=lambda: NOW,
                timeout_seconds=0.01,
            )
        )
    assert caught.value.code == "ARTIFACT_NOT_AVAILABLE" and session.released


@pytest.mark.parametrize("archive_read", [False, True])
@pytest.mark.parametrize("broken_slot", [None, "archive", "manifest"])
def test_bundle_uses_exact_owner_slots_and_checks_both(case, archive_read, broken_slot):
    api, _, _, session, _, validator = case
    archive = b"test archive bytes; archive validation is a separate mandatory port"
    manifest = b'{"blob_digest":"' + sha256(archive).hexdigest().encode() + b'"}'
    archive_descriptor = ContentDescriptor1(
        "BUNDLE_ARCHIVE",
        "POLICY_BUNDLE_ARCHIVE",
        "opaque-bytes-1",
        sha256(archive).hexdigest(),
        sha256(SCHEMA).hexdigest(),
        len(archive),
        "application/vnd.opa.bundle",
    )
    primary = ContentDescriptor1(
        "PRIMARY",
        "POLICY_BUNDLE",
        "policy-content-json-1",
        sha256(manifest).hexdigest(),
        sha256(SCHEMA).hexdigest(),
        len(manifest),
        "application/json",
    )
    envelope = ArtifactEnvelope.issue(
        tenant_id=str(U),
        artifact_id=U,
        run_id=U,
        business_session_id=U,
        work_item_id=U,
        employee_version_digest=D,
        ontology_digest=D,
        payload=ArtifactContentReference1((archive_descriptor, primary)).to_mapping(),
        evidence_digests=(),
        created_at=NOW,
    )
    selector = api.ArtifactSelector1(
        tenant_id=U,
        artifact_digest=envelope.digest,
        artifact_schema_version="1.0",
        content_kind="POLICY_BUNDLE",
        content_bytes_digest=primary.content_bytes_digest,
        content_schema_digest=primary.content_schema_digest,
    )
    purpose = (
        api.PolicyReadPurpose.TEST_BUNDLE_ARCHIVE
        if archive_read
        else api.PolicyReadPurpose.TEST_BUNDLE
    )
    actor = type(session.current).model_validate(
        {
            **session.current.model_dump(),
            "purpose": purpose,
            "selector_digest": selector.digest,
        }
    )

    class Identity:
        async def verify(self, proof):
            return actor

    context = asyncio.run(
        api.verify_policy_actor(
            object(), Identity(), audience="artifact-owner", clock=lambda: NOW
        )
    )
    session.material = api.OwnerArtifactMaterial1(
        envelope,
        (
            api.StoredPolicyContent1(
                archive_descriptor,
                b"corrupt" if broken_slot == "archive" else archive,
                SCHEMA,
                "application/vnd.opa.bundle",
            ),
            api.StoredPolicyContent1(
                primary,
                b"{}" if broken_slot == "manifest" else manifest,
                SCHEMA,
                "application/json",
            ),
        ),
    )

    class Owner:
        @asynccontextmanager
        async def fence(self, selected, selected_purpose, verified):
            assert (
                selected == selector
                and selected_purpose == purpose
                and verified is context
            )
            yield session

    async def recheck(at):
        return api.OwnerReadState1(
            actor, selector, purpose, NOW + timedelta(seconds=45)
        )

    session.recheck = recheck

    async def invoke():
        return await api.read_policy_artifact(
            selector,
            purpose,
            context,
            owner=Owner(),
            validator=validator,
            audience="artifact-owner",
            clock=lambda: NOW,
        )

    if broken_slot:
        with pytest.raises(api.PolicyReadError) as caught:
            asyncio.run(invoke())
        assert caught.value.code == "ARTIFACT_PIN_MISMATCH"
    else:
        assert asyncio.run(invoke()).content_bytes == (
            archive if archive_read else manifest
        )


@pytest.mark.parametrize(
    "field", ["content_bytes_digest", "content_schema_digest", "artifact_digest"]
)
def test_selector_substitution_denied_before_read(case, field):
    api, selector, context, session, owner, validator = case
    changed = type(selector).model_validate({**selector.model_dump(), field: "b" * 64})
    with pytest.raises(api.PolicyReadError) as caught:
        read((api, changed, context, session, owner, validator))
    assert caught.value.code == "TEST_SELECTION_DENIED" and session.snapshots == 0


@pytest.mark.parametrize("change", ["unsigned", "expired", "audience", "exception"])
def test_identity_adapter_output_requires_valid_signed_shape(case, change):
    api = case[0]
    data = case[3].current.model_dump()
    if change == "unsigned":
        data.pop("authentication_expires_at")
    if change == "expired":
        data["expires_at"] = NOW
    if change == "audience":
        data["audience"] = "wrong-owner"

    class Identity:
        async def verify(self, proof):
            if change == "exception":
                raise ValueError("private signature")
            return api.PolicyActorBindings1.model_construct(**data)

    with pytest.raises(api.PolicyReadError):
        asyncio.run(
            api.verify_policy_actor(
                object(), Identity(), audience="artifact-owner", clock=lambda: NOW
            )
        )


def test_malformed_identity_never_emits_serializer_warnings(case):
    api = case[0]

    class Identity:
        async def verify(self, proof):
            return api.PolicyActorBindings1.model_construct(
                **case[3].current.model_dump()
            )

    with (
        warnings.catch_warnings(record=True) as observed,
        pytest.raises(api.PolicyReadError),
    ):
        asyncio.run(
            api.verify_policy_actor(
                object(), Identity(), audience="artifact-owner", clock=lambda: NOW
            )
        )
    assert observed == []
