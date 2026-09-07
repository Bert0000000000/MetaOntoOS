"""Canonical compatibility only: no policy, approval or execution authority."""

from __future__ import annotations

import importlib
import importlib.util
import json
from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from types import ModuleType
from uuid import UUID, uuid4

import pytest
import sqlalchemy as sa
from mate_kernel.artifact.contracts import (
    ActionPlan,
    ExecutionReceipt,
    canonical_json_bytes,
)
from sqlalchemy import Engine
from test_control_plane_postgres import _alembic_config
from test_control_plane_postgres import live_engine as live_engine  # noqa: PLC0414

from alembic import command


def adapter() -> ModuleType:
    name = "mate_kernel.artifact.control_seam_canonical"
    assert importlib.util.find_spec(name) is not None, (
        "explicit seam canonical adapter required"
    )
    return importlib.import_module(name)


@pytest.fixture(scope="module")
def digest_engine(live_engine: Engine) -> Iterator[Engine]:
    # Exercise additive rollback/replay before granting the constrained login.
    # The helper definitions from 0003 must survive both directions byte-for-byte.
    legacy_signatures = [
        "public.runtime_canonical_json(jsonb)",
        "public.runtime_content_digest(text,text,jsonb)",
        "public.runtime_execution_receipt_digest(uuid,uuid,text,text,text,text,text,timestamptz)",
    ]
    with live_engine.connect() as con:
        legacy_definitions = [
            con.execute(
                sa.text("SELECT pg_get_functiondef(CAST(:f AS regprocedure))"), {"f": f}
            ).scalar_one()
            for f in legacy_signatures
        ]
    config = _alembic_config(live_engine.url.render_as_string(hide_password=False))
    command.downgrade(config, "0003_runtime_employee_artifact_core_v1")
    with live_engine.connect() as con:
        assert (
            con.exec_driver_sql(
                "SELECT to_regprocedure('public.runtime_control_seam_json_v1(jsonb)')"
            ).scalar_one()
            is None
        )
        assert [
            con.execute(
                sa.text("SELECT pg_get_functiondef(CAST(:f AS regprocedure))"), {"f": f}
            ).scalar_one()
            for f in legacy_signatures
        ] == legacy_definitions
    command.upgrade(config, "head")
    with live_engine.connect() as con:
        assert (
            con.exec_driver_sql("SELECT version_num FROM alembic_version").scalar_one()
            == "0003a_control_seam_canonical_v1"
        )
        assert [
            con.execute(
                sa.text("SELECT pg_get_functiondef(CAST(:f AS regprocedure))"), {"f": f}
            ).scalar_one()
            for f in legacy_signatures
        ] == legacy_definitions
    login = "metaplatform_canonical_" + uuid4().hex
    signatures = (
        "runtime_control_seam_json_v1(jsonb)",
        "runtime_control_seam_digest_v1(text,text,jsonb)",
        "runtime_control_require_shape_v1(jsonb,jsonb)",
        "runtime_control_validate_binding_v1(jsonb)",
        "runtime_control_binding_parameters_v1(jsonb)",
        "runtime_control_binding_from_parameters_v1(jsonb)",
        "runtime_control_receipt_digest_v1(jsonb)",
        "runtime_canonical_json(jsonb)",
        "runtime_canonical_timestamp(timestamptz)",
        "runtime_content_digest(text,text,jsonb)",
        "runtime_execution_receipt_digest(uuid,uuid,text,text,text,text,text,timestamptz)",
    )
    with live_engine.begin() as admin:
        admin.exec_driver_sql(
            f"CREATE ROLE {login} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS"
        )
        for signature in signatures:
            admin.exec_driver_sql(
                f"GRANT EXECUTE ON FUNCTION public.{signature} TO {login}"
            )
    engine = sa.create_engine(live_engine.url.set(username=login, password=None))
    try:
        with engine.connect() as con:
            assert con.exec_driver_sql("SELECT session_user").scalar_one() == login
            assert not con.exec_driver_sql(
                "SELECT rolsuper OR rolbypassrls OR rolcreaterole FROM pg_roles WHERE rolname=session_user"
            ).scalar_one()
            assert (
                con.exec_driver_sql(
                    "SELECT count(*) FROM pg_auth_members WHERE member=(SELECT oid FROM pg_roles WHERE rolname=session_user)"
                ).scalar_one()
                == 0
            )
        yield engine
    finally:
        engine.dispose()
        with live_engine.begin() as admin:
            for signature in signatures:
                admin.exec_driver_sql(
                    f"REVOKE EXECUTE ON FUNCTION public.{signature} FROM {login}"
                )
            admin.exec_driver_sql(f"DROP ROLE {login}")


def binding_payload() -> dict[str, object]:
    value: dict[str, object] = {
        "kind": "CONTROL_OPERATION",
        "operation": "create_draft",
        "consumer_login": 'service-中文-"quoted"',
        "resource_type": "dynamic_roles",
        "predecessor_id": None,
        "predecessor_version": None,
        "predecessor_digest": None,
        "impact_digest": None,
        "created_at": "2026-09-07T00:00:00.000001Z",
        "expires_at": "2026-09-07T00:01:00.000001Z",
    }
    for field in (
        "tenant_id",
        "initiating_human_id",
        "employee_subject_id",
        "resource_id",
        "run_id",
        "lease_id",
        "host_session_id",
        "policy_publication_id",
    ):
        value[field] = str(UUID(int=1))
    for field in (
        "candidate_payload_digest",
        "natural_values_digest",
        "command_digest",
        "assignment_digest",
        "runtime_policy_digest",
        "action_version_digest",
        "source_digest",
        "policy_publication_digest",
    ):
        value[field] = "a" * 64
    for field in (
        "lease_epoch",
        "policy_watermark",
        "relationship_watermark",
        "revocation_watermark",
    ):
        value[field] = 9_007_199_254_740_991
    return value


def public_binding() -> dict[str, object]:
    body = binding_payload()
    return {
        **body,
        "schema_version": "1.0",
        "digest": adapter().content_digest(
            "control-operation-binding",
            "1.0",
            body,
        ),
    }


def test_null_preserving_profile_has_literal_bytes_and_legacy_is_unchanged() -> None:
    value = {"z": None, "a": [{"b": None}, None, "中文\n", 9007199254740991]}
    assert (
        adapter().canonical_json(value)
        == '{"a":[{"b":null},null,"中文\\n",9007199254740991],"z":null}'
    )
    assert (
        canonical_json_bytes(value).decode()
        == '{"a":[{},null,"中文\\n",9007199254740991]}'
    )


@pytest.mark.parametrize(
    "value",
    [
        {"é": 1},
        {"x": -1},
        {"x": 1.5},
        {"x": 9007199254740992},
        {"x": "\x00"},
        {"x": "\ud800"},
    ],
)
def test_profile_rejects_values_postgres_cannot_canonicalize_equally(
    value: object,
) -> None:
    with pytest.raises(ValueError):
        adapter().canonical_json(value)


def test_action_plan_roundtrip_retains_complete_explicit_null_binding() -> None:
    binding = public_binding()
    created = datetime(2026, 9, 7, tzinfo=UTC)
    parameters = adapter().binding_parameters(binding)
    plan = ActionPlan.issue(
        tenant_id=str(UUID(int=1)),
        action_plan_id=UUID(int=2),
        run_id=UUID(int=1),
        action_version_digest="a" * 64,
        parameters=parameters,
        evidence_digest="b" * 64,
        data_snapshot_digest="c" * 64,
        created_at=created,
        expires_at=created + timedelta(minutes=1),
    )
    restored = ActionPlan.model_validate_json(plan.model_dump_json())
    assert adapter().binding_from_parameters(restored.parameters) == binding
    assert plan.digest == restored.digest


@pytest.mark.parametrize("field", list(binding_payload()))
def test_binding_missing_required_field_denies_even_with_matching_digest(
    field: str,
) -> None:
    value = binding_payload()
    del value[field]
    value.update(
        schema_version="1.0",
        digest=adapter().content_digest("control-operation-binding", "1.0", value),
    )
    with pytest.raises(ValueError):
        adapter().binding_parameters(value)


@pytest.mark.parametrize(
    "field,value",
    [
        ("lease_epoch", True),
        ("tenant_id", "invalid"),
        ("created_at", "2026-09-07"),
        ("candidate_payload_digest", None),
        ("operation", "query"),
        ("resource_type", "unknown"),
        ("predecessor_id", str(UUID(int=3))),
    ],
)
def test_binding_rejects_invalid_shape_before_matching_digest(
    digest_engine: Engine, field: str, value: object
) -> None:
    body = binding_payload()
    body[field] = value
    wire = {
        **body,
        "schema_version": "1.0",
        "digest": adapter().content_digest("control-operation-binding", "1.0", body),
    }
    with pytest.raises(ValueError):
        adapter().binding_parameters(wire)
    with digest_engine.connect() as con, pytest.raises(sa.exc.DBAPIError):
        con.execute(
            sa.text(
                "SELECT public.runtime_control_binding_parameters_v1(CAST(:p AS jsonb))"
            ),
            {"p": json.dumps(wire)},
        )


@pytest.mark.parametrize("field", ["schema_version", "digest"])
def test_binding_metadata_fields_cannot_be_defaulted(
    digest_engine: Engine, field: str
) -> None:
    wire = public_binding()
    del wire[field]
    with pytest.raises(ValueError):
        adapter().binding_parameters(wire)
    with digest_engine.connect() as con, pytest.raises(sa.exc.DBAPIError):
        con.execute(
            sa.text(
                "SELECT public.runtime_control_binding_parameters_v1(CAST(:p AS jsonb))"
            ),
            {"p": json.dumps(wire)},
        )


def test_real_sql_profile_and_action_plan_transport_roundtrip(
    digest_engine: Engine,
) -> None:
    binding = public_binding()
    parameters = adapter().binding_parameters(binding)
    with digest_engine.connect() as con:
        assert (
            con.exec_driver_sql(
                "SELECT to_regprocedure('public.runtime_control_seam_json_v1(jsonb)')"
            ).scalar_one()
            is not None
        )
        sql_digest = con.execute(
            sa.text(
                "SELECT public.runtime_control_seam_digest_v1('control-operation-binding','1.0',CAST(:p AS jsonb))"
            ),
            {"p": json.dumps(binding_payload())},
        ).scalar_one()
        assert sql_digest == binding["digest"]
        sql_parameters = con.execute(
            sa.text(
                "SELECT public.runtime_control_binding_parameters_v1(CAST(:p AS jsonb))"
            ),
            {"p": json.dumps(binding)},
        ).scalar_one()
        assert sql_parameters == parameters
        restored = con.execute(
            sa.text(
                "SELECT public.runtime_control_binding_from_parameters_v1(CAST(:p AS jsonb))"
            ),
            {"p": json.dumps(parameters)},
        ).scalar_one()
        assert restored == binding


@pytest.mark.parametrize("approval", [None, "a" * 64])
@pytest.mark.parametrize("microsecond", [0, 123456])
def test_new_sql_receipt_adapter_matches_legacy_python_and_preserves_old_sql(
    digest_engine: Engine,
    approval: str | None,
    microsecond: int,
) -> None:
    occurred = datetime(2026, 9, 7, microsecond=microsecond, tzinfo=UTC)
    receipt = ExecutionReceipt.issue(
        tenant_id=str(UUID(int=161)),
        receipt_id=UUID(int=102),
        action_plan_digest="b" * 64,
        approval_digest=approval,
        idempotency_key="r1-compatibility-probe",
        status="SUCCEEDED",
        effect_reference="control-plane-effect:sha256:" + "c" * 64,
        occurred_at=occurred,
    )
    with digest_engine.connect() as con:
        assert (
            con.exec_driver_sql(
                "SELECT to_regprocedure('public.runtime_control_receipt_digest_v1(jsonb)')"
            ).scalar_one()
            is not None
        )
        actual = con.execute(
            sa.text(
                "SELECT public.runtime_control_receipt_digest_v1(CAST(:p AS jsonb))"
            ),
            {"p": receipt.model_dump_json()},
        ).scalar_one()
        assert actual == receipt.digest
        legacy = con.execute(
            sa.text(
                "SELECT public.runtime_execution_receipt_digest(:r,:t,:a,:p,:k,:s,:e,:o)"
            ),
            {
                "r": receipt.receipt_id,
                "t": UUID(receipt.tenant_id),
                "a": receipt.action_plan_digest,
                "p": approval,
                "k": receipt.idempotency_key,
                "s": receipt.status,
                "e": receipt.effect_reference,
                "o": occurred,
            },
        ).scalar_one()
    if approval is None:
        assert (
            legacy
            == {
                0: "7f7c8b34d074dc18076af0f517f13cd60d570c984cc6d2565a6a665dc8bf4a61",
                123456: "12101fdc39cda9401b61fc33d1e2df254e714d56a0e270f8c458d094a45fb648",
            }[microsecond]
        )
        assert legacy != actual
    else:
        assert legacy == actual


@pytest.mark.parametrize("field", list(binding_payload()))
def test_sql_binding_missing_required_field_denies_even_with_matching_digest(
    digest_engine: Engine, field: str
) -> None:
    body = binding_payload()
    del body[field]
    wire = {
        **body,
        "schema_version": "1.0",
        "digest": adapter().content_digest("control-operation-binding", "1.0", body),
    }
    with digest_engine.connect() as con, pytest.raises(sa.exc.DBAPIError):
        con.execute(
            sa.text(
                "SELECT public.runtime_control_binding_parameters_v1(CAST(:p AS jsonb))"
            ),
            {"p": json.dumps(wire)},
        )


@pytest.mark.parametrize(
    "mutate", ["profile", "extra", "whitespace", "duplicate", "null_missing", "digest"]
)
def test_both_decoders_reject_ambiguous_or_invalid_transport(
    digest_engine: Engine, mutate: str
) -> None:
    wire = adapter().binding_parameters(public_binding())
    if mutate == "profile":
        wire["canonical_profile"] = "legacy"
    elif mutate == "extra":
        wire["binding"] = {}
    elif mutate == "whitespace":
        wire["binding_json"] += " "
    elif mutate == "duplicate":
        wire["binding_json"] = '{"kind":"OTHER",' + wire["binding_json"][1:]
    elif mutate == "null_missing":
        body = binding_payload()
        del body["impact_digest"]
        wire["binding_json"] = adapter().canonical_json(
            {
                **body,
                "schema_version": "1.0",
                "digest": adapter().content_digest(
                    "control-operation-binding", "1.0", body
                ),
            }
        )
    else:
        body = public_binding()
        body["digest"] = "f" * 64
        wire["binding_json"] = adapter().canonical_json(body)
    with pytest.raises(ValueError):
        adapter().binding_from_parameters(wire)
    with digest_engine.connect() as con, pytest.raises(sa.exc.DBAPIError):
        con.execute(
            sa.text(
                "SELECT public.runtime_control_binding_from_parameters_v1(CAST(:p AS jsonb))"
            ),
            {"p": json.dumps(wire)},
        )


@pytest.mark.parametrize(
    "value",
    [
        {"a": [None, {"b": None}, '中文\n\t\\"', True, False]},
        {"a": 0, "z": 9007199254740991},
    ],
)
def test_sql_profile_vectors_preserve_nested_null_unicode_and_integer_boundaries(
    digest_engine: Engine, value: object
) -> None:
    with digest_engine.connect() as con:
        actual = con.execute(
            sa.text("SELECT public.runtime_control_seam_json_v1(CAST(:p AS jsonb))"),
            {"p": json.dumps(value)},
        ).scalar_one()
    assert actual == adapter().canonical_json(value)


@pytest.mark.parametrize(
    "value", [{"é": 1}, {"x": -1}, {"x": 1.5}, {"x": 9007199254740992}]
)
def test_sql_profile_rejects_out_of_profile_values(
    digest_engine: Engine, value: object
) -> None:
    with digest_engine.connect() as con, pytest.raises(sa.exc.DBAPIError):
        con.execute(
            sa.text("SELECT public.runtime_control_seam_json_v1(CAST(:p AS jsonb))"),
            {"p": json.dumps(value)},
        )


def test_binding_resource_allowlist_matches_actual_consumer() -> None:
    from mate_control_plane.domain.control_plane import ALL_RESOURCE_TYPES

    assert adapter().RESOURCE_TYPES == ALL_RESOURCE_TYPES


def test_nonnull_predecessor_and_impact_roundtrip(digest_engine: Engine) -> None:
    body = binding_payload()
    body.update(
        operation="publish",
        predecessor_id=str(UUID(int=2)),
        predecessor_version=1,
        predecessor_digest="d" * 64,
        impact_digest="e" * 64,
    )
    binding = {
        **body,
        "schema_version": "1.0",
        "digest": adapter().content_digest("control-operation-binding", "1.0", body),
    }
    wire = adapter().binding_parameters(binding)
    with digest_engine.connect() as con:
        assert (
            con.execute(
                sa.text(
                    "SELECT public.runtime_control_binding_from_parameters_v1(CAST(:p AS jsonb))"
                ),
                {"p": json.dumps(wire)},
            ).scalar_one()
            == binding
        )
    assert adapter().binding_from_parameters(wire) == binding


@pytest.mark.parametrize(
    "field", ["approval_digest", "occurred_at", "tenant_id", "digest", "schema_version"]
)
def test_sql_receipt_requires_explicit_complete_wire_fields(
    digest_engine: Engine, field: str
) -> None:
    receipt = ExecutionReceipt.issue(
        tenant_id=str(UUID(int=1)),
        receipt_id=UUID(int=2),
        action_plan_digest="a" * 64,
        approval_digest=None,
        idempotency_key="test",
        status="SUCCEEDED",
        effect_reference="effect",
        occurred_at=datetime(2026, 9, 7, tzinfo=UTC),
    ).model_dump(mode="json")
    del receipt[field]
    with digest_engine.connect() as con, pytest.raises(sa.exc.DBAPIError):
        con.execute(
            sa.text(
                "SELECT public.runtime_control_receipt_digest_v1(CAST(:p AS jsonb))"
            ),
            {"p": json.dumps(receipt)},
        )
