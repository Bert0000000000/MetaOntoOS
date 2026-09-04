"""Sprint 2.3 compatibility tests for M04 marketplace collections."""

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
SPEC = spec_from_file_location("sprint_2_3_server", MODULE_PATH)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"cannot load sprint service module from {MODULE_PATH}")
MODULE = module_from_spec(SPEC)
sys.modules[SPEC.name] = MODULE
SPEC.loader.exec_module(MODULE)  # type: ignore[union-attr]

STATE = MODULE.STATE
create_server = MODULE.create_server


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


def test_sprint_2_3_m04_module_root_exposes_marketplace_compatibility_projection() -> None:
    with _run_service() as (host, port):
        status, payload = _request(
            f"http://{host}:{port}/api/v1/m04",
            headers=_headers(),
        )

    assert status == 200
    assert payload["module"] == "m04"
    assert payload["module_name"] == "Applications & Outputs"
    assert payload["scope"] == "application"
    assert payload["operations"] == ["create", "read", "update", "retire"]
    assert payload["module_root"] == "/api/v1/m04"
    assert payload["tenant_id"] == "tenant-1"


@pytest.mark.parametrize("collection", ("marketplaceentry", "pluginconnector"))
def test_sprint_2_3_m04_marketplace_compatibility_collections_start_empty(collection: str) -> None:
    with _run_service() as (host, port):
        status, payload = _request(
            f"http://{host}:{port}/api/v1/m04/{collection}",
            headers=_headers(),
        )

    assert status == 200
    assert payload["module"] == "m04"
    assert payload["collection"] == collection
    assert payload["count"] == 0
    assert payload["items"] == []


def test_sprint_2_3_m04_marketplaceentry_roundtrip() -> None:
    with _run_service() as (host, port):
        base = f"http://{host}:{port}/api/v1/m04/marketplaceentry"
        status, created = _request(
            base,
            method="POST",
            headers={**_headers(), "Idempotency-Key": "m09-marketplace-roundtrip"},
            payload={"tenant": "tenant-1", "status": "created", "name": "marketplace-entry"},
        )
        assert status == 201
        object_id = str(created["id"])
        assert created["collection"] == "marketplaceentry"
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
            payload={"status": "active", "name": "marketplace-entry-active"},
        )
        assert update_status == 200
        assert updated["status"] == "active"

        delete_status, retired = _request(
            f"{base}/{object_id}",
            method="DELETE",
            headers=_headers(),
        )
        assert delete_status == 200
        assert retired == {"status": "retired", "id": object_id, "collection": "marketplaceentry"}


@pytest.mark.parametrize("collection", ("marketplaceentryx", "pluginconnectorx"))
def test_sprint_2_3_m04_unknown_collection_is_rejected(collection: str) -> None:
    with _run_service() as (host, port):
        status, payload = _request(
            f"http://{host}:{port}/api/v1/m04/{collection}",
            headers=_headers(),
        )
    assert status == 404
    assert payload["error_code"] == "UNKNOWN_COLLECTION"


def test_sprint_2_3_m04_marketplace_collection_is_idempotent_with_same_key() -> None:
    with _run_service() as (host, port):
        headers = {**_headers(), "Idempotency-Key": "m09-idempotent"}
        base = f"http://{host}:{port}/api/v1/m04/marketplaceentry"
        status, first = _request(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "name": "entry-a"},
        )
        assert status == 201

        status, replay = _request(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "name": "entry-a"},
        )
        assert status == 200
        assert replay["id"] == first["id"]
        assert replay["tenant_id"] == "tenant-1"


def test_sprint_2_3_m04_marketplace_collection_fails_closed_without_dual_subject() -> None:
    with _run_service() as (host, port):
        status, payload = _request(f"http://{host}:{port}/api/v1/m04/marketplaceentry")
    assert status == 401
    assert payload["error_code"] == "AUTHORIZED_SUBJECT_MISSING"
