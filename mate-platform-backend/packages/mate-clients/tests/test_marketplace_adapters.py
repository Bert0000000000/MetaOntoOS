"""TDD tests for source-only OCI/Cosign adapter facts."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

CLIENT_SOURCE = Path(__file__).resolve().parents[1] / "src"
KERNEL_SOURCE = Path(__file__).resolve().parents[2] / "mate-kernel" / "src"
for source in (CLIENT_SOURCE, KERNEL_SOURCE):
    if str(source) not in sys.path:
        sys.path.insert(0, str(source))

from mate_clients.marketplace.cosign import (
    SupplyChainBoundaryViolation,
    load_cosign_verification_facts,
    validate_cosign_verification_facts,
)
from mate_clients.marketplace.oci import (
    OCIReferenceV1,
    load_oci_reference,
    require_resolved_digest,
)
from mate_kernel.artifact.contracts import canonical_content_digest
from mate_kernel.employee.trust import PackageTrustPolicyV1

PACKAGE_DIGEST = "a" * 64
SIGNATURE_DIGEST = "b" * 64
ROOT_DIGEST = "c" * 64


def _policy() -> PackageTrustPolicyV1:
    payload = {
        "repository": "registry.example/order-collector",
        "allowed_issuers": ["https://issuer.example"],
        "allowed_identities": ["repo:metaplatform/order-collector"],
        "trusted_root_digests": [ROOT_DIGEST],
        "require_rekor": True,
    }
    return PackageTrustPolicyV1(
        **payload,
        digest=canonical_content_digest("package-trust-policy", "1.0", payload),
    )


def _facts(**overrides: object) -> dict[str, object]:
    value: dict[str, object] = {
        "schema_version": "1.0",
        "package_digest": PACKAGE_DIGEST,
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


def test_oci_reference_requires_content_digest() -> None:
    reference = load_oci_reference(
        {
            "repository": "registry.example/order-collector",
            "digest": PACKAGE_DIGEST,
        }
    )

    assert reference.digest == PACKAGE_DIGEST


def test_oci_reference_rejects_tag_only_input() -> None:
    with pytest.raises(SupplyChainBoundaryViolation, match="DIGEST_REQUIRED"):
        load_oci_reference(
            {"repository": "registry.example/order-collector", "tag": "latest"}
        )


@pytest.mark.parametrize(
    "repository",
    [
        "registry.example/order-collector:latest",
        "registry.example/order-collector@sha256:" + PACKAGE_DIGEST,
        "registry.example/order-collector//nested",
    ],
)
def test_oci_reference_rejects_non_immutable_repository_path(repository: str) -> None:
    with pytest.raises(SupplyChainBoundaryViolation, match="REPOSITORY_PATH_INVALID"):
        load_oci_reference({"repository": repository, "digest": PACKAGE_DIGEST})


def test_oci_resolution_rejects_digest_drift() -> None:
    reference = OCIReferenceV1(
        repository="registry.example/order-collector", digest=PACKAGE_DIGEST
    )

    with pytest.raises(SupplyChainBoundaryViolation, match="DIGEST_MISMATCH"):
        require_resolved_digest(reference, "e" * 64)


def test_cosign_facts_are_loaded_without_running_cosign() -> None:
    facts = load_cosign_verification_facts(_facts())

    assert facts.package_digest == PACKAGE_DIGEST


@pytest.mark.parametrize("status", ["unsigned", "revoked", "not_exercised"])
def test_cosign_non_verified_facts_fail_closed(status: str) -> None:
    with pytest.raises(SupplyChainBoundaryViolation, match="SIGNATURE_NOT_VERIFIED"):
        validate_cosign_verification_facts(
            load_oci_reference(
                {
                    "repository": "registry.example/order-collector",
                    "digest": PACKAGE_DIGEST,
                }
            ),
            _policy(),
            load_cosign_verification_facts(_facts(status=status)),
        )


def test_cosign_facts_bind_reference_and_policy() -> None:
    reference = load_oci_reference(
        {"repository": "registry.example/order-collector", "digest": PACKAGE_DIGEST}
    )
    result = validate_cosign_verification_facts(
        reference, _policy(), load_cosign_verification_facts(_facts())
    )

    assert result.signature_digest == SIGNATURE_DIGEST


def test_cosign_facts_require_policy_repository_binding() -> None:
    reference = load_oci_reference(
        {"repository": "registry.example/other-package", "digest": PACKAGE_DIGEST}
    )
    with pytest.raises(SupplyChainBoundaryViolation, match="REPOSITORY_NOT_ALLOWED"):
        validate_cosign_verification_facts(
            reference,
            _policy(),
            load_cosign_verification_facts(_facts()),
        )


def test_cosign_facts_reject_untrusted_identity() -> None:
    reference = load_oci_reference(
        {"repository": "registry.example/order-collector", "digest": PACKAGE_DIGEST}
    )
    with pytest.raises(SupplyChainBoundaryViolation, match="SIGNER_NOT_ALLOWED"):
        validate_cosign_verification_facts(
            reference,
            _policy(),
            load_cosign_verification_facts(
                _facts(signer_identity="repo:attacker/other")
            ),
        )
