"""Sprint 3.2 HTTP contract tests for the M09 Action and Workflow control face."""

from __future__ import annotations

import json
import sys
import threading
import urllib.error
import urllib.request
from contextlib import contextmanager
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from typing import ContextManager

import pytest


PROJECT_ROOT = Path(__file__).resolve().parents[2]
MODULE_PATH = PROJECT_ROOT / "mate-platform-backend" / "services" / "sprint_1_1" / "server.py"
SPEC = spec_from_file_location("sprint_3_2_server", MODULE_PATH)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"cannot load sprint service module from {MODULE_PATH}")
MODULE = module_from_spec(SPEC)
sys.modules[SPEC.name] = MODULE
SPEC.loader.exec_module(MODULE)  # type: ignore[union-attr]

STATE = MODULE.STATE
create_server = MODULE.create_server


M09_COLLECTIONS = (
    "actiondefinition",
    "actionversion",
    "ontologyactionbinding",
    "actionimplementationbinding",
    "actionriskpolicy",
    "prepostcondition",
    "compensationdefinition",
    "intelligentorchestrationdefinitionversion",
    "orchestrationplan",
    "workflowdefinitionversion",
    "workflownodeedge",
    "triggerschedule",
    "workflowexecution",
    "activityledgerinbox",
)


@pytest.fixture(autouse=True)
def _reset_service_state() -> None:
    STATE._data.clear()
    STATE._create_idempotency_index.clear()
    STATE._update_idempotency_index.clear()
    yield


def _headers(tenant: str = "tenant-1") -> dict[str, str]:
    suffix = tenant.removeprefix("tenant-")
    return {
        "X-Tenant-Id": tenant,
        "X-Human-Subject": f"human-{suffix}",
        "X-Employee-Subject": f"employee-{suffix}",
    }


@contextmanager
def _run_service() -> ContextManager[tuple[str, int]]:
    server = create_server(host="127.0.0.1", port=0)
    host, port = server.server_address
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield (host, port)
    finally:
        server.shutdown()
        server.server_close()


def _request(
    url: str,
    *,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    payload: dict[str, object] | None = None,
) -> tuple[int, dict[str, object]]:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    request_headers = dict(headers or {})
    if data is not None:
        request_headers["Content-Type"] = "application/json"
    request = urllib.request.Request(url, headers=request_headers, method=method, data=data)
    try:
        with urllib.request.urlopen(request) as response:
            return response.status, json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read().decode("utf-8"))


def test_sprint_3_2_module_root_exposes_action_workflow_projection() -> None:
    with _run_service() as (host, port):
        status, payload = _request(f"http://{host}:{port}/api/v1/m09", headers=_headers())

    assert status == 200
    assert payload["module"] == "m09"
    assert payload["module_name"] == "Action & Workflow"
    assert payload["scope"] == "orchestration"
    assert payload["operations"] == ["create", "read", "update", "retire"]
    assert payload["module_root"] == "/api/v1/m09"
    assert payload["tenant_id"] == "tenant-1"


@pytest.mark.parametrize("collection", M09_COLLECTIONS)
def test_sprint_3_2_m09_canonical_collections_start_empty(collection: str) -> None:
    with _run_service() as (host, port):
        status, payload = _request(f"http://{host}:{port}/api/v1/m09/{collection}", headers=_headers())

    assert status == 200
    assert payload["module"] == "m09"
    assert payload["collection"] == collection
    assert payload["count"] == 0
    assert payload["items"] == []


def test_sprint_3_2_m09_collection_roundtrip_is_tenant_isolated_and_idempotent() -> None:
    with _run_service() as (host, port):
        base = f"http://{host}:{port}/api/v1/m09/actiondefinition"
        headers = {**_headers(), "Idempotency-Key": "m09-actiondefinition-idem-01"}
        status, created = _request(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "name": "action-alpha"},
        )
        assert status == 201
        object_id = str(created["id"])

        status, replay = _request(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "name": "action-alpha"},
        )
        assert status == 200
        assert replay["id"] == object_id

        status, listed = _request(base, headers=_headers())
        assert status == 200
        assert listed["count"] == 1

        status, other_tenant = _request(base, headers=_headers("tenant-2"))
        assert status == 200
        assert other_tenant["module"] == "m09"
        assert other_tenant["collection"] == "actiondefinition"
        assert other_tenant["count"] == 0
        assert other_tenant["items"] == []

        status, inaccessible = _request(f"{base}/{object_id}", headers=_headers("tenant-2"))
        assert status == 404
        assert inaccessible["error_code"] == "NOT_FOUND"


@pytest.mark.parametrize("collection", ("marketplaceentry", "pluginconnector"))
def test_sprint_3_2_m09_rejects_legacy_marketplace_collections(collection: str) -> None:
    with _run_service() as (host, port):
        status, payload = _request(f"http://{host}:{port}/api/v1/m09/{collection}", headers=_headers())

    assert status == 404
    assert payload["error_code"] == "UNKNOWN_COLLECTION"


@pytest.mark.parametrize(
    ("headers", "expected_status", "expected_error"),
    (
        ({}, 401, "AUTHORIZED_SUBJECT_MISSING"),
        ({"X-Human-Subject": "human-1", "X-Employee-Subject": "employee-1"}, 401, "AUTHORIZED_SUBJECT_MISSING"),
        ({"X-Tenant-Id": "tenant-1", "X-Employee-Subject": "employee-1"}, 401, "AUTHORIZED_SUBJECT_MISSING"),
        ({"X-Tenant-Id": "tenant-1", "X-Human-Subject": "human-1"}, 401, "AUTHORIZED_SUBJECT_MISSING"),
        ({"X-Tenant-Id": "tenant-invalid", "X-Human-Subject": "human-1", "X-Employee-Subject": "employee-1"}, 403, "POLICY_DENIED"),
        ({"X-Tenant-Id": "tenant-1", "X-Human-Subject": "human-invalid", "X-Employee-Subject": "employee-1"}, 403, "POLICY_DENIED"),
        ({"X-Tenant-Id": "tenant-1", "X-Human-Subject": "human-1", "X-Employee-Subject": "employee-invalid"}, 403, "POLICY_DENIED"),
    ),
)
def test_sprint_3_2_m09_fails_closed_for_missing_or_invalid_subject_headers(
    headers: dict[str, str], expected_status: int, expected_error: str
) -> None:
    with _run_service() as (host, port):
        status, payload = _request(f"http://{host}:{port}/api/v1/m09/actiondefinition", headers=headers)

    assert status == expected_status
    assert payload["error_code"] == expected_error
