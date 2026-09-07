"""Pure validation of injected Cosign verification facts.

No network, Cosign executable, Rekor client, or registry is called by this
module.  A later provider adapter must supply the immutable evidence first.
"""

from __future__ import annotations

from mate_kernel.employee.trust import (
    PackageSignatureEvidenceV1,
    PackageTrustPolicyV1,
)
from pydantic import ValidationError

from .oci import OCIReferenceV1, SupplyChainBoundaryViolation


def load_cosign_verification_facts(value: object) -> PackageSignatureEvidenceV1:
    try:
        return PackageSignatureEvidenceV1.model_validate(value)
    except ValidationError as exc:
        detail = str(exc.errors()[0].get("msg", "invalid Cosign facts"))
        raise SupplyChainBoundaryViolation("COSIGN_FACTS_INVALID", detail) from exc


def validate_cosign_verification_facts(
    reference: OCIReferenceV1,
    policy: PackageTrustPolicyV1,
    facts: PackageSignatureEvidenceV1,
) -> PackageSignatureEvidenceV1:
    if facts.status != "verified":
        raise SupplyChainBoundaryViolation("SIGNATURE_NOT_VERIFIED")
    if reference.repository != policy.repository:
        raise SupplyChainBoundaryViolation("REPOSITORY_NOT_ALLOWED")
    if facts.package_digest != reference.digest:
        raise SupplyChainBoundaryViolation("DIGEST_MISMATCH")
    if facts.issuer not in policy.allowed_issuers:
        raise SupplyChainBoundaryViolation("ISSUER_NOT_ALLOWED")
    if facts.signer_identity not in policy.allowed_identities:
        raise SupplyChainBoundaryViolation("SIGNER_NOT_ALLOWED")
    if facts.trusted_root_digest not in policy.trusted_root_digests:
        raise SupplyChainBoundaryViolation("TRUST_ROOT_NOT_ALLOWED")
    if policy.require_rekor and facts.rekor_bundle_digest is None:
        raise SupplyChainBoundaryViolation("REKOR_BUNDLE_REQUIRED")
    return facts


__all__ = [
    "SupplyChainBoundaryViolation",
    "load_cosign_verification_facts",
    "validate_cosign_verification_facts",
]
