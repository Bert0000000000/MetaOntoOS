"""Immutable declarative employee package contracts."""

from .package import (
    HOST_CAPABILITY_MATRIX,
    CapabilityEvidenceViolation,
    EmployeePackageV1,
    HostCapabilityEvidenceV1,
    PackagePolicyViolation,
    load_capability_evidence,
    validate_employee_package,
)
from .trust import (
    PackageAdmissionDecision,
    PackageAdmissionViolation,
    PackageSignatureEvidenceV1,
    PackageTrustPolicyV1,
    admit_employee_package,
    load_package_signature_evidence,
    load_package_trust_policy,
)

__all__ = [
    "HOST_CAPABILITY_MATRIX",
    "CapabilityEvidenceViolation",
    "EmployeePackageV1",
    "HostCapabilityEvidenceV1",
    "PackageAdmissionDecision",
    "PackageAdmissionViolation",
    "PackagePolicyViolation",
    "PackageSignatureEvidenceV1",
    "PackageTrustPolicyV1",
    "admit_employee_package",
    "load_capability_evidence",
    "load_package_signature_evidence",
    "load_package_trust_policy",
    "validate_employee_package",
]
