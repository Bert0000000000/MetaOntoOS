"""Repository-subordinate current CP graph acquisition; never an authority issuer.

Only immutable current RLS rows contribute contextual tuples. Python validates
source and scope bindings; OpenFGA evaluates reachability and OPA applies policy.
"""

from __future__ import annotations

import json
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

import sqlalchemy as sa
from mate_control_plane.domain.control_plane import SessionLike, VerifiedPrincipal
from mate_control_plane.domain.payloads import (
    PAYLOAD_MODELS,
    DynamicRolePayload,
    GroupAssignmentTarget,
    HumanAssignmentTarget,
    PermissionDefinitionPayload,
    PermissionPackagePayload,
    PolicyVersionPayload,
    PositionGroupPayload,
    RoleAssignmentPayload,
    ServiceAssignmentTarget,
    ServicePrincipalPayload,
    VersionedReference,
)
from mate_control_plane.services.authorization import (
    MAX_CONTEXTUAL_FACTS,
    MODEL_DIGEST,
    GraphNode,
    PolicySourceSnapshot,
    ProviderEvaluation,
    ProviderPolicyEvaluator,
    RelationshipFact,
)
from mate_control_plane.services.security import ControlPlaneError
from pydantic import ValidationError


def _deny() -> ControlPlaneError:
    return ControlPlaneError(403, "POLICY_DENIED")


@dataclass(frozen=True)
class CurrentPolicyAuthority:
    """Trusted composition only: deployment provider and immutable CP policy pins."""

    evaluator: ProviderPolicyEvaluator
    bundle_refs: tuple[tuple[str, VersionedReference], ...]

    def __post_init__(self) -> None:
        if type(self.evaluator) is not ProviderPolicyEvaluator:
            raise TypeError("a concrete pinned policy provider is required")
        if (not self.bundle_refs or type(self.bundle_refs) is not tuple
                or any(not name or type(ref) is not VersionedReference
                       for name, ref in self.bundle_refs)
                or len({name for name, _ in self.bundle_refs}) != len(self.bundle_refs)):
            raise TypeError("distinct immutable policy bundle references are required")


class _PolicySourceLoader:
    """No public request supplies this loader's facts, pins or watermarks."""

    def __init__(self, session: SessionLike, authority: CurrentPolicyAuthority) -> None:
        self._session = session
        self._authority = authority

    def acquire(
        self, actor: VerifiedPrincipal, resource_ref: VersionedReference,
        resource_type: str, action: str, *, owner_subject_id: UUID | None,
        collection: bool = False,
    ) -> PolicySourceSnapshot:
        now = datetime.now(UTC)
        if actor.expires_at is None or actor.expires_at <= now:
            raise _deny()
        try:
            locked = self._session.execute(sa.text(
                "SELECT public.control_plane_lock_policy_sources() AS facts"
            )).mappings().one_or_none()
        except sa.exc.DBAPIError as error:
            if getattr(error.orig, "sqlstate", None) == "42501":
                raise _deny() from None
            raise ControlPlaneError(503, "CAPABILITY_UNAVAILABLE", "POLICY_SOURCE_UNAVAILABLE") from None
        if locked is None or not isinstance(locked["facts"], dict):
            raise _deny()
        foundation = locked["facts"]
        subjects = {UUID(row["subject_id"]): row for row in foundation["subjects"]}
        watermarks = foundation["watermarks"]
        current_actor = subjects.get(actor.principal_id)
        if (current_actor is None or not current_actor["is_enabled"]
                or current_actor["subject_type"] != actor.subject_type):
            raise _deny()
        tables = ("positions_groups", "dynamic_roles", "permission_definitions",
                  "permission_packages", "role_assignments", "policy_versions", "service_principals")
        rows: dict[str, dict[UUID, Any]] = {}
        for table in tables:
            values = self._session.execute(sa.text(
                f"SELECT * FROM (SELECT DISTINCT ON (resource_id) * FROM public.{table} "
                "WHERE tenant_id=:tenant AND status <> 'DRAFT' "
                "ORDER BY resource_id, version DESC) AS current WHERE status='PUBLISHED'"
            ), {"tenant": actor.tenant_id}).mappings().all()
            rows[table] = {UUID(str(row["resource_id"])): row for row in values}

        def ref(row: Any) -> VersionedReference:
            return VersionedReference(resource_id=UUID(str(row["resource_id"])),
                                      version=row["version"], digest=row["digest"])

        def resolve(table: str, reference: VersionedReference) -> Any:
            row = rows[table].get(reference.resource_id)
            if row is None or ref(row) != reference:
                raise _deny()
            return row

        def payload(table: str, row: Any) -> Any:
            try:
                return PAYLOAD_MODELS[table].model_validate_json(json.dumps(row["payload"]))
            except (ValidationError, ValueError, TypeError):
                raise _deny() from None

        bundles = {}
        for name, reference in self._authority.bundle_refs:
            policy: PolicyVersionPayload = payload("policy_versions", resolve("policy_versions", reference))
            if policy.document_digest is None or policy.entrypoint != "control_plane/decision":
                raise _deny()
            bundles[name] = policy.document_digest

        facts: list[RelationshipFact] = []
        expiry = actor.expires_at

        def edge(row: Any, subject: GraphNode, relation: str, target: GraphNode,
                 expires_at: datetime | None = None) -> None:
            nonlocal expiry
            if expires_at is not None:
                if expires_at <= now:
                    return
                expiry = min(expiry, expires_at)
            facts.append(RelationshipFact.model_validate({
                "tenant_id": actor.tenant_id, "source_ref": ref(row), "subject": subject,
                "relation": relation, "target": target, "expires_at": expires_at,
            }))

        def node(kind: str, identifier: UUID, relation: str | None = None) -> GraphNode:
            return GraphNode.model_validate({"kind": kind, "id": identifier, "relation": relation})

        group_links: dict[UUID, tuple[UUID, ...]] = {}
        role_links: dict[UUID, tuple[UUID, ...]] = {}
        role_permissions: dict[UUID, tuple[VersionedReference, ...]] = {}
        for identifier, row in rows["positions_groups"].items():
            group: PositionGroupPayload = payload("positions_groups", row)
            group_links[identifier] = tuple(r.resource_id for r in group.parent_refs)
            for member in group.member_subject_ids:
                subject = subjects.get(member)
                if subject is not None and subject["is_enabled"] and subject["subject_type"] == "human":
                    edge(row, node("principal", member), "member", node("group", identifier))
            for parent in group.parent_refs:
                resolve("positions_groups", parent)
                edge(row, node("group", identifier, "member"), "member", node("group", parent.resource_id))

        for identifier, row in rows["dynamic_roles"].items():
            role: DynamicRolePayload = payload("dynamic_roles", row)
            role_links[identifier] = tuple(r.resource_id for r in role.inherited_role_refs)
            for parent in role.inherited_role_refs:
                resolve("dynamic_roles", parent)
                edge(row, node("role", identifier, "member"), "member", node("role", parent.resource_id))
            permission_refs = list(role.permission_refs)
            for package_ref in role.package_refs:
                package: PermissionPackagePayload = payload("permission_packages", resolve("permission_packages", package_ref))
                permission_refs.extend(package.permission_refs)
            for permission_ref in permission_refs:
                resolve("permission_definitions", permission_ref)
                edge(row, node("role", identifier, "member"), "grantee", node("permission", permission_ref.resource_id))
            role_permissions[identifier] = tuple(permission_refs)

        def acyclic(links: dict[UUID, tuple[UUID, ...]]) -> None:
            visited: set[UUID] = set()
            active: set[UUID] = set()
            for start, start_parents in links.items():
                if start in visited:
                    continue
                active.add(start)
                stack: list[tuple[UUID, Iterator[UUID]]] = [(start, iter(start_parents))]
                while stack:
                    identifier, parents = stack[-1]
                    parent = next(parents, None)
                    if parent is None:
                        active.remove(identifier)
                        visited.add(identifier)
                        stack.pop()
                    elif parent in active:
                        raise _deny()
                    elif parent not in visited:
                        active.add(parent)
                        stack.append((parent, iter(links[parent])))

        acyclic(group_links)
        acyclic(role_links)
        delegation_question = action == "delegate" and resource_type == "permission_definitions"
        for row in rows["role_assignments"].values():
            assignment: RoleAssignmentPayload = payload("role_assignments", row)
            if assignment.expires_at is None or assignment.expires_at <= now:
                continue
            target = assignment.assignee_target
            if isinstance(target, HumanAssignmentTarget):
                subject = subjects.get(target.subject_id)
                if subject is None or not subject["is_enabled"] or subject["subject_type"] != "human":
                    continue
                assignee = node("principal", target.subject_id)
            elif isinstance(target, GroupAssignmentTarget):
                group_row = resolve("positions_groups", target.group_ref)
                if group_row["resource_kind"].lower() != target.kind:
                    raise _deny()
                assignee = node("group", target.group_ref.resource_id, "member")
            elif isinstance(target, ServiceAssignmentTarget):
                service: ServicePrincipalPayload = payload("service_principals", resolve("service_principals", target.service_ref))
                subject = subjects.get(target.subject_id)
                if (service.subject_id != target.subject_id or subject is None
                        or not subject["is_enabled"] or subject["subject_type"] != "system"):
                    raise _deny()
                assignee = node("principal", target.subject_id)
            else:
                # Legacy/derived subject-only variants are not independent base grants.
                continue
            if delegation_question:
                # Explicit published delegation is distinct from ordinary possession.
                # Ordinary role possession alone never creates a delegation edge.
                owned_permissions = list(assignment.permission_refs)
                pending_roles = list(assignment.role_refs)
                visited_roles: set[UUID] = set()
                while pending_roles:
                    role_ref = pending_roles.pop()
                    role_row = resolve("dynamic_roles", role_ref)
                    if role_ref.resource_id in visited_roles:
                        continue
                    visited_roles.add(role_ref.resource_id)
                    owned_permissions.extend(role_permissions[role_ref.resource_id])
                    role_payload: DynamicRolePayload = payload("dynamic_roles", role_row)
                    pending_roles.extend(role_payload.inherited_role_refs)
                for permission_ref in assignment.delegable_permission_refs:
                    if permission_ref not in owned_permissions:
                        raise _deny()
                    resolve("permission_definitions", permission_ref)
                    edge(row, assignee, "grantee", node("permission", permission_ref.resource_id), assignment.expires_at)
                continue
            for role_ref in assignment.role_refs:
                resolve("dynamic_roles", role_ref)
                edge(row, assignee, "member", node("role", role_ref.resource_id), assignment.expires_at)
            for permission_ref in assignment.permission_refs:
                resolve("permission_definitions", permission_ref)
                edge(row, assignee, "grantee", node("permission", permission_ref.resource_id), assignment.expires_at)

        for identifier, row in rows["permission_definitions"].items():
            permission: PermissionDefinitionPayload = payload("permission_definitions", row)
            if delegation_question:
                if ref(row) == resource_ref:
                    edge(row, node("permission", identifier, "grantee"), "can_act",
                         node("control_resource", resource_ref.resource_id))
                continue
            if permission.target_resource_type != resource_type or permission.action != action:
                continue
            applies = False
            if permission.scope_kind == "tenant" and not permission.target_refs:
                applies = True
            elif not collection and permission.scope_kind == "self" and not permission.target_refs:
                applies = owner_subject_id == actor.principal_id
            elif not collection and permission.scope_kind == "resource":
                applies = resource_ref in permission.target_refs
            if applies:
                edge(row, node("permission", identifier, "grantee"), "can_act",
                     node("control_resource", resource_ref.resource_id))
        if len(facts) > MAX_CONTEXTUAL_FACTS:
            # Preserve the provider's exact contextual-tuple bound; never truncate
            # an oversized graph into an allowing subset or send it to a provider.
            raise _deny()
        return PolicySourceSnapshot(
            tenant_id=actor.tenant_id, principal_id=actor.principal_id,
            resource_ref=resource_ref, resource_type=resource_type, action=action,
            policy_watermark=watermarks["runtime.authorization"],
            relationship_watermark=watermarks["runtime.relationship"],
            revocation_watermark=watermarks["runtime.revocation"],
            policy_bundle_revisions=bundles, facts=tuple(facts), expires_at=expiry,
        )

    @staticmethod
    def validate_evaluation(source: PolicySourceSnapshot, result: ProviderEvaluation) -> None:
        if type(result) is not ProviderEvaluation:
            raise _deny()
        try:
            # model_copy/model_construct can bypass strict validation; Python equality
            # alone equates integer watermarks with floats and booleans.
            checked = ProviderEvaluation.model_validate_json(result.model_dump_json(warnings=False))
        except (ValidationError, ValueError, TypeError):
            raise _deny() from None
        expected = {name: getattr(source, name) for name in (
            "tenant_id", "principal_id", "resource_ref", "resource_type", "action",
            "policy_watermark", "relationship_watermark", "revocation_watermark",
            "policy_bundle_revisions", "expires_at",
        )}
        expected.update(source_digest=source.source_digest(), model_digest=MODEL_DIGEST)
        if checked != ProviderEvaluation(**expected):
            raise _deny()
        if source.expires_at <= datetime.now(UTC):
            raise _deny()
