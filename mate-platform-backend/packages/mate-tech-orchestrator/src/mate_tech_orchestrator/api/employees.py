"""Minimal employee projection collection route."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from mate_tech_orchestrator.runtime.projections import ProjectionService


def build_employee_router(
    *, principal_dependency: object, projection_service: ProjectionService
) -> APIRouter:
    router = APIRouter(prefix="/api/v1/employees", tags=["employees"])

    @router.get("/projections")
    def list_projections(principal=Depends(principal_dependency)) -> list[dict[str, object]]:  # noqa: B008
        return [
            projection.model_dump(mode="json")
            for projection in projection_service.list_employee_projections(principal)
        ]

    return router


__all__ = ["build_employee_router"]
