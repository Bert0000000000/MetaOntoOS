"""Architecture contract for the MVP1 order-owned schema boundary."""

from __future__ import annotations

from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[3]
BACKEND_ROOT = PROJECT_ROOT / "mate-platform-backend"
ORDER_REPOSITORY = (
    BACKEND_ROOT
    / "services"
    / "order-insight"
    / "src"
    / "mate_order_insight"
    / "repository.py"
)
ORDER_MIGRATION = (
    BACKEND_ROOT / "alembic" / "versions" / "0004_order_insight_action_v1.py"
)
MVP_POSTGRES_RUNNER = PROJECT_ROOT / "scripts" / "test-mvp-postgres.ps1"
MIGRATION_CHAIN = PROJECT_ROOT / "acceptance" / "release" / "v1" / "migration-chain.yaml"
PI_1 = PROJECT_ROOT / "docs" / "superpowers" / "iterations" / "pi-1-control-runtime-order.md"
SPRINT_1_3 = PROJECT_ROOT / "docs" / "superpowers" / "iterations" / "sprints" / "sprint-1.3.md"


def migration_names() -> set[str]:
    return {
        migration.stem
        for migration in (BACKEND_ROOT / "alembic" / "versions").glob("*.py")
        if migration.name != "__init__.py"
    }


def test_order_repository_never_creates_production_schema() -> None:
    """Application code consumes the schema and never owns runtime DDL."""
    source = ORDER_REPOSITORY.read_text(encoding="utf-8")

    assert "create_all(" not in source
    assert "CREATE TABLE" not in source.upper()
    assert "0004_order_insight_action_v1" in migration_names()


def test_order_migration_is_additive_owner_after_control_approval() -> None:
    """Order facts add one linear owner revision without taking Runtime ownership."""
    source = ORDER_MIGRATION.read_text(encoding="utf-8")

    assert 'revision = "0004_order_insight_action_v1"' in source
    assert 'down_revision = "0003b_control_approval_owner_v1"' in source
    for table in (
        "orders",
        "order_source_snapshots",
        "order_evidence_links",
        "order_action_requests",
        "order_action_effects",
    ):
        assert f'"{table}"' in source
    assert "ALTER TABLE public.{table} ENABLE ROW LEVEL SECURITY" in source
    assert "ALTER TABLE public.{table} FORCE ROW LEVEL SECURITY" in source

    assert "uq_order_snapshot_source_version" in source
    assert "uq_order_action_effect_run_idempotency" in source
    for shared_authority in (
        "employee_versions",
        "employee_assignments",
        "employee_runs",
        "execution_leases",
        "approval_records",
        "artifacts",
    ):
        assert f'op.create_table("{shared_authority}"' not in source


def test_mvp_postgres_runner_passes_its_isolated_url_to_alembic() -> None:
    """The live runner must not silently fall back to alembic.ini's developer URL."""
    source = MVP_POSTGRES_RUNNER.read_text(encoding="utf-8")

    assert "$taskAlembicIni" in source
    assert "$migrationTarget = 'head'" in source
    assert "-c $taskAlembicIni upgrade $migrationTarget" in source
    assert "if ($LASTEXITCODE -eq 0)" in source


def test_order_migration_is_owned_by_the_mvp1_story_everywhere() -> None:
    """The order schema belongs to the Sprint 1.3 MVP outcome, not Sprint 1.2."""
    migration_chain = MIGRATION_CHAIN.read_text(encoding="utf-8")
    pi_1 = PI_1.read_text(encoding="utf-8")
    sprint_1_3 = SPRINT_1_3.read_text(encoding="utf-8")

    assert '"revision": "0004_order_insight_action_v1"' in migration_chain
    revision_tail = migration_chain.split('"revision": "0004_order_insight_action_v1"', 1)[1]
    assert '"owner_story": "STORY-1.3-02"' in revision_tail.split('"revision": "0005_', 1)[0]
    assert "owner=STORY-1.3-02" in pi_1
    assert "0004_order_insight_action_v1" in sprint_1_3


def test_order_schema_is_inactive_until_runtime_owns_effect_and_approval_writes() -> None:
    """0004 may record references, but cannot invent an action/effect authority."""
    source = ORDER_MIGRATION.read_text(encoding="utf-8")

    assert "terminal_outcome IN ('SUCCEEDED','FAILED','COMPENSATED')" in source
    assert "'PENDING'" not in source
    assert "'INDETERMINATE'" not in source
    assert "GRANT SELECT ON TABLE public.{table} TO {ORDER_APP_ROLE}" in source
    assert "GRANT EXECUTE ON FUNCTION public.runtime_current_tenant(), public.runtime_current_principal()" in source
    assert "GRANT SELECT, INSERT ON TABLE public.{table} TO {ORDER_APP_ROLE}" not in source
    assert "public.runtime_current_tenant()" in source
    assert "public.runtime_context_authorized()" in source
    assert "order facts prevent destructive downgrade" in source


def test_postgres_runner_selects_a_unique_loopback_port() -> None:
    """Parallel runners cannot collide with a developer or sibling service."""
    compose = (BACKEND_ROOT / "docker-compose.test-postgres.yml").read_text(encoding="utf-8")
    source = MVP_POSTGRES_RUNNER.read_text(encoding="utf-8")

    assert "${MVP_POSTGRES_BIND_PORT:-55432}:5432" in compose
    assert "Get-FreeLoopbackPort" in source
    assert "MVP_POSTGRES_BIND_PORT" in source
    assert "$taskStarted = $true" in source
    assert "$taskNetwork" in source
    assert "test temporary output was not removed" in source


def test_order_plan_uses_one_snapshot_name_and_documents_reference_projection() -> None:
    """MVP1 cannot imply a second business-order authority through table names."""
    plan = (PROJECT_ROOT / "docs" / "superpowers" / "plans" / "2026-09-01-mvp-01-order-insight-action.md").read_text(encoding="utf-8")
    brief = (PROJECT_ROOT / ".superpowers" / "sdd" / "2026-09-01-mvp-01-order-insight-action" / "task-2-brief.md").read_text(encoding="utf-8")

    assert "`order_snapshots`" not in plan
    assert "`order_snapshots`" not in brief
    assert "external order reference projection" in plan
    assert "external order reference projection" in brief


def test_mvp_postgres_runner_refuses_an_unexpected_alembic_template() -> None:
    """A template drift cannot send a disposable migration to the default URL."""
    source = MVP_POSTGRES_RUNNER.read_text(encoding="utf-8")

    assert "script_location template did not match exactly once" in source
    assert "sqlalchemy.url template did not match exactly once" in source
    assert "rendered Alembic configuration does not contain the isolated URL" in source


def test_mvp_postgres_runner_retries_database_readiness_and_handles_empty_cleanup() -> None:
    """A healthy container is not yet proof that its named database accepts SQL."""
    source = MVP_POSTGRES_RUNNER.read_text(encoding="utf-8")

    assert "function Invoke-PostgresSql" in source
    assert "$taskDeadline" in source
    assert "docker container ls --all" in source
    assert "$remainingContainers = @(" in source
    assert ".Trim()" not in source.split("$remainingContainers", 1)[1].split("Pop-Location", 1)[0]
