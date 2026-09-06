"""Pure descriptor conformance; no content codec, owner or storage acceptance."""

from __future__ import annotations

import importlib
import importlib.util
import json
import sys
from dataclasses import FrozenInstanceError
from datetime import UTC, datetime
from hashlib import sha256
from pathlib import Path
from typing import Any
from uuid import UUID

import pytest
from jsonschema import Draft202012Validator

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from mate_kernel.artifact.contracts import ArtifactEnvelope, canonical_json_bytes

ROOT = Path(__file__).resolve().parents[4]
SCHEMA = json.loads(
    (
        ROOT / "docs/superpowers/specs/2026-09-07-artifact-content-binding.schema.json"
    ).read_text(encoding="utf-8")
)
DESCRIPTOR = {
    "slot": "PRIMARY",
    "content_kind": "POLICY_CASE_EXPECTED",
    "encoding_profile": "policy-content-json-1",
    "content_bytes_digest": sha256(b'{"value":null}').hexdigest(),
    "content_schema_digest": sha256(b'{"type":"object"}').hexdigest(),
    "content_length": 14,
    "media_type": "application/json",
}


def api() -> Any:
    name = "mate_kernel.artifact.content_contracts"
    assert importlib.util.find_spec(name) is not None, (
        "content descriptor codec is absent"
    )
    return importlib.import_module(name)


def archive() -> dict[str, object]:
    return {
        **DESCRIPTOR,
        "slot": "BUNDLE_ARCHIVE",
        "content_kind": "POLICY_BUNDLE_ARCHIVE",
        "encoding_profile": "opaque-bytes-1",
        "media_type": "application/vnd.opa.bundle",
    }


def json_wire(value: object) -> bytes:
    return json.dumps(value, sort_keys=True, separators=(",", ":")).encode()


def validator(target: str) -> Draft202012Validator:
    return Draft202012Validator({"$ref": f"#/$defs/{target}", "$defs": SCHEMA["$defs"]})


def test_descriptor_roundtrip_has_exact_metadata_and_stable_bytes() -> None:
    codec = api()
    descriptor = codec.ContentDescriptor1.from_mapping(DESCRIPTOR)
    expected = (
        b'{"content_bytes_digest":"'
        + str(DESCRIPTOR["content_bytes_digest"]).encode()
        + b'","content_kind":"POLICY_CASE_EXPECTED","content_length":14,'
        + b'"content_schema_digest":"'
        + str(DESCRIPTOR["content_schema_digest"]).encode()
        + b'","encoding_profile":"policy-content-json-1",'
        + b'"media_type":"application/json","slot":"PRIMARY"}'
    )
    assert descriptor.to_bytes() == expected
    assert descriptor.to_mapping() == DESCRIPTOR
    assert codec.ContentDescriptor1.from_bytes(expected) == descriptor
    assert (
        codec.ContentDescriptor1.from_mapping(dict(reversed(list(DESCRIPTOR.items()))))
        == descriptor
    )
    validator("ContentDescriptor").validate(descriptor.to_mapping())


def test_descriptor_is_immutable_and_does_not_retain_mutable_input() -> None:
    source = dict(DESCRIPTOR)
    descriptor = api().ContentDescriptor1.from_mapping(source)
    source["content_length"] = 9
    exported = descriptor.to_mapping()
    exported["content_length"] = 9
    assert descriptor.content_length == 14
    with pytest.raises(FrozenInstanceError):
        descriptor.content_length = 9


@pytest.mark.parametrize("field", list(DESCRIPTOR))
@pytest.mark.parametrize("mode", ["missing", "null"])
def test_every_descriptor_field_is_required_and_nonnull(field: str, mode: str) -> None:
    source: dict[str, object] = dict(DESCRIPTOR)
    if mode == "missing":
        del source[field]
    else:
        source[field] = None
    with pytest.raises(ValueError):
        api().ContentDescriptor1.from_mapping(source)


@pytest.mark.parametrize(
    "field", ["binding_digest", "withdrawn", "authorized", "receipt", "raw_content"]
)
def test_authority_and_content_fields_cannot_enter_descriptor(field: str) -> None:
    with pytest.raises(ValueError):
        api().ContentDescriptor1.from_mapping({**DESCRIPTOR, field: None})


@pytest.mark.parametrize(
    "field,value",
    [
        ("content_bytes_digest", "A" * 64),
        ("content_bytes_digest", "a" * 63),
        ("content_schema_digest", "g" * 64),
        ("content_schema_digest", "a" * 64 + "\n"),
        ("content_length", 0),
        ("content_length", -1),
        ("content_length", True),
        ("content_length", "14"),
        ("content_length", 14.0),
        ("content_length", 8388609),
        ("slot", "LATEST"),
        ("content_kind", "POLICY_BUNDLE_ARCHIVE"),
        ("content_kind", "OTHER"),
        ("encoding_profile", "opaque-bytes-1"),
        ("media_type", "application/vnd.opa.bundle"),
    ],
)
def test_descriptor_rejects_invalid_types_pins_and_slot_pairings(
    field: str, value: object
) -> None:
    with pytest.raises(ValueError):
        api().ContentDescriptor1.from_mapping({**DESCRIPTOR, field: value})


def test_archive_has_opaque_profile_and_separate_size_limit() -> None:
    codec = api()
    descriptor = codec.ContentDescriptor1.from_mapping(
        {**archive(), "content_length": 67108864}
    )
    validator("ContentDescriptor").validate(descriptor.to_mapping())
    for update in (
        {"content_length": 67108865},
        {"content_kind": "POLICY_BUNDLE"},
        {"encoding_profile": "policy-content-json-1"},
        {"media_type": "application/json"},
    ):
        with pytest.raises(ValueError):
            codec.ContentDescriptor1.from_mapping({**archive(), **update})


@pytest.mark.parametrize(
    "wire",
    [
        b'{"slot":"PRIMARY","slot":"PRIMARY"}',
        b"\xef\xbb\xbf{}",
        b"\xff",
        b'{"bad":"\\ud800"}',
        b'{"bad":NaN}',
        b"[]",
        b"null",
        b"{}",
        json_wire(DESCRIPTOR) + b"\n",
        json_wire(DESCRIPTOR).replace(b":14", b":14.0"),
        json_wire(DESCRIPTOR).replace(b"PRIMARY", b"\\u0050RIMARY"),
        json_wire(DESCRIPTOR).replace(
            b'"slot":"PRIMARY"', b'"slot":"PRIMARY","slot":"PRIMARY"'
        ),
    ],
)
def test_wire_requires_strict_canonical_closed_json(wire: bytes) -> None:
    with pytest.raises(ValueError):
        api().ContentDescriptor1.from_bytes(wire)


def test_reference_roundtrip_conforms_to_closed_envelope_payload_schema() -> None:
    codec = api()
    descriptor = codec.ContentDescriptor1.from_mapping(DESCRIPTOR)
    reference = codec.ArtifactContentReference1(contents=(descriptor,))
    assert reference.to_mapping() == {
        "content_profile": "artifact-content-reference-1",
        "contents": [DESCRIPTOR],
    }
    validator("EnvelopePayload").validate(reference.to_mapping())
    assert codec.ArtifactContentReference1.from_bytes(reference.to_bytes()) == reference
    with pytest.raises(FrozenInstanceError):
        reference.contents = ()


def test_bundle_reference_requires_archive_first_and_bundle_primary_second() -> None:
    codec = api()
    primary = {**DESCRIPTOR, "content_kind": "POLICY_BUNDLE"}
    reference = codec.ArtifactContentReference1.from_mapping(
        {
            "content_profile": "artifact-content-reference-1",
            "contents": [archive(), primary],
        }
    )
    validator("EnvelopePayload").validate(reference.to_mapping())
    assert codec.ArtifactContentReference1.from_bytes(reference.to_bytes()) == reference


@pytest.mark.parametrize(
    "contents",
    [
        [],
        [archive()],
        [DESCRIPTOR, DESCRIPTOR],
        [archive(), DESCRIPTOR],
        [{**DESCRIPTOR, "content_kind": "POLICY_BUNDLE"}],
        [{**DESCRIPTOR, "content_kind": "POLICY_BUNDLE"}, archive()],
        [archive(), {**DESCRIPTOR, "content_kind": "POLICY_BUNDLE"}, archive()],
    ],
)
def test_reference_rejects_missing_duplicate_or_misordered_slots(
    contents: list[object],
) -> None:
    with pytest.raises(ValueError):
        api().ArtifactContentReference1.from_mapping(
            {
                "content_profile": "artifact-content-reference-1",
                "contents": contents,
            }
        )


@pytest.mark.parametrize(
    "update",
    [
        {"content_profile": None},
        {"content_profile": "legacy"},
        {"contents": None},
        {"binding_digest": "a" * 64},
    ],
)
def test_reference_fields_are_closed(update: dict[str, object]) -> None:
    with pytest.raises(ValueError):
        api().ArtifactContentReference1.from_mapping(
            {
                "content_profile": "artifact-content-reference-1",
                "contents": [DESCRIPTOR],
                **update,
            }
        )


def test_exact_bytes_schema_and_media_pins_are_checked_without_domain_prefix() -> None:
    descriptor = api().ContentDescriptor1.from_mapping(DESCRIPTOR)
    descriptor.verify_pins(
        b'{"value":null}',
        schema_bytes=b'{"type":"object"}',
        media_type="application/json",
    )
    for content, schema, media in (
        (b'{"value":true}', b'{"type":"object"}', "application/json"),
        (b'{"value":null} ', b'{"type":"object"}', "application/json"),
        (b'{"value":null}', b'{"type":"object"} ', "application/json"),
        (b'{"value":null}', b'{"type":"object"}', "application/json;charset=utf-8"),
    ):
        with pytest.raises(ValueError):
            descriptor.verify_pins(content, schema_bytes=schema, media_type=media)


def envelope(payload: object) -> ArtifactEnvelope:
    return ArtifactEnvelope.issue(
        tenant_id=str(UUID(int=1)),
        artifact_id=UUID(int=2),
        run_id=UUID(int=3),
        business_session_id=UUID(int=4),
        work_item_id=UUID(int=5),
        employee_version_digest="a" * 64,
        ontology_digest="a" * 64,
        payload=payload,
        evidence_digests=(),
        created_at=datetime(2026, 9, 7, tzinfo=UTC),
    )


def test_null_versus_omitted_bytes_remain_distinct_through_descriptor_envelope() -> (
    None
):
    codec = api()
    contents = [b'{"value":null}', b"{}"]
    references = [
        codec.ArtifactContentReference1(
            contents=(
                codec.ContentDescriptor1.from_mapping(
                    {
                        **DESCRIPTOR,
                        "content_bytes_digest": sha256(content).hexdigest(),
                        "content_length": len(content),
                    }
                ),
            )
        )
        for content in contents
    ]
    assert references[0].to_bytes() != references[1].to_bytes()
    sealed = [envelope(reference.to_mapping()) for reference in references]
    assert sealed[0].digest != sealed[1].digest
    assert sealed[0].model_dump(mode="json")["payload"] == references[0].to_mapping()
    # Legacy semantics remain explicitly different and unchanged.
    assert canonical_json_bytes({"value": None}) == b"{}"
    assert envelope({"value": None}).digest == envelope({}).digest
