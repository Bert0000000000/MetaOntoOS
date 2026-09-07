"""Pure fail-closed dual-subject authorization contract.

This module has no OpenFGA, OPA, Runtime-token, database, or side-effect
provider.  It can only authorize an R1 request whose already-verified facts
are internally consistent; R2 through R4 await a later provider-backed slice.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Final, Literal
from uuid import NAMESPACE_URL, UUID, uuid5

RiskLevel = Literal["R1", "R2", "R3", "R4"]
ACTION_REQUIRED_SCOPES: Final[Mapping[str, str]] = {
    "inspect_order": "order:read",
    "propose_follow_up": "order:write",
    "follow_up_payment": "order:write",
}


@dataclass(frozen=True, slots=True)
class EmployeeAuthContext:
    """Verified human/employee and Runtime facts for one authorization check."""

    tenant_id: UUID
    human_id: UUID
    employee_id: UUID
    human_scopes: frozenset[str]
    employee_scopes: frozenset[str]
    run_id: UUID
    lease_id: UUID
    lease_epoch: int
    lease_expires_at: datetime
    assignment_id: UUID
    assignment_digest: str
    policy_watermark: str
    relationship_watermark: str
    revocation_watermark: str


@dataclass(frozen=True, slots=True)
class ResourceRef:
    """Resource and immutable Runtime/assignment bindings supplied by its owner."""

    tenant_id: UUID
    human_id: UUID
    employee_id: UUID
    resource_type: str
    resource_id: UUID
    run_id: UUID
    lease_id: UUID
    lease_epoch: int
    assignment_id: UUID
    assignment_digest: str
    required_scope: str


@dataclass(frozen=True, slots=True)
class RiskContext:
    """Current provider watermarks and the server-owned risk classification."""

    level: RiskLevel
    policy_watermark: str
    relationship_watermark: str
    revocation_watermark: str
    evaluated_at: datetime


@dataclass(frozen=True, slots=True)
class AuthorizationDecision:
    """Deterministic result only; this is neither an approval nor a receipt."""

    decision_id: UUID
    allowed: bool
    reason: str
    assignment_digest: str
    policy_watermark: str
    relationship_watermark: str
    revocation_watermark: str


def _decision_id(
    auth: EmployeeAuthContext,
    resource: ResourceRef,
    action: str,
    risk: RiskContext,
    allowed: bool,
    reason: str,
) -> UUID:
    payload = {
        "action": action,
        "allowed": allowed,
        "assignment_id": str(auth.assignment_id),
        "assignment_digest": auth.assignment_digest,
        "employee_id": str(auth.employee_id),
        "employee_scopes": sorted(auth.employee_scopes),
        "human_id": str(auth.human_id),
        "human_scopes": sorted(auth.human_scopes),
        "lease_id": str(auth.lease_id),
        "lease_epoch": auth.lease_epoch,
        "lease_expires_at": auth.lease_expires_at.isoformat(),
        "auth_policy_watermark": auth.policy_watermark,
        "auth_relationship_watermark": auth.relationship_watermark,
        "auth_revocation_watermark": auth.revocation_watermark,
        "policy_watermark": risk.policy_watermark,
        "reason": reason,
        "relationship_watermark": risk.relationship_watermark,
        "resource_id": str(resource.resource_id),
        "resource_assignment_id": str(resource.assignment_id),
        "resource_assignment_digest": resource.assignment_digest,
        "resource_employee_id": str(resource.employee_id),
        "resource_human_id": str(resource.human_id),
        "resource_lease_id": str(resource.lease_id),
        "resource_lease_epoch": resource.lease_epoch,
        "resource_run_id": str(resource.run_id),
        "resource_tenant_id": str(resource.tenant_id),
        "resource_type": resource.resource_type,
        "required_scope": resource.required_scope,
        "revocation_watermark": risk.revocation_watermark,
        "risk_level": risk.level,
        "risk_evaluated_at": risk.evaluated_at.isoformat(),
        "run_id": str(auth.run_id),
        "tenant_id": str(auth.tenant_id),
    }
    return uuid5(NAMESPACE_URL, json.dumps(payload, sort_keys=True, separators=(",", ":")))


def _decision(
    auth: EmployeeAuthContext,
    resource: ResourceRef,
    action: str,
    risk: RiskContext,
    allowed: bool,
    reason: str,
) -> AuthorizationDecision:
    return AuthorizationDecision(
        decision_id=_decision_id(auth, resource, action, risk, allowed, reason),
        allowed=allowed,
        reason=reason,
        assignment_digest=auth.assignment_digest,
        policy_watermark=risk.policy_watermark,
        relationship_watermark=risk.relationship_watermark,
        revocation_watermark=risk.revocation_watermark,
    )


def authorize_employee_action(
    *,
    auth: EmployeeAuthContext,
    resource: ResourceRef,
    action: str,
    risk: RiskContext,
) -> AuthorizationDecision:
    """Authorize only a current R1 human/employee intersection, else deny."""

    if resource.resource_type != "order":
        return _decision(auth, resource, action, risk, False, "RESOURCE_TYPE_UNSUPPORTED")
    required_scope = ACTION_REQUIRED_SCOPES.get(action)
    if required_scope is None:
        return _decision(auth, resource, action, risk, False, "ACTION_NOT_SUPPORTED")
    if resource.required_scope != required_scope:
        return _decision(auth, resource, action, risk, False, "ACTION_SCOPE_MISMATCH")
    if auth.tenant_id != resource.tenant_id:
        return _decision(auth, resource, action, risk, False, "TENANT_MISMATCH")
    if auth.human_id != resource.human_id:
        return _decision(auth, resource, action, risk, False, "HUMAN_MISMATCH")
    if auth.employee_id != resource.employee_id:
        return _decision(auth, resource, action, risk, False, "EMPLOYEE_MISMATCH")
    if resource.required_scope not in auth.human_scopes:
        return _decision(auth, resource, action, risk, False, "HUMAN_SCOPE_MISSING")
    if resource.required_scope not in auth.employee_scopes:
        return _decision(auth, resource, action, risk, False, "EMPLOYEE_SCOPE_MISSING")
    if auth.run_id != resource.run_id:
        return _decision(auth, resource, action, risk, False, "RUN_MISMATCH")
    if auth.lease_id != resource.lease_id:
        return _decision(auth, resource, action, risk, False, "LEASE_MISMATCH")
    if auth.lease_epoch <= 0 or resource.lease_epoch <= 0:
        return _decision(auth, resource, action, risk, False, "LEASE_EPOCH_INVALID")
    if auth.lease_epoch != resource.lease_epoch:
        return _decision(auth, resource, action, risk, False, "LEASE_EPOCH_MISMATCH")
    if (
        auth.lease_expires_at.tzinfo is None
        or auth.lease_expires_at.utcoffset() is None
        or risk.evaluated_at.tzinfo is None
        or risk.evaluated_at.utcoffset() is None
        or auth.lease_expires_at <= risk.evaluated_at
    ):
        return _decision(auth, resource, action, risk, False, "LEASE_EXPIRED")
    if auth.assignment_id != resource.assignment_id:
        return _decision(auth, resource, action, risk, False, "ASSIGNMENT_MISMATCH")
    if not auth.assignment_digest.strip() or not resource.assignment_digest.strip():
        return _decision(auth, resource, action, risk, False, "ASSIGNMENT_DIGEST_MISSING")
    if not all(
        len(digest) == 64 and set(digest) <= set("0123456789abcdef")
        for digest in (auth.assignment_digest, resource.assignment_digest)
    ):
        return _decision(auth, resource, action, risk, False, "ASSIGNMENT_DIGEST_INVALID")
    if auth.assignment_digest != resource.assignment_digest:
        return _decision(auth, resource, action, risk, False, "ASSIGNMENT_DIGEST_MISMATCH")
    if not all(
        watermark.strip()
        for watermark in (
            auth.policy_watermark,
            auth.relationship_watermark,
            auth.revocation_watermark,
            risk.policy_watermark,
            risk.relationship_watermark,
            risk.revocation_watermark,
        )
    ):
        return _decision(auth, resource, action, risk, False, "WATERMARK_MISSING")
    if auth.policy_watermark != risk.policy_watermark:
        return _decision(auth, resource, action, risk, False, "POLICY_WATERMARK_STALE")
    if auth.relationship_watermark != risk.relationship_watermark:
        return _decision(auth, resource, action, risk, False, "RELATIONSHIP_WATERMARK_STALE")
    if auth.revocation_watermark != risk.revocation_watermark:
        return _decision(auth, resource, action, risk, False, "REVOCATION_WATERMARK_STALE")
    if risk.level != "R1":
        return _decision(auth, resource, action, risk, False, "RISK_REQUIRES_PROVIDER")
    return _decision(auth, resource, action, risk, True, "ALLOWED")


__all__ = [
    "AuthorizationDecision",
    "EmployeeAuthContext",
    "ResourceRef",
    "RiskContext",
    "authorize_employee_action",
]
