"""Stable platform MCP facade over the authoritative Runtime/Artifact ports."""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Protocol

from mate_tech_mcp.auth_context import (
    BootstrapCallContext,
    ContextContractError,
    RequestContext,
    RuntimeToolCallContext,
    assert_arguments_bound_to_context,
    context_for_tool,
)
from mate_tech_mcp.connectors.context import (
    ConnectorContext,
    ConnectorContextError,
    require_connector_context,
)


class MCPError(RuntimeError):
    """Protocol-visible MCP failure with a stable machine code."""

    def __init__(self, code: str, message: str | None = None) -> None:
        self.code = code
        super().__init__(message or code)


class RuntimeConnectorPort(Protocol):
    def bootstrap(self, context: BootstrapCallContext) -> Mapping[str, object]: ...

    def resume_task(
        self, context: RuntimeToolCallContext, arguments: Mapping[str, object]
    ) -> Mapping[str, object]: ...

    def get_task_status(
        self, context: RuntimeToolCallContext, arguments: Mapping[str, object]
    ) -> Mapping[str, object]: ...


class ArtifactConnectorPort(Protocol):
    def get_authorized_link(
        self, context: RuntimeToolCallContext, artifact_digest: str
    ) -> Mapping[str, object]: ...


@dataclass(frozen=True)
class MCPResult:
    """MCP result containing only structured public content and resource links."""

    structuredContent: Mapping[str, object]
    resource_links: tuple[Mapping[str, object], ...] = ()

    @property
    def content(self) -> tuple[Mapping[str, object], ...]:
        return self.resource_links


_TOOL_DEFINITIONS: tuple[Mapping[str, object], ...] = (
    {
        "name": "platform.bootstrap",
        "description": "Load the tenant-scoped user and employee projections.",
        "inputSchema": {
            "type": "object",
            "properties": {"employee_selector": {"type": "string"}},
            "additionalProperties": False,
        },
    },
    {
        "name": "platform.resume_task",
        "description": "Resume the current Runtime task using its verified lease.",
        "inputSchema": {
            "type": "object",
            "properties": {"checkpoint_ref": {"type": "string"}},
            "additionalProperties": False,
        },
    },
    {
        "name": "platform.get_task_status",
        "description": "Read the current task projection.",
        "inputSchema": {
            "type": "object",
            "properties": {"include_availability": {"type": "boolean"}},
            "additionalProperties": False,
        },
    },
    {
        "name": "platform.get_artifact_link",
        "description": "Return an authorized link to one immutable Artifact.",
        "inputSchema": {
            "type": "object",
            "properties": {"artifact_digest": {"type": "string", "pattern": "^[a-f0-9]{64}$"}},
            "required": ["artifact_digest"],
            "additionalProperties": False,
        },
    },
)

_PRIVATE_KEYS = frozenset(
    {
        "access_token",
        "authorization",
        "bearer_token",
        "chain_of_thought",
        "password",
        "private_thought",
        "refresh_token",
        "secret",
        "token",
    }
)


class PlatformConnector:
    """One stable connector per host installation; employee changes are projections."""

    def __init__(self, *, runtime: RuntimeConnectorPort, artifacts: ArtifactConnectorPort):
        self._runtime = runtime
        self._artifacts = artifacts

    def call_tool(
        self,
        name: str,
        arguments: Mapping[str, object] | None = None,
        context: ConnectorContext | RequestContext | None = None,
    ) -> MCPResult:
        args = dict(arguments or {})
        connector_context = _coerce_context(context)
        if connector_context is None:
            try:
                connector_context = require_connector_context()
            except ConnectorContextError as error:
                raise MCPError(error.code, str(error)) from error
        request = connector_context.request
        try:
            tool_context = context_for_tool(_auth_tool_name(name), request)
            # Bootstrap identity is supplied only by the verified HTTP proof.
            # Legacy hosts sometimes still send these fields; discard them so
            # they cannot become authority and do not turn a safe request into
            # a confusing client error. Runtime calls reject mismatches.
            if name == "platform.bootstrap":
                args = {
                    key: value
                    for key, value in args.items()
                    if key not in {"tenant_id", "human_id", "host_instance_id", "audience", "policy_watermark"}
                }
            else:
                assert_arguments_bound_to_context(tool_context, args)
            if name == "platform.bootstrap":
                assert isinstance(tool_context, BootstrapCallContext)
                content = self._runtime.bootstrap(tool_context)
                return MCPResult(_bind_public_context(content, tool_context))
            if not isinstance(tool_context, RuntimeToolCallContext):
                raise MCPError("AUTH_CONTEXT_REQUIRED")
            if name == "platform.resume_task":
                return MCPResult(_public_mapping(self._runtime.resume_task(tool_context, args)))
            if name == "platform.get_task_status":
                return MCPResult(_public_mapping(self._runtime.get_task_status(tool_context, args)))
            if name == "platform.get_artifact_link":
                digest = args.get("artifact_digest")
                if not isinstance(digest, str) or len(digest) != 64 or any(c not in "0123456789abcdef" for c in digest):
                    raise MCPError("ARTIFACT_DIGEST_INVALID")
                link = _public_mapping(self._artifacts.get_authorized_link(tool_context, digest))
                return MCPResult({"artifact_digest": digest}, (link,))
            raise MCPError("TOOL_NOT_REGISTERED")
        except ConnectorContextError as error:
            raise MCPError(error.code, str(error)) from error
        except ContextContractError as error:
            raise MCPError(error.code, str(error)) from error
        except MCPError:
            raise

    @staticmethod
    def list_tools() -> tuple[Mapping[str, object], ...]:
        return _TOOL_DEFINITIONS


class MCPServer:
    """Tiny provider-independent server seam used by protocol and isolation tests."""

    def __init__(self, connector: PlatformConnector):
        self._connector = connector

    def call_tool(
        self,
        name: str,
        arguments: Mapping[str, object] | None = None,
        context: ConnectorContext | RequestContext | None = None,
    ) -> MCPResult:
        return self._connector.call_tool(name, arguments, context)

    def list_tools(self) -> tuple[Mapping[str, object], ...]:
        return self._connector.list_tools()


def _coerce_context(context: ConnectorContext | RequestContext | None) -> ConnectorContext | None:
    if context is None:
        return None
    if isinstance(context, ConnectorContext):
        return context
    if isinstance(context, RequestContext):
        return ConnectorContext(
            request=context,
            connector_instance_id=context.claims.host_instance_id,
        )
    raise MCPError("AUTH_CONTEXT_REQUIRED")


def _auth_tool_name(name: str) -> str:
    if name == "platform.bootstrap":
        return "employee.bootstrap"
    if name in {"platform.resume_task", "platform.get_task_status", "platform.get_artifact_link"}:
        return "employee.resume" if name == "platform.resume_task" else "order.inspect"
    return name


def _public_mapping(value: Mapping[str, object]) -> Mapping[str, object]:
    if not isinstance(value, Mapping):
        raise MCPError("MCP_RESULT_INVALID")
    return {key: _public_value(item) for key, item in value.items() if key.lower() not in _PRIVATE_KEYS}


def _public_value(value: object) -> object:
    if isinstance(value, Mapping):
        return _public_mapping(value)
    if isinstance(value, (list, tuple)):
        return tuple(_public_value(item) for item in value)
    return value


def _bind_public_context(
    value: Mapping[str, object], context: BootstrapCallContext
) -> Mapping[str, object]:
    public = dict(_public_mapping(value))
    user_context = public.get("user_context")
    if not isinstance(user_context, Mapping):
        raise MCPError("MCP_RESULT_INVALID")
    bound = dict(user_context)
    for key, expected in {
        "tenant_id": context.tenant_id,
        "human_id": context.human_id,
        "audience": context.audience,
    }.items():
        if key in bound and bound[key] != expected:
            raise MCPError("AUTH_CONTEXT_MISMATCH")
        bound[key] = expected
    public["user_context"] = bound
    return public


__all__ = ["MCPError", "MCPResult", "MCPServer", "PlatformConnector"]
