"""Sprint-1.1 minimal control-plane service for local integration smoke tests."""

from __future__ import annotations

from dataclasses import dataclass
import json
from http.server import BaseHTTPRequestHandler, HTTPServer
import socketserver
from typing import Final
from urllib.parse import urlparse

API_ROOTS: Final = ("/api/v1/m01", "/api/v1/m12", "/api/v1/m13")
ALLOWED_SUBJECT_PAIRS: Final = {
    ("tenant-1", "human-1", "employee-1"),
    ("tenant-2", "human-2", "employee-2"),
}


@dataclass(frozen=True)
class ApiProjection:
    module_id: str
    module_name: str
    scope: str


MODULES: dict[str, ApiProjection] = {
    "/api/v1/m01": ApiProjection(module_id="m01", module_name="Identity Profile", scope="control-plane"),
    "/api/v1/m12": ApiProjection(module_id="m12", module_name="Organization Access", scope="authorization"),
    "/api/v1/m13": ApiProjection(module_id="m13", module_name="Tenant Configuration", scope="configuration"),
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


def _payload(module_root: str, details: bool = False) -> dict[str, object]:
    projection = MODULES[module_root]
    base = {
        "module": projection.module_id,
        "module_name": projection.module_name,
        "scope": projection.scope,
    }
    if details:
        base["operations"] = [
            "create",
            "read",
            "update",
            "retire",
        ]
    return base


def _normalize_path(path: str) -> str:
    if not path or path == "/":
        return path
    return path.rstrip("/")


class Sprint11Handler(BaseHTTPRequestHandler):
    server_version = "Sprint11Service/0.1"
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

    def _dispatch_known_path(self, path: str, method: str) -> bool:
        if path in API_ROOTS or path == "/healthz":
            if method != "GET":
                self._method_not_allowed(("GET",))
                return True
            return False
        return False

    def do_POST(self) -> None:  # noqa: N802
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if self._dispatch_known_path(path, "POST"):
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def do_GET(self) -> None:  # noqa: N802
        parsed_path = urlparse(self.path)
        path = _normalize_path(parsed_path.path or "/")
        if path == "/healthz":
            self._write(200, {"status": "ok", "service": "sprint-1.1"})
            return

        for module_root in MODULES:
            if path == module_root:
                authorized, missing, tenant_id = _validate_dual_subject_headers(self.headers)
                if not authorized:
                    if missing == "POLICY_DENIED":
                        self._write(403, {"error_code": "POLICY_DENIED", "detail": f"forbidden {missing}"})
                        return
                    self._write(
                        401,
                        {
                            "error_code": "AUTHORIZED_SUBJECT_MISSING",
                            "detail": f"missing {missing}",
                        },
                    )
                    return
                payload = _payload(module_root, details=True)
                payload["tenant_id"] = tenant_id
                self._write(200, payload)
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
        if self._dispatch_known_path(path, "OPTIONS"):
            return
        self._write(404, {"error_code": "NOT_FOUND", "detail": f"path not found: {path}"})

    def log_message(self, *_format: object, **_kwargs: object) -> None:
        return


def create_server(host: str = "0.0.0.0", port: int = 8080) -> socketserver.TCPServer:
    return HTTPServer((host, port), Sprint11Handler)


def main() -> None:
    host = "0.0.0.0"
    port = 8080
    with create_server(host=host, port=port) as httpd:
        print(f"Serving Sprint-1.1 control-plane API at http://{host}:{port}")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
