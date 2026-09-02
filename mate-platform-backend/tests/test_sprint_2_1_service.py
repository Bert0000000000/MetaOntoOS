"""Sprint 2.1 contract tests for the M04 and M07 lifecycle skeleton."""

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
SPEC = spec_from_file_location("sprint_2_1_server", MODULE_PATH)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"cannot load sprint service module from {MODULE_PATH}")
MODULE = module_from_spec(SPEC)
sys.modules[SPEC.name] = MODULE
SPEC.loader.exec_module(MODULE)  # type: ignore[union-attr]

create_server = MODULE.create_server
STATE = MODULE.STATE

M04_COLLECTIONS = (
    "applicationdefinition",
    "applicationversionmanifest",
    "applicationpackagerelease",
    "templatedefinitionversion",
    "outputprofile",
    "pageformdashboard",
    "mcpappuiextension",
    "pluginconnector",
    "marketplaceentry",
    "applicationinstallplan",
    "applicationinstance",
    "subscriptionreview",
)

M07_COLLECTIONS = (
    "capabilitydefinition",
    "skilldefinition",
    "skillversion",
    "skillinputoutputschema",
    "skilldependencybinding",
    "skilltestsuite",
    "skillevaluationrun",
    "skillpackagerelease",
    "skillconsumerbinding",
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


@pytest.mark.parametrize(
    ("module", "scope", "module_name"),
    (
        ("m04", "application", "Applications & Outputs"),
        ("m07", "capability", "Skills & Capability"),
    ),
)
def test_sprint_2_1_module_root_exposes_authorized_projection(
    module: str,
    scope: str,
    module_name: str,
) -> None:
    with _run_service() as (host, port):
        status, payload = _request(
            f"http://{host}:{port}/api/v1/{module}",
            headers=_headers(),
        )

    assert status == 200
    assert payload["module"] == module
    assert payload["module_name"] == module_name
    assert payload["scope"] == scope
    assert payload["operations"] == ["create", "read", "update", "retire"]
    assert payload["module_root"] == f"/api/v1/{module}"
    assert payload["tenant_id"] == "tenant-1"


@pytest.mark.parametrize(
    ("module", "collection"),
    tuple(("m04", collection) for collection in M04_COLLECTIONS)
    + tuple(("m07", collection) for collection in M07_COLLECTIONS),
)
def test_sprint_2_1_registered_collection_starts_empty(module: str, collection: str) -> None:
    with _run_service() as (host, port):
        status, payload = _request(
            f"http://{host}:{port}/api/v1/{module}/{collection}",
            headers=_headers(),
        )

    assert status == 200
    assert payload["module"] == module
    assert payload["collection"] == collection
    assert payload["items"] == []
    assert payload["count"] == 0


@pytest.mark.parametrize(
    ("module", "collection"),
    (("m04", "applicationdefinition"), ("m07", "skilldefinition")),
)
def test_sprint_2_1_primary_collection_supports_lifecycle_roundtrip(module: str, collection: str) -> None:
    with _run_service() as (host, port):
        url = f"http://{host}:{port}/api/v1/{module}/{collection}"
        status, created = _request(
            url,
            method="POST",
            headers={**_headers(), "Idempotency-Key": f"{module}-create-1"},
            payload={"tenant": "tenant-1", "status": "created", "name": "contract-smoke"},
        )
        assert status == 201
        object_id = str(created["id"])
        assert created["collection"] == collection
        assert created["tenant_id"] == "tenant-1"

        status, listed = _request(url, headers=_headers())
        assert status == 200
        assert listed["count"] == 1

        status, read = _request(f"{url}/{object_id}", headers=_headers())
        assert status == 200
        assert read["id"] == object_id

        status, updated = _request(
            f"{url}/{object_id}",
            method="PUT",
            headers=_headers(),
            payload={"status": "active", "name": "contract-smoke-updated"},
        )
        assert status == 200
        assert updated["status"] == "active"
        assert updated["name"] == "contract-smoke-updated"

        status, retired = _request(f"{url}/{object_id}", method="DELETE", headers=_headers())
        assert status == 200
        assert retired == {"status": "retired", "id": object_id, "collection": collection}


@pytest.mark.parametrize(
    ("module", "collection"),
    (("m04", "applicationdefinition"), ("m07", "skilldefinition")),
)
def test_sprint_2_1_collection_fails_closed_without_dual_subject(module: str, collection: str) -> None:
    with _run_service() as (host, port):
        status, payload = _request(f"http://{host}:{port}/api/v1/{module}/{collection}")

    assert status == 401
    assert payload["error_code"] == "AUTHORIZED_SUBJECT_MISSING"


@pytest.mark.parametrize("module", ("m04", "m07"))
def test_sprint_2_1_unknown_collection_is_rejected(module: str) -> None:
    with _run_service() as (host, port):
        status, payload = _request(
            f"http://{host}:{port}/api/v1/{module}/notregistered",
            headers=_headers(),
        )

    assert status == 404
    assert payload["error_code"] == "UNKNOWN_COLLECTION"


def test_sprint_2_1_tenant_cannot_read_another_tenants_application() -> None:
    with _run_service() as (host, port):
        url = f"http://{host}:{port}/api/v1/m04/applicationdefinition"
        status, created = _request(
            url,
            method="POST",
            headers=_headers("tenant-1"),
            payload={"tenant": "tenant-1", "status": "created", "name": "private-app"},
        )
        assert status == 201

        status, payload = _request(f"{url}/{created['id']}", headers=_headers("tenant-2"))

    assert status == 404
    assert payload["error_code"] == "NOT_FOUND"
