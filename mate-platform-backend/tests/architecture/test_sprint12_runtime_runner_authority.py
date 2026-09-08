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
    assert "--profile sprint12-runtime down --volumes --remove-orphans" in source
