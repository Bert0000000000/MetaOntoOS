"""Digest-pinned OCI reference facts; no registry client is invoked here."""

from __future__ import annotations

from collections.abc import Mapping

from mate_kernel.artifact.contracts import Digest, ImmutableContract, NonEmptyString
from mate_kernel.employee.trust import validate_immutable_repository_path
from pydantic import ValidationError, field_validator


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

    @field_validator("repository")
    @classmethod
    def _validate_repository(cls, value: str) -> str:
        return validate_immutable_repository_path(value)


def load_oci_reference(value: object) -> OCIReferenceV1:
    try:
        return OCIReferenceV1.model_validate(value)
    except ValidationError as exc:
        detail = str(exc.errors()[0].get("msg", "invalid OCI reference"))
        if "REPOSITORY_PATH_INVALID" in detail:
            code = "REPOSITORY_PATH_INVALID"
        else:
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
