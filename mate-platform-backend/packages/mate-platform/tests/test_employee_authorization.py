"""Source-only dual-subject authorization contract tests."""

from __future__ import annotations

import sys
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal
from uuid import UUID

import pytest

PACKAGE_SOURCE = Path(__file__).resolve().parents[1] / "src"
if str(PACKAGE_SOURCE) not in sys.path:
    sys.path.insert(0, str(PACKAGE_SOURCE))

from mate_platform.authz.employee import (
    AuthorizationDecision,
    EmployeeAuthContext,
    ResourceRef,
    RiskContext,
    authorize_employee_action,
)

TENANT = UUID("00000000-0000-0000-0000-000000000401")
OTHER_TENANT = UUID("00000000-0000-0000-0000-000000000402")
HUMAN = UUID("00000000-0000-0000-0000-000000000403")
EMPLOYEE = UUID("00000000-0000-0000-0000-000000000404")
RUN = UUID("00000000-0000-0000-0000-000000000405")
LEASE = UUID("00000000-0000-0000-0000-000000000406")
ASSIGNMENT = UUID("00000000-0000-0000-0000-000000000407")
ORDER = UUID("00000000-0000-0000-0000-000000000408")
NOW = datetime(2026, 9, 7, 12, tzinfo=UTC)


def _auth() -> EmployeeAuthContext:
    return EmployeeAuthContext(
        tenant_id=TENANT,
        human_id=HUMAN,
        employee_id=EMPLOYEE,
        human_scopes=frozenset({"order:read", "order:write"}),
        employee_scopes=frozenset({"order:read", "order:write"}),
        run_id=RUN,
        lease_id=LEASE,
        lease_epoch=5,
        lease_expires_at=NOW + timedelta(minutes=5),
        assignment_id=ASSIGNMENT,
        assignment_digest="a" * 64,
        policy_watermark="policy-7",
        relationship_watermark="relationship-8",
        revocation_watermark="revocation-9",
    )


def _resource() -> ResourceRef:
    return ResourceRef(
        tenant_id=TENANT,
        human_id=HUMAN,
        employee_id=EMPLOYEE,
        resource_type="order",
        resource_id=ORDER,
        run_id=RUN,
        lease_id=LEASE,
        lease_epoch=5,
        assignment_id=ASSIGNMENT,
        assignment_digest="a" * 64,
        required_scope="order:write",
    )


def _risk(level: Literal["R1", "R2", "R3", "R4"] = "R1") -> RiskContext:
    return RiskContext(
        level=level,
        policy_watermark="policy-7",
        relationship_watermark="relationship-8",
        revocation_watermark="revocation-9",
        evaluated_at=NOW,
    )


def test_r1_allows_only_the_full_current_dual_subject_intersection() -> None:
    decision = authorize_employee_action(
        auth=_auth(),
        resource=_resource(),
        action="follow_up_payment",
        risk=_risk(),
    )

    assert decision == AuthorizationDecision(
        decision_id=decision.decision_id,
        allowed=True,
        reason="ALLOWED",
        assignment_digest="a" * 64,
        policy_watermark="policy-7",
        relationship_watermark="relationship-8",
        revocation_watermark="revocation-9",
    )
    assert decision.decision_id == authorize_employee_action(
        auth=_auth(),
        resource=_resource(),
        action="follow_up_payment",
        risk=_risk(),
    ).decision_id


@pytest.mark.parametrize(
    ("auth", "resource", "risk", "reason"),
    [
        (
            replace(_auth(), human_scopes=frozenset({"order:read"})),
            _resource(),
            _risk(),
            "HUMAN_SCOPE_MISSING",
        ),
        (
            replace(_auth(), employee_scopes=frozenset({"order:read"})),
            _resource(),
            _risk(),
            "EMPLOYEE_SCOPE_MISSING",
        ),
        (
            _auth(),
            replace(_resource(), tenant_id=OTHER_TENANT),
            _risk(),
            "TENANT_MISMATCH",
        ),
        (
            _auth(),
            replace(_resource(), human_id=UUID("00000000-0000-0000-0000-000000000409")),
            _risk(),
            "HUMAN_MISMATCH",
        ),
        (
            _auth(),
            replace(_resource(), employee_id=UUID("00000000-0000-0000-0000-000000000410")),
            _risk(),
            "EMPLOYEE_MISMATCH",
        ),
        (
            replace(_auth(), run_id=UUID("00000000-0000-0000-0000-000000000411")),
            _resource(),
            _risk(),
            "RUN_MISMATCH",
        ),
        (
            replace(_auth(), lease_id=UUID("00000000-0000-0000-0000-000000000412")),
            _resource(),
            _risk(),
            "LEASE_MISMATCH",
        ),
        (
            replace(_auth(), assignment_id=UUID("00000000-0000-0000-0000-000000000413")),
            _resource(),
            _risk(),
            "ASSIGNMENT_MISMATCH",
        ),
        (
            replace(_auth(), policy_watermark=""),
            _resource(),
            _risk(),
            "WATERMARK_MISSING",
        ),
        (
            replace(_auth(), relationship_watermark=""),
            _resource(),
            _risk(),
            "WATERMARK_MISSING",
        ),
        (
            replace(_auth(), revocation_watermark=""),
            _resource(),
            _risk(),
            "WATERMARK_MISSING",
        ),
        (
            _auth(),
            _resource(),
            replace(_risk(), policy_watermark="policy-8"),
            "POLICY_WATERMARK_STALE",
        ),
        (
            _auth(),
            _resource(),
            replace(_risk(), relationship_watermark="relationship-9"),
            "RELATIONSHIP_WATERMARK_STALE",
        ),
        (
            _auth(),
            _resource(),
            replace(_risk(), revocation_watermark="revocation-10"),
            "REVOCATION_WATERMARK_STALE",
        ),
        (_auth(), _resource(), _risk("R2"), "RISK_REQUIRES_PROVIDER"),
        (_auth(), _resource(), _risk("R3"), "RISK_REQUIRES_PROVIDER"),
        (_auth(), _resource(), _risk("R4"), "RISK_REQUIRES_PROVIDER"),
    ],
)
def test_authorization_fails_closed_for_non_intersecting_or_unattested_facts(
    auth: EmployeeAuthContext,
    resource: ResourceRef,
    risk: RiskContext,
    reason: str,
) -> None:
    decision = authorize_employee_action(
        auth=auth,
        resource=resource,
        action="follow_up_payment",
        risk=risk,
    )

    assert decision.allowed is False
    assert decision.reason == reason
    assert decision.policy_watermark == risk.policy_watermark
    assert decision.relationship_watermark == risk.relationship_watermark
    assert decision.revocation_watermark == risk.revocation_watermark
    assert decision.assignment_digest == auth.assignment_digest


@pytest.mark.parametrize(
    ("auth", "resource", "risk", "reason"),
    [
        (
            replace(_auth(), lease_epoch=0),
            _resource(),
            _risk(),
            "LEASE_EPOCH_INVALID",
        ),
        (
            _auth(),
            replace(_resource(), lease_epoch=0),
            _risk(),
            "LEASE_EPOCH_INVALID",
        ),
        (
            replace(_auth(), assignment_digest=""),
            _resource(),
            _risk(),
            "ASSIGNMENT_DIGEST_MISSING",
        ),
        (
            _auth(),
            replace(_resource(), assignment_digest=" "),
            _risk(),
            "ASSIGNMENT_DIGEST_MISSING",
        ),
        (
            replace(_auth(), assignment_digest="A" * 64),
            _resource(),
            _risk(),
            "ASSIGNMENT_DIGEST_INVALID",
        ),
        (
            _auth(),
            replace(_resource(), assignment_digest="f" * 63),
            _risk(),
            "ASSIGNMENT_DIGEST_INVALID",
        ),
        (
            _auth(),
            replace(_resource(), resource_type="customer"),
            _risk(),
            "RESOURCE_TYPE_UNSUPPORTED",
        ),
        (
            replace(_auth(), policy_watermark=" "),
            _resource(),
            _risk(),
            "WATERMARK_MISSING",
        ),
        (
            _auth(),
            _resource(),
            replace(_risk(), relationship_watermark=""),
            "WATERMARK_MISSING",
        ),
        (
            _auth(),
            _resource(),
            replace(_risk(), revocation_watermark="  "),
            "WATERMARK_MISSING",
        ),
        (
            _auth(),
            replace(_resource(), lease_epoch=6),
            _risk(),
            "LEASE_EPOCH_MISMATCH",
        ),
        (
            replace(_auth(), lease_expires_at=NOW),
            _resource(),
            _risk(),
            "LEASE_EXPIRED",
        ),
        (
            _auth(),
            replace(_resource(), assignment_digest="b" * 64),
            _risk(),
            "ASSIGNMENT_DIGEST_MISMATCH",
        ),
    ],
)
def test_authorization_rejects_blank_watermarks_and_stale_runtime_facts(
    auth: EmployeeAuthContext,
    resource: ResourceRef,
    risk: RiskContext,
    reason: str,
) -> None:
    decision = authorize_employee_action(
        auth=auth,
        resource=resource,
        action="follow_up_payment",
        risk=risk,
    )

    assert decision.allowed is False
    assert decision.reason == reason


@pytest.mark.parametrize(
    ("action", "resource", "reason"),
    [
        ("", _resource(), "ACTION_NOT_SUPPORTED"),
        ("unregistered_action", _resource(), "ACTION_NOT_SUPPORTED"),
        (
            "inspect_order",
            _resource(),
            "ACTION_SCOPE_MISMATCH",
        ),
    ],
)
def test_action_scope_comes_from_the_server_owned_action_mapping(
    action: str,
    resource: ResourceRef,
    reason: str,
) -> None:
    decision = authorize_employee_action(
        auth=_auth(), resource=resource, action=action, risk=_risk()
    )

    assert decision.allowed is False
    assert decision.reason == reason
