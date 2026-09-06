"""TDD coverage for null-preserving policy-content-json-1 encoding."""

from __future__ import annotations

import math
from datetime import UTC, datetime
from uuid import uuid4

import pytest
from mate_kernel.artifact.content_contracts import (
    canonical_policy_content_bytes,
)


def test_policy_encoder_preserves_object_array_and_top_level_nulls() -> None:
    assert canonical_policy_content_bytes({"value": None, "items": [None]}) == (
        b'{"items":[null],"value":null}'
    )
    assert canonical_policy_content_bytes(None) == b"null"


def test_policy_encoder_distinguishes_null_from_omitted_members() -> None:
    with_null = canonical_policy_content_bytes({"value": None})
    omitted = canonical_policy_content_bytes({})

    assert with_null != omitted


def test_policy_encoder_uses_utf16_key_order_and_utf8_bytes() -> None:
    encoded = canonical_policy_content_bytes({"\ue000": 1, "\U00010000": 2})

    assert encoded == b'{"\xf0\x90\x80\x80":2,"\xee\x80\x80":1}'


def test_policy_encoder_uses_jcs_number_thresholds() -> None:
    assert canonical_policy_content_bytes(
        {"fixed": 1e20, "small": 1e-6, "exponent": 1e21}
    ) == b'{"exponent":1e+21,"fixed":100000000000000000000,"small":0.000001}'


@pytest.mark.parametrize(
    "value",
    [
        {"number": 9_007_199_254_740_992},
        {"number": math.inf},
        {"number": math.nan},
        {"value": datetime.now(UTC)},
        {"value": uuid4()},
        {"value": "\ud800"},
        {1: "non-string-key"},
    ],
)
def test_policy_encoder_rejects_implicit_or_unsafe_json_values(value: object) -> None:
    with pytest.raises(ValueError):
        canonical_policy_content_bytes(value)


def test_policy_encoder_rejects_excessive_depth() -> None:
    value: object = None
    for _ in range(65):
        value = [value]

    with pytest.raises(ValueError):
        canonical_policy_content_bytes(value)


def test_policy_encoder_rejects_oversized_content() -> None:
    with pytest.raises(ValueError):
        canonical_policy_content_bytes({"value": "x" * (8 * 1024 * 1024)})
