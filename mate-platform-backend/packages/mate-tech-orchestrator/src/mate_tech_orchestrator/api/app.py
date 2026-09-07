"""FastAPI application factory for the Runtime vertical slice."""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from mate_kernel.runtime.contracts import RuntimeContractError
from mate_platform.employee_control.repository import (
    EmployeeIdempotencyConflict,
    EmployeeLifecycleConflict,
)

from mate_tech_orchestrator.api.employees import (
    EmployeeAuthorityUnavailable,
    build_employee_router,
)
from mate_tech_orchestrator.api.runtime import RuntimeUnavailable, build_runtime_router
from mate_tech_orchestrator.repositories.sql_store import (
    RuntimeRepositoryAuthorityError,
    VerifiedRuntimePrincipal,
    require_verified_principal,
)
from mate_tech_orchestrator.runtime.projections import (
    ProjectionAuthorityUnavailable,
    ProjectionError,
    ProjectionService,
)
from mate_tech_orchestrator.runtime.repository import (
    ArtifactDependencyMismatch,
    InvalidWorkItemUpdate,
    RuntimeIdempotencyConflict,
    UnsupportedWorkItemMutation,
)


def _missing_principal() -> VerifiedRuntimePrincipal:
    raise HTTPException(
        status_code=401,
        detail={"code": "AUTH_CONTEXT_REQUIRED", "message": "verified Runtime context is required"},
    )


def create_app(
    *,
    projection_source: object,
    runtime_service: object | None = None,
    employee_service: object | None = None,
    principal: object | None = None,
    principal_provider: Callable[[Request], object] | None = None,
) -> FastAPI:
    """Create an app bound to explicit authority adapters.

    ``principal`` is intentionally an explicit constructor argument for
    isolated contract tests only. Production callers must provide a request
    provider that validates the signed Runtime assertion and current database
    watermarks before returning ``VerifiedRuntimePrincipal``.
    """

    app = FastAPI(title="MetaPlatform Runtime Employee Host V1")
    projection_service = (
        projection_source
        if isinstance(projection_source, ProjectionService)
        else ProjectionService(projection_source)  # type: ignore[arg-type]
    )

    if principal is not None and principal_provider is not None:
        raise ValueError("principal and principal_provider are mutually exclusive")

    if principal is not None:
        def dependency() -> object:
            return require_verified_principal(principal)
    elif principal_provider is not None:
        def dependency(request: Request) -> object:
            return require_verified_principal(principal_provider(request))
    else:
        dependency = _missing_principal

    app.include_router(
        build_runtime_router(
            principal_dependency=dependency,
            projection_service=projection_service,
            runtime_service=runtime_service,
        )
    )
    app.include_router(
        build_employee_router(
            principal_dependency=dependency,
            projection_service=projection_service,
            employee_service=employee_service,
        )
    )

    @app.exception_handler(ProjectionError)
    async def projection_error_handler(
        _request: Request, error: ProjectionError
    ) -> JSONResponse:
        status_code = 409 if error.code == "PROJECTION_STALE" else 404
        return JSONResponse(
            status_code=status_code,
            content={"code": error.code, "message": str(error)},
        )

    @app.exception_handler(ProjectionAuthorityUnavailable)
    async def projection_authority_unavailable_handler(
        _request: Request, error: ProjectionAuthorityUnavailable
    ) -> JSONResponse:
        return JSONResponse(
            status_code=503,
            content={"code": error.code, "message": str(error)},
        )

    @app.exception_handler(HTTPException)
    async def http_error_handler(
        _request: Request, error: HTTPException
    ) -> JSONResponse:
        detail: Any = error.detail
        if isinstance(detail, dict) and "code" in detail and "message" in detail:
            return JSONResponse(status_code=error.status_code, content=detail)
        return JSONResponse(
            status_code=error.status_code,
            content={"code": "HTTP_ERROR", "message": str(detail)},
        )

    @app.exception_handler(RuntimeRepositoryAuthorityError)
    async def authority_error_handler(
        _request: Request, _error: RuntimeRepositoryAuthorityError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=403,
            content={"code": "FORBIDDEN", "message": "Runtime authority rejected the request"},
        )

    @app.exception_handler(RuntimeIdempotencyConflict)
    async def idempotency_error_handler(
        _request: Request, _error: RuntimeIdempotencyConflict
    ) -> JSONResponse:
        return JSONResponse(
            status_code=409,
            content={"code": "IDEMPOTENCY_CONFLICT", "message": "idempotency key content differs"},
        )

    @app.exception_handler(ArtifactDependencyMismatch)
    async def artifact_dependency_mismatch_handler(
        _request: Request, _error: ArtifactDependencyMismatch
    ) -> JSONResponse:
        return JSONResponse(
            status_code=409,
            content={
                "code": "RUNTIME_DEPENDENCY_MISMATCH",
                "message": "Runtime dependencies are not current and exact",
            },
        )

    @app.exception_handler(UnsupportedWorkItemMutation)
    async def unsupported_work_item_mutation_handler(
        _request: Request, _error: UnsupportedWorkItemMutation
    ) -> JSONResponse:
        return JSONResponse(
            status_code=409,
            content={
                "code": "WORK_ITEM_DEPENDENCIES_IMMUTABLE",
                "message": "dependency replacement/removal is not supported",
            },
        )

    @app.exception_handler(InvalidWorkItemUpdate)
    async def invalid_work_item_update_handler(
        _request: Request, error: InvalidWorkItemUpdate
    ) -> JSONResponse:
        return JSONResponse(
            status_code=422,
            content={"code": "INVALID_WORK_ITEM_UPDATE", "message": str(error)},
        )

    @app.exception_handler(RuntimeContractError)
    async def contract_error_handler(
        _request: Request, error: RuntimeContractError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=409,
            content={"code": error.code, "message": str(error)},
        )

    @app.exception_handler(RuntimeUnavailable)
    async def unavailable_handler(
        _request: Request, _error: RuntimeUnavailable
    ) -> JSONResponse:
        return JSONResponse(
            status_code=503,
            content={"code": "RUNTIME_UNAVAILABLE", "message": "Runtime authority is unavailable"},
        )

    @app.exception_handler(EmployeeAuthorityUnavailable)
    async def employee_unavailable_handler(
        _request: Request, _error: EmployeeAuthorityUnavailable
    ) -> JSONResponse:
        return JSONResponse(
            status_code=503,
            content={
                "code": "EMPLOYEE_AUTHORITY_UNAVAILABLE",
                "message": "Employee Control authority is unavailable",
            },
        )

    @app.exception_handler(EmployeeIdempotencyConflict)
    async def employee_idempotency_error_handler(
        _request: Request, _error: EmployeeIdempotencyConflict
    ) -> JSONResponse:
        return JSONResponse(
            status_code=409,
            content={
                "code": "IDEMPOTENCY_CONFLICT",
                "message": "idempotency key content differs",
            },
        )

    @app.exception_handler(EmployeeLifecycleConflict)
    async def employee_lifecycle_error_handler(
        _request: Request, _error: EmployeeLifecycleConflict
    ) -> JSONResponse:
        return JSONResponse(
            status_code=409,
            content={
                "code": "STATE_VERSION_CONFLICT",
                "message": "employee lifecycle state is stale or immutable",
            },
        )

    @app.exception_handler(LookupError)
    async def lookup_error_handler(
        _request: Request, _error: LookupError
    ) -> JSONResponse:
        return JSONResponse(
            status_code=404,
            content={"code": "NOT_FOUND", "message": "Runtime resource is not visible"},
        )

    return app


__all__ = ["create_app"]
