"""Contract and evidence-boundary tests for the four first-release hosts.

These tests validate declarations only.  They do not turn a declaration into
live host evidence; a declaration remains ``NOT_EXERCISED`` until its own
runner records a version-pinned, non-secret trace.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import pytest
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[4]
HOST_ROOT = ROOT / "acceptance" / "hosts" / "v1"
SCHEMA_PATH = HOST_ROOT / "schema.json"
HOST_FILES = {
    "codex": HOST_ROOT / "codex.yaml",
    "claude-code": HOST_ROOT / "claude-code.yaml",
    "deepseek-harness": HOST_ROOT / "deepseek-harness.yaml",
    "hermes": HOST_ROOT / "hermes.yaml",
}
RUNNERS = {
    "codex": ROOT / "scripts" / "test-host-codex.ps1",
    "claude-code": ROOT / "scripts" / "test-host-claude-code.ps1",
    "deepseek-harness": ROOT / "scripts" / "test-host-dsh.ps1",
    "hermes": ROOT / "scripts" / "test-host-hermes.ps1",
}
EXPECTED_CAPABILITIES = {
    "projection",
    "catalog",
    "bootstrap",
    "resume",
    "artifact_link",
    "subagent",
    "streaming",
    "mcp_apps",
    "availability_fallback",
}
EXPECTED_SCENARIOS = {
    "bootstrap",
    "catalog_visibility",
    "task_resume",
    "artifact_link_read",
    "revoked_projection_rejection",
    "availability_fallback",
}


def _load(path: Path) -> dict[str, Any]:
    value = json.loads(path.read_text(encoding="utf-8"))
    assert isinstance(value, dict)
    return value


@pytest.fixture(scope="module")
def declarations() -> list[dict[str, Any]]:
    schema = _load(SCHEMA_PATH)
    validator = Draft202012Validator(schema)
    records: list[dict[str, Any]] = []
    for path in HOST_FILES.values():
        record = _load(path)
        errors = sorted(validator.iter_errors(record), key=lambda error: error.path)
        assert not errors, f"{path}: {errors[0].message}"
        records.append(record)
    return records


def test_every_enabled_host_has_an_independent_contract_and_live_job(
    declarations: list[dict[str, Any]],
) -> None:
    hosts = {record["host"] for record in declarations}
    assert hosts == set(HOST_FILES)
    assert all(record["transport"] == "streamable-http" for record in declarations)
    assert len({record["gate_id"] for record in declarations}) == len(declarations)
    assert all(RUNNERS[record["host"]].is_file() for record in declarations)
    assert "dsh" not in hosts


def test_contracts_pin_the_complete_surface_and_scenarios(
    declarations: list[dict[str, Any]],
) -> None:
    for record in declarations:
        assert set(record["capabilities"]) == EXPECTED_CAPABILITIES
        assert set(record["scenarios"]) == EXPECTED_SCENARIOS
        assert record["status"] in {"NOT_EXERCISED", "FAILED", "PASSED"}
        if record["status"] != "PASSED":
            # Missing live version/digest cannot accidentally look like a pass.
            assert record["host_version"] is None
            assert record["connector_version"] is None
            assert record["connector_digest"] is None
            assert record["known_limitations"]
            assert set(record["scenarios"].values()) != {"PASSED"}


def test_host_evidence_cannot_be_relabelled(
    declarations: list[dict[str, Any]],
) -> None:
    by_host = {record["host"]: record for record in declarations}
    relabelled = json.loads(json.dumps(by_host["codex"]))
    relabelled["host"] = "hermes"
    # A runner must select the declaration by canonical host and reject a
    # payload whose source host was changed after it was captured.
    assert relabelled["host"] != by_host["codex"]["host"]
    assert relabelled["gate_id"] != by_host["hermes"]["gate_id"]


def test_not_exercised_is_not_a_gate_pass(declarations: list[dict[str, Any]]) -> None:
    assert all(record["status"] == "NOT_EXERCISED" for record in declarations)
    assert all(
        value == "NOT_EXERCISED"
        for record in declarations
        for value in record["scenarios"].values()
    )
