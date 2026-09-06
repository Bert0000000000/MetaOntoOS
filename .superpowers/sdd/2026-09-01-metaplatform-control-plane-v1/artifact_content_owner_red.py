"""Explicit owner absence RED. No vector is reported as a live denial."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

PACKET = Path(__file__).resolve().parent
VECTORS = json.loads(
    (PACKET / "artifact_content_owner_vectors.json").read_text(encoding="utf-8")
)["vectors"]


@pytest.mark.parametrize("vector", VECTORS, ids=[v["id"] for v in VECTORS])
def test_real_owner_required_before_vector_can_be_exercised(vector: dict) -> None:
    module = "mate_tech_orchestrator.runtime.artifact_content"
    assert importlib.util.find_spec(module) is not None, (
        f"OWNER_ABSENT: {vector['id']}; expected {vector['expected']}; NOT_EXERCISED"
    )
    pytest.fail("REAL_STORAGE_OWNER_VECTOR_NOT_WIRED: presence is not acceptance")


def test_null_preserving_encoder_is_pure_not_owner_acceptance() -> None:
    module = importlib.import_module("mate_kernel.artifact.content_contracts")
    assert callable(getattr(module, "canonical_policy_content_bytes", None)), (
        "POLICY_CONTENT_JSON_1_ENCODER_ABSENT; legacy encoder must not be rewritten"
    )
    pytest.fail("REAL_ENCODER_VECTORS_NOT_WIRED: pure codec presence is not owner acceptance")
