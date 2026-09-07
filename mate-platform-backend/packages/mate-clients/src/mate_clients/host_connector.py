"""Source-only, fail-closed boundary for Runtime host bootstrap and resume.

This module validates an already-authorized request against immutable Runtime
facts.  It deliberately has no network, host SDK, registry, database, token
exchange, or success-receipt behavior.  Provider adapters may consume the
validated request only after their own live compatibility and deployment Gates
have passed.
"""

from __future__ import annotations

import hmac
from datetime import UTC, datetime
from typing import Literal
from uuid import UUID

from mate_kernel.artifact.contracts import Digest, ImmutableContract, NonEmptyString
from mate_kernel.employee.package import HostCapabilityEvidenceV1
from mate_kernel.runtime.contracts import (
    BusinessSession,
    EmployeeProjection,
    EmployeeRun,
    HostId,
    HostSession,
    LeaseExpired,
    LeaseToken,
    StaleLease,
    WorkItem,
)
from pydantic import PositiveInt, field_validator


class HostConnectorBoundaryViolation(ValueError):
    """A host request does not match the verified Runtime boundary."""

    def __init__(self, code: str, detail: str = "") -> None:
        self.code = code
        suffix = f": {detail}" if detail else ""
        super().__init__(f"{code}{suffix}")


class HostConnectorRequestV1(ImmutableContract):
    """Untrusted request envelope carrying no authority of its own."""

    kind: Literal["bootstrap", "resume"]
    host: HostId
    tenant_id: NonEmptyString
    employee_package_digest: Digest
    host_capability_evidence_digest: Digest
    business_session_id: UUID
    work_item_id: UUID
    run_id: UUID
    host_session_id: UUID
    lease_id: UUID
    lease_epoch: PositiveInt
    requested_at: datetime

    @field_validator("requested_at")
    @classmethod
    def _normalize_requested_at(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="requested_at")


class HostBootstrapRequestV1(HostConnectorRequestV1):
    """Request to attach a declared host to an existing Runtime session."""

    kind: Literal["bootstrap"] = "bootstrap"


class HostResumeRequestV1(HostConnectorRequestV1):
    """Request to resume a Runtime Run through its current host Lease."""

    kind: Literal["resume"] = "resume"


def _same(left: object, right: object) -> bool:
    return hmac.compare_digest(str(left), str(right))


def _utc_datetime(value: datetime, *, field_name: str) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError(f"{field_name} must include a timezone")
    return value.astimezone(UTC)


def _reject(code: str, detail: str = "") -> None:
    raise HostConnectorBoundaryViolation(code, detail)


def _validate_common_facts(
    request: HostConnectorRequestV1,
    *,
    business_session: BusinessSession,
    work_item: WorkItem,
    run: EmployeeRun,
    host_session: HostSession,
    lease: LeaseToken,
    employee_projection: EmployeeProjection,
    evidence: HostCapabilityEvidenceV1,
    at: datetime,
) -> datetime:
    checked_at = _utc_datetime(at, field_name="at")

    if request.requested_at > checked_at:
        _reject("REQUEST_TIME_INVALID", "request cannot be from the future")

    if request.host != host_session.host or request.host != evidence.host:
        _reject("HOST_MISMATCH", "request host is not the declared Runtime host")
    if evidence.host_version != host_session.host_version:
        _reject("HOST_VERSION_MISMATCH")
    if employee_projection.audience != request.host:
        _reject("HOST_MISMATCH", "projection audience is not the request host")

    if request.host_capability_evidence_digest != evidence.digest:
        _reject("EVIDENCE_DIGEST_MISMATCH")
    if any(status != "verified" for status in evidence.capabilities.values()):
        _reject("HOST_CAPABILITY_NOT_VERIFIED")

    tenant_facts = (
        business_session.tenant_id,
        work_item.tenant_id,
        run.tenant_id,
        host_session.tenant_id,
        employee_projection.tenant_id,
    )
    if not all(_same(request.tenant_id, tenant) for tenant in tenant_facts):
        _reject("TENANT_MISMATCH")

    if not _same(request.business_session_id, business_session.id):
        _reject("RUNTIME_FACT_MISMATCH", "BusinessSession does not match request")
    if not _same(request.business_session_id, work_item.business_session_id):
        _reject("RUNTIME_FACT_MISMATCH", "WorkItem is outside the BusinessSession")
    if not _same(request.business_session_id, run.business_session_id):
        _reject("RUNTIME_FACT_MISMATCH", "Run is outside the BusinessSession")
    if not _same(request.work_item_id, work_item.id) or not _same(
        request.work_item_id, run.work_item_id
    ):
        _reject("RUNTIME_FACT_MISMATCH", "WorkItem does not match the Run")
    if not _same(request.run_id, run.id) or not _same(lease.run_id, run.id):
        _reject("RUNTIME_FACT_MISMATCH", "Lease does not belong to the Run")
    if not _same(request.lease_id, lease.lease_id):
        _reject("RUNTIME_FACT_MISMATCH", "Lease does not match the request")
    if not _same(request.host_session_id, host_session.id) or not _same(
        lease.host_session_id, host_session.id
    ):
        _reject("RUNTIME_FACT_MISMATCH", "Lease does not belong to the HostSession")
    if not _same(request.business_session_id, host_session.business_session_id):
        _reject("RUNTIME_FACT_MISMATCH", "HostSession is outside the BusinessSession")

    if work_item.assigned_employee_id != run.employee_id:
        _reject("RUNTIME_FACT_MISMATCH", "WorkItem assignment does not match the Run")
    if employee_projection.employee_id != run.employee_id:
        _reject("RUNTIME_FACT_MISMATCH", "projection employee does not match the Run")
    if employee_projection.employee_version_digest != run.employee_version_digest:
        _reject("RUNTIME_FACT_MISMATCH", "projection version does not match the Run")
    if request.employee_package_digest != employee_projection.package_digest:
        _reject("PACKAGE_DIGEST_MISMATCH")

    if request.lease_epoch != run.lease_epoch or request.lease_epoch != lease.epoch:
        _reject("STALE_LEASE", "request lease epoch is not current")
    try:
        lease.assert_current(run_id=run.id, current_epoch=run.lease_epoch, at=checked_at)
    except StaleLease as exc:
        raise HostConnectorBoundaryViolation("STALE_LEASE") from exc
    except LeaseExpired as exc:
        raise HostConnectorBoundaryViolation("LEASE_EXPIRED") from exc

    if checked_at >= host_session.expires_at:
        _reject("HOST_SESSION_EXPIRED")
    if checked_at >= employee_projection.expires_at:
        _reject("PROJECTION_EXPIRED")
    if checked_at >= run.deadline:
        _reject("RUN_EXPIRED")
    if business_session.state != "OPEN":
        _reject("BUSINESS_SESSION_INACTIVE")
    if work_item.state in {"CANCELLED", "CLOSED", "ARCHIVED"}:
        _reject("WORK_ITEM_INACTIVE")
    if run.state not in {"PENDING", "RUNNING", "WAITING"}:
        _reject("RUN_INACTIVE")
    return checked_at


def validate_host_connector_request(
    request: HostConnectorRequestV1,
    *,
    business_session: BusinessSession,
    work_item: WorkItem,
    run: EmployeeRun,
    host_session: HostSession,
    lease: LeaseToken,
    employee_projection: EmployeeProjection,
    evidence: HostCapabilityEvidenceV1,
    at: datetime,
) -> HostConnectorRequestV1:
    """Validate a bootstrap/resume envelope against current Runtime facts.

    The returned object is the same immutable request after all fences pass;
    this function performs no external action and does not issue a receipt or
    claim that a provider/host handoff occurred.
    """

    if not isinstance(request, (HostBootstrapRequestV1, HostResumeRequestV1)):
        _reject("REQUEST_SCHEMA_INVALID")
    _validate_common_facts(
        request,
        business_session=business_session,
        work_item=work_item,
        run=run,
        host_session=host_session,
        lease=lease,
        employee_projection=employee_projection,
        evidence=evidence,
        at=at,
    )
    return request


__all__ = [
    "HostBootstrapRequestV1",
    "HostConnectorBoundaryViolation",
    "HostConnectorRequestV1",
    "HostResumeRequestV1",
    "validate_host_connector_request",
]
