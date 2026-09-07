"""Fail-closed decoder for the proposed ``policy-content-json-1`` bytes.

This module only parses bytes and validates the decoded document against the
repository's pinned local schema.  It is deliberately not a general JSON
canonicalizer and does not implement RFC 8785/JCS.  Ownership, authorization,
storage binding, digest verification, and lifecycle state remain outside this
pure codec.
"""

from __future__ import annotations

import hashlib
import json
import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from importlib.resources import files
from pathlib import Path
from types import MappingProxyType
from typing import NoReturn, cast

from jsonschema import (  # type: ignore[import-untyped]
    Draft202012Validator,
    FormatChecker,
    SchemaError,
)

MAX_POLICY_CONTENT_BYTES = 8 * 1024 * 1024
MAX_POLICY_CONTENT_DEPTH = 64
MAX_SAFE_INTEGER = 9_007_199_254_740_991
SCHEMA_SHA256 = "5a1635f1388bb6578ecba5e9ccc09fadd3836cd1412ee79a3eb31039ddad0070"
_SCHEMA_RELATIVE_PATH = Path(
    "docs/superpowers/specs/2026-09-07-control-policy-content.schema.json"
)


class PolicyContentError(ValueError):
    """Sanitized, machine-readable rejection from the pure policy codec."""

    def __init__(self, code: str) -> None:
        self.code = code
        super().__init__("policy content rejected")


@dataclass(frozen=True, slots=True)
class DecodedPolicyContent1:
    """Validated immutable projection of policy-content-json-1 bytes."""

    raw_bytes: bytes
    document: Mapping[str, object]
    content_kind: str
    schema_digest: str = SCHEMA_SHA256

    def require_canonical_bytes(self) -> NoReturn:
        """Reject because this codec intentionally does not claim RFC 8785/JCS."""

        raise PolicyContentError("CANONICALIZATION_UNSUPPORTED")


class PolicyContentValidator1:
    """Small validator port over the pure decoder; no storage or authority."""

    def validate(self, wire: bytes) -> DecodedPolicyContent1:
        return decode_policy_content(wire)


def _reject(code: str) -> NoReturn:
    raise PolicyContentError(code)


def _duplicate_key_pairs(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            _reject("DUPLICATE_KEY")
        result[key] = value
    return result


def _safe_integer(value: str) -> int:
    try:
        parsed = int(value)
    except ValueError:
        _reject("UNSAFE_INTEGER")
    if abs(parsed) > MAX_SAFE_INTEGER:
        _reject("UNSAFE_INTEGER")
    return parsed


def _finite_float(value: str) -> float:
    parsed = float(value)
    if not math.isfinite(parsed):
        _reject("NONFINITE_NUMBER")
    return parsed


def _nonfinite(value: str) -> NoReturn:
    del value
    _reject("NONFINITE_NUMBER")


def _decode_json(wire: bytes) -> object:
    if type(wire) is not bytes:
        _reject("INVALID_INPUT_TYPE")
    if not wire:
        _reject("EMPTY_INPUT")
    if len(wire) > MAX_POLICY_CONTENT_BYTES:
        _reject("CONTENT_TOO_LARGE")
    if wire.startswith(b"\xef\xbb\xbf"):
        _reject("BOM_NOT_ALLOWED")
    try:
        text = wire.decode("utf-8", errors="strict")
    except UnicodeDecodeError:
        _reject("INVALID_UTF8")
    try:
        decoder = json.JSONDecoder(
            object_pairs_hook=_duplicate_key_pairs,
            parse_int=_safe_integer,
            parse_float=_finite_float,
            parse_constant=_nonfinite,
        )
        decoded, end = decoder.raw_decode(text)
        if end != len(text):
            _reject("TRAILING_BYTES")
        return decoded
    except PolicyContentError:
        raise
    except (json.JSONDecodeError, RecursionError, UnicodeError):
        _reject("INVALID_JSON")


def _check_tree(value: object) -> None:
    pending: list[tuple[object, int]] = [(value, 1)]
    while pending:
        current, depth = pending.pop()
        if depth > MAX_POLICY_CONTENT_DEPTH:
            _reject("NESTING_TOO_DEEP")
        if isinstance(current, str):
            if any(0xD800 <= ord(character) <= 0xDFFF for character in current):
                _reject("SURROGATE_NOT_ALLOWED")
        elif isinstance(current, Mapping):
            for key, item in current.items():
                if not isinstance(key, str):
                    _reject("INVALID_JSON")
                if any(0xD800 <= ord(character) <= 0xDFFF for character in key):
                    _reject("SURROGATE_NOT_ALLOWED")
                pending.append((item, depth + 1))
        elif isinstance(current, Sequence) and not isinstance(
            current, (bytes, bytearray, str)
        ):
            pending.extend((item, depth + 1) for item in current)


def _schema_path() -> Path:
    # Editable/source execution reads the sole maintained contract directly.
    return Path(__file__).resolve().parents[6] / _SCHEMA_RELATIVE_PATH


def _load_validator() -> Draft202012Validator:
    try:
        resource = files("mate_kernel.artifact").joinpath(_SCHEMA_RELATIVE_PATH.name)
        schema_bytes = (
            resource.read_bytes() if resource.is_file() else _schema_path().read_bytes()
        )
    except (OSError, IndexError):
        _reject("SCHEMA_UNAVAILABLE")
    if hashlib.sha256(schema_bytes).hexdigest() != SCHEMA_SHA256:
        _reject("SCHEMA_PIN_MISMATCH")
    try:
        schema = json.loads(schema_bytes.decode("utf-8"))
        references = _references(schema)
        if any(not reference.startswith("#") for reference in references):
            _reject("SCHEMA_REMOTE_REFERENCE")
        return Draft202012Validator(schema, format_checker=FormatChecker())
    except PolicyContentError:
        raise
    except (json.JSONDecodeError, UnicodeDecodeError, SchemaError, TypeError):
        _reject("SCHEMA_UNAVAILABLE")


def _references(value: object) -> tuple[str, ...]:
    found: list[str] = []
    pending = [value]
    while pending:
        current = pending.pop()
        if isinstance(current, Mapping):
            reference = current.get("$ref")
            if isinstance(reference, str):
                found.append(reference)
            pending.extend(current.values())
        elif isinstance(current, list):
            pending.extend(current)
    return tuple(found)


def _freeze(value: object) -> object:
    if isinstance(value, dict):
        return MappingProxyType({key: _freeze(item) for key, item in value.items()})
    if isinstance(value, list):
        return tuple(_freeze(item) for item in value)
    return value


def decode_policy_content(wire: bytes) -> DecodedPolicyContent1:
    """Decode and validate one complete policy-content-json-1 byte string."""

    decoded = _decode_json(wire)
    _check_tree(decoded)
    if not isinstance(decoded, dict):
        _reject("ROOT_NOT_OBJECT")
    validator = _load_validator()
    if any(validator.iter_errors(decoded)):
        _reject("SCHEMA_INVALID")
    kind = decoded.get("kind")
    if type(kind) is not str:
        _reject("SCHEMA_INVALID")
    frozen = _freeze(decoded)
    return DecodedPolicyContent1(
        raw_bytes=bytes(wire),
        document=cast(Mapping[str, object], frozen),
        content_kind=kind,
    )


__all__ = [
    "MAX_POLICY_CONTENT_BYTES",
    "MAX_POLICY_CONTENT_DEPTH",
    "SCHEMA_SHA256",
    "DecodedPolicyContent1",
    "PolicyContentError",
    "PolicyContentValidator1",
    "decode_policy_content",
]
