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

__all__ = [
    "HOST_CAPABILITY_MATRIX",
    "CapabilityEvidenceViolation",
    "EmployeePackageV1",
    "HostCapabilityEvidenceV1",
    "PackagePolicyViolation",
    "load_capability_evidence",
    "validate_employee_package",
]
