"""Sprint 3.1 contract tests for the Data Knowledge control face."""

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
SPEC = spec_from_file_location("sprint_3_1_server", MODULE_PATH)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"cannot load sprint service module from {MODULE_PATH}")
MODULE = module_from_spec(SPEC)
sys.modules[SPEC.name] = MODULE
SPEC.loader.exec_module(MODULE)  # type: ignore[union-attr]

STATE = MODULE.STATE
create_server = MODULE.create_server


M10_COLLECTIONS = (
    "datasourcedefinition",
    "dataconnector",
    "dataconnection",
    "dataassetdataset",
    "dataproduct",
    "fieldsemanticmapping",
    "pipelinedefinitionversion",
    "pipelinerun",
    "dataqualityruleresult",
    "knowledgebase",
    "governedsourcedocument",
    "knowledgechunkindexsnapshot",
    "knowledgegraphprojection",
    "federatedquerytemplate",
    "queryexecutionevidence",
    "lineageimpactview",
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


def test_sprint_3_1_module_root_exposes_data_knowledge_projection() -> None:
    with _run_service() as (host, port):
        status, payload = _request(
            f"http://{host}:{port}/api/v1/m10",
            headers=_headers(),
        )

    assert status == 200
    assert payload["module"] == "m10"
    assert payload["module_name"] == "Data Knowledge"
    assert payload["scope"] == "data"
    assert payload["operations"] == ["create", "read", "update", "retire"]
    assert payload["module_root"] == "/api/v1/m10"
    assert payload["tenant_id"] == "tenant-1"


@pytest.mark.parametrize("collection", M10_COLLECTIONS)
def test_sprint_3_1_m10_registered_collections_start_empty(collection: str) -> None:
    with _run_service() as (host, port):
        status, payload = _request(
            f"http://{host}:{port}/api/v1/m10/{collection}",
            headers=_headers(),
        )

    assert status == 200
    assert payload["module"] == "m10"
    assert payload["collection"] == collection
    assert payload["count"] == 0
    assert payload["items"] == []


def test_sprint_3_1_m10_collection_roundtrip_and_idempotency() -> None:
    with _run_service() as (host, port):
        base = f"http://{host}:{port}/api/v1/m10/datasourcedefinition"
        idempotency_key = "m10-datasourcedefinition-idem-01"
        headers = {**_headers(), "Idempotency-Key": idempotency_key}

        status, created = _request(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "name": "datasource-alpha"},
        )
        assert status == 201
        object_id = str(created["id"])
        assert created["collection"] == "datasourcedefinition"
        assert created["tenant_id"] == "tenant-1"

        status, replay = _request(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "name": "datasource-alpha"},
        )
        assert status == 200
        assert replay["id"] == object_id

        status, list_result = _request(f"{base}", headers=_headers())
        assert status == 200
        assert list_result["count"] == 1
        assert len(list_result["items"]) == 1

        status, read = _request(f"{base}/{object_id}", headers=_headers())
        assert status == 200
        assert read["id"] == object_id
        assert read["collection"] == "datasourcedefinition"

        status, updated = _request(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"status": "active", "name": "datasource-alpha-active"},
        )
        assert status == 200
        assert updated["status"] == "active"
        assert updated["name"] == "datasource-alpha-active"

        status, retired = _request(
            f"{base}/{object_id}",
            method="DELETE",
            headers=_headers(),
        )
        assert status == 200
        assert retired == {"status": "retired", "id": object_id, "collection": "datasourcedefinition"}


def test_sprint_3_1_m10_unknown_collection_is_rejected() -> None:
    with _run_service() as (host, port):
        status, payload = _request(f"http://{host}:{port}/api/v1/m10/datasources", headers=_headers())
    assert status == 404
    assert payload["error_code"] == "UNKNOWN_COLLECTION"


def test_sprint_3_1_m10_collection_fails_closed_without_dual_subject() -> None:
    with _run_service() as (host, port):
        status, payload = _request(f"http://{host}:{port}/api/v1/m10/datasourcedefinition")
    assert status == 401
    assert payload["error_code"] == "AUTHORIZED_SUBJECT_MISSING"


def test_sprint_3_1_m10_tenant_subject_mismatch_fails() -> None:
    with _run_service() as (host, port):
        status, created = _request(
            f"http://{host}:{port}/api/v1/m10/datasourcedefinition",
            method="POST",
            headers=_headers("tenant-1"),
            payload={"tenant": "tenant-1", "status": "created", "name": "shared"},
        )
        assert status == 201

        status, payload = _request(
            f"http://{host}:{port}/api/v1/m10/datasourcedefinition/{created['id']}",
            headers=_headers("tenant-2"),
        )
    assert status == 404
    assert payload["error_code"] == "NOT_FOUND"
