"""Immutable Runtime, digital-employee, delegation, and host V1 contracts.

The pure helpers in this module validate candidate state facts.  The
``RuntimeAuthority`` protocol is the only operational port; its implementation
belongs to the PostgreSQL Runtime ledger in the next plan task.  Nothing here
stores authoritative Runtime state.
"""

from __future__ import annotations

import hmac
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import (
    Generic,
    Literal,
    Protocol,
    Self,
    TypeAlias,
    TypeVar,
    cast,
    runtime_checkable,
)
from uuid import UUID, uuid4

from pydantic import (
    Field,
    NonNegativeInt,
    PositiveInt,
    field_validator,
    model_validator,
)

from mate_kernel.artifact.contracts import (
    Digest,
    DigestBoundContract,
    FrozenJsonDict,
    ImmutableContract,
    NonEmptyString,
    canonical_content_digest,
    freeze_json_object,
)
from mate_kernel.control_plane.contracts import (
    BoundUserContextProjection as ControlPlaneUserContextProjection,
)

# Preserve inline Pydantic JSON Schema; PEP 695 aliases introduce $defs/$ref.
HostId: TypeAlias = Literal["codex", "claude-code", "deepseek-harness", "hermes"]  # noqa: UP040 -- preserve existing inline schema
SupportState: TypeAlias = Literal["SUPPORTED", "NOT_SUPPORTED", "NOT_IN_RUNTIME"]  # noqa: UP040 -- preserve existing inline schema
RunState: TypeAlias = Literal[  # noqa: UP040 -- preserve existing inline schema
    "PENDING",
    "RUNNING",
    "WAITING",
    "FAILED",
    "SUCCEEDED",
    "CANCELLED",
]
RuntimeCommandKind: TypeAlias = Literal["pause", "resume", "cancel", "retry"]  # noqa: UP040 -- preserve existing inline schema
AvailabilityState: TypeAlias = Literal[  # noqa: UP040 -- preserve existing inline schema
    "AVAILABLE",
    "READ_ONLY",
    "WAITING_RECOVERY",
    "ACTIONS_PAUSED",
    "UNAVAILABLE",
]
RuntimeEventType: TypeAlias = Literal[  # noqa: UP040 -- preserve existing inline schema
    "runtime.run.changed.v1", "runtime.availability.changed.v1"
]
EmployeeEventType: TypeAlias = Literal[  # noqa: UP040 -- preserve existing inline schema
    "employee.release.changed.v1", "employee.assembly.changed.v1"
]
HostEventType: TypeAlias = Literal["host.capability.changed.v1"]  # noqa: UP040 -- preserve existing inline schema
EventType: TypeAlias = RuntimeEventType | EmployeeEventType | HostEventType  # noqa: UP040 -- preserve existing inline schema
WorkItemPriority: TypeAlias = Literal["LOW", "NORMAL", "HIGH", "URGENT"]  # noqa: UP040 -- preserve inline schema

RUNTIME_EVENT_TYPES: tuple[RuntimeEventType, ...] = (
    "runtime.run.changed.v1",
    "runtime.availability.changed.v1",
)
EMPLOYEE_EVENT_TYPES: tuple[EmployeeEventType, ...] = (
    "employee.release.changed.v1",
    "employee.assembly.changed.v1",
)
HOST_EVENT_TYPES: tuple[HostEventType, ...] = ("host.capability.changed.v1",)
ALL_EVENT_TYPES: tuple[EventType, ...] = (
    *RUNTIME_EVENT_TYPES,
    *EMPLOYEE_EVENT_TYPES,
    *HOST_EVENT_TYPES,
)
RUN_STATES: tuple[RunState, ...] = (
    "PENDING",
    "RUNNING",
    "WAITING",
    "FAILED",
    "SUCCEEDED",
    "CANCELLED",
)
TERMINAL_RUN_STATES: frozenset[RunState] = frozenset({"SUCCEEDED", "CANCELLED"})
LEGAL_RUN_STATE_EDGES: frozenset[tuple[RunState, RunState]] = frozenset(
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


def _utc_datetime(value: datetime, *, field_name: str) -> datetime:
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError(f"{field_name} must include a timezone")
    return value.astimezone(UTC)


class RuntimeContractError(ValueError):
    """Base for stable Runtime contract failures."""

    code = "RUNTIME_CONTRACT_ERROR"


class StaleLease(RuntimeContractError):
    code = "STALE_LEASE"


class LeaseExpired(RuntimeContractError):
    code = "LEASE_EXPIRED"


class StateVersionConflict(RuntimeContractError):
    code = "STATE_VERSION_CONFLICT"


class InvalidRunTransition(RuntimeContractError):
    code = "INVALID_RUN_TRANSITION"


class DelegationEscalation(RuntimeContractError):
    code = "DELEGATION_ESCALATION"


class AuthorityContextMismatch(RuntimeContractError):
    code = "AUTHORITY_CONTEXT_MISMATCH"


class DualSubject(ImmutableContract):
    """Server-verified human plus employee authorization context."""

    tenant_id: NonEmptyString
    human_id: NonEmptyString
    employee_id: NonEmptyString
    authorization_digest: Digest
    policy_watermark: NonEmptyString
    relationship_watermark: NonEmptyString
    revocation_watermark: NonEmptyString


class BusinessSession(ImmutableContract):
    id: UUID
    tenant_id: NonEmptyString
    created_by_human_id: NonEmptyString
    state: Literal["OPEN", "CLOSED", "ARCHIVED"]
    state_version: NonNegativeInt
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def _normalize_created_at(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="created_at")


class WorkItemDependency(ImmutableContract):
    """Tenant and BusinessSession-bound prerequisite fact visible on a WorkItem."""

    id: UUID
    tenant_id: NonEmptyString
    business_session_id: UUID
    work_item_id: UUID
    depends_on_work_item_id: UUID
    state: Literal[
        "OPEN",
        "IN_PROGRESS",
        "BLOCKED",
        "COMPLETED",
        "CANCELLED",
        "FAILED",
        "CLOSED",
        "ARCHIVED",
    ]
    satisfied: bool
    fact_digest: Digest


class WorkItem(ImmutableContract):
    id: UUID
    tenant_id: NonEmptyString
    business_session_id: UUID
    state: Literal["OPEN", "IN_PROGRESS", "BLOCKED", "CANCELLED", "CLOSED", "ARCHIVED"]
    state_version: NonNegativeInt
    assigned_employee_id: NonEmptyString | None = None
    deadline: datetime | None = None
    priority: WorkItemPriority = "NORMAL"
    dependencies: tuple[WorkItemDependency, ...] = ()

    @field_validator("deadline")
    @classmethod
    def _normalize_deadline(cls, value: datetime | None) -> datetime | None:
        return None if value is None else _utc_datetime(value, field_name="deadline")

    @model_validator(mode="after")
    def _validate_dependencies(self) -> Self:
        seen: set[UUID] = set()
        for dependency in self.dependencies:
            if dependency.business_session_id != self.business_session_id:
                raise ValueError("WorkItem dependency must belong to its BusinessSession")
            if dependency.work_item_id != self.id:
                raise ValueError("WorkItem dependency must belong to its WorkItem")
            if dependency.depends_on_work_item_id == self.id:
                raise ValueError("WorkItem cannot depend on itself")
            if dependency.depends_on_work_item_id in seen:
                raise ValueError("duplicate WorkItem dependency")
            seen.add(dependency.depends_on_work_item_id)
        ordered = tuple(
            sorted(self.dependencies, key=lambda dependency: str(dependency.depends_on_work_item_id))
        )
        if ordered != self.dependencies:
            object.__setattr__(self, "dependencies", ordered)
        return self


class RuntimeCommand(ImmutableContract):
    """A host-visible command carries no identity or authorization authority."""

    kind: RuntimeCommandKind
    idempotency_key: NonEmptyString
    lease_epoch: PositiveInt


class EmployeeRun(ImmutableContract):
    """A fixed-dependency Runtime ledger fact."""

    id: UUID
    tenant_id: NonEmptyString
    business_session_id: UUID
    work_item_id: UUID
    human_id: NonEmptyString
    employee_id: NonEmptyString
    employee_version_digest: Digest
    assignment_digest: Digest
    ontology_digest: Digest
    model_policy_digest: Digest
    knowledge_policy_digest: Digest
    memory_policy_digest: Digest
    capability_catalog_digest: Digest
    authorization_digest: Digest
    configuration_digest: Digest
    policy_watermark: NonEmptyString
    relationship_watermark: NonEmptyString
    revocation_watermark: NonEmptyString
    state: RunState
    state_version: NonNegativeInt
    lease_epoch: NonNegativeInt
    scopes: frozenset[NonEmptyString] = Field(min_length=1)
    budget: Decimal = Field(gt=0)
    deadline: datetime
    delegation_chain: tuple[NonEmptyString, ...] = ()
    delegation_depth: NonNegativeInt = 0
    max_delegation_depth: NonNegativeInt = 4
    root_run_id: UUID | None = None

    @field_validator("deadline")
    @classmethod
    def _normalize_deadline(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="deadline")

    @model_validator(mode="after")
    def _validate_delegation_depth(self) -> Self:
        if self.delegation_depth > self.max_delegation_depth:
            raise ValueError("delegation_depth cannot exceed max_delegation_depth")
        return self


_COMMAND_TARGETS: Mapping[RuntimeCommandKind, RunState] = {
    "pause": "WAITING",
    "resume": "RUNNING",
    "retry": "PENDING",
    "cancel": "CANCELLED",
}


def validate_run_state_transition(source: RunState, target: RunState) -> RunState:
    """Return the target only when the exact product lifecycle permits the edge."""

    if (source, target) not in LEGAL_RUN_STATE_EDGES:
        raise InvalidRunTransition(f"Run transition {source} -> {target} is not legal")
    return target


def _assert_principal_matches_run(run: EmployeeRun, principal: DualSubject) -> None:
    expected = (
        run.tenant_id,
        run.human_id,
        run.employee_id,
        run.authorization_digest,
        run.policy_watermark,
        run.relationship_watermark,
        run.revocation_watermark,
    )
    actual = (
        principal.tenant_id,
        principal.human_id,
        principal.employee_id,
        principal.authorization_digest,
        principal.policy_watermark,
        principal.relationship_watermark,
        principal.revocation_watermark,
    )
    if not all(
        hmac.compare_digest(str(left), str(right))
        for left, right in zip(expected, actual, strict=True)
    ):
        raise AuthorityContextMismatch(
            "dual-subject or authorization watermark does not match the Run"
        )


def apply_runtime_command(
    run: EmployeeRun,
    expected_state_version: int,
    command: RuntimeCommand,
    principal: DualSubject,
) -> EmployeeRun:
    """Validate one candidate CAS/lease-fenced state transition without storing it."""

    _assert_principal_matches_run(run, principal)
    if expected_state_version != run.state_version:
        raise StateVersionConflict("expected state version is stale")
    if command.lease_epoch != run.lease_epoch:
        raise StaleLease("command lease epoch is stale")
    next_state = validate_run_state_transition(
        run.state, _COMMAND_TARGETS[command.kind]
    )
    values = run.model_dump()
    values.update(state=next_state, state_version=run.state_version + 1)
    return EmployeeRun.model_validate(values)


class HostSessionRequest(ImmutableContract):
    """Untrusted host metadata; ownership and authorization are server-derived."""

    business_session_id: UUID
    host: HostId
    host_version: NonEmptyString
    connector_instance_id: UUID


class HostSession(ImmutableContract):
    """A tenant-owned Runtime association to one cross-host BusinessSession."""

    id: UUID
    tenant_id: NonEmptyString
    business_session_id: UUID
    host: HostId
    host_version: NonEmptyString
    connector_instance_id: UUID
    opened_at: datetime
    expires_at: datetime

    @field_validator("opened_at", "expires_at")
    @classmethod
    def _normalize_datetimes(cls, value: datetime, info: object) -> datetime:
        return _utc_datetime(value, field_name=getattr(info, "field_name", "datetime"))

    @model_validator(mode="after")
    def _validate_expiry(self) -> Self:
        if self.expires_at <= self.opened_at:
            raise ValueError("HostSession expires_at must be after opened_at")
        return self


class LeaseToken(ImmutableContract):
    """Opaque lease identity and fencing facts; it contains no bearer secret."""

    lease_id: UUID
    run_id: UUID
    host_session_id: UUID
    epoch: PositiveInt
    issued_at: datetime
    expires_at: datetime

    @field_validator("issued_at", "expires_at")
    @classmethod
    def _normalize_datetimes(cls, value: datetime, info: object) -> datetime:
        return _utc_datetime(value, field_name=getattr(info, "field_name", "datetime"))

    @model_validator(mode="after")
    def _validate_expiry(self) -> Self:
        if self.expires_at <= self.issued_at:
            raise ValueError("LeaseToken expires_at must be after issued_at")
        return self

    def assert_current(self, *, run_id: UUID, current_epoch: int, at: datetime) -> None:
        checked_at = _utc_datetime(at, field_name="at")
        if self.run_id != run_id or self.epoch != current_epoch:
            raise StaleLease("lease token does not match the current Run epoch")
        if checked_at >= self.expires_at:
            raise LeaseExpired("lease token has expired")


ExecutionLease = LeaseToken


class RunCheckpoint(ImmutableContract):
    id: UUID
    tenant_id: NonEmptyString
    run_id: UUID
    sequence: PositiveInt
    state_ref: NonEmptyString
    state_digest: Digest
    employee_version_digest: Digest
    authorization_digest: Digest
    created_at: datetime

    @field_validator("created_at")
    @classmethod
    def _normalize_created_at(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="created_at")


class DelegationRequest(ImmutableContract):
    employee_id: NonEmptyString
    employee_version_digest: Digest
    scopes: frozenset[NonEmptyString] = Field(min_length=1)
    budget: Decimal = Field(gt=0)
    deadline: datetime
    idempotency_key: NonEmptyString

    @field_validator("deadline")
    @classmethod
    def _normalize_deadline(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="deadline")


class SubRun(ImmutableContract):
    id: UUID
    tenant_id: NonEmptyString
    root_run_id: UUID
    parent_run_id: UUID
    employee_id: NonEmptyString
    employee_version_digest: Digest
    scopes: frozenset[NonEmptyString]
    budget: Decimal
    deadline: datetime
    delegation_chain: tuple[NonEmptyString, ...]
    delegation_depth: PositiveInt
    idempotency_key: NonEmptyString

    @field_validator("deadline")
    @classmethod
    def _normalize_deadline(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="deadline")


def create_subrun(
    parent: EmployeeRun, request: DelegationRequest, principal: DualSubject
) -> SubRun:
    """Validate a narrowed delegation and return its immutable candidate fact."""

    _assert_principal_matches_run(parent, principal)
    now = datetime.now(UTC)
    if parent.state in TERMINAL_RUN_STATES or parent.state == "FAILED":
        raise InvalidRunTransition("SubRun delegation requires an active parent Run")
    if parent.deadline <= now:
        raise InvalidRunTransition(
            "SubRun delegation requires a parent before its deadline"
        )
    if not request.scopes.issubset(parent.scopes):
        raise DelegationEscalation("SubRun scopes must be a subset of parent scopes")
    if request.budget > parent.budget:
        raise DelegationEscalation("SubRun budget cannot exceed the parent budget")
    if request.deadline > parent.deadline:
        raise DelegationEscalation("SubRun deadline cannot exceed the parent deadline")
    next_depth = parent.delegation_depth + 1
    if next_depth > parent.max_delegation_depth:
        raise DelegationEscalation("SubRun exceeds the parent delegation depth")
    ancestor_employees = {*parent.delegation_chain, parent.employee_id}
    if request.employee_id in ancestor_employees:
        raise DelegationEscalation("SubRun delegation cycle is prohibited")
    return SubRun(
        id=uuid4(),
        tenant_id=parent.tenant_id,
        root_run_id=parent.root_run_id or parent.id,
        parent_run_id=parent.id,
        employee_id=request.employee_id,
        employee_version_digest=request.employee_version_digest,
        scopes=request.scopes,
        budget=request.budget,
        deadline=request.deadline,
        delegation_chain=(*parent.delegation_chain, parent.employee_id),
        delegation_depth=next_depth,
        idempotency_key=request.idempotency_key,
    )


class EmployeeAssemblyPlan(ImmutableContract):
    id: UUID
    tenant_id: NonEmptyString
    state: Literal["DRAFT", "APPROVED", "REVOKED", "EXPIRED"]
    employee_id: NonEmptyString
    employee_version_digest: Digest
    capability_catalog_digest: Digest
    knowledge_snapshot_digest: Digest
    model_policy_digest: Digest
    memory_policy_digest: Digest
    authorization_digest: Digest
    approval_digest: Digest
    scopes: frozenset[NonEmptyString] = Field(min_length=1)
    budget: Decimal = Field(gt=0)
    expires_at: datetime

    @field_validator("expires_at")
    @classmethod
    def _normalize_expires_at(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="expires_at")


class EphemeralEmployeeInstance(ImmutableContract):
    id: UUID
    tenant_id: NonEmptyString
    run_id: UUID
    assembly_plan_id: UUID
    employee_id: NonEmptyString
    employee_version_digest: Digest
    capability_catalog_digest: Digest
    knowledge_snapshot_digest: Digest
    model_policy_digest: Digest
    memory_policy_digest: Digest
    authorization_digest: Digest
    scopes: frozenset[NonEmptyString]
    budget: Decimal
    state: Literal["ACTIVE"] = "ACTIVE"
    created_at: datetime
    expires_at: datetime

    @field_validator("created_at", "expires_at")
    @classmethod
    def _normalize_datetimes(cls, value: datetime, info: object) -> datetime:
        return _utc_datetime(value, field_name=getattr(info, "field_name", "datetime"))

    @model_validator(mode="after")
    def _validate_expiry(self) -> Self:
        if self.expires_at <= self.created_at:
            raise ValueError(
                "EphemeralEmployeeInstance expires_at must be after created_at"
            )
        return self


class AssemblyReceipt(DigestBoundContract[Literal["1.1"]]):
    digest_object_type = "employee-assembly-receipt"

    schema_version: Literal["1.1"] = "1.1"
    kind: Literal["ASSEMBLY_RECEIPT"] = "ASSEMBLY_RECEIPT"
    receipt_kind: Literal["ASSEMBLED", "CLEANED", "REVOKED", "EXPIRED"]
    id: UUID
    tenant_id: NonEmptyString
    run_id: UUID
    assembly_plan_id: UUID
    employee_instance_id: UUID
    employee_version_digest: Digest
    capability_catalog_digest: Digest
    knowledge_snapshot_digest: Digest
    model_policy_digest: Digest
    memory_policy_digest: Digest
    authorization_digest: Digest
    approval_digest: Digest
    created_at: datetime
    expires_at: datetime

    @field_validator("created_at", "expires_at")
    @classmethod
    def _normalize_datetimes(cls, value: datetime, info: object) -> datetime:
        return _utc_datetime(value, field_name=getattr(info, "field_name", "datetime"))

    @model_validator(mode="after")
    def _validate_expiry(self) -> Self:
        if self.receipt_kind == "ASSEMBLED" and self.expires_at <= self.created_at:
            raise ValueError("ASSEMBLED AssemblyReceipt requires unexpired authority")
        return self

    def digest_payload(self) -> dict[str, object]:
        return {
            "kind": self.kind,
            "receipt_kind": self.receipt_kind,
            "id": str(self.id),
            "tenant_id": self.tenant_id,
            "run_id": str(self.run_id),
            "assembly_plan_id": str(self.assembly_plan_id),
            "employee_instance_id": str(self.employee_instance_id),
            "employee_version_digest": self.employee_version_digest,
            "capability_catalog_digest": self.capability_catalog_digest,
            "knowledge_snapshot_digest": self.knowledge_snapshot_digest,
            "model_policy_digest": self.model_policy_digest,
            "memory_policy_digest": self.memory_policy_digest,
            "authorization_digest": self.authorization_digest,
            "approval_digest": self.approval_digest,
            "created_at": self.created_at,
            "expires_at": self.expires_at,
        }


def assemble_employee(
    plan: EmployeeAssemblyPlan,
    run: EmployeeRun,
    principal: DualSubject,
) -> tuple[EphemeralEmployeeInstance, AssemblyReceipt]:
    """Validate an approved minimum-intersection plan and issue candidate facts."""

    _assert_principal_matches_run(run, principal)
    now = datetime.now(UTC)
    if plan.state != "APPROVED":
        raise DelegationEscalation("only an approved EmployeeAssemblyPlan may execute")
    if plan.tenant_id != run.tenant_id:
        raise AuthorityContextMismatch("assembly plan tenant does not match the Run")
    if run.state in TERMINAL_RUN_STATES or run.state == "FAILED":
        raise InvalidRunTransition(
            "employee assembly requires a nonterminal active Run"
        )
    if run.deadline <= now:
        raise InvalidRunTransition(
            "employee assembly requires a Run before its deadline"
        )
    if not plan.scopes.issubset(run.scopes):
        raise DelegationEscalation(
            "ephemeral employee scopes must be a subset of Run scopes"
        )
    if plan.budget > run.budget:
        raise DelegationEscalation("ephemeral employee budget cannot exceed Run budget")
    if plan.expires_at <= now:
        raise DelegationEscalation("EmployeeAssemblyPlan has expired")
    if plan.authorization_digest != run.authorization_digest:
        raise AuthorityContextMismatch(
            "assembly authorization does not match the fixed Run authorization"
        )
    expires_at = min(plan.expires_at, run.deadline)
    instance = EphemeralEmployeeInstance(
        id=uuid4(),
        tenant_id=run.tenant_id,
        run_id=run.id,
        assembly_plan_id=plan.id,
        employee_id=plan.employee_id,
        employee_version_digest=plan.employee_version_digest,
        capability_catalog_digest=plan.capability_catalog_digest,
        knowledge_snapshot_digest=plan.knowledge_snapshot_digest,
        model_policy_digest=plan.model_policy_digest,
        memory_policy_digest=plan.memory_policy_digest,
        authorization_digest=plan.authorization_digest,
        scopes=plan.scopes,
        budget=plan.budget,
        created_at=now,
        expires_at=expires_at,
    )
    receipt_values: dict[str, object] = {
        "kind": "ASSEMBLY_RECEIPT",
        "receipt_kind": "ASSEMBLED",
        "id": str(uuid4()),
        "tenant_id": run.tenant_id,
        "run_id": str(run.id),
        "assembly_plan_id": str(plan.id),
        "employee_instance_id": str(instance.id),
        "employee_version_digest": plan.employee_version_digest,
        "capability_catalog_digest": plan.capability_catalog_digest,
        "knowledge_snapshot_digest": plan.knowledge_snapshot_digest,
        "model_policy_digest": plan.model_policy_digest,
        "memory_policy_digest": plan.memory_policy_digest,
        "authorization_digest": plan.authorization_digest,
        "approval_digest": plan.approval_digest,
        "created_at": now,
        "expires_at": expires_at,
    }
    receipt = AssemblyReceipt(
        receipt_kind="ASSEMBLED",
        id=UUID(str(receipt_values["id"])),
        tenant_id=run.tenant_id,
        run_id=run.id,
        assembly_plan_id=plan.id,
        employee_instance_id=instance.id,
        employee_version_digest=plan.employee_version_digest,
        capability_catalog_digest=plan.capability_catalog_digest,
        knowledge_snapshot_digest=plan.knowledge_snapshot_digest,
        model_policy_digest=plan.model_policy_digest,
        memory_policy_digest=plan.memory_policy_digest,
        authorization_digest=plan.authorization_digest,
        approval_digest=plan.approval_digest,
        created_at=now,
        expires_at=expires_at,
        digest=canonical_content_digest(
            AssemblyReceipt.digest_object_type, "1.1", receipt_values
        ),
    )
    return instance, receipt


class EmployeeProjection(DigestBoundContract[Literal["1.0"]]):
    """Minimum employee facts made visible to one canonical host audience."""

    digest_object_type = "employee-projection"

    tenant_id: NonEmptyString
    employee_id: NonEmptyString
    employee_version_digest: Digest
    package_digest: Digest
    policy_digest: Digest
    knowledge_scope_digest: Digest
    allowed_catalog_ids: tuple[NonEmptyString, ...]
    audience: HostId
    expires_at: datetime

    @field_validator("expires_at")
    @classmethod
    def _normalize_expires_at(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="expires_at")

    def digest_payload(self) -> dict[str, object]:
        return {
            "tenant_id": self.tenant_id,
            "employee_id": self.employee_id,
            "employee_version_digest": self.employee_version_digest,
            "package_digest": self.package_digest,
            "policy_digest": self.policy_digest,
            "knowledge_scope_digest": self.knowledge_scope_digest,
            "allowed_catalog_ids": list(self.allowed_catalog_ids),
            "audience": self.audience,
            "expires_at": self.expires_at,
        }

    @classmethod
    def issue(
        cls,
        *,
        tenant_id: str,
        employee_id: str,
        employee_version_digest: str,
        package_digest: str,
        policy_digest: str,
        knowledge_scope_digest: str,
        allowed_catalog_ids: tuple[str, ...],
        audience: HostId,
        expires_at: datetime,
    ) -> EmployeeProjection:
        payload = {
            "tenant_id": tenant_id,
            "employee_id": employee_id,
            "employee_version_digest": employee_version_digest,
            "package_digest": package_digest,
            "policy_digest": policy_digest,
            "knowledge_scope_digest": knowledge_scope_digest,
            "allowed_catalog_ids": list(allowed_catalog_ids),
            "audience": audience,
            "expires_at": expires_at,
        }
        return cls(
            tenant_id=tenant_id,
            employee_id=employee_id,
            employee_version_digest=employee_version_digest,
            package_digest=package_digest,
            policy_digest=policy_digest,
            knowledge_scope_digest=knowledge_scope_digest,
            allowed_catalog_ids=allowed_catalog_ids,
            audience=audience,
            expires_at=expires_at,
            digest=canonical_content_digest(cls.digest_object_type, "1.0", payload),
        )


class CapabilityDescriptor(ImmutableContract):
    """A logical host-visible capability without an endpoint or credential."""

    capability_id: NonEmptyString
    display_name: NonEmptyString
    description: NonEmptyString
    invocation_kind: Literal["MCP", "A2A", "READ_ONLY"]
    input_schema_digest: Digest
    output_schema_digest: Digest


class CapabilityCatalog(DigestBoundContract[Literal["1.0"]]):
    """A minimum, audience-bound catalog projection."""

    digest_object_type = "capability-catalog"

    tenant_id: NonEmptyString
    catalog_id: NonEmptyString
    employee_version_digest: Digest
    capabilities: tuple[CapabilityDescriptor, ...] = Field(min_length=1)
    source_watermark: NonEmptyString
    audience: HostId
    expires_at: datetime

    @field_validator("expires_at")
    @classmethod
    def _normalize_expires_at(cls, value: datetime) -> datetime:
        return _utc_datetime(value, field_name="expires_at")

    def digest_payload(self) -> dict[str, object]:
        return {
            "tenant_id": self.tenant_id,
            "catalog_id": self.catalog_id,
            "employee_version_digest": self.employee_version_digest,
            "capabilities": [
                capability.model_dump(mode="json") for capability in self.capabilities
            ],
            "source_watermark": self.source_watermark,
            "audience": self.audience,
            "expires_at": self.expires_at,
        }

    @classmethod
    def issue(
        cls,
        *,
        tenant_id: str,
        catalog_id: str,
        employee_version_digest: str,
        capabilities: tuple[CapabilityDescriptor, ...],
        source_watermark: str,
        audience: HostId,
        expires_at: datetime,
    ) -> CapabilityCatalog:
        payload = {
            "tenant_id": tenant_id,
            "catalog_id": catalog_id,
            "employee_version_digest": employee_version_digest,
            "capabilities": [
                capability.model_dump(mode="json") for capability in capabilities
            ],
            "source_watermark": source_watermark,
            "audience": audience,
            "expires_at": expires_at,
        }
        return cls(
            tenant_id=tenant_id,
            catalog_id=catalog_id,
            employee_version_digest=employee_version_digest,
            capabilities=capabilities,
            source_watermark=source_watermark,
            audience=audience,
            expires_at=expires_at,
            digest=canonical_content_digest(cls.digest_object_type, "1.0", payload),
        )


class CapabilityAvailabilityProjection(DigestBoundContract[Literal["1.0"]]):
    digest_object_type = "capability-availability-projection"

    status: AvailabilityState
    capability_id: NonEmptyString
    message: NonEmptyString
    next_step: NonEmptyString
    recovery_notification_ref: NonEmptyString | None = None
    source_watermark: NonEmptyString

    def payload(self) -> dict[str, object]:
        return self.digest_payload()

    def digest_payload(self) -> dict[str, object]:
        return {
            "status": self.status,
            "capability_id": self.capability_id,
            "message": self.message,
            "next_step": self.next_step,
            "recovery_notification_ref": self.recovery_notification_ref,
            "source_watermark": self.source_watermark,
        }

    @classmethod
    def issue(
        cls,
        *,
        status: AvailabilityState,
        capability_id: str,
        message: str,
        next_step: str,
        source_watermark: str,
        recovery_notification_ref: str | None = None,
    ) -> CapabilityAvailabilityProjection:
        payload = {
            "status": status,
            "capability_id": capability_id,
            "message": message,
            "next_step": next_step,
            "recovery_notification_ref": recovery_notification_ref,
            "source_watermark": source_watermark,
        }
        return cls(
            status=status,
            capability_id=capability_id,
            message=message,
            next_step=next_step,
            recovery_notification_ref=recovery_notification_ref,
            source_watermark=source_watermark,
            digest=canonical_content_digest(cls.digest_object_type, "1.0", payload),
        )


class HostRuntimeProjection(ImmutableContract):
    """Runtime-owned composition that consumes Control Plane's fixed user context."""

    user_context: ControlPlaneUserContextProjection
    employee_projection: EmployeeProjection
    capability_catalog: CapabilityCatalog
    availability: tuple[CapabilityAvailabilityProjection, ...]


class HostCapabilityContract(ImmutableContract):
    host: HostId
    host_version: NonEmptyString
    connector_version: NonEmptyString
    transport: Literal["streamable-http"]
    capabilities: dict[str, SupportState] = Field(min_length=1)

    @field_validator("capabilities", mode="after")
    @classmethod
    def _freeze_capabilities(
        cls, value: dict[str, SupportState]
    ) -> dict[str, SupportState]:
        if not all(key.strip() for key in value):
            raise ValueError("capability IDs must be non-empty")
        return cast(
            dict[str, SupportState],
            FrozenJsonDict(cast(Mapping[str, object], value)),
        )


DataT = TypeVar("DataT")


# Keep the shared invariant TypeVar; PEP 695 creates a new inferred-variance parameter.
class RuntimeEvent(ImmutableContract, Generic[DataT]):  # noqa: UP046 -- preserve runtime generic parameter identity
    """Digest-checked CloudEvent shared by Runtime, employee, and host domains."""

    id: UUID
    type: EventType
    specversion: Literal["1.0"]
    source: NonEmptyString
    subject: NonEmptyString
    tenant_id: NonEmptyString
    correlationid: UUID
    causationid: UUID
    schema_version: Literal["1.0"]
    data_digest: Digest
    data: DataT

    @field_validator("data", mode="after")
    @classmethod
    def _freeze_data(cls, value: object) -> FrozenJsonDict:
        return freeze_json_object(value)

    @model_validator(mode="after")
    def _validate_event_integrity(self) -> Self:
        prefix = f"{self.tenant_id}:"
        if (
            not self.subject.startswith(prefix)
            or len(self.subject) <= len(prefix)
            or any(character.isspace() for character in self.subject)
        ):
            raise ValueError("event subject is not bound to the event tenant")
        expected = canonical_content_digest(self.type, self.schema_version, self.data)
        if not hmac.compare_digest(self.data_digest, expected):
            raise ValueError("data_digest does not match canonical event data")
        return self


@runtime_checkable
class RuntimeAuthority(Protocol):
    """Repository-backed operational port implemented only by Employee Runtime."""

    def transition_run(
        self,
        run_id: UUID,
        expected_state_version: int,
        command: RuntimeCommand,
        principal: DualSubject,
    ) -> EmployeeRun: ...

    def acquire_lease(
        self,
        run_id: UUID,
        host_session_id: UUID,
        expected_epoch: int,
        ttl: timedelta,
    ) -> LeaseToken: ...

    def assert_current_lease(self, token: LeaseToken) -> None: ...

    def create_subrun(
        self,
        parent: EmployeeRun,
        request: DelegationRequest,
        principal: DualSubject,
    ) -> SubRun: ...

    def assemble_employee(
        self,
        plan: EmployeeAssemblyPlan,
        run: EmployeeRun,
        principal: DualSubject,
    ) -> tuple[EphemeralEmployeeInstance, AssemblyReceipt]: ...


__all__ = [
    "ALL_EVENT_TYPES",
    "EMPLOYEE_EVENT_TYPES",
    "HOST_EVENT_TYPES",
    "RUNTIME_EVENT_TYPES",
    "TERMINAL_RUN_STATES",
    "AssemblyReceipt",
    "AuthorityContextMismatch",
    "BusinessSession",
    "CapabilityAvailabilityProjection",
    "CapabilityCatalog",
    "CapabilityDescriptor",
    "DelegationEscalation",
    "DelegationRequest",
    "DualSubject",
    "EmployeeAssemblyPlan",
    "EmployeeProjection",
    "EmployeeRun",
    "EphemeralEmployeeInstance",
    "EventType",
    "ExecutionLease",
    "HostCapabilityContract",
    "HostId",
    "HostRuntimeProjection",
    "HostSession",
    "InvalidRunTransition",
    "LeaseExpired",
    "LeaseToken",
    "RunCheckpoint",
    "RuntimeAuthority",
    "RuntimeCommand",
    "RuntimeContractError",
    "RuntimeEvent",
    "StaleLease",
    "StateVersionConflict",
    "SubRun",
    "SupportState",
    "WorkItem",
    "apply_runtime_command",
    "assemble_employee",
    "create_subrun",
]
