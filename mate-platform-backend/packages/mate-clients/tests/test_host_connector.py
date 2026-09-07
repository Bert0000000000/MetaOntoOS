"""TDD tests for the source-only host connector boundary."""

from __future__ import annotations

import sys
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from pydantic import ValidationError

CLIENT_SOURCE = Path(__file__).parents[1] / "src"
KERNEL_SOURCE = Path(__file__).parents[2] / "mate-kernel" / "src"
sys.path.insert(0, str(CLIENT_SOURCE))
sys.path.insert(0, str(KERNEL_SOURCE))

from mate_clients.host_connector import (
    HostBootstrapRequestV1,
    HostConnectorBoundaryViolation,
    HostResumeRequestV1,
    validate_host_connector_request,
)
from mate_kernel.artifact.contracts import canonical_content_digest
from mate_kernel.employee.package import (
    HOST_CAPABILITY_MATRIX,
    HostCapabilityEvidenceV1,
)
from mate_kernel.runtime.contracts import (
    BusinessSession,
    EmployeeProjection,
    EmployeeRun,
    HostSession,
    LeaseToken,
    WorkItem,
)

DIGEST_A = "a" * 64
DIGEST_B = "b" * 64
DIGEST_C = "c" * 64
NOW = datetime(2026, 9, 7, 12, 0, tzinfo=UTC)


def _evidence(*, host: str = "codex", statuses: str = "verified") -> HostCapabilityEvidenceV1:
    capabilities = {name: statuses for name in HOST_CAPABILITY_MATRIX}
    payload = {
        "host": host,
        "host_version": "codex-1.2.3",
        "connector_version": "connector-1.0.0",
        "captured_at": NOW,
        "configuration_digest": DIGEST_C,
        "capabilities": capabilities,
        "known_limitations": (
            [] if statuses == "verified" else ["live host capability was not exercised"]
        ),
    }
    return HostCapabilityEvidenceV1(
        schema_version="1.0",
        **payload,
        digest=canonical_content_digest(
            HostCapabilityEvidenceV1.digest_object_type,
            "1.0",
            payload,
        ),
    )


def _facts() -> dict[str, object]:
    business_session = BusinessSession(
        id=uuid4(),
        tenant_id="tenant-a",
        created_by_human_id="human-a",
        state="OPEN",
        state_version=1,
        created_at=NOW,
    )
    work_item = WorkItem(
        id=uuid4(),
        tenant_id="tenant-a",
        business_session_id=business_session.id,
        state="IN_PROGRESS",
        state_version=2,
        assigned_employee_id="employee-a",
    )
    run = EmployeeRun(
        id=uuid4(),
        tenant_id="tenant-a",
        business_session_id=business_session.id,
        work_item_id=work_item.id,
        human_id="human-a",
        employee_id="employee-a",
        employee_version_digest=DIGEST_A,
        assignment_digest=DIGEST_B,
        ontology_digest=DIGEST_C,
        model_policy_digest=DIGEST_A,
        knowledge_policy_digest=DIGEST_B,
        memory_policy_digest=DIGEST_C,
        capability_catalog_digest=DIGEST_A,
        authorization_digest=DIGEST_B,
        configuration_digest=DIGEST_C,
        policy_watermark="policy-1",
        relationship_watermark="relationship-1",
        revocation_watermark="revocation-1",
        state="RUNNING",
        state_version=3,
        lease_epoch=4,
        scopes=frozenset({"orders.read"}),
        budget=10,
        deadline=NOW + timedelta(hours=1),
    )
    host_session = HostSession(
        id=uuid4(),
        tenant_id="tenant-a",
        business_session_id=business_session.id,
        host="codex",
        host_version="codex-1.2.3",
        connector_instance_id=uuid4(),
        opened_at=NOW - timedelta(minutes=5),
        expires_at=NOW + timedelta(minutes=30),
    )
    lease = LeaseToken(
        lease_id=uuid4(),
        run_id=run.id,
        host_session_id=host_session.id,
        epoch=4,
        issued_at=NOW - timedelta(minutes=1),
        expires_at=NOW + timedelta(minutes=5),
    )
    projection = EmployeeProjection.issue(
        tenant_id="tenant-a",
        employee_id="employee-a",
        employee_version_digest=DIGEST_A,
        package_digest=DIGEST_B,
        policy_digest=DIGEST_C,
        knowledge_scope_digest=DIGEST_A,
        allowed_catalog_ids=("orders",),
        audience="codex",
        expires_at=NOW + timedelta(minutes=10),
    )
    return {
        "business_session": business_session,
        "work_item": work_item,
        "run": run,
        "host_session": host_session,
        "lease": lease,
        "projection": projection,
        "evidence": _evidence(),
    }


def _request(facts: dict[str, object], *, resume: bool = False, **overrides: object):
    business_session = facts["business_session"]
    work_item = facts["work_item"]
    run = facts["run"]
    host_session = facts["host_session"]
    lease = facts["lease"]
    evidence = facts["evidence"]
    request_type = HostResumeRequestV1 if resume else HostBootstrapRequestV1
    values = {
        "host": host_session.host,
        "tenant_id": run.tenant_id,
        "employee_package_digest": facts["projection"].package_digest,
        "host_capability_evidence_digest": evidence.digest,
        "business_session_id": business_session.id,
        "work_item_id": work_item.id,
        "run_id": run.id,
        "host_session_id": host_session.id,
        "lease_id": lease.lease_id,
        "lease_epoch": lease.epoch,
        "requested_at": NOW,
    }
    return request_type(**(values | overrides))


def _validate(request, facts: dict[str, object]):
    return validate_host_connector_request(
        request,
        business_session=facts["business_session"],
        work_item=facts["work_item"],
        run=facts["run"],
        host_session=facts["host_session"],
        lease=facts["lease"],
        employee_projection=facts["projection"],
        evidence=facts["evidence"],
        at=NOW,
    )


def test_bootstrap_and_resume_bind_existing_runtime_facts() -> None:
    facts = _facts()

    bootstrap = _validate(_request(facts), facts)
    resume = _validate(_request(facts, resume=True), facts)

    assert bootstrap.host == "codex"
    assert resume.run_id == facts["run"].id
    assert resume.lease_epoch == facts["run"].lease_epoch


@pytest.mark.parametrize("status", ["unsupported", "not_exercised"])
def test_connector_rejects_non_verified_host_capability_evidence(status: str) -> None:
    facts = _facts()
    facts["evidence"] = _evidence(statuses=status)
    request = _request(facts)

    with pytest.raises(HostConnectorBoundaryViolation, match="HOST_CAPABILITY_NOT_VERIFIED"):
        _validate(request, facts)


def test_connector_rejects_expired_lease() -> None:
    facts = _facts()
    lease = facts["lease"]
    facts["lease"] = LeaseToken(**(lease.model_dump() | {"expires_at": NOW}))

    with pytest.raises(HostConnectorBoundaryViolation, match="LEASE_EXPIRED"):
        _validate(_request(facts), facts)


def test_connector_rejects_stale_lease_epoch() -> None:
    facts = _facts()
    with pytest.raises(HostConnectorBoundaryViolation, match="STALE_LEASE"):
        _validate(_request(facts, lease_epoch=3), facts)


def test_connector_rejects_package_and_evidence_digest_mismatch() -> None:
    facts = _facts()
    with pytest.raises(HostConnectorBoundaryViolation, match="PACKAGE_DIGEST_MISMATCH"):
        _validate(_request(facts, employee_package_digest=DIGEST_A), facts)

    with pytest.raises(HostConnectorBoundaryViolation, match="EVIDENCE_DIGEST_MISMATCH"):
        _validate(_request(facts, host_capability_evidence_digest=DIGEST_A), facts)


def test_connector_rejects_undeclared_cross_host_switch() -> None:
    facts = _facts()
    with pytest.raises(HostConnectorBoundaryViolation, match="HOST_MISMATCH"):
        _validate(_request(facts, host="hermes"), facts)


def test_connector_rejects_cross_tenant_or_runtime_identity_mismatch() -> None:
    facts = _facts()
    with pytest.raises(HostConnectorBoundaryViolation, match="RUNTIME_FACT_MISMATCH"):
        _validate(_request(facts, work_item_id=uuid4()), facts)


def test_connector_requires_exact_lease_id_and_host_version_binding() -> None:
    facts = _facts()
    with pytest.raises(HostConnectorBoundaryViolation, match="RUNTIME_FACT_MISMATCH"):
        _validate(_request(facts, lease_id=uuid4()), facts)

    host_session = facts["host_session"]
    facts["host_session"] = HostSession(
        **(host_session.model_dump() | {"host_version": "codex-9.9.9"})
    )
    with pytest.raises(HostConnectorBoundaryViolation, match="HOST_VERSION_MISMATCH"):
        _validate(_request(facts), facts)


def test_connector_request_rejects_authority_injection_and_naive_time() -> None:
    facts = _facts()
    with pytest.raises(ValidationError):
        _request(facts, human_id="host-supplied-human")
    with pytest.raises(ValidationError):
        _request(facts, requested_at=datetime.fromisoformat("2026-09-07T12:00:00"))
