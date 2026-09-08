"""Contract checks for the authoritative Sprint 1.2 Runtime M02 surface.

The Sprint 1.1 HTTP shim exposes generic ``/api/v1/m02/{collection}``
resources.  Runtime production wiring must instead publish the versioned
Host/Lease/Checkpoint/Command and projection routes from the OpenAPI catalogue.
These tests intentionally inspect the application OpenAPI document only; they
do not implement or exercise route business behavior.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Self

PROJECT_ROOT = Path(__file__).resolve().parents[4]
RUNTIME_SOURCE = PROJECT_ROOT / "mate-platform-backend" / "services" / "runtime"
if str(RUNTIME_SOURCE) not in sys.path:
    sys.path.insert(0, str(RUNTIME_SOURCE))


AUTH_KEY = b"runtime-contract-route-key-material-32"
CATALOGUE_PATH = (
    PROJECT_ROOT
    / "mate-platform-backend"
    / "contracts"
    / "openapi"
    / "services"
    / "orchestrator.yaml"
)

AUTHORITATIVE_OPERATION_IDS = {
    "archiveWorkItem",
    "cancelWorkItem",
    "closeWorkItem",
    "getWorkItem",
    "getWorkItemImpactReport",
    "createHostSession",
    "getExecutionLease",
    "listExecutionLeaseHistory",
    "acquireExecutionLease",
    "appendRunCheckpoint",
    "getRunCheckpoint",
    "listRunCheckpoints",
    "getRunSubRun",
    "listRunSubRuns",
    "pauseEmployeeRun",
    "resumeEmployeeRun",
    "cancelEmployeeRun",
    "retryEmployeeRun",
    "getRunCapabilityAvailability",
    "getHostRuntimeProjection",
    "listRuntimeDeadLetterQueue",
    "getRuntimeCommand",
}


class _Engine:
    def connect(self) -> Self:
        return self

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_args: object) -> None:
        return None


def _catalogue() -> dict[str, object]:
    return json.loads(CATALOGUE_PATH.read_text(encoding="utf-8"))


def _catalogue_operations() -> dict[str, tuple[str, str]]:
    operations: dict[str, tuple[str, str]] = {}
    document = _catalogue()
    for path, path_item in document["paths"].items():
        for method, operation in path_item.items():
            if method in {"get", "post", "put", "patch", "delete"}:
                operations[operation["operationId"]] = (path, method)
    return operations


def _runtime_app_paths() -> dict[str, dict[str, object]]:
    from runtime_server import create_runtime_app

    app = create_runtime_app(engine=_Engine(), verification_key=AUTH_KEY)
    return app.openapi()["paths"]


def test_runtime_app_exposes_authoritative_m02_host_lease_checkpoint_command_families() -> None:
    """Every M02 lifecycle family must resolve to its catalogue route/method."""

    catalogue_operations = _catalogue_operations()
    paths = _runtime_app_paths()

    failures: list[str] = []
    for operation_id in sorted(AUTHORITATIVE_OPERATION_IDS):
        assert operation_id in catalogue_operations, (
            f"catalogue lost authoritative M02 operation {operation_id}"
        )
        path, method = catalogue_operations[operation_id]
        if path not in paths:
            failures.append(f"missing route {method.upper()} {path} ({operation_id})")
            continue
        if method not in paths[path]:
            failures.append(
                f"missing method {method.upper()} at {path} ({operation_id})"
            )
            continue
        actual_operation_id = paths[path][method]["operationId"]
        if actual_operation_id != operation_id:
            failures.append(
                f"wrong operationId at {method.upper()} {path}: "
                f"expected {operation_id}, got {actual_operation_id}"
            )

    assert not failures, "\n".join(failures)


def test_runtime_app_exposes_projection_and_availability_surfaces_not_a_generic_dlq_shim() -> None:
    """Projection/availability are typed Runtime surfaces, not M02 collections."""

    paths = _runtime_app_paths()
    assert paths["/api/v1/runtime/projections/{host_session_id}"]["get"][
        "operationId"
    ] == "getHostRuntimeProjection"
    assert paths["/api/v1/runtime/runs/{run_id}/availability"]["get"][
        "operationId"
    ] == "getRunCapabilityAvailability"

    legacy_paths = {
        path for path in paths if path.startswith("/api/v1/m02/")
    }
    assert not legacy_paths, (
        "create_runtime_app must not advertise the Sprint 1.1 generic M02 shim "
        f"as its authoritative Runtime surface: {sorted(legacy_paths)}"
    )


def test_runtime_app_route_contract_cannot_pass_with_only_sprint_1_1_shim() -> None:
    """A generic collection route is not evidence for any authoritative family."""

    paths = _runtime_app_paths()
    authoritative_runtime_paths = {
        path
        for path in paths
        if path.startswith("/api/v1/runtime/")
        and path
        in {
            "/api/v1/runtime/work-items/{work_item_id}",
            "/api/v1/runtime/host-sessions",
            "/api/v1/runtime/runs/{run_id}/lease",
            "/api/v1/runtime/runs/{run_id}/checkpoints",
            "/api/v1/runtime/projections/{host_session_id}",
        }
    }
    assert len(authoritative_runtime_paths) == 5


def test_work_item_catalogue_and_runtime_openapi_share_priority_dependency_contract() -> None:
    """Runtime and the canonical catalogue expose the same WorkItem contract."""

    document = _catalogue()
    runtime_schema = _runtime_app_paths()["/api/v1/runtime/work-items/{work_item_id}"][
        "get"
    ]["responses"]["200"]["content"]["application/json"]["schema"]

    assert document["paths"]["/api/v1/runtime/work-items/{work_item_id}"]["get"][
        "operationId"
    ] == "getWorkItem"
    assert document["paths"]["/api/v1/runtime/work-items/{work_item_id}"]["patch"][
        "operationId"
    ] == "updateWorkItem"
    assert runtime_schema["$ref"] == "#/components/schemas/WorkItemRead"
    fields = set(document["components"]["schemas"]["WorkItemRead"]["properties"])
    assert fields == {
        "id",
        "tenant_id",
        "business_session_id",
        "state",
        "state_version",
        "assigned_employee_instance_id",
        "scopes",
        "budget",
        "deadline",
        "priority",
        "dependencies",
    }
    create_fields = document["components"]["schemas"]["CreateWorkItemRequest"]["properties"]
    assert "input_artifact_digest" not in create_fields
    assert "tenant_id" not in create_fields
    assert "human_id" not in create_fields
    assert "employee_id" not in create_fields
    assert document["components"]["schemas"]["WorkItemPriority"]["enum"] == [
        "LOW",
        "NORMAL",
        "HIGH",
        "URGENT",
    ]


def test_work_item_retire_catalogue_declares_impact_and_lifecycle_commands() -> None:
    document = _catalogue()
    paths = document["paths"]

    impact = paths["/api/v1/runtime/work-items/{work_item_id}/impact"]["get"]
    assert impact["operationId"] == "getWorkItemImpactReport"
    assert impact["responses"]["200"] == {
        "$ref": "#/components/responses/WorkItemImpactReport"
    }

    for action, operation_id in (
        ("cancel", "cancelWorkItem"),
        ("close", "closeWorkItem"),
        ("archive", "archiveWorkItem"),
    ):
        operation = paths[f"/api/v1/runtime/work-items/{{work_item_id}}:{action}"][
            "post"
        ]
        assert operation["operationId"] == operation_id
        assert operation["parameters"] == [
            {"$ref": "#/components/parameters/WorkItemId"},
            {"$ref": "#/components/parameters/IfMatch"},
            {"$ref": "#/components/parameters/IdempotencyKey"},
        ]
        assert operation["requestBody"] == {
            "required": True,
            "content": {
                "application/json": {
                    "schema": {"$ref": "#/components/schemas/WorkItemRetireRequest"}
                }
            },
        }
        assert operation["responses"]["200"] == {
            "$ref": "#/components/responses/WorkItemRead"
        }

    retire_schema = document["components"]["schemas"]["WorkItemRetireRequest"]
    assert retire_schema["additionalProperties"] is False
    assert retire_schema["required"] == ["impact_report_digest"]
    assert set(retire_schema["properties"]) == {"impact_report_digest"}
