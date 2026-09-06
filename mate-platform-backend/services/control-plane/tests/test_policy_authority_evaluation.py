"""Closed PolicyAuthorityEvaluation1.0 value contract."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from mate_control_plane.services.authorization import PolicyAuthorityEvaluation1
from pydantic import ValidationError

TENANT = "00000000-0000-0000-0000-000000000001"
EVIDENCE_ID = "10000000-0000-0000-0000-000000000001"
PRODUCER_ID = "20000000-0000-0000-0000-000000000001"
HUMAN_ID = "30000000-0000-0000-0000-000000000001"
EMPLOYEE_ID = "40000000-0000-0000-0000-000000000001"
RUN_ID = "50000000-0000-0000-0000-000000000001"
LEASE_ID = "60000000-0000-0000-0000-000000000001"
SESSION_ID = "70000000-0000-0000-0000-000000000001"
DIGEST = "a" * 64
B_DIGEST = "b" * 64
C_DIGEST = "c" * 64


def reference(resource_id: str = EVIDENCE_ID, digest: str = DIGEST) -> dict[str, object]:
    return {"resource_id": resource_id, "version": 1, "digest": digest}


def reviewer_rule() -> dict[str, object]:
    return {
        "mode": "NONE",
        "required_approvals": 0,
        "eligible_reviewer_ids": (),
        "excluded_subject_ids": (),
        "sod_rule_refs": (),
        "target_subject_ids": (HUMAN_ID,),
        "creator_subject_ids": (HUMAN_ID,),
    }


def policy_test() -> dict[str, object]:
    now = datetime.now(UTC)
    return {
        "candidate_document_digest": DIGEST,
        "input_schema_digest": B_DIGEST,
        "candidate_bundle_digest": C_DIGEST,
        "test_set_digest": DIGEST,
        "engine_image_digest": B_DIGEST,
        "engine_version": "opa-1.0.0",
        "entrypoint": "control_plane/allow",
        "case_results": (
            {
                "case_id": "case-1",
                "input_digest": DIGEST,
                "expected_digest": B_DIGEST,
                "actual_digest": C_DIGEST,
                "passed": True,
            },
        ),
        "case_count": 1,
        "passed_count": 1,
        "failed_count": 0,
        "simulation_input_set_digest": DIGEST,
        "simulation_result_digest": B_DIGEST,
        "repository_impact_digest": C_DIGEST,
        "simulation_impact_digest": DIGEST,
        "profile_digest": B_DIGEST,
        "attestation_source_digest": C_DIGEST,
        "governing_policy_digest": DIGEST,
        "runner_profile_digest": B_DIGEST,
        "runner_implementation_digest": C_DIGEST,
        "baseline_bundle_digest": DIGEST,
        "simulation_case_count": 1,
        "simulation_passed": True,
        "started_at": now,
        "finished_at": now + timedelta(seconds=1),
    }


def evaluation_payload() -> dict[str, object]:
    now = datetime.now(UTC)
    return {
        "schema_version": "1.0",
        "kind": "POLICY_EVALUATION_EVIDENCE",
        "evidence_id": EVIDENCE_ID,
        "tenant_id": TENANT,
        "producer_id": PRODUCER_ID,
        "producer_implementation_digest": DIGEST,
        "consumer_login": "metaplatform-policy-attestor",
        "correlation_id": EVIDENCE_ID,
        "evaluated_at": now,
        "expires_at": now + timedelta(minutes=5),
        "purpose": "OPERATION",
        "authenticated_human_id": HUMAN_ID,
        "authenticated_employee_id": EMPLOYEE_ID,
        "actor_run_id": RUN_ID,
        "actor_lease_id": LEASE_ID,
        "actor_lease_epoch": 1,
        "actor_host_session_id": SESSION_ID,
        "authentication_expires_at": now + timedelta(minutes=5),
        "command_digest": DIGEST,
        "binding_digest": B_DIGEST,
        "request_digest": None,
        "source_digest": C_DIGEST,
        "policy_watermark": 1,
        "relationship_watermark": 2,
        "revocation_watermark": 3,
        "policy_publication_id": EVIDENCE_ID,
        "policy_publication_digest": DIGEST,
        "fga_model_digest": B_DIGEST,
        "fga_result_digest": C_DIGEST,
        "opa_bundle_pins": ({"name": "governing", "revision": "r1"},),
        "opa_input_digest": DIGEST,
        "opa_result_digest": B_DIGEST,
        "allow": True,
        "deny": False,
        "risk": "R1",
        "risk_basis_digest": C_DIGEST,
        "risk_lowering_evidence_digest": None,
        "reviewer_rule": reviewer_rule(),
        "reviewer_evaluations": (),
        "policy_test": None,
        "digest": DIGEST,
    }


def test_evaluation_is_closed_frozen_and_preserves_nested_shape() -> None:
    evaluation = PolicyAuthorityEvaluation1.model_validate(evaluation_payload())

    assert evaluation.kind == "POLICY_EVALUATION_EVIDENCE"
    assert evaluation.reviewer_rule.required_approvals == 0
    assert evaluation.opa_bundle_pins[0].name == "governing"
    with pytest.raises(ValidationError):
        evaluation.digest = B_DIGEST


def test_policy_test_is_required_only_for_policy_test_purpose() -> None:
    payload = evaluation_payload()
    payload["purpose"] = "POLICY_TEST"
    payload["policy_test"] = policy_test()
    evaluation = PolicyAuthorityEvaluation1.model_validate(payload)
    assert evaluation.policy_test is not None

    payload = evaluation_payload()
    payload["policy_test"] = policy_test()
    with pytest.raises(ValidationError):
        PolicyAuthorityEvaluation1.model_validate(payload)


@pytest.mark.parametrize("field", ["evidence_id", "tenant_id", "reviewer_rule", "digest"])
def test_missing_required_fields_fail_closed(field: str) -> None:
    payload = evaluation_payload()
    payload.pop(field)
    with pytest.raises(ValidationError):
        PolicyAuthorityEvaluation1.model_validate(payload)


def test_unknown_fields_fail_closed() -> None:
    with pytest.raises(ValidationError):
        PolicyAuthorityEvaluation1.model_validate(
            {**evaluation_payload(), "attestation_link_digest": DIGEST}
        )


def test_nested_sorting_and_duplicate_references_fail_closed() -> None:
    payload = evaluation_payload()
    payload["opa_bundle_pins"] = (
        {"name": "z", "revision": "r1"},
        {"name": "a", "revision": "r1"},
    )
    with pytest.raises(ValidationError):
        PolicyAuthorityEvaluation1.model_validate(payload)

    payload = evaluation_payload()
    payload["reviewer_rule"] = {
        **reviewer_rule(),
        "required_approvals": 1,
        "eligible_reviewer_ids": (HUMAN_ID, HUMAN_ID),
    }
    with pytest.raises(ValidationError):
        PolicyAuthorityEvaluation1.model_validate(payload)


@pytest.mark.parametrize(
    "change",
    [
        {"policy_watermark": -1},
        {"actor_lease_epoch": True},
        {"producer_implementation_digest": "A" * 64},
        {"risk": "R9"},
        {"evaluated_at": datetime.now().replace(tzinfo=None)},  # noqa: DTZ005
    ],
)
def test_scalar_bounds_and_utc_times_fail_closed(change: dict[str, object]) -> None:
    payload = evaluation_payload()
    payload.update(change)
    with pytest.raises(ValidationError):
        PolicyAuthorityEvaluation1.model_validate(payload)


def test_policy_test_counts_and_finished_time_are_consistent() -> None:
    payload = evaluation_payload()
    payload["purpose"] = "POLICY_TEST"
    test_payload = policy_test()
    test_payload["failed_count"] = 1
    payload["policy_test"] = test_payload
    with pytest.raises(ValidationError):
        PolicyAuthorityEvaluation1.model_validate(payload)


@pytest.mark.parametrize("change", [{"expires_at": datetime.now(UTC) - timedelta(seconds=1)}])
def test_expiry_is_future_and_bound_by_authentication(change: dict[str, object]) -> None:
    payload = evaluation_payload()
    payload.update(change)
    with pytest.raises(ValidationError):
        PolicyAuthorityEvaluation1.model_validate(payload)

    payload = evaluation_payload()
    payload["authentication_expires_at"] = payload["expires_at"] - timedelta(seconds=1)  # type: ignore[operator]
    with pytest.raises(ValidationError):
        PolicyAuthorityEvaluation1.model_validate(payload)

    payload = evaluation_payload()
    payload["purpose"] = "POLICY_TEST"
    test_payload = policy_test()
    test_payload["finished_at"] = test_payload["started_at"] - timedelta(seconds=1)
    payload["policy_test"] = test_payload
    with pytest.raises(ValidationError):
        PolicyAuthorityEvaluation1.model_validate(payload)
