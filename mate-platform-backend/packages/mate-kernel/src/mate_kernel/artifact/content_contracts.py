"""Immutable Artifact content *metadata* codecs, without owner authority.

The closed ASCII string/integer descriptor and reference shapes remain separate
from the pure null-preserving ``policy-content-json-1`` encoder below.  The
encoder produces deterministic bytes but is not a schema validator or owner
authority; an encoding_profile value is a metadata pin, never proof that bytes
follow it. Storage, lifecycle, binding, schema validation and authorization
remain separate.
Legacy ArtifactEnvelope and its canonicalization are deliberately not imported.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import math
import re
from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal
from typing import NoReturn, cast

_DESCRIPTOR_FIELDS = frozenset(
    {
        "slot",
        "content_kind",
        "encoding_profile",
        "content_bytes_digest",
        "content_schema_digest",
        "content_length",
        "media_type",
    }
)
_PRIMARY_KINDS = frozenset(
    {
        "POLICY_DOCUMENT",
        "POLICY_INPUT_SCHEMA",
        "POLICY_BUNDLE",
        "POLICY_TEST_SET",
        "POLICY_SIMULATION_INPUTS",
        "POLICY_CASE_INPUT",
        "POLICY_CASE_EXPECTED",
        "POLICY_SIMULATION_RESULT",
        "POLICY_RUN_RESULT",
    }
)
_REFERENCE_PROFILE = "artifact-content-reference-1"
_JSON_LIMIT = 8 * 1024 * 1024
_ARCHIVE_LIMIT = 64 * 1024 * 1024
# Both closed shapes are < 1 KiB; reject unbounded input before JSON parsing.
_METADATA_LIMIT = 4096
_POLICY_CONTENT_LIMIT = 8 * 1024 * 1024
_POLICY_CONTENT_DEPTH = 64
_MAX_SAFE_INTEGER = 9_007_199_254_740_991


def _closed_mapping(value: object, fields: frozenset[str]) -> dict[str, object]:
    if not isinstance(value, Mapping) or set(value) != fields:
        raise ValueError("missing or unknown metadata fields")
    return dict(value)


def _text(value: object) -> str:
    if type(value) is not str:
        raise ValueError("metadata requires exact string values")
    return value


def _integer(value: object) -> int:
    if type(value) is not int:
        raise ValueError("metadata requires an exact integer")
    return value


def _unique_members(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate metadata key")
        result[key] = value
    return result


def _reject_number(_value: str) -> NoReturn:
    raise ValueError("metadata rejects floating-point and nonfinite numbers")


def _decode(wire: bytes) -> object:
    if type(wire) is not bytes or not 0 < len(wire) <= _METADATA_LIMIT:
        raise ValueError("invalid metadata bytes or length")
    try:
        return json.loads(
            wire.decode("utf-8", errors="strict"),
            object_pairs_hook=_unique_members,
            parse_float=_reject_number,
            parse_constant=_reject_number,
        )
    except (ValueError, RecursionError) as exc:
        raise ValueError("invalid metadata JSON") from exc


def _encode(value: dict[str, object]) -> bytes:
    # Safe only for the validated, closed ASCII string/safe-integer shapes below.
    return json.dumps(
        value,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=True,
        allow_nan=False,
    ).encode("ascii")


def _policy_utf16_key(value: str) -> bytes:
    return value.encode("utf-16-be")


def _policy_validate_text(value: str) -> str:
    if any(0xD800 <= ord(character) <= 0xDFFF for character in value):
        raise ValueError("policy content rejects lone surrogates")
    return value


def _policy_freeze(value: object, depth: int = 1) -> object:
    if depth > _POLICY_CONTENT_DEPTH:
        raise ValueError("policy content exceeds maximum nesting depth")
    if value is None or type(value) is bool:
        return value
    if type(value) is int:
        if abs(value) > _MAX_SAFE_INTEGER:
            raise ValueError("policy content rejects unsafe integers")
        return value
    if type(value) is float:
        if not math.isfinite(value):
            raise ValueError("policy content rejects non-finite numbers")
        return value
    if type(value) is str:
        return _policy_validate_text(value)
    if isinstance(value, Mapping):
        result: dict[str, object] = {}
        for key, item in value.items():
            if type(key) is not str:
                raise ValueError("policy content requires string object keys")
            result[_policy_validate_text(key)] = _policy_freeze(item, depth + 1)
        return result
    if isinstance(value, (list, tuple)):
        return tuple(_policy_freeze(item, depth + 1) for item in value)
    raise ValueError("policy content rejects implicit type conversion")


def _policy_encode(value: object) -> str:
    if isinstance(value, dict):
        members = (
            f"{json.dumps(key, ensure_ascii=False, allow_nan=False)}:"
            f"{_policy_encode(value[key])}"
            for key in sorted(value, key=_policy_utf16_key)
        )
        return "{" + ",".join(members) + "}"
    if isinstance(value, tuple):
        return "[" + ",".join(_policy_encode(item) for item in value) + "]"
    if value is None:
        return "null"
    if value is True:
        return "true"
    if value is False:
        return "false"
    if type(value) is int:
        return str(value)
    if type(value) is float:
        return _policy_encode_number(value)
    if type(value) is str:
        return json.dumps(value, ensure_ascii=False, allow_nan=False)
    raise TypeError("unexpected policy content value")


def _policy_encode_number(value: float) -> str:
    if not math.isfinite(value):
        raise ValueError("policy content rejects non-finite numbers")
    if value == 0:
        return "0"
    representation = repr(value).lower()
    absolute = abs(value)
    if 1e-6 <= absolute < 1e21:
        fixed = format(Decimal(representation), "f")
        if "." in fixed:
            fixed = fixed.rstrip("0").rstrip(".")
        return fixed
    mantissa, separator, exponent = representation.partition("e")
    if not separator:
        return mantissa.rstrip("0").rstrip(".")
    mantissa = mantissa.removesuffix(".0")
    exponent_value = int(exponent)
    exponent_text = f"+{exponent_value}" if exponent_value >= 0 else str(exponent_value)
    return f"{mantissa}e{exponent_text}"


def canonical_policy_content_bytes(value: object) -> bytes:
    """Encode strict null-preserving ``policy-content-json-1`` bytes.

    This pure encoder deliberately does not validate a policy kind/schema or
    establish Artifact ownership.  It only produces deterministic UTF-8 bytes
    with RFC 8785 key ordering while preserving every explicit JSON null.
    """

    encoded = _policy_encode(_policy_freeze(value))
    result = encoded.encode("utf-8")
    if len(result) > _POLICY_CONTENT_LIMIT:
        raise ValueError("policy content exceeds maximum byte size")
    return result


@dataclass(frozen=True, slots=True)
class ContentDescriptor1:
    """Seven nonnull content pins; no bytes, binding or authorization fields."""

    slot: str
    content_kind: str
    encoding_profile: str
    content_bytes_digest: str
    content_schema_digest: str
    content_length: int
    media_type: str

    def __post_init__(self) -> None:
        for item in (
            self.slot,
            self.content_kind,
            self.encoding_profile,
            self.content_bytes_digest,
            self.content_schema_digest,
            self.media_type,
        ):
            _text(item)
        for pin in (self.content_bytes_digest, self.content_schema_digest):
            if re.fullmatch(r"[a-f0-9]{64}", pin) is None:
                raise ValueError("invalid lowercase SHA256 metadata pin")
        length = _integer(self.content_length)
        if self.slot == "PRIMARY":
            valid = (
                self.content_kind in _PRIMARY_KINDS
                and self.encoding_profile == "policy-content-json-1"
                and self.media_type == "application/json"
                and 1 <= length <= _JSON_LIMIT
            )
        else:
            valid = (
                self.slot == "BUNDLE_ARCHIVE"
                and self.content_kind == "POLICY_BUNDLE_ARCHIVE"
                and self.encoding_profile == "opaque-bytes-1"
                and self.media_type == "application/vnd.opa.bundle"
                and 1 <= length <= _ARCHIVE_LIMIT
            )
        if not valid:
            raise ValueError("invalid content slot, kind, profile, media or length")

    @classmethod
    def from_mapping(cls, value: object) -> ContentDescriptor1:
        fields = _closed_mapping(value, _DESCRIPTOR_FIELDS)
        return cls(
            slot=_text(fields["slot"]),
            content_kind=_text(fields["content_kind"]),
            encoding_profile=_text(fields["encoding_profile"]),
            content_bytes_digest=_text(fields["content_bytes_digest"]),
            content_schema_digest=_text(fields["content_schema_digest"]),
            content_length=_integer(fields["content_length"]),
            media_type=_text(fields["media_type"]),
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "slot": self.slot,
            "content_kind": self.content_kind,
            "encoding_profile": self.encoding_profile,
            "content_bytes_digest": self.content_bytes_digest,
            "content_schema_digest": self.content_schema_digest,
            "content_length": self.content_length,
            "media_type": self.media_type,
        }

    def to_bytes(self) -> bytes:
        return _encode(self.to_mapping())

    @classmethod
    def from_bytes(cls, wire: bytes) -> ContentDescriptor1:
        descriptor = cls.from_mapping(_decode(wire))
        if descriptor.to_bytes() != wire:
            raise ValueError("metadata bytes are not canonical")
        return descriptor

    def verify_pins(
        self,
        content_bytes: bytes,
        *,
        schema_bytes: bytes,
        media_type: str,
    ) -> None:
        """Compare raw SHA256/length/media pins only, without parsing content.

        Success does not validate JSON/JCS, archive contents, the schema itself,
        schema conformance, kind, storage identity, approval or caller authority.
        Those checks belong to the content codec and the authenticated owner.
        """
        if (
            type(content_bytes) is not bytes
            or type(schema_bytes) is not bytes
            or not schema_bytes
            or type(media_type) is not str
            or len(content_bytes) != self.content_length
            or media_type != self.media_type
            or not hmac.compare_digest(
                hashlib.sha256(content_bytes).hexdigest(),
                self.content_bytes_digest,
            )
            or not hmac.compare_digest(
                hashlib.sha256(schema_bytes).hexdigest(),
                self.content_schema_digest,
            )
        ):
            raise ValueError("content metadata pin mismatch")


@dataclass(frozen=True, slots=True)
class ArtifactContentReference1:
    """Closed metadata payload accepted by the unchanged legacy Envelope codec."""

    contents: tuple[ContentDescriptor1, ...]
    content_profile: str = _REFERENCE_PROFILE

    def __post_init__(self) -> None:
        if (
            type(self.content_profile) is not str
            or self.content_profile != _REFERENCE_PROFILE
            or type(self.contents) is not tuple
            or not all(type(item) is ContentDescriptor1 for item in self.contents)
        ):
            raise ValueError("invalid content reference")
        single = (
            len(self.contents) == 1
            and self.contents[0].slot == "PRIMARY"
            and self.contents[0].content_kind != "POLICY_BUNDLE"
        )
        bundle = (
            len(self.contents) == 2
            and self.contents[0].slot == "BUNDLE_ARCHIVE"
            and self.contents[1].slot == "PRIMARY"
            and self.contents[1].content_kind == "POLICY_BUNDLE"
        )
        if not (single or bundle):
            raise ValueError("content reference requires exact ordered slots")

    @classmethod
    def from_mapping(cls, value: object) -> ArtifactContentReference1:
        fields = _closed_mapping(value, frozenset({"content_profile", "contents"}))
        if type(fields["contents"]) is not list:
            raise ValueError("content reference requires a JSON array")
        return cls(
            contents=tuple(
                ContentDescriptor1.from_mapping(item)
                for item in cast(list[object], fields["contents"])
            ),
            content_profile=_text(fields["content_profile"]),
        )

    def to_mapping(self) -> dict[str, object]:
        return {
            "content_profile": self.content_profile,
            "contents": [item.to_mapping() for item in self.contents],
        }

    def to_bytes(self) -> bytes:
        return _encode(self.to_mapping())

    @classmethod
    def from_bytes(cls, wire: bytes) -> ArtifactContentReference1:
        reference = cls.from_mapping(_decode(wire))
        if reference.to_bytes() != wire:
            raise ValueError("metadata bytes are not canonical")
        return reference


__all__ = [
    "ArtifactContentReference1",
    "ContentDescriptor1",
    "canonical_policy_content_bytes",
]
