"""Repository lifecycle mechanics against disposable PostgreSQL, under the app role."""

import base64
import json
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from queue import Queue
from threading import Barrier
from uuid import UUID, uuid4

BACKEND_ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(BACKEND_ROOT / "services" / "control-plane" / "src"))
sys.path.insert(0, str(BACKEND_ROOT / "packages" / "mate-kernel" / "src"))

import pytest
import sqlalchemy as sa
from mate_control_plane.domain import control_plane as cp
from mate_kernel.control_plane.contracts import (
    ImpactReportChanged,
    LifecycleCommand,
    ResourceRef,
)
from test_control_plane_postgres import (
    ACTOR_A,
    ACTOR_A_ALT,
    ACTOR_B,
    EMPLOYEE_A,
    TENANT_B,
    _natural_values,
    _set_runtime_role,
    _verify,
)
from test_control_plane_postgres import (
    live_engine as live_engine,  # noqa: PLC0414 -- explicit pytest fixture re-export
)


def draft(kind="dynamic_roles", payload=None, resource_id=None):
    return cp.DraftResource(
        ResourceRef(resource_type=kind, resource_id=resource_id or uuid4()),
        _natural_values(kind),
        payload or cp.PAYLOAD_MODELS[kind](),
        uuid4().hex,
    )


def lifecycle(repo, actor, resource, version, action="publish"):
    return LifecycleCommand(
        resource=resource,
        expected_version=version,
        action=action,
        impact_digest=repo.impact(resource, actor).digest,
        idempotency_key=uuid4().hex,
    )


@pytest.mark.parametrize("terminal", ["retire", "revoke", "archive"])
def test_effective_publication_survives_draft_then_terminal_fences_history(
    live_engine, terminal
):
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        cmd = draft()
        first = repo.create_draft(cmd, actor)
        assert getattr(first, "audit_event_id", None) is not None
        published = repo.publish(lifecycle(repo, actor, cmd.resource, 1), actor)
        revised = repo.revise(
            cp.RevisionCommand(
                cmd.resource, 2, cp.DynamicRolePayload(display_name="new"), uuid4().hex
            ),
            actor,
        )
        assert repo.get(cmd.resource, actor).version == 3
        assert repo.get(cmd.resource, actor, effective=True) == published
        end = getattr(repo, terminal)(
            lifecycle(repo, actor, cmd.resource, 3, terminal), actor
        )
        assert (end.version, end.status) == (
            4,
            {"retire": "RETIRED", "revoke": "REVOKED", "archive": "ARCHIVED"}[terminal],
        )
        assert repo.get(cmd.resource, actor, version=2) == published
        assert repo.get(cmd.resource, actor, version=3) == revised
        with pytest.raises(cp.NotFound):
            repo.get(cmd.resource, actor, effective=True)
        with pytest.raises(cp.LifecycleConflict):
            repo.revise(
                cp.RevisionCommand(
                    cmd.resource, 4, cp.DynamicRolePayload(), uuid4().hex
                ),
                actor,
            )


def test_latest_cas_rejects_stale_publish_even_when_expected_draft_exists(live_engine):
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        cmd = draft()
        repo.create_draft(cmd, actor)
        old = lifecycle(repo, actor, cmd.resource, 1)
        repo.revise(
            cp.RevisionCommand(cmd.resource, 1, cp.DynamicRolePayload(), uuid4().hex),
            actor,
        )
        with pytest.raises(cp.VersionMismatch) as caught:
            repo.publish(old, actor)
        assert caught.value.code == "VERSION_MISMATCH"


def test_replay_binds_body_resource_and_actor_and_keeps_original_ids(live_engine):
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        cmd = draft()
        original = repo.create_draft(cmd, actor)
        repo.publish(lifecycle(repo, actor, cmd.resource, 1), actor)
        assert repo.create_draft(cmd, _verify(con)) == original
        for changed, who in [
            (
                replace(cmd, payload=cp.DynamicRolePayload(display_name="changed")),
                actor,
            ),
            (
                replace(
                    cmd,
                    resource=ResourceRef(
                        resource_type="dynamic_roles", resource_id=uuid4()
                    ),
                ),
                actor,
            ),
            (cmd, _verify(con, principal_id=ACTOR_A_ALT)),
        ]:
            with pytest.raises(cp.IdempotencyConflict) as caught:
                repo.create_draft(changed, who)
            assert caught.value.code == "IDEMPOTENCY_CONFLICT"
        repo.set_transaction_context(actor)
        stored = con.execute(
            sa.text(
                "SELECT audit_event_id, outbox_event_id FROM dynamic_roles WHERE id=:id"
            ),
            {"id": original.id},
        ).one()
        assert stored == (original.audit_event_id, original.outbox_event_id)


def test_current_list_cursor_and_history_remain_tenant_bound(live_engine):
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        refs = []
        for number in [11, 12, 13]:
            cmd = draft("feature_flags", resource_id=UUID(int=number))
            repo.create_draft(cmd, actor)
            refs.append(cmd.resource)
        published = repo.publish(lifecycle(repo, actor, refs[0], 1), actor)
        assert hasattr(repo, "list_resources"), (
            "latest-version cursor listing is missing"
        )
        first = repo.list_resources("feature_flags", actor, limit=2)
        assert [r.resource_id for r in first.items] == [
            refs[0].resource_id,
            refs[1].resource_id,
        ]
        assert first.items[0] == published
        assert [
            r.resource_id
            for r in repo.list_resources(
                "feature_flags", actor, cursor=first.next_cursor, limit=2
            ).items
        ] == [refs[2].resource_id]
        other = _verify(con, tenant_id=TENANT_B, principal_id=ACTOR_B)
        assert repo.list_resources("feature_flags", other).items == ()
        with pytest.raises(ValueError):
            repo.list_resources(
                "feature_flags", other, cursor=first.next_cursor, limit=2
            )
        for opts in [{}, {"version": 1}, {"effective": True}]:
            with pytest.raises(cp.NotFound):
                repo.get(refs[0], other, **opts)


def test_impact_tracks_forward_and_reverse_dependency_changes(live_engine):
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        permission = draft("permission_definitions")
        p = repo.create_draft(permission, actor)
        role = draft(
            payload=cp.DynamicRolePayload(
                permission_refs=(
                    cp.VersionedReference(
                        resource_id=p.resource_id, version=p.version, digest=p.digest
                    ),
                )
            )
        )
        repo.create_draft(role, actor)
        old = repo.impact(role.resource, actor)
        repo.revise(
            cp.RevisionCommand(
                permission.resource,
                1,
                cp.PermissionDefinitionPayload(display_name="change"),
                uuid4().hex,
            ),
            actor,
        )
        assert repo.impact(role.resource, actor).digest != old.digest
        before = repo.impact(permission.resource, actor)
        repo.revise(
            cp.RevisionCommand(
                role.resource,
                1,
                cp.DynamicRolePayload(display_name="reverse change"),
                uuid4().hex,
            ),
            actor,
        )
        assert repo.impact(permission.resource, actor).digest != before.digest
        with pytest.raises(ImpactReportChanged):
            repo.publish(
                LifecycleCommand(
                    resource=role.resource,
                    expected_version=2,
                    action="publish",
                    impact_digest=old.digest,
                    idempotency_key=uuid4().hex,
                ),
                actor,
            )


def watermarks(con):
    return dict(
        con.execute(
            sa.text(
                "SELECT policy_key, watermark_value FROM policy_watermarks WHERE tenant_id='00000000-0000-0000-0000-0000000000a1'"
            )
        ).all()
    )


@pytest.mark.parametrize(
    "kind,key",
    [
        ("dynamic_roles", "runtime.authorization"),
        ("relationship_tuples", "runtime.relationship"),
        ("feature_flags", "control_plane.config"),
        ("projection_revocations", "runtime.revocation"),
    ],
)
def test_effective_watermarks_audit_and_outbox_rollback_and_replay(
    live_engine, kind, key
):
    with live_engine.begin() as con:
        before = watermarks(con)
        events = con.execute(sa.text("SELECT count(*) FROM audit_events")).scalar_one()
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        cmd = draft(kind)
        repo.create_draft(cmd, actor)
        con.exec_driver_sql("RESET ROLE")
        assert watermarks(con) == before
        _set_runtime_role(con)
        publish = lifecycle(repo, actor, cmd.resource, 1)
        with con.begin_nested() as savepoint:
            repo.publish(publish, actor)
            con.exec_driver_sql("RESET ROLE")
            assert watermarks(con).get(key, 0) == before.get(key, 0) + 1
            assert (
                con.execute(sa.text("SELECT count(*) FROM audit_events")).scalar_one()
                == events + 2
            )
            savepoint.rollback()

        con.exec_driver_sql("RESET ROLE")
        assert watermarks(con) == before
        assert (
            con.execute(sa.text("SELECT count(*) FROM audit_events")).scalar_one()
            == events + 1
        )
        _set_runtime_role(con)
        first = repo.publish(publish, actor)
        assert repo.publish(publish, actor) == first
        con.exec_driver_sql("RESET ROLE")
        assert watermarks(con).get(key, 0) == before.get(key, 0) + 1
        assert (
            con.execute(sa.text("SELECT count(*) FROM audit_events")).scalar_one()
            == events + 2
        )
        assert (
            con.execute(
                sa.text(
                    "SELECT count(*) FROM control_plane_outbox WHERE resource_id=:r"
                ),
                {"r": cmd.resource.resource_id},
            ).scalar_one()
            == 2
        )


def test_cross_type_uuid_collisions_have_distinct_events_and_ambiguous_pins_deny(
    live_engine,
):
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        shared = uuid4()
        first = repo.create_draft(draft(resource_id=shared), actor)
        second = repo.create_draft(
            draft("permission_definitions", resource_id=shared), actor
        )
        assert first.audit_event_id != second.audit_event_id
        assert first.outbox_event_id != second.outbox_event_id
        referring = draft(
            "saved_views",
            cp.SavedViewPayload(
                target_refs=(
                    cp.VersionedReference(
                        resource_id=shared, version=first.version, digest=first.digest
                    ),
                )
            ),
        )
        repo.create_draft(referring, actor)
        with pytest.raises(cp.DependencyConflict):
            repo.impact(referring.resource, actor)
        con.exec_driver_sql("RESET ROLE")
        rows = con.execute(
            sa.text(
                "SELECT event_key, audit_event_id FROM control_plane_outbox WHERE resource_id=:r"
            ),
            {"r": shared},
        ).all()
        assert len(rows) == 2
        for version, table in [
            (first, "dynamic_roles"),
            (second, "permission_definitions"),
        ]:
            assert (f"{table}:{version.id}", version.audit_event_id) in rows
        with con.begin_nested() as savepoint:
            with pytest.raises(sa.exc.IntegrityError):
                con.execute(
                    sa.text(
                        "INSERT INTO control_plane_outbox (id,tenant_id,resource_id,version,status,created_by,updated_by,digest,audit_event_id,outbox_event_id,event_key,natural_key,idempotency_operation,idempotency_key) SELECT :id,tenant_id,resource_id,version+10,status,created_by,updated_by,digest,audit_event_id,outbox_event_id,event_key,:natural,idempotency_operation,:key FROM control_plane_outbox WHERE audit_event_id=:audit"
                    ),
                    {
                        "id": uuid4(),
                        "natural": uuid4().hex,
                        "key": uuid4().hex,
                        "audit": first.audit_event_id,
                    },
                )
            savepoint.rollback()


def test_invalid_reads_pages_and_missing_resources_fail_closed(live_engine):
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        cmd = draft()
        repo.create_draft(cmd, actor)
        assert isinstance(repo.get(cmd.resource, actor).payload, cp.DynamicRolePayload)
        for opts in [
            {"version": 0},
            {"version": True},
            {"version": 1, "effective": True},
            {"effective": "yes"},
        ]:
            with pytest.raises(ValueError):
                repo.get(cmd.resource, actor, **opts)
        for opts in [
            {"limit": 0},
            {"limit": 101},
            {"limit": True},
            {"status": "PUBLISHED' OR true--"},
            {"cursor": "not base64"},
        ]:
            with pytest.raises(ValueError):
                repo.list_resources("dynamic_roles", actor, **opts)
        with pytest.raises(ValueError):
            repo.list_resources("dynamic_roles; DROP TABLE platform_tenants", actor)
        with pytest.raises(cp.NotFound):
            repo.get(cmd.resource, actor, version=99)
        with pytest.raises(cp.NotFound):
            repo.get(cmd.resource, actor, effective=True)
        other = _verify(con, tenant_id=TENANT_B, principal_id=ACTOR_B)
        with pytest.raises(cp.NotFound):
            repo.revise(
                cp.RevisionCommand(
                    cmd.resource, 1, cp.DynamicRolePayload(), uuid4().hex
                ),
                other,
            )


def test_latest_status_filter_never_lists_older_published_row(live_engine):
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        cmd = draft("notification_templates")
        repo.create_draft(cmd, actor)
        repo.publish(lifecycle(repo, actor, cmd.resource, 1), actor)
        repo.revise(
            cp.RevisionCommand(
                cmd.resource, 2, cp.NotificationTemplatePayload(), uuid4().hex
            ),
            actor,
        )
        assert cmd.resource.resource_id not in [
            r.resource_id
            for r in repo.list_resources(
                "notification_templates", actor, status="PUBLISHED"
            ).items
        ]


def test_terminal_state_and_invalid_action_never_revive_publication(live_engine):
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        cmd = draft()
        repo.create_draft(cmd, actor)
        repo.publish(lifecycle(repo, actor, cmd.resource, 1), actor)
        retired = repo.retire(lifecycle(repo, actor, cmd.resource, 2, "retire"), actor)
        archived = repo.archive(
            lifecycle(repo, actor, cmd.resource, 3, "archive"), actor
        )
        assert retired.version == 3 and archived.version == 4
        for action in ["publish", "retire", "revoke", "archive"]:
            with pytest.raises(cp.LifecycleConflict):
                getattr(repo, action)(
                    lifecycle(repo, actor, cmd.resource, 4, action), actor
                )
        with pytest.raises(ValueError):
            repo.revoke(lifecycle(repo, actor, cmd.resource, 4, "retire"), actor)


@pytest.mark.parametrize("change", ["payload", "resource", "expected_version"])
def test_revise_replay_retains_old_result_after_progress_and_rejects_changes(
    live_engine, change
):
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        cmd = draft()
        repo.create_draft(cmd, actor)
        revision = cp.RevisionCommand(
            cmd.resource, 1, cp.DynamicRolePayload(), uuid4().hex
        )
        original = repo.revise(revision, actor)
        publication = lifecycle(repo, actor, cmd.resource, 2)
        published = repo.publish(publication, actor)
        assert repo.revise(revision, _verify(con)) == original
        assert repo.publish(publication, _verify(con)) == published
        replacement = {
            "payload": cp.DynamicRolePayload(display_name="changed"),
            "resource": ResourceRef(resource_type="dynamic_roles", resource_id=uuid4()),
            "expected_version": 2,
        }
        with pytest.raises(cp.IdempotencyConflict):
            repo.revise(replace(revision, **{change: replacement[change]}), actor)
        with pytest.raises(cp.IdempotencyConflict):
            repo.publish(
                LifecycleCommand(
                    **{**publication.model_dump(), "impact_digest": "a" * 64}
                ),
                actor,
            )


def test_every_version_is_immutable_and_failed_insert_leaves_no_events(live_engine):
    with live_engine.begin() as con:
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        cmd = draft()
        first = repo.create_draft(cmd, actor)
        for mutation in [
            "UPDATE dynamic_roles SET digest='" + "b" * 64 + "' WHERE id=:id",
            "DELETE FROM dynamic_roles WHERE id=:id",
        ]:
            with con.begin_nested() as savepoint:
                with pytest.raises(sa.exc.DBAPIError, match="immutable"):
                    con.execute(sa.text(mutation), {"id": first.id})
                savepoint.rollback()
        counts = con.execute(
            sa.text(
                "SELECT (SELECT count(*) FROM audit_events),(SELECT count(*) FROM outbox_events),(SELECT count(*) FROM control_plane_outbox)"
            )
        ).one()
        with con.begin_nested() as savepoint:
            with pytest.raises(sa.exc.IntegrityError):
                con.execute(
                    sa.text(
                        "INSERT INTO dynamic_roles(id,tenant_id,resource_id,version,status,created_by,updated_by,digest,natural_key,role_code,payload,idempotency_operation,idempotency_key) SELECT :id,tenant_id,resource_id,version,'PUBLISHED',created_by,updated_by,digest,natural_key,role_code,payload,'publish',:key FROM dynamic_roles WHERE id=:source"
                    ),
                    {"id": uuid4(), "key": uuid4().hex, "source": first.id},
                )
            savepoint.rollback()
        assert (
            counts
            == con.execute(
                sa.text(
                    "SELECT (SELECT count(*) FROM audit_events),(SELECT count(*) FROM outbox_events),(SELECT count(*) FROM control_plane_outbox)"
                )
            ).one()
        )


@pytest.mark.parametrize("operation", ["create", "revise", "publish"])
def test_concurrent_writes_are_serialized_without_duplicate_versions_or_events(
    live_engine, operation
):
    cmd = draft()
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        if operation != "create":
            repo.create_draft(cmd, actor)
        if operation == "publish":
            publish = lifecycle(repo, actor, cmd.resource, 1)
    barrier = Barrier(2)
    engine = sa.create_engine(live_engine.url, pool_size=2)

    def write():
        with engine.begin() as con:
            _set_runtime_role(con)
            actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
            barrier.wait(timeout=5)
            try:
                if operation == "create":
                    return repo.create_draft(
                        replace(cmd, idempotency_key=uuid4().hex), actor
                    )
                if operation == "revise":
                    return repo.revise(
                        cp.RevisionCommand(
                            cmd.resource, 1, cp.DynamicRolePayload(), uuid4().hex
                        ),
                        actor,
                    )
                return repo.publish(
                    LifecycleCommand(
                        **{**publish.model_dump(), "idempotency_key": uuid4().hex}
                    ),
                    actor,
                )
            except (cp.VersionMismatch, cp.ResourceConflict) as error:
                return error

    try:
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(lambda _: write(), range(2)))
        assert sum(isinstance(r, cp.VersionedResource) for r in results) == 1
        assert (
            sum(
                isinstance(r, (cp.VersionMismatch, cp.ResourceConflict))
                for r in results
            )
            == 1
        )
        with engine.begin() as con:
            count = 1 if operation == "create" else 2
            assert (
                con.execute(
                    sa.text("SELECT count(*) FROM dynamic_roles WHERE resource_id=:r"),
                    {"r": cmd.resource.resource_id},
                ).scalar_one()
                == count
            )
            assert (
                con.execute(
                    sa.text(
                        "SELECT count(*) FROM control_plane_outbox WHERE resource_id=:r"
                    ),
                    {"r": cmd.resource.resource_id},
                ).scalar_one()
                == count
            )
    finally:
        engine.dispose()


def test_direct_insert_fences_impact_transition_and_rollback_releases_lock(live_engine):
    cmd = draft()
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        first = repo.create_draft(cmd, actor)
        publish = lifecycle(repo, actor, cmd.resource, 1)
    engine = sa.create_engine(live_engine.url, pool_size=3)
    started = Queue()

    def confirmed_write():
        with engine.begin() as con:
            _set_runtime_role(con)
            actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
            started.put(con.exec_driver_sql("SELECT pg_backend_pid()").scalar_one())
            return repo.publish(publish, actor)

    try:
        with engine.connect() as direct:
            tx = direct.begin()
            actor, repo = _verify(direct), cp.ControlPlaneRepository._for_persistence_owner(direct)
            repo.set_transaction_context(actor)
            # Deliberately direct owner SQL: no repository write locks were requested.
            direct.execute(
                sa.text(
                    "INSERT INTO permission_packages(id,tenant_id,resource_id,version,status,created_by,updated_by,digest,natural_key,package_key,payload,idempotency_operation,idempotency_key) VALUES (:id,:tenant,:r,1,'DRAFT',:actor,:actor,:digest,:natural,:natural,CAST(:payload AS jsonb),'create_draft',:key)"
                ),
                {
                    "id": uuid4(),
                    "tenant": actor.tenant_id,
                    "r": uuid4(),
                    "actor": actor.principal_id,
                    "digest": "c" * 64,
                    "natural": uuid4().hex,
                    "key": uuid4().hex,
                    "payload": '{"schema_version":"1.0","permission_refs":[{"resource_id":"'
                    + str(first.resource_id)
                    + '","version":1,"digest":"'
                    + first.digest
                    + '"}]}',
                },
            )
            with ThreadPoolExecutor(max_workers=1) as pool:
                future = pool.submit(confirmed_write)
                pid = started.get(timeout=5)
                deadline = time.monotonic() + 5
                while time.monotonic() < deadline:
                    blocked = direct.execute(
                        sa.text("SELECT cardinality(pg_blocking_pids(:pid))"),
                        {"pid": pid},
                    ).scalar_one()
                    if blocked:
                        break
                    time.sleep(0.02)
                try:
                    assert blocked, (
                        "direct owner insert did not acquire the shared tenant fence"
                    )
                finally:
                    tx.commit()  # worker must now re-snapshot the newly committed reverse edge
                with pytest.raises(ImpactReportChanged):
                    future.result(timeout=5)
        with engine.begin() as con:
            _set_runtime_role(con)
            actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
            assert repo.get(cmd.resource, actor).version == 1
            assert (
                repo.publish(lifecycle(repo, actor, cmd.resource, 1), actor).version
                == 2
            )
    finally:
        engine.dispose()


def raw_version(
    con,
    actor,
    kind,
    payload,
    *,
    resource_id=None,
    version=1,
    status="PUBLISHED",
    previous=None,
):
    natural = _natural_values(kind)
    columns = ", ".join(natural)
    placeholders = ", ".join(":" + name for name in natural)
    return (
        con.execute(
            sa.text(
                f"INSERT INTO {kind}(id,tenant_id,resource_id,version,status,created_by,updated_by,digest,natural_key,payload,previous_version_id,idempotency_operation,idempotency_key,{columns}) VALUES (:id,:tenant,:resource,:version,:status,:actor,:actor,:digest,:natural,CAST(:payload AS jsonb),:previous,:operation,:key,{placeholders}) RETURNING id,resource_id,digest"
            ),
            {
                "id": uuid4(),
                "tenant": actor.tenant_id,
                "resource": resource_id or uuid4(),
                "version": version,
                "status": status,
                "actor": actor.principal_id,
                "digest": "d" * 64,
                "natural": uuid4().hex,
                "payload": json.dumps(payload),
                "previous": previous,
                "operation": "publish" if status == "PUBLISHED" else "revoke",
                "key": uuid4().hex,
                **natural,
            },
        )
        .mappings()
        .one()
    )


def derived_payload(con):
    con.exec_driver_sql("RESET ROLE")
    for key, value in [
        ("runtime.authorization", 11),
        ("runtime.relationship", 12),
        ("runtime.revocation", 13),
    ]:
        con.execute(
            sa.text(
                "INSERT INTO policy_watermarks(tenant_id,policy_key,watermark_value) VALUES (:tenant,:key,:value) ON CONFLICT(tenant_id,policy_key) DO UPDATE SET watermark_value=EXCLUDED.watermark_value"
            ),
            {
                "tenant": "00000000-0000-0000-0000-0000000000a1",
                "key": key,
                "value": value,
            },
        )
    return {
        "human_subject_id": str(ACTOR_A),
        "employee_subject_id": str(EMPLOYEE_A),
        "authorization_digest": "a" * 64,
        "policy_watermark": "11",
        "relationship_watermark": "12",
        "revocation_watermark": "13",
        "user_context_projection_digest": "b" * 64,
        "expires_at": (datetime.now(UTC) + timedelta(hours=1)).isoformat(),
    }


def test_derived_storage_variants_preserve_watermarks_but_terminal_revocation_advances(
    live_engine,
):
    with live_engine.begin() as con:
        payload = derived_payload(con)
        before = watermarks(con)
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        repo.set_transaction_context(actor)
        relation = raw_version(con, actor, "relationship_tuples", payload)
        raw_version(
            con,
            actor,
            "delegation_grants",
            {
                **payload,
                "relationship_fact_digest": relation["digest"],
                "granted_scopes": ["orders.read"],
            },
        )
        raw_version(
            con,
            actor,
            "policy_versions",
            {
                **payload,
                "relationship_fact_digest": relation["digest"],
                "employee_instance_id": str(uuid4()),
                "allowed_scopes": ["orders.read"],
                "executor_outcome_issuer": "https://runtime.test",
                "executor_outcome_audience": "runtime",
            },
        )
        con.exec_driver_sql("RESET ROLE")
        assert watermarks(con) == before
        _set_runtime_role(con)
        ref = ResourceRef(
            resource_type="relationship_tuples", resource_id=relation["resource_id"]
        )
        repo.revoke(lifecycle(repo, actor, ref, 1, "revoke"), actor)
        con.exec_driver_sql("RESET ROLE")
        after = watermarks(con)
        assert after["runtime.authorization"] == 12
        assert after["runtime.relationship"] == 13
        assert after["runtime.revocation"] == 14


@pytest.mark.parametrize(
    "change",
    [
        "partial",
        "extra",
        "cross_tenant",
        "wrong_employee",
        "expired",
        "stale",
        "digest",
        "scope",
        "orphan",
    ],
)
def test_malformed_reserved_runtime_fields_fail_closed_in_actual_sql(
    live_engine, change
):
    with live_engine.begin() as con:
        payload = derived_payload(con)
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        repo.set_transaction_context(actor)
        kind = "relationship_tuples"
        if change == "partial":
            payload.pop("expires_at")
        if change == "extra":
            payload["untrusted"] = True
        if change == "cross_tenant":
            payload["human_subject_id"] = str(ACTOR_B)
        if change == "wrong_employee":
            payload["employee_subject_id"] = str(ACTOR_A)
        if change == "expired":
            payload["expires_at"] = "2020-01-01T00:00:00Z"
        if change == "stale":
            payload["policy_watermark"] = "10"
        if change == "digest":
            payload["authorization_digest"] = "A" * 64
        if change in {"scope", "orphan"}:
            relation = raw_version(con, actor, kind, payload)
            kind = "delegation_grants"
            payload = {
                **payload,
                "relationship_fact_digest": relation["digest"]
                if change == "scope"
                else "f" * 64,
                "granted_scopes": [] if change == "scope" else ["orders.read"],
            }
        with con.begin_nested() as savepoint:
            with pytest.raises(sa.exc.DBAPIError, match="derived storage"):
                raw_version(con, actor, kind, payload)
            savepoint.rollback()


def test_raw_ordinary_facts_advance_watermarks_and_reserved_fields_are_not_public_proposals(
    live_engine,
):
    with live_engine.begin() as con:
        before = watermarks(con)
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        repo.set_transaction_context(actor)
        raw_version(
            con,
            actor,
            "relationship_tuples",
            {"schema_version": "1.0", "description": "base relation"},
        )
        con.exec_driver_sql("RESET ROLE")
        assert (
            watermarks(con).get("runtime.relationship", 0)
            == before.get("runtime.relationship", 0) + 1
        )
    for kind in ["relationship_tuples", "delegation_grants", "policy_versions"]:
        with pytest.raises(ValueError):
            cp.PAYLOAD_MODELS[kind].model_validate(
                {"human_subject_id": str(ACTOR_A), "policy_watermark": "11"}
            )


def test_null_legacy_request_digest_cannot_replay_and_disabled_actor_cannot_retry(
    live_engine,
):
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        repo.set_transaction_context(actor)
        legacy = raw_version(con, actor, "dynamic_roles", {"schema_version": "1.0"})
        row = (
            con.execute(
                sa.text(
                    "SELECT idempotency_key, request_digest FROM dynamic_roles WHERE id=:id"
                ),
                {"id": legacy["id"]},
            )
            .mappings()
            .one()
        )
        assert row["request_digest"] is None
        with pytest.raises(cp.IdempotencyConflict):
            repo.publish(
                LifecycleCommand(
                    resource=ResourceRef(
                        resource_type="dynamic_roles", resource_id=legacy["resource_id"]
                    ),
                    expected_version=1,
                    action="publish",
                    impact_digest="a" * 64,
                    idempotency_key=row["idempotency_key"],
                ),
                actor,
            )
        cmd = draft()
        repo.create_draft(cmd, actor)
        with con.begin_nested() as savepoint:
            con.exec_driver_sql("RESET ROLE")
            con.execute(
                sa.text(
                    "UPDATE platform_subjects SET is_enabled=false WHERE subject_id=:actor"
                ),
                {"actor": actor.principal_id},
            )
            _set_runtime_role(con)
            with pytest.raises(cp.PrincipalVerificationError):
                repo.create_draft(cmd, actor)
            savepoint.rollback()


@pytest.mark.parametrize("path", ["repository", "direct_sql"])
def test_repeatable_read_snapshot_cannot_bypass_committed_dependency_change(
    live_engine, path
):
    target = draft()
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        original = repo.create_draft(target, actor)
        confirmation = lifecycle(repo, actor, target.resource, 1)
    engine = sa.create_engine(live_engine.url, pool_size=2)
    try:
        with engine.connect().execution_options(
            isolation_level="REPEATABLE READ"
        ) as stale:
            transaction = stale.begin()
            _set_runtime_role(stale)
            repo = cp.ControlPlaneRepository._for_persistence_owner(stale)
            for key, value in (
                ("tenant_id", actor.tenant_id),
                ("principal_id", actor.principal_id),
                ("correlation_id", actor.correlation_id),
            ):
                stale.execute(
                    sa.text("SELECT set_config(:key,:value,true)"),
                    {"key": "app." + key, "value": str(value)},
                )
            # Establish the snapshot before another owner commits a new reverse dependency.
            assert (
                stale.execute(
                    sa.text("SELECT version FROM dynamic_roles WHERE id=:id"),
                    {"id": original.id},
                ).scalar_one()
                == 1
            )
            with engine.begin() as writer:
                _set_runtime_role(writer)
                writer_actor, writer_repo = (
                    _verify(writer),
                    cp.ControlPlaneRepository._for_persistence_owner(writer),
                )
                writer_repo.create_draft(
                    draft(
                        "saved_views",
                        cp.SavedViewPayload(
                            target_refs=(
                                cp.VersionedReference(
                                    resource_id=original.resource_id,
                                    version=original.version,
                                    digest=original.digest,
                                ),
                            )
                        ),
                    ),
                    writer_actor,
                )
            try:
                if path == "repository":
                    with pytest.raises(RuntimeError, match="READ COMMITTED") as caught:
                        repo.publish(confirmation, actor)
                    assert caught.value.code == "UNSUPPORTED_TRANSACTION_ISOLATION"
                else:
                    with pytest.raises(
                        sa.exc.DBAPIError, match="READ COMMITTED"
                    ) as caught:
                        raw_version(
                            stale,
                            actor,
                            "dynamic_roles",
                            {"schema_version": "1.0"},
                            resource_id=original.resource_id,
                            version=2,
                            previous=original.id,
                        )
                    assert caught.value.orig.sqlstate == "25000"
            finally:
                transaction.rollback()
        with engine.begin() as fresh:
            _set_runtime_role(fresh)
            actor, repo = _verify(fresh), cp.ControlPlaneRepository._for_persistence_owner(fresh)
            assert repo.get(target.resource, actor).version == 1
            assert (
                fresh.execute(
                    sa.text(
                        "SELECT count(*) FROM control_plane_outbox WHERE resource_id=:id"
                    ),
                    {"id": original.resource_id},
                ).scalar_one()
                == 1
            )
            with pytest.raises(ImpactReportChanged):
                repo.publish(confirmation, actor)
            assert (
                repo.publish(lifecycle(repo, actor, target.resource, 1), actor).version
                == 2
            )
    finally:
        engine.dispose()


@pytest.mark.parametrize("path", ["get", "history", "list", "verify"])
def test_repeatable_read_cannot_retain_enabled_actor_after_committed_disable(
    live_engine, path
):
    target = draft()
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        repo.create_draft(target, actor)
    engine = sa.create_engine(live_engine.url, pool_size=2)
    try:
        with engine.connect().execution_options(
            isolation_level="REPEATABLE READ"
        ) as stale:
            transaction = stale.begin()
            _set_runtime_role(stale)
            repo = cp.ControlPlaneRepository._for_persistence_owner(stale)
            for key, value in (
                ("tenant_id", actor.tenant_id),
                ("principal_id", actor.principal_id),
                ("correlation_id", actor.correlation_id),
            ):
                stale.execute(
                    sa.text("SELECT set_config(:key,:value,true)"),
                    {"key": "app." + key, "value": str(value)},
                )
            assert (
                stale.execute(
                    sa.text("SELECT version FROM dynamic_roles WHERE resource_id=:id"),
                    {"id": target.resource.resource_id},
                ).scalar_one()
                == 1
            )
            with engine.begin() as writer:
                writer.execute(
                    sa.text(
                        "UPDATE platform_subjects SET is_enabled=false WHERE subject_id=:actor"
                    ),
                    {"actor": actor.principal_id},
                )
            try:
                with pytest.raises(RuntimeError, match="READ COMMITTED") as caught:
                    if path == "get":
                        repo.get(target.resource, actor)
                    elif path == "history":
                        repo.get(target.resource, actor, version=1)
                    elif path == "list":
                        repo.list_resources("dynamic_roles", actor)
                    else:
                        _verify(stale)
                assert caught.value.code == "UNSUPPORTED_TRANSACTION_ISOLATION"
            finally:
                transaction.rollback()
    finally:
        with engine.begin() as writer:
            writer.execute(
                sa.text(
                    "UPDATE platform_subjects SET is_enabled=true WHERE subject_id=:actor"
                ),
                {"actor": actor.principal_id},
            )
        engine.dispose()


@pytest.mark.parametrize("after", [1, {}, [], None, True, 1.2, ""])
def test_malformed_decoded_cursor_rejects_before_pagination_sql(live_engine, after):
    with live_engine.begin() as con:
        _set_runtime_role(con)
        actor, repo = _verify(con), cp.ControlPlaneRepository._for_persistence_owner(con)
        raw = {
            "tenant": str(actor.tenant_id),
            "type": "dynamic_roles",
            "status": None,
            "limit": 50,
            "v": 1,
            "after": after,
        }
        cursor = base64.urlsafe_b64encode(json.dumps(raw).encode()).decode()
        statements = []

        def record_sql(
            _connection, _cursor, statement, _parameters, _context, _executemany
        ):
            statements.append(statement)

        sa.event.listen(con, "before_cursor_execute", record_sql)
        try:
            with pytest.raises(ValueError, match="invalid or mismatched cursor"):
                repo.list_resources("dynamic_roles", actor, cursor=cursor)
            assert not any(
                "SELECT DISTINCT ON" in statement for statement in statements
            )
        finally:
            sa.event.remove(con, "before_cursor_execute", record_sql)
