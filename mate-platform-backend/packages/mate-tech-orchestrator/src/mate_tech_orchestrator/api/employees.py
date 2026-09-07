"""Employee projection and lifecycle routes.

The mutation routes are deliberately thin.  They do not construct employee
facts or events in process: every write is delegated to the injected
``EmployeeControlService`` which is backed by the PostgreSQL authority.  The
0003 database triggers append the audit/outbox references in the same
transaction as the fact mutation.
"""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.encoders import jsonable_encoder
from mate_platform.employee_control.repository import EmployeeControlRepository
from mate_platform.employee_control.service import EmployeeControlService
from pydantic import BaseModel, ConfigDict, Field, field_validator

from mate_tech_orchestrator.runtime.projections import ProjectionService

_DIGEST = Annotated[str, Field(pattern=r"^[a-f0-9]{64}$")]


class EmployeeAuthorityUnavailable(RuntimeError):
    """The API was not bound to the PostgreSQL employee authority."""


class PostgresEmployeeService:
    """Request-scoped adapter over the authoritative employee repository.

    A fresh SQLAlchemy transaction is opened for each operation.  The
    repository installs the verified tenant/dual-subject context on that
    connection and the database triggers append audit/outbox rows before the
    transaction commits.  No record or event is kept in this process.
    """

    def __init__(self, engine: object) -> None:
        if not hasattr(engine, "connect"):
            raise TypeError("PostgresEmployeeService requires a SQLAlchemy Engine")
        self._engine = engine

    def _invoke(self, operation: str, values: dict[str, object]) -> object:
        begin = getattr(self._engine, "begin", None)
        if begin is None:
            raise EmployeeAuthorityUnavailable(
                "Employee Control engine does not provide transactional begin()"
            )
        with begin() as connection:
            service = EmployeeControlService(EmployeeControlRepository(connection))
            return getattr(service, operation)(**values)

    def create_definition(self, **values: object) -> object:
        return self._invoke("create_definition", values)

    def register_package(self, **values: object) -> object:
        return self._invoke("register_package", values)

    def create_version(self, **values: object) -> object:
        return self._invoke("create_version", values)

    def update_version(self, **values: object) -> object:
        return self._invoke("update_version", values)

    def publish(self, **values: object) -> object:
        return self._invoke("publish", values)

    def create_instance(self, **values: object) -> object:
        return self._invoke("create_instance", values)


class CreateDefinitionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    definition_key: str = Field(min_length=1, max_length=200)
    name: str = Field(min_length=1, max_length=500)


class CreatePackageRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    employee_definition_id: UUID
    package_key: str = Field(min_length=1, max_length=200)
    digest: _DIGEST
    manifest_digest: _DIGEST
    signature_ref: str = Field(min_length=1, max_length=500)
    sbom_digest: _DIGEST
    license_id: str = Field(min_length=1, max_length=200)


class CreateVersionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    version_number: int = Field(gt=0)
    capabilities: list[str] = Field(min_length=1)
    package_digest: _DIGEST
    model_policy_digest: _DIGEST
    knowledge_policy_digest: _DIGEST
    memory_policy_digest: _DIGEST
    capability_catalog_digest: _DIGEST

    @field_validator("capabilities")
    @classmethod
    def validate_capabilities(cls, value: list[str]) -> list[str]:
        if any(not item for item in value):
            raise ValueError("capabilities must contain non-empty values")
        if len(set(value)) != len(value):
            raise ValueError("capabilities must be unique")
        return value


class UpdateVersionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    model_policy_digest: _DIGEST | None = None
    knowledge_policy_digest: _DIGEST | None = None
    memory_policy_digest: _DIGEST | None = None
    capability_catalog_digest: _DIGEST | None = None


class CreateInstanceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    employee_id: str = Field(min_length=1, max_length=200)
    employee_version_id: UUID
    employee_version_digest: _DIGEST


def _if_match_version(value: str | None) -> int:
    if value is None:
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail={
                "code": "EXPECTED_VERSION_REQUIRED",
                "message": "If-Match is required",
            },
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
            detail={
                "code": "EXPECTED_VERSION_INVALID",
                "message": "If-Match must be a state version",
            },
        ) from error
    if version < 0:
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail={
                "code": "EXPECTED_VERSION_INVALID",
                "message": "If-Match must be non-negative",
            },
        )
    return version


def _create_precondition(value: str | None) -> None:
    if value is None:
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail={
                "code": "EXPECTED_VERSION_REQUIRED",
                "message": "If-Match: * is required for a create operation",
            },
        )
    if value.strip() != "*":
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail={
                "code": "EXPECTED_VERSION_INVALID",
                "message": "create operations require If-Match: *",
            },
        )


def _idempotency(value: str | None) -> str:
    if value is None or not value.strip():
        raise HTTPException(
            status_code=status.HTTP_412_PRECONDITION_FAILED,
            detail={
                "code": "IDEMPOTENCY_KEY_REQUIRED",
                "message": "Idempotency-Key is required",
            },
        )
    return value.strip()


def _record(value: object) -> dict[str, object]:
    encoded = jsonable_encoder(value)
    if not isinstance(encoded, dict):
        raise TypeError("employee authority returned an invalid record")
    return encoded


def _invoke(service: object, operation: str, **values: object) -> object:
    """Translate domain input failures without hiding authority failures."""
    try:
        return getattr(service, operation)(**values)
    except ValueError as error:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "VALIDATION_FAILED", "message": str(error)},
        ) from error


def build_employee_router(
    *,
    principal_dependency: object,
    projection_service: ProjectionService,
    employee_service: object | None = None,
) -> APIRouter:
    router = APIRouter(prefix="/api/v1/employees", tags=["employees"])

    @router.get("/projections")
    def list_projections(principal=Depends(principal_dependency)) -> list[dict[str, object]]:  # noqa: B008
        return [
            projection.model_dump(mode="json")
            for projection in projection_service.list_employee_projections(principal)
        ]

    def employee_or_unavailable() -> object:
        if employee_service is None:
            raise EmployeeAuthorityUnavailable(
                "Employee Control PostgreSQL authority is not configured"
            )
        return employee_service

    @router.post("", status_code=status.HTTP_201_CREATED)
    def create_definition(
        request: CreateDefinitionRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        _create_precondition(if_match)
        service = employee_or_unavailable()
        result = _invoke(
            service,
            "create_definition",
            definition_key=request.definition_key,
            name=request.name,
            idempotency_key=_idempotency(idempotency_key),
            principal=principal,
        )
        return _record(result)

    @router.post("/packages", status_code=status.HTTP_201_CREATED)
    def register_package(
        request: CreatePackageRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        _create_precondition(if_match)
        service = employee_or_unavailable()
        result = _invoke(
            service,
            "register_package",
            **request.model_dump(),
            idempotency_key=_idempotency(idempotency_key),
            principal=principal,
        )
        return _record(result)

    @router.post("/{definition_id}/versions", status_code=status.HTTP_201_CREATED)
    def create_version(
        definition_id: UUID,
        request: CreateVersionRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        _create_precondition(if_match)
        service = employee_or_unavailable()
        result = _invoke(
            service,
            "create_version",
            definition_id=definition_id,
            **{
                **request.model_dump(),
                "capabilities": frozenset(request.capabilities),
            },
            idempotency_key=_idempotency(idempotency_key),
            principal=principal,
        )
        return _record(result)

    @router.patch("/versions/{version_id}")
    def update_version(
        version_id: UUID,
        request: UpdateVersionRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        changes = request.model_dump(exclude_none=True)
        if not changes:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail={"code": "VALIDATION_FAILED", "message": "a version change is required"},
            )
        service = employee_or_unavailable()
        result = _invoke(
            service,
            "update_version",
            version_id=version_id,
            expected_state_version=_if_match_version(if_match),
            changes=changes,
            idempotency_key=_idempotency(idempotency_key),
            principal=principal,
        )
        return _record(result)

    @router.post("/versions/{version_id}:publish")
    def publish_version(
        version_id: UUID,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        service = employee_or_unavailable()
        result = _invoke(
            service,
            "publish",
            version_id=version_id,
            expected_state_version=_if_match_version(if_match),
            idempotency_key=_idempotency(idempotency_key),
            principal=principal,
        )
        return _record(result)

    @router.post("/instances", status_code=status.HTTP_201_CREATED)
    def create_instance(
        request: CreateInstanceRequest,
        principal=Depends(principal_dependency),  # noqa: B008
        if_match: Annotated[str | None, Header(alias="If-Match")] = None,
        idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key")] = None,
    ) -> dict[str, object]:
        _create_precondition(if_match)
        service = employee_or_unavailable()
        result = _invoke(
            service,
            "create_instance",
            **request.model_dump(),
            employee_subject_id=principal.employee_id,
            idempotency_key=_idempotency(idempotency_key),
            principal=principal,
        )
        return _record(result)

    return router


__all__ = [
    "EmployeeAuthorityUnavailable",
    "PostgresEmployeeService",
    "build_employee_router",
]
