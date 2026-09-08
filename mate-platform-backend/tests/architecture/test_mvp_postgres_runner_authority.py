"""Workflow checks for the disposable MVP PostgreSQL runner."""

from __future__ import annotations

from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[3]
RUNNER = PROJECT_ROOT / "scripts" / "test-mvp-postgres.ps1"


def test_mvp_postgres_runner_replays_the_current_migration_head() -> None:
    source = RUNNER.read_text(encoding="utf-8")

    assert "$migrationTarget = 'head'" in source
    assert "upgrade $migrationTarget" in source
    assert "upgrade 0004_order_insight_action_v1" not in source


def test_mvp_postgres_runner_provisions_the_projection_owner_role() -> None:
    source = RUNNER.read_text(encoding="utf-8")

    assert "'metaplatform_control_plane_projection_owner'" in source


def test_mvp_postgres_runner_seeds_current_head_rollback_attestations() -> None:
    source = RUNNER.read_text(encoding="utf-8")

    assert "runtime_current_maintenance_acl_digest()" in source
    assert "maintenance_rollback_attestations" in source
    assert "work_item_lifecycle_rollback_attestations" in source
