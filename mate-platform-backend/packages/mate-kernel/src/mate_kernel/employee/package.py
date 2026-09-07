"""Fail-closed contracts for declarative EmployeePackage and host evidence.

This module deliberately does not pull from OCI, call Cosign, install a
package, or drive a host.  Those provider and host operations remain owned by
their later adapters.  It only validates immutable, declarative inputs before
such adapters may consume them.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Literal, Self, cast

from pydantic import Field, ValidationError, field_validator, model_validator

from mate_kernel.artifact.contracts import (
    Digest,
    DigestBoundContract,
    FrozenJsonDict,
    ImmutableContract,
    NonEmptyString,
)
from mate_kernel.runtime.contracts import HostId

PackageEntryKind = Literal["metadata", "prompt", "schema", "template", "static", "policy"]
CapabilityKind = Literal["file", "network", "process"]
CapabilityStatus = Literal["verified", "unsupported", "not_exercised"]
HOST_CAPABILITY_MATRIX: tuple[str, ...] = (
    "skills",
    "mcp",
    "tool_refresh",
    "oauth_or_headers",
    "structured_content",
    "artifact_link",
    "mcp_apps",
    "resume",
)

_DIGEST_RE = re.compile(r"^[a-f0-9]{64}$")
_FORBIDDEN_KEYS = frozenset(
    {
        "install",
        "install_hook",
        "install_hooks",
        "post_install",
        "pre_install",
        "postinstall",
        "preinstall",
    }
)
_FORBIDDEN_ENTRY_KINDS = frozenset({"binary", "executable", "script", "command"})


class PackagePolicyViolation(ValueError):
    """A package violates the declarative EmployeePackage policy."""

    def __init__(self, code: str, detail: str = "") -> None:
        self.code = code
        suffix = f": {detail}" if detail else ""
        super().__init__(f"{code}{suffix}")


class CapabilityEvidenceViolation(ValueError):
    """Host capability evidence is malformed or not integrity-bound."""

    def __init__(self, code: str, detail: str = "") -> None:
        self.code = code
        suffix = f": {detail}" if detail else ""
        super().__init__(f"{code}{suffix}")


class PackageDependency(ImmutableContract):
    """A dependency pinned to one immutable content Digest."""

    name: NonEmptyString
    digest: Digest


class PackageCapabilityRef(ImmutableContract):
    kind: CapabilityKind
    name: NonEmptyString


class PackageCapabilities(ImmutableContract):
    """Declared file, network, and process capability names."""

    file: tuple[NonEmptyString, ...]
    network: tuple[NonEmptyString, ...]
    process: tuple[NonEmptyString, ...]

    @model_validator(mode="after")
    def _reject_duplicates(self) -> Self:
        for kind in ("file", "network", "process"):
            values = tuple(getattr(self, kind))
            if len(values) != len(set(values)):
                raise ValueError(f"duplicate declared {kind} capability")
        return self


class PackageEntry(ImmutableContract):
    path: NonEmptyString
    kind: PackageEntryKind
    capabilities: tuple[PackageCapabilityRef, ...]

    @field_validator("path")
    @classmethod
    def _validate_relative_path(cls, value: str) -> str:
        normalized = value.replace("\\", "/")
        parts = normalized.split("/")
        if (
            "\\" in value
            or
            normalized.startswith("/")
            or any(part in {"", ".", ".."} for part in parts)
            or "\x00" in value
        ):
            raise ValueError("package entry path must be a relative normalized path")
        return normalized


class EmployeePackageV1(DigestBoundContract[Literal["1.0"]]):
    """Immutable declaration containing no automatically executable content."""

    digest_object_type = "employee-package"

    schema_version: Literal["1.0"] = "1.0"
    package_key: NonEmptyString
    version: NonEmptyString
    digest: Digest
    entries: tuple[PackageEntry, ...] = Field(min_length=1)
    dependencies: tuple[PackageDependency, ...] = ()
    capabilities: PackageCapabilities

    def digest_payload(self) -> dict[str, object]:
        return {
            "package_key": self.package_key,
            "version": self.version,
            "entries": [entry.model_dump(mode="json") for entry in self.entries],
            "dependencies": [
                dependency.model_dump(mode="json") for dependency in self.dependencies
            ],
            "capabilities": self.capabilities.model_dump(mode="json"),
        }

    @model_validator(mode="after")
    def _entries_only_use_declared_capabilities(self) -> Self:
        paths = tuple(entry.path for entry in self.entries)
        if len(paths) != len(set(paths)):
            raise ValueError("ENTRY_PATH_DUPLICATE: package paths must be unique")
        declared = {
            (kind, name)
            for kind in ("file", "network", "process")
            for name in getattr(self.capabilities, kind)
        }
        for entry in self.entries:
            for capability in entry.capabilities:
                if (capability.kind, capability.name) not in declared:
                    raise ValueError(
                        f"CAPABILITY_NOT_DECLARED: {capability.kind}:{capability.name}"
                    )
        return self


class HostCapabilityEvidenceV1(DigestBoundContract[Literal["1.0"]]):
    """Digest-bound evidence for one host/version capability observation."""

    digest_object_type = "host-capability-evidence"

    schema_version: Literal["1.0"] = "1.0"
    host: HostId
    host_version: NonEmptyString
    connector_version: NonEmptyString
    captured_at: datetime
    configuration_digest: Digest
    capabilities: dict[NonEmptyString, CapabilityStatus] = Field(min_length=1)
    known_limitations: tuple[NonEmptyString, ...] = ()
    digest: Digest

    @field_validator("captured_at")
    @classmethod
    def _normalize_captured_at(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("captured_at must include a timezone")
        return value.astimezone(UTC)

    @field_validator("capabilities", mode="after")
    @classmethod
    def _freeze_capabilities(
        cls, value: dict[str, CapabilityStatus]
    ) -> dict[str, CapabilityStatus]:
        if not all(key.strip() for key in value):
            raise ValueError("capability names must be non-empty")
        return cast(
            dict[str, CapabilityStatus],
            FrozenJsonDict(cast(Mapping[str, object], value)),
        )

    @model_validator(mode="after")
    def _require_limitation_for_unexercised(self) -> Self:
        expected = set(HOST_CAPABILITY_MATRIX)
        actual = set(self.capabilities)
        if actual != expected:
            missing = ",".join(sorted(expected - actual))
            extra = ",".join(sorted(actual - expected))
            raise ValueError(
                f"CAPABILITY_MATRIX_INVALID: missing={missing}; extra={extra}"
            )
        if "not_exercised" in self.capabilities.values() and not self.known_limitations:
            raise ValueError(
                "NOT_EXERCISED capability evidence requires known_limitations"
            )
        return self

    def digest_payload(self) -> dict[str, object]:
        return {
            "host": self.host,
            "host_version": self.host_version,
            "connector_version": self.connector_version,
            "captured_at": self.captured_at,
            "configuration_digest": self.configuration_digest,
            "capabilities": dict(self.capabilities),
            "known_limitations": list(self.known_limitations),
        }


def _assert_mapping(value: object, *, code: str) -> Mapping[str, object]:
    if not isinstance(value, Mapping) or not all(
        isinstance(key, str) for key in value
    ):
        raise PackagePolicyViolation(code, "expected an object with string keys")
    return cast(Mapping[str, object], value)


def _reject_forbidden_keys(value: object) -> None:
    if isinstance(value, Mapping):
        for key, child in value.items():
            if (
                isinstance(key, str)
                and _normalize_policy_key(key) in _FORBIDDEN_KEYS
            ):
                raise PackagePolicyViolation("INSTALL_HOOK_FORBIDDEN", key)
            _reject_forbidden_keys(child)
    elif isinstance(value, (list, tuple)):
        for child in value:
            _reject_forbidden_keys(child)


def _normalize_policy_key(value: str) -> str:
    """Normalize snake, kebab, and camel policy keys before deny-listing."""

    return re.sub(r"(?<!^)(?=[A-Z])", "_", value).lower().replace("-", "_")


def _preflight_package_policy(value: Mapping[str, object]) -> None:
    _reject_forbidden_keys(value)
    entries = value.get("entries")
    if not isinstance(entries, (list, tuple)):
        return
    seen_paths: set[str] = set()
    for entry in entries:
        if not isinstance(entry, Mapping):
            continue
        path = entry.get("path")
        if isinstance(path, str):
            normalized = path.replace("\\", "/")
            parts = normalized.split("/")
            if (
                "\\" in path
                or
                normalized.startswith("/")
                or any(part in {"", ".", ".."} for part in parts)
                or "\x00" in path
            ):
                raise PackagePolicyViolation("ENTRY_PATH_INVALID")
            if normalized in seen_paths:
                raise PackagePolicyViolation("ENTRY_PATH_DUPLICATE", normalized)
            seen_paths.add(normalized)
        kind = entry.get("kind")
        if entry.get("executable") is True or (
            isinstance(kind, str) and kind.lower() in _FORBIDDEN_ENTRY_KINDS
        ):
            raise PackagePolicyViolation("EXECUTABLE_ENTRY_FORBIDDEN")
    dependencies = value.get("dependencies")
    if not isinstance(dependencies, (list, tuple)):
        return
    for dependency in dependencies:
        if not isinstance(dependency, Mapping):
            raise PackagePolicyViolation("DEPENDENCY_NOT_PINNED")
        digest = dependency.get("digest")
        if (
            not isinstance(digest, str)
            or _DIGEST_RE.fullmatch(digest) is None
            or any(key in dependency for key in ("ref", "tag", "version", "range"))
        ):
            raise PackagePolicyViolation("DEPENDENCY_NOT_PINNED")


def validate_employee_package(value: Mapping[str, object]) -> EmployeePackageV1:
    """Validate one declarative package and fail closed on policy violations."""

    raw = _assert_mapping(value, code="PACKAGE_SCHEMA_INVALID")
    _preflight_package_policy(raw)
    try:
        return EmployeePackageV1.model_validate(raw)
    except ValidationError as exc:
        detail = str(exc.errors()[0].get("msg", "invalid package"))
        for code in ("CAPABILITY_NOT_DECLARED", "ENTRY_PATH_DUPLICATE"):
            if code in detail:
                raise PackagePolicyViolation(code, detail) from exc
        raise PackagePolicyViolation("PACKAGE_SCHEMA_INVALID", detail) from exc


def load_capability_evidence(value: Mapping[str, object]) -> HostCapabilityEvidenceV1:
    """Load only digest-bound, canonical host evidence; never probe a host."""

    if not isinstance(value, Mapping):
        raise CapabilityEvidenceViolation("EVIDENCE_SCHEMA_INVALID")
    try:
        return HostCapabilityEvidenceV1.model_validate(value)
    except ValidationError as exc:
        detail = str(exc.errors()[0].get("msg", "invalid capability evidence"))
        raise CapabilityEvidenceViolation("EVIDENCE_SCHEMA_INVALID", detail) from exc


__all__ = [
    "HOST_CAPABILITY_MATRIX",
    "CapabilityEvidenceViolation",
    "EmployeePackageV1",
    "HostCapabilityEvidenceV1",
    "PackagePolicyViolation",
    "load_capability_evidence",
    "validate_employee_package",
]
