"""Static safety checks for disposable Sprint 1.2 Runtime database readiness."""

from __future__ import annotations

from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[3]
COMPOSE = PROJECT_ROOT / "docker-compose.sprint-1.2-runtime.yml"


def test_runtime_db_healthcheck_waits_for_database_and_login_roles() -> None:
    source = COMPOSE.read_text(encoding="utf-8")

    # pg_isready alone can report success while the postgres entrypoint is
    # still creating the target database and disposable login roles.  The
    # dependent migration must not race that initialization window.
    assert (
        'pg_isready -U meta -d metaplatform_runtime && '
        'psql -v ON_ERROR_STOP=1 -U meta -d metaplatform_runtime -Atqc' in source
    )
    assert "runtime_api" in source
    assert "projection_owner_api" in source


def test_runtime_db_healthcheck_tolerates_disposable_build_load() -> None:
    source = COMPOSE.read_text(encoding="utf-8")

    # The runner builds the Runtime image while postgres initializes.  Keep a
    # bounded five-minute readiness window so transient host I/O/CPU pressure
    # does not make a valid disposable database permanently unhealthy.
    assert "retries: 90" in source
    assert "start_period: 10s" in source


def test_runtime_services_share_one_built_image() -> None:
    source = COMPOSE.read_text(encoding="utf-8")

    # The migration, seed and API processes are the same packaged Runtime
    # image.  Building the Dockerfile independently for each service creates
    # concurrent BuildKit exports and can stall a disposable launch on a
    # resource-constrained developer host.
    assert source.count("image: metaplatform-ontology-sprint12-runtime:local") == 4
    assert source.count("dockerfile: mate-platform-backend/services/runtime/Dockerfile") == 1
    assert source.count("    build:\n") == 1
    assert "runtime-image:" in source
    assert "runtime-image:\n        condition: service_completed_successfully" in source


def test_runtime_image_build_has_bounded_dependency_install() -> None:
    dockerfile = (PROJECT_ROOT / "mate-platform-backend/services/runtime/Dockerfile").read_text(
        encoding="utf-8"
    )

    assert "--default-timeout=30" in dockerfile
    assert "--retries=2" in dockerfile


def test_runtime_build_context_excludes_non_runtime_artifacts() -> None:
    dockerignore = (PROJECT_ROOT / ".dockerignore").read_text(encoding="utf-8")

    for entry in (".git", ".superpowers", "metaplatform-frontend/dist", "**/__pycache__"):
        assert entry in dockerignore
