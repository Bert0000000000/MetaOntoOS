"""Digest-pinned OCI reference facts; no registry client is invoked here."""

from __future__ import annotations

from collections.abc import Mapping

from mate_kernel.artifact.contracts import Digest, ImmutableContract, NonEmptyString
from pydantic import ValidationError


class SupplyChainBoundaryViolation(ValueError):
    """A package reference or verification fact failed closed."""

    def __init__(self, code: str, detail: str = "") -> None:
        self.code = code
        suffix = f": {detail}" if detail else ""
        super().__init__(f"{code}{suffix}")


class OCIReferenceV1(ImmutableContract):
    """An immutable repository plus content Digest; tags are not references."""

    repository: NonEmptyString
    digest: Digest


def load_oci_reference(value: object) -> OCIReferenceV1:
    try:
        return OCIReferenceV1.model_validate(value)
    except ValidationError as exc:
        detail = str(exc.errors()[0].get("msg", "invalid OCI reference"))
        code = "DIGEST_REQUIRED" if isinstance(value, Mapping) and "digest" not in value else "OCI_REFERENCE_INVALID"
        raise SupplyChainBoundaryViolation(code, detail) from exc


def require_resolved_digest(reference: OCIReferenceV1, resolved_digest: str) -> Digest:
    if resolved_digest != reference.digest:
        raise SupplyChainBoundaryViolation("DIGEST_MISMATCH")
    return reference.digest


__all__ = [
    "OCIReferenceV1",
    "SupplyChainBoundaryViolation",
    "load_oci_reference",
    "require_resolved_digest",
]

