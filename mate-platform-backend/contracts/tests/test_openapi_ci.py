"""OpenAPI 3.1 normalization checks for source-only service catalogues."""

from __future__ import annotations

import json
from pathlib import Path

CONTRACTS_ROOT = Path(__file__).resolve().parents[1]
SERVICES_ROOT = CONTRACTS_ROOT / "openapi" / "services"

EXPECTED_ORCHESTRATOR_PATHS = {
    "/api/v1/runtime/sessions",
    "/api/v1/runtime/work-items",
    "/api/v1/runtime/work-items/{work_item_id}",
    "/api/v1/runtime/runs",
    "/api/v1/runtime/runs/{run_id}",
    "/api/v1/runtime/runs/{run_id}/commands/{idempotency_key}",
    "/api/v1/runtime/runs/{run_id}:pause",
    "/api/v1/runtime/runs/{run_id}:resume",
    "/api/v1/runtime/runs/{run_id}:cancel",
    "/api/v1/runtime/runs/{run_id}:retry",
    "/api/v1/runtime/runs/{run_id}/subruns",
    "/api/v1/runtime/runs/{run_id}/subruns/{subrun_id}",
    "/api/v1/runtime/host-sessions",
    "/api/v1/runtime/host-sessions/{host_session_id}",
    "/api/v1/runtime/runs/{run_id}/lease",
    "/api/v1/runtime/runs/{run_id}/leases",
    "/api/v1/runtime/runs/{run_id}/checkpoints",
    "/api/v1/runtime/runs/{run_id}/checkpoints/{sequence}",
    "/api/v1/runtime/runs/{run_id}/availability",
    "/api/v1/runtime/projections/{host_session_id}",
    "/api/v1/runtime/assembly-plans",
    "/api/v1/runtime/ephemeral-employees",
    "/api/v1/runtime/assembly-receipts",
    "/api/v1/runtime/dlq",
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
OPERATION_SCHEMAS: dict[str, tuple[str | None, str]] = {
    "createBusinessSession": ("CreateBusinessSessionRequest", "BusinessSession"),
    "createWorkItem": ("CreateWorkItemRequest", "WorkItemRead"),
    "getWorkItem": (None, "WorkItemRead"),
    "updateWorkItem": ("UpdateWorkItemRequest", "WorkItemRead"),
    "createEmployeeRun": ("CreateRunRequest", "EmployeeRun"),
    "getEmployeeRun": (None, "EmployeeRun"),
    "getRuntimeCommand": (None, "RuntimeCommand"),
    "pauseEmployeeRun": ("RuntimeCommandRequest", "EmployeeRun"),
    "resumeEmployeeRun": ("RuntimeCommandRequest", "EmployeeRun"),
    "cancelEmployeeRun": ("RuntimeCommandRequest", "EmployeeRun"),
    "retryEmployeeRun": ("RuntimeCommandRequest", "EmployeeRun"),
    "createDelegatedSubRun": ("DelegationRequest", "SubRun"),
    "getRunSubRun": (None, "SubRun"),
    "listRunSubRuns": (None, "SubRunList"),
    "createHostSession": ("HostSessionRequest", "HostSession"),
    "getHostSession": (None, "HostSession"),
    "acquireExecutionLease": ("AcquireLeaseRequest", "LeaseToken"),
    "getExecutionLease": (None, "LeaseToken"),
    "listExecutionLeaseHistory": (None, "LeaseTokenList"),
    "appendRunCheckpoint": ("AppendCheckpointRequest", "RunCheckpoint"),
    "getRunCheckpoint": (None, "RunCheckpoint"),
    "listRunCheckpoints": (None, "RunCheckpointList"),
    "getRunCapabilityAvailability": (None, "CapabilityAvailabilityProjection"),
    "getHostRuntimeProjection": (None, "HostRuntimeProjection"),
    "createEmployeeAssemblyPlan": (
        "CreateEmployeeAssemblyPlanRequest",
        "EmployeeAssemblyPlan",
    ),
    "listEphemeralEmployeeInstances": (None, "EphemeralEmployeeInstanceList"),
    "listEmployeeAssemblyReceipts": (None, "AssemblyReceiptList"),
    "listRuntimeDeadLetterQueue": (None, "DeadLetterQueueEntryList"),
    "createEmployeeDefinition": (
        "CreateEmployeeDefinitionRequest",
        "EmployeeDefinition",
    ),
    "createEmployeeVersion": ("CreateEmployeeVersionRequest", "EmployeeVersion"),
    "publishEmployeePackage": ("PublishEmployeePackageRequest", "EmployeePackage"),
    "createEmployeeInstance": ("CreateEmployeeInstanceRequest", "EmployeeInstance"),
    "createEmployeeAssignment": (
        "CreateEmployeeAssignmentRequest",
        "EmployeeAssignment",
    ),
    "createEmployeeTeam": ("CreateEmployeeTeamRequest", "EmployeeTeam"),
    "listEmployeeProjections": (None, "EmployeeProjectionList"),
    "listCanonicalHosts": (None, "HostTypeList"),
    "listHostCapabilityContracts": (None, "HostCapabilityContractList"),
    "listHostConnectorDefinitions": (None, "HostConnectorDefinitionList"),
    "registerHostConnectorInstance": (
        "RegisterHostConnectorInstanceRequest",
        "HostConnectorInstance",
    ),
}


def _load_catalogue(name: str) -> dict[str, object]:
    return json.loads((SERVICES_ROOT / name).read_text(encoding="utf-8"))


def _request_schema_ref(
    document: dict[str, object], request_body: dict[str, object]
) -> str:
    if "$ref" in request_body:
        component = request_body["$ref"].rsplit("/", maxsplit=1)[-1]
        request_body = document["components"]["requestBodies"][component]
    return request_body["content"]["application/json"]["schema"]["$ref"]


def _response_schema_ref(
    document: dict[str, object], response: dict[str, object]
) -> str:
    if "$ref" in response:
        component = response["$ref"].rsplit("/", maxsplit=1)[-1]
        response = document["components"]["responses"][component]
    return response["content"]["application/json"]["schema"]["$ref"]


def _resolve_ref(
    document_path: Path, document: dict[str, object], reference: str
) -> object:
    relative_path, _, fragment = reference.partition("#")
    target_document = document
    if relative_path:
        target_path = (document_path.parent / relative_path).resolve()
        target_document = json.loads(target_path.read_text(encoding="utf-8"))

    value: object = target_document
    if not fragment:
        return value
    assert fragment.startswith("/")
    for segment in fragment.removeprefix("/").split("/"):
        assert isinstance(value, dict)
        value = value[segment.replace("~1", "/").replace("~0", "~")]
    return value


def _all_refs(value: object) -> list[str]:
    if isinstance(value, dict):
        refs = [value["$ref"]] if "$ref" in value else []
        return refs + [ref for child in value.values() for ref in _all_refs(child)]
    if isinstance(value, list):
        return [ref for child in value for ref in _all_refs(child)]
    return []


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
    assert set(document["components"]["schemas"]["RunState"]["enum"]) == {
        "PENDING",
        "RUNNING",
        "WAITING",
        "FAILED",
        "SUCCEEDED",
        "CANCELLED",
    }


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


def test_every_operation_binds_its_precise_request_and_success_response_schema() -> (
    None
):
    """Generic payloads cannot serve as authoritative contracts for advertised routes."""
    document = _load_catalogue("orchestrator.yaml")
    schemas = document["components"]["schemas"]
    assert "GenericMutationRequest" not in schemas
    assert "AcceptedFact" not in document["components"]["responses"]
    assert "WorkItem" not in document["components"]["responses"]

    seen: set[str] = set()
    for path_item in document["paths"].values():
        for method, operation in path_item.items():
            if method not in {"get", "post", "put", "patch", "delete"}:
                continue
            operation_id = operation["operationId"]
            expected_request, expected_response = OPERATION_SCHEMAS[operation_id]
            seen.add(operation_id)

            if expected_request is None:
                assert "requestBody" not in operation
            else:
                request_ref = _request_schema_ref(document, operation["requestBody"])
                assert request_ref == f"#/components/schemas/{expected_request}"
                request_schema = schemas[expected_request]
                assert request_schema["type"] == "object"
                assert request_schema["additionalProperties"] is False

            success_responses = [
                response
                for status, response in operation["responses"].items()
                if status.startswith("2")
            ]
            assert len(success_responses) == 1
            response_ref = _response_schema_ref(document, success_responses[0])
            assert response_ref == f"#/components/schemas/{expected_response}"
            response_schema = schemas[expected_response]
            assert response_schema["type"] in {"object", "array"}
            if response_schema["type"] == "object":
                assert response_schema["additionalProperties"] is False

    assert seen == set(OPERATION_SCHEMAS)
    for request_schema, response_schema in OPERATION_SCHEMAS.values():
        if request_schema is not None:
            assert request_schema in schemas
        assert response_schema in schemas

    document_path = SERVICES_ROOT / "orchestrator.yaml"
    for reference in _all_refs(document):
        assert _resolve_ref(document_path, document, reference) is not None


def test_orchestrator_consumes_the_control_plane_user_context_projection() -> None:
    """Runtime must not redefine the closed projection supplied by Control Plane."""
    orchestrator_path = SERVICES_ROOT / "orchestrator.yaml"
    orchestrator = _load_catalogue(orchestrator_path.name)
    control_plane = _load_catalogue("control-plane.yaml")
    runtime_schemas = orchestrator["components"]["schemas"]

    assert "UserContextProjection" not in runtime_schemas
    reference = runtime_schemas["HostRuntimeProjection"]["properties"]["user_context"][
        "$ref"
    ]
    assert reference == "./control-plane.yaml#/components/schemas/BoundUserContextProjection"
    assert (
        _resolve_ref(orchestrator_path, orchestrator, reference)
        == control_plane["components"]["schemas"]["BoundUserContextProjection"]
    )

    provider_schema = control_plane["components"]["schemas"]["BoundUserContextProjection"]
    assert {"display_name", "preferences"}.issubset(provider_schema["required"])
    assert {
        "policy_watermark",
        "relationship_watermark",
        "revocation_watermark",
        "config_watermark",
        "host_instance_id",
    }.issubset(provider_schema["required"])


def test_assembly_receipt_schema_exposes_versioned_terminal_result() -> None:
    document = _load_catalogue("orchestrator.yaml")
    receipt = document["components"]["schemas"]["AssemblyReceipt"]

    assert receipt["properties"]["schema_version"] == {"const": "1.1"}
    assert receipt["properties"]["receipt_kind"]["enum"] == [
        "ASSEMBLED",
        "CLEANED",
        "REVOKED",
        "EXPIRED",
    ]
    assert "receipt_kind" in receipt["required"]


def test_host_facing_requests_cannot_supply_runtime_or_authorization_authority() -> (
    None
):
    """A request schema must not let a host manufacture trusted identity or Run state."""
    document = _load_catalogue("orchestrator.yaml")
    schemas = document["components"]["schemas"]
    for schema_name in (
        "RuntimeCommandRequest",
        "HostSessionRequest",
        "RegisterHostConnectorInstanceRequest",
    ):
        properties = set(schemas[schema_name].get("properties", {}))
        assert properties.isdisjoint(FORBIDDEN_AUTHORITY_FIELDS)
    assert "tenant_id" not in schemas["HostSessionRequest"]["properties"]
    assert {"tenant_id", "business_session_id"}.issubset(
        schemas["HostSession"]["properties"]
    )
    assert set(schemas["HostId"]["enum"]) == {
        "codex",
        "claude-code",
        "deepseek-harness",
        "hermes",
    }
    assert "dsh" not in json.dumps(schemas["HostCapabilityContract"])
    contract_items = schemas["HostCapabilityContractList"]["items"]
    assert contract_items["$ref"] == "#/components/schemas/HostCapabilityContract"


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
