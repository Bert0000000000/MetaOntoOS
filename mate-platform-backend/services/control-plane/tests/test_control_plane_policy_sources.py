"""Current policy acquisition and signed session lifetime, not issuance evidence."""

import hmac
import importlib
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest
import sqlalchemy as sa

BACKEND_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(BACKEND_ROOT / "services" / "control-plane" / "src"))
sys.path.insert(0, str(BACKEND_ROOT / "packages" / "mate-kernel" / "src"))

from mate_control_plane.domain import control_plane as cp
from mate_control_plane.services.security import ControlPlaneError
from test_control_plane_policy_providers import (
    real_evaluator as real_evaluator,  # noqa: PLC0414
)
from test_control_plane_postgres import ACTOR_A, TENANT_A, _set_runtime_role, _verify
from test_control_plane_postgres import live_engine as live_engine  # noqa: PLC0414
from test_control_plane_repository import draft, lifecycle
from test_control_plane_rls import (
    AUTH_AUDIENCE,
    AUTH_ISSUER,
    AUTH_VERIFICATION_KEY,
    RecordingSession,
    _principal_verifier,
)


def current_assertion(**changes):
    assertion_type = getattr(cp, "AuthenticationAssertionV2", None)
    assert assertion_type is not None, "current signed authentication expiry is missing"
    assertion = assertion_type(
        issuer=AUTH_ISSUER, audience=AUTH_AUDIENCE, tenant_id=uuid4(),
        principal_id=uuid4(), correlation_id=uuid4(), signature=b"",
        expires_at=datetime.now(UTC) + timedelta(minutes=2), **changes,
    )
    # Independent signed wire contract; do not compute expected bytes via production.
    message = json.dumps({
        "issuer": assertion.issuer, "audience": assertion.audience,
        "tenant_id": str(assertion.tenant_id), "principal_id": str(assertion.principal_id),
        "correlation_id": str(assertion.correlation_id), "schema_version": "2.0",
        "expires_at": assertion.expires_at.isoformat(),
    }, sort_keys=True, separators=(",", ":")).encode()
    return replace(assertion, signature=hmac.digest(AUTH_VERIFICATION_KEY, message, "sha256"))


def test_verified_current_principal_retains_signed_session_expiry():
    assertion = current_assertion()
    actor = _principal_verifier(RecordingSession([])).verify(assertion)
    assert actor.expires_at == assertion.expires_at


@pytest.mark.parametrize("tamper", ["expiry", "version", "naive", "expired"])
def test_current_assertion_rejects_tampered_or_invalid_lifetime(tamper):
    assertion = current_assertion()
    changes = {
        "expiry": {"expires_at": assertion.expires_at + timedelta(hours=1)},
        "version": {"schema_version": "1.0"},
        "naive": {"expires_at": assertion.expires_at.replace(tzinfo=None)},
        "expired": {"expires_at": datetime.now(UTC) - timedelta(seconds=1)},
    }[tamper]
    with pytest.raises(cp.AuthenticationAssertionError):
        _principal_verifier(RecordingSession([])).verify(replace(assertion, **changes))


def test_repository_requires_explicit_trusted_policy_composition():
    with pytest.raises(TypeError):
        cp.ControlPlaneRepository(RecordingSession([]))
    for fake in (None, True, object()):
        with pytest.raises(TypeError):
            cp.ControlPlaneRepository(RecordingSession([]), policy=fake)


def pin(row):
    return cp.VersionedReference(resource_id=row.resource_id, version=row.version, digest=row.digest)


def seed_graph(con, *, kind="group", action="publish", scope="tenant", target_type=None,
               target_kind="feature_flags", target_owner=None, history=False,
               permission_version=None, policy_digest="c" * 64):
    """Explicit deployment-owner seed. No reusable authorization issued by this fixture."""
    # Genesis values only; never reset existing watermarks after real grant mutations.
    con.execute(sa.text("INSERT INTO policy_watermarks(tenant_id,policy_key,watermark_value) "
                        "SELECT :tenant, key, 0 FROM unnest(ARRAY['runtime.authorization',"
                        "'runtime.relationship','runtime.revocation']) AS key ON CONFLICT DO NOTHING"),
                {"tenant": TENANT_A})
    principal = ACTOR_A
    if kind == "service_principal":
        principal = uuid4()
        con.execute(sa.text("INSERT INTO platform_subjects(subject_id,tenant_id,subject_type,subject_locator) "
                            "VALUES(:id,:tenant,'system',:locator)"),
                    {"id": principal, "tenant": TENANT_A, "locator": uuid4().hex})
    _set_runtime_role(con)
    actor = _verify(con)
    repo = cp.ControlPlaneRepository._for_persistence_owner(con)

    def publish(kind, payload):
        command = draft(kind, payload)
        repo.create_draft(command, actor)
        return repo.publish(lifecycle(repo, actor, command.resource, 1), actor)

    policy = publish("policy_versions", cp.PolicyVersionPayload(
        document_digest=policy_digest, entrypoint="control_plane/decision"))
    target = draft(target_kind)
    if target_owner is not None:
        target = replace(target, natural_values={**target.natural_values, "subject_id": target_owner})
    repo.create_draft(target, actor)
    if history:
        repo.publish(lifecycle(repo, actor, target.resource, 1), actor)
        repo.revise(cp.RevisionCommand(target.resource, 2, target.payload, uuid4().hex), actor)
    permission = publish("permission_definitions", cp.PermissionDefinitionPayload(
        target_resource_type=target_type or target_kind, action=action, scope_kind=scope,
        target_refs=() if scope != "resource" else (pin(repo.get(target.resource, actor, version=permission_version)),),
        risk="R0"))
    package = publish("permission_packages", cp.PermissionPackagePayload(permission_refs=(pin(permission),)))
    parent_role = publish("dynamic_roles", cp.DynamicRolePayload(package_refs=(pin(package),)))
    role = publish("dynamic_roles", cp.DynamicRolePayload(inherited_role_refs=(pin(parent_role),)))
    if kind in {"group", "position"}:
        command = draft("positions_groups", cp.PositionGroupPayload(member_subject_ids=(ACTOR_A,)))
        command = replace(command, natural_values={**command.natural_values, "resource_kind": kind.title()})
        repo.create_draft(command, actor)
        group = repo.publish(lifecycle(repo, actor, command.resource, 1), actor)
        target_data = {"kind": kind, "group_ref": pin(group).model_dump(mode="json")}
    elif kind == "service_principal":
        service = publish("service_principals", cp.ServicePrincipalPayload.model_validate_json(json.dumps({
            "subject_id": str(principal), "purpose": "isolated graph test", "environment": "test",
        })))
        target_data = {"kind": kind, "subject_id": str(principal), "service_ref": pin(service).model_dump(mode="json")}
    else:
        target_data = {"kind": "human", "subject_id": str(ACTOR_A)}
    expiry = datetime.now(UTC) + timedelta(minutes=1)
    assignment = publish("role_assignments", cp.RoleAssignmentPayload.model_validate_json(json.dumps({
        "assignee_target": target_data, "role_refs": [pin(role).model_dump(mode="json")],
        "expires_at": expiry.isoformat(),
    })))
    assertion = current_assertion()
    assertion = replace(assertion, tenant_id=TENANT_A, principal_id=principal)
    # Signing helper is test-only, the identity context is still verified against actual PG.
    assertion = replace(assertion, signature=hmac.digest(AUTH_VERIFICATION_KEY,
        cp._authentication_assertion_message(assertion), "sha256"))
    current_actor = _principal_verifier(con).verify(assertion)
    return repo, actor, current_actor, target, policy, assignment, expiry


@pytest.mark.parametrize("kind", ["human", "group", "position", "service_principal"])
def test_real_pg_graph_reaches_permission_through_assignment_inheritance_package(
    live_engine, real_evaluator, kind,
):
    sources = importlib.import_module("mate_control_plane.services.policy_sources")
    with live_engine.connect() as con, con.begin() as transaction:
        repo, owner, actor, target, policy, *_ = seed_graph(con, kind=kind)
        authority = sources.CurrentPolicyAuthority(
            evaluator=real_evaluator[0], bundle_refs=(("/bundle", pin(policy)),))
        governed = cp.ControlPlaneRepository(con, policy=authority)
        command = lifecycle(repo, owner, target.resource, 1)
        result = governed.publish(command, actor)
        assert result.status == "PUBLISHED"
        assert result.audit_event_id is not None
        assert governed.publish(command, actor) == result
        transaction.rollback()


def test_signed_expired_session_is_rejected_even_with_a_valid_mac():
    assertion = replace(current_assertion(), expires_at=datetime.now(UTC) - timedelta(seconds=1))
    assertion = replace(assertion, signature=hmac.digest(AUTH_VERIFICATION_KEY,
        cp._authentication_assertion_message(assertion), "sha256"))
    with pytest.raises(cp.AuthenticationAssertionError):
        _principal_verifier(RecordingSession([])).verify(assertion)


@pytest.mark.parametrize("change", ["tenant_id", "principal_id", "source_digest", "model_digest",
                                    "action", "policy_watermark", "policy_bundle_revisions", "expires_at",
                                    "watermark_type"])
def test_repository_rejects_any_provider_binding_substitution(live_engine, real_evaluator, monkeypatch, change):
    sources = importlib.import_module("mate_control_plane.services.policy_sources")
    with live_engine.connect() as con, con.begin() as transaction:
        repo, owner, actor, target, policy, *_ = seed_graph(con)
        evaluator = real_evaluator[0]
        original = evaluator.evaluate

        def substitute(source):
            result = original(source)
            changes = {"tenant_id": uuid4(), "principal_id": uuid4(), "source_digest": "0" * 64,
                       "model_digest": "0" * 64, "action": "read", "policy_watermark": 0,
                       "policy_bundle_revisions": {"/bundle": "a" * 64},
                       "expires_at": result.expires_at + timedelta(seconds=1)}
            if change == "watermark_type":
                return result.model_copy(update={"policy_watermark": float(result.policy_watermark)})
            return result.model_copy(update={change: changes[change]})

        monkeypatch.setattr(evaluator, "evaluate", substitute)
        governed = cp.ControlPlaneRepository(con, policy=sources.CurrentPolicyAuthority(
            evaluator=evaluator, bundle_refs=(("/bundle", pin(policy)),)))
        with pytest.raises(ControlPlaneError):
            governed.publish(lifecycle(repo, owner, target.resource, 1), actor)
        assert repo.get(target.resource, owner).version == 1
        transaction.rollback()


@pytest.mark.parametrize("during", ["provider", "impact"])
def test_expiry_during_work_cannot_write_after_authorization(live_engine, real_evaluator, monkeypatch, during):
    sources = importlib.import_module("mate_control_plane.services.policy_sources")
    with live_engine.connect() as con, con.begin() as transaction:
        repo, owner, actor, target, policy, *_ = seed_graph(con)
        assertion = replace(current_assertion(), tenant_id=TENANT_A, principal_id=ACTOR_A,
                            expires_at=datetime.now(UTC) + timedelta(seconds=1))
        assertion = replace(assertion, signature=hmac.digest(AUTH_VERIFICATION_KEY,
            cp._authentication_assertion_message(assertion), "sha256"))
        actor = _principal_verifier(con).verify(assertion)
        evaluator = real_evaluator[0]
        governed = cp.ControlPlaneRepository(con, policy=sources.CurrentPolicyAuthority(
            evaluator=evaluator, bundle_refs=(("/bundle", pin(policy)),)))
        command = lifecycle(repo, owner, target.resource, 1)
        receiver = evaluator if during == "provider" else governed
        name = "evaluate" if during == "provider" else "_impact"
        original = getattr(receiver, name)

        def delayed(*args, **kwargs):
            result = original(*args, **kwargs)
            time.sleep(max(0, (assertion.expires_at - datetime.now(UTC)).total_seconds()) + 0.05)
            return result

        monkeypatch.setattr(receiver, name, delayed)
        with pytest.raises(ControlPlaneError):
            governed.publish(command, actor)
        assert repo.get(target.resource, owner).version == 1
        transaction.rollback()


def test_missing_watermark_is_typed_denial_before_provider(live_engine, real_evaluator, monkeypatch):
    sources = importlib.import_module("mate_control_plane.services.policy_sources")
    with live_engine.connect() as con, con.begin() as transaction:
        repo, owner, actor, target, policy, *_ = seed_graph(con)
        command = lifecycle(repo, owner, target.resource, 1)
        con.exec_driver_sql("RESET ROLE")
        con.execute(sa.text("DELETE FROM policy_watermarks WHERE tenant_id=:tenant "
                            "AND policy_key='runtime.revocation'"), {"tenant": TENANT_A})
        _set_runtime_role(con)
        evaluator = real_evaluator[0]

        def must_not_evaluate(source):
            pytest.fail("missing source was sent to provider")

        monkeypatch.setattr(evaluator, "evaluate", must_not_evaluate)
        governed = cp.ControlPlaneRepository(con, policy=sources.CurrentPolicyAuthority(
            evaluator=evaluator, bundle_refs=(("/bundle", pin(policy)),)))
        with pytest.raises(ControlPlaneError) as error, con.begin_nested():
            governed.publish(command, actor)
        assert error.value.code == "POLICY_DENIED"
        transaction.rollback()


@pytest.mark.parametrize("changes", [
    {"action": "read"}, {"target_type": "dynamic_roles"}, {"scope": "self"},
])
def test_real_graph_wrong_action_resource_or_self_scope_cannot_authorize(
    live_engine, real_evaluator, changes,
):
    sources = importlib.import_module("mate_control_plane.services.policy_sources")
    with live_engine.connect() as con, con.begin() as transaction:
        repo, owner, actor, target, policy, *_ = seed_graph(con, **changes)
        governed = cp.ControlPlaneRepository(con, policy=sources.CurrentPolicyAuthority(
            evaluator=real_evaluator[0], bundle_refs=(("/bundle", pin(policy)),)))
        with pytest.raises(ControlPlaneError) as error:
            governed.publish(lifecycle(repo, owner, target.resource, 1), actor)
        assert error.value.code == "POLICY_DENIED"
        assert repo.get(target.resource, owner).version == 1
        transaction.rollback()


@pytest.mark.parametrize("mutation", ["new_draft", "revoked", "replaced", "stale_pin"])
def test_current_assignment_sources_preserve_draft_and_fence_terminal_or_stale_refs(
    live_engine, real_evaluator, mutation,
):
    sources = importlib.import_module("mate_control_plane.services.policy_sources")
    with live_engine.connect() as con, con.begin() as transaction:
        repo, owner, actor, target, policy, assignment, *_ = seed_graph(con)
        reference = cp.ResourceRef(resource_type="role_assignments", resource_id=assignment.resource_id)
        if mutation == "stale_pin":
            old_role = assignment.payload.role_refs[0]
            role_ref = cp.ResourceRef(resource_type="dynamic_roles", resource_id=old_role.resource_id)
            role = repo.get(role_ref, owner)
            repo.revise(cp.RevisionCommand(role_ref, 2, role.payload, uuid4().hex), owner)
            repo.publish(lifecycle(repo, owner, role_ref, 3), owner)
        elif mutation in {"new_draft", "replaced"}:
            proposal = assignment.payload
            repo.revise(cp.RevisionCommand(reference, 2, proposal, uuid4().hex), owner)
            if mutation == "replaced":
                repo.publish(lifecycle(repo, owner, reference, 3), owner)
        else:
            repo.revoke(lifecycle(repo, owner, reference, 2, "revoke"), owner)
        governed = cp.ControlPlaneRepository(con, policy=sources.CurrentPolicyAuthority(
            evaluator=real_evaluator[0], bundle_refs=(("/bundle", pin(policy)),)))
        command = lifecycle(repo, owner, target.resource, 1)
        if mutation in {"new_draft", "replaced"}:
            assert governed.publish(command, actor).status == "PUBLISHED"
        else:
            with pytest.raises(ControlPlaneError):
                governed.publish(command, actor)
            assert repo.get(target.resource, owner).version == 1
        transaction.rollback()


@pytest.mark.parametrize("operation", ["get", "list", "impact", "create", "revise", "retire", "revoke", "archive"])
def test_every_repository_operation_requires_its_current_action(live_engine, real_evaluator, operation):
    sources = importlib.import_module("mate_control_plane.services.policy_sources")
    with live_engine.connect() as con, con.begin() as transaction:
        repo, owner, actor, target, policy, *_ = seed_graph(con)
        governed = cp.ControlPlaneRepository(con, policy=sources.CurrentPolicyAuthority(
            evaluator=real_evaluator[0], bundle_refs=(("/bundle", pin(policy)),)))
        commands = {
            "get": lambda: governed.get(target.resource, actor),
            "list": lambda: governed.list_resources("feature_flags", actor),
            "impact": lambda: governed.impact(target.resource, actor),
            "create": lambda: governed.create_draft(draft("feature_flags"), actor),
            "revise": lambda: governed.revise(cp.RevisionCommand(target.resource, 1, cp.FeatureFlagPayload(), uuid4().hex), actor),
        }
        with pytest.raises(ControlPlaneError):
            if operation in commands:
                commands[operation]()
            else:
                getattr(governed, operation)(lifecycle(repo, owner, target.resource, 1, operation), actor)
        assert repo.get(target.resource, owner).version == 1
        transaction.rollback()


def test_source_backed_fga_allow_still_obeys_real_opa_deny(live_engine, real_evaluator):
    sources = importlib.import_module("mate_control_plane.services.policy_sources")
    with live_engine.connect() as con, con.begin() as transaction:
        repo, owner, actor, target, policy, *_ = seed_graph(con, action="retire")
        governed = cp.ControlPlaneRepository(con, policy=sources.CurrentPolicyAuthority(
            evaluator=real_evaluator[0], bundle_refs=(("/bundle", pin(policy)),)))
        with pytest.raises(ControlPlaneError) as error:
            governed.retire(lifecycle(repo, owner, target.resource, 1, "retire"), actor)
        assert error.value.code == "POLICY_DENIED"
        assert repo.get(target.resource, owner).version == 1
        transaction.rollback()


def test_source_changed_inside_provider_wait_rolls_back_command_and_evidence(live_engine, real_evaluator, monkeypatch):
    sources = importlib.import_module("mate_control_plane.services.policy_sources")
    with live_engine.connect() as con, con.begin() as transaction:
        repo, owner, actor, target, policy, assignment, *_ = seed_graph(con)
        reference = cp.ResourceRef(resource_type="role_assignments", resource_id=assignment.resource_id)
        command = lifecycle(repo, owner, target.resource, 1)
        evaluator = real_evaluator[0]
        original = evaluator.evaluate

        def changed(source):
            result = original(source)
            repo.revoke(lifecycle(repo, owner, reference, 2, "revoke"), owner)
            return result

        monkeypatch.setattr(evaluator, "evaluate", changed)
        governed = cp.ControlPlaneRepository(con, policy=sources.CurrentPolicyAuthority(
            evaluator=evaluator, bundle_refs=(("/bundle", pin(policy)),)))
        before = con.execute(sa.text("SELECT count(*) FROM control_plane_outbox")).scalar_one()
        with pytest.raises(ControlPlaneError), con.begin_nested():
            governed.publish(command, actor)
        assert repo.get(target.resource, owner).version == 1
        assert repo.get(reference, owner) == assignment
        assert con.execute(sa.text("SELECT count(*) FROM control_plane_outbox")).scalar_one() == before
        transaction.rollback()


def test_exact_replay_reauthorizes_after_grant_revocation(live_engine, real_evaluator):
    sources = importlib.import_module("mate_control_plane.services.policy_sources")
    with live_engine.connect() as con, con.begin() as transaction:
        repo, owner, actor, target, policy, assignment, *_ = seed_graph(con)
        governed = cp.ControlPlaneRepository(con, policy=sources.CurrentPolicyAuthority(
            evaluator=real_evaluator[0], bundle_refs=(("/bundle", pin(policy)),)))
        command = lifecycle(repo, owner, target.resource, 1)
        result = governed.publish(command, actor)
        reference = cp.ResourceRef(resource_type="role_assignments", resource_id=assignment.resource_id)
        repo.revoke(lifecycle(repo, owner, reference, 2, "revoke"), owner)
        with pytest.raises(ControlPlaneError):
            governed.publish(command, actor)
        assert repo.get(target.resource, owner) == result
        transaction.rollback()


def test_governed_access_rejects_legacy_principal_even_when_source_graph_allows(live_engine, real_evaluator):
    sources = importlib.import_module("mate_control_plane.services.policy_sources")
    with live_engine.connect() as con, con.begin() as transaction:
        repo, owner, _, target, policy, *_ = seed_graph(con)
        governed = cp.ControlPlaneRepository(con, policy=sources.CurrentPolicyAuthority(
            evaluator=real_evaluator[0], bundle_refs=(("/bundle", pin(policy)),)))
        with pytest.raises(ControlPlaneError):
            governed.publish(lifecycle(repo, owner, target.resource, 1), owner)
        assert repo.get(target.resource, owner).version == 1
        transaction.rollback()


@pytest.mark.parametrize("statement", [
    "UPDATE platform_subjects SET is_enabled=false WHERE subject_id=:subject",
    "UPDATE policy_watermarks SET watermark_value=watermark_value+1 WHERE tenant_id=:tenant AND policy_key='runtime.authorization'",
    "DELETE FROM policy_watermarks WHERE tenant_id=:tenant AND policy_key='runtime.revocation'",
])
def test_existing_foundation_writes_block_during_real_provider_evaluation(
    live_engine, real_evaluator, monkeypatch, statement,
):
    sources = importlib.import_module("mate_control_plane.services.policy_sources")
    # Commit the source seed so seed writes themselves cannot explain row-lock blocking.
    with live_engine.begin() as seed:
        repo, owner, actor, target, policy, assignment, *_ = seed_graph(seed)
    competitor = sa.create_engine(live_engine.url)
    try:
        with live_engine.connect() as con, con.begin() as transaction:
            _set_runtime_role(con)
            repo = cp.ControlPlaneRepository._for_persistence_owner(con)
            evaluator = real_evaluator[0]
            original = evaluator.evaluate

            def conflicting_write():
                try:
                    with competitor.begin() as writer:
                        writer.exec_driver_sql("SET LOCAL lock_timeout='200ms'")
                        writer.execute(sa.text(statement), {"tenant": TENANT_A, "subject": ACTOR_A})
                except sa.exc.DBAPIError as error:
                    return error.orig.sqlstate
                return "unexpected committed change"

            def while_locked(source):
                with ThreadPoolExecutor(max_workers=1) as pool:
                    assert pool.submit(conflicting_write).result(timeout=5) == "55P03"
                return original(source)

            monkeypatch.setattr(evaluator, "evaluate", while_locked)
            governed = cp.ControlPlaneRepository(con, policy=sources.CurrentPolicyAuthority(
                evaluator=evaluator, bundle_refs=(("/bundle", pin(policy)),)))
            assert governed.publish(lifecycle(repo, owner, target.resource, 1), actor).version == 2
            transaction.rollback()
    finally:
        competitor.dispose()
        # Terminalize this committed test grant; no reset or deletion of prior evidence.
        with live_engine.begin() as cleanup:
            _set_runtime_role(cleanup)
            repo = cp.ControlPlaneRepository._for_persistence_owner(cleanup)
            owner = _verify(cleanup)
            reference = cp.ResourceRef(resource_type="role_assignments", resource_id=assignment.resource_id)
            repo.revoke(lifecycle(repo, owner, reference, 2, "revoke"), owner)
