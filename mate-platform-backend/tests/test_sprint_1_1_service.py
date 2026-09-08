"""Behavioral tests for the Sprint 1.1 minimal service shim."""

from __future__ import annotations

import json
import sys
import threading
import urllib.error
import urllib.request
from contextlib import AbstractContextManager, contextmanager
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from uuid import uuid4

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
STATE = MODULE.STATE


@pytest.fixture(autouse=True)
def _reset_service_state() -> None:
    STATE._data.clear()
    STATE._create_idempotency_index.clear()
    STATE._update_idempotency_index.clear()
    STATE._retire_idempotency_index.clear()
    yield


def _full_headers() -> dict[str, str]:
    return {
        "X-Tenant-Id": "tenant-1",
        "X-Human-Subject": "human-1",
        "X-Employee-Subject": "employee-1",
    }


@contextmanager
def _run_service() -> AbstractContextManager[tuple[str, int]]:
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


def _request_with_status(
    url: str,
    *,
    method: str,
    headers: dict[str, str] | None = None,
    payload: dict[str, object] | None = None,
    auto_idempotency: bool = True,
    auto_expected_version: bool = True,
) -> tuple[int, dict[str, object]]:
    request_data = None
    request_headers = {**(headers or {})}
    if "/api/v1/m02/" in url and method in {"POST", "PUT", "DELETE"} and auto_idempotency:
        request_headers.setdefault("Idempotency-Key", f"test-auto-{uuid4()}" )
    if (
        "/api/v1/m02/" in url
        and method == "PUT"
        and auto_expected_version
        and "expected_lease_epoch" not in (payload or {})
        and "expected_version" not in (payload or {})
    ):
        try:
            current = _request_json(url, headers=request_headers)
        except urllib.error.HTTPError:
            current = {}
        if "version" in current:
            payload = {**(payload or {}), "expected_version": current["version"]}
    if payload is not None:
        request_headers = {**request_headers, "Content-Type": "application/json"}
        request_data = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(url, headers=request_headers, method=method, data=request_data)
    with urllib.request.urlopen(request) as response:
        return response.status, json.loads(response.read().decode("utf-8"))


def _read_http_error(
    url: str,
    headers: dict[str, str] | None = None,
    method: str = "GET",
    payload: dict[str, object] | None = None,
    auto_idempotency: bool = True,
    auto_expected_version: bool = True,
) -> tuple[int, dict[str, object]]:
    request_data = None
    request_headers = {**(headers or {})}
    if "/api/v1/m02/" in url and method in {"POST", "PUT", "DELETE"} and auto_idempotency:
        request_headers.setdefault("Idempotency-Key", f"test-auto-{uuid4()}" )
    if (
        "/api/v1/m02/" in url
        and method == "PUT"
        and auto_expected_version
        and "expected_lease_epoch" not in (payload or {})
        and "expected_version" not in (payload or {})
    ):
        try:
            current = _request_json(url, headers=request_headers)
        except urllib.error.HTTPError:
            current = {}
        if "version" in current:
            payload = {**(payload or {}), "expected_version": current["version"]}
    if payload is not None:
        request_headers = {**request_headers, "Content-Type": "application/json"}
        request_data = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(url, headers=request_headers, method=method, data=request_data)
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
            assert payload["scope"] in {
                "control-plane",
                "authorization",
                "configuration",
                "runtime",
                "governance",
                "application",
                "capability",
                "mcp",
                "orchestration",
                "data",
            }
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
            headers={**headers, "Content-Type": "application/json", "Idempotency-Key": "crud-create"},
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
            headers={**headers, "Content-Type": "application/json", "Idempotency-Key": "crud-update"},
            method="PUT",
            data=json.dumps({"status": "active", "expected_version": created["version"]}).encode("utf-8"),
        )
        with urllib.request.urlopen(update_request) as response:
            assert response.status == 200
            updated = json.loads(response.read().decode("utf-8"))
            assert updated["status"] == "active"

        delete_request = urllib.request.Request(
            f"{base}/{object_id}",
            headers={**headers, "Idempotency-Key": "crud-retire"},
            method="DELETE",
        )
        with urllib.request.urlopen(delete_request) as response:
            assert response.status == 200
            retired = json.loads(response.read().decode("utf-8"))
            assert retired["status"] == "retired"

        read_retired = _request_json(f"{base}/{object_id}", headers=headers)
        assert read_retired["status"] == "retired"
        assert _request_json(base, headers=headers)["count"] == 0


def test_m03_collection_requires_valid_collection_name() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        status_code, payload = _read_http_error(f"http://{host}:{port}/api/v1/m03/unknown", headers=headers)
        assert status_code == 404
        assert payload["error_code"] == "UNKNOWN_COLLECTION"


CONTROL_PLANE_COLLECTIONS = (
    ("/api/v1/m01", "myworkview"),
    ("/api/v1/m01", "preferencecandidate"),
    ("/api/v1/m01", "savedviewfavorite"),
    ("/api/v1/m01", "userconsentrecord"),
    ("/api/v1/m01", "usercontextprojection"),
    ("/api/v1/m01", "useremployeerelationship"),
    ("/api/v1/m01", "userpreferenceset"),
    ("/api/v1/m01", "userprofile"),
    ("/api/v1/m12", "accessreviewcampaign"),
    ("/api/v1/m12", "delegationgrant"),
    ("/api/v1/m12", "dynamicrole"),
    ("/api/v1/m12", "humanuser"),
    ("/api/v1/m12", "identitylinksession"),
    ("/api/v1/m12", "organizationunit"),
    ("/api/v1/m12", "permissiondefinition"),
    ("/api/v1/m12", "permissionpackage"),
    ("/api/v1/m12", "policydefinitionversion"),
    ("/api/v1/m12", "positiongroup"),
    ("/api/v1/m12", "relationshiptuple"),
    ("/api/v1/m12", "roleassignment"),
    ("/api/v1/m12", "serviceprincipal"),
    ("/api/v1/m12", "sodrule"),
    ("/api/v1/m13", "configrelease"),
    ("/api/v1/m13", "configschema"),
    ("/api/v1/m13", "configvalueoverride"),
    ("/api/v1/m13", "dictionarytaxonomy"),
    ("/api/v1/m13", "featureflag"),
    ("/api/v1/m13", "notificationchannelwebhook"),
    ("/api/v1/m13", "notificationtemplate"),
    ("/api/v1/m13", "quotabudget"),
    ("/api/v1/m13", "retentiondataresidencypolicy"),
    ("/api/v1/m13", "tenant"),
    ("/api/v1/m13", "tenantdomainbrand"),
    ("/api/v1/m13", "themelocale"),
)


@pytest.mark.parametrize("module_root, collection", CONTROL_PLANE_COLLECTIONS)
def test_m01_m12_m13_all_collections_support_lifecycle(module_root: str, collection: str) -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}{module_root}/{collection}"

        create_status, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "name": f"{collection}-ci"},
        )
        assert create_status == 201
        object_id = str(created["id"])
        assert created["collection"] == collection

        listed = _request_json(base, headers=headers)
        assert listed["module"] == module_root.rsplit("/", 1)[-1]
        assert listed["count"] == 1

        read = _request_json(f"{base}/{object_id}", headers=headers)
        assert read["id"] == object_id
        assert read["tenant_id"] == "tenant-1"
        assert read["status"] == "created"

        update_status, updated = _request_with_status(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"status": "active", "title": "updated"},
        )
        assert update_status == 200
        assert updated["status"] == "active"
        assert updated["title"] == "updated"

        retire_status, retired = _request_with_status(
            f"{base}/{object_id}",
            method="DELETE",
            headers=headers,
        )
        assert retire_status == 200
        assert retired["status"] == "retired"

        status_code, payload = _read_http_error(f"{base}/{object_id}", headers=headers)
        assert status_code == 404
        assert payload["error_code"] == "NOT_FOUND"


@pytest.mark.parametrize("module_root, collection", CONTROL_PLANE_COLLECTIONS)
def test_m01_m12_m13_collections_are_tenant_isolated(module_root: str, collection: str) -> None:
    with _run_service() as (host, port):
        headers_one = _full_headers()
        headers_two = {
            "X-Tenant-Id": "tenant-2",
            "X-Human-Subject": "human-2",
            "X-Employee-Subject": "employee-2",
        }
        base = f"http://{host}:{port}{module_root}/{collection}"

        create_status, created = _request_with_status(
            base,
            method="POST",
            headers=headers_one,
            payload={"tenant": "tenant-1", "status": "created"},
        )
        assert create_status == 201
        object_id = str(created["id"])

        listed = _request_json(base, headers=headers_two)
        assert listed["count"] == 0

        status_code, payload = _read_http_error(f"{base}/{object_id}", headers=headers_two)
        assert status_code == 404
        assert payload["error_code"] == "NOT_FOUND"

        status_code, payload = _read_http_error(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers_two,
            payload={"status": "active"},
        )
        assert status_code == 404
        assert payload["error_code"] == "NOT_FOUND"

        status_code, payload = _read_http_error(
            f"{base}/{object_id}",
            method="DELETE",
            headers=headers_two,
        )
        assert status_code == 404
        assert payload["error_code"] == "NOT_FOUND"


@pytest.mark.parametrize("module_root, collection", CONTROL_PLANE_COLLECTIONS)
def test_m01_m12_m13_collections_require_authorized_subjects(module_root: str, collection: str) -> None:
    with _run_service() as (host, port):
        base = f"http://{host}:{port}{module_root}/{collection}"

        status_code, payload = _read_http_error(base)
        assert status_code == 401
        assert payload["error_code"] == "AUTHORIZED_SUBJECT_MISSING"

        denied_headers = {
            "X-Tenant-Id": "tenant-1",
            "X-Human-Subject": "human-9",
            "X-Employee-Subject": "employee-1",
        }
        status_code, payload = _read_http_error(base, headers=denied_headers)
        assert status_code == 403
        assert payload["error_code"] == "POLICY_DENIED"


M02_COLLECTIONS = (
    "businesssession",
    "workitem",
    "employeerun",
    "subrun",
    "hostsession",
    "executionlease",
    "runcheckpoint",
    "runtimecommand",
    "capabilityavailabilityprojection",
    "inboxoutboxdlqview",
)


@pytest.mark.parametrize("collection", M02_COLLECTIONS)
def test_m02_all_collections_support_crud(collection: str) -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/{collection}"

        status_code, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "name": f"{collection}-ci"},
        )
        assert status_code == 201
        object_id = str(created["id"])

        if collection in MODULE.LEASE_ENDPOINTS:
            assert created["lease_epoch"] == 1
            assert created["lease_ttl_seconds"] == 180

        list_payload = _request_json(base, headers=headers)
        assert list_payload["module"] == "m02"
        assert list_payload["count"] == 1

        read_payload = _request_json(f"{base}/{object_id}", headers=headers)
        assert read_payload["id"] == object_id
        assert read_payload["tenant_id"] == "tenant-1"

        if collection == "inboxoutboxdlqview":
            # DLQ mutation is an action guarded by an execution lease; its
            # replay/ack contract is covered by the dedicated test below.
            return

        if collection == "runcheckpoint":
            status_code, payload = _read_http_error(
                f"{base}/{object_id}",
                method="PUT",
                headers=headers,
                payload={"status": "active", "title": "t"},
            )
            assert status_code == 409
            assert payload["error_code"] == "IMMUTABLE_CHECKPOINT"
            status_code, payload = _read_http_error(
                f"{base}/{object_id}",
                method="DELETE",
                headers=headers,
            )
            assert status_code == 409
            assert payload["error_code"] == "IMMUTABLE_CHECKPOINT"
            return

        if collection in MODULE.LEASE_ENDPOINTS:
            status_code, _ = _request_with_status(
                f"{base}/{object_id}",
                method="PUT",
                headers=headers,
                payload={"status": "active", "expected_lease_epoch": 1},
            )
            assert status_code == 200
        else:
            status_code, updated = _request_with_status(
                f"{base}/{object_id}",
                method="PUT",
                headers=headers,
                payload={"status": "active", "title": "t"},
            )
            assert status_code == 200
            assert updated["status"] == "active"

        status_code, retired = _request_with_status(
            f"{base}/{object_id}",
            method="DELETE",
            headers=headers,
        )
        assert status_code == 200
        assert retired["status"] == "retired"

        retired_payload = _request_json(f"{base}/{object_id}", headers=headers)
        assert retired_payload["status"] == "retired"
        assert _request_json(base, headers=headers)["count"] == 0


def test_m02_create_is_idempotent_when_using_idempotency_key() -> None:
    with _run_service() as (host, port):
        headers = {**_full_headers(), "Idempotency-Key": "sprint-1.2-businesssession-1"}
        base = f"http://{host}:{port}/api/v1/m02/businesssession"

        status_code, first = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created"},
        )
        assert status_code == 201

        replay_status, replay = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created"},
        )
        assert replay_status == 200
        assert replay["id"] == first["id"]
        assert replay["tenant_id"] == "tenant-1"


def test_m02_cross_tenant_read_is_isolated() -> None:
    with _run_service() as (host, port):
        headers_tenant_one = _full_headers()
        headers_tenant_two = {
            "X-Tenant-Id": "tenant-2",
            "X-Human-Subject": "human-2",
            "X-Employee-Subject": "employee-2",
        }
        base = f"http://{host}:{port}/api/v1/m02/businesssession"

        status_code, created = _request_with_status(
            base,
            method="POST",
            headers=headers_tenant_one,
            payload={"tenant": "tenant-1", "status": "created"},
        )
        assert status_code == 201

        list_one = _request_json(base, headers=headers_tenant_one)
        assert list_one["count"] == 1

        list_two = _request_json(base, headers=headers_tenant_two)
        assert list_two["count"] == 0

        status_code, payload = _read_http_error(f"{base}/{created['id']}", headers=headers_tenant_two)
        assert status_code == 404
        assert payload["error_code"] == "NOT_FOUND"


@pytest.mark.parametrize("collection", M02_COLLECTIONS)
def test_m02_invalid_status_transition_is_rejected_for_all_non_lease_collections(collection: str) -> None:
    if collection in MODULE.LEASE_ENDPOINTS or collection in {"runcheckpoint", "inboxoutboxdlqview"}:
        return
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/{collection}"

        status_code, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created"},
        )
        assert status_code == 201
        object_id = str(created["id"])

        status_code, _ = _request_with_status(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"status": "retired"},
        )
        assert status_code == 200

        status_code, payload = _read_http_error(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"status": "created"},
        )
        assert status_code == 409
        assert payload["error_code"] == "INVALID_STATUS_TRANSITION"


def test_m02_lease_requires_expected_epoch() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/executionlease"

        status_code, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created"},
        )
        assert status_code == 201
        assert created["lease_epoch"] == 1

        status_code, payload = _read_http_error(
            f"{base}/{created['id']}",
            method="PUT",
            headers=headers,
            # no expected_lease_epoch => should be rejected
        )
        assert status_code == 409
        assert payload["error_code"] == "LEASE_EPOCH_REQUIRED"


def test_m02_lease_epoch_conflict_is_rejected() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/executionlease"
        status_code, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created"},
        )
        assert status_code == 201

        status_code, _ = _request_with_status(
            f"{base}/{created['id']}",
            method="PUT",
            headers=headers,
            payload={"status": "active", "expected_lease_epoch": created["lease_epoch"]},
        )
        assert status_code == 200

        stale_code, stale_payload = _read_http_error(
            f"{base}/{created['id']}",
            method="PUT",
            headers=headers,
            payload={"status": "failed", "expected_lease_epoch": created["lease_epoch"]},
        )
        assert stale_code == 409
        assert stale_payload["error_code"] == "LEASE_EPOCH_MISMATCH"


def test_m02_executionlease_expired_lease_is_rejected() -> None:
    with _run_service() as (host, port):
        import time

        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/executionlease"

        status_code, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "lease_ttl_seconds": 1},
        )
        assert status_code == 201
        object_id = created["id"]

        time.sleep(1.2)

        status_code, payload = _read_http_error(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"status": "active", "expected_lease_epoch": created["lease_epoch"]},
        )
        assert status_code == 410
        assert payload["error_code"] == "LEASE_EXPIRED"


def test_m02_checkpoint_replay_is_idempotent_and_immutable() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        replay_headers = {**headers, "Idempotency-Key": "checkpoint-replay-1"}
        base = f"http://{host}:{port}/api/v1/m02/runcheckpoint"
        checkpoint = {
            "tenant": "tenant-1",
            "run_id": "run-1",
            "sequence": 1,
            "state_ref": "state://run-1/1",
            "state_digest": "a" * 64,
            "employee_version_digest": "b" * 64,
            "authorization_digest": "c" * 64,
        }

        create_status, created = _request_with_status(
            base,
            method="POST",
            headers=replay_headers,
            payload=checkpoint,
        )
        assert create_status == 201

        replay_status, replayed = _request_with_status(
            base,
            method="POST",
            headers=replay_headers,
            payload=checkpoint,
        )
        assert replay_status == 200
        assert replayed["id"] == created["id"]

        conflict_status, conflict = _read_http_error(
            base,
            method="POST",
            headers=replay_headers,
            payload={**checkpoint, "state_ref": "state://run-1/changed"},
        )
        assert conflict_status == 409
        assert conflict["error_code"] == "IDEMPOTENCY_KEY_MISMATCH"

        object_id = str(created["id"])
        update_status, update_error = _read_http_error(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"state_ref": "state://run-1/changed"},
        )
        assert update_status == 409
        assert update_error["error_code"] == "IMMUTABLE_CHECKPOINT"

        retire_status, retire_error = _read_http_error(
            f"{base}/{object_id}",
            method="DELETE",
            headers=headers,
        )
        assert retire_status == 409
        assert retire_error["error_code"] == "IMMUTABLE_CHECKPOINT"

        read = _request_json(f"{base}/{object_id}", headers=headers)
        assert read["state_ref"] == "state://run-1/1"
        assert read["sequence"] == 1


def test_m02_checkpoint_rejects_bearer_token_state() -> None:
    with _run_service() as (host, port):
        headers = {**_full_headers(), "Idempotency-Key": "checkpoint-secret-1"}
        base = f"http://{host}:{port}/api/v1/m02/runcheckpoint"

        status_code, payload = _read_http_error(
            base,
            method="POST",
            headers=headers,
            payload={
                "tenant": "tenant-1",
                "run_id": "run-1",
                "sequence": 1,
                "state_ref": "state://run-1/1",
                "state_digest": "a" * 64,
                "employee_version_digest": "b" * 64,
                "authorization_digest": "c" * 64,
                "bearer_token": "secret-token",
            },
        )
        assert status_code == 400
        assert payload["error_code"] == "SENSITIVE_STATE_FORBIDDEN"
        assert _request_json(base, headers=_full_headers())["count"] == 0


def test_m02_dlq_replay_and_ack_require_lease_and_are_idempotent() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        lease_base = f"http://{host}:{port}/api/v1/m02/executionlease"
        dlq_base = f"http://{host}:{port}/api/v1/m02/inboxoutboxdlqview"

        _, lease = _request_with_status(
            lease_base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "run_id": "run-1", "status": "created"},
        )
        _, active_lease = _request_with_status(
            f"{lease_base}/{lease['id']}",
            method="PUT",
            headers=headers,
            payload={"status": "active", "expected_lease_epoch": 1},
        )
        assert active_lease["lease_epoch"] == 2

        _, dlq = _request_with_status(
            dlq_base,
            method="POST",
            headers=headers,
            payload={
                "tenant": "tenant-1",
                "run_id": "run-1",
                "event_id": "event-1",
                "status": "created",
            },
        )
        dlq_id = str(dlq["id"])

        missing_key_status, missing_key = _read_http_error(
            f"{dlq_base}/{dlq_id}",
            method="PUT",
            headers=headers,
            payload={
                "action": "replay",
                "lease_id": lease["id"],
                "expected_lease_epoch": active_lease["lease_epoch"],
            },
            auto_idempotency=False,
        )
        assert missing_key_status == 400
        assert missing_key["error_code"] == "IDEMPOTENCY_KEY_REQUIRED"

        stale_headers = {**headers, "Idempotency-Key": "dlq-replay-stale"}
        stale_status, stale = _read_http_error(
            f"{dlq_base}/{dlq_id}",
            method="PUT",
            headers=stale_headers,
            payload={
                "action": "replay",
                "lease_id": lease["id"],
                "expected_lease_epoch": 1,
            },
        )
        assert stale_status == 409
        assert stale["error_code"] == "LEASE_EPOCH_MISMATCH"

        replay_headers = {**headers, "Idempotency-Key": "dlq-replay-1"}
        replay_payload = {
            "action": "replay",
            "lease_id": lease["id"],
            "expected_lease_epoch": active_lease["lease_epoch"],
        }
        replay_status, replayed = _request_with_status(
            f"{dlq_base}/{dlq_id}",
            method="PUT",
            headers=replay_headers,
            payload=replay_payload,
        )
        assert replay_status == 200
        assert replayed["replay_status"] == "replayed"
        assert replayed["replay_count"] == 1

        replay_again_status, replay_again = _request_with_status(
            f"{dlq_base}/{dlq_id}",
            method="PUT",
            headers=replay_headers,
            payload=replay_payload,
        )
        assert replay_again_status == 200
        assert replay_again["id"] == replayed["id"]
        assert replay_again["replay_count"] == 1

        ack_headers = {**headers, "Idempotency-Key": "dlq-ack-1"}
        ack_status, acknowledged = _request_with_status(
            f"{dlq_base}/{dlq_id}",
            method="PUT",
            headers=ack_headers,
            payload={
                "action": "ack",
                "lease_id": lease["id"],
                "expected_lease_epoch": active_lease["lease_epoch"],
            },
        )
        assert ack_status == 200
        assert acknowledged["replay_status"] == "acknowledged"


def test_m02_lease_recovery_increments_epoch_and_rejects_active_recovery() -> None:
    with _run_service() as (host, port):
        import time

        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/executionlease"
        _, expired = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={
                "tenant": "tenant-1",
                "run_id": "run-recover-1",
                "status": "created",
                "lease_ttl_seconds": 1,
            },
        )
        time.sleep(1.2)

        recover_status, recovered = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={
                "tenant": "tenant-1",
                "run_id": "run-recover-1",
                "status": "created",
                "recovery_of": expired["id"],
            },
        )
        assert recover_status == 201
        assert recovered["lease_epoch"] == 2

        active_status, active = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "run_id": "run-active-1", "status": "created"},
        )
        assert active_status == 201
        rejected_status, rejected = _read_http_error(
            base,
            method="POST",
            headers=headers,
            payload={
                "tenant": "tenant-1",
                "run_id": "run-active-1",
                "status": "created",
                "recovery_of": active["id"],
            },
        )
        assert rejected_status == 409
        assert rejected["error_code"] == "LEASE_RECOVERY_NOT_ALLOWED"


def test_m02_retire_is_auditable_and_hidden_from_default_list() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/workitem"
        _, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created"},
        )
        object_id = str(created["id"])

        status_code, retired = _request_with_status(
            f"{base}/{object_id}",
            method="DELETE",
            headers=headers,
        )
        assert status_code == 200
        assert retired["status"] == "retired"

        read = _request_json(f"{base}/{object_id}", headers=headers)
        assert read["status"] == "retired"
        assert isinstance(read["retired_at"], str)
        listed = _request_json(base, headers=headers)
        assert listed["count"] == 0


@pytest.mark.parametrize(
    "field,value",
    [
        ("status", "active"),
        ("replay_status", "replayed"),
        ("version", 99),
        ("retired_at", "2000-01-01T00:00:00+00:00"),
    ],
)
def test_m02_create_rejects_server_state_injection(field: str, value: object) -> None:
    with _run_service() as (host, port):
        headers = {**_full_headers(), "Idempotency-Key": f"injection-{field}"}
        base = f"http://{host}:{port}/api/v1/m02/workitem"
        status_code, payload = _read_http_error(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", field: value},
            auto_idempotency=False,
        )
        assert status_code == 400
        assert payload["error_code"] == "SERVER_CONTROLLED_FIELD"
        assert _request_json(base, headers=_full_headers())["count"] == 0


def test_m02_writes_require_idempotency_key() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/workitem"
        status_code, payload = _read_http_error(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created"},
            auto_idempotency=False,
        )
        assert status_code == 400
        assert payload["error_code"] == "IDEMPOTENCY_KEY_REQUIRED"

        _, created = _request_with_status(
            base,
            method="POST",
            headers={**headers, "Idempotency-Key": "write-key-create"},
            payload={"tenant": "tenant-1", "status": "created"},
        )
        object_id = str(created["id"])
        status_code, payload = _read_http_error(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"title": "missing-key"},
            auto_idempotency=False,
        )
        assert status_code == 400
        assert payload["error_code"] == "IDEMPOTENCY_KEY_REQUIRED"

        status_code, payload = _read_http_error(
            f"{base}/{object_id}",
            method="DELETE",
            headers=headers,
            auto_idempotency=False,
        )
        assert status_code == 400
        assert payload["error_code"] == "IDEMPOTENCY_KEY_REQUIRED"


def test_m02_nonlease_update_requires_expected_version_and_cas() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/workitem"
        _, created = _request_with_status(
            base,
            method="POST",
            headers={**headers, "Idempotency-Key": "cas-create"},
            payload={"tenant": "tenant-1", "status": "created"},
        )
        object_id = str(created["id"])
        update_url = f"{base}/{object_id}"

        status_code, payload = _read_http_error(
            update_url,
            method="PUT",
            headers={**headers, "Idempotency-Key": "cas-missing"},
            payload={"title": "missing-version"},
            auto_expected_version=False,
        )
        assert status_code == 409
        assert payload["error_code"] == "EXPECTED_VERSION_REQUIRED"

        _, updated = _request_with_status(
            update_url,
            method="PUT",
            headers={**headers, "Idempotency-Key": "cas-first"},
            payload={"title": "first", "expected_version": 1},
        )
        assert updated["version"] == 2

        status_code, payload = _read_http_error(
            update_url,
            method="PUT",
            headers={**headers, "Idempotency-Key": "cas-stale"},
            payload={"title": "stale", "expected_version": 1},
        )
        assert status_code == 409
        assert payload["error_code"] == "EXPECTED_VERSION_MISMATCH"


def test_m02_lease_recovery_is_single_use_and_malformed_expiry_fails_closed() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/executionlease"
        _, expired = _request_with_status(
            base,
            method="POST",
            headers={**headers, "Idempotency-Key": "recover-once-source"},
            payload={"tenant": "tenant-1", "run_id": "recover-once", "status": "created"},
        )
        source = STATE.get_module("/api/v1/m02", "executionlease")[str(expired["id"])]
        source["lease_expires_at"] = "2000-01-01T00:00:00+00:00"

        _, recovered = _request_with_status(
            base,
            method="POST",
            headers={**headers, "Idempotency-Key": "recover-once-first"},
            payload={
                "tenant": "tenant-1",
                "run_id": "recover-once",
                "status": "created",
                "recovery_of": expired["id"],
            },
        )
        assert recovered["lease_epoch"] == 2

        status_code, payload = _read_http_error(
            base,
            method="POST",
            headers={**headers, "Idempotency-Key": "recover-once-second"},
            payload={
                "tenant": "tenant-1",
                "run_id": "recover-once",
                "status": "created",
                "recovery_of": expired["id"],
            },
        )
        assert status_code == 409
        assert payload["error_code"] == "LEASE_RECOVERY_NOT_ALLOWED"

        _, malformed = _request_with_status(
            base,
            method="POST",
            headers={**headers, "Idempotency-Key": "recover-malformed-source"},
            payload={"tenant": "tenant-1", "run_id": "recover-malformed", "status": "created"},
        )
        STATE.get_module("/api/v1/m02", "executionlease")[str(malformed["id"])] ["lease_expires_at"] = "not-a-date"
        status_code, payload = _read_http_error(
            base,
            method="POST",
            headers={**headers, "Idempotency-Key": "recover-malformed"},
            payload={
                "tenant": "tenant-1",
                "run_id": "recover-malformed",
                "status": "created",
                "recovery_of": malformed["id"],
            },
        )
        assert status_code == 409
        assert payload["error_code"] == "LEASE_EXPIRY_INVALID"


def test_m02_idempotency_conflict_on_update() -> None:
    with _run_service() as (host, port):
        headers = {**_full_headers(), "Idempotency-Key": "sprint-1.2-workitem-replay"}
        base = f"http://{host}:{port}/api/v1/m02/workitem"

        status_code, created = _request_with_status(
            base,
            method="POST",
            headers=_full_headers(),
            payload={"tenant": "tenant-1", "status": "created"},
        )
        assert status_code == 201

        object_id = created["id"]

        update_url = f"{base}/{object_id}"
        _request_with_status(
            update_url,
            method="PUT",
            headers=headers,
            payload={"status": "active", "title": "first"},
        )

        _request_with_status(
            update_url,
            method="PUT",
            headers=headers,
            payload={"status": "active", "title": "first"},
        )
        # replay call uses same idempotency key and payload, should return same record
        # and keep endpoint success semantics.

        conflict_code, conflict_payload = _read_http_error(
            update_url,
            method="PUT",
            headers=headers,
            payload={"status": "active", "title": "different"},
        )
        assert conflict_code == 409
        assert conflict_payload["error_code"] == "IDEMPOTENCY_KEY_MISMATCH"


def test_m02_collection_routes_reject_unknown_collection() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        status_code, payload = _read_http_error(
            f"http://{host}:{port}/api/v1/m02/unknown",
            headers=headers,
        )
        assert status_code == 404
        assert payload["error_code"] == "UNKNOWN_COLLECTION"
        assert "unknown" in payload["detail"]


@pytest.mark.parametrize(
    "collection",
    [
        "businesssession",
        "workitem",
        "employeerun",
        "subrun",
        "hostsession",
        "executionlease",
        "runcheckpoint",
        "runtimecommand",
        "capabilityavailabilityprojection",
        "inboxoutboxdlqview",
    ],
)
def test_m02_collection_endpoints_support_lifecycle(collection: str) -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/{collection}"

        create_status, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created"},
        )
        assert create_status == 201
        object_id = created["id"]

        items = _request_json(base, headers=headers)
        assert items["count"] >= 1
        read = _request_json(f"{base}/{object_id}", headers=headers)
        assert read["id"] == object_id
        assert read["status"] == "created"

        if collection == "inboxoutboxdlqview":
            # DLQ records use lease-bound replay/ack actions rather than a
            # generic status update; the dedicated action test covers them.
            return

        if collection == "runcheckpoint":
            update_status, update_error = _read_http_error(
                f"{base}/{object_id}",
                method="PUT",
                headers=headers,
                payload={"status": "active", "expected_lease_epoch": 1},
            )
            assert update_status == 409
            assert update_error["error_code"] == "IMMUTABLE_CHECKPOINT"
            retire_status, retire_error = _read_http_error(
                f"{base}/{object_id}",
                method="DELETE",
                headers=headers,
            )
            assert retire_status == 409
            assert retire_error["error_code"] == "IMMUTABLE_CHECKPOINT"
            return

        update_payload = {"status": "active"}
        if collection in MODULE.LEASE_ENDPOINTS:
            update_payload["expected_lease_epoch"] = 1
        update_status, updated = _request_with_status(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload=update_payload,
        )

        if collection in MODULE.LEASE_ENDPOINTS:
            assert update_status == 200
            assert updated["lease_epoch"] >= 2
            assert updated["status"] == "active"
        else:
            assert update_status == 200
            assert updated["status"] == "active"

        delete_status, retired = _request_with_status(
            f"{base}/{object_id}", method="DELETE", headers=headers
        )
        assert delete_status == 200
        assert retired["status"] == "retired"


def test_m02_lease_status_transition_fail_closed() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/executionlease"

        create_status, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created"},
        )
        assert create_status == 201

        status_code, payload = _read_http_error(
            f"{base}/{created['id']}",
            method="PUT",
            headers=headers,
            payload={"status": "invalid", "expected_lease_epoch": created["lease_epoch"]},
        )
        assert status_code == 409
        assert payload["error_code"] == "INVALID_STATUS_TRANSITION"


def test_m02_lease_update_rejects_expired_lease() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/executionlease"

        _, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "lease_ttl_seconds": 1},
        )
        object_id = created["id"]

        lease_records = STATE.get_module("/api/v1/m02", "executionlease")
        lease_records[object_id]["lease_expires_at"] = "2000-01-01T00:00:00+00:00"

        status_code, payload = _read_http_error(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"status": "active", "expected_lease_epoch": created["lease_epoch"]},
        )
        assert status_code == 410
        assert payload["error_code"] == "LEASE_EXPIRED"


def test_m02_create_rejects_server_controlled_payload_fields() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/businesssession"

        status_code, payload = _read_http_error(
            base,
            method="POST",
            headers=headers,
            payload={
                "tenant": "tenant-1",
                "id": "spoof-id",
                "collection": "spoof-collection",
                "module": "spoof-module",
                "module_name": "spoof-module-name",
                "scope": "spoof-scope",
                "operations": ["spoof"],
                "created_at": "2000-01-01T00:00:00+00:00",
                "updated_at": "2000-01-01T00:00:00+00:00",
                "lease_epoch": 999,
                "status": "created",
            },
        )
        assert status_code == 400
        assert payload["error_code"] == "SERVER_CONTROLLED_FIELD"
        assert _request_json(base, headers=headers)["count"] == 0


def test_m02_lease_invalid_ttl_rejected_with_no_created_record() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/executionlease"

        status_code, payload = _read_http_error(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "lease_ttl_seconds": "invalid"},
        )
        assert status_code == 400
        assert payload["error_code"] == "INVALID_LEASE_TTL"

        list_payload = _request_json(base, headers=headers)
        assert list_payload["count"] == 0


def test_m02_lease_invalid_ttl_update_does_not_mutate_record() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        base = f"http://{host}:{port}/api/v1/m02/executionlease"
        status_code, created = _request_with_status(
            base,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "lease_ttl_seconds": 5},
        )
        assert status_code == 201
        object_id = created["id"]
        created_ttl = created["lease_ttl_seconds"]
        created_expires_at = created["lease_expires_at"]
        created_status = created["status"]
        created_updated_at = created["updated_at"]

        status_code, payload = _read_http_error(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload={
                "status": "active",
                "expected_lease_epoch": created["lease_epoch"],
                "lease_ttl_seconds": "invalid",
            },
        )
        assert status_code == 400
        assert payload["error_code"] == "INVALID_LEASE_TTL"

        read_payload = _request_json(f"{base}/{object_id}", headers=headers)
        assert read_payload["status"] == created_status
        assert read_payload["lease_ttl_seconds"] == created_ttl
        assert read_payload["lease_expires_at"] == created_expires_at
        assert read_payload["updated_at"] == created_updated_at


def test_m02_lease_idempotent_update_replays_without_epoch_drift() -> None:
    with _run_service() as (host, port):
        headers = {**_full_headers(), "Idempotency-Key": "sprint-1.2-executionlease-1"}
        base = f"http://{host}:{port}/api/v1/m02/executionlease"

        status_code, created = _request_with_status(
            base,
            method="POST",
            headers=_full_headers(),
            payload={"tenant": "tenant-1", "status": "created", "lease_ttl_seconds": 2},
        )
        assert status_code == 201
        object_id = created["id"]

        update_payload = {"status": "active", "expected_lease_epoch": created["lease_epoch"]}
        first_status, first_update = _request_with_status(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload=update_payload,
        )
        assert first_status == 200
        assert first_update["lease_epoch"] == 2

        replay_status, replay_update = _request_with_status(
            f"{base}/{object_id}",
            method="PUT",
            headers=headers,
            payload=update_payload,
        )
        assert replay_status == 200
        assert replay_update["lease_epoch"] == 2
        assert replay_update["status"] == "active"


def test_m02_lease_update_replay_rechecks_current_epoch_and_expiry() -> None:
    with _run_service() as (host, port):
        base = f"http://{host}:{port}/api/v1/m02/executionlease"
        _, created = _request_with_status(
            base,
            method="POST",
            headers=_full_headers(),
            payload={"tenant": "tenant-1", "status": "created", "lease_ttl_seconds": 30},
        )
        object_id = created["id"]
        first_headers = {**_full_headers(), "Idempotency-Key": "lease-replay-fence"}
        first_payload = {"status": "active", "expected_lease_epoch": created["lease_epoch"]}
        _request_with_status(f"{base}/{object_id}", method="PUT", headers=first_headers, payload=first_payload)

        _request_with_status(
            f"{base}/{object_id}",
            method="PUT",
            headers={**_full_headers(), "Idempotency-Key": "lease-epoch-advance"},
            payload={"status": "completed", "expected_lease_epoch": 2},
        )
        status_code, payload = _read_http_error(
            f"{base}/{object_id}", method="PUT", headers=first_headers, payload=first_payload
        )
        assert status_code == 409
        assert payload["error_code"] == "LEASE_EPOCH_MISMATCH"

        record = STATE.get_module("/api/v1/m02", "executionlease")[str(object_id)]
        record["lease_epoch"] = first_payload["expected_lease_epoch"] + 1
        record["lease_expires_at"] = "2000-01-01T00:00:00+00:00"
        status_code, payload = _read_http_error(
            f"{base}/{object_id}", method="PUT", headers=first_headers, payload=first_payload
        )
        assert status_code == 410
        assert payload["error_code"] == "LEASE_EXPIRED"
