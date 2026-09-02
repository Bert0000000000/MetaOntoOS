"""Sprint-1.2 M02 E2E smoke coverage for local validation.

This script intentionally tracks a small but concrete cross-tenant/lease/state
workflow to support the traceability path `e2e/sprint-1.2/m02`.
"""

from __future__ import annotations

import json
import sys
import threading
import time
import urllib.error
import urllib.request
from contextlib import contextmanager
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import pytest


PROJECT_ROOT = Path(__file__).resolve().parents[3]
MODULE_PATH = PROJECT_ROOT / "mate-platform-backend" / "services" / "sprint_1_1" / "server.py"
SPEC = spec_from_file_location("sprint_1_1_server", MODULE_PATH)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"cannot load sprint service module from {MODULE_PATH}")
MODULE = module_from_spec(SPEC)
sys.modules[SPEC.name] = MODULE
SPEC.loader.exec_module(MODULE)  # type: ignore[union-attr]

create_server = MODULE.create_server


def _full_headers() -> dict[str, str]:
    return {
        "X-Tenant-Id": "tenant-1",
        "X-Human-Subject": "human-1",
        "X-Employee-Subject": "employee-1",
    }


def _tenant2_headers() -> dict[str, str]:
    return {
        "X-Tenant-Id": "tenant-2",
        "X-Human-Subject": "human-2",
        "X-Employee-Subject": "employee-2",
    }


@contextmanager
def _run_service():
    server = create_server(host="127.0.0.1", port=0)
    host, port = server.server_address
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield (host, port)
    finally:
        server.shutdown()
        server.server_close()


def _request_with_status(
    url: str,
    *,
    method: str,
    headers: dict[str, str] | None = None,
    payload: dict[str, object] | None = None,
) -> tuple[int, dict[str, object]]:
    request_data = None
    request_headers = headers or {}
    if payload is not None:
        request_headers = {**request_headers, "Content-Type": "application/json"}
        request_data = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(url, headers=request_headers, data=request_data, method=method)
    with urllib.request.urlopen(request) as response:
        return response.status, json.loads(response.read().decode("utf-8"))


def _read_http_error(
    url: str,
    *,
    method: str,
    headers: dict[str, str] | None = None,
    payload: dict[str, object] | None = None,
) -> tuple[int, dict[str, object]]:
    try:
        _request_with_status(url, method=method, headers=headers, payload=payload)
    except urllib.error.HTTPError as error:
        body = json.loads(error.read().decode("utf-8"))
        return error.code, body
    raise AssertionError(f"expected error for {method} {url}")


def test_m02_workflow_end_to_end_smoke() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/workitem"

        create_status, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "name": "m02-e2e"},
        )
        assert create_status == 201
        object_id = str(created["id"])
        assert created["tenant_id"] == "tenant-1"

        list_status, payload = _request_with_status(f"{base}", method="GET", headers=headers)
        assert list_status == 200
        assert payload["count"] >= 1

        read_status, read_payload = _request_with_status(f"{base}/{object_id}", method="GET", headers=headers)
        assert read_status == 200
        assert read_payload["status"] == "created"

        update_status, updated = _request_with_status(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"status": "active", "title": "e2e"},
        )
        assert update_status == 200
        assert updated["status"] == "active"

        # invalid transition should be rejected
        fail_status, fail_payload = _read_http_error(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"status": "created"},
        )
        assert fail_status == 409
        assert fail_payload["error_code"] == "INVALID_STATUS_TRANSITION"

        retire_status, retired = _request_with_status(
            f"{base}/{object_id}",
            method="DELETE",
            headers=headers,
        )
        assert retire_status == 200
        assert retired["status"] == "retired"

        notfound_status, _ = _read_http_error(
            f"{base}/{object_id}",
            method="GET",
            headers=headers,
        )
        assert notfound_status == 404

        tenant2_status, denied = _request_with_status(
            f"{base}",
            method="GET",
            headers=_tenant2_headers(),
        )
        assert tenant2_status == 200
        assert denied["count"] == 0


def test_m02_lease_smoke_with_tenant_scope() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/executionlease"

        status, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "lease_ttl_seconds": 1},
        )
        assert status == 201
        object_id = str(created["id"])

        time.sleep(1.2)

        expire_status, expire_payload = _read_http_error(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"status": "active", "expected_lease_epoch": created["lease_epoch"]},
        )
        assert expire_status == 410
        assert expire_payload["error_code"] == "LEASE_EXPIRED"
