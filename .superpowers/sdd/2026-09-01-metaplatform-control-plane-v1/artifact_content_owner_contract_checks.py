"""Schema/descriptor compatibility checks, not live content-owner acceptance."""

from __future__ import annotations

import copy
import hashlib
import json
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

import pytest
from jsonschema import Draft202012Validator, FormatChecker
from mate_kernel.artifact.contracts import ArtifactEnvelope

ROOT = Path(__file__).resolve().parents[3]
SCHEMA = json.loads(
    (
        ROOT / "docs/superpowers/specs/2026-09-07-artifact-content-binding.schema.json"
    ).read_text(encoding="utf-8")
)
PIN = "a" * 64
TENANT = str(UUID(int=1))


def descriptor(raw: bytes) -> dict:
    return {
        "slot": "PRIMARY",
        "content_kind": "POLICY_CASE_EXPECTED",
        "encoding_profile": "policy-content-json-1",
        "content_bytes_digest": hashlib.sha256(raw).hexdigest(),
        "content_schema_digest": PIN,
        "content_length": len(raw),
        "media_type": "application/json",
    }


def envelope(raw: bytes) -> ArtifactEnvelope:
    return ArtifactEnvelope.issue(
        tenant_id=TENANT,
        artifact_id=UUID(int=2),
        run_id=UUID(int=3),
        business_session_id=UUID(int=4),
        work_item_id=UUID(int=5),
        employee_version_digest=PIN,
        ontology_digest=PIN,
        payload={
            "content_profile": "artifact-content-reference-1",
            "contents": [descriptor(raw)],
        },
        evidence_digests=(),
        created_at=datetime(2026, 9, 7, tzinfo=UTC),
        artifact_type="POLICY_CASE_EXPECTED",
    )


@pytest.mark.parametrize(
    "raw",
    [
        b'{"output_document":null}',
        b'{"value":null}',
        b'{"properties":{"value":{"const":null}}}',
        b'{"error_code":null}',
        b'{"value":[null]}',
    ],
)
def test_pinned_bytes_survive_real_legacy_envelope_as_descriptor(raw: bytes) -> None:
    stored = envelope(raw).model_dump(mode="json")["payload"]
    schema = {"$defs": SCHEMA["$defs"], "$ref": "#/$defs/EnvelopePayload"}
    Draft202012Validator(schema).validate(stored)
    assert stored["contents"] == [descriptor(raw)]
    assert "output_document" not in stored


def test_null_and_omitted_byte_pins_do_not_collapse_in_legacy_descriptor_envelope() -> (
    None
):
    assert envelope(b'{"value":null}').digest != envelope(b"{}").digest


def valid_binding() -> dict:
    return {
        "schema_version": "1.0",
        "digest": PIN,
        "tenant_id": TENANT,
        "artifact_id": str(UUID(int=2)),
        "artifact_digest": envelope(b"null").digest,
        "artifact_schema_version": "1.0",
        **descriptor(b"null"),
        "blob_locator": "b" * 64,
        "storage_generation": "generation-1",
        "storage_etag": "opaque-etag",
        "created_at": "2026-09-07T00:00:00Z",
        "retention_until": "2026-10-07T00:00:00Z",
        "legal_hold": False,
        "human_subject_id": str(UUID(int=6)),
        "employee_subject_id": str(UUID(int=7)),
        "run_id": str(UUID(int=3)),
        "lease_id": str(UUID(int=8)),
        "lease_epoch": 1,
        "host_id": str(UUID(int=9)),
        "host_session_id": str(UUID(int=10)),
        "authenticated_context_digest": PIN,
        "command_digest": PIN,
    }


def test_binding_closed_shape_validates_only_structure() -> None:
    Draft202012Validator.check_schema(SCHEMA)
    Draft202012Validator(SCHEMA, format_checker=FormatChecker()).validate(
        valid_binding()
    )


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("raw_bytes", "null"),
        ("blob_locator", "https://caller.invalid/blob"),
        ("content_length", 0),
        ("content_bytes_digest", "wrong"),
        ("media_type", "text/plain"),
        ("encoding_profile", "legacy-artifact-json"),
        ("slot", "BUNDLE_ARCHIVE"),
        ("tenant_id", None),
        ("lease_epoch", 0),
    ],
)
def test_invalid_binding_shape_rejects(key: str, value: object) -> None:
    binding = copy.deepcopy(valid_binding())
    binding[key] = value
    assert not Draft202012Validator(SCHEMA, format_checker=FormatChecker()).is_valid(
        binding
    )


def test_schema_null_constant_fixture_has_required_semantics() -> None:
    schema = json.loads(
        b'{"additionalProperties":false,"properties":{"value":{"const":null}},"required":["value"],"type":"object"}'
    )
    validator = Draft202012Validator(schema)
    assert validator.is_valid({"value": None})
    assert not validator.is_valid({})
    assert not validator.is_valid({"value": "unexpected"})


def slot_descriptors() -> dict[str, dict]:
    primary = descriptor(b"null")
    bundle = {**primary, "content_kind": "POLICY_BUNDLE"}
    archive = {
        **primary,
        "slot": "BUNDLE_ARCHIVE",
        "content_kind": "POLICY_BUNDLE_ARCHIVE",
        "encoding_profile": "opaque-bytes-1",
        "media_type": "application/vnd.opa.bundle",
    }
    return {
        "ordinary": primary,
        "bundle": bundle,
        "archive": archive,
        "wrong-primary": {**primary, "content_kind": "POLICY_BUNDLE_ARCHIVE"},
        "wrong-archive": {**archive, "content_kind": "POLICY_BUNDLE"},
    }


@pytest.mark.parametrize(
    ("slots", "expected"),
    [
        (["ordinary"], True),
        (["archive", "bundle"], True),
        (["archive", "ordinary"], False),
        (["bundle", "archive"], False),
        (["bundle"], False),
        (["archive"], False),
        (["ordinary", "ordinary"], False),
        (["archive", "archive", "bundle"], False),
        (["wrong-primary"], False),
        (["wrong-archive", "bundle"], False),
    ],
    ids=[
        "single-primary",
        "sorted-bundle-pair",
        "archive-with-nonbundle",
        "unsorted-pair",
        "bundle-without-archive",
        "archive-without-primary",
        "duplicate-primary",
        "duplicate-archive",
        "archive-kind-on-primary",
        "bundle-kind-on-archive",
    ],
)
def test_closed_slot_pairing_and_order(slots: list[str], expected: bool) -> None:
    values = slot_descriptors()
    payload = {
        "content_profile": "artifact-content-reference-1",
        "contents": [values[s] for s in slots],
    }
    validator = Draft202012Validator(
        {"$defs": SCHEMA["$defs"], "$ref": "#/$defs/EnvelopePayload"}
    )
    assert validator.is_valid(payload) is expected


def test_content_registry_annotations_bind_exact_interface_ids() -> None:
    registry = json.loads(
        (ROOT / "acceptance/release/v1/interface-registry.yaml").read_text(
            encoding="utf-8"
        )
    )
    interfaces = registry["interfaces"]
    expected = {
        "IF-REST-M03-LIFECYCLE",
        "IF-REST-M12-LIFECYCLE",
        "IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND",
    }
    for key, marker in {
        "digest_strategy": "ArtifactContentBinding1.0",
        "compatibility": "ArtifactContentBinding1.0",
        "contract_test": "artifact_content_owner_contract_checks.py",
        "e2e": "PostgreSQL/SeaweedFS",
    }.items():
        assert {entry["id"] for entry in interfaces if marker in entry[key]} == expected
