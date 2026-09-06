"""Round-one current-source regressions using actual PG and isolated real engines."""

import hashlib
import hmac
import json
import os
import sys
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid4

import httpx
import pytest
import sqlalchemy as sa

BACKEND_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(BACKEND_ROOT / "services" / "control-plane" / "src"))
sys.path.insert(0, str(BACKEND_ROOT / "packages" / "mate-kernel" / "src"))

from mate_control_plane.domain import control_plane as cp
from mate_control_plane.services.authorization import ProviderPolicyEvaluator
from mate_control_plane.services.policy_sources import CurrentPolicyAuthority
from mate_control_plane.services.security import ControlPlaneError
from test_control_plane_policy_providers import DisposableEngineTransport
from test_control_plane_policy_providers import (
    real_evaluator as real_evaluator,  # noqa: PLC0414
)
from test_control_plane_policy_sources import current_assertion, pin, seed_graph
from test_control_plane_postgres import (
    ACTOR_A,
    ACTOR_A_ALT,
    ACTOR_B,
    TENANT_A,
    TENANT_B,
    _set_runtime_role,
    _verify,
)
from test_control_plane_postgres import live_engine as live_engine  # noqa: PLC0414
from test_control_plane_repository import draft, lifecycle
from test_control_plane_rls import AUTH_VERIFICATION_KEY, _principal_verifier

READ_BUNDLE = Path(__file__).parent / "fixtures" / "source-read-policy-bundle"
READ_DIGEST = json.loads((READ_BUNDLE / ".manifest").read_text())["revision"]


@pytest.fixture
def read_evaluator(real_evaluator):
    """Same real FGA model, separate real OPA with read/publish test policy."""
    assert hashlib.sha256((READ_BUNDLE / "policy.rego").read_text().encode()).hexdigest() == READ_DIGEST
    opa = os.environ.get("METAPLATFORM_CP3B_READ_OPA_URL")
    assert opa and opa.startswith("http://127.0.0.1:"), "task-owned read OPA is required"
    _, _, fga, store, model = real_evaluator
    with httpx.Client(transport=DisposableEngineTransport(fga, opa)) as client:
        yield ProviderPolicyEvaluator(client=client, openfga_url="https://fga.invalid",
            store_id=store, model_id=model, opa_url="https://opa.invalid")


def governed(con, evaluator, policy):
    return cp.ControlPlaneRepository(con, policy=CurrentPolicyAuthority(
        evaluator=evaluator, bundle_refs=(("/bundle", pin(policy)),)))


def state(con, target):
    """Read-only disposable storage-owner diagnostics, never an allow fixture."""
    con.exec_driver_sql("RESET ROLE")
    events = tuple(con.execute(sa.text("SELECT (SELECT count(*) FROM audit_events), "
                                      "(SELECT count(*) FROM outbox_events), "
                                      "(SELECT count(*) FROM control_plane_outbox)")).one())
    watermarks = tuple(con.execute(sa.text("SELECT tenant_id,policy_key,watermark_value "
                                           "FROM policy_watermarks ORDER BY tenant_id,policy_key")))
    rows = tuple(con.execute(sa.text(f"SELECT id,version,status,digest,audit_event_id,outbox_event_id "
        f"FROM {target.resource_type} WHERE tenant_id=:tenant AND resource_id=:id ORDER BY version"),
        {"tenant": TENANT_A, "id": target.resource_id}))
    _set_runtime_role(con)
    return events, watermarks, rows


@pytest.mark.parametrize("allowed_version,options,want_version,allowed", [
    (3, {}, 3, True), (1, {}, 3, False),
    (1, {"version": 1}, 1, True), (3, {"version": 1}, 1, False),
    (2, {"effective": True}, 2, True), (3, {"effective": True}, 2, False),
])
def test_i1_get_authorizes_the_exact_returned_immutable_version(
    live_engine, read_evaluator, allowed_version, options, want_version, allowed,
):
    with live_engine.connect() as con, con.begin() as transaction:
        owner_repo, owner, actor, target, policy, *_ = seed_graph(con,
            action="read", scope="resource", history=True,
            permission_version=allowed_version, policy_digest=READ_DIGEST)
        repo = governed(con, read_evaluator, policy)
        expected = owner_repo.get(target.resource, owner, version=want_version)
        before = state(con, target.resource)
        if allowed:
            result = repo.get(target.resource, actor, **options)
            assert result == expected
            assert result.version == want_version
        else:
            with pytest.raises(ControlPlaneError) as error:
                repo.get(target.resource, actor, **options)
            assert error.value.code == "POLICY_DENIED"
        assert state(con, target.resource) == before
        transaction.rollback()


@pytest.mark.parametrize("owner_id,allowed", [(ACTOR_A, True), (ACTOR_A_ALT, False)])
def test_g1_self_scope_uses_the_actual_profile_owner(live_engine, read_evaluator, owner_id, allowed):
    with live_engine.connect() as con, con.begin() as transaction:
        _, _, actor, target, policy, *_ = seed_graph(con, action="read", scope="self",
            target_kind="user_profiles", target_owner=owner_id, policy_digest=READ_DIGEST)
        repo = governed(con, read_evaluator, policy)
        before = state(con, target.resource)
        if allowed:
            assert repo.get(target.resource, actor).resource_id == target.resource.resource_id
        else:
            with pytest.raises(ControlPlaneError):
                repo.get(target.resource, actor)
        assert state(con, target.resource) == before
        transaction.rollback()


@pytest.mark.parametrize("operation", ["impact", "replay"])
@pytest.mark.parametrize("ceiling", ["session", "assignment"])
def test_i2_return_checks_advancing_session_and_fact_ceiling(
    live_engine, read_evaluator, monkeypatch, operation, ceiling,
):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, _, fact_expiry = seed_graph(con,
            action="read" if operation == "impact" else "publish", policy_digest=READ_DIGEST)
        session_expiry = datetime.now(UTC) + timedelta(seconds=20 if ceiling == "session" else 120)
        assertion = replace(current_assertion(), tenant_id=TENANT_A, principal_id=ACTOR_A,
                            expires_at=session_expiry)
        assertion = replace(assertion, signature=hmac.digest(AUTH_VERIFICATION_KEY,
            cp._authentication_assertion_message(assertion), "sha256"))
        actor = _principal_verifier(con).verify(assertion)
        boundary = min(session_expiry, fact_expiry)
        crossed = False

        class AdvancingClock(datetime):
            @classmethod
            def now(cls, tz=None):
                return boundary + timedelta(microseconds=1) if crossed else datetime.now(tz)

        class RetryLookupSession:
            def execute(self, statement, parameters=None):
                nonlocal crossed
                result = con.execute(statement, parameters)
                if delay_lookup and "AS retries LIMIT 1" in str(statement):
                    crossed = True
                return result

        delay_lookup = False
        repo = governed(RetryLookupSession(), read_evaluator, policy)
        command = lifecycle(storage, owner, target.resource, 1)
        original = repo.publish(command, actor) if operation == "replay" else None
        before = state(con, target.resource)
        if operation == "impact":
            original_impact = repo._impact

            def expired_after_impact(*args):
                nonlocal crossed
                report = original_impact(*args)
                crossed = True
                return report

            monkeypatch.setattr(repo, "_impact", expired_after_impact)
        else:
            delay_lookup = True
        monkeypatch.setattr(cp, "datetime", AdvancingClock)
        with pytest.raises(ControlPlaneError) as error:
            repo.impact(target.resource, actor) if operation == "impact" else repo.publish(command, actor)
        assert error.value.code == "POLICY_DENIED"
        assert crossed
        assert state(con, target.resource) == before
        if original is not None:
            assert storage.get(target.resource, owner) == original
        transaction.rollback()


def raw_negative_sources(con, table, entries, *, tenant=TENANT_A, actor=ACTOR_A):
    """Deliberately malformed current source rows from a storage-owner corruption fixture.

    The arbitrary Digests are NOT successful authority or published business evidence.
    They only let cycle/orphan defenses inspect corrupt imported owner state.
    """
    assert table in {"positions_groups", "dynamic_roles"}
    owner = _verify(con, tenant_id=tenant, principal_id=actor)
    cp.ControlPlaneRepository._for_persistence_owner(con).set_transaction_context(owner)
    extra_columns = "resource_kind,position_group_key" if table == "positions_groups" else "role_code"
    extra_values = "'Group',:key" if table == "positions_groups" else ":key"
    values = [{"id": uuid4(), "tenant": tenant, "resource": identifier, "actor": actor,
               "digest": "d" * 64, "key": uuid4().hex, "payload": json.dumps(payload)}
              for identifier, payload in entries]
    con.execute(sa.text(f"INSERT INTO {table} (id,tenant_id,resource_id,version,status,created_by,updated_by,"
        f"digest,natural_key,payload,idempotency_operation,idempotency_key,{extra_columns}) "
        f"VALUES(:id,:tenant,:resource,1,'PUBLISHED',:actor,:actor,:digest,:key,CAST(:payload AS jsonb),"
        f"'publish',:key,{extra_values})"), values)


def corrupt_ref(identifier):
    return {"resource_id": str(identifier), "version": 1, "digest": "d" * 64}


@pytest.mark.parametrize("case", ["cross_tenant", "orphan_group", "orphan_package", "group_cycle", "role_cycle",
                                  "long_group_chain", "long_role_chain"])
def test_g1_invalid_current_graph_denies_before_provider_and_preserves_state(
    live_engine, real_evaluator, monkeypatch, case,
):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, *_ = seed_graph(con)
        if case == "cross_tenant":
            foreign = uuid4()
            raw_negative_sources(con, "positions_groups", [(foreign, {})], tenant=TENANT_B, actor=ACTOR_B)
            raw_negative_sources(con, "positions_groups", [(uuid4(), {"parent_refs": [corrupt_ref(foreign)]})])
        elif case == "orphan_group":
            raw_negative_sources(con, "positions_groups", [(uuid4(), {"parent_refs": [corrupt_ref(uuid4())]})])
        elif case == "orphan_package":
            raw_negative_sources(con, "dynamic_roles", [(uuid4(), {"package_refs": [corrupt_ref(uuid4())]})])
        else:
            group = "group" in case
            table, field = ("positions_groups", "parent_refs") if group else ("dynamic_roles", "inherited_role_refs")
            identifiers = [UUID(int=10000 + index) for index in range(1200 if "long" in case else 2)]
            rows = []
            for index, identifier in enumerate(identifiers):
                next_id = identifiers[index + 1] if index + 1 < len(identifiers) else None
                if "cycle" in case and next_id is None:
                    next_id = identifiers[0]
                rows.append((identifier, {field: [] if next_id is None else [corrupt_ref(next_id)]}))
            raw_negative_sources(con, table, rows)
        storage.set_transaction_context(owner)
        evaluator = real_evaluator[0]

        def no_provider(source):
            pytest.fail("invalid current source reached provider evaluation")

        monkeypatch.setattr(evaluator, "evaluate", no_provider)
        repo = governed(con, evaluator, policy)
        command = lifecycle(storage, owner, target.resource, 1)
        before = state(con, target.resource)
        with pytest.raises(ControlPlaneError) as error:
            repo.publish(command, actor)
        assert error.value.code == "POLICY_DENIED"
        assert state(con, target.resource) == before
        transaction.rollback()


@pytest.mark.parametrize("other_live_grant", [False, True])
def test_g1_expired_assignment_is_excluded_without_poisoning_a_live_grant(
    live_engine, read_evaluator, monkeypatch, other_live_grant,
):
    with live_engine.connect() as con, con.begin() as transaction:
        storage, owner, actor, target, policy, assignment, _ = seed_graph(con,
            action="read", policy_digest=READ_DIGEST)
        assignment_ref = cp.ResourceRef(resource_type="role_assignments", resource_id=assignment.resource_id)
        expired = assignment.payload.model_copy(update={"expires_at": datetime.now(UTC) - timedelta(seconds=1)})
        storage.revise(cp.RevisionCommand(assignment_ref, 2, expired, uuid4().hex), owner)
        storage.publish(lifecycle(storage, owner, assignment_ref, 3), owner)
        live_expiry = datetime.now(UTC) + timedelta(seconds=30)
        if other_live_grant:
            additional = draft("role_assignments", assignment.payload.model_copy(update={"expires_at": live_expiry}))
            storage.create_draft(additional, owner)
            storage.publish(lifecycle(storage, owner, additional.resource, 1), owner)
        seen = []
        original = read_evaluator.evaluate

        def observe(source):
            seen.append(source)
            return original(source)

        monkeypatch.setattr(read_evaluator, "evaluate", observe)
        repo = governed(con, read_evaluator, policy)
        before = state(con, target.resource)
        if other_live_grant:
            assert repo.get(target.resource, actor).resource_id == target.resource.resource_id
        else:
            with pytest.raises(ControlPlaneError):
                repo.get(target.resource, actor)
        assert len(seen) == 1
        assert all(edge.source_ref.resource_id != assignment.resource_id for edge in seen[0].facts)
        if other_live_grant:
            assert seen[0].expires_at == live_expiry
        assert state(con, target.resource) == before
        transaction.rollback()
