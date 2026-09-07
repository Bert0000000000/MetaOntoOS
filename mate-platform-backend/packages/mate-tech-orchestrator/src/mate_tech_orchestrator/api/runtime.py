"""Runtime REST routes; all state changes delegate to the PostgreSQL ledger."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, status
from mate_kernel.runtime.contracts import DelegationRequest, RuntimeCommand

from mate_tech_orchestrator.runtime.delegation import DelegationService
from mate_tech_orchestrator.runtime.projections import ProjectionService


class RuntimeUnavailable(RuntimeError):
    """The application has not been bound to the authoritative Runtime."""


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

    @router.get("/runs/{run_id}")
    def get_run(run_id: UUID, principal=Depends(principal_dependency)) -> dict[str, object]:  # noqa: B008
        service = runtime_or_unavailable()
        result = service.get_run(run_id, principal)  # type: ignore[attr-defined]
        return result.model_dump(mode="json")

    @router.get("/runs/{run_id}/availability")
    def get_availability(
        run_id: UUID, principal=Depends(principal_dependency)  # noqa: B008
    ) -> dict[str, object]:
        values = projection_service.get_run_availability(run_id, principal)
        return values[0].model_dump(mode="json")

    @router.get("/projections/{host_session_id}")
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
                principal.as_contract(),
            )
            return result.model_dump(mode="json")

        return endpoint

    for kind in ("pause", "resume", "cancel", "retry"):
        router.add_api_route(
            f"/runs/{{run_id}}:{kind}",
            transition(kind),
            methods=["POST"],
            name=f"{kind}_employee_run",
            status_code=status.HTTP_200_OK,
        )

    @router.post("/runs/{run_id}/subruns", status_code=status.HTTP_201_CREATED)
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
        return result.model_dump(mode="json")

    return router


__all__ = ["RuntimeUnavailable", "build_runtime_router"]
