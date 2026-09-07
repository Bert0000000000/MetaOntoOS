"""Pure order-source values consumed by the Task 5 artifact boundary.

This module intentionally does not connect to PostgreSQL or a business API.
The real source adapter remains a separate, provider-backed slice.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import cast
from uuid import UUID

from mate_kernel.artifact.contracts import (
    Digest,
    FrozenJsonDict,
    canonical_content_digest,
    freeze_json_object,
    utc_rfc3339,
)

_DIGEST = re.compile(r"^[a-f0-9]{64}$")


def _aware_utc(value: datetime, field_name: str) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError(f"{field_name} must include a timezone")
    return value.astimezone(UTC)


@dataclass(frozen=True, slots=True)
class OrderSnapshot:
    """One immutable, versioned read from the governed order source."""

    tenant_id: UUID
    order_id: UUID
    order_version: int
    source_watermark: str
    captured_at: datetime
    attributes: FrozenJsonDict

    def __post_init__(self) -> None:
        if self.order_version <= 0:
            raise ValueError("order_version must be positive")
        if not self.source_watermark.strip():
            raise ValueError("source_watermark must not be blank")
        object.__setattr__(self, "captured_at", _aware_utc(self.captured_at, "captured_at"))
        object.__setattr__(self, "attributes", freeze_json_object(self.attributes))

    def canonical_payload(self) -> dict[str, object]:
        return {
            "tenant_id": str(self.tenant_id),
            "order_id": str(self.order_id),
            "order_version": self.order_version,
            "source_watermark": self.source_watermark,
            "captured_at": utc_rfc3339(self.captured_at),
            "attributes": self.attributes,
        }

    def digest(self) -> str:
        return cast(
            str,
            canonical_content_digest("order-snapshot", "1.0", self.canonical_payload()),
        )


@dataclass(frozen=True, slots=True)
class OrderEvidence:
    """An immutable source anchor selected for a snapshot."""

    evidence_id: UUID
    kind: str
    digest: Digest
    source_watermark: str

    def __post_init__(self) -> None:
        if not _DIGEST.fullmatch(self.digest):
            raise ValueError("digest must be a lowercase SHA-256 digest")
        if not self.kind.strip():
            raise ValueError("kind must not be blank")
        if not self.source_watermark.strip():
            raise ValueError("source_watermark must not be blank")
