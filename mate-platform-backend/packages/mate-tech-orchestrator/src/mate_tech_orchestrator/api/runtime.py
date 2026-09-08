"""Runtime REST routes; all state changes delegate to the PostgreSQL ledger."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Query, status
from fastapi.encoders import jsonable_encoder
from mate_kernel.runtime.contracts import (
    DelegationRequest,
    HostSession,
    LeaseToken,
    RunCheckpoint,
    RuntimeCommand,
    SubRun,
    WorkItemDependency,
)
from pydantic import BaseModel, ConfigDict, Field, model_validator

from mate_tech_orchestrator.runtime.delegation import DelegationService
from mate_tech_orchestrator.runtime.projections import ProjectionService
from mate_tech_orchestrator.runtime.repository import InvalidWorkItemUpdate


class RuntimeUnavailable(RuntimeError):
    """The application has not been bound to the authoritative Runtime."""


class BusinessSessionCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_key: str = Field(min_length=1, max_length=256)
    user_context_projection_digest: str = Field(min_length=64, max_length=64)
    idempotency_key: str = Field(min_length=1, max_length=256)


class WorkItemCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    business_session_id: UUID
    work_item_key: str = Field(min_length=1, max_length=256)
    scopes: frozenset[str] = Field(min_length=1)
    budget: Decimal = Field(gt=0)
    deadline: datetime
    idempotency_key: str = Field(min_length=1, max_length=256)
    priority: Literal["LOW", "NORMAL", "HIGH", "URGENT"] = "NORMAL"
    dependency_ids: tuple[UUID, ...] = ()


class WorkItemUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    scopes: frozenset[str] | None = Field(default=None, min_length=1)
    budget: Decimal | None = Field(default=None, gt=0)
    assigned_employee_instance_id: UUID | None = None
    deadline: datetime | None = None
    priority: Literal["LOW", "NORMAL", "HIGH", "URGENT"] | None = None
    dependency_ids: tuple[UUID, ...] | None = None

    @model_validator(mode="after")
    def require_editable_field(self) -> WorkItemUpdateRequest:
        if not self.model_fields_set.intersection(
            {"scopes", "budget", "assigned_employee_instance_id", "deadline", "priority"}
        ) and "dependency_ids" not in self.model_fields_set:
            raise ValueError("at least one editable WorkItem field is required")
        return self


class WorkItemRead(BaseModel):
    """The complete persisted WorkItem ledger read contract for Sprint 1.2."""

    model_config = ConfigDict(extra="forbid")

    id: UUID
    tenant_id: UUID
    business_session_id: UUID
    state: Literal[
        "OPEN", "IN_PROGRESS", "BLOCKED", "CANCELLED", "CLOSED", "ARCHIVED"
    ]
    state_version: int = Field(ge=0)
    assigned_employee_instance_id: UUID | None = None
    scopes: frozenset[str] = Field(min_length=1)
    budget: Decimal = Field(gt=0)
    deadline: datetime
    priority: Literal["LOW", "NORMAL", "HIGH", "URGENT"]
    dependencies: tuple[WorkItemDependency, ...]


class WorkItemImpactReport(BaseModel):
    """Immutable, re-authorized impact projection required by retire commands."""

    model_config = ConfigDict(extra="forbid")

    work_item_id: UUID
    tenant_id: UUID
    business_session_id: UUID
    state: Literal[
        "OPEN", "IN_PROGRESS", "BLOCKED", "CANCELLED", "CLOSED", "ARCHIVED"
    ]
    state_version: int = Field(ge=0)
    fact_digest: str | None = Field(default=None, min_length=64, max_length=64)
    active_run_count: int = Field(ge=0)
    dependency_digests: tuple[str, ...]
    reverse_dependency_digests: tuple[str, ...]
    blockers: tuple[str, ...]
    retention_implications: tuple[str, ...]
    recovery_implications: tuple[str, ...]
    impact_report_digest: str = Field(min_length=64, max_length=64)


class WorkItemRetireRequest(BaseModel):
    """The digest is the only client-supplied retire fact."""

    model_config = ConfigDict(extra="forbid")

    impact_report_digest: str = Field(min_length=64, max_length=64)


class EmployeeRunCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    run_key: str = Field(min_length=1, max_length=256)
    business_session_id: UUID
    work_item_id: UUID
    employee_instance_id: UUID
    employee_version_id: UUID
    employee_version_digest: str = Field(min_length=64, max_length=64)
    assignment_id: UUID
    assignment_digest: str = Field(min_length=64, max_length=64)
    ontology_digest: str = Field(min_length=64, max_length=64)
    model_policy_digest: str = Field(min_length=64, max_length=64)
    knowledge_policy_digest: str = Field(min_length=64, max_length=64)
    memory_policy_digest: str = Field(min_length=64, max_length=64)
    capability_catalog_digest: str = Field(min_length=64, max_length=64)
    configuration_digest: str = Field(min_length=64, max_length=64)
    scopes: frozenset[str] = Field(min_length=1)
    budget: Decimal = Field(gt=0)
    deadline: datetime
    idempotency_key: str = Field(min_length=1, max_length=256)


class HostSessionCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    business_session_id: UUID
    host: str = Field(min_length=1, max_length=128)
    host_version: str = Field(min_length=1, max_length=128)
    connector_instance_id: UUID


class LeaseCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    host_session_id: UUID
    expected_epoch: int = Field(ge=0)
    ttl_seconds: int = Field(ge=1, le=86400)


class CheckpointCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    state_ref: str = Field(min_length=1, max_length=1024)
    state_digest: str = Field(min_length=64, max_length=64)
    employee_version_digest: str = Field(min_length=64, max_length=64)
    authorization_digest: str = Field(min_length=64, max_length=64)


class DeadLetterQueueEntry(BaseModel):
    """Typed redacted DLQ fact; payload and diagnostics never contain secrets."""

    model_config = ConfigDict(extra="forbid")

    dlq_event_id: UUID
    tenant_id: UUID
    inbox_event_id: UUID
    event_id: UUID
    event_type: str = Field(min_length=1)
    run_id: UUID
    causation_id: UUID | None = None
    correlation_id: UUID | None = None
    lease_id: UUID | None = None
    lease_epoch: int | None = Field(default=None, ge=1)
    stream: str = Field(min_length=1)
    stream_sequence: int = Field(ge=1)
    redacted_payload: dict[str, object]
    failure_code: str = Field(min_length=1)
    diagnostic_metadata: dict[str, object]
    attempt_count: int = Field(ge=1)
    status: Literal["PENDING", "REPLAY_REQUESTED", "REPLAYED", "ACKNOWLEDGED"]
    replay_count: int = Field(ge=0)
    last_replay_id: UUID | None = None
    created_at: datetime
    replayed_at: datetime | None = None
    acknowledged_at: datetime | None = None


class RuntimeCommandEntry(BaseModel):
    """Typed immutable command fact returned by the Runtime read surface."""

    model_config = ConfigDict(extra="forbid")

    id: UUID
    tenant_id: UUID
    run_id: UUID
    kind: Literal["pause", "resume", "cancel", "retry"]
    expected_state_version: int = Field(ge=0)
    result_state_version: int = Field(ge=1)
    result_state: Literal[
        "PENDING", "RUNNING", "WAITING", "FAILED", "SUCCEEDED", "CANCELLED"
    ]
    lease_epoch: int = Field(ge=1)
    command_digest: str = Field(min_length=64, max_length=64)
    idempotency_key: str = Field(min_length=1, max_length=256)
    executor_human_id: UUID
    executor_employee_id: UUID
    created_at: datetime


def _dump_result(result: object) -> dict[str, object]:
    """Serialize both Pydantic kernel contracts and repository dataclasses."""
    model_dump = getattr(result, "model_dump", None)
    if callable(model_dump):
        return model_dump(mode="json")
    return jsonable_encoder(result)


def _if_match_version(value: str | None) -> int:
    if value is None:
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail={"code": "EXPECTED_VERSION_REQUIRED", "message": "If-Match is required"},
        )
    candidate = value.strip()
    if candidate.startswith('W/"') and candidate.endswith('"'):
        candidate = candidate[3:-1]
    elif candidate.startswith('"') and candidate.endswith('"'):
        candidate = candidate[1:-1]
    try:
        version = int(candidate)
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail={"code": "EXPECTED_VERSION_INVALID", "message": "If-Match must be a state version"},
        ) from error
    if version < 0:
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail={"code": "EXPECTED_VERSION_INVALID", "message": "If-Match must be non-negative"},
        )
    return version


def _if_match_create(value: str | None) -> None:
    if value != "*":
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail={
                "code": "EXPECTED_VERSION_REQUIRED",
                "message": 'If-Match: * is required for create-only operations',
            },
        )


def _idempotency_key(value: str | None, body_key: str) -> None:
    if not value:
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail={"code": "IDEMPOTENCY_KEY_REQUIRED", "message": "Idempotency-Key is required"},
        )
    if value != body_key:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "IDEMPOTENCY_KEY_MISMATCH", "message": "request and header keys differ"},
        )


def build_runtime_router(
    *,
    principal_dependency: object,
    projection_service: ProjectionService,
    runtime_service: object | None,
) -> APIRouter:
    router = APIRouter(prefix="/api/v1/runtime", tags=["runtime"])

    def runtime_or_unavailable() -> object:
        if runtime_service is None:
            raise RuntimeUnavailable("Runtime authority is not configured")
        return runtime_service

    @router.post(
        "/sessions",
        status_code=status.HTTP_201_CREATED,
        operation_id="createBusinessSession",
    )
    def create_business_session(
        request: BusinessSessionCreateRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        _idempotency_key(idempotency_key, request.idempotency_key)
        service = runtime_or_unavailable()
        result = service.create_business_session(  # type: ignore[attr-defined]
            session_key=request.session_key,
            user_context_projection_digest=request.user_context_projection_digest,
            idempotency_key=request.idempotency_key,
            principal=principal,
        )
        return _dump_result(result)

    @router.post(
        "/work-items",
        status_code=status.HTTP_201_CREATED,
        response_model=WorkItemRead,
        operation_id="createWorkItem",
    )
    def create_work_item(
        request: WorkItemCreateRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        _if_match_create(if_match)
        _idempotency_key(idempotency_key, request.idempotency_key)
        service = runtime_or_unavailable()
        result = service.create_work_item(  # type: ignore[attr-defined]
            business_session_id=request.business_session_id,
            work_item_key=request.work_item_key,
            scopes=request.scopes,
            budget=request.budget,
            deadline=request.deadline,
            idempotency_key=request.idempotency_key,
            priority=request.priority,
            dependency_ids=request.dependency_ids,
            principal=principal,
        )
        return _dump_result(result)

    @router.get(
        "/work-items/{work_item_id}",
        response_model=WorkItemRead,
        operation_id="getWorkItem",
    )
    def get_work_item(
        work_item_id: UUID,
        principal=Depends(principal_dependency),  # noqa: B008
    ) -> dict[str, object]:
        service = runtime_or_unavailable()
        result = service.get_work_item(work_item_id, principal)  # type: ignore[attr-defined]
        return _dump_result(result)

    @router.get(
        "/work-items/{work_item_id}/impact",
        response_model=WorkItemImpactReport,
        operation_id="getWorkItemImpactReport",
    )
    def get_work_item_impact(
        work_item_id: UUID,
        principal=Depends(principal_dependency),  # noqa: B008
    ) -> dict[str, object]:
        service = runtime_or_unavailable()
        result = service.get_work_item_impact(  # type: ignore[attr-defined]
            work_item_id, principal
        )
        return _dump_result(result)

    def _retire_work_item(
        action: Literal["cancel", "close", "archive"],
        work_item_id: UUID,
        request: WorkItemRetireRequest,
        principal: object,
        if_match: str | None,
        idempotency_key: str | None,
    ) -> dict[str, object]:
        expected_version = _if_match_version(if_match)
        if not idempotency_key:
            raise HTTPException(
                status_code=status.HTTP_412_PRECONDITION_FAILED,
                detail={
                    "code": "IDEMPOTENCY_KEY_REQUIRED",
                    "message": "Idempotency-Key is required",
                },
            )
        service = runtime_or_unavailable()
        result = service.retire_work_item(  # type: ignore[attr-defined]
            action=action,
            work_item_id=work_item_id,
            expected_state_version=expected_version,
            impact_report_digest=request.impact_report_digest,
            idempotency_key=idempotency_key,
            principal=principal,
        )
        return _dump_result(result)

    @router.post(
        "/work-items/{work_item_id}:cancel",
        response_model=WorkItemRead,
        operation_id="cancelWorkItem",
    )
    def cancel_work_item(
        work_item_id: UUID,
        request: WorkItemRetireRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        return _retire_work_item(
            "cancel", work_item_id, request, principal, if_match, idempotency_key
        )

    @router.post(
        "/work-items/{work_item_id}:close",
        response_model=WorkItemRead,
        operation_id="closeWorkItem",
    )
    def close_work_item(
        work_item_id: UUID,
        request: WorkItemRetireRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        return _retire_work_item(
            "close", work_item_id, request, principal, if_match, idempotency_key
        )

    @router.post(
        "/work-items/{work_item_id}:archive",
        response_model=WorkItemRead,
        operation_id="archiveWorkItem",
    )
    def archive_work_item(
        work_item_id: UUID,
        request: WorkItemRetireRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        return _retire_work_item(
            "archive", work_item_id, request, principal, if_match, idempotency_key
        )

    @router.patch(
        "/work-items/{work_item_id}",
        response_model=WorkItemRead,
        operation_id="updateWorkItem",
    )
    def update_work_item(
        work_item_id: UUID,
        request: WorkItemUpdateRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        expected_version = _if_match_version(if_match)
        if not idempotency_key:
            raise HTTPException(
                status_code=status.HTTP_412_PRECONDITION_FAILED,
                detail={"code": "IDEMPOTENCY_KEY_REQUIRED", "message": "Idempotency-Key is required"},
            )
        if request.dependency_ids is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail={
                    "code": "WORK_ITEM_DEPENDENCIES_IMMUTABLE",
                    "message": "dependency replacement/removal is not supported",
                },
            )
        service = runtime_or_unavailable()
        if "priority" in request.model_fields_set and request.priority is None:
            raise InvalidWorkItemUpdate("work item priority cannot be null")
        if "budget" in request.model_fields_set and request.budget is None:
            raise InvalidWorkItemUpdate("work item budget cannot be null")
        patch = request.model_dump(
            exclude={"dependency_ids"},
            exclude_unset=True,
        )
        if "scopes" in patch and patch["scopes"] is not None:
            patch["scopes"] = frozenset(patch["scopes"])
        result = service.update_work_item(  # type: ignore[attr-defined]
            work_item_id=work_item_id,
            expected_state_version=expected_version,
            idempotency_key=idempotency_key,
            principal=principal,
            **patch,
        )
        return _dump_result(result)

    @router.post(
        "/runs",
        status_code=status.HTTP_201_CREATED,
        operation_id="createEmployeeRun",
    )
    def create_run(
        request: EmployeeRunCreateRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        _idempotency_key(idempotency_key, request.idempotency_key)
        service = runtime_or_unavailable()
        result = service.create_run(  # type: ignore[attr-defined]
            **request.model_dump(exclude={"idempotency_key"}),
            idempotency_key=request.idempotency_key,
            principal=principal,
        )
        return _dump_result(result)

    @router.get(
        "/host-sessions/{host_session_id}",
        response_model=HostSession,
        operation_id="getHostSession",
    )
    def get_host_session(
        host_session_id: UUID,
        principal=Depends(principal_dependency),  # noqa: B008
    ) -> dict[str, object]:
        service = runtime_or_unavailable()
        result = service.get_host_session(host_session_id, principal)  # type: ignore[attr-defined]
        return _dump_result(result)

    @router.post(
        "/host-sessions",
        status_code=status.HTTP_201_CREATED,
        operation_id="createHostSession",
    )
    def create_host_session(
        request: HostSessionCreateRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        _if_match_create(if_match)
        if not idempotency_key:
            raise HTTPException(
                status_code=status.HTTP_412_PRECONDITION_FAILED,
                detail={"code": "IDEMPOTENCY_KEY_REQUIRED", "message": "Idempotency-Key is required"},
            )
        service = runtime_or_unavailable()
        result = service.open_host_session(
            business_session_id=request.business_session_id,
            host=request.host,
            host_version=request.host_version,
            connector_instance_id=request.connector_instance_id,
            idempotency_key=idempotency_key,
            principal=principal,
        )
        return _dump_result(result)

    @router.get(
        "/runs/{run_id}/lease",
        response_model=LeaseToken,
        operation_id="getExecutionLease",
    )
    def get_lease(
        run_id: UUID,
        principal=Depends(principal_dependency),  # noqa: B008
    ) -> dict[str, object]:
        service = runtime_or_unavailable()
        result = service.get_lease(run_id, principal)  # type: ignore[attr-defined]
        return _dump_result(result)

    @router.get(
        "/runs/{run_id}/leases",
        response_model=list[LeaseToken],
        operation_id="listExecutionLeaseHistory",
    )
    def list_leases(
        run_id: UUID,
        principal=Depends(principal_dependency),  # noqa: B008
    ) -> list[dict[str, object]]:
        service = runtime_or_unavailable()
        results = service.list_leases(run_id, principal)  # type: ignore[attr-defined]
        return [_dump_result(result) for result in results]

    @router.post(
        "/runs/{run_id}/lease",
        status_code=status.HTTP_201_CREATED,
        operation_id="acquireExecutionLease",
    )
    def acquire_lease(
        run_id: UUID,
        request: LeaseCreateRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        _if_match_version(if_match)
        if not idempotency_key:
            raise HTTPException(
                status_code=status.HTTP_412_PRECONDITION_FAILED,
                detail={"code": "IDEMPOTENCY_KEY_REQUIRED", "message": "Idempotency-Key is required"},
            )
        service = runtime_or_unavailable()
        result = service.acquire_lease(
            run_id,
            request.host_session_id,
            request.expected_epoch,
            request.ttl_seconds,
            principal,
        )
        return _dump_result(result)

    @router.post(
        "/runs/{run_id}/checkpoints",
        status_code=status.HTTP_201_CREATED,
        operation_id="appendRunCheckpoint",
    )
    def append_checkpoint(
        run_id: UUID,
        request: CheckpointCreateRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
        lease_id: Annotated[str | None, Header(alias="X-Meta-Runtime-Lease-Id")] = None,
        lease_host_session_id: Annotated[
            str | None, Header(alias="X-Meta-Runtime-Lease-Host-Session-Id")
        ] = None,
        lease_epoch: Annotated[str | None, Header(alias="X-Meta-Runtime-Lease-Epoch")] = None,
        lease_issued_at: Annotated[
            str | None, Header(alias="X-Meta-Runtime-Lease-Issued-At")
        ] = None,
        lease_expires_at: Annotated[
            str | None, Header(alias="X-Meta-Runtime-Lease-Expires-At")
        ] = None,
    ) -> dict[str, object]:
        _if_match_version(if_match)
        if not idempotency_key:
            raise HTTPException(
                status_code=status.HTTP_412_PRECONDITION_FAILED,
                detail={"code": "IDEMPOTENCY_KEY_REQUIRED", "message": "Idempotency-Key is required"},
            )
        lease_values = (
            lease_id,
            lease_host_session_id,
            lease_epoch,
            lease_issued_at,
            lease_expires_at,
        )
        if any(value is None for value in lease_values):
            raise HTTPException(
                status_code=status.HTTP_412_PRECONDITION_FAILED,
                detail={"code": "LEASE_REQUIRED", "message": "current Runtime lease headers are required"},
            )
        try:
            lease = LeaseToken(
                lease_id=UUID(lease_id or ""),
                run_id=run_id,
                host_session_id=UUID(lease_host_session_id or ""),
                epoch=int(lease_epoch or ""),
                issued_at=datetime.fromisoformat(lease_issued_at or ""),
                expires_at=datetime.fromisoformat(lease_expires_at or ""),
            )
        except (TypeError, ValueError) as error:
            raise HTTPException(
                status_code=status.HTTP_412_PRECONDITION_FAILED,
                detail={"code": "LEASE_INVALID", "message": "Runtime lease headers are invalid"},
            ) from error
        service = runtime_or_unavailable()
        result = service.append_checkpoint(
            run_id=run_id,
            state_ref=request.state_ref,
            state_digest=request.state_digest,
            employee_version_digest=request.employee_version_digest,
            authorization_digest=request.authorization_digest,
            lease=lease,
            idempotency_key=idempotency_key,
            principal=principal,
        )
        return _dump_result(result)

    @router.get(
        "/runs/{run_id}/checkpoints/{sequence}",
        response_model=RunCheckpoint,
        operation_id="getRunCheckpoint",
    )
    def get_checkpoint(
        run_id: UUID,
        sequence: Annotated[int, Path(ge=1)],
        principal=Depends(principal_dependency),  # noqa: B008
    ) -> dict[str, object]:
        service = runtime_or_unavailable()
        result = service.get_checkpoint(  # type: ignore[attr-defined]
            run_id, sequence, principal
        )
        return _dump_result(result)

    @router.get(
        "/runs/{run_id}/checkpoints",
        response_model=list[RunCheckpoint],
        operation_id="listRunCheckpoints",
    )
    def list_checkpoints(
        run_id: UUID,
        principal=Depends(principal_dependency),  # noqa: B008
    ) -> list[dict[str, object]]:
        service = runtime_or_unavailable()
        results = service.list_checkpoints(run_id, principal)  # type: ignore[attr-defined]
        return [_dump_result(result) for result in results]

    @router.get(
        "/runs/{run_id}/subruns/{subrun_id}",
        response_model=SubRun,
        operation_id="getRunSubRun",
    )
    def get_subrun(
        run_id: UUID,
        subrun_id: UUID,
        principal=Depends(principal_dependency),  # noqa: B008
    ) -> dict[str, object]:
        service = runtime_or_unavailable()
        result = service.get_subrun(  # type: ignore[attr-defined]
            run_id, subrun_id, principal
        )
        return _dump_result(result)

    @router.get(
        "/runs/{run_id}/subruns",
        response_model=list[SubRun],
        operation_id="listRunSubRuns",
    )
    def list_subruns(
        run_id: UUID,
        principal=Depends(principal_dependency),  # noqa: B008
    ) -> list[dict[str, object]]:
        service = runtime_or_unavailable()
        results = service.list_subruns(run_id, principal)  # type: ignore[attr-defined]
        return [_dump_result(result) for result in results]

    @router.get("/runs/{run_id}", operation_id="getEmployeeRun")
    def get_run(run_id: UUID, principal=Depends(principal_dependency)) -> dict[str, object]:  # noqa: B008
        service = runtime_or_unavailable()
        result = service.get_run(run_id, principal)  # type: ignore[attr-defined]
        return _dump_result(result)

    @router.get(
        "/runs/{run_id}/commands/{idempotency_key}",
        response_model=RuntimeCommandEntry,
        operation_id="getRuntimeCommand",
    )
    def get_runtime_command(
        run_id: UUID,
        idempotency_key: Annotated[str, Path(min_length=1, max_length=256)],
        principal=Depends(principal_dependency),  # noqa: B008
    ) -> dict[str, object]:
        service = runtime_or_unavailable()
        result = service.get_runtime_command(
            run_id, idempotency_key, principal  # type: ignore[attr-defined]
        )
        return _dump_result(result)

    @router.get(
        "/dlq",
        response_model=list[DeadLetterQueueEntry],
        operation_id="listRuntimeDeadLetterQueue",
    )
    def list_dead_letter_queue(
        limit: Annotated[int, Query(ge=1, le=100)] = 100,
        principal=Depends(principal_dependency),  # noqa: B008
    ) -> list[dict[str, object]]:
        service = runtime_or_unavailable()
        result = service.list_dead_letter_queue(  # type: ignore[attr-defined]
            principal=principal, limit=limit
        )
        return [_dump_result(item) for item in result]

    @router.get("/runs/{run_id}/availability", operation_id="getRunCapabilityAvailability")
    def get_availability(
        run_id: UUID, principal=Depends(principal_dependency)  # noqa: B008
    ) -> dict[str, object]:
        values = projection_service.get_run_availability(run_id, principal)
        return values[0].model_dump(mode="json")

    @router.get("/projections/{host_session_id}", operation_id="getHostRuntimeProjection")
    def get_projection(
        host_session_id: UUID, principal=Depends(principal_dependency)  # noqa: B008
    ) -> dict[str, object]:
        return projection_service.get_host_runtime_projection(
            host_session_id, principal
        ).model_dump(mode="json")

    def transition(kind: str):
        def endpoint(
            run_id: UUID,
            command: RuntimeCommand,
            principal=Depends(principal_dependency),  # noqa: B008
            if_match: Annotated[str | None, Header(alias="If-Match")] = None,
            idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
        ) -> dict[str, object]:
            _idempotency_key(idempotency_key, command.idempotency_key)
            expected_version = _if_match_version(if_match)
            if command.kind != kind:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail={"code": "COMMAND_KIND_MISMATCH", "message": "command kind does not match route"},
                )
            service = runtime_or_unavailable()
            result = service.transition_run(  # type: ignore[attr-defined]
                run_id,
                expected_version,
                command,
                principal,
            )
            return _dump_result(result)

        return endpoint

    for kind in ("pause", "resume", "cancel", "retry"):
        router.add_api_route(
            f"/runs/{{run_id}}:{kind}",
            transition(kind),
            methods=["POST"],
            name=f"{kind}_employee_run",
            operation_id=f"{kind}EmployeeRun",
            status_code=status.HTTP_200_OK,
        )

    @router.post(
        "/runs/{run_id}/subruns",
        status_code=status.HTTP_201_CREATED,
        operation_id="createDelegatedSubRun",
    )
    def create_subrun(
        run_id: UUID,
        request: DelegationRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
        _if_match: Annotated[str | None, Header(alias="If-Match")] = None,
    ) -> dict[str, object]:
        _idempotency_key(idempotency_key, request.idempotency_key)
        _if_match_version(_if_match)
        service = runtime_or_unavailable()
        result = DelegationService(service).create_subrun(  # type: ignore[arg-type]
            run_id=run_id, request=request, principal=principal
        )
        return _dump_result(result)

    return router


__all__ = [
    "BusinessSessionCreateRequest",
    "CheckpointCreateRequest",
    "DeadLetterQueueEntry",
    "EmployeeRunCreateRequest",
    "HostSessionCreateRequest",
    "LeaseCreateRequest",
    "RuntimeCommandEntry",
    "RuntimeUnavailable",
    "WorkItemCreateRequest",
    "WorkItemImpactReport",
    "WorkItemRead",
    "WorkItemRetireRequest",
    "WorkItemUpdateRequest",
    "build_runtime_router",
]
