"""OpenAPI 3.1 normalization checks for source-only service catalogues."""

from __future__ import annotations

import json
from pathlib import Path

CONTRACTS_ROOT = Path(__file__).resolve().parents[1]
SERVICES_ROOT = CONTRACTS_ROOT / "openapi" / "services"

EXPECTED_ORCHESTRATOR_PATHS = {
    "/api/v1/runtime/sessions",
    "/api/v1/runtime/work-items",
    "/api/v1/runtime/runs",
    "/api/v1/runtime/runs/{run_id}",
    "/api/v1/runtime/runs/{run_id}:pause",
    "/api/v1/runtime/runs/{run_id}:resume",
    "/api/v1/runtime/runs/{run_id}:cancel",
    "/api/v1/runtime/runs/{run_id}:retry",
    "/api/v1/runtime/runs/{run_id}/subruns",
    "/api/v1/runtime/host-sessions",
    "/api/v1/runtime/runs/{run_id}/lease",
    "/api/v1/runtime/runs/{run_id}/checkpoints",
    "/api/v1/runtime/runs/{run_id}/availability",
    "/api/v1/runtime/projections/{host_session_id}",
    "/api/v1/runtime/assembly-plans",
    "/api/v1/runtime/ephemeral-employees",
    "/api/v1/runtime/assembly-receipts",
    "/api/v1/employees",
    "/api/v1/employees/{employee_id}/versions",
    "/api/v1/employees/packages",
    "/api/v1/employees/instances",
    "/api/v1/employees/assignments",
    "/api/v1/employees/teams",
    "/api/v1/employees/projections",
    "/api/v1/hosts",
    "/api/v1/hosts/contracts",
    "/api/v1/hosts/connectors",
    "/api/v1/hosts/connector-instances",
}
REQUIRED_ERRORS = {"401", "403", "404", "409", "412", "422", "503"}
MUTATING_METHODS = {"post", "put", "patch", "delete"}
FORBIDDEN_AUTHORITY_FIELDS = {
    "tenant_id",
    "human_id",
    "employee_id",
    "authorization_scope",
    "authorization_digest",
    "policy_watermark",
    "relationship_watermark",
    "revocation_watermark",
    "state",
}


def _load_catalogue(name: str) -> dict[str, object]:
    return json.loads((SERVICES_ROOT / name).read_text(encoding="utf-8"))


def test_every_service_catalogue_is_json_compatible_openapi_31_with_unique_operations() -> (
    None
):
    """Invalid YAML or duplicate operation IDs would break generated consumers."""
    operation_ids: list[str] = []
    for path in sorted(SERVICES_ROOT.glob("*.yaml")):
        document = json.loads(path.read_text(encoding="utf-8"))
        assert document["openapi"] == "3.1.0"
        assert "implementation" not in str(document["info"]["description"]).lower()
        for path_item in document["paths"].values():
            for method, operation in path_item.items():
                if method in {"get", "post", "put", "patch", "delete"}:
                    operation_ids.append(operation["operationId"])
    assert operation_ids
    assert len(operation_ids) == len(set(operation_ids))


def test_orchestrator_catalogue_covers_runtime_employee_and_host_matrix() -> None:
    """Dropping any first-release matrix route must fail contract normalization."""
    document = _load_catalogue("orchestrator.yaml")
    assert set(document["paths"]) == EXPECTED_ORCHESTRATOR_PATHS
    assert (
        document["info"]["title"]
        == "MetaPlatform Runtime Employee Host V1 Contract Catalogue"
    )


def test_orchestrator_operations_fail_closed_with_version_idempotency_and_typed_errors() -> (
    None
):
    """A write lacking CAS/idempotency or an operation lacking stable errors is unsafe."""
    document = _load_catalogue("orchestrator.yaml")
    for path_item in document["paths"].values():
        for method, operation in path_item.items():
            if method not in {"get", "post", "put", "patch", "delete"}:
                continue
            assert operation["security"] == [{"bearerAuth": []}]
            assert REQUIRED_ERRORS.issubset(operation["responses"])
            if method in MUTATING_METHODS:
                header_refs = {
                    parameter.get("$ref")
                    for parameter in operation.get("parameters", [])
                    if isinstance(parameter, dict)
                }
                assert header_refs.issuperset(
                    {
                        "#/components/parameters/IfMatch",
                        "#/components/parameters/IdempotencyKey",
                    }
                )

    unavailable = document["components"]["responses"]["CapabilityUnavailable"]
    assert (
        unavailable["content"]["application/json"]["example"]["code"]
        == "CAPABILITY_UNAVAILABLE"
    )


def test_host_facing_requests_cannot_supply_runtime_or_authorization_authority() -> (
    None
):
    """A request schema must not let a host manufacture trusted identity or Run state."""
    document = _load_catalogue("orchestrator.yaml")
    schemas = document["components"]["schemas"]
    for schema_name in (
        "RuntimeCommandRequest",
        "HostSessionRequest",
        "ProjectionRequest",
    ):
        properties = set(schemas[schema_name].get("properties", {}))
        assert properties.isdisjoint(FORBIDDEN_AUTHORITY_FIELDS)
    assert set(schemas["HostCapabilityContract"]["properties"]["host"]["enum"]) == {
        "codex",
        "claude-code",
        "deepseek-harness",
        "hermes",
    }
    assert "dsh" not in json.dumps(schemas["HostCapabilityContract"])


def test_orchestrator_catalogue_references_all_versioned_event_schemas() -> None:
    """Every advertised emitted domain event must resolve to one owned schema file."""
    document = _load_catalogue("orchestrator.yaml")
    event_refs = {
        entry["$ref"]
        for entry in document["components"]["schemas"]["DomainEvent"]["oneOf"]
    }
    assert event_refs == {
        "../../events/runtime.v1.schema.json",
        "../../events/employee.v1.schema.json",
        "../../events/host.v1.schema.json",
    }
    for reference in event_refs:
        assert (SERVICES_ROOT / reference).resolve().is_file()
