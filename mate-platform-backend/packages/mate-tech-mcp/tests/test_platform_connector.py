from __future__ import annotations

from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from mate_tech_mcp.auth_context import RequestContext, VerifiedClaims
from mate_tech_mcp.connectors.context import (
    ConnectorContext,
    ConnectorContextError,
    current_connector_context,
    verified_http_context,
)
from mate_tech_mcp.connectors.platform_connector import (
    MCPError,
    MCPServer,
    PlatformConnector,
)

RUN = UUID("00000000-0000-0000-0000-000000000603")
LEASE = UUID("00000000-0000-0000-0000-000000000604")
NOW = datetime(2099, 9, 7, 12, tzinfo=UTC)


def _context(*, tenant_id: str = "tenant-a", audience: str = "codex") -> ConnectorContext:
    claims = VerifiedClaims.runtime_token(
        tenant_id=tenant_id,
        human_id="human-a",
        host_instance_id="codex-1",
        audience=audience,  # type: ignore[arg-type]
        policy_watermark="policy-7",
        human_subject="human-a",
        employee_principal="employee:collector",
        authorizing_principal="human-a",
        business_session_id=UUID("00000000-0000-0000-0000-000000000601"),
        work_item_id=UUID("00000000-0000-0000-0000-000000000602"),
        run_id=RUN,
        lease_id=LEASE,
        lease_epoch=4,
        authorization_digest="b" * 64,
        assignment_digest="a" * 64,
        revocation_watermark="revocation-3",
        lease_expires_at=NOW + timedelta(minutes=5),
        expires_at=NOW + timedelta(minutes=5),
    )
    return ConnectorContext(
        request=RequestContext(claims),
        connector_instance_id="codex-1",
    )


def _bootstrap_context(*, tenant_id: str = "tenant-a", audience: str = "codex") -> ConnectorContext:
    claims = VerifiedClaims.human_login(
        tenant_id=tenant_id,
        human_id="human-a",
        host_instance_id="codex-1",
        audience=audience,  # type: ignore[arg-type]
        policy_watermark="policy-7",
    )
    return ConnectorContext(
        request=RequestContext(claims),
        connector_instance_id="codex-1",
    )


class Runtime:
    def bootstrap(self, context):
        return {
            "user_context": {
                "tenant_id": context.tenant_id,
                "human_id": context.human_id,
                "audience": context.audience,
            },
            "employee_projection": {"employee_id": "employee:collector"},
        }

    def resume_task(self, context, arguments):
        return {"run_id": str(context.run_id), "state": "RUNNING", "arguments": arguments}

    def get_task_status(self, context, arguments):
        return {"run_id": str(context.run_id), "state": "RUNNING"}


class Artifacts:
    def get_authorized_link(self, context, artifact_digest):
        return {
            "type": "resource_link",
            "uri": f"https://artifact.invalid/{artifact_digest}",
            "name": "result.json",
        }


def _server() -> MCPServer:
    return MCPServer(PlatformConnector(runtime=Runtime(), artifacts=Artifacts()))


def test_bootstrap_argument_cannot_override_verified_tenant_or_audience() -> None:
    result = _server().call_tool(
        "platform.bootstrap",
        {"tenant_id": "tenant-other", "audience": "hermes"},
        _bootstrap_context(),
    )

    assert result.structuredContent["user_context"]["tenant_id"] == "tenant-a"
    assert result.structuredContent["user_context"]["audience"] == "codex"


def test_protected_tool_without_http_context_fails_closed() -> None:
    with pytest.raises(MCPError, match="AUTH_CONTEXT_REQUIRED"):
        _server().call_tool("platform.resume_task", {"run_id": str(RUN)}, None)


def test_all_tools_require_verified_connector_context_and_identity_is_not_model_visible() -> None:
    definitions = _server().list_tools()
    assert {tool["name"] for tool in definitions} == {
        "platform.bootstrap",
        "platform.resume_task",
        "platform.get_task_status",
        "platform.get_artifact_link",
    }
    forbidden = {
        "tenant_id",
        "human_id",
        "run_id",
        "lease_id",
        "lease_epoch",
        "authorization_digest",
        "bearer_token",
        "secret",
    }
    for tool in definitions:
        assert forbidden.isdisjoint(tool["inputSchema"].get("properties", {}))


def test_runtime_identity_injection_is_rejected() -> None:
    with pytest.raises(MCPError, match="AUTH_CONTEXT_MISMATCH"):
        _server().call_tool(
            "platform.resume_task",
            {"run_id": str(UUID("00000000-0000-0000-0000-000000000699"))},
            _context(),
        )


def test_artifact_link_is_authorized_and_does_not_expose_bearer_material() -> None:
    result = _server().call_tool(
        "platform.get_artifact_link",
        {"artifact_digest": "a" * 64},
        _context(),
    )
    assert result.resource_links[0]["type"] == "resource_link"
    assert "token" not in result.resource_links[0]


def test_http_context_is_reset_after_request_even_on_failure() -> None:
    assert current_connector_context() is None
    with pytest.raises(ConnectorContextError, match="AUTH_CONTEXT_REQUIRED"), verified_http_context(_context()):
        assert current_connector_context() is not None
        raise ConnectorContextError("AUTH_CONTEXT_REQUIRED")
    assert current_connector_context() is None
