"""TDD coverage for the source-only package trust admission boundary."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

PACKAGE_SOURCE = Path(__file__).resolve().parents[1] / "src"
if str(PACKAGE_SOURCE) not in sys.path:
    sys.path.insert(0, str(PACKAGE_SOURCE))

from mate_kernel.artifact.contracts import canonical_content_digest
from mate_kernel.employee.package import validate_employee_package
from mate_kernel.employee.trust import (
    PackageAdmissionViolation,
    admit_employee_package,
    load_package_signature_evidence,
    load_package_trust_policy,
)

DIGEST = "a" * 64
SIGNATURE_DIGEST = "b" * 64
ROOT_DIGEST = "c" * 64


def _package() -> object:
    raw = {
        "schema_version": "1.0",
        "package_key": "order-collector",
        "version": "1.0.0",
        "entries": [
            {"path": "employee.yaml", "kind": "metadata", "capabilities": []}
        ],
        "dependencies": [],
        "capabilities": {"file": [], "network": [], "process": []},
    }
    raw["digest"] = canonical_content_digest(
        "employee-package",
        "1.0",
        {
            "package_key": raw["package_key"],
            "version": raw["version"],
            "entries": raw["entries"],
            "dependencies": raw["dependencies"],
            "capabilities": raw["capabilities"],
        },
    )
    return validate_employee_package(raw)


def _policy(**overrides: object) -> dict[str, object]:
    value: dict[str, object] = {
        "schema_version": "1.0",
        "repository": "registry.example/order-collector",
        "allowed_issuers": ["https://issuer.example"],
        "allowed_identities": ["repo:metaplatform/order-collector"],
        "trusted_root_digests": [ROOT_DIGEST],
        "require_rekor": True,
    }
    value.update(overrides)
    payload = dict(value)
    payload.pop("schema_version", None)
    value["digest"] = canonical_content_digest(
        "package-trust-policy", "1.0", payload
    )
    return value


def _evidence(**overrides: object) -> dict[str, object]:
    value: dict[str, object] = {
        "schema_version": "1.0",
        "package_digest": DIGEST,
        "signature_digest": SIGNATURE_DIGEST,
        "signer_identity": "repo:metaplatform/order-collector",
        "issuer": "https://issuer.example",
        "trusted_root_digest": ROOT_DIGEST,
        "rekor_bundle_digest": "d" * 64,
        "status": "verified",
        "verified_at": "2026-09-07T00:00:00Z",
    }
    value.update(overrides)
    payload = dict(value)
    payload.pop("schema_version", None)
    value["digest"] = canonical_content_digest(
        "package-signature-evidence", "1.0", payload
    )
    return value


def test_verified_fixed_digest_is_admitted() -> None:
    package = _package()
    policy = load_package_trust_policy(_policy())
    evidence = load_package_signature_evidence(_evidence(package_digest=package.digest))

    decision = admit_employee_package(package, policy, evidence)

    assert decision.package_digest == package.digest
    assert decision.signature_digest == SIGNATURE_DIGEST


@pytest.mark.parametrize("status", ["unsigned", "revoked", "not_exercised"])
def test_non_verified_signature_status_fails_closed(status: str) -> None:
    package = _package()
    policy = load_package_trust_policy(_policy())
    evidence = load_package_signature_evidence(
        _evidence(package_digest=package.digest, status=status)
    )

    with pytest.raises(PackageAdmissionViolation, match="SIGNATURE_NOT_VERIFIED"):
        admit_employee_package(package, policy, evidence)


def test_package_digest_mismatch_fails_closed() -> None:
    package = _package()
    policy = load_package_trust_policy(_policy())
    evidence = load_package_signature_evidence(_evidence(package_digest=DIGEST))

    with pytest.raises(PackageAdmissionViolation, match="PACKAGE_DIGEST_MISMATCH"):
        admit_employee_package(package, policy, evidence)


def test_identity_issuer_and_root_are_policy_bound() -> None:
    package = _package()
    policy = load_package_trust_policy(_policy())
    evidence = load_package_signature_evidence(
        _evidence(
            package_digest=package.digest,
            signer_identity="repo:attacker/other",
        )
    )

    with pytest.raises(PackageAdmissionViolation, match="SIGNER_NOT_ALLOWED"):
        admit_employee_package(package, policy, evidence)


def test_rekor_is_required_by_policy() -> None:
    package = _package()
    policy = load_package_trust_policy(_policy(require_rekor=True))
    evidence = load_package_signature_evidence(
        _evidence(package_digest=package.digest, rekor_bundle_digest=None)
    )

    with pytest.raises(PackageAdmissionViolation, match="REKOR_BUNDLE_REQUIRED"):
        admit_employee_package(package, policy, evidence)


def test_policy_rejects_tag_only_reference() -> None:
    with pytest.raises(PackageAdmissionViolation, match="DIGEST_REQUIRED"):
        load_package_trust_policy(_policy(tag="latest"))
