"""Governed publication must reject authority amplification before any effect."""

import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
import sqlalchemy as sa
from test_control_plane_policy_sources import (
    ControlPlaneError,
    cp,
    pin,
    seed_graph,
)
from test_control_plane_policy_sources import (
    live_engine as live_engine,  # noqa: PLC0414
)
from test_control_plane_policy_sources import (
    real_evaluator as real_evaluator,  # noqa: PLC0414
)
from test_control_plane_postgres import TENANT_A, _set_runtime_role
from test_control_plane_repository import draft, lifecycle


def _effect_counts(con, kind):
    con.execute(sa.text("RESET ROLE"))
    result = tuple(con.execute(sa.text(query), {"tenant": TENANT_A}).scalar_one() for query in (
        f"SELECT count(*) FROM {kind} WHERE tenant_id=:tenant",
        "SELECT count(*) FROM audit_events WHERE tenant_id=:tenant",
        "SELECT count(*) FROM outbox_events WHERE tenant_id=:tenant",
        "SELECT sum(watermark_value) FROM policy_watermarks WHERE tenant_id=:tenant",
    ))
    _set_runtime_role(con)
    return result


def _governed(con, evaluator, policy):
    from mate_control_plane.services.policy_sources import CurrentPolicyAuthority

    return cp.ControlPlaneRepository(con, policy=CurrentPolicyAuthority(
        evaluator=evaluator, bundle_refs=(("/bundle", pin(policy)),),
    ))


@pytest.mark.parametrize("kind", ["permission_definitions", "role_assignments", "service_principals"])
def test_publish_rejects_incomplete_governed_payload_without_effects(live_engine, real_evaluator, kind):
    # Missing required publication semantics currently reach INSERT despite action permission.
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, *_ = seed_graph(con, target_kind=kind)
        command = lifecycle(storage, owner, target.resource, 1)
        before = _effect_counts(con, kind)
        with pytest.raises(ControlPlaneError):
            _governed(con, real_evaluator[0], policy).publish(command, actor)
        assert _effect_counts(con, kind) == before
        transaction.rollback()


@pytest.mark.parametrize("kind", ["dynamic_roles", "permission_packages"])
def test_publish_action_permission_does_not_allow_granting_unowned_permission(
    live_engine, real_evaluator, kind,
):
    # The actor can publish this resource type, but has no grant authority for revoke.
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, *_ = seed_graph(con, target_kind=kind)
        definition = draft("permission_definitions", cp.PermissionDefinitionPayload(
            target_resource_type="dynamic_roles", action="revoke", scope_kind="tenant", risk="R0",
        ))
        storage.create_draft(definition, owner)
        permission = storage.publish(lifecycle(storage, owner, definition.resource, 1), owner)
        data = {"permission_refs": [pin(permission).model_dump(mode="json")]}
        payload = cp.PAYLOAD_MODELS[kind].model_validate_json(json.dumps(data))
        storage.revise(cp.RevisionCommand(target.resource, 1, payload, uuid4().hex), owner)
        command = lifecycle(storage, owner, target.resource, 2)
        before = _effect_counts(con, kind)
        with pytest.raises(ControlPlaneError):
            _governed(con, real_evaluator[0], policy).publish(command, actor)
        assert _effect_counts(con, kind) == before
        transaction.rollback()


@pytest.mark.parametrize("delegable", [False, True])
@pytest.mark.parametrize("source", ["direct", "role"])
def test_role_publication_uses_explicit_current_delegable_grant(live_engine, real_evaluator, delegable, source):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, *_ = seed_graph(con, target_kind="dynamic_roles")
        definition = draft("permission_definitions", cp.PermissionDefinitionPayload(
            target_resource_type="dynamic_roles", action="revoke", scope_kind="tenant", risk="R0",
        ))
        storage.create_draft(definition, owner)
        permission = storage.publish(lifecycle(storage, owner, definition.resource, 1), owner)
        reference = pin(permission).model_dump(mode="json")
        grant_values = {
            "assignee_target": {"kind": "human", "subject_id": str(actor.principal_id)},
            "permission_refs": [reference],
            "expires_at": (datetime.now(UTC) + timedelta(seconds=40)).isoformat(),
        }
        if delegable:
            grant_values["delegable_permission_refs"] = [reference]
        if source == "role":
            role = draft("dynamic_roles", cp.DynamicRolePayload(permission_refs=(pin(permission),)))
            storage.create_draft(role, owner)
            published_role = storage.publish(lifecycle(storage, owner, role.resource, 1), owner)
            grant_values["permission_refs"] = []
            grant_values["role_refs"] = [pin(published_role).model_dump(mode="json")]
        assignment = draft("role_assignments", cp.RoleAssignmentPayload.model_validate_json(json.dumps(grant_values)))
        storage.create_draft(assignment, owner)
        storage.publish(lifecycle(storage, owner, assignment.resource, 1), owner)
        storage.revise(cp.RevisionCommand(target.resource, 1,
            cp.DynamicRolePayload(permission_refs=(pin(permission),)), uuid4().hex), owner)
        command = lifecycle(storage, owner, target.resource, 2)
        repo = _governed(con, real_evaluator[0], policy)
        if delegable:
            assert repo.publish(command, actor).status == "PUBLISHED"
        else:
            before = _effect_counts(con, "dynamic_roles")
            with pytest.raises(ControlPlaneError):
                repo.publish(command, actor)
            assert _effect_counts(con, "dynamic_roles") == before
        transaction.rollback()


@pytest.mark.parametrize("through", ["inherited_role", "package", "assignment_role"])
def test_transitive_publication_cannot_hide_unowned_grants(live_engine, real_evaluator, through):
    kind = "role_assignments" if through == "assignment_role" else "dynamic_roles"
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, *_ = seed_graph(con, target_kind=kind)
        definition = draft("permission_definitions", cp.PermissionDefinitionPayload(
            target_resource_type="dynamic_roles", action="revoke", scope_kind="tenant", risk="R0",
        ))
        storage.create_draft(definition, owner)
        permission = storage.publish(lifecycle(storage, owner, definition.resource, 1), owner)
        container_kind = "permission_packages" if through == "package" else "dynamic_roles"
        container = draft(container_kind, cp.PAYLOAD_MODELS[container_kind](permission_refs=(pin(permission),)))
        storage.create_draft(container, owner)
        published = storage.publish(lifecycle(storage, owner, container.resource, 1), owner)
        if through == "assignment_role":
            payload = cp.RoleAssignmentPayload.model_validate_json(json.dumps({
                "assignee_target": {"kind": "human", "subject_id": str(actor.principal_id)},
                "role_refs": [pin(published).model_dump(mode="json")],
                "expires_at": (datetime.now(UTC) + timedelta(seconds=30)).isoformat(),
            }))
        else:
            field = "package_refs" if through == "package" else "inherited_role_refs"
            payload = cp.DynamicRolePayload(**{field: (pin(published),)})
        storage.revise(cp.RevisionCommand(target.resource, 1, payload, uuid4().hex), owner)
        command = lifecycle(storage, owner, target.resource, 2)
        before = _effect_counts(con, kind)
        with pytest.raises(ControlPlaneError):
            _governed(con, real_evaluator[0], policy).publish(command, actor)
        assert _effect_counts(con, kind) == before
        transaction.rollback()


def test_publishing_role_cannot_inherit_its_own_effective_version(live_engine, real_evaluator):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, *_ = seed_graph(con, target_kind="dynamic_roles")
        previous = storage.publish(lifecycle(storage, owner, target.resource, 1), owner)
        storage.revise(cp.RevisionCommand(target.resource, 2,
            cp.DynamicRolePayload(inherited_role_refs=(pin(previous),)), uuid4().hex), owner)
        command = lifecycle(storage, owner, target.resource, 3)
        before = _effect_counts(con, "dynamic_roles")
        with pytest.raises(ControlPlaneError):
            _governed(con, real_evaluator[0], policy).publish(command, actor)
        assert _effect_counts(con, "dynamic_roles") == before
        transaction.rollback()


@pytest.mark.parametrize("subject_kind", ["missing", "human"])
def test_service_publication_requires_current_same_tenant_system_subject(
    live_engine, real_evaluator, subject_kind,
):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, *_ = seed_graph(con, target_kind="service_principals")
        subject = actor.principal_id if subject_kind == "human" else uuid4()
        storage.revise(cp.RevisionCommand(target.resource, 1,
            cp.ServicePrincipalPayload(subject_id=subject, purpose="test", environment="test"), uuid4().hex), owner)
        command = lifecycle(storage, owner, target.resource, 2)
        before = _effect_counts(con, "service_principals")
        with pytest.raises(ControlPlaneError):
            _governed(con, real_evaluator[0], policy).publish(command, actor)
        assert _effect_counts(con, "service_principals") == before
        transaction.rollback()
