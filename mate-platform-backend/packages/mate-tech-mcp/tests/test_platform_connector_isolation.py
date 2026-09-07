from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from uuid import UUID

from mate_tech_mcp.auth_context import RequestContext, VerifiedClaims
from mate_tech_mcp.connectors.context import (
    ConnectorContext,
    ConnectorContextMiddleware,
    current_connector_context,
    verified_http_context,
)
from mate_tech_mcp.connectors.platform_connector import (
    MCPServer,
    PlatformConnector,
)

NOW = datetime(2099, 9, 7, 12, tzinfo=UTC)


def _context(tenant: str) -> ConnectorContext:
    claims = VerifiedClaims.runtime_token(
        tenant_id=tenant,
        human_id=f"{tenant}:human",
        host_instance_id=f"{tenant}:host",
        audience="codex",
        policy_watermark="policy-7",
        human_subject=f"{tenant}:human",
        employee_principal=f"{tenant}:employee",
        authorizing_principal=f"{tenant}:human",
        business_session_id=UUID("00000000-0000-0000-0000-000000000601"),
        work_item_id=UUID("00000000-0000-0000-0000-000000000602"),
        run_id=UUID("00000000-0000-0000-0000-000000000603"),
        lease_id=UUID("00000000-0000-0000-0000-000000000604"),
        lease_epoch=4,
        authorization_digest="b" * 64,
        assignment_digest="a" * 64,
        revocation_watermark="revocation-3",
        lease_expires_at=NOW + timedelta(minutes=5),
        expires_at=NOW + timedelta(minutes=5),
    )
    return ConnectorContext(RequestContext(claims), f"{tenant}:host")


class Runtime:
    async def _yield(self) -> None:
        await asyncio.sleep(0)

    def bootstrap(self, context):
        return {
            "user_context": {
                "tenant_id": context.tenant_id,
                "human_id": context.human_id,
                "audience": context.audience,
            }
        }

    def resume_task(self, context, arguments):
        return {"tenant_id": context.tenant_id, "run_id": str(context.run_id)}

    def get_task_status(self, context, arguments):
        return {"tenant_id": context.tenant_id, "run_id": str(context.run_id)}


class Artifacts:
    def get_authorized_link(self, context, artifact_digest):
        return {"type": "resource_link", "uri": f"artifact://{context.tenant_id}/{artifact_digest}"}


async def _call(server: MCPServer, context: ConnectorContext) -> str:
    with verified_http_context(context):
        await asyncio.sleep(0)
        result = server.call_tool("platform.get_task_status", {}, None)
        await asyncio.sleep(0)
        return str(result.structuredContent["tenant_id"])


def test_concurrent_tenant_calls_do_not_leak_contextvars() -> None:
    server = MCPServer(PlatformConnector(runtime=Runtime(), artifacts=Artifacts()))

    async def run_calls() -> tuple[str, str]:
        return await asyncio.gather(
            _call(server, _context("tenant-a")),
            _call(server, _context("tenant-b")),
        )

    tenants = asyncio.run(run_calls())

    assert set(tenants) == {"tenant-a", "tenant-b"}
    assert current_connector_context() is None


def test_middleware_rejects_missing_proof_before_downstream() -> None:
    seen: list[bool] = []

    async def app(scope, receive, send):
        seen.append(current_connector_context() is not None)

    class Verifier:
        def verify(self, headers):
            raise ValueError("invalid proof")

    sent: list[dict[str, object]] = []

    async def send(message):
        sent.append(message)

    async def receive():
        return {"type": "http.request"}

    asyncio.run(
        ConnectorContextMiddleware(app, Verifier())(
            {"type": "http", "headers": []}, receive, send
        )
    )
    assert seen == []
    assert sent[0]["status"] == 401
    assert current_connector_context() is None
