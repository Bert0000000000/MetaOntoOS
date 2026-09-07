"""Host-facing MCP contracts.

The package currently exposes only provider-independent request-context
contracts.  Authentication providers, Runtime Token exchange, and transport
adapters remain outside this bounded slice.
"""

from .auth_context import (
    BootstrapCallContext,
    ContextContractError,
    RequestContext,
    RuntimeToolCallContext,
    VerifiedClaims,
    assert_arguments_bound_to_context,
    context_for_tool,
)

__all__ = [
    "BootstrapCallContext",
    "ContextContractError",
    "RequestContext",
    "RuntimeToolCallContext",
    "VerifiedClaims",
    "assert_arguments_bound_to_context",
    "context_for_tool",
]
