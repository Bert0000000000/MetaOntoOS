"""Transport-facing exports for the stable platform connector.

The actual MCP tool facade is provider-independent.  A production transport
must wrap its ASGI app with ``ConnectorContextMiddleware`` before dispatching
to ``MCPServer``; no stdio server is registered here.
"""

from mate_tech_mcp.connectors.context import ConnectorContextMiddleware
from mate_tech_mcp.connectors.platform_connector import (
    MCPError,
    MCPResult,
    MCPServer,
)

__all__ = ["ConnectorContextMiddleware", "MCPError", "MCPResult", "MCPServer"]
