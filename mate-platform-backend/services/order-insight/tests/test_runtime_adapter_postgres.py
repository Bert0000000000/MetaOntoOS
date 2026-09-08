"""Prepare-only contract checks for the order Runtime adapter.

These focused tests use a RuntimeService subclass fake only for call-sequence
and returned-graph checks; they do not substitute for a live database.  The
adapter never creates an action, approval, ledger row, or Receipt.
"""

from __future__ import annotations

import hmac
import json
import sys
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from uuid import UUID

import pytest

BACKEND_ROOT = Path(__file__).resolve().parents[3]
SERVICE_SOURCE = BACKEND_ROOT / "services" / "order-insight" / "src"
KERNEL_SOURCE = BACKEND_ROOT / "packages" / "mate-kernel" / "src"
ORCHESTRATOR_SOURCE = BACKEND_ROOT / "packages" / "mate-tech-orchestrator" / "src"
for package_source in (SERVICE_SOURCE, KERNEL_SOURCE, ORCHESTRATOR_SOURCE):
    if str(package_source) not in sys.path:
        sys.path.insert(0, str(package_source))

from mate_kernel.artifact.contracts import canonical_content_digest
from mate_kernel.runtime.contracts import (
    BusinessSession,
    EmployeeRun,
    HostSession,
    LeaseToken,
    StaleLease,
)
from mate_order_insight.runtime_adapter import OrderRuntimeAdapter, OrderWorkContext
from mate_tech_orchestrator.repositories.sql_models import WorkItemRecord
from mate_tech_orchestrator.repositories.sql_store import (
    RuntimeAuthenticationAssertion,
    RuntimeAuthenticationAssertionValidator,
    RuntimeRepositoryAuthorityError,
    ValidatedRuntimeAuthenticationContext,
    VerifiedRuntimePrincipal,
)
from mate_tech_orchestrator.runtime.repository import RuntimeResourceNotFound
from mate_tech_orchestrator.runtime.service import RuntimeService

TENANT = UUID("00000000-0000-0000-0000-000000000101")
HUMAN = UUID("00000000-0000-0000-0000-000000000102")
EMPLOYEE = UUID("00000000-0000-0000-0000-000000000103")
SESSION = UUID("00000000-0000-0000-0000-000000000104")
WORK_ITEM = UUID("00000000-0000-0000-0000-000000000105")
RUN = UUID("00000000-0000-0000-0000-000000000106")
HOST_SESSION = UUID("00000000-0000-0000-0000-000000000107")
LEASE = UUID("00000000-0000-0000-0000-000000000108")
INSTANCE = UUID("00000000-0000-0000-0000-000000000109")
VERSION = UUID("00000000-0000-0000-0000-000000000110")
ASSIGNMENT = UUID("00000000-0000-0000-0000-000000000111")
CONNECTOR = UUID("00000000-0000-0000-0000-000000000112")
CORRELATION = UUID("00000000-0000-0000-0000-000000000113")
NOW = datetime(2026, 9, 7, tzinfo=UTC)


def _digest(value: str) -> str:
    return value * 64


def _principal() -> VerifiedRuntimePrincipal:
    key = b"order-runtime-test-principal-key"[:32]
    message = json.dumps(
        {
            "audience": "runtime",
            "authorization_digest": _digest("a"),
            "correlation_id": str(CORRELATION),
            "employee_id": str(EMPLOYEE),
            "human_id": str(HUMAN),
            "issuer": "test-issuer",
            "policy_watermark": "7",
            "relationship_watermark": "8",
            "revocation_watermark": "9",
            "tenant_id": str(TENANT),
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    assertion = RuntimeAuthenticationAssertion(
        issuer="test-issuer",
        audience="runtime",
        tenant_id=TENANT,
        human_id=HUMAN,
        employee_id=EMPLOYEE,
        correlation_id=CORRELATION,
        authorization_digest=_digest("a"),
        policy_watermark="7",
        relationship_watermark="8",
        revocation_watermark="9",
        signature=hmac.digest(key, message, "sha256"),
    )
    validated = RuntimeAuthenticationAssertionValidator(
        trusted_issuer="test-issuer",
        trusted_audience="runtime",
        verification_key=key,
    ).validate(assertion)
    return VerifiedRuntimePrincipal._issue(
        ValidatedRuntimeAuthenticationContext._issue(assertion)
        if not isinstance(validated, ValidatedRuntimeAuthenticationContext)
        else validated
    )


@dataclass
class _RuntimeService(RuntimeService):
    fail_lease_assertion: bool = False
    calls: list[str] = field(default_factory=list)
    received: dict[str, dict[str, object]] = field(default_factory=dict)
    current_lease: LeaseToken | None = None

    def _record(self, name: str, values: dict[str, object]) -> None:
        self.calls.append(name)
        self.received[name] = values

    def create_business_session(self, **values: object) -> object:
        self._record("create_business_session", values)
        return BusinessSession(
            id=SESSION,
            tenant_id=str(TENANT),
            created_by_human_id=str(HUMAN),
            state="OPEN",
            state_version=0,
            created_at=NOW,
        )

    def create_work_item(self, **values: object) -> object:
        self._record("create_work_item", values)
        return WorkItemRecord(
            id=WORK_ITEM,
            tenant_id=TENANT,
            business_session_id=SESSION,
            state="OPEN",
            state_version=0,
            assigned_employee_instance_id=INSTANCE,
            scopes=frozenset({"orders.read"}),
            budget=Decimal(1),
            deadline=NOW + timedelta(hours=1),
        )

    def create_run(self, **values: object) -> object:
        self._record("create_run", values)
        return EmployeeRun(
            id=RUN,
            tenant_id=str(TENANT),
            business_session_id=SESSION,
            work_item_id=WORK_ITEM,
            human_id=str(HUMAN),
            employee_id=str(EMPLOYEE),
            employee_version_digest=_digest("b"),
            assignment_digest=_digest("c"),
            ontology_digest=_digest("d"),
            model_policy_digest=_digest("e"),
            knowledge_policy_digest=_digest("f"),
            memory_policy_digest=_digest("1"),
            capability_catalog_digest=_digest("2"),
            authorization_digest=_digest("a"),
            configuration_digest=_digest("3"),
            policy_watermark="7",
            relationship_watermark="8",
            revocation_watermark="9",
            state="PENDING",
            state_version=0,
            lease_epoch=0,
            scopes=frozenset({"orders.read"}),
            budget=Decimal(1),
            deadline=NOW + timedelta(hours=1),
        )

    def open_host_session(self, **values: object) -> object:
        self._record("open_host_session", values)
        return HostSession(
            id=HOST_SESSION,
            tenant_id=str(TENANT),
            business_session_id=SESSION,
            host="codex",
            host_version="2026.09",
            connector_instance_id=CONNECTOR,
            opened_at=NOW,
            expires_at=NOW + timedelta(minutes=30),
        )

    def acquire_lease(
        self, run_id: UUID, host_session_id: UUID, expected_epoch: int, ttl: timedelta
    ) -> LeaseToken:
        self.calls.append("acquire_lease")
        self.received["acquire_lease"] = {
            "run_id": run_id,
            "host_session_id": host_session_id,
            "expected_epoch": expected_epoch,
            "ttl": ttl,
        }
        self.current_lease = LeaseToken(
            lease_id=LEASE,
            run_id=RUN,
            host_session_id=HOST_SESSION,
            epoch=1,
            issued_at=NOW,
            expires_at=NOW + timedelta(minutes=15),
        )
        return self.current_lease

    def get_lease(self, run_id: UUID, principal: object | None = None) -> LeaseToken:
        self.calls.append("get_lease")
        if self.current_lease is None:
            raise RuntimeResourceNotFound("execution lease is not visible")
        return self.current_lease

    def assert_current_lease(self, token: LeaseToken) -> None:
        self.calls.append("assert_current_lease")
        if self.fail_lease_assertion:
            raise StaleLease("stale lease")


def _context(*, order_ref: str = "SAP:SO-42") -> OrderWorkContext:
    return OrderWorkContext(
        tenant_id=TENANT,
        order_ref=order_ref,
        principal=_principal(),
        user_context_projection_digest=_digest("4"),
        employee_instance_id=INSTANCE,
        employee_version_id=VERSION,
        employee_version_digest=_digest("b"),
        assignment_id=ASSIGNMENT,
        assignment_digest=_digest("c"),
        ontology_digest=_digest("d"),
        model_policy_digest=_digest("e"),
        knowledge_policy_digest=_digest("f"),
        memory_policy_digest=_digest("1"),
        capability_catalog_digest=_digest("2"),
        configuration_digest=_digest("3"),
        scopes=frozenset({"orders.read"}),
        budget=Decimal(1),
        deadline=NOW + timedelta(hours=1),
        host="codex",
        host_version="2026.09",
        connector_instance_id=CONNECTOR,
        host_ttl=timedelta(minutes=30),
        lease_ttl=timedelta(minutes=15),
    )


def test_prepare_creates_runtime_facts_and_validates_the_new_lease() -> None:
    runtime = _RuntimeService()
    context = _context()

    prepared = OrderRuntimeAdapter(runtime).prepare(context)

    assert prepared.business_session_id == SESSION
    assert prepared.work_item_id == WORK_ITEM
    assert prepared.run_id == RUN
    assert prepared.host_session_id == HOST_SESSION
    assert prepared.lease == LeaseToken(
        lease_id=LEASE,
        run_id=RUN,
        host_session_id=HOST_SESSION,
        epoch=1,
        issued_at=NOW,
        expires_at=NOW + timedelta(minutes=15),
    )
    assert runtime.calls == [
        "create_business_session",
        "create_work_item",
        "create_run",
        "open_host_session",
        "get_lease",
        "acquire_lease",
        "assert_current_lease",
    ]
    assert str(runtime.received["create_business_session"]["session_key"]).startswith(
        "order-prepare:"
    )
    assert runtime.received["create_run"]["principal"] is context.principal
    assert isinstance(runtime, RuntimeService)
    assert isinstance(context.principal, VerifiedRuntimePrincipal)
    assert "execute_confirmed_action" not in runtime.calls
    assert "approval" not in " ".join(runtime.calls)
    assert "receipt" not in " ".join(runtime.calls)


def test_prepare_rejects_blank_order_reference_before_runtime_calls() -> None:
    runtime = _RuntimeService()

    with pytest.raises(ValueError, match="order_ref must be non-empty"):
        OrderRuntimeAdapter(runtime).prepare(_context(order_ref="  "))

    assert runtime.calls == []


def test_prepare_replay_reuses_the_current_lease_without_advancing_epoch() -> None:
    runtime = _RuntimeService()
    adapter = OrderRuntimeAdapter(runtime)
    context = _context()

    first = adapter.prepare(context)
    replay = adapter.prepare(context)

    assert replay == first
    assert runtime.calls.count("acquire_lease") == 1
    assert runtime.calls.count("get_lease") == 2


def test_adapter_rejects_a_service_without_the_runtime_prepare_api() -> None:
    with pytest.raises(TypeError, match="RuntimeService preparation API"):
        OrderRuntimeAdapter(object())


def test_prepare_propagates_lease_failure_without_action_side_effects() -> None:
    runtime = _RuntimeService(fail_lease_assertion=True)

    with pytest.raises(StaleLease, match="stale lease"):
        OrderRuntimeAdapter(runtime).prepare(_context())

    assert runtime.calls[-1] == "assert_current_lease"
    assert "execute_confirmed_action" not in runtime.calls


def test_prepare_rejects_a_runtime_lease_from_a_different_run(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    runtime = _RuntimeService()

    def wrong_lease(*_: object) -> LeaseToken:
        return LeaseToken(
            lease_id=LEASE,
            run_id=UUID("00000000-0000-0000-0000-000000000114"),
            host_session_id=HOST_SESSION,
            epoch=1,
            issued_at=NOW,
            expires_at=NOW + timedelta(minutes=15),
        )

    monkeypatch.setattr(runtime, "acquire_lease", wrong_lease)

    with pytest.raises(RuntimeError, match="Lease graph does not match"):
        OrderRuntimeAdapter(runtime).prepare(_context())

    assert "assert_current_lease" not in runtime.calls


def test_prepare_idempotency_keys_bind_the_full_verified_principal_context() -> None:
    runtime = _RuntimeService()
    context = _context()

    OrderRuntimeAdapter(runtime).prepare(context)

    binding_digest = canonical_content_digest(
        "order-runtime-prepare",
        "1.0",
        {
            "tenant_id": str(TENANT),
            "human_id": str(HUMAN),
            "employee_id": str(EMPLOYEE),
            "correlation_id": str(CORRELATION),
            "authorization_digest": _digest("a"),
            "policy_watermark": "7",
            "relationship_watermark": "8",
            "revocation_watermark": "9",
            "user_context_projection_digest": _digest("4"),
            "order_ref": "SAP:SO-42",
        },
    )
    assert runtime.received["create_business_session"]["idempotency_key"] == (
        f"order-prepare:{binding_digest}:session"
    )


def test_runtime_service_keeps_its_bound_verified_principal_identity() -> None:
    bound_principal = _principal()
    service = object.__new__(RuntimeService)
    service._principal = bound_principal

    assert service._owned_values({"principal": bound_principal})["principal"] is bound_principal
    with pytest.raises(RuntimeRepositoryAuthorityError, match="bound verified principal"):
        service._owned_values({"principal": _principal()})
