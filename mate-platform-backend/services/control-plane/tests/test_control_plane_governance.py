"""Governed publication must reject authority amplification before any effect."""

import hmac
import json
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
import sqlalchemy as sa
from test_control_plane_policy_sources import (
    ControlPlaneError,
    cp,
    current_assertion,
    pin,
    seed_graph,
)
from test_control_plane_policy_sources import (
    live_engine as live_engine,  # noqa: PLC0414
)
from test_control_plane_policy_sources import (
    real_evaluator as real_evaluator,  # noqa: PLC0414
)
from test_control_plane_postgres import (
    ACTOR_A_ALT,
    ACTOR_B,
    DISABLED_A,
    EMPLOYEE_A,
    TENANT_A,
    _set_runtime_role,
)
from test_control_plane_repository import draft, lifecycle
from test_control_plane_rls import AUTH_VERIFICATION_KEY, _principal_verifier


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


def _candidate_delegation_fixture(con, *, through="direct"):
    storage, owner, actor, target, policy, publisher_assignment, *_ = seed_graph(
        con, target_kind="role_assignments",
    )

    def publish(kind, payload):
        item = draft(kind, payload)
        storage.create_draft(item, owner)
        return storage.publish(lifecycle(storage, owner, item.resource, 1), owner)

    permission = publish("permission_definitions", cp.PermissionDefinitionPayload(
        target_resource_type="dynamic_roles", action="read", scope_kind="tenant", risk="R0",
    ))
    ref = pin(permission)
    expiry = datetime.now(UTC) + timedelta(seconds=50)
    # Both real actors can publish assignments and explicitly delegate P. Q below
    # is never held by the candidate, regardless of the initiating actor's rights.
    for human in (actor.principal_id, ACTOR_A_ALT):
        publish("role_assignments", cp.RoleAssignmentPayload.model_validate_json(json.dumps({
            "assignee_target": {"kind": "human", "subject_id": str(human)},
            "role_refs": publisher_assignment.payload.model_dump(mode="json")["role_refs"],
            "permission_refs": [ref.model_dump(mode="json")],
            "delegable_permission_refs": [ref.model_dump(mode="json")],
            "expires_at": expiry.isoformat(),
        })))
    fields = {"permission_refs": [ref.model_dump(mode="json")]}
    if through != "direct":
        if through == "package":
            package = publish("permission_packages", cp.PermissionPackagePayload(permission_refs=(ref,)))
            base = publish("dynamic_roles", cp.DynamicRolePayload(package_refs=(pin(package),)))
        else:
            base = publish("dynamic_roles", cp.DynamicRolePayload(permission_refs=(ref,)))
        inherited = publish("dynamic_roles", cp.DynamicRolePayload(inherited_role_refs=(pin(base),)))
        fields = {"role_refs": [pin(inherited).model_dump(mode="json")]}
    candidate_values = {
        "assignee_target": {"kind": "human", "subject_id": str(actor.principal_id)},
        "expires_at": expiry.isoformat(), **fields,
    }
    assertion = replace(current_assertion(), tenant_id=TENANT_A, principal_id=ACTOR_A_ALT)
    assertion = replace(assertion, signature=hmac.digest(
        AUTH_VERIFICATION_KEY, cp._authentication_assertion_message(assertion), "sha256",
    ))
    other_actor = _principal_verifier(con).verify(assertion)
    return storage, owner, actor, other_actor, target, policy, ref, candidate_values, publish


@pytest.mark.parametrize("invalid", ["unheld", "wrong_owner", "stale", "terminal"])
def test_candidate_assignment_rejects_invalid_delegable_subset_without_poisoning_sources(
    live_engine, real_evaluator, invalid,
):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, other_actor, target, policy, held, values, publish = _candidate_delegation_fixture(con)
        if invalid == "wrong_owner":
            other = publish("permission_packages", cp.PermissionPackagePayload(permission_refs=(held,)))
        else:
            other = publish("permission_definitions", cp.PermissionDefinitionPayload(
                target_resource_type="dynamic_roles", action="archive", scope_kind="tenant", risk="R0",
            ))
        unheld = pin(other)
        other_resource = cp.ResourceRef(resource_type=other.resource_type, resource_id=other.resource_id)
        if invalid == "stale":
            storage.revise(cp.RevisionCommand(other_resource, other.version,
                cp.PermissionDefinitionPayload(target_resource_type="dynamic_roles", action="archive",
                    scope_kind="tenant", risk="R0", description="new current version"), uuid4().hex), owner)
            storage.publish(lifecycle(storage, owner, other_resource, other.version + 1), owner)
        elif invalid == "terminal":
            storage.retire(lifecycle(storage, owner, other_resource, other.version, action="retire"), owner)
        candidate = cp.RoleAssignmentPayload.model_validate_json(json.dumps({
            **values, "delegable_permission_refs": [unheld.model_dump(mode="json")],
        }))
        storage.revise(cp.RevisionCommand(target.resource, 1, candidate, uuid4().hex), owner)
        command = lifecycle(storage, owner, target.resource, 2)
        repo = _governed(con, real_evaluator[0], policy)
        before = _effect_counts(con, "role_assignments")
        with pytest.raises(ControlPlaneError):
            repo.publish(command, actor)
        assert _effect_counts(con, "role_assignments") == before
        # A different valid actor can still publish a real grant in this tenant:
        # rejection did not admit a source that poisons later delegate questions.
        valid = draft("role_assignments", cp.RoleAssignmentPayload.model_validate_json(json.dumps({
            **values, "delegable_permission_refs": [held.model_dump(mode="json")],
        })))
        storage.create_draft(valid, owner)
        result = repo.publish(lifecycle(storage, owner, valid.resource, 1), other_actor)
        assert result.status == "PUBLISHED"
        transaction.rollback()


@pytest.mark.parametrize("through", ["direct", "inherited", "package"])
def test_candidate_assignment_accepts_exact_current_delegable_subset(live_engine, real_evaluator, through):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, _, target, policy, held, values, _ = _candidate_delegation_fixture(con, through=through)
        payload = cp.RoleAssignmentPayload.model_validate_json(json.dumps({
            **values, "delegable_permission_refs": [held.model_dump(mode="json")],
        }))
        storage.revise(cp.RevisionCommand(target.resource, 1, payload, uuid4().hex), owner)
        repo = _governed(con, real_evaluator[0], policy)
        command = lifecycle(storage, owner, target.resource, 2)
        published = repo.publish(command, actor)
        assert published.status == "PUBLISHED"
        assert repo.publish(command, actor) == published
        transaction.rollback()


def _campaign_fixture(con):
    storage, owner, actor, target, policy, assignment, _ = seed_graph(
        con, target_kind="access_review_campaigns",
    )
    payload = cp.AccessReviewCampaignPayload(
        reviewer_subject_ids=(ACTOR_A_ALT,), assignment_refs=(pin(assignment),),
        due_at=datetime.now(UTC) + timedelta(seconds=30),
    )
    return storage, owner, actor, target, policy, payload


@pytest.mark.parametrize("invalid", [
    "no_reviewers", "duplicate_reviewers", "no_assignments", "no_due_at", "past_due",
])
def test_campaign_publication_rejects_incomplete_declaration(live_engine, real_evaluator, invalid):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, payload = _campaign_fixture(con)
        changes = {
            "no_reviewers": {"reviewer_subject_ids": ()},
            "duplicate_reviewers": {"reviewer_subject_ids": (ACTOR_A_ALT, ACTOR_A_ALT)},
            "no_assignments": {"assignment_refs": ()},
            "no_due_at": {"due_at": None},
            "past_due": {"due_at": datetime.now(UTC) - timedelta(seconds=1)},
        }
        # Incomplete proposals remain editable drafts; publication is the boundary.
        storage.revise(cp.RevisionCommand(target.resource, 1,
            cp.AccessReviewCampaignPayload(**{**payload.model_dump(), **changes[invalid]}), uuid4().hex), owner)
        command = lifecycle(storage, owner, target.resource, 2)
        before = _effect_counts(con, "access_review_campaigns")
        with pytest.raises(ControlPlaneError):
            _governed(con, real_evaluator[0], policy).publish(command, actor)
        assert _effect_counts(con, "access_review_campaigns") == before
        transaction.rollback()


@pytest.mark.parametrize("reviewer", [ACTOR_B, DISABLED_A, EMPLOYEE_A, None])
def test_campaign_publication_requires_current_enabled_human_reviewers(
    live_engine, real_evaluator, reviewer,
):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, payload = _campaign_fixture(con)
        storage.revise(cp.RevisionCommand(target.resource, 1,
            payload.model_copy(update={"reviewer_subject_ids": (reviewer or uuid4(),)}), uuid4().hex), owner)
        command = lifecycle(storage, owner, target.resource, 2)
        before = _effect_counts(con, "access_review_campaigns")
        with pytest.raises(ControlPlaneError):
            _governed(con, real_evaluator[0], policy).publish(command, actor)
        assert _effect_counts(con, "access_review_campaigns") == before
        transaction.rollback()


@pytest.mark.parametrize("invalid", ["wrong_owner", "draft", "stale", "revoked"])
def test_campaign_publication_requires_exact_current_assignment_refs(live_engine, real_evaluator, invalid):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, payload = _campaign_fixture(con)
        kind = "permission_packages" if invalid == "wrong_owner" else "role_assignments"
        assignment_payload = storage.get(cp.ResourceRef(resource_type="role_assignments",
            resource_id=payload.assignment_refs[0].resource_id), owner).payload
        other = draft(kind, cp.PermissionPackagePayload() if invalid == "wrong_owner" else assignment_payload)
        storage.create_draft(other, owner)
        reference = pin(storage.get(other.resource, owner))
        if invalid != "draft":
            reference = pin(storage.publish(lifecycle(storage, owner, other.resource, 1), owner))
        if invalid == "stale":
            storage.revise(cp.RevisionCommand(other.resource, 2, other.payload, uuid4().hex), owner)
            storage.publish(lifecycle(storage, owner, other.resource, 3), owner)
        elif invalid == "revoked":
            storage.revoke(lifecycle(storage, owner, other.resource, 2, action="revoke"), owner)
        storage.revise(cp.RevisionCommand(target.resource, 1,
            payload.model_copy(update={"assignment_refs": (reference,)}), uuid4().hex), owner)
        command = lifecycle(storage, owner, target.resource, 2)
        before = _effect_counts(con, "access_review_campaigns")
        with pytest.raises(ControlPlaneError):
            _governed(con, real_evaluator[0], policy).publish(command, actor)
        assert _effect_counts(con, "access_review_campaigns") == before
        transaction.rollback()


@pytest.mark.parametrize("assignment_state", ["current", "newer_draft", "expired"])
def test_valid_campaign_publication_preserves_assignment_authority_and_replays_once(
    live_engine, real_evaluator, assignment_state,
):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, payload = _campaign_fixture(con)
        assignment_payload = storage.get(cp.ResourceRef(resource_type="role_assignments",
            resource_id=payload.assignment_refs[0].resource_id), owner).payload
        assignment = draft("role_assignments", assignment_payload.model_copy(update={
            "expires_at": datetime.now(UTC) - timedelta(seconds=1),
        }))
        storage.create_draft(assignment, owner)
        published = storage.publish(lifecycle(storage, owner, assignment.resource, 1), owner)
        if assignment_state != "current":
            payload = payload.model_copy(update={"assignment_refs": (pin(published),)})
        if assignment_state == "newer_draft":
            storage.revise(cp.RevisionCommand(assignment.resource, 2,
                cp.RoleAssignmentPayload(note="future edit"), uuid4().hex), owner)
        storage.revise(cp.RevisionCommand(target.resource, 1, payload, uuid4().hex), owner)
        command = lifecycle(storage, owner, target.resource, 2)
        assignment_before = _effect_counts(con, "role_assignments")[0]
        before = _effect_counts(con, "access_review_campaigns")
        repo = _governed(con, real_evaluator[0], policy)
        result = repo.publish(command, actor)
        assert result.status == "PUBLISHED" and result.version == 3
        assert result.audit_event_id and result.outbox_event_id
        after = _effect_counts(con, "access_review_campaigns")
        assert after == (before[0] + 1, before[1] + 1, before[2] + 1, before[3] + 1)
        assert repo.publish(command, actor) == result
        assert _effect_counts(con, "access_review_campaigns") == after
        assert _effect_counts(con, "role_assignments")[0] == assignment_before
        transaction.rollback()


def test_campaign_due_at_is_rechecked_immediately_before_append(live_engine, real_evaluator, monkeypatch):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, payload = _campaign_fixture(con)
        storage.revise(cp.RevisionCommand(target.resource, 1, payload, uuid4().hex), owner)
        command = lifecycle(storage, owner, target.resource, 2)
        repo = _governed(con, real_evaluator[0], policy)
        original_append = repo._append

        class AdvancedClock:
            @staticmethod
            def now(zone):
                return payload.due_at + timedelta(seconds=1)

        def append_after_due(*args, **kwargs):
            monkeypatch.setattr(cp, "datetime", AdvancedClock)
            return original_append(*args, **kwargs)

        monkeypatch.setattr(repo, "_append", append_after_due)
        before = _effect_counts(con, "access_review_campaigns")
        with pytest.raises(ControlPlaneError):
            repo.publish(command, actor)
        assert _effect_counts(con, "access_review_campaigns") == before
        transaction.rollback()
