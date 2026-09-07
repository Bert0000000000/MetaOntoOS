"""Order-specific immutable payloads that consume the shared Artifact codec."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from pydantic import field_validator

from .contracts import (
    Digest,
    ImmutableContract,
    NonEmptyString,
    canonical_content_digest,
    utc_rfc3339,
)


class OrderInsightPayload(ImmutableContract):
    """A candidate order insight, not a Runtime transition or Artifact owner."""

    schema_version: Literal["1.0"] = "1.0"
    order_ref: NonEmptyString
    run_id: UUID
    employee_version_digest: Digest
    evidence_digests: tuple[Digest, ...]
    constraint_digests: tuple[Digest, ...]
    recommendations: tuple[NonEmptyString, ...]
    captured_at: datetime

    @field_validator("captured_at")
    @classmethod
    def _normalize_captured_at(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("captured_at must include a timezone")
        return value.astimezone(UTC)

    def canonical_payload(self) -> dict[str, object]:
        """Expose the exact shared-codec payload used for the golden digest."""
        return {
            "order_ref": self.order_ref,
            "run_id": str(self.run_id),
            "employee_version_digest": self.employee_version_digest,
            "evidence_digests": list(self.evidence_digests),
            "constraint_digests": list(self.constraint_digests),
            "recommendations": list(self.recommendations),
            "captured_at": utc_rfc3339(self.captured_at),
        }

    def digest(self) -> str:
        """Use the shared domain-separated Artifact canonical digest function."""
        return canonical_content_digest(
            "order-insight-payload", self.schema_version, self.canonical_payload()
        )
