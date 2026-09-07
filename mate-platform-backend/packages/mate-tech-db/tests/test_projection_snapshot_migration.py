"""Static RED/contract tests for the Control Plane projection owner migration."""

from __future__ import annotations

import importlib.util
from pathlib import Path


BACKEND_ROOT = Path(__file__).resolve().parents[3]
MIGRATION = BACKEND_ROOT / "alembic" / "versions" / "0015_control_plane_projection_owner_v1.py"


def test_projection_owner_migration_is_single_head_and_declares_owner_contract() -> None:
    source = MIGRATION.read_text(encoding="utf-8")
    assert 'revision = "0015_control_plane_projection_owner_v1"' in source
    assert 'down_revision = "0014_deployment_operations_v1"' in source
    assert "Owner:" in source
    assert "control_plane_projection_snapshots" in source
    assert "BoundUserContextProjection" in source
    assert "CapabilityCatalog" in source
    assert "UPDATE OR DELETE" in source
    assert "GRANT SELECT, INSERT" in source
    assert "REVOKE UPDATE, DELETE" in source
    assert "Cloud" in source and "Connected Private" in source


def test_projection_owner_migration_module_imports_when_added() -> None:
    spec = importlib.util.spec_from_file_location("projection_owner_migration", MIGRATION)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.revision == "0015_control_plane_projection_owner_v1"
