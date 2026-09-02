"""Sprint minimal control-plane/runtime service used for PI workflow smoke validation."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
import re
from threading import Lock
from typing import Final
from urllib.parse import urlparse
from uuid import uuid4

API_ROOTS: Final = ("/api/v1/m01", "/api/v1/m12", "/api/v1/m13", "/api/v1/m02", "/api/v1/m03")
ALLOWED_SUBJECT_PAIRS: Final = {
    ("tenant-1", "human-1", "employee-1"),
    ("tenant-2", "human-2", "employee-2"),
}
LEASE_ENDPOINTS: Final = {"executionlease", "runtimecommand"}


@dataclass(frozen=True)
class ApiProjection:
    module_id: str
    module_name: str
    scope: str


MODULES: dict[str, ApiProjection] = {
    "/api/v1/m01": ApiProjection(module_id="m01", module_name="Identity Profile", scope="control-plane"),
    "/api/v1/m12": ApiProjection(module_id="m12", module_name="Organization Access", scope="authorization"),
    "/api/v1/m13": ApiProjection(module_id="m13", module_name="Tenant Configuration", scope="configuration"),
    "/api/v1/m02": ApiProjection(module_id="m02", module_name="Runtime State", scope="runtime"),
    "/api/v1/m03": ApiProjection(module_id="m03", module_name="Artifact & Approval", scope="governance"),
}

MODULE_OPERATIONS: Final = {
    "/api/v1/m02": [
        "runtime_status",
        "runtime_lifecycle",
        "lease_validation",
        "checkpoint_trace",
        "dlq_view",
    ],
    "/api/v1/m03": [
        "artifact_lifecycle",
        "approval_lifecycle",
        "receipt_traceability",
        "outcome_bundle",
    ],
}

RUNTIME_COLLECTIONS: Final = {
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
}

ARTIFACT_COLLECTIONS: Final = {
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
}

ALLOWED_OPERATIONS: Final = ("create", "read", "update", "retire")
ALLOWED_TRANSITIONS: Final = {
    "created": {"active", "retired"},
    "active": {"completed", "failed", "retired"},
    "completed": {"retired"},
    "failed": {"active", "retired"},
}


def _json_response(payload: dict[str, object], status: int = 200) -> tuple[bytes, str]:
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    return body, f"{status}"


def _validate_dual_subject_headers(headers) -> tuple[bool, str, str]:
    tenant_id = headers.get("X-Tenant-Id")
    human_subject = headers.get("X-Human-Subject")
    employee_subject = headers.get("X-Employee-Subject")

    tenant_id = tenant_id.strip() if isinstance(tenant_id, str) else None
    human_subject = human_subject.strip() if isinstance(human_subject, str) else None
    employee_subject = employee_subject.strip() if isinstance(employee_subject, str) else None

    missing = [
        key
        for key, value in (
            ("X-Tenant-Id", tenant_id),
            ("X-Human-Subject", human_subject),
            ("X-Employee-Subject", employee_subject),
        )
        if not value
    ]
    if missing:
        return False, ", ".join(missing), ""
    if (tenant_id, human_subject, employee_subject) not in ALLOWED_SUBJECT_PAIRS:
        return False, "POLICY_DENIED", tenant_id or ""
    return True, "", tenant_id or ""


def _normalize_path(path: str) -> str:
    if not path or path == "/":
        return path
    return path.rstrip("/")


def _normalize_collection(value: str) -> str:
    normalized = re.sub(r"[^a-z0-9]+", "", value.lower())
    replacements = {
        "businesssession": "businesssession",
        "workitem": "workitem",
        "employeerun": "employeerun",
        "subrun": "subrun",
        "hostsession": "hostsession",
        "executionlease": "executionlease",
        "runcheckpoint": "runcheckpoint",
        "runtimecommand": "runtimecommand",
        "capabilityavailabilityprojection": "capabilityavailabilityprojection",
        "inboxoutboxdlqview": "inboxoutboxdlqview",
        "artifacttypeschema": "artifacttypeschema",
        "artifactenvelope": "artifactenvelope",
        "evidencebundle": "evidencebundle",
        "reportartifact": "reportartifact",
        "approvalrequest": "approvalrequest",
        "approvalrecord": "approvalrecord",
        "decisionrecord": "decisionrecord",
        "executionreceipt": "executionreceipt",
        "artifactrepresentation": "artifactrepresentation",
        "retentionlegalhold": "retentionlegalhold",
    }
    return replacements.get(normalized, normalized)


def _payload(module_root: str, details: bool = False) -> dict[str, object]:
    projection = MODULES[module_root]
    base = {
        "module": projection.module_id,
        "module_name": projection.module_name,
        "scope": projection.scope,
        "operations": MODULE_OPERATIONS.get(module_root, ALLOWED_OPERATIONS),
    }
    if details:
        base["operations"] = list(ALLOWED_OPERATIONS)
        base["module_root"] = module_root
    return base


def _normalize_parts(path: str) -> list[str]:
    return [part for part in path.split("/") if part]


def _allowed_methods_for_path(path_parts: list[str]) -> tuple[bool, tuple[str, ...]]:
    if len(path_parts) == 3 and path_parts[:2] == ["api", "v1"]:
        return True, ("GET",)

    if len(path_parts) == 4 and path_parts[:2] == ["api", "v1"]:
        return True, ("GET", "POST")

    if len(path_parts) == 5 and path_parts[:2] == ["api", "v1"]:
        return True, ("GET", "PUT", "DELETE")

    return False, ()


class _InMemoryStore:
    def __init__(self) -> None:
        self._lock = Lock()
        self._data: dict[str, dict[str, dict[str, dict[str, object]]]] = {}

    def get_module(self, module_root: str, collection: str) -> dict[str, dict[str, object]]:
        self._data.setdefault(module_root, {})
        module = self._data[module_root]
        return module.setdefault(collection, {})

    def list_collection(self, module_root: str, collection: str) -> list[dict[str, object]]:
        with self._lock:
            return list(self.get_module(module_root, collection).values())

    def create(self, module_root: str, collection: str, payload: dict[str, object]) -> dict[str, object]:
        with self._lock:
            object_id = str(uuid4())
            now = datetime.now(timezone.utc).isoformat()
            record: dict[str, object] = {
                "id": object_id,
                "collection": collection,
                "status": "created",
                "lease_epoch": 1,
                "created_at": now,
                "updated_at": now,
                **payload,
            }
            self.get_module(module_root, collection)[object_id] = record
            return record

    def read(self, module_root: str, collection: str, object_id: str) -> dict[str, object] | None:
        with self._lock:
            return self.get_module(module_root, collection).get(object_id)

    def update(self, module_root: str, collection: str, object_id: str, payload: dict[str, object]) -> dict[str, object] | None:
        with self._lock:
            module = self.get_module(module_root, collection)
            record = module.get(object_id)
            if record is None:
                return None

            if collection in LEASE_ENDPOINTS and "expected_lease_epoch" in payload:
                if str(payload["expected_lease_epoch"]) != str(record.get("lease_epoch")):
                    raise ValueError("LEASE_EPOCH_MISMATCH")

            next_status = payload.get("status")
            if next_status is not None:
                current = str(record.get("status", "created"))
                if str(next_status) not in ALLOWED_TRANSITIONS.get(current, {str(next_status)}):
                    raise ValueError(f"INVALID_STATUS_TRANSITION:{current}->{next_status}")

            record.update(payload)
            record["lease_epoch"] = int(record.get("lease_epoch", 1))
            if collection in LEASE_ENDPOINTS and "lease_epoch" not in payload:
                record["lease_epoch"] = int(record.get("lease_epoch", 1)) + 1
            record["updated_at"] = datetime.now(timezone.utc).isoformat()
            return record

    def retire(self, module_root: str, collection: str, object_id: str) -> dict[str, object] | None:
        with self._lock:
            module = self.get_module(module_root, collection)
            record = module.pop(object_id, None)
            if record is None:
                return None
            record["status"] = "retired"
            record["updated_at"] = datetime.now(timezone.utc).isoformat()
            return record


STATE = _InMemoryStore()


class Sprint11Handler(BaseHTTPRequestHandler):
    server_version = "Sprint11Service/0.2"
    sys_version = ""

    def _write(self, status: int, payload: dict[str, object], headers: dict[str, str] | None = None) -> None:
        body, status_code = _json_response(payload, status=status)
        self.send_response(int(status_code))
        self.send_header("Content-Type", "application/json; charset=utf-8")
        for key, value in (headers or {}).items():
            self.send_header(key, value)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _method_not_allowed(self, allowed_methods: tuple[str, ...]) -> None:
        body, status_code = _json_response(
            {
                "error_code": "METHOD_NOT_ALLOWED",
                "detail": f"method {self.command} not allowed",
                "allowed_methods": list(allowed_methods),
            },
            status=405,
        )
        self.send_response(int(status_code))
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Allow", ", ".join(allowed_methods))
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> dict[str, object]:
        length_text = self.headers.get("Content-Length", "0")
        try:
            length = int(length_text)
        except ValueError:
            raise ValueError("INVALID_CONTENT_LENGTH")
        if length <= 0:
            return {}
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError as exc:
            raise ValueError("INVALID_JSON") from exc
        if not isinstance(payload, dict):
            raise ValueError("INVALID_PAYLOAD")
        return payload

    def _dispatch_known_path(self, path: str, method: str) -> bool:
        if path == "/healthz":
            if method != "GET":
                self._method_not_allowed(("GET",))
                return True
            self._write(200, {"status": "ok", "service": "sprint-1.1", "active_modules": len(MODULES)})
            return True

        path_parts = _normalize_parts(path)
        if len(path_parts) < 2:
            return False

        has_known_shape, allowed_methods = _allowed_methods_for_path(path_parts)
        if not has_known_shape:
            return False

        if method not in allowed_methods:
            self._method_not_allowed(allowed_methods)
            return True

        if not (path_parts[:2] == ["api", "v1"] and f"/{path_parts[0]}/{path_parts[1]}/{path_parts[2]}" in MODULES):
            return False

        module_root = f"/{path_parts[0]}/{path_parts[1]}/{path_parts[2]}"
        if module_root not in MODULES:
            self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})
            return True

        authorized, missing, tenant_id = _validate_dual_subject_headers(self.headers)
        if not authorized:
            if missing == "POLICY_DENIED":
                self._write(403, {"error_code": "POLICY_DENIED", "detail": f"forbidden {missing}"})
                return True
            self._write(
                401,
                {
                    "error_code": "AUTHORIZED_SUBJECT_MISSING",
                    "detail": f"missing {missing}",
                },
            )
            return True

        if len(path_parts) == 3:
            payload = _payload(module_root, details=True)
            payload["tenant_id"] = tenant_id
            self._write(200, payload)
            return True

        if module_root not in {"/api/v1/m02", "/api/v1/m03"}:
            self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})
            return True

        collection = _normalize_collection(path_parts[3])
        allowed_collections = RUNTIME_COLLECTIONS if module_root == "/api/v1/m02" else ARTIFACT_COLLECTIONS
        if collection not in allowed_collections:
            self._write(404, {"error_code": "UNKNOWN_COLLECTION", "detail": f"collection {path_parts[3]} not in scope"})
            return True

        object_id = path_parts[4] if len(path_parts) == 5 else None
        if method == "GET":
            if object_id is None:
                self._write(
                    200,
                    {
                        "module": module_root.split("/")[-1],
                        "collection": collection,
                        "items": STATE.list_collection(module_root, collection),
                        "count": len(STATE.list_collection(module_root, collection)),
                        "scope": MODULES[module_root].scope,
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                    },
                )
                return True
            record = STATE.read(module_root, collection, object_id)
            if record is None:
                self._write(404, {"error_code": "NOT_FOUND", "detail": f"object {object_id} not found"})
                return True
            self._write(200, record)
            return True

        if method == "POST":
            if object_id is not None:
                self._method_not_allowed(("GET", "PUT", "DELETE"))
                return True
            try:
                payload = self._read_json_body()
                record = STATE.create(module_root, collection, payload)
            except ValueError as exc:
                self._write(400, {"error_code": str(exc), "detail": "invalid JSON payload"})
                return True
            self._write(201, record)
            return True

        if method in {"PUT", "DELETE"}:
            if object_id is None:
                self._method_not_allowed(("GET", "POST"))
                return True
            if method == "DELETE":
                record = STATE.retire(module_root, collection, object_id)
                if record is not None:
                    self._write(200, {"status": "retired", "id": object_id, "collection": collection})
                    return True
                self._write(404, {"error_code": "NOT_FOUND", "detail": f"object {object_id} not found"})
                return True

            try:
                payload = self._read_json_body()
                record = STATE.update(module_root, collection, object_id, payload)
            except ValueError as exc:
                message = str(exc)
                if message == "LEASE_EPOCH_MISMATCH":
                    self._write(409, {"error_code": "LEASE_EPOCH_MISMATCH", "detail": message})
                    return True
                if message.startswith("INVALID_STATUS_TRANSITION"):
                    self._write(409, {"error_code": "INVALID_STATUS_TRANSITION", "detail": message})
                    return True
                self._write(400, {"error_code": message, "detail": "invalid payload"})
                return True
            if record is None:
                self._write(404, {"error_code": "NOT_FOUND", "detail": f"object {object_id} not found"})
                return True
            self._write(200, record)
            return True

        self._method_not_allowed(allowed_methods)
        return True

    def do_POST(self) -> None:  # noqa: N802
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if self._dispatch_known_path(path, "POST"):
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def do_GET(self) -> None:  # noqa: N802
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if self._dispatch_known_path(path, "GET"):
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def do_PUT(self) -> None:  # noqa: N802
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if self._dispatch_known_path(path, "PUT"):
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def do_DELETE(self) -> None:  # noqa: N802
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if self._dispatch_known_path(path, "DELETE"):
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def do_PATCH(self) -> None:  # noqa: N802
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if self._dispatch_known_path(path, "PATCH"):
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def do_OPTIONS(self) -> None:  # noqa: N802
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if path == "/healthz":
            self._method_not_allowed(("GET",))
            return

        path_parts = [part for part in path.split("/") if part]
        if len(path_parts) >= 3 and path_parts[:3] in (["api", "v1", "m01"], ["api", "v1", "m12"], ["api", "v1", "m13"], ["api", "v1", "m02"], ["api", "v1", "m03"]):
            _, allowed_methods = _allowed_methods_for_path(path_parts)
            if not allowed_methods:
                self._method_not_allowed(("GET", "POST", "PUT", "DELETE", "OPTIONS"))
                return
            self._method_not_allowed(allowed_methods)
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def log_message(self, *_format: object, **_kwargs: object) -> None:
        return


def create_server(host: str = "0.0.0.0", port: int = 8080) -> HTTPServer:
    return HTTPServer((host, port), Sprint11Handler)


def main() -> None:
    host = "0.0.0.0"
    port = 8080
    with create_server(host=host, port=port) as httpd:
        print(f"Serving sprint service at http://{host}:{port}")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
