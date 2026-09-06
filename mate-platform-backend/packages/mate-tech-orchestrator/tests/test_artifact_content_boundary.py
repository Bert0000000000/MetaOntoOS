"""TDD tests for the fail-closed Artifact content owner boundary."""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime
from hashlib import sha256
from uuid import UUID

import pytest
from mate_kernel.artifact.content_contracts import (
    ArtifactContentReference1,
    ContentDescriptor1,
    canonical_policy_content_bytes,
)
from mate_kernel.artifact.contracts import ArtifactEnvelope
from mate_kernel.artifact.policy_content import SCHEMA_SHA256, PolicyContentError
from mate_tech_orchestrator.runtime.artifact_reader import (
    OwnerArtifactMaterial1,
    StoredPolicyContent1,
)

U = UUID("10000000-0000-0000-0000-000000000001")
DIGEST = "a" * 64
NOW = "2026-09-07T00:00:00Z"


def _material(raw: bytes, *, kind: str, profile: str) -> OwnerArtifactMaterial1:
    if profile == "opaque-bytes-1":
        archive = ContentDescriptor1(
            "BUNDLE_ARCHIVE",
            "POLICY_BUNDLE_ARCHIVE",
            "opaque-bytes-1",
            sha256(raw).hexdigest(),
            sha256(b"schema").hexdigest(),
            len(raw),
            "application/vnd.opa.bundle",
        )
        manifest = canonical_policy_content_bytes(
            {
                "schema_version": "1.0",
                "kind": "POLICY_BUNDLE",
                "tenant_id": str(U),
                "media_type": "application/vnd.opa.bundle",
                "blob_digest": archive.content_bytes_digest,
                "manifest_revision": DIGEST,
                "entrypoint": "example/allow",
                "document_digest": DIGEST,
                "input_schema_digest": DIGEST,
            }
        )
        primary = ContentDescriptor1(
            "PRIMARY",
            "POLICY_BUNDLE",
            "policy-content-json-1",
            sha256(manifest).hexdigest(),
            SCHEMA_SHA256,
            len(manifest),
            "application/json",
        )
        descriptors = (archive, primary)
        contents = (
            StoredPolicyContent1(archive, raw, b"schema", archive.media_type),
            StoredPolicyContent1(primary, manifest, b"schema", primary.media_type),
        )
    else:
        descriptor = ContentDescriptor1(
            "PRIMARY",
            kind,
            profile,
            sha256(raw).hexdigest(),
            SCHEMA_SHA256,
            len(raw),
            "application/json",
        )
        descriptors = (descriptor,)
        contents = (StoredPolicyContent1(descriptor, raw, b"schema", descriptor.media_type),)
    envelope = ArtifactEnvelope.issue(
        tenant_id=str(U),
        artifact_id=U,
        run_id=U,
        business_session_id=U,
        work_item_id=U,
        employee_version_digest=DIGEST,
        ontology_digest=DIGEST,
        payload=ArtifactContentReference1(descriptors).to_mapping(),
        evidence_digests=(),
        created_at=datetime(2026, 9, 7, tzinfo=UTC),
    )
    return OwnerArtifactMaterial1(
        envelope,
        contents,
    )


def test_pinned_validator_accepts_canonical_policy_bytes() -> None:
    from mate_tech_orchestrator.runtime.artifact_content import (
        PinnedPolicyContentValidator1,
    )

    raw = canonical_policy_content_bytes(
        {
            "schema_version": "1.0",
            "kind": "POLICY_DOCUMENT",
            "tenant_id": str(U),
            "language": "rego",
            "source_utf8": "package example",
            "entrypoint": "example/allow",
        }
    )
    asyncio.run(
        PinnedPolicyContentValidator1().validate(
            _material(raw, kind="POLICY_DOCUMENT", profile="policy-content-json-1")
        )
    )


def test_pinned_validator_rejects_noncanonical_policy_bytes() -> None:
    from mate_tech_orchestrator.runtime.artifact_content import (
        PinnedPolicyContentValidator1,
    )

    raw = b'{"schema_version":"1.0","kind":"POLICY_DOCUMENT"}'
    with pytest.raises(PolicyContentError):
        asyncio.run(
            PinnedPolicyContentValidator1().validate(
                _material(raw, kind="POLICY_DOCUMENT", profile="policy-content-json-1")
            )
        )


def test_pinned_validator_keeps_bundle_archive_opaque() -> None:
    from mate_tech_orchestrator.runtime.artifact_content import (
        PinnedPolicyContentValidator1,
    )

    raw = b"not-json\x00archive"
    asyncio.run(
        PinnedPolicyContentValidator1().validate(
            _material(raw, kind="POLICY_BUNDLE_ARCHIVE", profile="opaque-bytes-1")
        )
    )


def test_pinned_validator_rejects_bundle_manifest_archive_digest_mismatch() -> None:
    from mate_tech_orchestrator.runtime.artifact_content import (
        PinnedPolicyContentValidator1,
    )

    raw = b"not-json\x00archive"
    material = _material(raw, kind="POLICY_BUNDLE_ARCHIVE", profile="opaque-bytes-1")
    primary = material.contents[1]
    document = {
        "schema_version": "1.0",
        "kind": "POLICY_BUNDLE",
        "tenant_id": str(U),
        "media_type": "application/vnd.opa.bundle",
        "blob_digest": DIGEST,
        "manifest_revision": DIGEST,
        "entrypoint": "example/allow",
        "document_digest": DIGEST,
        "input_schema_digest": DIGEST,
    }
    bad_manifest = canonical_policy_content_bytes(document)
    bad_primary = StoredPolicyContent1(
        primary.descriptor,
        bad_manifest,
        primary.schema_bytes,
        primary.media_type,
    )
    bad_material = OwnerArtifactMaterial1(
        material.envelope,
        (material.contents[0], bad_primary),
    )
    with pytest.raises(PolicyContentError, match="policy content rejected") as caught:
        asyncio.run(PinnedPolicyContentValidator1().validate(bad_material))
    assert caught.value.code == "BUNDLE_ARCHIVE_PIN_MISMATCH"

def test_read_boundary_fails_closed_without_real_owner() -> None:
    from mate_tech_orchestrator.runtime.artifact_content import (
        ArtifactContentOwnerUnavailable,
        read_policy_bundle,
        read_policy_content,
    )

    assert ArtifactContentOwnerUnavailable.code == "ARTIFACT_OWNER_UNAVAILABLE"
    with pytest.raises(ArtifactContentOwnerUnavailable):
        asyncio.run(
            read_policy_content(
                None, None, None, owner=None, audience="artifact-owner"
            )
        )
    with pytest.raises(ArtifactContentOwnerUnavailable):
        asyncio.run(
            read_policy_bundle(
                None, None, None, owner=None, audience="artifact-owner"
            )
        )
