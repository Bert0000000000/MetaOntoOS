"""Deployment entry point.

The deployment must provide the database-backed projection and Runtime
adapters; there is intentionally no in-memory fallback.
"""

from __future__ import annotations

from mate_tech_orchestrator.api.app import create_app


def build_app(*, projection_source: object, runtime_service: object | None = None):
    return create_app(projection_source=projection_source, runtime_service=runtime_service)


__all__ = ["build_app"]
