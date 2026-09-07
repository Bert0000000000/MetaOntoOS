"""Verified request-context boundary for the first MCP surface.

This module intentionally does not parse or verify JWTs.  An authentication
adapter must first produce :class:`VerifiedClaims`; these immutable contexts
then make the stage transition explicit and prevent tool arguments from
becoming an authorization source.  No default tenant, employee, Run, or Lease
is synthesized here.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

type ContextStage = Literal["human_login", "runtime_token"]
type Audience = Literal["order-mcp", "codex", "claude-code", "deepseek-harness", "hermes"]
_VALID_AUDIENCES = frozenset({"order-mcp", "codex", "claude-code", "deepseek-harness", "hermes"})

_BOOTSTRAP_TOOLS = frozenset({"employee.bootstrap"})
_RUNTIME_TOOLS = frozenset(
    {
        "employee.resume",
        "order.inspect",
        "order.propose_follow_up",
        "order.confirm_action",
    }
)
_IDENTITY_ARGUMENTS = frozenset(
    {
        "__caller__",
        "tenant_id",
        "human_id",
        "human_subject",
        "employee_principal",
        "authorizing_principal",
        "host_instance_id",
        "audience",
        "business_session_id",
        "work_item_id",
        "run_id",
        "lease_id",
        "lease_epoch",
        "authorization_digest",
        "assignment_digest",
        "revocation_watermark",
        "lease_expires_at",
        "expires_at",
        "policy_watermark",
    }
)


class ContextContractError(ValueError):
    """Stable fail-closed errors at the MCP context boundary."""

    def __init__(self, code: str, message: str | None = None) -> None:
        self.code = code
        super().__init__(message or code)


@dataclass(frozen=True)
class VerifiedClaims:
    """Claims already verified by an external authentication adapter.

    Optional Runtime fields are deliberately retained as ``None`` during the
    human-login stage.  This object is not a JWT decoder and cannot be created
    from tool arguments.
    """

    stage: ContextStage
    tenant_id: str
    human_id: str
    host_instance_id: str
    audience: Audience
    policy_watermark: str
    human_subject: str | None = None
    employee_principal: str | None = None
    authorizing_principal: str | None = None
    business_session_id: UUID | None = None
    work_item_id: UUID | None = None
    run_id: UUID | None = None
    lease_id: UUID | None = None
    lease_epoch: int | None = None
    authorization_digest: str | None = None
    assignment_digest: str | None = None
    revocation_watermark: str | None = None
    lease_expires_at: datetime | None = None
    expires_at: datetime | None = None

    @classmethod
    def human_login(
        cls,
        *,
        tenant_id: str,
        human_id: str,
        host_instance_id: str,
        audience: Audience,
        policy_watermark: str,
    ) -> VerifiedClaims:
        return cls(
            stage="human_login",
            tenant_id=tenant_id,
            human_id=human_id,
            host_instance_id=host_instance_id,
            audience=audience,
            policy_watermark=policy_watermark,
        )

    @classmethod
    def runtime_token(
        cls,
        *,
        tenant_id: str,
        human_id: str,
        host_instance_id: str,
        audience: Audience,
        policy_watermark: str,
        human_subject: str | None,
        employee_principal: str | None,
        authorizing_principal: str | None,
        business_session_id: UUID | None,
        work_item_id: UUID | None,
        run_id: UUID | None,
        lease_id: UUID | None,
        lease_epoch: int | None,
        authorization_digest: str | None,
        assignment_digest: str | None,
        revocation_watermark: str | None,
        lease_expires_at: datetime | None,
        expires_at: datetime | None,
    ) -> VerifiedClaims:
        return cls(
            stage="runtime_token",
            tenant_id=tenant_id,
            human_id=human_id,
            host_instance_id=host_instance_id,
            audience=audience,
            policy_watermark=policy_watermark,
            human_subject=human_subject,
            employee_principal=employee_principal,
            authorizing_principal=authorizing_principal,
            business_session_id=business_session_id,
            work_item_id=work_item_id,
            run_id=run_id,
            lease_id=lease_id,
            lease_epoch=lease_epoch,
            authorization_digest=authorization_digest,
            assignment_digest=assignment_digest,
            revocation_watermark=revocation_watermark,
            lease_expires_at=lease_expires_at,
            expires_at=expires_at,
        )


@dataclass(frozen=True)
class RequestContext:
    """Request-scoped wrapper for one verified claims object."""

    claims: VerifiedClaims


@dataclass(frozen=True)
class BootstrapCallContext:
    """Context allowed only for the human-login bootstrap stage."""

    tenant_id: str
    human_id: str
    host_instance_id: str
    audience: Audience
    policy_watermark: str

    @classmethod
    def from_request_context(cls, request: RequestContext) -> BootstrapCallContext:
        claims = request.claims
        if claims.stage != "human_login":
            raise ContextContractError("BOOTSTRAP_CONTEXT_REQUIRED")
        tenant_id = _required_string(
            claims.tenant_id, "TENANT_CLAIM_MISSING", "TENANT_CLAIM_INVALID"
        )
        human_id = _required_string(
            claims.human_id, "HUMAN_CLAIM_MISSING", "HUMAN_CLAIM_INVALID"
        )
        host_instance_id = _required_string(
            claims.host_instance_id, "HOST_CLAIM_MISSING", "HOST_CLAIM_INVALID"
        )
        policy_watermark = _required_string(
            claims.policy_watermark,
            "POLICY_WATERMARK_MISSING",
            "POLICY_WATERMARK_INVALID",
        )
        if claims.audience not in _VALID_AUDIENCES:
            raise ContextContractError("AUDIENCE_MISMATCH")
        return cls(
            tenant_id=tenant_id,
            human_id=human_id,
            host_instance_id=host_instance_id,
            audience=claims.audience,
            policy_watermark=policy_watermark,
        )


@dataclass(frozen=True)
class RuntimeToolCallContext:
    """All verified claims required by protected employee/order tools."""

    tenant_id: str
    human_id: str
    host_instance_id: str
    audience: Audience
    policy_watermark: str
    human_subject: str
    employee_principal: str
    authorizing_principal: str
    business_session_id: UUID
    work_item_id: UUID
    run_id: UUID
    lease_id: UUID
    lease_epoch: int
    authorization_digest: str
    assignment_digest: str
    revocation_watermark: str
    lease_expires_at: datetime
    expires_at: datetime

    @classmethod
    def from_request_context(cls, request: RequestContext) -> RuntimeToolCallContext:
        claims = request.claims
        if claims.stage != "runtime_token":
            raise ContextContractError("RUNTIME_CONTEXT_REQUIRED")
        tenant_id = _required_string(
            claims.tenant_id, "TENANT_CLAIM_MISSING", "TENANT_CLAIM_INVALID"
        )
        human_id = _required_string(
            claims.human_id, "HUMAN_CLAIM_MISSING", "HUMAN_CLAIM_INVALID"
        )
        host_instance_id = _required_string(
            claims.host_instance_id, "HOST_CLAIM_MISSING", "HOST_CLAIM_INVALID"
        )
        policy_watermark = _required_string(
            claims.policy_watermark,
            "POLICY_WATERMARK_MISSING",
            "POLICY_WATERMARK_INVALID",
        )
        human_subject = _required_string(
            claims.human_subject, "RUNTIME_CLAIM_MISSING", "RUNTIME_CLAIM_INVALID"
        )
        employee_principal = _required_string(
            claims.employee_principal, "RUNTIME_CLAIM_MISSING", "RUNTIME_CLAIM_INVALID"
        )
        authorizing_principal = _required_string(
            claims.authorizing_principal,
            "RUNTIME_CLAIM_MISSING",
            "RUNTIME_CLAIM_INVALID",
        )
        business_session_id = _required_uuid(
            claims.business_session_id, "RUNTIME_CLAIM_MISSING"
        )
        work_item_id = _required_uuid(claims.work_item_id, "RUNTIME_CLAIM_MISSING")
        run_id = _required_uuid(claims.run_id, "RUNTIME_CLAIM_MISSING")
        lease_id = _required_uuid(claims.lease_id, "RUNTIME_CLAIM_MISSING")
        revocation_watermark = _required_string(
            claims.revocation_watermark,
            "RUNTIME_CLAIM_MISSING",
            "RUNTIME_CLAIM_INVALID",
        )
        expires_at = _required_datetime(claims.expires_at, "RUNTIME_CLAIM_MISSING")
        lease_expires_at = _required_datetime(
            claims.lease_expires_at, "RUNTIME_CLAIM_MISSING"
        )
        if expires_at.tzinfo is None or expires_at.utcoffset() is None:
            raise ContextContractError("RUNTIME_EXPIRY_INVALID")
        if lease_expires_at.tzinfo is None or lease_expires_at.utcoffset() is None:
            raise ContextContractError("LEASE_EXPIRY_INVALID")
        if claims.audience not in _VALID_AUDIENCES:
            raise ContextContractError("AUDIENCE_MISMATCH")
        lease_epoch = claims.lease_epoch
        if type(lease_epoch) is not int or lease_epoch <= 0:
            raise ContextContractError("LEASE_EPOCH_INVALID")
        if expires_at <= datetime.now(UTC):
            raise ContextContractError("RUNTIME_TOKEN_EXPIRED")
        if lease_expires_at <= datetime.now(UTC):
            raise ContextContractError("LEASE_EXPIRED")
        authorization_digest = _require_digest(
            claims.authorization_digest,
            missing_code="AUTHORIZATION_DIGEST_MISSING",
            invalid_code="AUTHORIZATION_DIGEST_INVALID",
        )
        assignment_digest = _require_digest(
            claims.assignment_digest,
            missing_code="ASSIGNMENT_DIGEST_MISSING",
            invalid_code="ASSIGNMENT_DIGEST_INVALID",
        )

        return cls(
            tenant_id=tenant_id,
            human_id=human_id,
            host_instance_id=host_instance_id,
            audience=claims.audience,
            policy_watermark=policy_watermark,
            human_subject=human_subject,
            employee_principal=employee_principal,
            authorizing_principal=authorizing_principal,
            business_session_id=business_session_id,
            work_item_id=work_item_id,
            run_id=run_id,
            lease_id=lease_id,
            lease_epoch=lease_epoch,
            authorization_digest=authorization_digest,
            assignment_digest=assignment_digest,
            revocation_watermark=revocation_watermark,
            lease_expires_at=lease_expires_at.astimezone(UTC),
            expires_at=expires_at.astimezone(UTC),
        )


type ToolCallContext = BootstrapCallContext | RuntimeToolCallContext


def context_for_tool(name: str, request: RequestContext) -> ToolCallContext:
    """Select the only context stage permitted for a registered tool."""

    if name in _BOOTSTRAP_TOOLS:
        return BootstrapCallContext.from_request_context(request)
    if name in _RUNTIME_TOOLS:
        return RuntimeToolCallContext.from_request_context(request)
    raise ContextContractError("TOOL_NOT_REGISTERED")


def assert_arguments_bound_to_context(
    context: ToolCallContext, arguments: Mapping[str, object]
) -> None:
    """Reject client-supplied identity/authority that differs from the context.

    Business arguments remain available to the tool.  Identity and Runtime
    fencing facts are compared only when present, so handlers can use the
    verified context as the source of truth without inventing missing values.
    """

    if isinstance(context, BootstrapCallContext):
        expected: Mapping[str, object] = {
            "tenant_id": context.tenant_id,
            "human_id": context.human_id,
            "host_instance_id": context.host_instance_id,
            "audience": context.audience,
            "policy_watermark": context.policy_watermark,
        }
    else:
        expected = {
            "tenant_id": context.tenant_id,
            "human_id": context.human_id,
            "human_subject": context.human_subject,
            "employee_principal": context.employee_principal,
            "authorizing_principal": context.authorizing_principal,
            "host_instance_id": context.host_instance_id,
            "audience": context.audience,
            "business_session_id": context.business_session_id,
            "work_item_id": context.work_item_id,
            "run_id": context.run_id,
            "lease_id": context.lease_id,
            "lease_epoch": context.lease_epoch,
            "authorization_digest": context.authorization_digest,
            "assignment_digest": context.assignment_digest,
            "revocation_watermark": context.revocation_watermark,
            "lease_expires_at": context.lease_expires_at,
            "expires_at": context.expires_at,
        }
    for key, actual in arguments.items():
        if key not in expected:
            if key in _IDENTITY_ARGUMENTS:
                raise ContextContractError("AUTH_CONTEXT_MISMATCH")
            continue
        if not _same_claim(actual, expected[key]):
            raise ContextContractError("AUTH_CONTEXT_MISMATCH")


def _required_string(value: object, missing_code: str, invalid_code: str) -> str:
    if value is None:
        raise ContextContractError(missing_code)
    if not isinstance(value, str):
        raise ContextContractError(invalid_code)
    if not value.strip():
        raise ContextContractError(missing_code)
    return value


def _required_uuid(value: object, code: str) -> UUID:
    if value is None:
        raise ContextContractError(code)
    if not isinstance(value, UUID):
        raise ContextContractError("RUNTIME_CLAIM_INVALID")
    return value


def _required_datetime(value: object, code: str) -> datetime:
    if value is None:
        raise ContextContractError(code)
    if not isinstance(value, datetime):
        raise ContextContractError("RUNTIME_CLAIM_INVALID")
    return value


def _require_digest(
    value: str | None, *, missing_code: str, invalid_code: str
) -> str:
    if value is None:
        raise ContextContractError(missing_code)
    if not isinstance(value, str):
        raise ContextContractError(invalid_code)
    if not value.strip():
        raise ContextContractError(missing_code)
    if len(value) != 64 or any(character not in "0123456789abcdef" for character in value):
        raise ContextContractError(invalid_code)
    return value


def _same_claim(actual: object, expected: object) -> bool:
    if isinstance(expected, UUID):
        return actual == expected or actual == str(expected)
    if isinstance(expected, datetime):
        return actual == expected or actual == expected.isoformat()
    return actual == expected


__all__ = [
    "BootstrapCallContext",
    "ContextContractError",
    "RequestContext",
    "RuntimeToolCallContext",
    "VerifiedClaims",
    "assert_arguments_bound_to_context",
    "context_for_tool",
]
