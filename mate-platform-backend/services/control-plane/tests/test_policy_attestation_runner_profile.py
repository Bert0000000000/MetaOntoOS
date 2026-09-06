from __future__ import annotations

import pytest
from mate_control_plane.services.policy_attestation import PolicyRunnerProfile1
from pydantic import ValidationError

DIGEST = "a" * 64


def profile_payload() -> dict[str, object]:
    return {
        "engine_image_digest": DIGEST,
        "engine_version": "opa-1.8.0",
        "runner_implementation_digest": DIGEST,
        "validator_implementation_digest": DIGEST,
        "capabilities_digest": DIGEST,
        "entrypoint": "policy/allow",
        "max_cases": 100,
        "max_input_bytes": 1_048_576,
        "max_bundle_bytes": 8_388_608,
        "cpu_millis_per_case": 250,
        "memory_bytes": 134_217_728,
        "wall_millis_total": 30_000,
        "digest": DIGEST,
    }


def test_profile_is_closed_frozen_and_has_fail_closed_defaults() -> None:
    profile = PolicyRunnerProfile1.model_validate(profile_payload())

    assert profile.network == "DENY"
    assert profile.filesystem == "READ_ONLY"
    assert profile.model_config["extra"] == "forbid"
    with pytest.raises(ValidationError):
        profile.network = "ALLOW"  # type: ignore[misc]
    with pytest.raises(ValidationError):
        PolicyRunnerProfile1.model_validate({**profile_payload(), "unknown": True})


@pytest.mark.parametrize(
    "field",
    (
        "engine_image_digest",
        "runner_implementation_digest",
        "validator_implementation_digest",
        "capabilities_digest",
        "digest",
    ),
)
def test_digest_fields_require_lowercase_sha256(field: str) -> None:
    payload = {**profile_payload(), "digest": DIGEST}
    payload[field] = DIGEST.upper()
    with pytest.raises(ValidationError):
        PolicyRunnerProfile1.model_validate(payload)


@pytest.mark.parametrize(
    "field",
    (
        "max_cases",
        "max_input_bytes",
        "max_bundle_bytes",
        "cpu_millis_per_case",
        "memory_bytes",
        "wall_millis_total",
    ),
)
def test_limits_are_positive_bounded_strict_integers(field: str) -> None:
    for value in (0, -1, 9_007_199_254_740_992, 1.0, "1"):
        with pytest.raises(ValidationError):
            PolicyRunnerProfile1.model_validate(
                {**profile_payload(), "digest": DIGEST, field: value}
            )


def test_profile_requires_nonempty_text_and_fixed_sandbox_values() -> None:
    for field in ("engine_version", "entrypoint"):
        with pytest.raises(ValidationError):
            PolicyRunnerProfile1.model_validate(
                {**profile_payload(), "digest": DIGEST, field: ""}
            )
    for field, value in (("network", "ALLOW"), ("filesystem", "READ_WRITE")):
        with pytest.raises(ValidationError):
            PolicyRunnerProfile1.model_validate(
                {**profile_payload(), "digest": DIGEST, field: value}
            )


def test_digest_is_required() -> None:
    payload = profile_payload()
    payload.pop("digest")
    with pytest.raises(ValidationError):
        PolicyRunnerProfile1.model_validate(payload)
