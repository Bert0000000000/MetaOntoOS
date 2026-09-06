"""Strict policy-content-json-1 decoding and schema validation."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from mate_kernel.artifact.policy_content import (
    MAX_POLICY_CONTENT_BYTES,
    PolicyContentError,
    decode_policy_content,
)

TENANT = "00000000-0000-0000-0000-000000000001"
DIGEST = "a" * 64


def wire(value: object) -> bytes:
    return json.dumps(value, separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def selector() -> dict[str, object]:
    return {
        "tenant_id": TENANT,
        "artifact_digest": DIGEST,
        "artifact_schema_version": "1.0",
        "content_kind": "POLICY_CASE_INPUT",
        "content_bytes_digest": DIGEST,
        "content_schema_digest": DIGEST,
    }


def valid_documents() -> list[dict[str, object]]:
    return [
        {
            "schema_version": "1.0",
            "kind": "POLICY_DOCUMENT",
            "tenant_id": TENANT,
            "language": "rego",
            "source_utf8": "package example",
            "entrypoint": "example/allow",
        },
        {
            "schema_version": "1.0",
            "kind": "POLICY_INPUT_SCHEMA",
            "tenant_id": TENANT,
            "dialect": "https://json-schema.org/draft/2020-12/schema",
            "schema_document": {},
        },
        {
            "schema_version": "1.0",
            "kind": "POLICY_BUNDLE",
            "tenant_id": TENANT,
            "media_type": "application/vnd.opa.bundle",
            "blob_digest": DIGEST,
            "manifest_revision": DIGEST,
            "entrypoint": "example/allow",
            "document_digest": DIGEST,
            "input_schema_digest": DIGEST,
        },
        {
            "schema_version": "1.0",
            "kind": "POLICY_TEST_SET",
            "tenant_id": TENANT,
            "input_schema_digest": DIGEST,
            "entrypoint": "example/allow",
            "cases": [{"case_id": "case-1", "input": selector(), "expected": selector()}],
        },
        {
            "schema_version": "1.0",
            "kind": "POLICY_SIMULATION_INPUTS",
            "tenant_id": TENANT,
            "input_schema_digest": DIGEST,
            "baseline_policy_ref": {
                "resource_id": TENANT,
                "version": 1,
                "digest": DIGEST,
            },
            "cases": [{"case_id": "case-1", "input": selector()}],
        },
        {
            "schema_version": "1.0",
            "kind": "POLICY_CASE_INPUT",
            "tenant_id": TENANT,
            "input_document": {},
        },
        {
            "schema_version": "1.0",
            "kind": "POLICY_CASE_EXPECTED",
            "tenant_id": TENANT,
            "output_document": None,
        },
        {
            "schema_version": "1.0",
            "kind": "POLICY_RUN_RESULT",
            "tenant_id": TENANT,
            "profile_digest": DIGEST,
            "engine_image_digest": DIGEST,
            "runner_implementation_digest": DIGEST,
            "bundle_digest": DIGEST,
            "test_set_digest": DIGEST,
            "case_results": [
                {
                    "case_id": "case-1",
                    "input_digest": DIGEST,
                    "expected_digest": DIGEST,
                    "actual_digest": DIGEST,
                    "passed": True,
                }
            ],
            "case_count": 1,
            "passed_count": 1,
            "failed_count": 0,
        },
        {
            "schema_version": "1.0",
            "kind": "POLICY_SIMULATION_RESULT",
            "tenant_id": TENANT,
            "profile_digest": DIGEST,
            "engine_image_digest": DIGEST,
            "runner_implementation_digest": DIGEST,
            "baseline_bundle_digest": DIGEST,
            "candidate_bundle_digest": DIGEST,
            "simulation_input_set_digest": DIGEST,
            "case_results": [
                {
                    "case_id": "case-1",
                    "input_digest": DIGEST,
                    "baseline_output_digest": DIGEST,
                    "candidate_output_digest": DIGEST,
                    "changed": False,
                    "error_code": None,
                }
            ],
        },
    ]


@pytest.mark.parametrize("document", valid_documents())
def test_all_profile_document_kinds_decode(document: dict[str, object]) -> None:
    result = decode_policy_content(wire(document))
    assert result.content_kind == document["kind"]
    assert result.document["kind"] == document["kind"]


def test_explicit_null_is_preserved_and_result_is_detached() -> None:
    document = valid_documents()[6]
    result = decode_policy_content(wire(document))
    assert result.document["output_document"] is None
    assert result.raw_bytes == wire(document)


@pytest.mark.parametrize(
    ("payload", "code"),
    [
        (b"", "EMPTY_INPUT"),
        (b"\xef\xbb\xbf{}", "BOM_NOT_ALLOWED"),
        (b"\xff", "INVALID_UTF8"),
        (b'{"x":"\\ud800"}', "SURROGATE_NOT_ALLOWED"),
        (b'{"x":NaN}', "NONFINITE_NUMBER"),
        (b'{"x":1e999}', "NONFINITE_NUMBER"),
        (b'{"x":9007199254740992}', "UNSAFE_INTEGER"),
        (b'{"x":1}{"y":2}', "TRAILING_BYTES"),
        (b'{"x":1} ', "TRAILING_BYTES"),
        (b' {"x":1}', "INVALID_JSON"),
        (b'{"x":1, "x":2}', "DUPLICATE_KEY"),
        (b"[]", "ROOT_NOT_OBJECT"),
        (b"{}", "SCHEMA_INVALID"),
    ],
)
def test_decode_rejects_unsafe_or_invalid_wire(payload: bytes, code: str) -> None:
    with pytest.raises(PolicyContentError) as caught:
        decode_policy_content(payload)
    assert caught.value.code == code
    assert str(caught.value) == "policy content rejected"


def test_unknown_property_is_fail_closed() -> None:
    document = {**valid_documents()[0], "unexpected": True}
    with pytest.raises(PolicyContentError) as caught:
        decode_policy_content(wire(document))
    assert caught.value.code == "SCHEMA_INVALID"


def test_nested_depth_is_bounded_before_schema_validation() -> None:
    value: object = "leaf"
    for _ in range(65):
        value = [value]
    with pytest.raises(PolicyContentError) as caught:
        decode_policy_content(wire(value))
    assert caught.value.code == "NESTING_TOO_DEEP"


def test_size_is_bounded_before_json_parse() -> None:
    with pytest.raises(PolicyContentError) as caught:
        decode_policy_content(b"{" + b'"x":"' + b"a" * MAX_POLICY_CONTENT_BYTES + b'"}')
    assert caught.value.code == "CONTENT_TOO_LARGE"


def test_oversized_integer_is_a_sanitized_unsafe_integer_error() -> None:
    with pytest.raises(PolicyContentError) as caught:
        decode_policy_content(b'{"x":' + b"9" * 5000 + b"}")
    assert caught.value.code == "UNSAFE_INTEGER"
    assert str(caught.value) == "policy content rejected"


def test_canonicalization_is_explicitly_not_claimed() -> None:
    result = decode_policy_content(wire(valid_documents()[0]))
    with pytest.raises(PolicyContentError) as caught:
        result.require_canonical_bytes()
    assert caught.value.code == "CANONICALIZATION_UNSUPPORTED"
