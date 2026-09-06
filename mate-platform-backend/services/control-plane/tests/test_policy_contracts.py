"""Closed PolicyVersion2.0 and policy-test-profile wire contracts."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from uuid import UUID

import pytest
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from mate_control_plane.domain.payloads import (  # noqa: I001
    PolicyArtifactSelector1,
    PolicyTestProfile1,
    PolicyVersionPayload2,
)


TENANT = UUID("00000000-0000-0000-0000-000000000001")
OTHER_TENANT = UUID("00000000-0000-0000-0000-000000000002")
DIGEST = "a" * 64
B_DIGEST = "b" * 64


def reference(digest: str = DIGEST) -> dict[str, object]:
    return {"resource_id": str(TENANT), "version": 1, "digest": digest}


def selector(kind: str = "POLICY_DOCUMENT", tenant: UUID = TENANT) -> dict[str, object]:
    return {
        "tenant_id": str(tenant),
        "artifact_digest": DIGEST,
        "artifact_schema_version": "1.0",
        "content_kind": kind,
        "content_bytes_digest": B_DIGEST,
        "content_schema_digest": DIGEST,
    }


def profile_payload() -> dict[str, object]:
    return {
        "candidate_document": selector("POLICY_DOCUMENT"),
        "input_schema": selector("POLICY_INPUT_SCHEMA"),
        "candidate_bundle": selector("POLICY_BUNDLE"),
        "approved_test_set": selector("POLICY_TEST_SET"),
        "simulation_inputs": selector("POLICY_SIMULATION_INPUTS"),
        "selection_policy_ref": reference(),
        "evaluation_policy_ref": reference(B_DIGEST),
        "runner_profile_digest": DIGEST,
        "predecessor_profile_digest": None,
        "digest": B_DIGEST,
    }


def version_payload() -> dict[str, object]:
    return {
        "schema_version": "2.0",
        "display_name": None,
        "document_digest": DIGEST,
        "entrypoint": "control_plane/allow",
        "input_schema_ref": None,
        "test_evidence_refs": [reference()],
        "predecessor_ref": None,
        "test_profile": profile_payload(),
    }


def test_policy_test_profile_is_closed_and_null_preserving() -> None:
    profile = PolicyTestProfile1.model_validate_json(json.dumps(profile_payload()))
    assert profile.predecessor_profile_digest is None
    assert profile.candidate_document.content_kind == "POLICY_DOCUMENT"
    assert profile.model_dump(mode="json")["predecessor_profile_digest"] is None


def test_policy_version_payload2_is_distinct_from_legacy_shape() -> None:
    version = PolicyVersionPayload2.model_validate_json(json.dumps(version_payload()))
    assert version.schema_version == "2.0"
    assert version.test_profile.digest == B_DIGEST
    assert version.input_schema_ref is None


@pytest.mark.parametrize("model", [PolicyArtifactSelector1, PolicyTestProfile1, PolicyVersionPayload2])
def test_unknown_fields_and_missing_required_fields_fail_closed(model: type[object]) -> None:
    source = version_payload() if model is PolicyVersionPayload2 else profile_payload()
    if model is PolicyArtifactSelector1:
        source = selector()
    with pytest.raises(ValidationError):
        model.model_validate({**source, "evidence_digest": DIGEST})  # type: ignore[attr-defined]
    with pytest.raises(ValidationError):
        model.model_validate({key: value for key, value in source.items() if key != next(iter(source))})  # type: ignore[attr-defined]


def test_profile_requires_all_selectors_to_be_same_tenant() -> None:
    payload = profile_payload()
    payload["simulation_inputs"] = selector("POLICY_SIMULATION_INPUTS", OTHER_TENANT)
    with pytest.raises(ValidationError):
        PolicyTestProfile1.model_validate(payload)


def test_version_rejects_duplicate_reference_and_wrong_wire_types() -> None:
    payload = version_payload()
    payload["test_evidence_refs"] = [reference(), reference()]
    with pytest.raises(ValidationError):
        PolicyVersionPayload2.model_validate(payload)


def test_wire_reference_and_selector_use_exact_schema_scalar_bounds() -> None:
    payload = version_payload()
    payload["test_profile"] = {
        **profile_payload(),
        "candidate_document": {
            **selector(),
            "tenant_id": "{00000000-0000-0000-0000-000000000001}",
        },
    }
    with pytest.raises(ValidationError):
        PolicyVersionPayload2.model_validate_json(json.dumps(payload))
    payload = version_payload()
    payload["test_evidence_refs"] = [
        {**reference(), "version": 9007199254740992}
    ]
    with pytest.raises(ValidationError):
        PolicyVersionPayload2.model_validate_json(json.dumps(payload))
    payload = version_payload()
    payload["schema_version"] = 2
    with pytest.raises(ValidationError):
        PolicyVersionPayload2.model_validate(payload)


def test_json_wire_rejects_evidence_or_link_members_and_preserves_explicit_null() -> None:
    wire = json.dumps(version_payload(), separators=(",", ":"))
    parsed = PolicyVersionPayload2.model_validate_json(wire)
    assert parsed.model_dump(mode="json")["display_name"] is None
    for forbidden in ("policy_test_evidence_digest", "attestation_link_digest"):
        payload = version_payload()
        payload[forbidden] = DIGEST
        with pytest.raises(ValidationError):
            PolicyVersionPayload2.model_validate(payload)
