"""Source-only tests for the declarative EmployeePackage and host evidence boundary."""

from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator
from pydantic import ValidationError

PACKAGE_SOURCE = Path(__file__).resolve().parents[1] / "src"
if str(PACKAGE_SOURCE) not in sys.path:
    sys.path.insert(0, str(PACKAGE_SOURCE))

from mate_kernel.artifact.contracts import canonical_content_digest
from mate_kernel.employee.package import (
    CapabilityEvidenceViolation,
    PackagePolicyViolation,
    load_capability_evidence,
    validate_employee_package,
)

DIGEST = "a" * 64
CAPABILITY_DIGEST = "b" * 64


def _package(**overrides: object) -> dict[str, object]:
    value: dict[str, object] = {
        "schema_version": "1.0",
        "package_key": "order-collector",
        "version": "1.0.0",
        "digest": DIGEST,
        "entries": [
            {"path": "employee.yaml", "kind": "metadata"},
            {"path": "skills/order-review.md", "kind": "prompt"},
            {"path": "outputs/order.schema.json", "kind": "schema"},
        ],
        "dependencies": [],
        "capabilities": {"file": [], "network": [], "process": []},
    }
    value.update(overrides)
    normalized_entries = []
    for entry in value["entries"]:  # type: ignore[union-attr]
        normalized = dict(entry)  # type: ignore[arg-type]
        normalized.setdefault("capabilities", [])
        normalized_entries.append(normalized)
    value["entries"] = normalized_entries
    payload = dict(value)
    payload.pop("digest", None)
    payload.pop("schema_version", None)
    value["digest"] = canonical_content_digest("employee-package", "1.0", payload)
    return value


def _evidence(**overrides: object) -> dict[str, object]:
    value: dict[str, object] = {
        "schema_version": "1.0",
        "host": "codex",
        "host_version": "1.0.0",
        "connector_version": "1.0.0",
        "captured_at": "2026-09-07T00:00:00Z",
        "configuration_digest": CAPABILITY_DIGEST,
        "capabilities": {
            "skills": "not_exercised",
            "mcp": "verified",
            "tool_refresh": "unsupported",
            "oauth_or_headers": "not_exercised",
            "structured_content": "not_exercised",
            "artifact_link": "not_exercised",
            "mcp_apps": "not_exercised",
            "resume": "not_exercised",
        },
        "known_limitations": ["live host adapter not exercised"],
    }
    payload = dict(value)
    payload.update(overrides)
    payload.pop("schema_version", None)
    payload.pop("digest", None)
    value.update(overrides)
    value["digest"] = canonical_content_digest(
        "host-capability-evidence", "1.0", payload
    )
    return value


def test_valid_declarative_employee_package_is_loaded() -> None:
    package = validate_employee_package(_package())

    assert package.package_key == "order-collector"
    assert package.entries[0].kind == "metadata"
    assert package.entries[0].path == "employee.yaml"


@pytest.mark.parametrize(
    "field",
    ["install_hooks", "post_install", "pre_install", "installHooks", "postInstall"],
)
def test_employee_package_rejects_install_hooks(field: str) -> None:
    with pytest.raises(PackagePolicyViolation, match="INSTALL_HOOK_FORBIDDEN"):
        validate_employee_package(_package(**{field: ["echo unsafe"]}))


@pytest.mark.parametrize(
    "entry",
    [
        {"path": "bin/run", "kind": "executable"},
        {"path": "scripts/run.sh", "kind": "script"},
        {"path": "bin/run", "kind": "static", "executable": True},
    ],
)
def test_employee_package_rejects_executable_entries(entry: dict[str, object]) -> None:
    with pytest.raises(PackagePolicyViolation, match="EXECUTABLE_ENTRY_FORBIDDEN"):
        validate_employee_package(_package(entries=[entry]))


@pytest.mark.parametrize(
    "dependency",
    [
        {"name": "shared-prompts", "version": "^1.0"},
        {"name": "shared-prompts", "ref": "latest"},
        {"name": "shared-prompts", "digest": "latest"},
    ],
)
def test_employee_package_rejects_floating_dependencies(
    dependency: dict[str, object],
) -> None:
    with pytest.raises(PackagePolicyViolation, match="DEPENDENCY_NOT_PINNED"):
        validate_employee_package(_package(dependencies=[dependency]))


def test_employee_package_rejects_undeclared_capability() -> None:
    entry = {
        "path": "skills/order-review.md",
        "kind": "prompt",
        "capabilities": [{"kind": "network", "name": "api.example"}],
    }
    with pytest.raises(PackagePolicyViolation, match="CAPABILITY_NOT_DECLARED"):
        validate_employee_package(_package(entries=[entry]))


def test_employee_package_accepts_explicitly_declared_capability() -> None:
    entry = {
        "path": "skills/order-review.md",
        "kind": "prompt",
        "capabilities": [{"kind": "network", "name": "api.example"}],
    }
    package = validate_employee_package(
        _package(
            entries=[entry],
            capabilities={"file": [], "network": ["api.example"], "process": []},
        )
    )

    assert package.capabilities.network == ("api.example",)


def test_employee_package_rejects_path_traversal() -> None:
    with pytest.raises(PackagePolicyViolation, match="ENTRY_PATH_INVALID"):
        validate_employee_package(
            _package(entries=[{"path": "../secrets.txt", "kind": "static"}])
        )


def test_employee_package_rejects_backslash_path() -> None:
    with pytest.raises(PackagePolicyViolation, match="ENTRY_PATH_INVALID"):
        validate_employee_package(
            _package(entries=[{"path": "skills\\unsafe.md", "kind": "static"}])
        )


def test_employee_package_rejects_duplicate_entry_path() -> None:
    entries = [
        {"path": "employee.yaml", "kind": "metadata"},
        {"path": "employee.yaml", "kind": "static"},
    ]
    with pytest.raises(PackagePolicyViolation, match="ENTRY_PATH_DUPLICATE"):
        validate_employee_package(_package(entries=entries))


def test_employee_package_requires_entry_capabilities_field() -> None:
    raw = _package()
    raw["entries"] = [{"path": "employee.yaml", "kind": "metadata"}]
    payload = dict(raw)
    payload["entries"] = [{"path": "employee.yaml", "kind": "metadata", "capabilities": []}]
    payload.pop("digest", None)
    payload.pop("schema_version", None)
    raw["digest"] = canonical_content_digest("employee-package", "1.0", payload)
    with pytest.raises(PackagePolicyViolation, match="PACKAGE_SCHEMA_INVALID"):
        validate_employee_package(raw)


@pytest.mark.parametrize("path", ["../secrets.txt", "a/../b", "./entry", "a//b"])
def test_employee_package_json_schema_rejects_non_normalized_path(path: str) -> None:
    schema_path = (
        Path(__file__).resolve().parents[3]
        / "contracts"
        / "jsonschema"
        / "employee-package-v1.schema.json"
    )
    schema = json.loads(schema_path.read_text(encoding="utf-8"))

    assert not Draft202012Validator(schema).is_valid(
        _package(entries=[{"path": path, "kind": "static", "capabilities": []}])
    )


@pytest.mark.parametrize("field", ["schema_version", "dependencies"])
def test_employee_package_python_matches_schema_required_fields(field: str) -> None:
    schema_path = (
        Path(__file__).resolve().parents[3]
        / "contracts"
        / "jsonschema"
        / "employee-package-v1.schema.json"
    )
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    raw = _package()
    raw.pop(field)

    with pytest.raises(PackagePolicyViolation, match="PACKAGE_SCHEMA_INVALID"):
        validate_employee_package(raw)
    assert not Draft202012Validator(schema).is_valid(raw)


def test_capability_evidence_accepts_only_canonical_statuses() -> None:
    evidence = load_capability_evidence(_evidence())

    assert evidence.capabilities["mcp"] == "verified"
    assert evidence.capabilities["tool_refresh"] == "unsupported"


@pytest.mark.parametrize("status", ["VERIFIED", "supported", "", "maybe"])
def test_capability_evidence_rejects_unknown_status(status: str) -> None:
    raw = _evidence(capabilities={"mcp": status})
    with pytest.raises((CapabilityEvidenceViolation, ValidationError)):
        load_capability_evidence(raw)


def test_capability_evidence_requires_digest_integrity() -> None:
    raw = _evidence()
    raw["digest"] = "c" * 64

    with pytest.raises((CapabilityEvidenceViolation, ValidationError)):
        load_capability_evidence(raw)


def test_capability_evidence_requires_aware_timestamp() -> None:
    raw = _evidence(captured_at="2026-09-07T00:00:00")

    with pytest.raises((CapabilityEvidenceViolation, ValidationError)):
        load_capability_evidence(raw)


def test_capability_evidence_rejects_noncanonical_host_alias() -> None:
    with pytest.raises((CapabilityEvidenceViolation, ValidationError)):
        load_capability_evidence(_evidence(host="dsh"))


def test_capability_evidence_requires_the_complete_host_matrix() -> None:
    raw = _evidence()
    capabilities = dict(raw["capabilities"])  # type: ignore[arg-type]
    del capabilities["resume"]
    raw["capabilities"] = capabilities

    with pytest.raises(CapabilityEvidenceViolation, match="EVIDENCE_SCHEMA_INVALID"):
        load_capability_evidence(raw)


def test_capability_evidence_json_schema_requires_the_complete_host_matrix() -> None:
    schema_path = (
        Path(__file__).resolve().parents[3]
        / "contracts"
        / "jsonschema"
        / "host-capability-evidence-v1.schema.json"
    )
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    raw = _evidence()
    capabilities = dict(raw["capabilities"])  # type: ignore[arg-type]
    del capabilities["resume"]
    raw["capabilities"] = capabilities

    assert not Draft202012Validator(schema).is_valid(raw)


@pytest.mark.parametrize("field", ["schema_version", "known_limitations"])
def test_capability_evidence_python_matches_schema_required_fields(field: str) -> None:
    schema_path = (
        Path(__file__).resolve().parents[3]
        / "contracts"
        / "jsonschema"
        / "host-capability-evidence-v1.schema.json"
    )
    schema = json.loads(schema_path.read_text(encoding="utf-8"))
    raw = _evidence(
        capabilities={
            "skills": "verified",
            "mcp": "verified",
            "tool_refresh": "verified",
            "oauth_or_headers": "verified",
            "structured_content": "verified",
            "artifact_link": "verified",
            "mcp_apps": "verified",
            "resume": "verified",
        },
        known_limitations=[],
    )
    raw.pop(field)

    with pytest.raises(CapabilityEvidenceViolation, match="EVIDENCE_SCHEMA_INVALID"):
        load_capability_evidence(raw)
    assert not Draft202012Validator(schema).is_valid(raw)
