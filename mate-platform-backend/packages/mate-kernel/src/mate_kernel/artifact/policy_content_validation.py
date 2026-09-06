"""Pure validation boundary for policy content bytes.

This helper composes the repository-pinned policy decoder with the
null-preserving canonical encoder.  It proves only that supplied bytes are a
valid, canonical content representation; it is not an Artifact owner and
does not authorize, persist, fetch, or issue any fact.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import NoReturn

from mate_kernel.artifact.content_contracts import canonical_policy_content_bytes
from mate_kernel.artifact.policy_content import (
    DecodedPolicyContent1,
    PolicyContentError,
    decode_policy_content,
)

MAX_POLICY_BUNDLE_ARCHIVE_BYTES = 64 * 1024 * 1024


def _reject(code: str) -> NoReturn:
    raise PolicyContentError(code)


def _reject_remote_schema_references(value: object) -> None:
    if isinstance(value, Mapping):
        for key, item in value.items():
            if key in {"$ref", "$dynamicRef"} and (
                type(item) is not str or not item.startswith("#")
            ):
                _reject("SCHEMA_REMOTE_REFERENCE")
            _reject_remote_schema_references(item)
    elif isinstance(value, tuple):
        for item in value:
            _reject_remote_schema_references(item)


def validate_policy_content_bytes(
    wire: bytes, *, expected_kind: str | None = None
) -> DecodedPolicyContent1:
    """Validate one exact ``policy-content-json-1`` byte string.

    The decoder runs first, so duplicate keys, invalid UTF-8/BOMs, unsafe
    numbers, depth/size violations and schema failures remain fail-closed.  A
    second comparison requires the original bytes to equal the canonical
    null-preserving encoding of the decoded value.
    """

    decoded = decode_policy_content(wire)
    if expected_kind is not None and decoded.content_kind != expected_kind:
        _reject("CONTENT_KIND_MISMATCH")
    if decoded.content_kind == "POLICY_INPUT_SCHEMA":
        _reject_remote_schema_references(decoded.document.get("schema_document"))
    try:
        canonical = canonical_policy_content_bytes(decoded.document)
    except (TypeError, ValueError):
        _reject("CANONICALIZATION_FAILED")
    if canonical != wire:
        _reject("NON_CANONICAL_BYTES")
    return decoded


def validate_bundle_archive_bytes(wire: bytes) -> bytes:
    """Validate opaque bundle bytes without parsing or rewriting them.

    Archive structure, manifest cross-pins, decompression limits and storage
    identity remain owner responsibilities.  This boundary only enforces the
    bounded opaque-byte input required by ``opaque-bytes-1``.
    """

    if type(wire) is not bytes:
        _reject("INVALID_INPUT_TYPE")
    if not wire:
        _reject("ARCHIVE_EMPTY")
    if len(wire) > MAX_POLICY_BUNDLE_ARCHIVE_BYTES:
        _reject("ARCHIVE_TOO_LARGE")
    return wire


__all__ = [
    "MAX_POLICY_BUNDLE_ARCHIVE_BYTES",
    "validate_bundle_archive_bytes",
    "validate_policy_content_bytes",
]
