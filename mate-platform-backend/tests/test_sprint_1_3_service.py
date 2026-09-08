"""Sprint 1.3 focused tests for M03 lifecycle behaviors."""

from __future__ import annotations

import json
import sys
import threading
import urllib.error
import urllib.request
from collections.abc import Generator
from contextlib import contextmanager
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import pytest

PROJECT_ROOT = Path(__file__).resolve().parents[2]
MODULE_PATH = PROJECT_ROOT / "mate-platform-backend" / "services" / "sprint_1_1" / "server.py"
SPEC = spec_from_file_location("sprint_1_1_server", MODULE_PATH)
if SPEC is None or SPEC.loader is None:
    raise RuntimeError(f"cannot load sprint service module from {MODULE_PATH}")
MODULE = module_from_spec(SPEC)
sys.modules[SPEC.name] = MODULE
SPEC.loader.exec_module(MODULE)  # type: ignore[union-attr]

API_ROOT = "/api/v1/m03"
create_server = MODULE.create_server
STATE = MODULE.STATE


@pytest.fixture(autouse=True)
def _reset_service_state() -> Generator[None, None, None]:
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
def _run_service() -> Generator[tuple[str, int], None, None]:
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

    request = urllib.request.Request(url, headers=request_headers, method=method, data=request_data)
    with urllib.request.urlopen(request) as response:
        return response.status, json.loads(response.read().decode("utf-8"))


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
    payload: dict[str, object] | None = None,
) -> tuple[int, dict[str, object]]:
    request_data = None
    request_headers = headers or {}
    if payload is not None:
        request_headers = {**request_headers, "Content-Type": "application/json"}
        request_data = json.dumps(payload).encode("utf-8")
    request = urllib.request.Request(url, headers=request_headers, method=method, data=request_data)
    try:
        urllib.request.urlopen(request)
    except urllib.error.HTTPError as error:
        return error.code, json.loads(error.read().decode("utf-8"))
    raise AssertionError("expected HTTPError")


M03_ARTIFACT_COLLECTIONS = (
    "artifacttypeschema",
    "artifactenvelope",
    "evidencebundle",
    "reportartifact",
    "actionplan",
    "approvalrequest",
    "approvalrecord",
    "decisionrecord",
    "executionreceipt",
    "artifactrepresentation",
    "retentionlegalhold",
)


def test_m03_module_root_requires_dual_subject_and_reports_governance_scope() -> None:
    with _run_service() as (host, port):
        payload = _request_json(f"http://{host}:{port}{API_ROOT}", headers=_full_headers())
        assert payload["module"] == "m03"
        assert payload["scope"] == "governance"
        assert payload["operations"] == ["create", "read", "update", "retire"]


@pytest.mark.parametrize("collection", M03_ARTIFACT_COLLECTIONS)
def test_m03_collection_lifecycle_roundtrip(collection: str) -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        collection_url = f"http://{host}:{port}{API_ROOT}/{collection}"

        status_code, created = _request_with_status(
            collection_url,
            method="POST",
            headers=headers,
            payload={
                "tenant": "tenant-1",
                "status": "created",
                "name": f"{collection}-smoke",
                "title": "smoke-title",
            },
        )
        assert status_code == 201
        object_id = str(created["id"])

        list_payload = _request_json(collection_url, headers=headers)
        assert list_payload["module"] == "m03"
        assert list_payload["collection"] == collection
        assert list_payload["count"] == 1

        read_payload = _request_json(f"{collection_url}/{object_id}", headers=headers)
        assert read_payload["id"] == object_id
        assert read_payload["tenant_id"] == "tenant-1"

        status_code, updated = _request_with_status(
            f"{collection_url}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"status": "active", "title": "smoke-title-updated"},
        )
        assert status_code == 200
        assert updated["status"] == "active"
        assert updated["title"] == "smoke-title-updated"

        status_code, retired = _request_with_status(
            f"{collection_url}/{object_id}",
            method="DELETE",
            headers=headers,
        )
        assert status_code == 200
        assert retired["status"] == "retired"

        status_code, payload = _read_http_error(f"{collection_url}/{object_id}", headers=headers)
        assert status_code == 404
        assert payload["error_code"] == "NOT_FOUND"


def test_m03_collection_rejects_invalid_transition_for_non_lease_collections() -> None:
    with _run_service() as (host, port):
        headers = _full_headers()
        collection_url = f"http://{host}:{port}{API_ROOT}/artifacttypeschema"

        _, created = _request_with_status(
            collection_url,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "name": "type-schema"},
        )
        object_id = str(created["id"])

        status_code, payload = _read_http_error(
            f"{collection_url}/{object_id}",
            method="PUT",
            headers=headers,
            payload={"status": "created"},
        )
        assert status_code == 409
        assert payload["error_code"] == "INVALID_STATUS_TRANSITION"


def test_m03_tenant_isolation_for_sensitive_objects() -> None:
    with _run_service() as (host, port):
        tenant_one = _full_headers()
        tenant_two = {
            "X-Tenant-Id": "tenant-2",
            "X-Human-Subject": "human-2",
            "X-Employee-Subject": "employee-2",
        }
        collection_url = f"http://{host}:{port}{API_ROOT}/approvalrequest"

        status_code, created = _request_with_status(
            collection_url,
            method="POST",
            headers=tenant_one,
            payload={"tenant": "tenant-1", "status": "created", "requester": "service-account"},
        )
        assert status_code == 201

        visible_to_other = _request_json(collection_url, headers=tenant_two)
        assert visible_to_other["count"] == 0

        status_code, payload = _read_http_error(f"{collection_url}/{created['id']}", headers=tenant_two)
        assert status_code == 404
        assert payload["error_code"] == "NOT_FOUND"


def test_m03_rejects_conflicting_tenant_payload_aliases() -> None:
    with _run_service() as (host, port):
        collection_url = f"http://{host}:{port}{API_ROOT}/approvalrecord"
        status_code, payload = _read_http_error(
            collection_url,
            method="POST",
            headers=_full_headers(),
            payload={
                "tenant": "tenant-2",
                "tenant_id": "tenant-1",
                "status": "created",
                "title": "conflicting-tenant-aliases",
            },
        )
        assert status_code == 403
        assert payload["error_code"] == "TENANT_SCOPE_MISMATCH"


@pytest.mark.parametrize("status", ("active", "completed", "retired"))
def test_m03_create_rejects_non_initial_status(status: str) -> None:
    with _run_service() as (host, port):
        collection_url = f"http://{host}:{port}{API_ROOT}/approvalrecord"
        status_code, payload = _read_http_error(
            collection_url,
            method="POST",
            headers=_full_headers(),
            payload={"tenant": "tenant-1", "status": status, "title": "invalid-initial-status"},
        )
        assert status_code == 400
        assert payload["error_code"] == "SERVER_CONTROLLED_FIELD"
        assert _request_json(collection_url, headers=_full_headers())["count"] == 0


def test_m03_create_is_idempotent_with_header() -> None:
    with _run_service() as (host, port):
        headers = {**_full_headers(), "Idempotency-Key": "sprint-1-3-approvalrecord-idempotent"}
        collection_url = f"http://{host}:{port}{API_ROOT}/approvalrecord"

        status_code, first = _request_with_status(
            collection_url,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "title": "reuse"},
        )
        assert status_code == 201

        replay_status, replay = _request_with_status(
            collection_url,
            method="POST",
            headers=headers,
            payload={"tenant": "tenant-1", "status": "created", "title": "reuse"},
        )
        assert replay_status == 200
        assert replay["id"] == first["id"]
        assert replay["tenant_id"] == "tenant-1"

        list_payload = _request_json(collection_url, headers=_full_headers())
        assert list_payload["count"] == 1


def test_m03_create_idempotency_replays_original_snapshot_after_update_and_delete() -> None:
    """A create key must replay its first result even after later lifecycle changes."""
    with _run_service() as (host, port):
        collection_url = f"http://{host}:{port}{API_ROOT}/approvalrecord"
        create_headers = {**_full_headers(), "Idempotency-Key": "create-snapshot"}
        original_payload: dict[str, object] = {
            "tenant": "tenant-1", "status": "created", "title": "original"
        }

        first_status, first = _request_with_status(
            collection_url, method="POST", headers=create_headers, payload=original_payload
        )
        object_id = str(first["id"])
        assert first_status == 201

        update_status, updated = _request_with_status(
            f"{collection_url}/{object_id}",
            method="PUT",
            headers={**_full_headers(), "Idempotency-Key": "update-after-create"},
            payload={"title": "changed"},
        )
        assert update_status == 200
        assert updated["title"] == "changed"

        replay_status, replay_after_update = _request_with_status(
            collection_url, method="POST", headers=create_headers, payload=original_payload
        )
        assert replay_status == 200
        assert replay_after_update == first

        delete_status, _ = _request_with_status(
            f"{collection_url}/{object_id}",
            method="DELETE",
            headers={**_full_headers(), "Idempotency-Key": "delete-after-create"},
        )
        assert delete_status == 200

        replay_status, replay_after_delete = _request_with_status(
            collection_url, method="POST", headers=create_headers, payload=original_payload
        )
        assert replay_status == 200
        assert replay_after_delete == first


def test_m03_create_idempotency_key_mismatch_and_tenant_scope_fail_closed() -> None:
    with _run_service() as (host, port):
        collection_url = f"http://{host}:{port}{API_ROOT}/approvalrecord"
        create_headers = {**_full_headers(), "Idempotency-Key": "create-scope"}
        original_payload: dict[str, object] = {
            "tenant": "tenant-1", "status": "created", "title": "original"
        }
        _request_with_status(collection_url, method="POST", headers=create_headers, payload=original_payload)

        status_code, payload = _read_http_error(
            collection_url,
            method="POST",
            headers=create_headers,
            payload={"tenant": "tenant-1", "status": "created", "title": "different"},
        )
        assert status_code == 409
        assert payload["error_code"] == "IDEMPOTENCY_KEY_MISMATCH"

        other_tenant_headers = {
            "X-Tenant-Id": "tenant-2",
            "X-Human-Subject": "human-2",
            "X-Employee-Subject": "employee-2",
            "Idempotency-Key": "create-scope",
        }
        status_code, created = _request_with_status(
            collection_url,
            method="POST",
            headers=other_tenant_headers,
            payload={"tenant": "tenant-2", "status": "created", "title": "other-tenant"},
        )
        assert status_code == 201
        assert created["tenant_id"] == "tenant-2"


def test_m03_update_idempotency_replays_original_snapshot_after_later_mutation_and_delete() -> None:
    """A PUT key must replay its first result after later lifecycle changes."""
    with _run_service() as (host, port):
        collection_url = f"http://{host}:{port}{API_ROOT}/approvalrecord"
        _, created = _request_with_status(
            collection_url,
            method="POST",
            headers=_full_headers(),
            payload={"tenant": "tenant-1", "status": "created", "title": "original"},
        )
        object_id = str(created["id"])
        update_headers = {**_full_headers(), "Idempotency-Key": "update-snapshot"}

        first_status, first = _request_with_status(
            f"{collection_url}/{object_id}",
            method="PUT",
            headers=update_headers,
            payload={"title": "first-update"},
        )
        assert first_status == 200

        later_status, later = _request_with_status(
            f"{collection_url}/{object_id}",
            method="PUT",
            headers={**_full_headers(), "Idempotency-Key": "later-update"},
            payload={"title": "later-update"},
        )
        assert later_status == 200
        assert later["title"] == "later-update"

        replay_status, replay_after_update = _request_with_status(
            f"{collection_url}/{object_id}",
            method="PUT",
            headers=update_headers,
            payload={"title": "first-update"},
        )
        assert replay_status == 200
        assert replay_after_update == first

        delete_status, _ = _request_with_status(
            f"{collection_url}/{object_id}",
            method="DELETE",
            headers={**_full_headers(), "Idempotency-Key": "delete-after-update"},
        )
        assert delete_status == 200

        replay_status, replay_after_delete = _request_with_status(
            f"{collection_url}/{object_id}",
            method="PUT",
            headers=update_headers,
            payload={"title": "first-update"},
        )
        assert replay_status == 200
        assert replay_after_delete == first


@pytest.mark.parametrize("collection", M03_ARTIFACT_COLLECTIONS)
def test_m03_retire_replays_same_result_after_first_success(collection: str) -> None:
    """A retried retire must not turn a completed mutation into NOT_FOUND."""
    with _run_service() as (host, port):
        collection_url = f"http://{host}:{port}{API_ROOT}/{collection}"
        _, created = _request_with_status(
            collection_url,
            method="POST",
            headers=_full_headers(),
            payload={"tenant": "tenant-1", "status": "created", "title": "retire-replay"},
        )
        object_id = str(created["id"])
        retire_headers = {**_full_headers(), "Idempotency-Key": f"retire-replay-{collection}"}

        first_status, first = _request_with_status(
            f"{collection_url}/{object_id}",
            method="DELETE",
            headers=retire_headers,
        )
        assert first_status == 200

        second_request = urllib.request.Request(
            f"{collection_url}/{object_id}",
            headers=retire_headers,
            method="DELETE",
        )
        with urllib.request.urlopen(second_request) as response:
            second_status = response.status
            second = json.loads(response.read().decode("utf-8"))

        assert second_status == 200
        assert second == first


@pytest.mark.parametrize("scope", ("different-key", "different-tenant"))
def test_m03_retire_tombstone_does_not_cross_idempotency_scope(scope: str) -> None:
    """A retire tombstone is bound to both its key and tenant context."""
    with _run_service() as (host, port):
        collection_url = f"http://{host}:{port}{API_ROOT}/approvalrequest"
        _, created = _request_with_status(
            collection_url,
            method="POST",
            headers=_full_headers(),
            payload={"tenant": "tenant-1", "status": "created", "title": "retire-scope"},
        )
        object_id = str(created["id"])
        primary_headers = {**_full_headers(), "Idempotency-Key": "retire-scope-primary"}
        _request_with_status(
            f"{collection_url}/{object_id}",
            method="DELETE",
            headers=primary_headers,
        )

        replay_headers = (
            {**_full_headers(), "Idempotency-Key": "retire-scope-other"}
            if scope == "different-key"
            else {
                "X-Tenant-Id": "tenant-2",
                "X-Human-Subject": "human-2",
                "X-Employee-Subject": "employee-2",
                "Idempotency-Key": "retire-scope-primary",
            }
        )
        status_code, payload = _read_http_error(
            f"{collection_url}/{object_id}",
            headers=replay_headers,
            method="DELETE",
        )

        assert status_code == 404
        assert payload["error_code"] == "NOT_FOUND"


def test_m03_retire_replay_uses_snapshot_not_mutable_record_reference() -> None:
    """A caller cannot mutate the stored retire outcome through a replay result."""
    created, _ = STATE.create(
        "/api/v1/m03",
        "approvalrequest",
        {"tenant": "tenant-1", "title": "snapshot", "metadata": {"source": "test"}},
        "tenant-1",
    )
    object_id = str(created["id"])

    first = STATE.retire(
        "/api/v1/m03",
        "approvalrequest",
        object_id,
        "tenant-1",
        idempotency_key="retire-snapshot",
    )
    assert first is not None
    first["metadata"] = {"source": "mutated"}

    replay = STATE.retire(
        "/api/v1/m03",
        "approvalrequest",
        object_id,
        "tenant-1",
        idempotency_key="retire-snapshot",
    )
    assert replay is not None
    assert replay["metadata"] == {"source": "test"}


def test_m03_retire_without_idempotency_key_keeps_existing_behavior() -> None:
    """M03's bounded service does not make a key mandatory for retire."""
    with _run_service() as (host, port):
        collection_url = f"http://{host}:{port}{API_ROOT}/approvalrequest"
        _, created = _request_with_status(
            collection_url,
            method="POST",
            headers=_full_headers(),
            payload={"tenant": "tenant-1", "status": "created", "title": "no-key"},
        )

        status_code, payload = _request_with_status(
            f"{collection_url}/{created['id']}",
            method="DELETE",
            headers=_full_headers(),
        )

        assert status_code == 200
        assert payload == {
            "status": "retired",
            "id": created["id"],
            "collection": "approvalrequest",
        }


@pytest.mark.parametrize("method", ("POST", "PUT"))
def test_m03_mutations_reject_invalid_utf8_without_leaking_decode_error(method: str) -> None:
    """Malformed UTF-8 is a client error for every mutation parser entrypoint."""
    with _run_service() as (host, port):
        collection_url = f"http://{host}:{port}{API_ROOT}/artifactenvelope"
        request_url = collection_url
        if method == "PUT":
            _, created = _request_with_status(
                collection_url,
                method="POST",
                headers=_full_headers(),
                payload={"tenant": "tenant-1", "status": "created", "title": "decode-regression"},
            )
            request_url = f"{collection_url}/{created['id']}"
        request = urllib.request.Request(
            request_url,
            headers={**_full_headers(), "Content-Type": "application/json"},
            method=method,
            data=b"\xff",
        )

        with pytest.raises(urllib.error.HTTPError) as caught:
            urllib.request.urlopen(request)

        assert caught.value.code == 400
        payload = json.loads(caught.value.read().decode("utf-8"))
        assert payload["error_code"] == "INVALID_JSON"
        assert "UnicodeDecodeError" not in str(payload["detail"])


@pytest.mark.parametrize("method", ("POST", "PUT"))
def test_m03_mutations_reject_empty_body_without_changing_collection(method: str) -> None:
    """An absent JSON document must not be interpreted as an empty object."""
    with _run_service() as (host, port):
        headers = {**_full_headers(), "Content-Type": "application/json", "Content-Length": "0"}
        collection_url = f"http://{host}:{port}{API_ROOT}/artifactenvelope"
        request_url = collection_url
        expected_count = 0
        if method == "PUT":
            _, created = _request_with_status(
                collection_url,
                method="POST",
                headers=_full_headers(),
                payload={"tenant": "tenant-1", "status": "created", "title": "empty-body-regression"},
            )
            request_url = f"{collection_url}/{created['id']}"
            expected_count = 1

        request = urllib.request.Request(request_url, headers=headers, method=method, data=b"")
        with pytest.raises(urllib.error.HTTPError) as caught:
            urllib.request.urlopen(request)

        assert caught.value.code == 400
        payload = json.loads(caught.value.read().decode("utf-8"))
        assert payload["error_code"] == "INVALID_PAYLOAD"

        collection = _request_json(collection_url, headers=_full_headers())
        assert collection["count"] == expected_count

