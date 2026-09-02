"""Sprint 2.2 contract tests for the M08 lifecycle skeleton."""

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
SPEC = spec_from_file_location("sprint_2_2_server", MODULE_PATH)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"cannot load sprint service module from {MODULE_PATH}")
MODULE = module_from_spec(SPEC)
sys.modules[SPEC.name] = MODULE
SPEC.loader.exec_module(MODULE)  # type: ignore[union-attr]

STATE = MODULE.STATE
create_server = MODULE.create_server

M08_COLLECTIONS = (
    "mcpserverdefinition",
    "mcpserverinstance",
    "tooldefinition",
    "resourcedefinition",
    "promptdefinition",
    "schemasnapshot",
    "authprofilecredentialbinding",
    "mcproute",
    "capabilitycatalogprojection",
    "consumerbinding",
    "mcpcompatibilitytest",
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


def test_sprint_2_2_module_root_exposes_mcp_projection() -> None:
    with _run_service() as (host, port):
        status, payload = _request(
            f"http://{host}:{port}/api/v1/m08",
            headers=_headers(),
        )

    assert status == 200
    assert payload["module"] == "m08"
    assert payload["module_name"] == "MCP & Host Control"
    assert payload["scope"] == "mcp"
    assert payload["operations"] == ["create", "read", "update", "retire"]
    assert payload["module_root"] == "/api/v1/m08"
    assert payload["tenant_id"] == "tenant-1"


@pytest.mark.parametrize("collection", M08_COLLECTIONS)
def test_sprint_2_2_m08_registered_collections_start_empty(collection: str) -> None:
    with _run_service() as (host, port):
        status, payload = _request(
            f"http://{host}:{port}/api/v1/m08/{collection}",
            headers=_headers(),
        )

    assert status == 200
    assert payload["module"] == "m08"
    assert payload["collection"] == collection
    assert payload["count"] == 0
    assert payload["items"] == []


@pytest.mark.parametrize("collection", ("mcpserverdefinition", "consumerbinding"))
def test_sprint_2_2_m08_collection_supports_lifecycle_roundtrip(collection: str) -> None:
    with _run_service() as (host, port):
        base = f"http://{host}:{port}/api/v1/m08/{collection}"
        status, created = _request(
            base,
            method="POST",
            headers={**_headers(), "Idempotency-Key": f"m08-{collection}-roundtrip"},
            payload={"tenant": "tenant-1", "status": "created", "name": f"{collection}-ci"},
        )
        assert status == 201
        object_id = str(created["id"])
        assert created["collection"] == collection
        assert created["tenant_id"] == "tenant-1"

        list_status, listed = _request(base, headers=_headers())
        assert list_status == 200
        assert listed["count"] == 1

        read_status, read = _request(f"{base}/{object_id}", headers=_headers())
        assert read_status == 200
        assert read["id"] == object_id

        update_status, updated = _request(
            f"{base}/{object_id}",
            method="PUT",
            headers=_headers(),
            payload={"status": "active", "name": f"{collection}-updated"},
        )
        assert update_status == 200
        assert updated["status"] == "active"

        delete_status, retired = _request(f"{base}/{object_id}", method="DELETE", headers=_headers())
        assert delete_status == 200
        assert retired == {"status": "retired", "id": object_id, "collection": collection}


@pytest.mark.parametrize("collection", ("mcpserverdefinition", "tooldefinition"))
def test_sprint_2_2_m08_unknown_collection_is_rejected(collection: str) -> None:
    with _run_service() as (host, port):
        status, payload = _request(f"http://{host}:{port}/api/v1/m08/{collection}x", headers=_headers())
    assert status == 404
    assert payload["error_code"] == "UNKNOWN_COLLECTION"


def test_sprint_2_2_m08_collection_fails_closed_without_dual_subject() -> None:
    with _run_service() as (host, port):
        status, payload = _request(f"http://{host}:{port}/api/v1/m08/mcpserverdefinition")
    assert status == 401
    assert payload["error_code"] == "AUTHORIZED_SUBJECT_MISSING"


def test_sprint_2_2_tenant_subject_mismatch_fails() -> None:
    with _run_service() as (host, port):
        status, created = _request(
            f"http://{host}:{port}/api/v1/m08/mcpserverdefinition",
            method="POST",
            headers=_headers("tenant-1"),
            payload={"tenant": "tenant-1", "status": "created", "name": "shared"},
        )
        assert status == 201
        status, payload = _request(f"http://{host}:{port}/api/v1/m08/mcpserverdefinition/{created['id']}", headers=_headers("tenant-2"))
    assert status == 404
    assert payload["error_code"] == "NOT_FOUND"


def test_sprint_2_2_m08_create_is_idempotent_with_same_key() -> None:
    with _run_service() as (host, port):
        headers = {**_headers(), "Idempotency-Key": "m08-idempotent"}
        base = f"http://{host}:{port}/api/v1/m08/mcproute"
        status, first = _request(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "name": "route-a"},
        )
        assert status == 201

        status, replay = _request(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "name": "route-a"},
        )
        assert status == 200
        assert replay["id"] == first["id"]
        assert replay["tenant_id"] == "tenant-1"
