"""Contract tests for the Sprint 0.2 canonical migration bootstrap."""

from __future__ import annotations

import json
import os
import runpy
import subprocess
import sys
from pathlib import Path

import pytest

PROJECT_ROOT = Path(__file__).resolve().parents[3]
BACKEND_ROOT = PROJECT_ROOT / "mate-platform-backend"
PACKAGE_ROOT = BACKEND_ROOT / "packages" / "mate-tech-db" / "src"
sys.path.insert(0, str(PACKAGE_ROOT))

from mate_tech_db.migration_contracts import (
    FOUNDATION_DOWN_REVISION,
    FOUNDATION_OBJECTS,
    FOUNDATION_REVISION,
)

EXPECTED_FOUNDATION_OBJECTS = (
    "platform_tenants",
    "platform_subjects",
    "policy_watermarks",
    "audit_events",
    "outbox_events",
    "migration_receipts",
)
VALIDATOR = PROJECT_ROOT / "scripts" / "validate-migration-chain.ps1"
CANONICAL_CHAIN = (
    PROJECT_ROOT / "acceptance" / "release" / "v1" / "migration-chain.yaml"
)


def run_validator(chain: Path, project_root: Path) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            "pwsh",
            "-NoProfile",
            "-File",
            str(VALIDATOR),
            "-Chain",
            str(chain),
            "-ProjectRoot",
            str(project_root),
        ],
        check=False,
        text=True,
        capture_output=True,
        env={**os.environ, "NO_COLOR": "1"},
    )


def copy_chain_fixture(tmp_path: Path) -> tuple[Path, dict[str, object]]:
    fixture = tmp_path / "migration-chain.json"
    chain = json.loads(CANONICAL_CHAIN.read_text(encoding="utf-8"))
    fixture.write_text(json.dumps(chain), encoding="utf-8")
    return fixture, chain


def write_chain(chain_path: Path, chain: dict[str, object]) -> None:
    chain_path.write_text(json.dumps(chain), encoding="utf-8")


def assert_failure(result: subprocess.CompletedProcess[str], code: str) -> None:
    assert result.returncode == 1, result.stdout + result.stderr
    assert result.stdout.strip().splitlines()[0] == code


def write_revision_sources(fixture_root: Path, chain: dict[str, object]) -> None:
    """Create a complete, metadata-correct Alembic source set for a chain fixture."""
    source_root = fixture_root / "mate-platform-backend" / "alembic" / "versions"
    source_root.mkdir(parents=True)
    migrations = chain["migrations"]
    assert isinstance(migrations, list)
    for migration in migrations:
        assert isinstance(migration, dict)
        revision = migration["revision"]
        down_revision = migration["down_revision"]
        assert isinstance(revision, str)
        assert isinstance(down_revision, str)
        source_down_revision = (
            "None" if down_revision == "base" else repr(down_revision)
        )
        (source_root / f"{revision}.py").write_text(
            f"revision = {revision!r}\ndown_revision = {source_down_revision}\n",
            encoding="utf-8",
        )


def test_foundation_contract_matches_the_canonical_registry() -> None:
    """A changed revision name, base link, or foundation table breaks the bootstrap."""
    assert FOUNDATION_REVISION == "0001_platform_foundation"
    assert FOUNDATION_DOWN_REVISION == "base"
    assert FOUNDATION_OBJECTS == EXPECTED_FOUNDATION_OBJECTS


def test_foundation_revision_uses_alembic_base_metadata() -> None:
    """Alembic must receive None even though the registry represents base as a string."""
    revision = runpy.run_path(
        BACKEND_ROOT / "alembic" / "versions" / "0001_platform_foundation.py"
    )
    assert revision["down_revision"] is None


def test_canonical_chain_rejects_missing_non_foundation_source(tmp_path: Path) -> None:
    """Every registered revision needs a source, not only the 0001 foundation."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    fixture_root = tmp_path / "project"
    write_revision_sources(fixture_root, chain)
    (
        fixture_root
        / "mate-platform-backend"
        / "alembic"
        / "versions"
        / "0002_control_plane_v1.py"
    ).unlink()
    result = run_validator(chain_path, fixture_root)
    assert_failure(result, "MIGRATION_CHAIN_REVISION_SOURCE_MISSING")


def test_validator_accepts_a_fully_source_backed_chain(tmp_path: Path) -> None:
    """Metadata-correct Alembic sources for the entire registry form a valid chain."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    fixture_root = tmp_path / "project"
    write_revision_sources(fixture_root, chain)
    result = run_validator(chain_path, fixture_root)
    assert result.returncode == 0, result.stdout + result.stderr
    assert result.stdout.strip() == "MIGRATION_CHAIN_VALID"


def test_validator_rejects_a_missing_tail_source_from_an_otherwise_complete_chain(
    tmp_path: Path,
) -> None:
    """The final non-foundation source is required even when every earlier source exists."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    fixture_root = tmp_path / "project"
    write_revision_sources(fixture_root, chain)
    (
        fixture_root
        / "mate-platform-backend"
        / "alembic"
        / "versions"
        / "0014_deployment_operations_v1.py"
    ).unlink()
    assert_failure(
        run_validator(chain_path, fixture_root),
        "MIGRATION_CHAIN_REVISION_SOURCE_MISSING",
    )


def test_validator_rejects_non_foundation_source_metadata_mismatch(
    tmp_path: Path,
) -> None:
    """Each non-foundation source must link to its registry predecessor exactly."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    fixture_root = tmp_path / "project"
    write_revision_sources(fixture_root, chain)
    source = (
        fixture_root
        / "mate-platform-backend"
        / "alembic"
        / "versions"
        / "0002_control_plane_v1.py"
    )
    source.write_text(
        'revision = "0002_control_plane_v1"\ndown_revision = "base"\n',
        encoding="utf-8",
    )
    assert_failure(
        run_validator(chain_path, fixture_root),
        "MIGRATION_CHAIN_REVISION_SOURCE_MISMATCH",
    )


def test_validator_prioritizes_a_later_missing_source_over_earlier_metadata_mismatch(
    tmp_path: Path,
) -> None:
    """Source presence is reported before metadata drift across the entire registry."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    fixture_root = tmp_path / "project"
    write_revision_sources(fixture_root, chain)
    early_source = (
        fixture_root
        / "mate-platform-backend"
        / "alembic"
        / "versions"
        / "0002_control_plane_v1.py"
    )
    early_source.write_text(
        'revision = "0002_control_plane_v1"\ndown_revision = "base"\n',
        encoding="utf-8",
    )
    (
        fixture_root
        / "mate-platform-backend"
        / "alembic"
        / "versions"
        / "0014_deployment_operations_v1.py"
    ).unlink()
    assert_failure(
        run_validator(chain_path, fixture_root),
        "MIGRATION_CHAIN_REVISION_SOURCE_MISSING",
    )


def test_validator_rejects_duplicate_non_foundation_down_revision(
    tmp_path: Path,
) -> None:
    """A second Alembic metadata assignment is invalid for every revision source."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    fixture_root = tmp_path / "project"
    write_revision_sources(fixture_root, chain)
    source = (
        fixture_root
        / "mate-platform-backend"
        / "alembic"
        / "versions"
        / "0002_control_plane_v1.py"
    )
    source.write_text(
        source.read_text(encoding="utf-8")
        + 'down_revision = "0001_platform_foundation"\n',
        encoding="utf-8",
    )
    assert_failure(
        run_validator(chain_path, fixture_root),
        "MIGRATION_CHAIN_REVISION_SOURCE_MISMATCH",
    )


def test_validator_rejects_a_second_head(tmp_path: Path) -> None:
    """A disconnected second migration head breaks deterministic upgrades."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    migrations = chain["migrations"]
    assert isinstance(migrations, list)
    migrations[-1]["down_revision"] = "base"
    write_chain(chain_path, chain)
    assert_failure(
        run_validator(chain_path, PROJECT_ROOT), "MIGRATION_CHAIN_SECOND_HEAD"
    )


def test_validator_rejects_an_unknown_down_revision(tmp_path: Path) -> None:
    """A migration cannot reference a predecessor absent from the registry."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    migrations = chain["migrations"]
    assert isinstance(migrations, list)
    migrations[1]["down_revision"] = "0099_unknown_revision"
    write_chain(chain_path, chain)
    assert_failure(
        run_validator(chain_path, PROJECT_ROOT), "MIGRATION_CHAIN_UNKNOWN_DOWN_REVISION"
    )


def test_validator_rejects_pi_order_inversion(tmp_path: Path) -> None:
    """A migration cannot activate before the PI that introduces it."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    migrations = chain["migrations"]
    assert isinstance(migrations, list)
    migrations[1]["introduced_pi"] = "PI-2"
    migrations[1]["feature_activation_pi"] = "PI-1"
    write_chain(chain_path, chain)
    assert_failure(
        run_validator(chain_path, PROJECT_ROOT), "MIGRATION_CHAIN_PI_ORDER_INVALID"
    )


def test_validator_rejects_missing_foundation_owned_object(tmp_path: Path) -> None:
    """The registry must enumerate every Task 2 foundation table."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    migrations = chain["migrations"]
    assert isinstance(migrations, list)
    migrations[0]["owned_objects"].remove("table:outbox_events")
    write_chain(chain_path, chain)
    assert_failure(
        run_validator(chain_path, PROJECT_ROOT),
        "MIGRATION_CHAIN_FOUNDATION_OBJECTS_INVALID",
    )


def test_validator_rejects_foundation_revision_source_mismatch(tmp_path: Path) -> None:
    """The checked-in Alembic revision metadata must agree with the registry."""
    fixture_root = tmp_path / "project"
    chain_path, chain = copy_chain_fixture(tmp_path)
    write_revision_sources(fixture_root, chain)
    revision_source = (
        fixture_root
        / "mate-platform-backend"
        / "alembic"
        / "versions"
        / "0001_platform_foundation.py"
    )
    revision_source.write_text(
        revision_source.read_text(encoding="utf-8").replace(
            "down_revision = None", 'down_revision = "base"'
        ),
        encoding="utf-8",
    )
    assert_failure(
        run_validator(chain_path, fixture_root),
        "MIGRATION_CHAIN_REVISION_SOURCE_MISMATCH",
    )


def test_validator_rejects_duplicate_revision_assignment_drift(tmp_path: Path) -> None:
    """A duplicate revision assignment must not hide the source's effective metadata."""
    fixture_root = tmp_path / "project"
    chain_path, chain = copy_chain_fixture(tmp_path)
    write_revision_sources(fixture_root, chain)
    revision_source = (
        fixture_root
        / "mate-platform-backend"
        / "alembic"
        / "versions"
        / "0001_platform_foundation.py"
    )
    revision_source.write_text(
        revision_source.read_text(encoding="utf-8")
        + '\nrevision = "0001_effective_drift"\n',
        encoding="utf-8",
    )
    assert_failure(
        run_validator(chain_path, fixture_root),
        "MIGRATION_CHAIN_REVISION_SOURCE_MISMATCH",
    )


def test_validator_rejects_runtime_create_all_in_application_source(
    tmp_path: Path,
) -> None:
    """Runtime application code must never obtain a DDL creation path."""
    fixture_root = tmp_path / "project"
    chain_path, chain = copy_chain_fixture(tmp_path)
    write_revision_sources(fixture_root, chain)
    application_source = (
        fixture_root / "mate-platform-backend" / "packages" / "example.py"
    )
    application_source.parent.mkdir(parents=True)
    application_source.write_text("metadata.create_all(engine)\n", encoding="utf-8")
    assert_failure(
        run_validator(chain_path, fixture_root),
        "MIGRATION_CHAIN_RUNTIME_DDL_PROHIBITED",
    )


def test_validator_rejects_runtime_create_all_outside_the_package_root(
    tmp_path: Path,
) -> None:
    """The DDL ban covers every application source path, not only packages."""
    fixture_root = tmp_path / "project"
    chain_path, chain = copy_chain_fixture(tmp_path)
    write_revision_sources(fixture_root, chain)
    backend_root = fixture_root / "mate-platform-backend"
    backend_root.mkdir(parents=True, exist_ok=True)
    (backend_root / "application.py").write_text(
        "Base.metadata.create_all(engine)\n", encoding="utf-8"
    )
    assert_failure(
        run_validator(chain_path, fixture_root),
        "MIGRATION_CHAIN_RUNTIME_DDL_PROHIBITED",
    )


def test_validator_rejects_runtime_sql_ddl_in_application_source(
    tmp_path: Path,
) -> None:
    """Application code cannot issue direct CREATE TABLE SQL through execute."""
    fixture_root = tmp_path / "project"
    chain_path, chain = copy_chain_fixture(tmp_path)
    write_revision_sources(fixture_root, chain)
    backend_root = fixture_root / "mate-platform-backend"
    backend_root.mkdir(parents=True, exist_ok=True)
    (backend_root / "application.py").write_text(
        'connection.execute(text("CREATE TABLE forbidden_table (id bigint)"))\n',
        encoding="utf-8",
    )
    assert_failure(
        run_validator(chain_path, fixture_root),
        "MIGRATION_CHAIN_RUNTIME_DDL_PROHIBITED",
    )


def test_validator_rejects_variable_carried_runtime_sql_ddl(tmp_path: Path) -> None:
    """A DDL string carried through a variable remains prohibited at execute time."""
    fixture_root = tmp_path / "project"
    chain_path, chain = copy_chain_fixture(tmp_path)
    write_revision_sources(fixture_root, chain)
    backend_root = fixture_root / "mate-platform-backend"
    backend_root.mkdir(parents=True, exist_ok=True)
    (backend_root / "application.py").write_text(
        'ddl_statement = "CREATE TABLE forbidden_table (id bigint)"\n'
        "connection.execute(text(ddl_statement))\n",
        encoding="utf-8",
    )
    assert_failure(
        run_validator(chain_path, fixture_root),
        "MIGRATION_CHAIN_RUNTIME_DDL_PROHIBITED",
    )


@pytest.mark.parametrize(
    "source",
    [
        'connection.execute(text("SELECT id FROM orders WHERE tenant_id = :tenant"), params)\n',
        'statement = "UPDATE orders SET status = :status WHERE tenant_id = :tenant"\nconnection.execute(text(statement), params)\n',
        "connection.execute(select(orders).where(orders.c.tenant_id == tenant))\n",
        "query = select(orders)\nconnection.execute(query)\n",
        '# Never call metadata.create_all(engine) here.\n"""Do not execute CREATE TABLE at runtime."""\n',
    ],
)
def test_validator_allows_non_ddl_runtime_source(tmp_path: Path, source: str) -> None:
    """Ordinary reads/writes, SQL expressions and documentation are not DDL."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    fixture_root = tmp_path / "project"
    write_revision_sources(fixture_root, chain)
    (fixture_root / "mate-platform-backend" / "application.py").write_text(
        source, encoding="utf-8"
    )
    result = run_validator(chain_path, fixture_root)
    assert result.returncode == 0, result.stdout + result.stderr
    assert result.stdout.strip() == "MIGRATION_CHAIN_VALID"


@pytest.mark.parametrize(
    "source",
    [
        'connection.exec_driver_sql("ALTER TABLE orders ADD COLUMN bad int")\n',
        'statement = text("DROP TABLE orders")\nconnection.execute(statement)\n',
        'sql = f"TRUNCATE TABLE {table_name}"\nconnection.execute(text(sql))\n',
        'connection.execute(text("SELECT 1; DROP TABLE orders"))\n',
    ],
)
def test_validator_rejects_runtime_ddl_expression_forms(
    tmp_path: Path, source: str
) -> None:
    """DDL remains prohibited through wrappers, interpolation and multiple statements."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    fixture_root = tmp_path / "project"
    write_revision_sources(fixture_root, chain)
    (fixture_root / "mate-platform-backend" / "application.py").write_text(
        source, encoding="utf-8"
    )
    assert_failure(
        run_validator(chain_path, fixture_root),
        "MIGRATION_CHAIN_RUNTIME_DDL_PROHIBITED",
    )


def test_validator_ignores_installed_dependency_ddl(tmp_path: Path) -> None:
    """A library's schema capability is not an application runtime DDL invocation."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    fixture_root = tmp_path / "project"
    write_revision_sources(fixture_root, chain)
    dependency = (
        fixture_root
        / "mate-platform-backend"
        / ".venv"
        / "Lib"
        / "site-packages"
        / "library.py"
    )
    dependency.parent.mkdir(parents=True)
    dependency.write_text("metadata.create_all(engine)\n", encoding="utf-8")
    result = run_validator(chain_path, fixture_root)
    assert result.returncode == 0, result.stdout + result.stderr


@pytest.mark.parametrize(
    "cache_directory", [".pytest_cache", ".mypy_cache", ".ruff_cache", ".tox", ".nox"]
)
def test_validator_ignores_tool_cache_ddl(tmp_path: Path, cache_directory: str) -> None:
    """Generated tool/cache source does not grant an application a DDL path."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    fixture_root = tmp_path / "project"
    write_revision_sources(fixture_root, chain)
    cached_source = (
        fixture_root / "mate-platform-backend" / cache_directory / "generated.py"
    )
    cached_source.parent.mkdir(parents=True)
    cached_source.write_text("metadata.create_all(engine)\n", encoding="utf-8")
    result = run_validator(chain_path, fixture_root)
    assert result.returncode == 0, result.stdout + result.stderr
    assert result.stdout.strip() == "MIGRATION_CHAIN_VALID"


def test_validator_rejects_a_chain_cycle_disconnected_from_base(tmp_path: Path) -> None:
    """Every canonical revision must reach the base root without revisiting a revision."""
    chain_path, chain = copy_chain_fixture(tmp_path)
    migrations = chain["migrations"]
    assert isinstance(migrations, list)
    migrations[0]["down_revision"] = migrations[1]["revision"]
    write_chain(chain_path, chain)
    assert_failure(
        run_validator(chain_path, PROJECT_ROOT), "MIGRATION_CHAIN_NOT_ROOTED"
    )
