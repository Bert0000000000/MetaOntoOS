"""Pure, provider-independent authorization contracts."""

from .employee import (
    AuthorizationDecision,
    EmployeeAuthContext,
    ResourceRef,
    RiskContext,
    authorize_employee_action,
)

__all__ = [
    "AuthorizationDecision",
    "EmployeeAuthContext",
    "ResourceRef",
    "RiskContext",
    "authorize_employee_action",
]
