"""Structural publication requirements subordinate to the CP repository owner.

This module cannot permit a grant. Its questions must be answered by the current
repository source loader and both policy providers before publication.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import UTC, datetime
from typing import TYPE_CHECKING
from uuid import UUID

import sqlalchemy as sa
from mate_control_plane.domain.payloads import (
    PAYLOAD_MODELS,
    AccessReviewCampaignPayload,
    ControlPlanePayload,
    DynamicRolePayload,
    PermissionDefinitionPayload,
    PermissionPackagePayload,
    RoleAssignmentPayload,
    ServicePrincipalPayload,
    VersionedReference,
)
from mate_control_plane.services.security import ControlPlaneError

if TYPE_CHECKING:
    from mate_control_plane.domain.control_plane import SessionLike


def publication_grant_questions(payload: ControlPlanePayload) -> tuple[VersionedReference, ...]:
    """Reject incomplete assertions and return the exact grants requiring policy."""
    if isinstance(payload, PermissionDefinitionPayload) and (
                payload.target_resource_type is None or payload.action is None
                or payload.scope_kind is None or payload.risk is None
                or (payload.scope_kind == "resource") != bool(payload.target_refs)):
        raise ControlPlaneError(403, "POLICY_DENIED")
    if isinstance(payload, RoleAssignmentPayload) and (
                payload.assignee_target is None or payload.expires_at is None
                or payload.expires_at <= datetime.now(UTC)
                or not (payload.permission_refs or payload.role_refs)):
        raise ControlPlaneError(403, "POLICY_DENIED")
    if isinstance(payload, ServicePrincipalPayload) and (
            payload.subject_id is None or payload.purpose is None or payload.environment is None):
        raise ControlPlaneError(403, "POLICY_DENIED")
    if isinstance(payload, AccessReviewCampaignPayload) and (
            not payload.reviewer_subject_ids or not payload.assignment_refs
            or len(set(payload.reviewer_subject_ids)) != len(payload.reviewer_subject_ids)
            or payload.due_at is None or payload.due_at <= datetime.now(UTC)):
        raise ControlPlaneError(403, "POLICY_DENIED")
    if isinstance(payload, (DynamicRolePayload, PermissionPackagePayload,
                            RoleAssignmentPayload, ServicePrincipalPayload)):
        return payload.permission_refs
    return ()


def current_permission_reference(row: Mapping[str, object], reference: VersionedReference) -> None:
    """Immutable owner resolution must be current, not only historically existent."""
    if (row["status"] != "PUBLISHED" or row["version"] != reference.version
            or row["digest"] != reference.digest):
        raise ControlPlaneError(403, "POLICY_DENIED")


class PublicationGovernance:
    """Resolve transitive immutable grant content without deciding who may grant it."""

    def __init__(self, session: SessionLike, tenant_id: UUID, resource_type: str, resource_id: UUID) -> None:
        self._session = session
        self._tenant = tenant_id
        self._resource_type = resource_type
        self._resource_id = resource_id

    def _require_system_subject(self, subject_id: UUID) -> None:
        locked = self._session.execute(sa.text(
            "SELECT public.control_plane_lock_policy_sources() AS facts"
        )).mappings().one_or_none()
        if locked is None or not isinstance(locked["facts"], dict):
            raise ControlPlaneError(403, "POLICY_DENIED")
        if not any(subject["subject_id"] == str(subject_id) and subject["is_enabled"]
                   and subject["subject_type"] == "system" for subject in locked["facts"]["subjects"]):
            raise ControlPlaneError(403, "POLICY_DENIED")

    def _resolve(self, kind: str, reference: VersionedReference) -> Mapping[str, object]:
        if kind not in {"dynamic_roles", "permission_packages", "permission_definitions", "role_assignments"}:
            raise ControlPlaneError(403, "POLICY_DENIED")
        row = self._session.execute(sa.text(
            f"SELECT * FROM {kind} WHERE tenant_id=:tenant "
            "AND resource_id=:resource AND status <> 'DRAFT' ORDER BY version DESC LIMIT 1"
        ), {"tenant": self._tenant, "resource": reference.resource_id}).mappings().one_or_none()
        if row is None:
            raise ControlPlaneError(403, "POLICY_DENIED")
        current_permission_reference(row, reference)
        return row

    def review_campaign_deadline(self, payload: ControlPlanePayload) -> datetime | None:
        """Check a declaration's current sources; this does not authorize review outcomes."""
        if not isinstance(payload, AccessReviewCampaignPayload):
            return None
        publication_grant_questions(payload)
        locked = self._session.execute(sa.text(
            "SELECT public.control_plane_lock_policy_sources() AS facts"
        )).mappings().one_or_none()
        if locked is None or not isinstance(locked["facts"], dict):
            raise ControlPlaneError(403, "POLICY_DENIED")
        reviewers = {
            subject["subject_id"] for subject in locked["facts"]["subjects"]
            if subject["subject_type"] == "human" and subject["is_enabled"]
        }
        if any(str(subject_id) not in reviewers for subject_id in payload.reviewer_subject_ids):
            raise ControlPlaneError(403, "POLICY_DENIED")
        for reference in payload.assignment_refs:
            # Expired grants may be reviewed. Require the current immutable assignment,
            # not a still-effective access edge; a newer draft preserves its publication.
            self._resolve("role_assignments", reference)
        return payload.due_at

    def grant_questions(
        self, payload: ControlPlanePayload,
    ) -> tuple[tuple[VersionedReference, Mapping[str, object]], ...]:
        import json

        pending = [payload]
        seen: set[tuple[str, UUID, int, str]] = set()
        permissions: dict[UUID, tuple[VersionedReference, Mapping[str, object]]] = {}
        if isinstance(payload, ServicePrincipalPayload) and payload.subject_id is not None:
            self._require_system_subject(payload.subject_id)
        while pending:
            current = pending.pop()
            for reference in publication_grant_questions(current):
                permissions[reference.resource_id] = (
                    reference, self._resolve("permission_definitions", reference),
                )
            containers: list[tuple[str, VersionedReference]] = []
            if isinstance(current, DynamicRolePayload):
                containers.extend(("dynamic_roles", ref) for ref in current.inherited_role_refs)
                containers.extend(("permission_packages", ref) for ref in current.package_refs)
            if isinstance(current, RoleAssignmentPayload):
                containers.extend(("dynamic_roles", ref) for ref in current.role_refs)
            for kind, reference in containers:
                if kind == self._resource_type and reference.resource_id == self._resource_id:
                    raise ControlPlaneError(403, "POLICY_DENIED")
                key = (kind, reference.resource_id, reference.version, reference.digest)
                if key in seen:
                    continue
                seen.add(key)
                row = self._resolve(kind, reference)
                pending.append(PAYLOAD_MODELS[kind].model_validate_json(json.dumps(row["payload"])))
        if isinstance(payload, RoleAssignmentPayload):
            for reference in payload.delegable_permission_refs:
                self._resolve("permission_definitions", reference)
                held = permissions.get(reference.resource_id)
                if held is None or held[0] != reference:
                    raise ControlPlaneError(403, "POLICY_DENIED")
        return tuple(permissions[key] for key in sorted(permissions, key=str))
