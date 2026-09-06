"""TDD coverage for the pure Artifact content validation boundary."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from mate_kernel.artifact.content_contracts import canonical_policy_content_bytes
from mate_kernel.artifact.policy_content import PolicyContentError
from mate_kernel.artifact.policy_content_validation import (
    validate_bundle_archive_bytes,
    validate_policy_content_bytes,
)

TENANT = "00000000-0000-0000-0000-000000000001"
DIGEST = "a" * 64


def policy_document() -> dict[str, object]:
    return {
        "schema_version": "1.0",
        "kind": "POLICY_DOCUMENT",
        "tenant_id": TENANT,
        "language": "rego",
        "source_utf8": "package example",
        "entrypoint": "example/allow",
    }


def test_policy_bytes_must_equal_canonical_encoding_after_schema_decode() -> None:
    document = policy_document()
    wire = canonical_policy_content_bytes(document)

    decoded = validate_policy_content_bytes(wire)

    assert decoded.document["kind"] == "POLICY_DOCUMENT"
    assert decoded.raw_bytes == wire


@pytest.mark.parametrize(
    "wire",
    [
        json.dumps(policy_document(), separators=(",", ":")).encode(),
        canonical_policy_content_bytes(policy_document()).replace(
            b'"source_utf8":"package example"',
            b'"source_utf8":"package example\\u0020"',
        ),
    ],
)
def test_policy_noncanonical_bytes_are_rejected(wire: bytes) -> None:
    with pytest.raises(PolicyContentError, match="policy content rejected") as caught:
        validate_policy_content_bytes(wire)
    assert caught.value.code == "NON_CANONICAL_BYTES"


@pytest.mark.parametrize(
    ("wire", "code"),
    [
        (
            (
                b'{"schema_version":"1.0","kind":"POLICY_DOCUMENT",'
                b'"schema_version":"1.0"}'
            ),
            "DUPLICATE_KEY",
        ),
        (b"\xef\xbb\xbf{}", "BOM_NOT_ALLOWED"),
        (b"\xff", "INVALID_UTF8"),
        (b'{"x":9007199254740992}', "UNSAFE_INTEGER"),
    ],
)
def test_existing_decoder_rejections_remain_fail_closed(
    wire: bytes, code: str
) -> None:
    with pytest.raises(PolicyContentError) as caught:
        validate_policy_content_bytes(wire)
    assert caught.value.code == code


def test_explicit_null_is_canonical_and_omission_is_not_an_equivalent_document() -> None:
    document = {
        "schema_version": "1.0",
        "kind": "POLICY_CASE_EXPECTED",
        "tenant_id": TENANT,
        "output_document": None,
    }
    wire = canonical_policy_content_bytes(document)

    assert validate_policy_content_bytes(wire).document["output_document"] is None
    with pytest.raises(PolicyContentError):
        validate_policy_content_bytes(wire.replace(b'"output_document":null', b""))


def test_remote_schema_reference_is_rejected_after_decode() -> None:
    document = {
        "schema_version": "1.0",
        "kind": "POLICY_INPUT_SCHEMA",
        "tenant_id": TENANT,
        "dialect": "https://json-schema.org/draft/2020-12/schema",
        "schema_document": {"$ref": "https://example.invalid/schema.json"},
    }
    wire = canonical_policy_content_bytes(document)

    with pytest.raises(PolicyContentError) as caught:
        validate_policy_content_bytes(wire)
    assert caught.value.code == "SCHEMA_REMOTE_REFERENCE"


def test_bundle_archive_bytes_are_opaque_and_never_json_canonicalized() -> None:
    wire = b'{"z":1,"a":null} '

    assert validate_bundle_archive_bytes(wire) == wire
    assert validate_bundle_archive_bytes(b"\xff\x00archive") == b"\xff\x00archive"
