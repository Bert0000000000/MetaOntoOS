"""Stable, host-independent MCP connector boundaries."""

from .context import (
    ConnectorContext,
    ConnectorContextError,
    ConnectorContextMiddleware,
    ConnectorProofVerifier,
    ContextMiddleware,
    current_connector_context,
    verified_http_context,
)
from .platform_connector import MCPError, MCPResult, MCPServer, PlatformConnector

__all__ = [
    "ConnectorContext",
    "ConnectorContextError",
    "ConnectorContextMiddleware",
    "ConnectorProofVerifier",
    "ContextMiddleware",
    "MCPError",
    "MCPResult",
    "MCPServer",
    "PlatformConnector",
    "current_connector_context",
    "verified_http_context",
]
