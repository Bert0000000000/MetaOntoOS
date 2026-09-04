"""Conformance tests for the Runtime, employee, Artifact, and host V1 boundary."""

from __future__ import annotations

import inspect
import json
import os
import subprocess
import sys
import tomllib
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from itertools import product
from pathlib import Path
from uuid import uuid4

import pytest
from pydantic import ValidationError

PACKAGE_SOURCE = Path(__file__).resolve().parents[1] / "src"
BACKEND_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(PACKAGE_SOURCE))

import mate_kernel.runtime as runtime_api
from mate_kernel.artifact.contracts import (
    ActionPlan,
    ApprovalRecord,
    ArtifactEnvelope,
    DecisionRecord,
    ExecutionReceipt,
    ReportArtifact,
    canonical_content_digest,
    canonical_json_bytes,
)
from mate_kernel.control_plane.contracts import (
    BootstrapSubject,
    EffectiveContext,
)
from mate_kernel.control_plane.contracts import (
    BoundUserContextProjection as ControlPlaneUserContextProjection,
)
from mate_kernel.runtime.contracts import (
    ALL_EVENT_TYPES,
    LEGAL_RUN_STATE_EDGES,
    RUN_STATES,
    AssemblyReceipt,
    AuthorityContextMismatch,
    CapabilityAvailabilityProjection,
    CapabilityCatalog,
    CapabilityDescriptor,
    DelegationEscalation,
    DelegationRequest,
    DualSubject,
    EmployeeAssemblyPlan,
    EmployeeProjection,
    EmployeeRun,
    EphemeralEmployeeInstance,
    HostCapabilityContract,
    HostSession,
    HostSessionRequest,
    InvalidRunTransition,
    LeaseExpired,
    LeaseToken,
    RuntimeAuthority,
    RuntimeCommand,
    RuntimeEvent,
    StaleLease,
    StateVersionConflict,
    apply_runtime_command,
    assemble_employee,
    create_subrun,
    validate_run_state_transition,
)

DIGEST_A = "a" * 64
DIGEST_B = "b" * 64
DIGEST_C = "c" * 64
DIGEST_D = "d" * 64
DIGEST_E = "e" * 64
DIGEST_F = "f" * 64


def _principal(
    *, tenant_id: str = "tenant-a", employee_id: str = "employee-a"
) -> DualSubject:
    return DualSubject(
        tenant_id=tenant_id,
        human_id="human-a",
        employee_id=employee_id,
        authorization_digest=DIGEST_A,
        policy_watermark="policy-7",
        relationship_watermark="relationship-8",
        revocation_watermark="revocation-9",
    )


def _run(
    *,
    state: str = "RUNNING",
    state_version: int = 4,
    lease_epoch: int = 4,
    scopes: frozenset[str] = frozenset({"orders.read", "orders.write"}),
    budget: Decimal = Decimal(100),
    deadline: datetime | None = None,
    employee_id: str = "employee-a",
    delegation_chain: tuple[str, ...] = (),
    delegation_depth: int = 0,
    max_delegation_depth: int = 4,
) -> EmployeeRun:
    return EmployeeRun(
        id=uuid4(),
        tenant_id="tenant-a",
        business_session_id=uuid4(),
        work_item_id=uuid4(),
        human_id="human-a",
        employee_id=employee_id,
        employee_version_digest=DIGEST_A,
        assignment_digest=DIGEST_B,
        ontology_digest=DIGEST_C,
        model_policy_digest=DIGEST_D,
        knowledge_policy_digest=DIGEST_E,
        memory_policy_digest=DIGEST_F,
        capability_catalog_digest=DIGEST_A,
        authorization_digest=DIGEST_A,
        configuration_digest=DIGEST_B,
        policy_watermark="policy-7",
        relationship_watermark="relationship-8",
        revocation_watermark="revocation-9",
        state=state,
        state_version=state_version,
        lease_epoch=lease_epoch,
        scopes=scopes,
        budget=budget,
        deadline=deadline or datetime.now(UTC) + timedelta(hours=2),
        delegation_chain=delegation_chain,
        delegation_depth=delegation_depth,
        max_delegation_depth=max_delegation_depth,
    )


def _event_schema_accepts(schema_path: Path, instance: dict[str, object]) -> bool:
    environment = {**os.environ, "METAPLATFORM_EVENT_SCHEMA": str(schema_path)}
    validation = subprocess.run(
        [
            "pwsh",
            "-NoProfile",
            "-Command",
            "[Console]::In.ReadToEnd() | Test-Json -SchemaFile $env:METAPLATFORM_EVENT_SCHEMA",
        ],
        capture_output=True,
        check=False,
        env=environment,
        input=json.dumps(instance),
        text=True,
    )
    if validation.returncode == 0:
        return validation.stdout.strip() == "True"
    assert validation.returncode == 1, validation.stderr
    return False


def _schema_event_data(event_type: str) -> dict[str, object]:
    if event_type == "runtime.run.changed.v1":
        return {
            "run_id": str(uuid4()),
            "state": "WAITING",
            "state_version": 5,
            "employee_version_digest": DIGEST_A,
            "authorization_digest": DIGEST_B,
        }
    if event_type == "runtime.availability.changed.v1":
        return {
            "run_id": str(uuid4()),
            "status": "ACTIONS_PAUSED",
            "capability_id": "orders.follow-up",
            "projection_digest": DIGEST_C,
        }
    if event_type == "employee.release.changed.v1":
        return {
            "employee_id": "employee-a",
            "employee_version_digest": DIGEST_A,
            "release_state": "PUBLISHED",
        }
    if event_type == "employee.assembly.changed.v1":
        return {
            "run_id": str(uuid4()),
            "assembly_plan_id": str(uuid4()),
            "employee_instance_id": str(uuid4()),
            "receipt_digest": DIGEST_D,
            "assembly_state": "CREATED",
        }
    if event_type == "host.capability.changed.v1":
        return {
            "host": "codex",
            "host_version": "1.0.0",
            "connector_version": "1.0.0",
            "contract_digest": DIGEST_E,
            "support_state": "SUPPORTED",
        }
    raise AssertionError(f"missing schema fixture for {event_type}")


def test_runtime_authority_protocol_exposes_only_repository_backed_operations() -> None:
    """Removing a required persistence port, or adding host authority, must break this."""
    expected = {
        "transition_run": ("run_id", "expected_state_version", "command", "principal"),
        "acquire_lease": ("run_id", "host_session_id", "expected_epoch", "ttl"),
        "assert_current_lease": ("token",),
        "create_subrun": ("parent", "request", "principal"),
        "assemble_employee": ("plan", "run", "principal"),
    }
    for method_name, parameter_names in expected.items():
        parameters = tuple(
            inspect.signature(getattr(RuntimeAuthority, method_name)).parameters
        )
        assert parameters == ("self", *parameter_names)


def test_new_contract_packages_are_declared_and_emit_json_schema() -> None:
    """Source-path imports must not hide missing package or schema plumbing."""
    project = tomllib.loads(
        (BACKEND_ROOT / "pyproject.toml").read_text(encoding="utf-8")
    )
    declared_packages = set(project["tool"]["setuptools"]["packages"])
    assert {"mate_kernel.runtime", "mate_kernel.artifact"}.issubset(declared_packages)

    for contract in (
        RuntimeCommand,
        EmployeeRun,
        HostCapabilityContract,
        ArtifactEnvelope,
        ActionPlan,
    ):
        schema = contract.model_json_schema()
        assert schema["type"] == "object"
        assert schema["additionalProperties"] is False

    for public_name in (
        "BusinessSession",
        "RunCheckpoint",
        "WorkItem",
        "apply_runtime_command",
        "assemble_employee",
        "create_subrun",
    ):
        assert hasattr(runtime_api, public_name)


def test_digest_bound_contracts_pin_their_canonical_schema_versions() -> None:
    legacy_contracts = (
        ArtifactEnvelope,
        ReportArtifact,
        ActionPlan,
        ApprovalRecord,
        DecisionRecord,
        ExecutionReceipt,
        EmployeeProjection,
        CapabilityCatalog,
        CapabilityAvailabilityProjection,
    )
    for contract in legacy_contracts:
        assert (
            contract.model_json_schema()["properties"]["schema_version"]["const"]
            == "1.0"
        )
    assert (
        AssemblyReceipt.model_json_schema()["properties"]["schema_version"]["const"]
        == "1.1"
    )


def test_stale_lease_and_state_version_cannot_transition_run() -> None:
    """Dropping either CAS or lease fencing must make this test fail."""
    run = _run(state="RUNNING", state_version=4, lease_epoch=4)
    stale_lease = RuntimeCommand(kind="pause", idempotency_key="pause-1", lease_epoch=3)

    with pytest.raises(StaleLease):
        apply_runtime_command(run, 4, stale_lease, _principal())
    with pytest.raises(StateVersionConflict):
        apply_runtime_command(
            run,
            3,
            RuntimeCommand(kind="pause", idempotency_key="pause-2", lease_epoch=4),
            _principal(),
        )


def test_product_run_lifecycle_accepts_only_the_exact_declared_edges() -> None:
    """Every state pair must be decided by the product lifecycle, not host commands."""
    expected = frozenset(
        {
            ("PENDING", "RUNNING"),
            ("RUNNING", "WAITING"),
            ("WAITING", "RUNNING"),
            ("RUNNING", "SUCCEEDED"),
            ("RUNNING", "FAILED"),
            ("PENDING", "CANCELLED"),
            ("RUNNING", "CANCELLED"),
            ("WAITING", "CANCELLED"),
            ("FAILED", "PENDING"),
        }
    )
    assert expected == LEGAL_RUN_STATE_EDGES
    for source, target in product(RUN_STATES, repeat=2):
        if (source, target) in expected:
            assert validate_run_state_transition(source, target) == target
        else:
            with pytest.raises(InvalidRunTransition):
                validate_run_state_transition(source, target)


@pytest.mark.parametrize(
    ("source", "command_kind", "target"),
    [
        ("RUNNING", "pause", "WAITING"),
        ("WAITING", "resume", "RUNNING"),
        ("FAILED", "retry", "PENDING"),
        ("PENDING", "cancel", "CANCELLED"),
        ("RUNNING", "cancel", "CANCELLED"),
        ("WAITING", "cancel", "CANCELLED"),
    ],
)
def test_host_runtime_commands_follow_product_lifecycle(
    source: str, command_kind: str, target: str
) -> None:
    run = _run(state=source, state_version=4, lease_epoch=4)
    transitioned = apply_runtime_command(
        run,
        4,
        RuntimeCommand(
            kind=command_kind, idempotency_key=f"{command_kind}-1", lease_epoch=4
        ),
        _principal(),
    )
    assert transitioned.state == target
    assert transitioned.state_version == 5


def test_legal_run_transition_increments_version_without_rewriting_dependencies() -> (
    None
):
    """Changing immutable dependencies during a state command must be observable."""
    run = _run(state="RUNNING", state_version=4, lease_epoch=4)
    transitioned = apply_runtime_command(
        run,
        4,
        RuntimeCommand(kind="pause", idempotency_key="pause-1", lease_epoch=4),
        _principal(),
    )

    assert transitioned.state == "WAITING"
    assert transitioned.state_version == 5
    assert transitioned.employee_version_digest == run.employee_version_digest
    assert transitioned.authorization_digest == run.authorization_digest
    assert transitioned.configuration_digest == run.configuration_digest
    assert run.state == "RUNNING"
    with pytest.raises(InvalidRunTransition):
        apply_runtime_command(
            transitioned,
            5,
            RuntimeCommand(
                kind="retry", idempotency_key="retry-waiting", lease_epoch=4
            ),
            _principal(),
        )


@pytest.mark.parametrize("terminal_state", ["SUCCEEDED", "CANCELLED"])
def test_terminal_run_cannot_be_reopened(terminal_state: str) -> None:
    """A terminal state accepting resume or retry would create a second outcome."""
    run = _run(state=terminal_state)
    with pytest.raises(InvalidRunTransition):
        apply_runtime_command(
            run,
            run.state_version,
            RuntimeCommand(
                kind="resume", idempotency_key="reopen", lease_epoch=run.lease_epoch
            ),
            _principal(),
        )


def test_host_session_request_excludes_authority_but_runtime_fact_retains_ownership() -> (
    None
):
    """Untrusted host metadata and the tenant-owned Runtime fact are distinct."""
    forbidden_overrides = (
        {"tenant_id": "tenant-b"},
        {"human_id": "human-b"},
        {"employee_id": "employee-b"},
        {"authorization_scope": ["admin"]},
        {"policy_watermark": "host-policy"},
        {"state": "SUCCEEDED"},
    )
    for override in forbidden_overrides:
        with pytest.raises(ValidationError):
            RuntimeCommand(
                kind="pause",
                idempotency_key="authority-injection",
                lease_epoch=4,
                **override,
            )

    request = HostSessionRequest(
        business_session_id=uuid4(),
        host="codex",
        host_version="1.2.3",
        connector_instance_id=uuid4(),
    )
    for override in forbidden_overrides:
        with pytest.raises(ValidationError):
            HostSessionRequest(**(request.model_dump() | override))

    session = HostSession(
        id=uuid4(),
        tenant_id="tenant-a",
        business_session_id=request.business_session_id,
        host=request.host,
        host_version=request.host_version,
        connector_instance_id=request.connector_instance_id,
        opened_at=datetime.now(UTC),
        expires_at=datetime.now(UTC) + timedelta(minutes=15),
    )
    assert session.tenant_id == "tenant-a"
    assert session.business_session_id == request.business_session_id
    with pytest.raises(ValidationError):
        HostSession(
            id=uuid4(),
            tenant_id="tenant-a",
            business_session_id=request.business_session_id,
            host="codex",
            host_version="1.2.3",
            connector_instance_id=uuid4(),
            opened_at=datetime.now(UTC),
            expires_at=datetime.now(UTC) + timedelta(minutes=15),
            human_id="host-supplied-human",
        )


def test_lease_token_rejects_wrong_run_stale_epoch_and_expiry() -> None:
    """A late or cross-run lease token must never pass a side-effect fence."""
    now = datetime.now(UTC)
    token = LeaseToken(
        lease_id=uuid4(),
        run_id=uuid4(),
        host_session_id=uuid4(),
        epoch=5,
        issued_at=now,
        expires_at=now + timedelta(minutes=5),
    )

    token.assert_current(
        run_id=token.run_id, current_epoch=5, at=now + timedelta(minutes=1)
    )
    with pytest.raises(StaleLease):
        token.assert_current(run_id=uuid4(), current_epoch=5, at=now)
    with pytest.raises(StaleLease):
        token.assert_current(run_id=token.run_id, current_epoch=6, at=now)
    with pytest.raises(LeaseExpired):
        token.assert_current(run_id=token.run_id, current_epoch=5, at=token.expires_at)


def test_subrun_can_only_reduce_parent_authority_budget_and_deadline() -> None:
    """Any delegated scope, budget, or deadline escalation must fail closed."""
    parent = _run()
    valid = DelegationRequest(
        employee_id="employee-b",
        employee_version_digest=DIGEST_B,
        scopes=frozenset({"orders.read"}),
        budget=Decimal(40),
        deadline=parent.deadline - timedelta(minutes=1),
        idempotency_key="delegate-1",
    )
    subrun = create_subrun(parent, valid, _principal())
    assert subrun.parent_run_id == parent.id
    assert subrun.scopes == frozenset({"orders.read"})
    assert subrun.budget == Decimal(40)
    assert subrun.deadline < parent.deadline

    invalid_requests = (
        valid.model_dump() | {"scopes": {"orders.read", "admin"}},
        valid.model_dump() | {"budget": Decimal(101)},
        valid.model_dump() | {"deadline": parent.deadline + timedelta(microseconds=1)},
    )
    for request_data in invalid_requests:
        with pytest.raises(DelegationEscalation):
            create_subrun(parent, DelegationRequest(**request_data), _principal())


def test_subrun_rejects_cycles_depth_overflow_and_wrong_principal() -> None:
    """A2A delegation must not loop, exceed depth, or switch its authority context."""
    parent = _run(
        employee_id="employee-a",
        delegation_chain=("employee-root",),
        delegation_depth=1,
        max_delegation_depth=2,
    )
    common = {
        "employee_version_digest": DIGEST_B,
        "scopes": frozenset({"orders.read"}),
        "budget": Decimal(10),
        "deadline": parent.deadline,
        "idempotency_key": "delegate-2",
    }
    with pytest.raises(DelegationEscalation):
        create_subrun(
            parent,
            DelegationRequest(employee_id="employee-root", **common),
            _principal(),
        )

    at_limit = _run(delegation_depth=2, max_delegation_depth=2)
    with pytest.raises(DelegationEscalation):
        create_subrun(
            at_limit,
            DelegationRequest(employee_id="employee-b", **common),
            _principal(),
        )

    with pytest.raises(AuthorityContextMismatch):
        create_subrun(
            parent,
            DelegationRequest(employee_id="employee-b", **common),
            _principal(tenant_id="tenant-b"),
        )


@pytest.mark.parametrize("ended_state", ["FAILED", "SUCCEEDED", "CANCELLED"])
def test_subrun_rejects_parent_after_authority_has_ended(ended_state: str) -> None:
    parent = _run(state=ended_state)
    request = DelegationRequest(
        employee_id="employee-b",
        employee_version_digest=DIGEST_B,
        scopes=frozenset({"orders.read"}),
        budget=Decimal(10),
        deadline=parent.deadline,
        idempotency_key="ended-parent",
    )
    with pytest.raises(InvalidRunTransition):
        create_subrun(parent, request, _principal())


def test_subrun_rejects_parent_after_deadline() -> None:
    parent = _run(deadline=datetime.now(UTC) - timedelta(seconds=1))
    request = DelegationRequest(
        employee_id="employee-b",
        employee_version_digest=DIGEST_B,
        scopes=frozenset({"orders.read"}),
        budget=Decimal(10),
        deadline=parent.deadline,
        idempotency_key="expired-parent",
    )
    with pytest.raises(InvalidRunTransition):
        create_subrun(parent, request, _principal())


def test_ephemeral_employee_receipt_has_fixed_dependencies_and_bounded_expiry() -> None:
    """Assembly must preserve approved digests and cannot outlive its Run or plan."""
    run = _run(deadline=datetime.now(UTC) + timedelta(hours=2))
    plan = EmployeeAssemblyPlan(
        id=uuid4(),
        tenant_id=run.tenant_id,
        state="APPROVED",
        employee_id="employee-ephemeral",
        employee_version_digest=DIGEST_B,
        capability_catalog_digest=DIGEST_C,
        knowledge_snapshot_digest=DIGEST_D,
        model_policy_digest=DIGEST_E,
        memory_policy_digest=DIGEST_F,
        authorization_digest=DIGEST_A,
        approval_digest=DIGEST_B,
        scopes=frozenset({"orders.read"}),
        budget=Decimal(20),
        expires_at=run.deadline - timedelta(minutes=15),
    )
    instance, receipt = assemble_employee(plan, run, _principal())

    assert receipt.schema_version == "1.1"
    assert receipt.receipt_kind == "ASSEMBLED"
    assert receipt.digest == canonical_content_digest(
        AssemblyReceipt.digest_object_type,
        receipt.schema_version,
        receipt.digest_payload(),
    )
    assert receipt.employee_version_digest == plan.employee_version_digest
    assert receipt.capability_catalog_digest == plan.capability_catalog_digest
    assert receipt.knowledge_snapshot_digest == plan.knowledge_snapshot_digest
    assert receipt.authorization_digest == plan.authorization_digest
    assert instance.expires_at <= plan.expires_at <= run.deadline
    assert instance.scopes == plan.scopes
    assert not hasattr(instance, "credential")
    with pytest.raises(TypeError):
        receipt.model_copy(update={"authorization_digest": DIGEST_F})
    with pytest.raises(ValidationError):
        EphemeralEmployeeInstance.model_validate(
            instance.model_dump() | {"expires_at": instance.created_at}
        )


def test_terminal_assembly_receipt_binds_result_after_authority_expiry() -> None:
    expires_at = datetime.now(UTC) - timedelta(minutes=1)
    created_at = datetime.now(UTC)
    receipt_id = uuid4()
    payload = {
        "kind": "ASSEMBLY_RECEIPT",
        "receipt_kind": "CLEANED",
        "id": str(receipt_id),
        "tenant_id": "tenant-a",
        "run_id": str(uuid4()),
        "assembly_plan_id": str(uuid4()),
        "employee_instance_id": str(uuid4()),
        "employee_version_digest": DIGEST_A,
        "capability_catalog_digest": DIGEST_B,
        "knowledge_snapshot_digest": DIGEST_C,
        "model_policy_digest": DIGEST_D,
        "memory_policy_digest": DIGEST_E,
        "authorization_digest": DIGEST_F,
        "approval_digest": DIGEST_A,
        "created_at": created_at,
        "expires_at": expires_at,
    }
    receipt = AssemblyReceipt(
        schema_version="1.1",
        receipt_kind="CLEANED",
        id=receipt_id,
        tenant_id="tenant-a",
        run_id=payload["run_id"],
        assembly_plan_id=payload["assembly_plan_id"],
        employee_instance_id=payload["employee_instance_id"],
        employee_version_digest=DIGEST_A,
        capability_catalog_digest=DIGEST_B,
        knowledge_snapshot_digest=DIGEST_C,
        model_policy_digest=DIGEST_D,
        memory_policy_digest=DIGEST_E,
        authorization_digest=DIGEST_F,
        approval_digest=DIGEST_A,
        created_at=created_at,
        expires_at=expires_at,
        digest=canonical_content_digest(
            AssemblyReceipt.digest_object_type, "1.1", payload
        ),
    )

    assert receipt.digest_payload()["receipt_kind"] == "CLEANED"
    with pytest.raises(
        ValidationError, match="digest does not match canonical content"
    ):
        AssemblyReceipt.model_validate(
            receipt.model_dump() | {"receipt_kind": "REVOKED"}
        )
    with pytest.raises(ValidationError, match="unexpired authority"):
        AssemblyReceipt.model_validate(
            receipt.model_dump()
            | {
                "receipt_kind": "ASSEMBLED",
                "digest": canonical_content_digest(
                    AssemblyReceipt.digest_object_type,
                    "1.1",
                    payload | {"receipt_kind": "ASSEMBLED"},
                ),
            }
        )


def test_employee_assembly_rejects_unapproved_or_escalating_plan() -> None:
    """A model proposal must not become an executable employee or broaden Run scope."""
    run = _run()
    base = {
        "id": uuid4(),
        "tenant_id": run.tenant_id,
        "employee_id": "employee-ephemeral",
        "employee_version_digest": DIGEST_B,
        "capability_catalog_digest": DIGEST_C,
        "knowledge_snapshot_digest": DIGEST_D,
        "model_policy_digest": DIGEST_E,
        "memory_policy_digest": DIGEST_F,
        "authorization_digest": DIGEST_A,
        "approval_digest": DIGEST_B,
        "budget": Decimal(20),
        "expires_at": run.deadline,
    }
    with pytest.raises(DelegationEscalation):
        assemble_employee(
            EmployeeAssemblyPlan(
                state="DRAFT", scopes=frozenset({"orders.read"}), **base
            ),
            run,
            _principal(),
        )
    with pytest.raises(DelegationEscalation):
        assemble_employee(
            EmployeeAssemblyPlan(
                state="APPROVED", scopes=frozenset({"orders.read", "admin"}), **base
            ),
            run,
            _principal(),
        )

    expired_run = _run(deadline=datetime.now(UTC) - timedelta(seconds=1))
    with pytest.raises(InvalidRunTransition):
        assemble_employee(
            EmployeeAssemblyPlan(
                state="APPROVED",
                scopes=frozenset({"orders.read"}),
                **(base | {"expires_at": datetime.now(UTC) + timedelta(minutes=5)}),
            ),
            expired_run,
            _principal(),
        )


def test_host_contract_accepts_only_canonical_persisted_ids_and_freezes_capabilities() -> (
    None
):
    """Accepting the DSH display alias would split persisted host evidence."""
    contract = HostCapabilityContract(
        host="deepseek-harness",
        host_version="0.1.1-rc.2",
        connector_version="1.0.0",
        transport="streamable-http",
        capabilities={"mcp": "SUPPORTED", "mcp-apps": "NOT_IN_RUNTIME"},
    )
    assert contract.host == "deepseek-harness"
    with pytest.raises(TypeError):
        contract.capabilities["mcp"] = "NOT_SUPPORTED"
    with pytest.raises(ValidationError):
        HostCapabilityContract(
            host="dsh",
            host_version="0.1.1-rc.2",
            connector_version="1.0.0",
            transport="streamable-http",
            capabilities={"mcp": "SUPPORTED"},
        )

    schema = HostCapabilityContract.model_json_schema()["properties"]["capabilities"]
    assert schema["type"] == "object"
    assert schema["minProperties"] == 1
    assert set(schema["additionalProperties"]["enum"]) == {
        "SUPPORTED",
        "NOT_SUPPORTED",
        "NOT_IN_RUNTIME",
    }


def test_hosts_receive_only_digest_bound_employee_and_capability_projections() -> None:
    """Adding an endpoint, secret, role, or mutable capability to host projection must fail."""
    expires_at = datetime.now(UTC) + timedelta(minutes=15)
    catalog = CapabilityCatalog.issue(
        tenant_id="tenant-a",
        catalog_id="catalog-orders",
        employee_version_digest=DIGEST_A,
        capabilities=(
            CapabilityDescriptor(
                capability_id="orders.read",
                display_name="Read orders",
                description="Read authorized order facts",
                invocation_kind="MCP",
                input_schema_digest=DIGEST_B,
                output_schema_digest=DIGEST_C,
            ),
        ),
        source_watermark="catalog-4",
        audience="codex",
        expires_at=expires_at,
    )
    projection = EmployeeProjection.issue(
        tenant_id="tenant-a",
        employee_id="employee-a",
        employee_version_digest=DIGEST_A,
        package_digest=DIGEST_B,
        policy_digest=DIGEST_C,
        knowledge_scope_digest=DIGEST_D,
        allowed_catalog_ids=(catalog.catalog_id,),
        audience="codex",
        expires_at=expires_at,
    )

    assert catalog.digest == canonical_content_digest(
        "capability-catalog", "1.0", catalog.digest_payload()
    )
    assert projection.digest == canonical_content_digest(
        "employee-projection", "1.0", projection.digest_payload()
    )
    serialized = json.dumps(
        {
            "catalog": catalog.model_dump(mode="json"),
            "employee": projection.model_dump(mode="json"),
        }
    )
    assert "secret" not in serialized.lower()
    assert "endpoint" not in serialized.lower()
    with pytest.raises(ValidationError):
        CapabilityDescriptor(
            capability_id="orders.read",
            display_name="Read orders",
            description="Read authorized order facts",
            invocation_kind="MCP",
            input_schema_digest=DIGEST_B,
            output_schema_digest=DIGEST_C,
            bearer_token="not-allowed",
        )


def test_host_runtime_projection_accepts_control_plane_user_context_unchanged() -> None:
    """Duplicating the provider contract would reject its display name/preferences."""
    expires_at = datetime.now(UTC) + timedelta(minutes=15)
    user_context = ControlPlaneUserContextProjection.issue(
        subject=BootstrapSubject(
            tenant_id="tenant-a",
            human_id="human-a",
            host_instance_id="host-a",
            audience="codex",
            policy_watermark="policy-7",
        ),
        effective=EffectiveContext(
            display_name="Ada",
            preference={"format": "markdown"},
        ),
        expires_at=expires_at,
        relationship_watermark="relationships-2",
        config_watermark="config-4",
        revocation_watermark="revocations-3",
    )
    capability_catalog = CapabilityCatalog.issue(
        tenant_id="tenant-a",
        catalog_id="catalog-orders",
        employee_version_digest=DIGEST_A,
        capabilities=(
            CapabilityDescriptor(
                capability_id="orders.read",
                display_name="Read orders",
                description="Read authorized order facts",
                invocation_kind="MCP",
                input_schema_digest=DIGEST_B,
                output_schema_digest=DIGEST_C,
            ),
        ),
        source_watermark="catalog-4",
        audience="codex",
        expires_at=expires_at,
    )
    employee_projection = EmployeeProjection.issue(
        tenant_id="tenant-a",
        employee_id="employee-a",
        employee_version_digest=DIGEST_A,
        package_digest=DIGEST_B,
        policy_digest=DIGEST_C,
        knowledge_scope_digest=DIGEST_D,
        allowed_catalog_ids=(capability_catalog.catalog_id,),
        audience="codex",
        expires_at=expires_at,
    )
    availability = CapabilityAvailabilityProjection.issue(
        status="AVAILABLE",
        capability_id="orders.read",
        message="Available",
        next_step="Continue",
        source_watermark="availability-8",
    )

    projection_type = getattr(runtime_api, "HostRuntimeProjection", None)
    assert projection_type is not None
    assert (
        projection_type.model_fields["user_context"].annotation
        is ControlPlaneUserContextProjection
    )
    projection = projection_type(
        user_context=user_context,
        employee_projection=employee_projection,
        capability_catalog=capability_catalog,
        availability=(availability,),
    )

    assert projection.user_context is user_context
    assert projection.user_context.display_name == "Ada"
    assert projection.user_context.preferences == {"format": "markdown"}
    assert projection.model_dump(mode="json")[
        "user_context"
    ] == user_context.model_dump(mode="json")


def test_availability_projection_has_bounded_states_and_digest() -> None:
    """A host must not invent an availability state or alter recovery guidance."""
    projection = CapabilityAvailabilityProjection.issue(
        status="ACTIONS_PAUSED",
        capability_id="orders.follow-up",
        message="操作已暂停；报告仍可查看",
        next_step="等待授权恢复后继续执行",
        recovery_notification_ref="notification:123",
        source_watermark="availability-8",
    )
    assert projection.digest == canonical_content_digest(
        "capability-availability-projection", "1.0", projection.payload()
    )
    with pytest.raises(ValidationError):
        CapabilityAvailabilityProjection.issue(
            status="DEGRADED",
            capability_id="orders.follow-up",
            message="degraded",
            next_step="wait",
            recovery_notification_ref=None,
            source_watermark="availability-8",
        )


def test_canonical_content_digest_matches_jcs_rules_and_domain_separates_types() -> (
    None
):
    """Key order, Unicode, ECMAScript numbers, null policy, or type confusion must fail."""
    value = {
        "string": '€$\u000f\nA\'B"\\"/',
        "numbers": [333333333.3333333, 1e30, 4.5, 0.002, 1e-27],
        "literals": [None, True, False],
        "omitted": None,
    }
    assert canonical_json_bytes(value).decode("utf-8") == (
        '{"literals":[null,true,false],'
        '"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],'
        '"string":"€$\\u000f\\nA\'B\\"\\\\\\"/"}'
    )
    assert canonical_content_digest(
        "artifact", "1.0", {"a": 1, "b": None}
    ) == canonical_content_digest("artifact", "1.0", {"a": 1})
    assert canonical_content_digest(
        "artifact", "1.0", {"a": [None]}
    ) != canonical_content_digest("artifact", "1.0", {"a": []})
    assert canonical_content_digest(
        "artifact", "1.0", {"a": 1}
    ) != canonical_content_digest("approval-record", "1.0", {"a": 1})


def test_artifact_core_facts_are_distinct_immutable_digest_bound_objects() -> None:
    """A report, decision, approval, plan, and effect receipt must never be interchangeable."""
    now = datetime.now(UTC)
    tenant_id = "tenant-a"
    run_id = uuid4()
    envelope = ArtifactEnvelope.issue(
        tenant_id=tenant_id,
        artifact_id=uuid4(),
        run_id=run_id,
        business_session_id=uuid4(),
        work_item_id=uuid4(),
        employee_version_digest=DIGEST_A,
        ontology_digest=DIGEST_B,
        payload={"total": Decimal("125.50"), "note": None},
        evidence_digests=(DIGEST_C,),
        created_at=now,
    )
    report = ReportArtifact.issue(
        tenant_id=tenant_id,
        report_id=uuid4(),
        envelope_digest=envelope.digest,
        findings=({"code": "OVERDUE", "severity": "HIGH"},),
        evidence_digests=(DIGEST_C,),
        created_at=now,
    )
    plan = ActionPlan.issue(
        tenant_id=tenant_id,
        action_plan_id=uuid4(),
        run_id=run_id,
        action_version_digest=DIGEST_D,
        parameters={"order_id": "order-1"},
        evidence_digest=DIGEST_C,
        data_snapshot_digest=DIGEST_E,
        expires_at=now + timedelta(minutes=30),
        created_at=now,
    )
    approval = ApprovalRecord.issue(
        tenant_id=tenant_id,
        approval_id=uuid4(),
        action_plan_digest=plan.digest,
        parameter_digest=plan.parameter_digest,
        evidence_digest=DIGEST_C,
        data_snapshot_digest=DIGEST_E,
        policy_version_digest=DIGEST_F,
        approved_by="human-approver",
        allowed_uses=1,
        expires_at=now + timedelta(minutes=20),
        created_at=now,
    )
    decision = DecisionRecord.issue(
        tenant_id=tenant_id,
        decision_id=uuid4(),
        artifact_digest=report.digest,
        decision="ACCEPTED",
        decided_by="human-reviewer",
        evidence_digests=(DIGEST_C,),
        created_at=now,
    )
    receipt = ExecutionReceipt.issue(
        tenant_id=tenant_id,
        receipt_id=uuid4(),
        action_plan_digest=plan.digest,
        approval_digest=approval.digest,
        idempotency_key="execute-order-1",
        status="SUCCEEDED",
        effect_reference="crm:follow-up:1",
        occurred_at=now,
    )

    facts = (envelope, report, plan, approval, decision, receipt)
    assert len({fact.digest for fact in facts}) == len(facts)
    assert tuple(fact.kind for fact in facts) == (
        "ARTIFACT",
        "REPORT",
        "ACTION_PLAN",
        "APPROVAL",
        "DECISION",
        "EXECUTION_RECEIPT",
    )
    with pytest.raises(TypeError):
        envelope.payload["total"] = 0
    with pytest.raises(TypeError):
        approval.model_copy(update={"allowed_uses": 2})
    with pytest.raises(ValidationError):
        ArtifactEnvelope.model_validate(envelope.model_dump() | {"representations": []})


@pytest.mark.parametrize("event_type", ALL_EVENT_TYPES)
def test_runtime_event_catalog_accepts_only_tenant_bound_digest_checked_events(
    event_type: str,
) -> None:
    """Breaking the event catalog, tenant binding, or payload digest must fail."""
    data = {"aggregate_version": 3, "change": "updated"}
    event = RuntimeEvent[dict[str, object]](
        id=uuid4(),
        type=event_type,
        specversion="1.0",
        source="urn:metaplatform:runtime",
        subject="tenant-a:run:run-1",
        tenant_id="tenant-a",
        correlationid=uuid4(),
        causationid=uuid4(),
        schema_version="1.0",
        data_digest=canonical_content_digest(event_type, "1.0", data),
        data=data,
    )
    assert event.data_digest == canonical_content_digest(event_type, "1.0", data)

    with pytest.raises(ValidationError):
        RuntimeEvent[dict[str, object]](
            **(event.model_dump() | {"subject": "tenant-b:run:run-1"})
        )
    with pytest.raises(ValidationError):
        RuntimeEvent[dict[str, object]](
            **(event.model_dump() | {"data_digest": DIGEST_F})
        )


def test_published_event_schemas_match_the_exact_catalog_and_reject_unknown_types() -> (
    None
):
    """A missing or widened CloudEvent schema would let an unversioned event escape."""
    expected = {
        "runtime.v1.schema.json": {
            "runtime.run.changed.v1",
            "runtime.availability.changed.v1",
        },
        "employee.v1.schema.json": {
            "employee.release.changed.v1",
            "employee.assembly.changed.v1",
        },
        "host.v1.schema.json": {"host.capability.changed.v1"},
    }
    for filename, event_types in expected.items():
        schema_path = BACKEND_ROOT / "contracts" / "events" / filename
        schema = json.loads(schema_path.read_text(encoding="utf-8"))
        assert schema["$schema"] == "https://json-schema.org/draft/2020-12/schema"
        assert {
            entry["properties"]["type"]["const"] for entry in schema["oneOf"]
        } == event_types
        if filename == "runtime.v1.schema.json":
            assert set(
                schema["$defs"]["RunChangedData"]["properties"]["state"]["enum"]
            ) == set(RUN_STATES)

        for event_type in event_types:
            data = _schema_event_data(event_type)
            valid = {
                "id": str(uuid4()),
                "type": event_type,
                "specversion": "1.0",
                "source": "urn:metaplatform:runtime",
                "subject": "tenant-a:run:run-1",
                "tenant_id": "tenant-a",
                "correlationid": str(uuid4()),
                "causationid": str(uuid4()),
                "schema_version": "1.0",
                "data_digest": canonical_content_digest(event_type, "1.0", data),
                "data": data,
            }
            assert _event_schema_accepts(schema_path, valid)
            assert not _event_schema_accepts(
                schema_path, valid | {"type": "runtime.unknown.v1"}
            )
