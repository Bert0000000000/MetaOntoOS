"""Order evidence references are values; Artifact ownership stays in Runtime."""

from __future__ import annotations

import re
from dataclasses import dataclass
from uuid import UUID

_DIGEST = re.compile(r"^[a-f0-9]{64}$")


@dataclass(frozen=True, slots=True)
class OrderEvidenceLink:
    """A typed reference to an immutable Artifact selected for an order snapshot."""

    tenant_id: UUID
    snapshot_id: UUID
    artifact_id: UUID
    artifact_digest: str
    evidence_kind: str

    def __post_init__(self) -> None:
        if not _DIGEST.fullmatch(self.artifact_digest):
            raise ValueError("artifact_digest must be a lowercase SHA-256 digest")
        if not self.evidence_kind.strip():
            raise ValueError("evidence_kind must not be blank")
