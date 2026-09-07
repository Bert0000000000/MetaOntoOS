"""TDD contract for the authoritative HostSession read surface."""

from __future__ import annotations

import sys
from pathlib import Path
from typing import Self

PROJECT_ROOT = Path(__file__).resolve().parents[4]
RUNTIME_SOURCE = PROJECT_ROOT / "mate-platform-backend" / "services" / "runtime"
if str(RUNTIME_SOURCE) not in sys.path:
    sys.path.insert(0, str(RUNTIME_SOURCE))


AUTH_KEY = b"runtime-contract-route-key-material-32"


class _Engine:
    def connect(self) -> Self:
        return self

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_args: object) -> None:
        return None


def test_runtime_app_exposes_tenant_bound_host_session_read_route() -> None:
    """HostSession reads must be typed and separate from the projection route."""

    from runtime_server import create_runtime_app

    app = create_runtime_app(engine=_Engine(), verification_key=AUTH_KEY)
    operation = app.openapi()["paths"]["/api/v1/runtime/host-sessions/{host_session_id}"]["get"]

    assert operation["operationId"] == "getHostSession"
    assert operation["responses"]["200"]["content"]["application/json"]["schema"]["$ref"] == (
        "#/components/schemas/HostSession"
    )


def test_runtime_app_exposes_catalogued_subrun_operation_id() -> None:
    """Delegated SubRun route must remain discoverable by its versioned id."""

    from runtime_server import create_runtime_app

    app = create_runtime_app(engine=_Engine(), verification_key=AUTH_KEY)
    operation = app.openapi()["paths"]["/api/v1/runtime/runs/{run_id}/subruns"]["post"]

    assert operation["operationId"] == "createDelegatedSubRun"
