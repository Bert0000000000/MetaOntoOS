"""Pure, fail-closed package trust contracts.

This module records the facts a future OCI/Cosign adapter must provide.  It
does not contact a registry, invoke Cosign, verify Rekor, or establish trust
roots; those provider operations remain explicitly outside this source slice.
"""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal, Self

from pydantic import Field, ValidationError, field_validator, model_validator

from mate_kernel.artifact.contracts import (
    Digest,
    DigestBoundContract,
    ImmutableContract,
    NonEmptyString,
)
from mate_kernel.employee.package import EmployeePackageV1


def validate_immutable_repository_path(value: str) -> str:
    """Accept a repository path, never a tag or digest reference."""

    if (
        "@" in value
        or "\\" in value
        or any(character.isspace() for character in value)
    ):
        raise ValueError("REPOSITORY_PATH_INVALID")
    parts = value.split("/")
    if (
        any(part in {"", ".", ".."} for part in parts)
        or ":" in parts[-1]
    ):
        raise ValueError("REPOSITORY_PATH_INVALID")
    return value


class PackageAdmissionViolation(ValueError):
    """A package failed immutable trust admission policy."""


class PackageTrustPolicyV1(DigestBoundContract[Literal["1.0"]]):
    digest_object_type = "package-trust-policy"

    schema_version: Literal["1.0"] = "1.0"
    repository: NonEmptyString
    allowed_issuers: tuple[NonEmptyString, ...] = Field(min_length=1)
    allowed_identities: tuple[NonEmptyString, ...] = Field(min_length=1)
    trusted_root_digests: tuple[Digest, ...] = Field(min_length=1)
    require_rekor: bool = True
    digest: Digest

    @field_validator("repository")
    @classmethod
    def _validate_repository(cls, value: str) -> str:
        return validate_immutable_repository_path(value)

    @model_validator(mode="before")
    @classmethod
    def _reject_tag_only_fields(cls, value: object) -> object:
        if isinstance(value, dict) and "tag" in value:
            raise ValueError("DIGEST_REQUIRED: tag-only references are forbidden")
        return value

    @model_validator(mode="after")
    def _reject_duplicates(self) -> Self:
        if len(self.allowed_issuers) != len(set(self.allowed_issuers)):
            raise ValueError("duplicate allowed issuer")
        if len(self.allowed_identities) != len(set(self.allowed_identities)):
            raise ValueError("duplicate allowed identity")
        if len(self.trusted_root_digests) != len(set(self.trusted_root_digests)):
            raise ValueError("duplicate trusted root")
        return self

    def digest_payload(self) -> dict[str, object]:
        return {
            "repository": self.repository,
            "allowed_issuers": list(self.allowed_issuers),
            "allowed_identities": list(self.allowed_identities),
            "trusted_root_digests": list(self.trusted_root_digests),
            "require_rekor": self.require_rekor,
        }


SignatureStatus = Literal["verified", "unsigned", "revoked", "not_exercised"]


class PackageSignatureEvidenceV1(DigestBoundContract[Literal["1.0"]]):
    digest_object_type = "package-signature-evidence"

    schema_version: Literal["1.0"] = "1.0"
    package_digest: Digest
    signature_digest: Digest
    signer_identity: NonEmptyString
    issuer: NonEmptyString
    trusted_root_digest: Digest
    rekor_bundle_digest: Digest | None = None
    status: SignatureStatus
    verified_at: datetime
    digest: Digest

    @field_validator("verified_at")
    @classmethod
    def _require_aware_time(cls, value: datetime) -> datetime:
        if value.tzinfo is None or value.utcoffset() is None:
            raise ValueError("verified_at must include a timezone")
        return value.astimezone(UTC)

    def digest_payload(self) -> dict[str, object]:
        return {
            "package_digest": self.package_digest,
            "signature_digest": self.signature_digest,
            "signer_identity": self.signer_identity,
            "issuer": self.issuer,
            "trusted_root_digest": self.trusted_root_digest,
            "rekor_bundle_digest": self.rekor_bundle_digest,
            "status": self.status,
            "verified_at": self.verified_at,
        }


class PackageAdmissionDecision(ImmutableContract):
    package_digest: Digest
    signature_digest: Digest
    policy_digest: Digest


def load_package_trust_policy(value: object) -> PackageTrustPolicyV1:
    try:
        return PackageTrustPolicyV1.model_validate(value)
    except ValidationError as exc:
        detail = str(exc.errors()[0].get("msg", "invalid trust policy"))
        code = "DIGEST_REQUIRED" if "DIGEST_REQUIRED" in detail else "TRUST_POLICY_INVALID"
        raise PackageAdmissionViolation(code, detail) from exc


def load_package_signature_evidence(value: object) -> PackageSignatureEvidenceV1:
    try:
        return PackageSignatureEvidenceV1.model_validate(value)
    except ValidationError as exc:
        detail = str(exc.errors()[0].get("msg", "invalid signature evidence"))
        raise PackageAdmissionViolation("SIGNATURE_EVIDENCE_INVALID", detail) from exc


def admit_employee_package(
    package: EmployeePackageV1,
    policy: PackageTrustPolicyV1,
    evidence: PackageSignatureEvidenceV1,
) -> PackageAdmissionDecision:
    """Admit only already-verified, digest- and policy-bound facts."""

    if evidence.status != "verified":
        raise PackageAdmissionViolation("SIGNATURE_NOT_VERIFIED")
    if evidence.package_digest != package.digest:
        raise PackageAdmissionViolation("PACKAGE_DIGEST_MISMATCH")
    if evidence.issuer not in policy.allowed_issuers:
        raise PackageAdmissionViolation("ISSUER_NOT_ALLOWED")
    if evidence.signer_identity not in policy.allowed_identities:
        raise PackageAdmissionViolation("SIGNER_NOT_ALLOWED")
    if evidence.trusted_root_digest not in policy.trusted_root_digests:
        raise PackageAdmissionViolation("TRUST_ROOT_NOT_ALLOWED")
    if policy.require_rekor and evidence.rekor_bundle_digest is None:
        raise PackageAdmissionViolation("REKOR_BUNDLE_REQUIRED")
    return PackageAdmissionDecision(
        package_digest=package.digest,
        signature_digest=evidence.signature_digest,
        policy_digest=policy.digest,
    )


__all__ = [
    "PackageAdmissionDecision",
    "PackageAdmissionViolation",
    "PackageSignatureEvidenceV1",
    "PackageTrustPolicyV1",
    "admit_employee_package",
    "load_package_signature_evidence",
    "load_package_trust_policy",
    "validate_immutable_repository_path",
]
