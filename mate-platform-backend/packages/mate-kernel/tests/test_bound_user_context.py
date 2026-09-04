"""Current protected consumers require a context bound to host and current facts."""

from datetime import UTC, datetime, timedelta

import pytest
from mate_kernel.control_plane import contracts as cp
from mate_kernel.runtime.contracts import HostRuntimeProjection
from pydantic import ValidationError


def issue_bound():
    projection_type = getattr(cp, "BoundUserContextProjection", None)
    assert projection_type is not None, (
        "current bootstrap lacks a host/watermark-bound contract"
    )
    return projection_type.issue(
        subject=cp.BootstrapSubject(
            tenant_id="tenant-a",
            human_id="human-a",
            host_instance_id="connector-a",
            audience="codex",
            policy_watermark="policy-7",
        ),
        effective=cp.EffectiveContext(
            display_name="Ada", preference={"format": "markdown"}
        ),
        expires_at=datetime.now(UTC) + timedelta(minutes=5),
        relationship_watermark="relationships-2",
        config_watermark="config-4",
        revocation_watermark="revocations-3",
    )


def test_bound_context_digest_covers_connector_and_all_current_watermarks():
    projection = issue_bound()
    payload = projection.payload()
    assert payload["schema_version"] == "1.1"
    assert payload["host_instance_id"] == "connector-a"
    assert payload["policy_watermark"] == "policy-7"
    assert payload["relationship_watermark"] == "relationships-2"
    assert payload["config_watermark"] == "config-4"
    assert payload["revocation_watermark"] == "revocations-3"
    assert "roles" not in payload and "secret_refs" not in payload
    for field in (
        "host_instance_id",
        "policy_watermark",
        "relationship_watermark",
        "config_watermark",
        "revocation_watermark",
        "audience",
    ):
        modified = {**payload, "digest": projection.digest, field: "hermes"}
        with pytest.raises(ValidationError):
            type(projection).model_validate(modified)


def test_runtime_current_composition_rejects_legacy_unbound_user_context():
    projection = issue_bound()
    assert HostRuntimeProjection.model_fields["user_context"].annotation is type(
        projection
    )
    old_payload = {
        k: v
        for k, v in projection.payload().items()
        if k
        not in {
            "host_instance_id",
            "policy_watermark",
            "relationship_watermark",
            "config_watermark",
            "revocation_watermark",
        }
    }
    old_payload["schema_version"] = "1.0"
    legacy = cp.UserContextProjection.model_validate(
        {**old_payload, "digest": cp.canonical_digest(old_payload)}
    )
    assert legacy.payload() == old_payload
    with pytest.raises(ValidationError):
        type(projection).model_validate({**legacy.payload(), "digest": legacy.digest})
