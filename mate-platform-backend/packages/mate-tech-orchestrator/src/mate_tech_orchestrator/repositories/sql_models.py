"""Typed records returned by the Runtime and employee SQL repositories."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from mate_kernel.runtime.contracts import WorkItemDependency, WorkItemPriority


@dataclass(frozen=True, slots=True)
class EmployeeDefinitionRecord:
    id: UUID
    tenant_id: UUID
    definition_key: str
    name: str
    state: str
    state_version: int
    fact_digest: str


@dataclass(frozen=True, slots=True)
class EmployeePackageRecord:
    id: UUID
    tenant_id: UUID
    employee_definition_id: UUID
    package_key: str
    digest: str
    state: str


@dataclass(frozen=True, slots=True)
class EmployeeVersionRecord:
    id: UUID
    tenant_id: UUID
    employee_definition_id: UUID
    version_number: int
    state: str
    state_version: int
    digest: str
    package_digest: str
    capabilities: frozenset[str]
    model_policy_digest: str
    knowledge_policy_digest: str
    memory_policy_digest: str
    capability_catalog_digest: str
    previous_version_id: UUID | None


@dataclass(frozen=True, slots=True)
class EmployeeInstanceRecord:
    id: UUID
    tenant_id: UUID
    employee_id: str
    employee_subject_id: UUID
    employee_version_id: UUID
    employee_version_digest: str
    state: str
    state_version: int


@dataclass(frozen=True, slots=True)
class EmployeeAssignmentRecord:
    id: UUID
    tenant_id: UUID
    assignment_key: str
    employee_instance_id: UUID
    human_subject_id: UUID
    digest: str
    user_context_projection_digest: str
    projection_expires_at: datetime
    delegation_grant_id: UUID
    delegation_grant_digest: str
    relationship_fact_id: UUID
    relationship_fact_digest: str
    authorization_digest: str
    policy_watermark: str
    relationship_watermark: str
    revocation_watermark: str
    granted_scopes: frozenset[str]
    state: str
    state_version: int
    expires_at: datetime | None


@dataclass(frozen=True, slots=True)
class WorkItemRecord:
    id: UUID
    tenant_id: UUID
    business_session_id: UUID
    state: str
    state_version: int
    assigned_employee_instance_id: UUID | None
    scopes: frozenset[str]
    budget: Decimal
    deadline: datetime
    priority: WorkItemPriority = "NORMAL"
    dependencies: tuple[WorkItemDependency, ...] = ()
    fact_digest: str | None = None

    def model_dump(self, *, mode: str = "python", **_: object) -> dict[str, object]:
        del mode
        return {
            "id": self.id,
            "tenant_id": self.tenant_id,
            "business_session_id": self.business_session_id,
            "state": self.state,
            "state_version": self.state_version,
            "assigned_employee_instance_id": self.assigned_employee_instance_id,
            "scopes": self.scopes,
            "budget": self.budget,
            "deadline": self.deadline,
            "priority": self.priority,
            "dependencies": self.dependencies,
        }


@dataclass(frozen=True, slots=True)
class WorkItemImpactReport:
    """Immutable, tenant/session-bound WorkItem retire confirmation projection."""

    work_item_id: UUID
    tenant_id: UUID
    business_session_id: UUID
    state: str
    state_version: int
    fact_digest: str | None
    active_run_count: int
    dependency_digests: tuple[str, ...]
    reverse_dependency_digests: tuple[str, ...]
    blockers: tuple[str, ...]
    retention_implications: tuple[str, ...]
    recovery_implications: tuple[str, ...]
    impact_report_digest: str


@dataclass(frozen=True, slots=True)
class EmployeeAssemblyPlanRecord:
    id: UUID
    tenant_id: UUID
    plan_key: str
    state: str
    state_version: int
    run_id: UUID
    action_plan_digest: str
    assignment_digest: str
    resource_policy_digest: str
    employee_id: str
    employee_version_id: UUID
    employee_version_digest: str
    capability_catalog_digest: str
    knowledge_snapshot_digest: str
    model_policy_digest: str
    memory_policy_digest: str
    authorization_digest: str
    approval_digest: str
    human_grants: frozenset[str]
    employee_capabilities: frozenset[str]
    resource_policy_scopes: frozenset[str]
    plan_scopes: frozenset[str]
    budget: Decimal
    expires_at: datetime


@dataclass(frozen=True, slots=True)
class EmployeePolicyBindingRecord:
    id: UUID
    tenant_id: UUID
    binding_key: str
    employee_instance_id: UUID
    assignment_id: UUID
    assignment_digest: str
    policy_fact_id: UUID
    policy_fact_digest: str
    policy_version_digest: str
    binding_digest: str
    allowed_scopes: frozenset[str]
    state: str
    state_version: int
    expires_at: datetime


@dataclass(frozen=True, slots=True)
class PersistedAssemblyReceipt:
    id: UUID
    tenant_id: UUID
    run_id: UUID
    assembly_plan_id: UUID
    employee_instance_id: UUID
    receipt_kind: Literal["ASSEMBLED", "CLEANED", "REVOKED", "EXPIRED"]
    digest: str
    employee_version_digest: str
    capability_catalog_digest: str
    knowledge_snapshot_digest: str
    model_policy_digest: str
    memory_policy_digest: str
    authorization_digest: str
    approval_digest: str
    created_at: datetime
    expires_at: datetime


@dataclass(frozen=True, slots=True)
class SideEffectReservationRecord:
    id: UUID
    tenant_id: UUID
    run_id: UUID
    lease_id: UUID
    host_session_id: UUID
    lease_epoch: int
    action_plan_digest: str
    approval_digest: str
    idempotency_key: str
    reservation_digest: str
    state: str
    state_version: int
    reserved_at: datetime
    expires_at: datetime
    acquired: bool


RUNTIME_AUTHORITY_TABLES = frozenset(
    {
        "business_sessions",
        "work_items",
        "employee_runs",
        "sub_runs",
        "host_sessions",
        "execution_leases",
        "checkpoints",
        "runtime_commands",
    }
)
EMPLOYEE_AUTHORITY_TABLES = frozenset(
    {
        "employee_definitions",
        "employee_versions",
        "employee_instances",
        "employee_assignments",
        "employee_packages",
        "employee_teams",
        "employee_policy_bindings",
        "employee_assembly_plans",
        "ephemeral_employee_instances",
        "assembly_receipts",
    }
)
ARTIFACT_AUTHORITY_TABLES = frozenset(
    {
        "artifacts",
        "action_plans",
        "approval_records",
        "decision_records",
        "execution_receipts",
        "side_effect_ledger",
    }
)
