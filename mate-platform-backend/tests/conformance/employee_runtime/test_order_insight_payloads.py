"""MVP1 payload conformance without redefining Runtime or Artifact authority."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

BACKEND_ROOT = Path(__file__).resolve().parents[3]
KERNEL_SOURCE = BACKEND_ROOT / "packages" / "mate-kernel" / "src"
if str(KERNEL_SOURCE) not in sys.path:
    sys.path.insert(0, str(KERNEL_SOURCE))

from mate_kernel.artifact.order_payloads import OrderInsightPayload

VECTORS = Path(__file__).parent / "vectors" / "order-insight-payloads.json"


def test_order_insight_payload_matches_the_golden_digest_vector() -> None:
    """MVP1 uses the shared canonical digest domain with fixed UUID/Digest pins."""
    vector = json.loads(VECTORS.read_text(encoding="utf-8"))["vectors"][0]

    payload = OrderInsightPayload.model_validate(vector["payload"])

    assert payload.digest() == vector["digest"]
    assert payload.canonical_payload()["captured_at"] == "2026-09-07T00:00:00Z"


def test_order_insight_payload_rejects_an_invalid_shared_digest() -> None:
    """Order-specific values consume the shared Digest constraints unchanged."""
    with pytest.raises(ValidationError, match="String should match pattern"):
        OrderInsightPayload(
            order_ref="sap:SO-42",
            run_id="00000000-0000-0000-0000-000000000042",
            employee_version_digest="not-a-digest",
            evidence_digests=("b" * 64,),
            constraint_digests=("c" * 64,),
            recommendations=("follow_up_payment",),
            captured_at="2026-09-07T00:00:00Z",
        )
