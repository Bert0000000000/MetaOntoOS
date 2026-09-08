"""Static safety checks for the disposable Sprint 1.2 Runtime runner."""

from __future__ import annotations

from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[3]
RUNNER = PROJECT_ROOT / "scripts" / "run-sprint12-runtime-e2e.ps1"


def test_runtime_runner_uses_a_unique_compose_project() -> None:
    source = RUNNER.read_text(encoding="utf-8")

    assert "[guid]::NewGuid().ToString('N')" in source
    assert "$project = \"metaplatform-ontology-sprint12-runtime-$taskSuffix\"" in source


def test_runtime_runner_cleans_profile_resources_on_startup_failure() -> None:
    source = RUNNER.read_text(encoding="utf-8")

    assert "try {" in source
    assert '"--profile", "sprint12-runtime", "down", "--volumes", "--remove-orphans"' in source


def test_runtime_runner_waits_for_api_health_before_http_e2e() -> None:
    source = RUNNER.read_text(encoding="utf-8")

    assert "function Wait-ComposeServiceHealthy" in source
    assert '"inspect", "--format", "{{.State.Health.Status}}"' in source
    assert "$status -eq 'healthy'" in source
    assert "Wait-ComposeServiceHealthy -Service 'runtime-api'" in source


def test_runtime_runner_keeps_api_readiness_failure_inside_cleanup_scope() -> None:
    source = RUNNER.read_text(encoding="utf-8")

    wait_call = source.index("Wait-ComposeServiceHealthy -Service 'runtime-api'")
    cleanup_scope = source.index("finally {")
    assert wait_call > source.index("try {")
    assert cleanup_scope > wait_call


def test_runtime_runner_builds_local_image_before_compose_start() -> None:
    source = RUNNER.read_text(encoding="utf-8")

    # Image-only Compose services must not ask a registry for the disposable
    # local tag before the image build has completed.  The runner owns one
    # explicit build, then starts the dependency graph without another build
    # or pull phase.
    assert '"build", "--file"' in source
    assert '$runtimeImage = "metaplatform-ontology-sprint12-runtime:local"' in source
    assert '"--tag", $runtimeImage' in source
    assert '"up", "-d", "--no-build"' in source
