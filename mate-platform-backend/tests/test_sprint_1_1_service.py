"""Behavioral tests for the Sprint 1.1 minimal service shim."""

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
SPEC = spec_from_file_location("sprint_1_1_server", MODULE_PATH)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"cannot load sprint service module from {MODULE_PATH}")
MODULE = module_from_spec(SPEC)
sys.modules[SPEC.name] = MODULE
SPEC.loader.exec_module(MODULE)  # type: ignore[union-attr]

API_ROOTS = MODULE.API_ROOTS
create_server = MODULE.create_server


def _full_headers() -> dict[str, str]:
    return {
        "X-Tenant-Id": "tenant-1",
        "X-Human-Subject": "human-1",
        "X-Employee-Subject": "employee-1",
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


def _request_json(url: str, headers: dict[str, str] | None = None) -> dict[str, object]:
    request = urllib.request.Request(url, headers=headers or {})
    with urllib.request.urlopen(request) as response:
        if response.status != 200:
            raise RuntimeError(f"unexpected status: {response.status}")
        return json.loads(response.read().decode("utf-8"))


def _read_http_error(
    url: str,
    headers: dict[str, str] | None = None,
    method: str = "GET",
) -> tuple[int, dict[str, object]]:
    request = urllib.request.Request(url, headers=headers or {}, method=method)
    try:
        urllib.request.urlopen(request)
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read().decode("utf-8"))
    raise AssertionError("expected HTTPError")


def _read_http_error_with_method(
    url: str,
    method: str,
    headers: dict[str, str] | None = None,
) -> tuple[int, dict[str, object]]:
    request = urllib.request.Request(url, headers=headers or {}, method=method)
    try:
        urllib.request.urlopen(request)
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read().decode("utf-8"))
    raise AssertionError("expected HTTPError")


def test_health_endpoint_is_available() -> None:
    with _run_service() as (host, port):
        status = _request_json(f"http://{host}:{port}/healthz")
        assert status["status"] == "ok"
        assert status["service"] == "sprint-1.1"


def test_requires_subject_headers_for_m01_root() -> None:
    with _run_service() as (host, port):
        status_code, payload = _read_http_error(f"http://{host}:{port}/api/v1/m01")
        assert status_code == 401
        assert payload["error_code"] == "AUTHORIZED_SUBJECT_MISSING"


@pytest.mark.parametrize("missing_header", ["X-Tenant-Id", "X-Human-Subject", "X-Employee-Subject"])
def test_module_root_requires_all_subject_headers(missing_header: str) -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        headers[missing_header] = "   "
        status_code, payload = _read_http_error(f"http://{host}:{port}/api/v1/m01", headers=headers)
        assert status_code == 401
        assert payload["error_code"] == "AUTHORIZED_SUBJECT_MISSING"
        assert missing_header in payload["detail"]


@pytest.mark.parametrize(
    "headers",
    [
        {
            "X-Tenant-Id": "tenant-9",
            "X-Human-Subject": "human-1",
            "X-Employee-Subject": "employee-1",
        },
        {
            "X-Tenant-Id": "tenant-1",
            "X-Human-Subject": "human-9",
            "X-Employee-Subject": "employee-1",
        },
        {
            "X-Tenant-Id": "tenant-1",
            "X-Human-Subject": "human-1",
            "X-Employee-Subject": "employee-9",
        },
    ],
)
def test_module_root_denies_cross_tenant_or_subject_binding(headers: dict[str, str]) -> None:
    with _run_service() as (host, port):
        status_code, payload = _read_http_error(f"http://{host}:{port}/api/v1/m01", headers=headers)
        assert status_code == 403
        assert payload["error_code"] == "POLICY_DENIED"
        assert isinstance(payload["detail"], str)


@pytest.mark.parametrize("method", ["POST", "PUT", "DELETE", "PATCH", "OPTIONS"])
def test_module_root_rejects_non_get_methods(method: str) -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        status_code, payload = _read_http_error_with_method(
            f"http://{host}:{port}/api/v1/m01",
            method=method,
            headers=headers,
        )
        assert status_code == 405
        assert payload["error_code"] == "METHOD_NOT_ALLOWED"
        assert payload["allowed_methods"] == ["GET"]


def test_health_endpoint_rejects_non_get() -> None:
    with _run_service() as (host, port):
        status_code, payload = _read_http_error_with_method(f"http://{host}:{port}/healthz", method="POST")
        assert status_code == 405
        assert payload["error_code"] == "METHOD_NOT_ALLOWED"
        assert payload["allowed_methods"] == ["GET"]


def test_sprint_module_endpoints_return_projection() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        for api_root in API_ROOTS:
            payload = _request_json(f"http://{host}:{port}{api_root}", headers=headers)
            assert payload["tenant_id"] == "tenant-1"
            assert payload["scope"] in {"control-plane", "authorization", "configuration", "runtime", "governance"}
            assert payload["operations"] == ["create", "read", "update", "retire"]


def test_api_root_paths_are_normalized() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        for api_root in API_ROOTS:
            payload = _request_json(f"http://{host}:{port}{api_root}/", headers=headers)
            assert payload["module"] == api_root.split("/")[-1]


def test_unknown_paths_are_404() -> None:
    with _run_service() as (host, port):
        status_code, payload = _read_http_error(f"http://{host}:{port}/api/v1")
        assert status_code == 404
        assert payload["error_code"] == "NOT_FOUND"


def test_m02_collection_create_read_update_retire() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/businesssession"

        request = urllib.request.Request(
            base,
            headers={**headers, "Content-Type": "application/json"},
            method="POST",
            data=json.dumps({"tenant": "tenant-1", "status": "created"}).encode("utf-8"),
        )
        with urllib.request.urlopen(request) as response:
            assert response.status == 201
            created = json.loads(response.read().decode("utf-8"))
            object_id = created["id"]

        details = _request_json(base, headers=headers)
        assert details["count"] == 1

        read = _request_json(f"{base}/{object_id}", headers=headers)
        assert read["id"] == object_id
        assert read["status"] == "created"

        update_request = urllib.request.Request(
            f"{base}/{object_id}",
            headers={**headers, "Content-Type": "application/json"},
            method="PUT",
            data=json.dumps({"status": "active"}).encode("utf-8"),
        )
        with urllib.request.urlopen(update_request) as response:
            assert response.status == 200
            updated = json.loads(response.read().decode("utf-8"))
            assert updated["status"] == "active"

        delete_request = urllib.request.Request(f"{base}/{object_id}", headers=headers, method="DELETE")
        with urllib.request.urlopen(delete_request) as response:
            assert response.status == 200
            retired = json.loads(response.read().decode("utf-8"))
            assert retired["status"] == "retired"

        status_code, payload = _read_http_error(f"{base}/{object_id}", headers=headers)
        assert status_code == 404
        assert payload["error_code"] == "NOT_FOUND"


def test_m03_collection_requires_valid_collection_name() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        status_code, payload = _read_http_error(f"http://{host}:{port}/api/v1/m03/unknown", headers=headers)
        assert status_code == 404
        assert payload["error_code"] == "UNKNOWN_COLLECTION"
