"""Request-scoped authenticated context for the Streamable HTTP connector.

The connector never decodes credentials.  A deployment-owned verifier must
first authenticate the HTTP proof and return :class:`VerifiedClaims`; this
module only binds that verified result to one request and reliably clears it.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable, Mapping
from contextlib import contextmanager
from contextvars import ContextVar, Token
from dataclasses import dataclass
from typing import Protocol

from mate_tech_mcp.auth_context import RequestContext, VerifiedClaims


class ConnectorContextError(ValueError):
    """Stable, fail-closed connector-context errors."""

    def __init__(self, code: str, message: str | None = None) -> None:
        self.code = code
        super().__init__(message or code)


class ConnectorProofVerifier(Protocol):
    """Deployment-owned authentication port; never implemented by the MCP facade."""

    def verify(self, headers: Mapping[str, str]) -> VerifiedClaims: ...


@dataclass(frozen=True)
class ConnectorContext:
    """Verified HTTP connector context for exactly one MCP request."""

    request: RequestContext
    connector_instance_id: str
    transport: str = "streamable-http"

    def __post_init__(self) -> None:
        if self.transport != "streamable-http":
            raise ConnectorContextError("UNSUPPORTED_CONNECTOR_TRANSPORT")
        if not self.connector_instance_id.strip():
            raise ConnectorContextError("CONNECTOR_INSTANCE_REQUIRED")
        if self.request.claims.host_instance_id != self.connector_instance_id:
            raise ConnectorContextError("CONNECTOR_INSTANCE_MISMATCH")

    @property
    def claims(self) -> VerifiedClaims:
        return self.request.claims


_CURRENT: ContextVar[ConnectorContext | None] = ContextVar(
    "metaplatform_mcp_connector_context", default=None
)


def current_connector_context() -> ConnectorContext | None:
    """Return the current request context, never a process-global fallback."""

    return _CURRENT.get()


def require_connector_context(
    context: ConnectorContext | None = None,
) -> ConnectorContext:
    current = context if context is not None else current_connector_context()
    if current is None:
        raise ConnectorContextError("AUTH_CONTEXT_REQUIRED")
    return current


@contextmanager
def verified_http_context(context: ConnectorContext):
    """Bind a verified HTTP context and reset it even when the call fails."""

    token: Token[ConnectorContext | None] = _CURRENT.set(context)
    try:
        yield context
    finally:
        _CURRENT.reset(token)


class ConnectorContextMiddleware:
    """Small ASGI middleware that scopes verified claims to Streamable HTTP.

    The verifier is intentionally injected.  Missing/invalid proofs are
    rejected before the downstream MCP app runs and no claim is retained.
    """

    def __init__(self, app: Callable[..., Awaitable[None]], verifier: ConnectorProofVerifier):
        self.app = app
        self.verifier = verifier

    async def __call__(self, scope: Mapping[str, object], receive, send) -> None:
        if scope.get("type") != "http":
            await self.app(scope, receive, send)
            return
        raw_headers = scope.get("headers", ())
        headers = {
            key.decode("latin-1").lower(): value.decode("latin-1")
            for key, value in raw_headers  # type: ignore[union-attr]
        }
        try:
            claims = self.verifier.verify(headers)
            instance_id = headers.get("x-metaplatform-connector-instance", "")
            context = ConnectorContext(
                request=RequestContext(claims),
                connector_instance_id=instance_id,
            )
        except (ConnectorContextError, ValueError) as error:
            del error
            await _send_auth_error(
                send,
                "AUTH_CONTEXT_REQUIRED",
                "authenticated connector proof is required",
            )
            return
        with verified_http_context(context):
            await self.app(scope, receive, send)


async def _send_auth_error(send, code: str, message: str) -> None:
    body = ('{"code":"' + code + '","message":"' + message.replace('"', "'") + '"}').encode()
    await send({"type": "http.response.start", "status": 401, "headers": [(b"content-type", b"application/json")]})
    await send({"type": "http.response.body", "body": body})


# Short name used by transport integrations; the explicit class name remains
# the public documentation term.
ContextMiddleware = ConnectorContextMiddleware


__all__ = [
    "ConnectorContext",
    "ConnectorContextError",
    "ConnectorContextMiddleware",
    "ConnectorProofVerifier",
    "ContextMiddleware",
    "current_connector_context",
    "require_connector_context",
    "verified_http_context",
]
