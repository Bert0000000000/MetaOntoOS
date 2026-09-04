"""Conformance tests for the versioned control-plane contract boundary."""

from __future__ import annotations

import json
import sys
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from uuid import uuid4

import pytest
from pydantic import ValidationError


PACKAGE_SOURCE = Path(__file__).resolve().parents[1] / "src"
sys.path.insert(0, str(PACKAGE_SOURCE))

from mate_kernel.control_plane.contracts import (  # noqa: E402
    BootstrapSubject,
    ControlPlaneEvent,
    EVENT_TYPES,
    EffectiveContext,
    ImpactReportChanged,
    LifecycleCommand,
    UserContextProjection,
    canonical_digest,
)


def test_projection_issues_only_public_data_with_a_utc_digest() -> None:
    """Removing projection minimization or canonicalization must break this."""
    projection = UserContextProjection.issue(
        subject=BootstrapSubject(
            tenant_id="tenant-a",
            human_id="human-a",
            host_instance_id="host-a",
            audience="codex",
            policy_watermark="policy-17",
        ),
        effective=EffectiveContext(
            display_name="A",
            preference={"format": "markdown"},
            roles=["finance-admin"],
            secret_refs=["vault://control-plane/a"],
            private_fields={"internal_note": "never host-visible"},
        ),
        expires_at=datetime(2026, 9, 1, 8, tzinfo=timezone(timedelta(hours=8))),
    )

    assert projection.payload() == {
        "tenant_id": "tenant-a",
        "human_id": "human-a",
        "display_name": "A",
        "preferences": {"format": "markdown"},
        "audience": "codex",
        "expires_at": "2026-09-01T00:00:00Z",
        "schema_version": "1.0",
    }
    assert projection.digest == canonical_digest(projection.payload())
    assert canonical_digest({"a": 1, "b": [True, "x"]}) == canonical_digest(
        {"b": [True, "x"], "a": 1}
    )
    assert "finance-admin" not in json.dumps(projection.payload())
    assert "vault://control-plane/a" not in json.dumps(projection.payload())
    assert "internal_note" not in json.dumps(projection.payload())
    with pytest.raises(ValidationError):
        projection.display_name = "changed"  # type: ignore[misc]
    with pytest.raises(TypeError):
        projection.preferences["format"] = "json"


@pytest.mark.parametrize("audience", ["browser", "", "CODEX"])
def test_bootstrap_subject_rejects_unverified_audience_and_authorization_overrides(audience: str) -> None:
    """Accepting client role or tenant override fields would bypass bootstrap verification."""
    with pytest.raises(ValidationError):
        BootstrapSubject(
            tenant_id="tenant-a",
            human_id="human-a",
            host_instance_id="host-a",
            audience=audience,
            policy_watermark="policy-17",
        )
    with pytest.raises(ValidationError):
        BootstrapSubject(
            tenant_id="tenant-a",
            human_id="human-a",
            host_instance_id="host-a",
            audience="codex",
            policy_watermark="policy-17",
            roles=["finance-admin"],
        )
    with pytest.raises(ValidationError):
        BootstrapSubject(
            tenant_id="tenant-a",
            human_id="human-a",
            host_instance_id="host-a",
            audience="codex",
            policy_watermark="policy-17",
            tenant_override="tenant-b",
        )


def test_lifecycle_command_validates_version_action_and_actual_impact_digest() -> None:
    """Allowing stale publish confirmation or nonpositive versions must break this."""
    command = LifecycleCommand(
        resource_id=uuid4(),
        expected_version=3,
        action="publish",
        impact_digest="current-impact",
    )

    command.assert_current_impact_digest("current-impact")
    with pytest.raises(ImpactReportChanged):
        command.assert_current_impact_digest("changed-impact")
    with pytest.raises(ValidationError):
        LifecycleCommand(resource_id=uuid4(), expected_version=0, action="publish")
    with pytest.raises(ValidationError):
        LifecycleCommand(resource_id=uuid4(), expected_version=1, action="delete")


@pytest.mark.parametrize("event_type", EVENT_TYPES)
def test_control_plane_event_accepts_each_supported_type_with_matching_digest(event_type: str) -> None:
    """Breaking the envelope's supported type catalog or digest check must fail this."""
    data = {"change_digest": canonical_digest({"event_type": event_type})}
    event = ControlPlaneEvent[dict[str, object]](
        id=uuid4(),
        type=event_type,
        specversion="1.0",
        tenant_id="tenant-a",
        subject_id="human-a",
        aggregate_id="tenant-a:user:human-a",
        aggregate_version=4,
        correlation_id=uuid4(),
        causation_id=uuid4(),
        data_digest=canonical_digest(data),
        data=data,
    )

    assert event.data_digest == canonical_digest(data)


def test_control_plane_event_rejects_invalid_envelope_and_tenant_binding() -> None:
    """Permitting unknown versions/types, unbound aggregates, or bad digests is unsafe."""
    data = {"change_digest": canonical_digest({"revision": 4})}
    valid = {
        "id": uuid4(),
        "type": "control.user-context.changed.v1",
        "specversion": "1.0",
        "tenant_id": "tenant-a",
        "subject_id": "human-a",
        "aggregate_id": "tenant-a:user:human-a",
        "aggregate_version": 4,
        "correlation_id": uuid4(),
        "causation_id": uuid4(),
        "data_digest": canonical_digest(data),
        "data": data,
    }

    invalid_cases = (
        {**valid, "type": "control.user-context.changed.v2"},
        {**valid, "specversion": "0.3"},
        {**valid, "aggregate_id": "tenant-b:user:human-a"},
        {**valid, "data_digest": canonical_digest({"revision": 5})},
        {key: value for key, value in valid.items() if key != "correlation_id"},
        {key: value for key, value in valid.items() if key != "causation_id"},
    )
    for invalid in invalid_cases:
        with pytest.raises(ValidationError):
            ControlPlaneEvent[dict[str, object]](**invalid)


def test_event_schema_and_openapi_catalogue_are_parseable_and_stable() -> None:
    """Removing a supported event definition or stable OpenAPI identifier must fail this."""
    backend_root = Path(__file__).resolve().parents[3]
    event_schema = json.loads(
        (backend_root / "contracts" / "events" / "control-plane.v1.schema.json").read_text(encoding="utf-8")
    )
    openapi = json.loads(
        (backend_root / "contracts" / "openapi" / "services" / "control-plane.yaml").read_text(
            encoding="utf-8"
        )
    )

    assert event_schema["$id"].endswith("/control-plane.v1.schema.json")
    assert {item["properties"]["type"]["const"] for item in event_schema["oneOf"]} == set(EVENT_TYPES)
    assert set(event_schema["$defs"]) >= {
        "UserContextChangedData",
        "AuthorizationChangedData",
        "TenantConfigChangedData",
    }
    assert openapi["openapi"] == "3.1.0"
    assert openapi["info"]["version"] == "1.0.0"
    assert set(openapi["components"]["schemas"]) >= {
        "BootstrapSubject",
        "BootstrapRequest",
        "UserContextProjection",
        "LifecycleCommand",
        "ControlPlaneEvent",
    }
    bootstrap_operation = openapi["paths"]["/api/v1/control/bootstrap"]["post"]
    assert bootstrap_operation["operationId"] == "bootstrapUserContext"
    bootstrap_request = bootstrap_operation["requestBody"]["content"]["application/json"]["schema"]
    assert bootstrap_request == {"$ref": "#/components/schemas/BootstrapRequest"}
    assert openapi["components"]["schemas"]["BootstrapRequest"] == {
        "type": "object",
        "additionalProperties": False,
        "required": ["audience"],
        "properties": {
            "audience": {"type": "string", "enum": ["codex", "claude-code", "deepseek-harness", "hermes"]}
        },
    }
    assert openapi["components"]["schemas"]["BootstrapSubject"]["x-metaplatform-trust-boundary"] == "server-derived"
