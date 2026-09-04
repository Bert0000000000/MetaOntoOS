"""Conformance tests for the versioned control-plane contract boundary."""

from __future__ import annotations

import json
import os
import re
import subprocess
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
    ResourceRef,
    UserContextProjection,
    canonical_digest,
)


def _event_schema_accepts(schema_path: Path, instance: dict[str, object]) -> bool:
    environment = {**os.environ, "CONTROL_PLANE_EVENT_SCHEMA": str(schema_path)}
    validation = subprocess.run(
        [
            "pwsh",
            "-NoProfile",
            "-Command",
            "[Console]::In.ReadToEnd() | Test-Json -SchemaFile $env:CONTROL_PLANE_EVENT_SCHEMA",
        ],
        capture_output=True,
        check=False,
        env=environment,
        input=json.dumps(instance),
        text=True,
    )
    if validation.returncode == 0:
        return validation.stdout.strip() == "True"
    assert validation.returncode == 1, validation.stderr
    return False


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
        resource=ResourceRef(resource_type="dynamic_roles", resource_id=uuid4()),
        expected_version=3,
        action="publish",
        impact_digest="current-impact",
        idempotency_key="publish-role-3",
    )

    command.assert_current_impact_digest("current-impact")
    with pytest.raises(ImpactReportChanged):
        command.assert_current_impact_digest("changed-impact")
    with pytest.raises(ValidationError):
        LifecycleCommand(
            resource=ResourceRef(resource_type="dynamic_roles", resource_id=uuid4()),
            expected_version=0,
            action="publish",
            idempotency_key="invalid-version",
        )
    with pytest.raises(ValidationError):
        LifecycleCommand(
            resource=ResourceRef(resource_type="dynamic_roles", resource_id=uuid4()),
            expected_version=1,
            action="delete",
            idempotency_key="invalid-action",
        )
    with pytest.raises(ValidationError):
        LifecycleCommand(
            resource=ResourceRef(resource_type="dynamic_roles", resource_id=uuid4()),
            expected_version=1,
            action="publish",
            idempotency_key="",
        )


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


def test_control_plane_event_freezes_nested_object_data_and_preserves_its_digest() -> None:
    """Permitting a post-validation event-data change would invalidate its digest."""
    data = {"change": {"revision": 1}, "resources": ["role-a"]}
    event = ControlPlaneEvent[dict[str, object]](
        id=uuid4(),
        type="control.authorization.changed.v1",
        specversion="1.0",
        tenant_id="tenant-a",
        subject_id="human-a",
        aggregate_id="tenant-a:role:approver",
        aggregate_version=1,
        correlation_id=uuid4(),
        causation_id=uuid4(),
        data_digest=canonical_digest(data),
        data=data,
    )

    with pytest.raises(TypeError):
        event.data["change"]["revision"] = 2
    assert event.data_digest == canonical_digest(event.data)


@pytest.mark.parametrize("data", ["accepted", ["accepted"]])
def test_control_plane_event_rejects_non_object_data(data: object) -> None:
    """Accepting scalar or array data would violate the published event schema."""
    with pytest.raises(ValidationError):
        ControlPlaneEvent[object](
            id=uuid4(),
            type="control.user-context.changed.v1",
            specversion="1.0",
            tenant_id="tenant-a",
            subject_id="human-a",
            aggregate_id="tenant-a:user:human-a",
            aggregate_version=1,
            correlation_id=uuid4(),
            causation_id=uuid4(),
            data_digest=canonical_digest(data),
            data=data,
        )


@pytest.mark.parametrize("aggregate_id", ["tenant-a:", "tenant-a: role:approver"])
def test_control_plane_event_rejects_aggregate_ids_without_a_valid_suffix(aggregate_id: str) -> None:
    """A tenant prefix alone is not a tenant-bound aggregate identifier."""
    data = {"change_digest": canonical_digest({"revision": 1})}
    with pytest.raises(ValidationError):
        ControlPlaneEvent[dict[str, object]](
            id=uuid4(),
            type="control.user-context.changed.v1",
            specversion="1.0",
            tenant_id="tenant-a",
            subject_id="human-a",
            aggregate_id=aggregate_id,
            aggregate_version=1,
            correlation_id=uuid4(),
            causation_id=uuid4(),
            data_digest=canonical_digest(data),
            data=data,
        )


def test_immutable_contracts_reject_model_copy_tampering() -> None:
    """Pydantic copy APIs must not bypass projection freezing and digest validation."""
    projection = UserContextProjection.issue(
        subject=BootstrapSubject(
            tenant_id="tenant-a",
            human_id="human-a",
            host_instance_id="host-a",
            audience="codex",
            policy_watermark="policy-17",
        ),
        effective=EffectiveContext(display_name="A", preference={"format": "markdown"}),
        expires_at=datetime(2026, 9, 1, tzinfo=UTC),
    )

    with pytest.raises(TypeError):
        projection.model_copy(update={"preferences": {"format": "json"}})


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
        "ResourceRef",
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
    assert openapi["components"]["schemas"]["LifecycleCommand"] == {
        "type": "object",
        "additionalProperties": False,
        "required": ["resource", "expected_version", "action", "idempotency_key"],
        "properties": {
            "resource": {"$ref": "#/components/schemas/ResourceRef"},
            "expected_version": {"type": "integer", "minimum": 1},
            "action": {"type": "string", "enum": ["publish", "retire", "revoke", "archive"]},
            "impact_digest": {"type": ["string", "null"]},
            "idempotency_key": {"type": "string", "minLength": 1},
        },
    }


def test_event_schema_and_runtime_share_object_and_aggregate_identifier_rules() -> None:
    """Schema and Python acceptance must not disagree on emitted event vectors."""
    backend_root = Path(__file__).resolve().parents[3]
    event_schema = json.loads(
        (backend_root / "contracts" / "events" / "control-plane.v1.schema.json").read_text(encoding="utf-8")
    )

    for variant in event_schema["oneOf"]:
        aggregate_pattern = variant["properties"]["aggregate_id"]["pattern"]
        data_definition = event_schema["$defs"][variant["properties"]["data"]["$ref"].split("/")[-1]]
        assert re.fullmatch(aggregate_pattern, "tenant-a:role:approver")
        assert not re.fullmatch(aggregate_pattern, "tenant-a:")
        assert data_definition["type"] == "object"


def test_event_schema_vectors_match_runtime_acceptance() -> None:
    """The shared model must not emit an instance that the published schema rejects."""
    backend_root = Path(__file__).resolve().parents[3]
    schema_path = backend_root / "contracts" / "events" / "control-plane.v1.schema.json"
    data = {"change": {"revision": 1}}
    valid = {
        "id": str(uuid4()),
        "type": "control.user-context.changed.v1",
        "specversion": "1.0",
        "tenant_id": "tenant-a",
        "subject_id": "human-a",
        "aggregate_id": "tenant-a:user:human-a",
        "aggregate_version": 1,
        "correlation_id": str(uuid4()),
        "causation_id": str(uuid4()),
        "data_digest": canonical_digest(data),
        "data": data,
    }

    assert _event_schema_accepts(schema_path, valid)
    ControlPlaneEvent[dict[str, object]](**valid)
    for invalid in ({**valid, "data": ["not-an-object"]}, {**valid, "aggregate_id": "tenant-a:"}):
        invalid["data_digest"] = canonical_digest(invalid["data"])
        assert not _event_schema_accepts(schema_path, invalid)
        with pytest.raises(ValidationError):
            ControlPlaneEvent[object](**invalid)


def test_control_plane_catalogue_is_registered_without_claiming_implementation() -> None:
    """Consumers need the authoritative entry before they can depend on this catalogue."""
    repository_root = Path(__file__).resolve().parents[4]
    registry = json.loads(
        (repository_root / "acceptance" / "release" / "v1" / "interface-registry.yaml").read_text(encoding="utf-8")
    )
    entries = {entry["id"]: entry for entry in registry["interfaces"]}
    expected_ids = {
        "IF-REST-CONTROL-PLANE-BOOTSTRAP",
        "IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND",
        "IF-EVENT-CONTROL-USER-CONTEXT-CHANGED",
        "IF-EVENT-CONTROL-AUTHORIZATION-CHANGED",
        "IF-EVENT-CONTROL-TENANT-CONFIG-CHANGED",
    }

    assert set(entries) >= expected_ids
    for interface_id in expected_ids:
        entry = entries[interface_id]
        assert "contract catalogue" in entry["provider"]
        assert entry["e2e"].startswith("NOT_IMPLEMENTED")
        assert entry["rollback"].startswith("restore previous compatible catalogue")

    requirements = json.loads(
        (repository_root / "acceptance" / "release" / "v1" / "requirements.yaml").read_text(encoding="utf-8")
    )
    bound_interface_ids = {
        interface_id
        for requirement in requirements["requirements"]
        for interface_id in requirement["interface_ids"]
    }
    assert expected_ids <= bound_interface_ids


def test_control_plane_catalogue_binds_source_requirements_and_consumers() -> None:
    """Generic contracts belong to M12/M13 sources, not the M01 projection consumer."""
    repository_root = Path(__file__).resolve().parents[4]
    requirements = json.loads(
        (repository_root / "acceptance" / "release" / "v1" / "requirements.yaml").read_text(encoding="utf-8")
    )
    requirements_by_id = {entry["id"]: entry for entry in requirements["requirements"]}
    catalogue_interfaces = {
        "IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND",
        "IF-EVENT-CONTROL-AUTHORIZATION-CHANGED",
        "IF-EVENT-CONTROL-TENANT-CONFIG-CHANGED",
    }

    assert catalogue_interfaces.isdisjoint(
        requirements_by_id["REQ-M01-USERCONTEXTPROJECTION-UPDATE"]["interface_ids"]
    )
    assert "IF-REST-CONTROL-PLANE-BOOTSTRAP" in requirements_by_id[
        "REQ-M01-USERCONTEXTPROJECTION-CREATE"
    ]["interface_ids"]
    assert "IF-EVENT-CONTROL-USER-CONTEXT-CHANGED" in requirements_by_id[
        "REQ-M01-USERCONTEXTPROJECTION-UPDATE"
    ]["interface_ids"]
    assert {
        "IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND",
        "IF-EVENT-CONTROL-AUTHORIZATION-CHANGED",
    } <= set(requirements_by_id["REQ-M12-DYNAMICROLE-UPDATE"]["interface_ids"])
    assert {
        "IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND",
        "IF-EVENT-CONTROL-AUTHORIZATION-CHANGED",
    } <= set(requirements_by_id["REQ-M12-POLICYDEFINITION-VERSION-UPDATE"]["interface_ids"])
    assert {
        "IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND",
        "IF-EVENT-CONTROL-TENANT-CONFIG-CHANGED",
    } <= set(requirements_by_id["REQ-M13-CONFIGVALUE-OVERRIDE-UPDATE"]["interface_ids"])
    assert {
        "IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND",
        "IF-EVENT-CONTROL-TENANT-CONFIG-CHANGED",
    } <= set(requirements_by_id["REQ-M13-CONFIGRELEASE-UPDATE"]["interface_ids"])

    registry = json.loads(
        (repository_root / "acceptance" / "release" / "v1" / "interface-registry.yaml").read_text(encoding="utf-8")
    )
    entries = {entry["id"]: entry for entry in registry["interfaces"]}
    assert set(entries["IF-REST-CONTROL-PLANE-LIFECYCLE-COMMAND"]["consumers"]) == {
        "future authorized lifecycle-command client"
    }
    assert set(entries["IF-EVENT-CONTROL-AUTHORIZATION-CHANGED"]["consumers"]) == {
        "M01 UserContextProjection invalidation consumer (future)",
        "future Runtime authorization projection consumer",
    }
    assert set(entries["IF-EVENT-CONTROL-TENANT-CONFIG-CHANGED"]["consumers"]) == {
        "M01 UserContextProjection invalidation consumer (future)",
        "future Runtime tenant-configuration projection consumer",
    }
    for interface_id in catalogue_interfaces:
        assert "source-only" in entries[interface_id]["provider"]
        assert all("producer" not in consumer for consumer in entries[interface_id]["consumers"])
