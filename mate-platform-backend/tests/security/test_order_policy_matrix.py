"""Disposable-environment authorization matrix for the MVP order action."""

from __future__ import annotations

import sys
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Literal
from uuid import UUID

import pytest

PACKAGE_SOURCE = Path(__file__).resolve().parents[2] / "packages" / "mate-platform" / "src"
if str(PACKAGE_SOURCE) not in sys.path:
    sys.path.insert(0, str(PACKAGE_SOURCE))

from mate_platform.authz.employee import (
    EmployeeAuthContext,
    ResourceRef,
    RiskContext,
    authorize_employee_action,
)


TENANT = UUID("00000000-0000-0000-0000-000000000501")
HUMAN = UUID("00000000-0000-0000-0000-000000000502")
EMPLOYEE = UUID("00000000-0000-0000-0000-000000000503")
RUN = UUID("00000000-0000-0000-0000-000000000504")
LEASE = UUID("00000000-0000-0000-0000-000000000505")
ASSIGNMENT = UUID("00000000-0000-0000-0000-000000000506")
ORDER = UUID("00000000-0000-0000-0000-000000000507")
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
        lease_epoch=3,
        lease_expires_at=NOW + timedelta(minutes=5),
        assignment_id=ASSIGNMENT,
        assignment_digest="a" * 64,
        policy_watermark="policy-1",
        relationship_watermark="relationship-1",
        revocation_watermark="revocation-1",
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
        lease_epoch=3,
        assignment_id=ASSIGNMENT,
        assignment_digest="a" * 64,
        required_scope="order:write",
    )


def _risk(level: Literal["R1", "R2", "R3", "R4"] = "R1") -> RiskContext:
    return RiskContext(
        level=level,
        policy_watermark="policy-1",
        relationship_watermark="relationship-1",
        revocation_watermark="revocation-1",
        evaluated_at=NOW,
    )


def test_order_policy_matrix_allows_current_r1_dual_subject() -> None:
    decision = authorize_employee_action(
        auth=_auth(), resource=_resource(), action="follow_up_payment", risk=_risk()
    )

    assert decision.allowed is True
    assert decision.reason == "ALLOWED"


@pytest.mark.parametrize(
    ("auth", "resource", "risk", "reason"),
    [
        (replace(_auth(), tenant_id=UUID("00000000-0000-0000-0000-000000000508")), _resource(), _risk(), "TENANT_MISMATCH"),
        (_auth(), replace(_resource(), assignment_digest="b" * 64), _risk(), "ASSIGNMENT_DIGEST_MISMATCH"),
        (_auth(), _resource(), _risk("R2"), "RISK_REQUIRES_PROVIDER"),
    ],
)
def test_order_policy_matrix_fails_closed(
    auth: EmployeeAuthContext,
    resource: ResourceRef,
    risk: RiskContext,
    reason: str,
) -> None:
    decision = authorize_employee_action(
        auth=auth, resource=resource, action="follow_up_payment", risk=risk
    )

    assert decision.allowed is False
    assert decision.reason == reason


def test_order_policy_matrix_rejects_expired_lease() -> None:
    decision = authorize_employee_action(
        auth=replace(_auth(), lease_expires_at=NOW),
        resource=_resource(),
        action="follow_up_payment",
        risk=_risk(),
    )

    assert decision.allowed is False
    assert decision.reason == "LEASE_EXPIRED"
